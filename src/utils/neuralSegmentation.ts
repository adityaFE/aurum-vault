import * as ort from 'onnxruntime-web/wasm'
import { loadImage } from './imageProcessor'

const LOCAL_MODEL_PATH = '/models/rmbg_q8.onnx'
const REMOTE_MODEL_FALLBACK =
  import.meta.env.VITE_RMBG_MODEL_URL?.trim() ||
  'https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx'

let sessionPromise: Promise<ort.InferenceSession> | null = null

async function getRmbgSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    // Let onnxruntime-web/wasm resolve its bundled .wasm asset via import.meta.url cleanly in dev & build
    ort.env.wasm.numThreads = 1
    sessionPromise = ort.InferenceSession.create(LOCAL_MODEL_PATH, {
      executionProviders: ['wasm'],
    })
      .catch(() =>
        ort.InferenceSession.create(REMOTE_MODEL_FALLBACK, {
          executionProviders: ['wasm'],
        })
      )
      .catch((err) => {
        sessionPromise = null
        throw err
      })
  }
  return sessionPromise
}

function buildRmbgInputTensor(img: HTMLImageElement): ort.Tensor {
  const S = 1024
  const c = document.createElement('canvas')
  c.width = S
  c.height = S
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0, S, S)
  const d = ctx.getImageData(0, 0, S, S).data

  const floatData = new Float32Array(3 * S * S)
  const plane = S * S
  for (let i = 0; i < plane; i++) {
    const idx = i * 4
    // RMBG-1.4 preprocessor: (x / 255 - 0.5) / 1.0
    floatData[i] = d[idx] / 255 - 0.5
    floatData[plane + i] = d[idx + 1] / 255 - 0.5
    floatData[plane * 2 + i] = d[idx + 2] / 255 - 0.5
  }
  return new ort.Tensor('float32', floatData, [1, 3, S, S])
}

/**
 * Runs local on-device RMBG-1.4 neural segmentation followed by enamel-safe
 * hole preservation and mat-line cleanup so dark enamel wings stay solid
 * while true cutout holes inside the medal stay hollow.
 */
