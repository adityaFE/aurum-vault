import { getMetalMeta, getTierMeta } from '../constants/medalConfig'
import type { CropConfig, MedalRecord, MedalShape, MetalFinish } from '../types/medal'
import { decodeDngFileToBlob, isDngFile } from './dngDecoder'

const FACE_SIZE = 512

function drawImageWithExifOrientation(
  img: HTMLImageElement,
  orientation: number,
  maxDim: number,
  mime: string
): string {
  const swap = orientation >= 5 && orientation <= 8
  const rawW = img.naturalWidth || img.width
  const rawH = img.naturalHeight || img.height
  const scale = Math.min(1, maxDim / Math.max(rawW, rawH))
  const w = Math.max(1, Math.round(rawW * scale))
  const h = Math.max(1, Math.round(rawH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = swap ? h : w
  canvas.height = swap ? w : h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D context unavailable')

  ctx.save()
  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, w, 0)
      break
    case 3:
      ctx.transform(-1, 0, 0, -1, w, h)
      break
    case 4:
      ctx.transform(1, 0, 0, -1, 0, h)
      break
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0)
      break
    case 6:
      ctx.transform(0, 1, -1, 0, h, 0)
      break
    case 7:
      ctx.transform(0, -1, -1, 0, h, w)
      break
    case 8:
      ctx.transform(0, -1, 1, 0, 0, w)
      break
    default:
      break
  }
  ctx.drawImage(img, 0, 0, w, h)
  ctx.restore()
  return canvas.toDataURL(mime, 0.9)
}

export async function fileToCompressedDataUrl(file: File, maxDim = 1024): Promise<string> {
  if (isDngFile(file)) {
    const { blob, orientation } = await decodeDngFileToBlob(file)
    const objUrl = URL.createObjectURL(blob)
    try {
      const img = await loadImage(objUrl)
      return drawImageWithExifOrientation(img, orientation, maxDim, 'image/jpeg')
    } finally {
      URL.revokeObjectURL(objUrl)
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read uploaded image file'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Unsupported or corrupted image file'))
      img.onload = () => {
        try {
          const preserveAlpha = file.type === 'image/png' || file.type === 'image/webp'
          resolve(
            drawImageWithExifOrientation(
              img,
              1,
              maxDim,
              preserveAlpha ? 'image/png' : 'image/jpeg'
            )
          )
        } catch (err) {
          reject(err)
        }
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load image'))
    img.src = src
  })
}

export function traceMedalShapePath(
  ctx: CanvasRenderingContext2D,
  shape: MedalShape,
  size: number,
  inset = 10
) {
  const cx = size / 2
  const cy = size / 2
  const r = size / 2 - inset

  ctx.beginPath()
  if (shape === 'circle' || shape === 'cutout' || shape === 'exact') {
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.closePath()
    return
  }

  if (shape === 'hexagon' || shape === 'octagon') {
    const sides = shape === 'hexagon' ? 6 : 8
    const startAngle = shape === 'hexagon' ? -Math.PI / 2 : -Math.PI / 2 + Math.PI / 8
    for (let i = 0; i < sides; i++) {
      const a = startAngle + (i * Math.PI * 2) / sides
      const x = cx + Math.cos(a) * r
      const y = cy + Math.sin(a) * r
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    return
  }

  if (shape === 'plaque') {
    const pad = inset
    const side = size - pad * 2
    const rad = side * 0.16
    ctx.roundRect(pad, pad, side, side, rad)
    ctx.closePath()
    return
  }

  // 'shield'
  const top = cy - r * 0.94
  const bottom = cy + r * 0.98
  const left = cx - r * 0.86
  const right = cx + r * 0.86
  ctx.moveTo(cx, top)
  ctx.quadraticCurveTo(cx + r * 0.45, top + r * 0.12, right, top + r * 0.24)
  ctx.bezierCurveTo(right, cy + r * 0.25, cx + r * 0.52, cy + r * 0.72, cx, bottom)
  ctx.bezierCurveTo(cx - r * 0.52, cy + r * 0.72, left, cy + r * 0.25, left, top + r * 0.24)
  ctx.quadraticCurveTo(cx - r * 0.45, top + r * 0.12, cx, top)
  ctx.closePath()
}

export async function inspectUploadedBackground(dataUrl: string): Promise<{
  hasTransparency: boolean
  hasUniformBorder: boolean
}> {
  const img = await loadImage(dataUrl)
  const s = 96
  const canvas = document.createElement('canvas')
  canvas.width = s
  canvas.height = s
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0, s, s)
  const d = ctx.getImageData(0, 0, s, s).data

  let transparentEdgePixels = 0
  let totalEdgePixels = 0
  const edgeColors: [number, number, number][] = []

  for (let i = 0; i < s; i++) {
    const coords = [
      [i, 1],
      [i, s - 2],
      [1, i],
      [s - 2, i],
    ]
    for (const [x, y] of coords) {
      const idx = (y * s + x) * 4
      totalEdgePixels++
      if (d[idx + 3] < 210) {
        transparentEdgePixels++
      } else {
        edgeColors.push([d[idx], d[idx + 1], d[idx + 2]])
      }
    }
  }

  const hasTransparency = transparentEdgePixels > totalEdgePixels * 0.12
  if (edgeColors.length === 0) {
    return { hasTransparency: true, hasUniformBorder: false }
  }

  let mr = 0
  let mg = 0
  let mb = 0
  for (const [r, g, b] of edgeColors) {
    mr += r
    mg += g
    mb += b
  }
  mr /= edgeColors.length
  mg /= edgeColors.length
  mb /= edgeColors.length

  let avgDev = 0
  for (const [r, g, b] of edgeColors) {
    avgDev += Math.hypot(r - mr, g - mg, b - mb)
  }
  avgDev /= edgeColors.length

  return {
    hasTransparency,
    hasUniformBorder: !hasTransparency && avgDev < 55,
  }
}

