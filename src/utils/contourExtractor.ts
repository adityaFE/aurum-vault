import * as THREE from 'three'

interface Point2D {
  x: number
  y: number
}

export interface ExtractedContourResult {
  shape: THREE.Shape
  topAnchor: { x: number; y: number }
}

function signedArea(pts: Point2D[]): number {
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    area += a.x * b.y - b.x * a.y
  }
  return area * 0.5
}

function perpDist(pt: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-9) return Math.hypot(pt.x - a.x, pt.y - a.y)
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq))
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy))
}

function simplifyRDP(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 3) return pts
  let maxD = 0
  let idx = 0
  const end = pts.length - 1
  for (let i = 1; i < end; i++) {
    const d = perpDist(pts[i], pts[0], pts[end])
    if (d > maxD) {
      maxD = d
      idx = i
    }
  }
  if (maxD > epsilon) {
    const left = simplifyRDP(pts.slice(0, idx + 1), epsilon)
    const right = simplifyRDP(pts.slice(idx), epsilon)
    return [...left.slice(0, -1), ...right]
  }
  return [pts[0], pts[end]]
}

function simplifyClosedPolygon(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 6) return pts
  // Split at furthest point from pts[0] so closed loop simplifies cleanly
  let maxDist = -1
  let splitIdx = Math.floor(pts.length / 2)
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y)
    if (d > maxDist) {
      maxDist = d
      splitIdx = i
    }
  }
  const firstHalf = simplifyRDP(pts.slice(0, splitIdx + 1), epsilon)
  const secondHalf = simplifyRDP([...pts.slice(splitIdx), pts[0]], epsilon)
  const merged = [...firstHalf.slice(0, -1), ...secondHalf.slice(0, -1)]
  return merged.length >= 3 ? merged : pts
}

function dedupeClosePoints(pts: Point2D[], minDist: number): Point2D[] {
  const out: Point2D[] = []
  for (const p of pts) {
    const prev = out[out.length - 1]
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= minDist) {
      out.push(p)
    }
  }
  if (out.length > 2) {
    const first = out[0]
    const last = out[out.length - 1]
    if (Math.hypot(first.x - last.x, first.y - last.y) < minDist) {
      out.pop()
    }
  }
  return out
}

function smoothClosedPolygon(pts: Point2D[], passes = 1): Point2D[] {
  let curr = pts
  for (let p = 0; p < passes; p++) {
    if (curr.length < 4) break
    const next: Point2D[] = []
    for (let i = 0; i < curr.length; i++) {
      const a = curr[(i - 1 + curr.length) % curr.length]
      const b = curr[i]
      const c = curr[(i + 1) % curr.length]
      next.push({
        x: a.x * 0.16 + b.x * 0.68 + c.x * 0.16,
        y: a.y * 0.16 + b.y * 0.68 + c.y * 0.16,
      })
    }
    curr = next
  }
  return curr
}

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x
    const yi = poly[i].y
    const xj = poly[j].x
    const yj = poly[j].y
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/**
 * Extracts an exact 3D extruded shape (including concave silhouettes like birds,
 * wings, beaks, stars, and interior cutout holes) from an RGBA image using
 * Marching Squares + closed contour stitching + RDP simplification.
 */