export async function runNeuralMedalCutout(rawDataUrl: string): Promise<string> {
  const img = await loadImage(rawDataUrl)
  const session = await getRmbgSession()
  const inputTensor = buildRmbgInputTensor(img)

  const inputName = session.inputNames[0]
  const outputName = session.outputNames[0]
  const outputs = await session.run({ [inputName]: inputTensor })
  const outTensor = outputs[outputName]
  const outData = outTensor.data as Float32Array
  const outH = outTensor.dims[2]
  const outW = outTensor.dims[3]

  let mn = Infinity
  let mx = -Infinity
  for (let i = 0; i < outData.length; i++) {
    if (outData[i] < mn) mn = outData[i]
    if (outData[i] > mx) mx = outData[i]
  }
  const range = Math.max(1e-6, mx - mn)

  // Draw raw mask to offscreen canvas
  const maskRawCanvas = document.createElement('canvas')
  maskRawCanvas.width = outW
  maskRawCanvas.height = outH
  const mrCtx = maskRawCanvas.getContext('2d')!
  const mrImg = mrCtx.createImageData(outW, outH)
  for (let i = 0; i < outW * outH; i++) {
    const v = Math.round(((outData[i] - mn) / range) * 255)
    mrImg.data[i * 4] = v
    mrImg.data[i * 4 + 1] = v
    mrImg.data[i * 4 + 2] = v
    mrImg.data[i * 4 + 3] = 255
  }
  mrCtx.putImageData(mrImg, 0, 0)

  // Post-process on proportional working grid (~400px max edge)
  const maxWork = 400
  const scale = Math.min(1, maxWork / Math.max(img.width, img.height))
  const W = Math.max(64, Math.round(img.width * scale))
  const H = Math.max(64, Math.round(img.height * scale))

  const oCanvas = document.createElement('canvas')
  oCanvas.width = W
  oCanvas.height = H
  const oCtx = oCanvas.getContext('2d')!
  oCtx.drawImage(img, 0, 0, W, H)
  const oData = oCtx.getImageData(0, 0, W, H).data

  const mCanvas = document.createElement('canvas')
  mCanvas.width = W
  mCanvas.height = H
  const mCtx = mCanvas.getContext('2d')!
  mCtx.drawImage(maskRawCanvas, 0, 0, W, H)
  const mData = mCtx.getImageData(0, 0, W, H).data

  const N = W * H
  const prob = new Uint8Array(N)
  const isSatRed = new Uint8Array(N)
  const isPurple = new Uint8Array(N)
  let outerRedCount = 0
  let centerPurpleCount = 0

  const cx0 = Math.round(W * 0.25)
  const cx1 = Math.round(W * 0.75)
  const cy0 = Math.round(H * 0.25)
  const cy1 = Math.round(H * 0.75)

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x
      const idx = p * 4
      const r = oData[idx]
      const g = oData[idx + 1]
      const b = oData[idx + 2]
      const a = mData[idx]
      prob[p] = a

      // Scarlet/crimson textile strap threshold (excludes warm brass/bronze where G >= 0.62*R)
      const redLine = r > 85 && r - g > 44 && r > g * 1.62 && r - b > 52
      if (redLine) isSatRed[p] = 1
      if (a < 32 && redLine) outerRedCount++

      const purple = b - r > 4 && b - g > 8
      if (purple) {
        isPurple[p] = 1
        if (x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1) centerPurpleCount++
      }
    }
  }

  // Sample outer corners to model neutral/warm tabletop backdrop colors & warmth
  const cw = Math.round(W * 0.14)
  const ch = Math.round(H * 0.14)
  const rawBg: [number, number, number][] = []
  const collectCorner = (x0: number, x1: number, y0: number, y1: number) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const p = y * W + x
        if (prob[p] < 24 && !isSatRed[p]) {
          const i = p * 4
          rawBg.push([oData[i], oData[i + 1], oData[i + 2]])
        }
      }
    }
  }
  collectCorner(0, cw, 0, ch)
  collectCorner(W - cw, W, 0, ch)
  collectCorner(0, cw, H - ch, H)
  collectCorner(W - cw, W, H - ch, H)
  if (rawBg.length < 24) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if ((x < 8 || x >= W - 8) && (y < 8 || y >= H - 8)) {
          const p = y * W + x
          if (!isSatRed[p]) {
            const i = p * 4
            rawBg.push([oData[i], oData[i + 1], oData[i + 2]])
          }
        }
      }
    }
  }

  let bgMeanWarmth = 0
  for (const s of rawBg) bgMeanWarmth += s[0] - s[2]
  bgMeanWarmth /= Math.max(1, rawBg.length)

  const bgPalette: [number, number, number][] = []
  const bgStep = Math.max(1, Math.floor(rawBg.length / 72))
  for (let i = 0; i < rawBg.length; i += bgStep) bgPalette.push(rawBg[i])

  const minPalDist = (pal: [number, number, number][], r: number, g: number, b: number) => {
    let best = Infinity
    for (let i = 0; i < pal.length; i++) {
      const s = pal[i]
      const d = Math.hypot(r - s[0], g - s[1], b - s[2])
      if (d < best) best = d
    }
    return best
  }

  const hasRedBorder = outerRedCount > 16
  // Lower threshold when dark purple enamel is present inside center so rim/feathers stay bridged
  const th = centerPurpleCount > N * 0.015 ? 64 : 88
  const queue = new Int32Array(N)

  // Border-seeded exterior background flood (protects solid brushed/mirror interiors from false holes)
  const realExtBg = new Uint8Array(N)
  let eqHead = 0
  let eqTail = 0
  const canEnterExtBg = (p: number) => {
    if (isPurple[p]) return false
    if (hasRedBorder && isSatRed[p]) return true
    const i = p * 4
    const r = oData[i]
    const g = oData[i + 1]
    const b = oData[i + 2]
    const dist = minPalDist(bgPalette, r, g, b)
    const a = prob[p]
    const wDiff = Math.abs(r - b - bgMeanWarmth)
    if (a >= th && dist >= 19) return false
    if (a < 24 && dist < 56) return true
    if (a < 42 && dist < 24 && wDiff < 16) return true
    return false
  }
  const trySeedBg = (p: number) => {
    if (!realExtBg[p] && canEnterExtBg(p)) {
      realExtBg[p] = 1
      queue[eqTail++] = p
    }
  }
  for (let x = 0; x < W; x++) {
    trySeedBg(x)
    trySeedBg((H - 1) * W + x)
  }
  for (let y = 1; y < H - 1; y++) {
    trySeedBg(y * W)
    trySeedBg(y * W + W - 1)
  }
  while (eqHead < eqTail) {
    const cp = queue[eqHead++]
    const cx = cp % W
    const cy = (cp - cx) / W
    const nbs = [
      cx > 0 ? cp - 1 : -1,
      cx < W - 1 ? cp + 1 : -1,
      cy > 0 ? cp - W : -1,
      cy < H - 1 ? cp + W : -1,
    ]
    for (const np of nbs) {
      if (np >= 0 && !realExtBg[np] && canEnterExtBg(np)) {
        realExtBg[np] = 1
        queue[eqTail++] = np
      }
    }
  }

  const fg = new Uint8Array(N)
  for (let p = 0; p < N; p++) {
    if (!realExtBg[p]) fg[p] = 1
  }

  let midMaxSpan = 0
  for (let y = Math.round(H * 0.4); y <= Math.round(H * 0.75); y++) {
    let minX = W
    let maxX = -1
    for (let x = 0; x < W; x++) {
      if (fg[y * W + x]) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
      }
    }
    if (maxX > minX) midMaxSpan = Math.max(midMaxSpan, maxX - minX + 1)
  }
  let midMaxYSpan = 0
  for (let x = Math.round(W * 0.35); x <= Math.round(W * 0.65); x++) {
    let minY = H
    let maxY = -1
    for (let y = 0; y < H; y++) {
      if (fg[y * W + x]) {
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
    if (maxY > minY) midMaxYSpan = Math.max(midMaxYSpan, maxY - minY + 1)
  }

  // Automatic attached cloth lanyard strap & buckle-slot stripping:
  // Handles both vivid saturated straps and neutral black/white/patterned webbing along any photo border.
  const edges = [
    {
      name: 'top',
      axisLen: W,
      depthLen: H,
      maxMedalSpan: midMaxSpan,
      getXY: (s: number, d: number): [number, number] => [s, d],
      depth: (_x: number, y: number) => y,
    },
    {
      name: 'bottom',
      axisLen: W,
      depthLen: H,
      maxMedalSpan: midMaxSpan,
      getXY: (s: number, d: number): [number, number] => [s, H - 1 - d],
      depth: (_x: number, y: number) => H - 1 - y,
    },
    {
      name: 'left',
      axisLen: H,
      depthLen: W,
      maxMedalSpan: midMaxYSpan,
      getXY: (s: number, d: number): [number, number] => [d, s],
      depth: (x: number) => x,
    },
    {
      name: 'right',
      axisLen: H,
      depthLen: W,
      maxMedalSpan: midMaxYSpan,
      getXY: (s: number, d: number): [number, number] => [W - 1 - d, s],
      depth: (x: number) => W - 1 - x,
    },
  ]

  const isWarmGoldBrass = (r: number, g: number, b: number) =>
    r > g && g > b && r - g < (g - b) * 1.6 && g > 48 && r < 205

  for (const edge of edges) {
    const dominantSegment = (d: number) => {
      let bestL = -1
      let bestR = -1
      let bestLen = 0
      let segCount20 = 0
      let curL = -1
      for (let s = 0; s <= edge.axisLen; s++) {
        let on = false
        if (s < edge.axisLen) {
          const [x, y] = edge.getXY(s, d)
          on = fg[y * W + x] === 1
        }
        if (on && curL < 0) {
          curL = s
        } else if (!on && curL >= 0) {
          const len = s - curL
          if (len >= 22) segCount20++
          if (len > bestLen) {
            bestLen = len
            bestL = curL
            bestR = s - 1
          }
          curL = -1
        }
      }
      return { len: bestLen, minS: bestL, maxS: bestR, segCount20 }
    }

    const seg2 = dominantSegment(2)
    const seg16 = dominantSegment(16)
    if (seg2.len < 26 || seg2.len > edge.axisLen * 0.72) continue
    if (seg2.segCount20 >= 2) continue
    if (seg2.len < 42 && seg16.len > seg2.len * 2.2) continue

    // 1) Saturated textile strap removal (green/red/blue lanyards)
    const strapSeeds: number[] = []
    for (let s = seg2.minS; s <= seg2.maxS; s++) {
      for (let d = 0; d <= 4; d++) {
        const [x, y] = edge.getXY(s, d)
        const bp = y * W + x
        if (!fg[bp]) continue
        const idx = bp * 4
        const r = oData[idx]
        const g = oData[idx + 1]
        const b = oData[idx + 2]
        const maxC = Math.max(r, g, b)
        const minC = Math.min(r, g, b)
        const chroma = maxC - minC
        const sat = maxC > 0 ? chroma / maxC : 0
        if (
          !isPurple[bp] &&
          !isWarmGoldBrass(r, g, b) &&
          !(maxC < 95 && chroma < 24) &&
          chroma >= 30 &&
          sat >= 0.3
        ) {
          strapSeeds.push(bp)
        }
      }
    }

    if (strapSeeds.length >= 10) {
      const palette: [number, number, number][] = []
      const step = Math.max(1, Math.floor(strapSeeds.length / 40))
      for (let i = 0; i < strapSeeds.length; i += step) {
        const sp = strapSeeds[i]
        palette.push([oData[sp * 4], oData[sp * 4 + 1], oData[sp * 4 + 2]])
      }

      const matchesStrapFabric = (p: number) => {
        if (isPurple[p]) return false
        const idx = p * 4
        const r = oData[idx]
        const g = oData[idx + 1]
        const b = oData[idx + 2]
        if (isWarmGoldBrass(r, g, b)) return false
        const maxC = Math.max(r, g, b)
        const minC = Math.min(r, g, b)
        const chroma = maxC - minC
        if (chroma < 26) return false
        for (const [sr, sg, sb] of palette) {
          if (Math.hypot(r - sr, g - sg, b - sb) < 52) return true
        }
        if (chroma > 42 && (g > r + 16 || (r > g * 1.48 && r - g > 38))) return true
        return false
      }

      const maxBand = Math.round(edge.depthLen * 0.34)
      const visited = new Uint8Array(N)
      let qh = 0
      let qt = 0
      for (const sp of strapSeeds) {
        visited[sp] = 1
        queue[qt++] = sp
      }
      while (qh < qt) {
        const cp = queue[qh++]
        const cx = cp % W
        const cy = (cp - cx) / W
        fg[cp] = 0
        const nbs = [
          cx > 0 ? cp - 1 : -1,
          cx < W - 1 ? cp + 1 : -1,
          cy > 0 ? cp - W : -1,
          cy < H - 1 ? cp + W : -1,
        ]
        for (const np of nbs) {
          if (np < 0 || visited[np] || !fg[np]) continue
          const nx = np % W
          const ny = (np - nx) / W
          if (edge.depth(nx, ny) > maxBand) continue
          if (matchesStrapFabric(np)) {
            visited[np] = 1
            queue[qt++] = np
          }
        }
      }

      const slotLimit = Math.min(edge.depthLen, maxBand + Math.round(edge.depthLen * 0.14))
      const cMin = Math.round(edge.axisLen * 0.28)
      const cMax = Math.round(edge.axisLen * 0.72)
      for (let d = 0; d <= slotLimit; d++) {
        for (let s = cMin; s <= cMax; s++) {
          const [x, y] = edge.getXY(s, d)
          const p = y * W + x
          if (fg[p] && matchesStrapFabric(p)) {
            const idx = p * 4
            const r = oData[idx]
            const g = oData[idx + 1]
            const b = oData[idx + 2]
            const chroma = Math.max(r, g, b) - Math.min(r, g, b)
            if (chroma >= 40 && (g > r + 14 || (r > g * 1.5 && r - g > 40))) {
              fg[p] = 0
            }
          }
        }
      }
    }

    // 2) General Corridor + Clasp-Zone Trimmer (handles neutral black, grey, white, patterned straps)
    const remSeg2 = dominantSegment(2)
    if (remSeg2.len >= 26 && edge.maxMedalSpan > 40) {
      let medalStartDepth = -1
      for (let d = 8; d <= Math.round(edge.depthLen * 0.52); d++) {
        const row = dominantSegment(d)
        if (
          row.len >= edge.maxMedalSpan * 0.66 &&
          row.minS < edge.axisLen * 0.25 &&
          row.maxS > edge.axisLen * 0.75
        ) {
          const nextRow = dominantSegment(Math.min(edge.depthLen - 1, d + 10))
          if (
            nextRow.len >= edge.maxMedalSpan * 0.68 &&
            nextRow.minS < edge.axisLen * 0.25 &&
            nextRow.maxS > edge.axisLen * 0.75
          ) {
            medalStartDepth = d
            break
          }
        }
      }

      const strapPalette: [number, number, number][] = []
      const darkStrapPalette: [number, number, number][] = []
      let darkCnt = 0
      let borderTot = 0
      for (let d = 0; d <= 8; d++) {
        for (let s = remSeg2.minS; s <= remSeg2.maxS; s++) {
          const [x, y] = edge.getXY(s, d)
          const p = y * W + x
          if (!fg[p]) continue
          borderTot++
          const idx = p * 4
          const r = oData[idx]
          const g = oData[idx + 1]
          const b = oData[idx + 2]
          const l = r * 0.299 + g * 0.587 + b * 0.114
          if (l < 95) {
            darkCnt++
            if (darkStrapPalette.length < 30 && borderTot % 4 === 0) {
              darkStrapPalette.push([r, g, b])
            }
          }
          if (strapPalette.length < 40 && borderTot % 5 === 0) {
            strapPalette.push([r, g, b])
          }
        }
      }
      const isDarkStrap = darkCnt > borderTot * 0.2
      if (darkStrapPalette.length === 0) darkStrapPalette.push([30, 30, 34])

      const barZoneStart =
        medalStartDepth > 24 ? Math.max(8, medalStartDepth - (isDarkStrap ? 68 : 28)) : 12
      const searchLimit =
        medalStartDepth > 8 ? medalStartDepth + 14 : Math.round(edge.depthLen * 0.45)
      let barStopDepth = -1
      let consecBar = 0
      let curL = remSeg2.minS
      let curR = remSeg2.maxS
      let claspMinS = curL
      let claspMaxS = curR

      for (let d = 6; d <= searchLimit; d++) {
        const winL = Math.max(0, curL - 90)
        const winR = Math.min(edge.axisLen - 1, curR + 75)
        let rowL = -1
        let rowR = -1
        let bestLen = 0
        let inR = false
        let rStart = 0
        for (let s = winL; s <= winR; s++) {
          const [x, y] = edge.getXY(s, d)
          const on = fg[y * W + x] === 1
          if (on && !inR) {
            inR = true
            rStart = s
          } else if (!on && inR) {
            inR = false
            if (s - rStart > bestLen) {
              bestLen = s - rStart
              rowL = rStart
              rowR = s - 1
            }
          }
        }
        if (inR && winR + 1 - rStart > bestLen) {
          bestLen = winR + 1 - rStart
          rowL = rStart
          rowR = winR
        }
        if (rowL < 0 || bestLen < 8) {
          barStopDepth = d
          break
        }

        if (d >= barZoneStart) {
          let nonCloth = 0
          let tot = 0
          for (let s = rowL; s <= rowR; s++) {
            const [x, y] = edge.getXY(s, d)
            const p = y * W + x
            if (!fg[p]) continue
            tot++
            const idx = p * 4
            const r = oData[idx]
            const g = oData[idx + 1]
            const b = oData[idx + 2]
            const l = r * 0.299 + g * 0.587 + b * 0.114
            if (isDarkStrap) {
              const dDist = minPalDist(darkStrapPalette, r, g, b)
              if (l > 102 && dDist > 48 && r >= b - 4) nonCloth++
            } else {
              const sDist = minPalDist(strapPalette, r, g, b)
              if (sDist > 52 && l < 130) nonCloth++
            }
          }
          const reqRows = 5
          if (tot > 0 && nonCloth > tot * 0.45) {
            consecBar++
            if (consecBar >= reqRows) {
              barStopDepth = d - reqRows + 1
              claspMinS = rowL
              claspMaxS = rowR
              break
            }
          } else {
            consecBar = 0
          }
        }
        curL = rowL
        curR = rowR
      }

      const cutDepth =
        barStopDepth > 8 && medalStartDepth > 8
          ? Math.min(barStopDepth, medalStartDepth)
          : barStopDepth > 8
            ? barStopDepth
            : medalStartDepth

      if (cutDepth > 6) {
        const visCut = new Uint8Array(N)
        let qh = 0
        let qt = 0
        for (let s = remSeg2.minS; s <= remSeg2.maxS; s++) {
          for (let d = 0; d <= 3; d++) {
            const [x, y] = edge.getXY(s, d)
            const p = y * W + x
            if (fg[p] && !visCut[p]) {
              visCut[p] = 1
              queue[qt++] = p
            }
          }
        }
        const mouthBottom = cutDepth + 24
        const mL = Math.max(0, Math.min(claspMinS, curL) - 10)
        const mR = Math.min(edge.axisLen - 1, Math.max(claspMaxS, curR) + 10)
        while (qh < qt) {
          const cp = queue[qh++]
          const cx = cp % W
          const cy = (cp - cx) / W
          const dp = edge.depth(cx, cy)
          const sp = edge.name === 'top' || edge.name === 'bottom' ? cx : cy
          const idx = cp * 4
          const r = oData[idx]
          const g = oData[idx + 1]
          const b = oData[idx + 2]
          const l = r * 0.299 + g * 0.587 + b * 0.114
          const sDist = minPalDist(strapPalette, r, g, b)

          // Protect protruding top-left metal features near clasp edge
          if (dp >= cutDepth - 24 && isDarkStrap && l > 92 && sDist > 48 && sp < mL) continue
          // Protect warm metallic rim while trimming cool/neutral white or teal lanyard cuffs above clasp
          if (
            dp > 10 &&
            sDist > 74 &&
            l >= 85 &&
            (dp >= cutDepth - 22 || (r - b >= 18 && r > g))
          ) {
            continue
          }
          if (dp >= cutDepth) {
            if (
              !(
                isDarkStrap &&
                dp < mouthBottom &&
                sp >= mL &&
                sp <= mR &&
                l < 64 &&
                sDist < 42
              )
            ) {
              continue
            }
          }
          fg[cp] = 0
          const nbs = [
            cx > 0 ? cp - 1 : -1,
            cx < W - 1 ? cp + 1 : -1,
            cy > 0 ? cp - W : -1,
            cy < H - 1 ? cp + W : -1,
          ]
          for (const np of nbs) {
            if (np < 0 || visCut[np] || !fg[np]) continue
            const nx = np % W
            const ny = (np - nx) / W
            if (edge.depth(nx, ny) >= mouthBottom) continue
            visCut[np] = 1
            queue[qt++] = np
          }
        }
      }
    }
  }

  // Re-flood backdrop safely from newly-stripped strap boundaries to clear exposed bays behind folded straps
  eqHead = 0
  eqTail = 0
  for (let p = 0; p < N; p++) {
    if (fg[p] === 0) queue[eqTail++] = p
  }
  while (eqHead < eqTail) {
    const cp = queue[eqHead++]
    const cx = cp % W
    const cy = (cp - cx) / W
    const nbs = [
      cx > 0 ? cp - 1 : -1,
      cx < W - 1 ? cp + 1 : -1,
      cy > 0 ? cp - W : -1,
      cy < H - 1 ? cp + W : -1,
    ]
    for (const np of nbs) {
      if (np >= 0 && fg[np] && canEnterExtBg(np)) {
        fg[np] = 0
        queue[eqTail++] = np
      }
    }
  }

  // Strip isolated 1px spurs while keeping thin (>=2px) metallic clasp rails intact
  const denoised = new Uint8Array(fg)
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const p = y * W + x
        if (denoised[p] && denoised[p - 1] + denoised[p + 1] + denoised[p - W] + denoised[p + W] <= 1) {
          denoised[p] = 0
        }
      }
    }
  }
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const p = y * W + x
      if (
        denoised[p] &&
        !denoised[p - 1] &&
        !denoised[p + 1] &&
        !denoised[p - 2] &&
        !denoised[p + 2]
      ) {
        denoised[p] = 0
      }
    }
  }

  // Connected components -> keep largest foreground component (the medal body)
  const compId = new Int32Array(N)
  let bestCid = 0
  let bestSize = 0
  let cid = 0

  for (let p = 0; p < N; p++) {
    if (denoised[p] && compId[p] === 0) {
      cid++
      compId[p] = cid
      let qh = 0
      let qt = 0
      queue[qt++] = p
      while (qh < qt) {
        const cp = queue[qh++]
        const cx = cp % W
        const cy = (cp - cx) / W
        const nbs = [
          cx > 0 ? cp - 1 : -1,
          cx < W - 1 ? cp + 1 : -1,
          cy > 0 ? cp - W : -1,
          cy < H - 1 ? cp + W : -1,
        ]
        for (const np of nbs) {
          if (np >= 0 && denoised[np] && compId[np] === 0) {
            compId[np] = cid
            queue[qt++] = np
          }
        }
      }
      if (qt > bestSize) {
        bestSize = qt
        bestCid = cid
      }
    }
  }

  const kept = new Uint8Array(N)
  for (let p = 0; p < N; p++) {
    if (compId[p] === bestCid) kept[p] = 1
  }

  // Punch genuine enclosed low-probability backdrop holes (while keeping solid brushed silver/brass filled)
  const holeCandidate = new Uint8Array(N)
  for (let p = 0; p < N; p++) {
    if (!kept[p] || isPurple[p]) continue
    const idx = p * 4
    const r = oData[idx]
    const g = oData[idx + 1]
    const b = oData[idx + 2]
    if (
      prob[p] < 38 &&
      minPalDist(bgPalette, r, g, b) < 38 &&
      Math.abs(r - b - bgMeanWarmth) < 18
    ) {
      holeCandidate[p] = 1
    }
  }

  const seenHole = new Uint8Array(N)
  for (let p = 0; p < N; p++) {
    if (!holeCandidate[p] || seenHole[p]) continue
    seenHole[p] = 1
    let ph = 0
    let pt = 0
    queue[pt++] = p
    let touchesEdge = false
    let probSum = 0
    let strictBgCnt = 0
    let warmthSum = 0
    while (ph < pt) {
      const cp = queue[ph++]
      const cx = cp % W
      const cy = (cp - cx) / W
      if (cx <= 2 || cx >= W - 3 || cy <= 2 || cy >= H - 3) touchesEdge = true
      const idx = cp * 4
      const r = oData[idx]
      const g = oData[idx + 1]
      const b = oData[idx + 2]
      probSum += prob[cp]
      warmthSum += r - b
      if (minPalDist(bgPalette, r, g, b) < 28) strictBgCnt++
      const nbs = [
        cx > 0 ? cp - 1 : -1,
        cx < W - 1 ? cp + 1 : -1,
        cy > 0 ? cp - W : -1,
        cy < H - 1 ? cp + W : -1,
      ]
      for (const np of nbs) {
        if (np >= 0 && holeCandidate[np] && !seenHole[np]) {
          seenHole[np] = 1
          queue[pt++] = np
        }
      }
    }
    const meanProb = probSum / pt
    const warmthDiff = Math.abs(warmthSum / pt - bgMeanWarmth)
    if (!touchesEdge && pt >= N * 0.0022 && strictBgCnt / pt >= 0.6 && meanProb < 30 && warmthDiff < 18) {
      for (let i = 0; i < pt; i++) {
        kept[queue[i]] = 0
      }
    }
  }

  // Render full-resolution RGBA cutout using smoothed alpha mask
  const smallMaskCanvas = document.createElement('canvas')
  smallMaskCanvas.width = W
  smallMaskCanvas.height = H
  const smCtx = smallMaskCanvas.getContext('2d')!
  const smImg = smCtx.createImageData(W, H)
  for (let p = 0; p < N; p++) {
    const v = kept[p] ? 255 : 0
    smImg.data[p * 4] = v
    smImg.data[p * 4 + 1] = v
    smImg.data[p * 4 + 2] = v
    smImg.data[p * 4 + 3] = 255
  }
  smCtx.putImageData(smImg, 0, 0)

  const outCanvas = document.createElement('canvas')
  outCanvas.width = img.width
  outCanvas.height = img.height
  const outCtx = outCanvas.getContext('2d')!
  outCtx.drawImage(img, 0, 0)
  const outPixels = outCtx.getImageData(0, 0, img.width, img.height)

  const upMaskCanvas = document.createElement('canvas')
  upMaskCanvas.width = img.width
  upMaskCanvas.height = img.height
  const umCtx = upMaskCanvas.getContext('2d')!
  umCtx.drawImage(smallMaskCanvas, 0, 0, img.width, img.height)
  const umData = umCtx.getImageData(0, 0, img.width, img.height).data

  for (let i = 0; i < img.width * img.height; i++) {
    const a = umData[i * 4]
    outPixels.data[i * 4 + 3] = a >= 128 ? 255 : 0
  }
  outCtx.putImageData(outPixels, 0, 0)
  return outCanvas.toDataURL('image/png')
}