function applyBackgroundKeying(ctx: CanvasRenderingContext2D, size: number, threshold: number) {
  if (threshold <= 0) return
  const imgData = ctx.getImageData(0, 0, size, size)
  const d = imgData.data

  // Find opaque bounding box so padded transparent borders don't break sampling
  let minX = size
  let minY = size
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (d[(y * size + x) * 4 + 3] > 20) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < minX || maxY < minY) return

  // Sample outer border ring (background palette) vs center region (foreground medal shield)
  const spanW = maxX - minX + 1
  const spanH = maxY - minY + 1
  const band = Math.max(6, Math.round(Math.min(spanW, spanH) * 0.055))
  const cx0 = minX + Math.round(spanW * 0.34)
  const cx1 = minX + Math.round(spanW * 0.66)
  const cy0 = minY + Math.round(spanH * 0.34)
  const cy1 = minY + Math.round(spanH * 0.66)

  const borderHist = new Map<number, number>()
  const centerHist = new Map<number, number>()
  const borderPixels: [number, number, number][] = []
  let totalCenter = 0

  const qKey16 = (r: number, g: number, b: number) =>
    ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)

  for (let y = minY; y <= maxY; y += 2) {
    for (let x = minX; x <= maxX; x += 2) {
      const idx = (y * size + x) * 4
      if (d[idx + 3] < 20) continue
      const r = d[idx]
      const g = d[idx + 1]
      const b = d[idx + 2]
      const inBorder =
        x < minX + band || x > maxX - band || y < minY + band || y > maxY - band
      if (inBorder) {
        const k = qKey16(r, g, b)
        borderHist.set(k, (borderHist.get(k) ?? 0) + 1)
        borderPixels.push([r, g, b])
      } else if (x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1) {
        const k = qKey16(r, g, b)
        centerHist.set(k, (centerHist.get(k) ?? 0) + 1)
        totalCenter++
      }
    }
  }

  const totalBorder = borderPixels.length
  if (totalBorder === 0) return

  // Cluster border colors into up to 6 distinct backdrop tones (handles dark + red patterned mats)
  const bucketSums = new Map<
    number,
    { r: number; g: number; b: number; count: number }
  >()
  for (const [r, g, b] of borderPixels) {
    const k32 = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
    const ex = bucketSums.get(k32)
    if (ex) {
      ex.r += r
      ex.g += g
      ex.b += b
      ex.count++
    } else {
      bucketSums.set(k32, { r, g, b, count: 1 })
    }
  }

  const sortedClusters = [...bucketSums.values()].sort((a, b) => b.count - a.count)
  const bgPalette: [number, number, number][] = []
  const denomC = Math.max(1, totalCenter)

  for (const cl of sortedClusters.slice(0, 10)) {
    if (cl.count < totalBorder * 0.012) continue
    const cr = cl.r / cl.count
    const cg = cl.g / cl.count
    const cb = cl.b / cl.count
    const ck = qKey16(Math.round(cr), Math.round(cg), Math.round(cb))
    const bFreq = (borderHist.get(ck) ?? 0) / totalBorder
    const cFreq = (centerHist.get(ck) ?? 0) / denomC
    // Skip colors strongly belonging to the central medal rather than backdrop
    if (cFreq > bFreq * 1.25 && cFreq > 0.025) continue
    const isColored = Math.max(cr, cg, cb) - Math.min(cr, cg, cb) > 36
    bgPalette.push([cr, cg, cb, isColored ? 1 : 0] as unknown as [number, number, number])
    if (bgPalette.length >= 6) break
  }

  if (bgPalette.length === 0 && sortedClusters[0]) {
    const cl = sortedClusters[0]
    const cr = cl.r / cl.count
    const cg = cl.g / cl.count
    const cb = cl.b / cl.count
    const isColored = Math.max(cr, cg, cb) - Math.min(cr, cg, cb) > 36
    bgPalette.push([cr, cg, cb, isColored ? 1 : 0] as unknown as [number, number, number])
  }

  const maxDist = threshold * 2.3
  const minBgDist = (r: number, g: number, b: number) => {
    let best = Infinity
    for (const entry of bgPalette) {
      const [br, bg, bb] = entry
      const dist = Math.hypot(r - br, g - bg, b - bb)
      if (dist < best) best = dist
    }
    return best
  }

  const isBgPixel = (r: number, g: number, b: number) => {
    const ck = qKey16(r, g, b)
    const bFreq = (borderHist.get(ck) ?? 0) / totalBorder
    const cFreq = (centerHist.get(ck) ?? 0) / denomC
    if (cFreq > 0.02 && cFreq > bFreq * 1.5) return false
    for (const entry of bgPalette) {
      const br = entry[0]
      const bg = entry[1]
      const bb = entry[2]
      const isColored = (entry as unknown as number[])[3] === 1
      const limit = isColored ? maxDist * 1.75 : maxDist
      if (Math.hypot(r - br, g - bg, b - bb) < limit) return true
    }
    return false
  }

  const totalPixels = size * size
  const visited = new Uint8Array(totalPixels)
  const queue = new Int32Array(totalPixels)
  let head = 0
  let tail = 0

  const trySeed = (x: number, y: number) => {
    const p = y * size + x
    if (visited[p]) return
    const idx = p * 4
    if (d[idx + 3] === 0 || isBgPixel(d[idx], d[idx + 1], d[idx + 2])) {
      visited[p] = 1
      queue[tail++] = p
    }
  }

  for (let x = 0; x < size; x++) {
    trySeed(x, 0)
    trySeed(x, size - 1)
  }
  for (let y = 1; y < size - 1; y++) {
    trySeed(0, y)
    trySeed(size - 1, y)
  }
  for (let x = minX; x <= maxX; x++) {
    trySeed(x, minY)
    trySeed(x, maxY)
  }
  for (let y = minY + 1; y < maxY; y++) {
    trySeed(minX, y)
    trySeed(maxX, y)
  }

  // BFS exterior flood fill across all background palette tones
  while (head < tail) {
    const p = queue[head++]
    const px = p % size
    const py = (p - px) / size

    const neighbors = [
      px > 0 ? p - 1 : -1,
      px < size - 1 ? p + 1 : -1,
      py > 0 ? p - size : -1,
      py < size - 1 ? p + size : -1,
    ]

    for (const np of neighbors) {
      if (np < 0 || visited[np]) continue
      const nIdx = np * 4
      if (d[nIdx + 3] === 0 || isBgPixel(d[nIdx], d[nIdx + 1], d[nIdx + 2])) {
        visited[np] = 1
        queue[tail++] = np
      }
    }
  }

  // Keep only the largest connected foreground component after a light 1-pass opening to break 1-2px mat bridges
  const fg = new Uint8Array(totalPixels)
  for (let p = 0; p < totalPixels; p++) {
    if (!visited[p] && d[p * 4 + 3] > 20) fg[p] = 1
  }

  const eroded = new Uint8Array(fg)
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x
      if (fg[p] && !(fg[p - 1] && fg[p + 1] && fg[p - size] && fg[p + size])) {
        eroded[p] = 0
      }
    }
  }

  const compId = new Int32Array(totalPixels)
  let bestCid = 0
  let bestSize = 0
  let cid = 0

  for (let p = 0; p < totalPixels; p++) {
    if (eroded[p] && compId[p] === 0) {
      cid++
      compId[p] = cid
      let qHead = 0
      let qTail = 0
      queue[qTail++] = p
      while (qHead < qTail) {
        const cp = queue[qHead++]
        const cx = cp % size
        const cy = (cp - cx) / size
        const neighbors = [
          cx > 0 ? cp - 1 : -1,
          cx < size - 1 ? cp + 1 : -1,
          cy > 0 ? cp - size : -1,
          cy < size - 1 ? cp + size : -1,
        ]
        for (const np of neighbors) {
          if (np >= 0 && eroded[np] && compId[np] === 0) {
            compId[np] = cid
            queue[qTail++] = np
          }
        }
      }
      if (qTail > bestSize) {
        bestSize = qTail
        bestCid = cid
      }
    }
  }

  if (bestCid > 0) {
    let kept = new Uint8Array(totalPixels)
    for (let p = 0; p < totalPixels; p++) {
      if (compId[p] === bestCid) kept[p] = 1
    }
    for (let pass = 0; pass < 2; pass++) {
      const nxt = new Uint8Array(kept)
      for (let y = 1; y < size - 1; y++) {
        for (let x = 1; x < size - 1; x++) {
          const p = y * size + x
          if (fg[p] && !kept[p] && (kept[p - 1] || kept[p + 1] || kept[p - size] || kept[p + size])) {
            nxt[p] = 1
          }
        }
      }
      kept = nxt
    }
    for (let p = 0; p < totalPixels; p++) {
      if (!kept[p]) {
        d[p * 4 + 3] = 0
      }
    }
  } else {
    for (let p = 0; p < totalPixels; p++) {
      if (visited[p]) d[p * 4 + 3] = 0
    }
  }

  // Soft 1px silhouette edge feathering
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x
      const idx = p * 4
      if (d[idx + 3] === 0) continue
      const touchesBg =
        d[(p - 1) * 4 + 3] === 0 ||
        d[(p + 1) * 4 + 3] === 0 ||
        d[(p - size) * 4 + 3] === 0 ||
        d[(p + size) * 4 + 3] === 0
      if (touchesBg) {
        const distBg = minBgDist(d[idx], d[idx + 1], d[idx + 2])
        if (distBg < maxDist * 1.3) {
          const factor = Math.max(0.2, (distBg - maxDist * 0.75) / (maxDist * 0.55))
          d[idx + 3] = Math.round(d[idx + 3] * Math.min(1, factor))
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0)
}