export function extractExactContourFromImage(
  img: HTMLImageElement,
  radius: number
): ExtractedContourResult {
  const G = 160
  const pad = 2
  const W = G + pad * 2
  const H = G + pad * 2

  const canvas = document.createElement('canvas')
  canvas.width = G
  canvas.height = G
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, G, G)
  ctx.drawImage(img, 0, 0, G, G)
  const rawData = ctx.getImageData(0, 0, G, G).data

  // Build padded alpha scalar field (0..255)
  const alpha = new Float32Array(W * H)
  for (let y = 0; y < G; y++) {
    for (let x = 0; x < G; x++) {
      alpha[(y + pad) * W + (x + pad)] = rawData[(y * G + x) * 4 + 3]
    }
  }

  // Light isolated-pixel despeckle to prevent stray 1px artifacts
  const thresh = 96
  const cleanAlpha = new Float32Array(alpha)
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = y * W + x
      if (alpha[idx] >= thresh) {
        let neighbors = 0
        if (alpha[idx - 1] >= thresh) neighbors++
        if (alpha[idx + 1] >= thresh) neighbors++
        if (alpha[idx - W] >= thresh) neighbors++
        if (alpha[idx + W] >= thresh) neighbors++
        if (neighbors === 0) cleanAlpha[idx] = 0
      }
    }
  }

  // Marching Squares segment table (edges: 0=top, 1=right, 2=bottom, 3=left)
  // Oriented with inside on the left so outer contours stay consistent
  const EDGE_SEGMENTS: Record<number, [number, number][]> = {
    0: [],
    1: [[3, 2]],
    2: [[2, 1]],
    3: [[3, 1]],
    4: [[1, 0]],
    5: [[3, 0], [1, 2]],
    6: [[2, 0]],
    7: [[3, 0]],
    8: [[0, 3]],
    9: [[0, 2]],
    10: [[0, 1], [2, 3]],
    11: [[0, 1]],
    12: [[1, 3]],
    13: [[1, 2]],
    14: [[2, 3]],
    15: [],
  }

  const interp = (a0: number, a1: number) => {
    const denom = a1 - a0
    if (Math.abs(denom) < 1e-3) return 0.5
    return Math.max(0.05, Math.min(0.95, (thresh - a0) / denom))
  }

  interface EdgeVertex {
    key: string
    x: number
    y: number
  }

  const adj = new Map<string, { to: EdgeVertex; used: boolean }[]>()
  const edgePoint = (cx: number, cy: number, edge: number): EdgeVertex => {
    const tl = cleanAlpha[cy * W + cx]
    const tr = cleanAlpha[cy * W + cx + 1]
    const br = cleanAlpha[(cy + 1) * W + cx + 1]
    const bl = cleanAlpha[(cy + 1) * W + cx]

    if (edge === 0) {
      return {
        key: `H:${cx},${cy}`,
        x: cx + interp(tl, tr),
        y: cy,
      }
    }
    if (edge === 1) {
      return {
        key: `V:${cx + 1},${cy}`,
        x: cx + 1,
        y: cy + interp(tr, br),
      }
    }
    if (edge === 2) {
      return {
        key: `H:${cx},${cy + 1}`,
        x: cx + interp(bl, br),
        y: cy + 1,
      }
    }
    return {
      key: `V:${cx},${cy}`,
      x: cx,
      y: cy + interp(tl, bl),
    }
  }

  const allNodes = new Map<string, EdgeVertex>()

  for (let cy = 0; cy < H - 1; cy++) {
    for (let cx = 0; cx < W - 1; cx++) {
      const tl = cleanAlpha[cy * W + cx] >= thresh ? 8 : 0
      const tr = cleanAlpha[cy * W + cx + 1] >= thresh ? 4 : 0
      const br = cleanAlpha[(cy + 1) * W + cx + 1] >= thresh ? 2 : 0
      const bl = cleanAlpha[(cy + 1) * W + cx] >= thresh ? 1 : 0
      const code = tl | tr | br | bl
      const segs = EDGE_SEGMENTS[code]
      if (!segs || segs.length === 0) continue

      for (const [eStart, eEnd] of segs) {
        const vA = edgePoint(cx, cy, eStart)
        const vB = edgePoint(cx, cy, eEnd)
        allNodes.set(vA.key, vA)
        allNodes.set(vB.key, vB)
        const list = adj.get(vA.key)
        if (list) list.push({ to: vB, used: false })
        else adj.set(vA.key, [{ to: vB, used: false }])
      }
    }
  }

  // Stitch directed segments into closed loops
  const loops: Point2D[][] = []
  for (const [startKey, startEdges] of adj.entries()) {
    for (const startEdge of startEdges) {
      if (startEdge.used) continue
      const startNode = allNodes.get(startKey)!
      const loop: Point2D[] = [{ x: startNode.x, y: startNode.y }]
      startEdge.used = true
      let currKey = startEdge.to.key
      let guard = 0
      while (currKey !== startKey && guard < W * H * 2) {
        guard++
        const node = allNodes.get(currKey)
        if (!node) break
        loop.push({ x: node.x, y: node.y })
        const nextList = adj.get(currKey)
        const nextEdge = nextList?.find((e) => !e.used)
        if (!nextEdge) break
        nextEdge.used = true
        currKey = nextEdge.to.key
      }
      if (currKey === startKey && loop.length >= 6) {
        loops.push(loop)
      }
    }
  }

  if (loops.length === 0) {
    const fallback = new THREE.Shape()
    fallback.absarc(0, 0, radius, 0, Math.PI * 2, false)
    return { shape: fallback, topAnchor: { x: 0, y: radius } }
  }

  // Convert grid coordinates to medal space [-radius, +radius]
  const toWorld = (p: Point2D): Point2D => ({
    x: ((p.x - pad) / G - 0.5) * 2 * radius,
    y: (0.5 - (p.y - pad) / G) * 2 * radius,
  })

  const worldLoops = loops
    .map((l) => l.map(toWorld))
    .map((l) => simplifyClosedPolygon(l, radius * 0.0085))
    .map((l) => smoothClosedPolygon(l, 1))
    .map((l) => dedupeClosePoints(l, radius * 0.005))
    .filter((l) => l.length >= 3)
    .map((l) => ({ pts: l, area: Math.abs(signedArea(l)) }))
    .sort((a, b) => b.area - a.area)

  const mainLoop = worldLoops[0]
  if (!mainLoop || mainLoop.area < radius * radius * 0.05) {
    const fallback = new THREE.Shape()
    fallback.absarc(0, 0, radius, 0, Math.PI * 2, false)
    return { shape: fallback, topAnchor: { x: 0, y: radius } }
  }

  // Ensure CCW winding for main outer shape
  const outerPts = THREE.ShapeUtils.isClockWise(
    mainLoop.pts.map((p) => new THREE.Vector2(p.x, p.y))
  )
    ? [...mainLoop.pts].reverse()
    : mainLoop.pts

  const shape = new THREE.Shape()
  outerPts.forEach((p, idx) => {
    if (idx === 0) shape.moveTo(p.x, p.y)
    else shape.lineTo(p.x, p.y)
  })
  shape.closePath()

  // Interior holes strictly inside the main outer polygon (e.g., cutout rings or eagle neck gap)
  for (let i = 1; i < worldLoops.length; i++) {
    const candidate = worldLoops[i]
    if (candidate.area < mainLoop.area * 0.008) continue
    if (!pointInPolygon(candidate.pts[0], outerPts)) continue
    const holePts = THREE.ShapeUtils.isClockWise(
      candidate.pts.map((p) => new THREE.Vector2(p.x, p.y))
    )
      ? candidate.pts
      : [...candidate.pts].reverse()
    const holePath = new THREE.Path()
    holePts.forEach((p, idx) => {
      if (idx === 0) holePath.moveTo(p.x, p.y)
      else holePath.lineTo(p.x, p.y)
    })
    holePath.closePath()
    shape.holes.push(holePath)
  }

  // Prefer center-top structural clasp/arch (|x| <= 0.45*R) so tall swept wingtips don't steal the clasp
  const centerTopPts = outerPts.filter((p) => Math.abs(p.x) <= radius * 0.45)
  const anchorPool = centerTopPts.length >= 3 ? centerTopPts : outerPts
  let maxY = -Infinity
  for (const p of anchorPool) {
    if (p.y > maxY) maxY = p.y
  }
  const topBand = anchorPool.filter((p) => p.y >= maxY - radius * 0.075)
  const anchorX =
    topBand.reduce((acc, p) => acc + p.x, 0) / Math.max(1, topBand.length)

  // If the top has an open U/C-buckle slot at center (e.g. open clasp prongs), seat the jump ring
  // directly onto solid center metal rather than floating inside the empty gap.
  const spinePts = anchorPool.filter((p) => Math.abs(p.x) <= radius * 0.14)
  let anchorY = maxY
  if (spinePts.length > 0) {
    let spineMaxY = -Infinity
    for (const p of spinePts) {
      if (p.y > spineMaxY) spineMaxY = p.y
    }
    if (maxY - spineMaxY > radius * 0.07) {
      anchorY = spineMaxY + radius * 0.025
    }
  }

  return {
    shape,
    topAnchor: { x: anchorX, y: anchorY },
  }
}