/**
 * 2-Shot Background Subtraction for live Camera Scan across ALL devices (no LiDAR required):
 * Compares empty surface frame vs medal-on-surface frame with chroma+luminance difference
 * and largest-component + interior-hole preservation.
 */
export async function extractTwoShotDifferenceCutout(
  emptyDataUrl: string,
  medalDataUrl: string,
  sensitivity = 26
): Promise<string> {
  const [emptyImg, medalImg] = await Promise.all([
    loadImage(emptyDataUrl),
    loadImage(medalDataUrl),
  ])

  const W = 400
  const H = Math.max(120, Math.round((medalImg.height / medalImg.width) * W))

  const drawResized = (im: HTMLImageElement) => {
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    const ctx = c.getContext('2d')!
    ctx.drawImage(im, 0, 0, W, H)
    return ctx.getImageData(0, 0, W, H).data
  }

  const d1 = drawResized(emptyImg)
  const d2 = drawResized(medalImg)
  const N = W * H
  const fg = new Uint8Array(N)

  for (let p = 0; p < N; p++) {
    const idx = p * 4
    const dr = d2[idx] - d1[idx]
    const dg = d2[idx + 1] - d1[idx + 1]
    const db = d2[idx + 2] - d1[idx + 2]
    const diff = Math.hypot(dr, dg, db)
    // Suppress mild shadow-only darkening (ratio change minimal when purely shaded)
    const l1 = d1[idx] * 0.299 + d1[idx + 1] * 0.587 + d1[idx + 2] * 0.114
    const l2 = d2[idx] * 0.299 + d2[idx + 1] * 0.587 + d2[idx + 2] * 0.114
    const isShadowOnly =
      l2 < l1 &&
      diff < sensitivity * 1.45 &&
      Math.abs(dr - dg) < 12 &&
      Math.abs(dg - db) < 12
    if (diff > sensitivity && !isShadowOnly) {
      fg[p] = 1
    }
  }

  // Morphological opening + largest component keep
  const eroded = new Uint8Array(fg)
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x
      if (fg[p] && !(fg[p - 1] && fg[p + 1] && fg[p - W] && fg[p + W])) eroded[p] = 0
    }
  }

  const compId = new Int32Array(N)
  const queue = new Int32Array(N)
  let bestCid = 0
  let bestSize = 0
  let cid = 0
  for (let p = 0; p < N; p++) {
    if (eroded[p] && compId[p] === 0) {
      cid++
      compId[p] = cid
      let qh = 0
      let qt = 0
      queue[qt++] = p
      while (qh < qt) {
        const cp = queue[qh++]
        const cx = cp % W
        const cy = (cp - cx) / W
        const nbs = [
          cx > 0 ? cp - 1 : -1,
          cx < W - 1 ? cp + 1 : -1,
          cy > 0 ? cp - W : -1,
          cy < H - 1 ? cp + W : -1,
        ]
        for (const np of nbs) {
          if (np >= 0 && eroded[np] && compId[np] === 0) {
            compId[np] = cid
            queue[qt++] = np
          }
        }
      }
      if (qt > bestSize) {
        bestSize = qt
        bestCid = cid
      }
    }
  }

  let kept = new Uint8Array(N)
  for (let p = 0; p < N; p++) if (compId[p] === bestCid) kept[p] = 1
  for (let pass = 0; pass < 2; pass++) {
    const nxt = new Uint8Array(kept)
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const p = y * W + x
        if (fg[p] && !kept[p] && (kept[p - 1] || kept[p + 1] || kept[p - W] || kept[p + W])) {
          nxt[p] = 1
        }
      }
    }
    kept = nxt
  }

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = W
  maskCanvas.height = H
  const mCtx = maskCanvas.getContext('2d')!
  const mImg = mCtx.createImageData(W, H)
  for (let p = 0; p < N; p++) {
    const v = kept[p] ? 255 : 0
    mImg.data[p * 4] = v
    mImg.data[p * 4 + 1] = v
    mImg.data[p * 4 + 2] = v
    mImg.data[p * 4 + 3] = 255
  }
  mCtx.putImageData(mImg, 0, 0)

  const outCanvas = document.createElement('canvas')
  outCanvas.width = medalImg.width
  outCanvas.height = medalImg.height
  const outCtx = outCanvas.getContext('2d')!
  outCtx.drawImage(medalImg, 0, 0)
  const outPixels = outCtx.getImageData(0, 0, medalImg.width, medalImg.height)

  const upCanvas = document.createElement('canvas')
  upCanvas.width = medalImg.width
  upCanvas.height = medalImg.height
  const uCtx = upCanvas.getContext('2d')!
  uCtx.drawImage(maskCanvas, 0, 0, medalImg.width, medalImg.height)
  const uData = uCtx.getImageData(0, 0, medalImg.width, medalImg.height).data

  for (let i = 0; i < medalImg.width * medalImg.height; i++) {
    outPixels.data[i * 4 + 3] = uData[i * 4] >= 128 ? 255 : 0
  }
  outCtx.putImageData(outPixels, 0, 0)
  return outCanvas.toDataURL('image/png')
}