export interface ProcessedMedalAnalysis {
  faceDataUrl: string
  suggestedFinish: MetalFinish
  primaryColor: string
  secondaryColor: string
}

function rgbToHex(r: number, g: number, b: number) {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  )
}

function analyzeCanvasColors(ctx: CanvasRenderingContext2D, size: number): {
  suggestedFinish: MetalFinish
  primaryColor: string
  secondaryColor: string
} {
  const data = ctx.getImageData(0, 0, size, size).data
  let warmGoldScore = 0
  let silverScore = 0
  let bronzeScore = 0
  let greenScore = 0
  let darkScore = 0
  let counted = 0

  const buckets = new Map<string, { r: number; g: number; b: number; weight: number }>()

  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      const i = (y * size + x) * 4
      const a = data[i + 3]
      if (a < 100) continue
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      counted++

      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const sat = max === 0 ? 0 : (max - min) / max
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255

      if (sat < 0.16 && lum > 0.48) silverScore++
      else if (lum < 0.22) darkScore++
      else if (r > g && g > b && r - b > 35 && lum > 0.42) warmGoldScore++
      else if (r > g && g >= b && lum <= 0.48 && r - b > 25) bronzeScore++
      else if (g > r && g > b && sat > 0.2) greenScore++

      // Color bucket for ribbon matching (favor saturated non-gray pixels)
      const key = `${Math.floor(r / 48)}-${Math.floor(g / 48)}-${Math.floor(b / 48)}`
      const weight = 1 + sat * 4
      const existing = buckets.get(key)
      if (existing) {
        existing.r += r * weight
        existing.g += g * weight
        existing.b += b * weight
        existing.weight += weight
      } else {
        buckets.set(key, { r: r * weight, g: g * weight, b: b * weight, weight })
      }
    }
  }

  let suggestedFinish: MetalFinish = 'gold'
  if (counted > 0) {
    const scores: [MetalFinish, number][] = [
      ['gold', warmGoldScore],
      ['silver', silverScore],
      ['bronze', bronzeScore],
      ['emerald', greenScore],
      ['obsidian', darkScore * 0.65],
    ]
    scores.sort((a, b) => b[1] - a[1])
    if (scores[0][1] > counted * 0.08) {
      suggestedFinish = scores[0][0]
    }
  }

  const sortedBuckets = [...buckets.values()].sort((a, b) => b.weight - a.weight)
  const first = sortedBuckets[0]
  const second = sortedBuckets[1] ?? sortedBuckets[0]

  const primaryColor = first
    ? rgbToHex(first.r / first.weight, first.g / first.weight, first.b / first.weight)
    : '#1e3a8a'
  const secondaryColor = second
    ? rgbToHex(second.r / second.weight, second.g / second.weight, second.b / second.weight)
    : '#d4af37'

  return { suggestedFinish, primaryColor, secondaryColor }
}

interface OpaqueBounds {
  cx: number
  cy: number
  w: number
  h: number
}

const alphaBoundsCache = new Map<string, OpaqueBounds>()

function getExactOpaqueBounds(img: HTMLImageElement, cacheKey?: string): OpaqueBounds {
  if (cacheKey) {
    const cached = alphaBoundsCache.get(cacheKey)
    if (cached) return cached
  }

  const maxScan = 256
  const scale = Math.min(1, maxScan / Math.max(img.width, img.height))
  const sw = Math.max(16, Math.round(img.width * scale))
  const sh = Math.max(16, Math.round(img.height * scale))
  const c = document.createElement('canvas')
  c.width = sw
  c.height = sh
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0, sw, sh)
  const d = ctx.getImageData(0, 0, sw, sh).data

  let minX = sw
  let minY = sh
  let maxX = -1
  let maxY = -1
  let transparentCount = 0

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const a = d[(y * sw + x) * 4 + 3]
      if (a < 20) {
        transparentCount++
      } else {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }

  let result: OpaqueBounds
  if (transparentCount > sw * sh * 0.04 && maxX > minX && maxY > minY) {
    result = {
      cx: ((minX + maxX + 1) / 2 / sw) * img.width,
      cy: ((minY + maxY + 1) / 2 / sh) * img.height,
      w: Math.max(1, ((maxX - minX + 1) / sw) * img.width),
      h: Math.max(1, ((maxY - minY + 1) / sh) * img.height),
    }
  } else {
    result = {
      cx: img.width / 2,
      cy: img.height / 2,
      w: img.width,
      h: img.height,
    }
  }

  if (cacheKey) {
    if (alphaBoundsCache.size > 40) alphaBoundsCache.clear()
    alphaBoundsCache.set(cacheKey, result)
  }
  return result
}

function getExactPlacementMetrics(
  img: HTMLImageElement,
  shape: MedalShape,
  crop: CropConfig,
  cacheKey?: string
) {
  const isExactShape = shape === 'exact' || shape === 'cutout'
  const bounds = isExactShape
    ? getExactOpaqueBounds(img, cacheKey)
    : { cx: img.width / 2, cy: img.height / 2, w: img.width, h: img.height }

  const rad = (crop.rotationDeg * Math.PI) / 180
  const cosA = Math.abs(Math.cos(rad))
  const sinA = Math.abs(Math.sin(rad))
  const rotW = bounds.w * cosA + bounds.h * sinA
  const rotH = bounds.w * sinA + bounds.h * cosA

  const baseFit = isExactShape
    ? (FACE_SIZE * 0.88) / Math.max(1, rotW, rotH)
    : Math.max(FACE_SIZE / img.width, FACE_SIZE / img.height)

  return {
    bounds,
    rad,
    scale: baseFit * crop.zoom,
    centerX: FACE_SIZE / 2 + crop.offsetX * (FACE_SIZE * 0.35),
    centerY: FACE_SIZE / 2 + crop.offsetY * (FACE_SIZE * 0.35),
    isExactShape,
  }
}

export async function processMedalFaceImage(
  rawDataUrl: string,
  shape: MedalShape,
  crop: CropConfig
): Promise<ProcessedMedalAnalysis> {
  const img = await loadImage(rawDataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = FACE_SIZE
  canvas.height = FACE_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not acquire 2D canvas context')

  ctx.clearRect(0, 0, FACE_SIZE, FACE_SIZE)

  // Draw cropped/rotated image centered tightly on the isolated medal silhouette
  const workCanvas = document.createElement('canvas')
  workCanvas.width = FACE_SIZE
  workCanvas.height = FACE_SIZE
  const wCtx = workCanvas.getContext('2d')!

  const cacheKey = `${rawDataUrl.length}:${rawDataUrl.slice(0, 48)}:${rawDataUrl.slice(-32)}`
  const m = getExactPlacementMetrics(img, shape, crop, cacheKey)

  wCtx.save()
  wCtx.translate(m.centerX, m.centerY)
  wCtx.rotate(m.rad)
  wCtx.scale(m.scale, m.scale)
  wCtx.drawImage(img, -m.bounds.cx, -m.bounds.cy)
  wCtx.restore()

  if (crop.removeBg) {
    applyBackgroundKeying(wCtx, FACE_SIZE, crop.bgThreshold)
  }

  ctx.save()
  if (!m.isExactShape) {
    traceMedalShapePath(ctx, shape, FACE_SIZE, 12)
    ctx.clip()
  }
  ctx.drawImage(workCanvas, 0, 0)
  ctx.restore()

  const analysis = analyzeCanvasColors(ctx, FACE_SIZE)

  return {
    faceDataUrl: canvas.toDataURL('image/png'),
    suggestedFinish: analysis.suggestedFinish,
    primaryColor: analysis.primaryColor,
    secondaryColor: analysis.secondaryColor,
  }
}

function mapNormalizedCanvasToImagePoint(
  normX: number,
  normY: number,
  img: HTMLImageElement,
  shape: MedalShape,
  crop: CropConfig
): { ix: number; iy: number; scale: number } {
  const S = FACE_SIZE
  const m = getExactPlacementMetrics(img, shape, crop)
  const vx = (normX * S - m.centerX) / m.scale
  const vy = (normY * S - m.centerY) / m.scale
  const cosN = Math.cos(-m.rad)
  const sinN = Math.sin(-m.rad)
  return {
    ix: m.bounds.cx + vx * cosN - vy * sinN,
    iy: m.bounds.cy + vx * sinN + vy * cosN,
    scale: m.scale,
  }
}

export async function magicWandEraseAtPoint(
  baseDataUrl: string,
  normX: number,
  normY: number,
  shape: MedalShape,
  crop: CropConfig,
  tolerance = 36
): Promise<string> {
  const img = await loadImage(baseDataUrl)
  const c = document.createElement('canvas')
  c.width = img.width
  c.height = img.height
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0)

  const { ix, iy } = mapNormalizedCanvasToImagePoint(
    normX,
    normY,
    img,
    shape,
    crop
  )
  const sx = Math.round(ix)
  const sy = Math.round(iy)
  if (sx < 0 || sx >= img.width || sy < 0 || sy >= img.height) return baseDataUrl

  const imgData = ctx.getImageData(0, 0, img.width, img.height)
  const d = imgData.data
  const w = img.width
  const h = img.height
  const startIdx = (sy * w + sx) * 4
  if (d[startIdx + 3] < 10) return baseDataUrl

  const sr = d[startIdx]
  const sg = d[startIdx + 1]
  const sb = d[startIdx + 2]

  const visited = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  let qh = 0
  let qt = 0
  const startP = sy * w + sx
  visited[startP] = 1
  queue[qt++] = startP

  while (qh < qt) {
    const p = queue[qh++]
    d[p * 4 + 3] = 0
    const px = p % w
    const py = (p - px) / w
    const nbs = [
      px > 0 ? p - 1 : -1,
      px < w - 1 ? p + 1 : -1,
      py > 0 ? p - w : -1,
      py < h - 1 ? p + w : -1,
    ]
    for (const np of nbs) {
      if (np < 0 || visited[np]) continue
      const idx = np * 4
      if (d[idx + 3] < 10) continue
      const dist = Math.hypot(d[idx] - sr, d[idx + 1] - sg, d[idx + 2] - sb)
      if (dist <= tolerance) {
        visited[np] = 1
        queue[qt++] = np
      }
    }
  }

  ctx.putImageData(imgData, 0, 0)
  return c.toDataURL('image/png')
}

export async function brushEditAlphaMask(
  baseDataUrl: string,
  origRawDataUrl: string,
  fromNormX: number,
  fromNormY: number,
  toNormX: number,
  toNormY: number,
  mode: 'erase' | 'restore',
  shape: MedalShape,
  crop: CropConfig,
  brushRadiusNorm = 0.045
): Promise<string> {
  const [baseImg, origImg] = await Promise.all([
    loadImage(baseDataUrl),
    loadImage(origRawDataUrl),
  ])
  const c = document.createElement('canvas')
  c.width = baseImg.width
  c.height = baseImg.height
  const ctx = c.getContext('2d')!
  ctx.drawImage(baseImg, 0, 0)

  const p0 = mapNormalizedCanvasToImagePoint(
    fromNormX,
    fromNormY,
    baseImg,
    shape,
    crop
  )
  const p1 = mapNormalizedCanvasToImagePoint(
    toNormX,
    toNormY,
    baseImg,
    shape,
    crop
  )
  const rImg = Math.max(4, (brushRadiusNorm * FACE_SIZE) / p0.scale)

  const imgData = ctx.getImageData(0, 0, baseImg.width, baseImg.height)
  const d = imgData.data

  let origData: Uint8ClampedArray | null = null
  if (mode === 'restore') {
    const oc = document.createElement('canvas')
    oc.width = baseImg.width
    oc.height = baseImg.height
    const oCtx = oc.getContext('2d')!
    oCtx.drawImage(origImg, 0, 0, baseImg.width, baseImg.height)
    origData = oCtx.getImageData(0, 0, baseImg.width, baseImg.height).data
  }

  const minX = Math.max(0, Math.floor(Math.min(p0.ix, p1.ix) - rImg - 1))
  const maxX = Math.min(baseImg.width - 1, Math.ceil(Math.max(p0.ix, p1.ix) + rImg + 1))
  const minY = Math.max(0, Math.floor(Math.min(p0.iy, p1.iy) - rImg - 1))
  const maxY = Math.min(baseImg.height - 1, Math.ceil(Math.max(p0.iy, p1.iy) + rImg + 1))

  const dx = p1.ix - p0.ix
  const dy = p1.iy - p0.iy
  const lenSq = dx * dx + dy * dy

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const t =
        lenSq < 1e-4 ? 0 : Math.max(0, Math.min(1, ((x - p0.ix) * dx + (y - p0.iy) * dy) / lenSq))
      const dist = Math.hypot(x - (p0.ix + t * dx), y - (p0.iy + t * dy))
      if (dist <= rImg) {
        const idx = (y * baseImg.width + x) * 4
        if (mode === 'erase') {
          d[idx + 3] = 0
        } else if (origData) {
          d[idx] = origData[idx]
          d[idx + 1] = origData[idx + 1]
          d[idx + 2] = origData[idx + 2]
          d[idx + 3] = 255
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0)
  return c.toDataURL('image/png')
}

export function generateNormalMapCanvas(
  sourceImg: HTMLImageElement,
  strength = 1.35,
  smoothPasses = 2
): HTMLCanvasElement {
  const size = 256
  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = size
  srcCanvas.height = size
  const sCtx = srcCanvas.getContext('2d')!
  sCtx.drawImage(sourceImg, 0, 0, size, size)
  const src = sCtx.getImageData(0, 0, size, size).data

  let lum = new Float32Array(size * size)
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4
    const alpha = src[idx + 3] / 255
    const l = (src[idx] * 0.299 + src[idx + 1] * 0.587 + src[idx + 2] * 0.114) / 255
    lum[i] = l * alpha
  }

  // Smooth luminance field before Sobel so sensor grain/scratches never turn into noisy foil spikes
  const tmp = new Float32Array(size * size)
  for (let pass = 0; pass < smoothPasses; pass++) {
    for (let y = 0; y < size; y++) {
      const row = y * size
      for (let x = 0; x < size; x++) {
        const xm1 = x > 0 ? x - 1 : x
        const xp1 = x < size - 1 ? x + 1 : x
        tmp[row + x] = (lum[row + xm1] + lum[row + x] * 2 + lum[row + xp1]) * 0.25
      }
    }
    for (let y = 0; y < size; y++) {
      const ym1 = Math.max(0, y - 1) * size
      const y0 = y * size
      const yp1 = Math.min(size - 1, y + 1) * size
      for (let x = 0; x < size; x++) {
        lum[y0 + x] = (tmp[ym1 + x] + tmp[y0 + x] * 2 + tmp[yp1 + x]) * 0.25
      }
    }
  }

  const outCanvas = document.createElement('canvas')
  outCanvas.width = size
  outCanvas.height = size
  const oCtx = outCanvas.getContext('2d')!
  const out = oCtx.createImageData(size, size)

  const getL = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(size - 1, x))
    const cy = Math.max(0, Math.min(size - 1, y))
    return lum[cy * size + cx]
  }

  const clampSlope = (v: number) => Math.max(-0.55, Math.min(0.55, v))

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Soft Sobel gradient for natural metallic catchlights
      const tl = getL(x - 1, y - 1)
      const t = getL(x, y - 1)
      const tr = getL(x + 1, y - 1)
      const l = getL(x - 1, y)
      const r = getL(x + 1, y)
      const bl = getL(x - 1, y + 1)
      const b = getL(x, y + 1)
      const br = getL(x + 1, y + 1)

      const dx = clampSlope((tr + 2 * r + br - (tl + 2 * l + bl)) * strength * 0.5)
      const dy = clampSlope((bl + 2 * b + br - (tl + 2 * t + tr)) * strength * 0.5)
      const dz = 1.0
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz)

      const idx = (y * size + x) * 4
      out.data[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255)
      out.data[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255)
      out.data[idx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255)
      out.data[idx + 3] = 255
    }
  }
  oCtx.putImageData(out, 0, 0)
  return outCanvas
}

function computeSilhouetteRowSpans(
  img: HTMLImageElement,
  size: number
): { getSpan: (yPx: number) => { cx: number; maxW: number }; bestY: number } {
  const G = 64
  const c = document.createElement('canvas')
  c.width = G
  c.height = G
  const ctx = c.getContext('2d')!
  // Mirror horizontally to match backGeom flipX = true UV orientation
  ctx.translate(G, 0)
  ctx.scale(-1, 1)
  ctx.drawImage(img, 0, 0, G, G)
  const d = ctx.getImageData(0, 0, G, G).data

  const spans: { cx: number; w: number }[] = []
  let bestY = G / 2
  let bestScore = -1

  // Compute overall horizontal centroid of the silhouette so lines stay balanced on torso
  let sumX = 0
  let totalOpaque = 0
  for (let y = 0; y < G; y++) {
    for (let x = 0; x < G; x++) {
      if (d[(y * G + x) * 4 + 3] > 128) {
        sumX += x
        totalOpaque++
      }
    }
  }
  const centroidGx = totalOpaque > 0 ? sumX / totalOpaque : G / 2

  for (let y = 0; y < G; y++) {
    let bestStart = -1
    let bestLen = 0
    let curStart = -1
    let curLen = 0
    const runs: { start: number; len: number }[] = []
    for (let x = 0; x < G; x++) {
      const a = d[(y * G + x) * 4 + 3]
      if (a > 128) {
        if (curStart < 0) curStart = x
        curLen++
      } else {
        if (curLen > 0) runs.push({ start: curStart, len: curLen })
        curStart = -1
        curLen = 0
      }
    }
    if (curLen > 0) runs.push({ start: curStart, len: curLen })

    // Prefer the run that contains centroidGx; fallback to longest run
    const centerRun = runs.find(
      (r) => centroidGx >= r.start && centroidGx <= r.start + r.len
    )
    const chosen =
      centerRun ??
      runs.reduce<{ start: number; len: number } | null>(
        (acc, r) => (!acc || r.len > acc.len ? r : acc),
        null
      )
    if (chosen) {
      bestStart = chosen.start
      bestLen = chosen.len
    }

    const cx = bestStart >= 0 ? ((bestStart + bestLen / 2) / G) * size : size / 2
    const w = (bestLen / G) * size
    spans.push({ cx, w })

    // Favor middle vertical zone with broad opaque span
    const centerBias = 1 - Math.abs(y / G - 0.48) * 0.65
    const score = w * centerBias
    if (y > 6 && y < G - 6 && score > bestScore) {
      bestScore = score
      bestY = y
    }
  }

  const getSpan = (yPx: number) => {
    const gy = Math.max(0, Math.min(G - 1, Math.round((yPx / size) * G)))
    // Check narrow neighborhood so tall text fits cleanly at top & bottom of its line height
    let minW = spans[gy].w
    for (let dy = -1; dy <= 1; dy++) {
      const ny = Math.max(0, Math.min(G - 1, gy + dy))
      minW = Math.min(minW, spans[ny].w)
    }
    const safeW = Math.max(44, minW - 26)
    return { cx: spans[gy].cx, maxW: safeW }
  }

  return { getSpan, bestY: (bestY / G) * size }
}

export function renderEngravedBackCanvas(
  medal: Pick<
    MedalRecord,
    'title' | 'event' | 'dateEarned' | 'metric' | 'tier' | 'location' | 'notes'
  >,
  finish: MetalFinish,
  silhouetteImg?: HTMLImageElement
): HTMLCanvasElement {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  const metal = getMetalMeta(finish)
  const tier = getTierMeta(medal.tier)

  // Brushed radial base
  const grad = ctx.createRadialGradient(size * 0.35, size * 0.3, 20, size * 0.5, size * 0.5, size * 0.65)
  grad.addColorStop(0, metal.rimHex)
  grad.addColorStop(0.55, metal.colorHex)
  grad.addColorStop(1, metal.engravingColor)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  // Fine concentric brushed lathe lines
  ctx.strokeStyle = 'rgba(255,255,255,0.06)'
  ctx.lineWidth = 1
  for (let r = 18; r < size * 0.48; r += 4) {
    ctx.beginPath()
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2)
    ctx.stroke()
  }

  if (!silhouetteImg) {
    // Classic inner engraved ring for geometric coins
    ctx.strokeStyle = metal.engravingColor
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(size / 2, size / 2, size * 0.41, 0, Math.PI * 2)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(255,255,255,0.28)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(size / 2, size / 2, size * 0.422, 0, Math.PI * 2)
    ctx.stroke()
  }

  const silhouetteMetrics = silhouetteImg
    ? computeSilhouetteRowSpans(silhouetteImg, size)
    : null

  // Engraved text helper (subtle bevel shadow + crisp dark stamped ink without bloom washout)
  const drawStamped = (text: string, y: number, font: string, defaultMaxW = 340) => {
    const span = silhouetteMetrics
      ? silhouetteMetrics.getSpan(y)
      : { cx: size / 2, maxW: defaultMaxW }
    const fitW = Math.min(defaultMaxW, span.maxW)
    ctx.font = font
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    ctx.fillText(text, span.cx + 0.8, y + 1, fitW)
    ctx.fillStyle = metal.engravingColor
    ctx.fillText(text, span.cx, y, fitW)
  }

  if (silhouetteMetrics) {
    // Compact stacked layout centered around widest torso/wing band
    const cy = Math.max(195, Math.min(305, silhouetteMetrics.bestY + 26))
    drawStamped(tier.label.toUpperCase(), cy - 52, '800 16px system-ui, sans-serif', 220)
    drawStamped(medal.title || 'Untitled Medal', cy - 22, '700 24px Georgia, serif', 280)
    if (medal.metric) {
      drawStamped(medal.metric, cy + 12, '800 26px system-ui, sans-serif', 240)
    }
    if (medal.event) {
      drawStamped(medal.event, cy + 44, '700 15px system-ui, sans-serif', 240)
    }
    const footer = [medal.dateEarned, medal.location].filter(Boolean).join(' • ')
    if (footer) {
      drawStamped(footer, cy + 72, '600 13px system-ui, sans-serif', 200)
    }
    return canvas
  }

  drawStamped(tier.label.toUpperCase(), 126, '800 20px system-ui, sans-serif', 290)

  // Title (wrap up to 2 lines)
  const words = (medal.title || 'Untitled Medal').split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w
    if (candidate.length > 18 && line) {
      lines.push(line)
      line = w
    } else {
      line = candidate
    }
  }
  if (line) lines.push(line)

  const titleLines = lines.slice(0, 2)
  titleLines.forEach((l, idx) => {
    drawStamped(l, 192 + idx * 38, '700 31px Georgia, serif', 340)
  })

  if (medal.metric) {
    drawStamped(medal.metric, 286, '800 35px system-ui, sans-serif', 310)
  }

  if (medal.event) {
    drawStamped(medal.event, 336, '700 18px system-ui, sans-serif', 330)
  }

  const footer = [medal.dateEarned, medal.location].filter(Boolean).join(' • ')
  if (footer) {
    drawStamped(footer, 374, '600 16px system-ui, sans-serif', 310)
  }

  if (medal.notes) {
    const snippet = medal.notes.length > 42 ? `${medal.notes.slice(0, 39)}...` : medal.notes
    drawStamped(`"${snippet}"`, 412, 'italic 13px Georgia, serif', 270)
  }

  return canvas
}
