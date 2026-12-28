import * as THREE from 'three'
import { getMetalMeta, RIBBON_PRESETS } from '../constants/medalConfig'
import type { EdgeStyle, MedalRecord, MedalShape, RibbonStyle } from '../types/medal'
import { extractExactContourFromImage } from '../utils/contourExtractor'
import {
  generateNormalMapCanvas,
  loadImage,
  renderEngravedBackCanvas,
} from '../utils/imageProcessor'

function sampleAverageMetalTone(
  img: HTMLImageElement,
  fallbackHex: string
): { lightHex: string; midHex: string; darkHex: string } {
  const S = 96
  const c = document.createElement('canvas')
  c.width = S
  c.height = S
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0, S, S)
  const d = ctx.getImageData(0, 0, S, S).data

  let rSum = 0
  let gSum = 0
  let bSum = 0
  let cnt = 0
  for (let i = 0; i < S * S; i++) {
    const idx = i * 4
    if (d[idx + 3] < 160) continue
    rSum += d[idx]
    gSum += d[idx + 1]
    bSum += d[idx + 2]
    cnt++
  }

  if (cnt < 24) {
    return { lightHex: fallbackHex, midHex: fallbackHex, darkHex: fallbackHex }
  }
  const r = rSum / cnt
  const g = gSum / cnt
  const b = bSum / cnt
  const hex = (mul: number) => {
    const cl = (v: number) =>
      Math.max(20, Math.min(242, Math.round(v * mul)))
        .toString(16)
        .padStart(2, '0')
    return `#${cl(r)}${cl(g)}${cl(b)}`
  }
  return { lightHex: hex(1.16), midHex: hex(0.98), darkHex: hex(0.76) }
}

function createSurfacePbrMaps(
  sourceImg: HTMLImageElement,
  isBareMetalPhoto: boolean
): {
  metalnessMap: THREE.CanvasTexture
  roughnessMap: THREE.CanvasTexture
} {
  const S = 256
  const srcC = document.createElement('canvas')
  srcC.width = S
  srcC.height = S
  const sCtx = srcC.getContext('2d')!
  sCtx.drawImage(sourceImg, 0, 0, S, S)
  const src = sCtx.getImageData(0, 0, S, S).data

  const mC = document.createElement('canvas')
  mC.width = S
  mC.height = S
  const mCtx = mC.getContext('2d')!
  const mOut = mCtx.createImageData(S, S)

  const rC = document.createElement('canvas')
  rC.width = S
  rC.height = S
  const rCtx = rC.getContext('2d')!
  const rOut = rCtx.createImageData(S, S)

  for (let y = 0; y < S; y++) {
    // Subtle anisotropic brushed satin grain across scanlines
    const brushWave = Math.sin(y * 1.45) * 0.018 + Math.cos(y * 0.65) * 0.012
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4
      const r = src[i]
      const g = src[i + 1]
      const b = src[i + 2]
      const maxC = Math.max(r, g, b)
      const minC = Math.min(r, g, b)
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255

      // Colorful enamel (like deep purple) stays dielectric to keep crisp pigment;
      // neutral silver/gold/pewter areas receive smooth metallic response.
      let metalVal: number
      let roughVal: number
      if (isBareMetalPhoto) {
        metalVal = Math.max(0.36, Math.min(0.62, 0.44 + (1 - sat) * 0.16))
        roughVal = Math.max(0.18, Math.min(0.34, 0.25 + brushWave + (0.5 - lum) * 0.04))
      } else {
        const isEnamel = sat > 0.26
        metalVal = isEnamel ? 0.08 : 0.42 + (1 - sat) * 0.12
        roughVal = isEnamel
          ? 0.23
          : Math.max(0.19, Math.min(0.34, 0.26 + brushWave))
      }

      const mByte = Math.round(metalVal * 255)
      const rByte = Math.round(roughVal * 255)
      mOut.data[i] = mByte
      mOut.data[i + 1] = mByte
      mOut.data[i + 2] = mByte
      mOut.data[i + 3] = 255

      rOut.data[i] = rByte
      rOut.data[i + 1] = rByte
      rOut.data[i + 2] = rByte
      rOut.data[i + 3] = 255
    }
  }

  mCtx.putImageData(mOut, 0, 0)
  rCtx.putImageData(rOut, 0, 0)

  const metalnessMap = new THREE.CanvasTexture(mC)
  const roughnessMap = new THREE.CanvasTexture(rC)
  return { metalnessMap, roughnessMap }
}

const MEDAL_RADIUS = 0.9

function createEdgeNormalTexture(style: EdgeStyle): THREE.CanvasTexture | null {
  if (style === 'smooth') return null
  const w = 256
  const h = 64
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'rgb(128,128,255)'
  ctx.fillRect(0, 0, w, h)

  if (style === 'reeded') {
    const ridges = 32
    const step = w / ridges
    for (let i = 0; i < ridges; i++) {
      const x = i * step
      const grad = ctx.createLinearGradient(x, 0, x + step, 0)
      grad.addColorStop(0, 'rgb(60,128,235)')
      grad.addColorStop(0.5, 'rgb(128,128,255)')
      grad.addColorStop(1, 'rgb(196,128,235)')
      ctx.fillStyle = grad
      ctx.fillRect(x, 0, step, h)
    }
  } else if (style === 'laurel') {
    const notches = 16
    const step = w / notches
    for (let i = 0; i < notches; i++) {
      const cx = i * step + step / 2
      ctx.fillStyle = 'rgb(85,100,235)'
      ctx.beginPath()
      ctx.ellipse(cx, h / 2, step * 0.34, h * 0.28, 0.35, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(4, 1)
  return tex
}

function srgbRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  const num = parseInt(full, 16)
  if (Number.isNaN(num)) return 0.2
  const toLin = (c8: number) => {
    const s = c8 / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  const r = toLin((num >> 16) & 255)
  const g = toLin((num >> 8) & 255)
  const b = toLin(num & 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function pickHighContrastInk(bgHex: string): { fill: string; stroke: string } {
  const lum = srgbRelativeLuminance(bgHex)
  if (lum > 0.135) {
    return { fill: '#0b1120', stroke: 'rgba(255, 255, 255, 0.55)' }
  }
  return { fill: '#ffffff', stroke: 'rgba(6, 10, 18, 0.72)' }
}

function createRibbonTexture(
  style: RibbonStyle,
  primaryHex: string,
  secondaryHex: string,
  strapText: string,
  side: 'left' | 'right',
  customTextColor?: string
): THREE.CanvasTexture {
  const w = 256
  const h = 1024
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  const preset = RIBBON_PRESETS.find((r) => r.id === style)
  const p = style === 'auto' ? primaryHex : (preset?.primary ?? primaryHex)
  const s = style === 'auto' ? secondaryHex : (preset?.secondary ?? secondaryHex)
  const centerColor = preset?.center ?? s

  ctx.fillStyle = p
  ctx.fillRect(0, 0, w, h)

  const trimmedText = strapText.trim()

  // Vertical heritage stripes (keep wide clean band when text is printed)
  if (style === 'olympic') {
    ctx.fillStyle = '#1d4ed8'
    ctx.fillRect(0, 0, w * 0.22, h)
    ctx.fillStyle = '#f8fafc'
    ctx.fillRect(w * 0.22, 0, w * 0.56, h)
    ctx.fillStyle = '#dc2626'
    ctx.fillRect(w * 0.78, 0, w * 0.22, h)
    ctx.fillStyle = '#eab308'
    ctx.fillRect(0, 0, 8, h)
    ctx.fillRect(w - 8, 0, 8, h)
  } else {
    ctx.fillStyle = s
    ctx.fillRect(8, 0, 11, h)
    ctx.fillRect(w - 19, 0, 11, h)
    if (!trimmedText) {
      ctx.fillStyle = centerColor
      ctx.fillRect(w * 0.44, 0, w * 0.12, h)
    }
  }

  // Printed event / brand text sized boldly across the strap width and unclipped along length
  if (trimmedText) {
    const centerBg = style === 'olympic' ? '#f8fafc' : p
    const autoPalette = pickHighContrastInk(centerBg)
    const inkFill = customTextColor || autoPalette.fill
    const inkStroke =
      customTextColor && srgbRelativeLuminance(customTextColor) < 0.34
        ? 'rgba(255, 255, 255, 0.55)'
        : 'rgba(6, 10, 18, 0.78)'

    const upper = trimmedText.toUpperCase()
    const formatted =
      upper.length <= 13 ? `★  ${upper}   ★   ${upper}  ★` : `★  ${upper}  ★`

    ctx.save()
    // Center slightly toward lower-middle visible portion of the strap above the clasp
    ctx.translate(w / 2, h * 0.54)
    ctx.rotate(side === 'left' ? -Math.PI / 2 : Math.PI / 2)

    const fontSize = upper.length > 26 ? 50 : upper.length > 18 ? 56 : 62
    ctx.font = `900 ${fontSize}px 'Inter', system-ui, -apple-system, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'

    const maxSpan = h * 0.84
    ctx.lineWidth = 5
    ctx.strokeStyle = inkStroke
    ctx.strokeText(formatted, 0, 0, maxSpan)

    ctx.fillStyle = inkFill
    ctx.fillText(formatted, 0, 0, maxSpan)
    ctx.restore()
  }

  // Subtle woven grosgrain horizontal ribs
  for (let y = 0; y < h; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.055)'
    ctx.fillRect(0, y, w, 2)
  }

  // Light edge depth shading without dimming the printed center lettering
  const shade = ctx.createLinearGradient(0, 0, w, 0)
  shade.addColorStop(0, 'rgba(0,0,0,0.28)')
  shade.addColorStop(0.14, 'rgba(0,0,0,0)')
  shade.addColorStop(0.86, 'rgba(0,0,0,0)')
  shade.addColorStop(1, 'rgba(0,0,0,0.28)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, w, h)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

function buildPolygonShape(sides: number, radius: number, rotationOffset: number): THREE.Shape {
  const shape = new THREE.Shape()
  for (let i = 0; i < sides; i++) {
    const angle = rotationOffset + (i * Math.PI * 2) / sides
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  return shape
}

function buildRoundedSquareShape(radius: number, cornerRadius: number): THREE.Shape {
  const s = new THREE.Shape()
  const r = cornerRadius
  const w = radius
  s.moveTo(-w + r, -w)
  s.lineTo(w - r, -w)
  s.quadraticCurveTo(w, -w, w, -w + r)
  s.lineTo(w, w - r)
  s.quadraticCurveTo(w, w, w - r, w)
  s.lineTo(-w + r, w)
  s.quadraticCurveTo(-w, w, -w, w - r)
  s.lineTo(-w, -w + r)
  s.quadraticCurveTo(-w, -w, -w + r, -w)
  return s
}

function buildShieldShape(radius: number): THREE.Shape {
  const s = new THREE.Shape()
  const top = radius * 0.94
  const bottom = -radius * 0.98
  const left = -radius * 0.86
  const right = radius * 0.86
  s.moveTo(0, top)
  s.quadraticCurveTo(radius * 0.45, top - radius * 0.12, right, top - radius * 0.24)
  s.bezierCurveTo(right, -radius * 0.25, radius * 0.52, -radius * 0.72, 0, bottom)
  s.bezierCurveTo(-radius * 0.52, -radius * 0.72, left, -radius * 0.25, left, top - radius * 0.24)
  s.quadraticCurveTo(-radius * 0.45, top - radius * 0.12, 0, top)
  return s
}

function getThreeShapeAndAnchor(
  kind: MedalShape,
  radius: number,
  faceImg?: HTMLImageElement
): { shape: THREE.Shape; topAnchor: { x: number; y: number } } {
  switch (kind) {
    case 'circle': {
      const s = new THREE.Shape()
      s.absarc(0, 0, radius, 0, Math.PI * 2, false)
      return { shape: s, topAnchor: { x: 0, y: radius } }
    }
    case 'hexagon':
      return { shape: buildPolygonShape(6, radius, Math.PI / 2), topAnchor: { x: 0, y: radius } }
    case 'octagon':
      return {
        shape: buildPolygonShape(8, radius, Math.PI / 2 + Math.PI / 8),
        topAnchor: { x: 0, y: radius },
      }
    case 'plaque':
      return {
        shape: buildRoundedSquareShape(radius * 0.9, radius * 0.16),
        topAnchor: { x: 0, y: radius * 0.9 },
      }
    case 'shield':
      return { shape: buildShieldShape(radius), topAnchor: { x: 0, y: radius * 0.92 } }
    case 'exact':
    case 'cutout':
      if (faceImg) return extractExactContourFromImage(faceImg, radius)
      return { shape: buildPolygonShape(32, radius, 0), topAnchor: { x: 0, y: radius } }
  }
}

function normalizePlanarUVs(geometry: THREE.BufferGeometry, radius: number, flipX = false) {
  const pos = geometry.attributes.position
  const uv = geometry.attributes.uv
  const span = radius * 2
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    let u = (x + radius) / span
    const v = (y + radius) / span
    if (flipX) u = 1 - u
    uv.setXY(i, u, v)
  }
  uv.needsUpdate = true
}

export interface BuiltMedalObject {
  group: THREE.Group
  dispose: () => void
}

export async function createMedal3DObject(medal: MedalRecord): Promise<BuiltMedalObject> {
  const group = new THREE.Group()
  group.name = `medal-${medal.id}`
  group.userData = { medalId: medal.id }

  const disposables: { dispose: () => void }[] = []
  const design = medal.design
  const metal = getMetalMeta(design.metalFinish)

  const faceImg = await loadImage(design.processedFaceDataUrl)
  const isExactSilhouette = design.shape === 'exact' || design.shape === 'cutout'
  const { shape: threeShape, topAnchor } = getThreeShapeAndAnchor(
    design.shape,
    MEDAL_RADIUS,
    faceImg
  )

  const depth = Math.max(0.05, Math.min(0.24, design.thickness))
  const bevel = isExactSilhouette ? 0.026 : 0.032

  // 1. Extruded Metallic Body + Edge Bevel
  const bodyGeom = new THREE.ExtrudeGeometry(threeShape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: isExactSilhouette ? bevel * 0.72 : bevel * 0.9,
    bevelOffset: isExactSilhouette ? -0.008 : 0,
    bevelSegments: 4,
    curveSegments: 56,
  })
  // Center along Z
  bodyGeom.translate(0, 0, -depth / 2)
  disposables.push(bodyGeom)

  const edgeNormal = createEdgeNormalTexture(design.edgeStyle)
  if (edgeNormal) disposables.push(edgeNormal)

  const metalBodyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(metal.colorHex),
    metalness: Math.min(0.95, metal.metalness),
    roughness: Math.max(0.16, metal.roughness),
    clearcoat: 0.22,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.35,
    normalMap: edgeNormal,
    normalScale: new THREE.Vector2(0.34, 0.34),
  })
  disposables.push(metalBodyMat)

  const bodyMesh = new THREE.Mesh(bodyGeom, metalBodyMat)
  bodyMesh.castShadow = true
  bodyMesh.receiveShadow = true
  bodyMesh.userData = { medalId: medal.id }
  group.add(bodyMesh)

  // Optional sculpted inner coin bezel ring for circular medallions
  if (design.shape === 'circle') {
    const bezelGeom = new THREE.TorusGeometry(MEDAL_RADIUS * 0.935, 0.022, 16, 64)
    const bezelMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(metal.rimHex),
      metalness: 0.97,
      roughness: 0.14,
      clearcoat: 0.55,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.6,
    })
    disposables.push(bezelGeom, bezelMat)
    const bezelZ = depth / 2 + bevel * 0.92
    const frontBezel = new THREE.Mesh(bezelGeom, bezelMat)
    frontBezel.position.z = bezelZ
    frontBezel.userData = { medalId: medal.id }
    const backBezel = new THREE.Mesh(bezelGeom, bezelMat)
    backBezel.position.z = -bezelZ
    backBezel.userData = { medalId: medal.id }
    group.add(frontBezel, backBezel)
  }

  // 2. Front Face Plate (Natural Photo Albedo + Material-Aware Metal/Enamel Sheen + Soft Catchlights)
  const faceTex = new THREE.Texture(faceImg)
  faceTex.colorSpace = THREE.SRGBColorSpace
  faceTex.needsUpdate = true
  disposables.push(faceTex)

  const frontPbr = createSurfacePbrMaps(faceImg, false)
  disposables.push(frontPbr.metalnessMap, frontPbr.roughnessMap)

  const reliefNormalCanvas = generateNormalMapCanvas(
    faceImg,
    0.45 + design.embossDepth * 0.95,
    2
  )
  const reliefNormalTex = new THREE.CanvasTexture(reliefNormalCanvas)
  disposables.push(reliefNormalTex)

  const facePlateRadius = isExactSilhouette ? MEDAL_RADIUS : MEDAL_RADIUS * 0.935
  const faceShape = isExactSilhouette
    ? threeShape
    : getThreeShapeAndAnchor(design.shape, facePlateRadius, faceImg).shape
  const frontFaceGeom = new THREE.ShapeGeometry(faceShape, 48)
  normalizePlanarUVs(frontFaceGeom, facePlateRadius, false)
  disposables.push(frontFaceGeom)

  const frontNormalAmt = Math.min(0.28, design.embossDepth * 0.28)
  const frontMat = new THREE.MeshPhysicalMaterial({
    map: faceTex,
    normalMap: design.embossDepth > 0.02 ? reliefNormalTex : null,
    normalScale: new THREE.Vector2(frontNormalAmt, frontNormalAmt),
    metalness: 1.0,
    metalnessMap: frontPbr.metalnessMap,
    roughness: 1.0,
    roughnessMap: frontPbr.roughnessMap,
    clearcoat: 0.32,
    clearcoatRoughness: 0.16,
    ior: 1.48,
    reflectivity: 0.65,
    envMapIntensity: 1.24,
    transparent: true,
    alphaTest: 0.15,
  })
  disposables.push(frontMat)

  const frontZ = depth / 2 + bevel + 0.004
  const frontMesh = new THREE.Mesh(frontFaceGeom, frontMat)
  frontMesh.position.z = frontZ
  frontMesh.userData = { medalId: medal.id }
  group.add(frontMesh)

  // 3. Back Face Plate (Custom Uploaded Photo or Engraved Metallic Reverse)
  const hasCustomBack =
    design.backMode === 'image' && Boolean(design.processedBackDataUrl)

  let backTex: THREE.Texture
  let backNormalTex: THREE.CanvasTexture | null = null
  let backMat: THREE.MeshPhysicalMaterial

  if (hasCustomBack && design.processedBackDataUrl) {
    const rawBackImg = await loadImage(design.processedBackDataUrl)
    const tone = sampleAverageMetalTone(rawBackImg, metal.colorHex)
    // Seamlessly fill edge tolerances using the back photo's own sampled natural metal tone
    const backComp = document.createElement('canvas')
    backComp.width = 512
    backComp.height = 512
    const bCtx = backComp.getContext('2d')!
    const grad = bCtx.createRadialGradient(210, 190, 32, 256, 256, 310)
    grad.addColorStop(0, tone.lightHex)
    grad.addColorStop(0.65, tone.midHex)
    grad.addColorStop(1, tone.darkHex)
    bCtx.fillStyle = grad
    bCtx.fillRect(0, 0, 512, 512)
    bCtx.drawImage(rawBackImg, 0, 0, 512, 512)

    backTex = new THREE.CanvasTexture(backComp)
    backTex.colorSpace = THREE.SRGBColorSpace
    backTex.needsUpdate = true

    const backPbr = createSurfacePbrMaps(
      backComp as unknown as HTMLImageElement,
      true
    )
    disposables.push(backPbr.metalnessMap, backPbr.roughnessMap)

    if (design.embossDepth > 0.04) {
      // Heavy smoothing removes grain/noise so only gentle light catchlights survive
      const backReliefCanvas = generateNormalMapCanvas(
        backComp as unknown as HTMLImageElement,
        0.35 + design.embossDepth * 0.65,
        3
      )
      backNormalTex = new THREE.CanvasTexture(backReliefCanvas)
    }

    const backNormalAmt = Math.min(0.11, design.embossDepth * 0.12)
    backMat = new THREE.MeshPhysicalMaterial({
      map: backTex,
      normalMap: backNormalTex,
      normalScale: new THREE.Vector2(backNormalAmt, backNormalAmt),
      metalness: 1.0,
      metalnessMap: backPbr.metalnessMap,
      roughness: 1.0,
      roughnessMap: backPbr.roughnessMap,
      clearcoat: 0.14,
      clearcoatRoughness: 0.24,
      ior: 1.46,
      reflectivity: 0.62,
      envMapIntensity: 1.28,
    })
  } else {
    const backCanvas = renderEngravedBackCanvas(
      medal,
      design.metalFinish,
      isExactSilhouette ? faceImg : undefined
    )
    backTex = new THREE.CanvasTexture(backCanvas)
    backTex.colorSpace = THREE.SRGBColorSpace

    const backNormalCanvas = generateNormalMapCanvas(
      backCanvas as unknown as HTMLImageElement,
      0.95,
      2
    )
    backNormalTex = new THREE.CanvasTexture(backNormalCanvas)

    backMat = new THREE.MeshPhysicalMaterial({
      map: backTex,
      normalMap: backNormalTex,
      normalScale: new THREE.Vector2(0.28, 0.28),
      metalness: Math.min(0.88, metal.metalness * 0.88),
      roughness: Math.max(0.2, metal.roughness + 0.05),
      clearcoat: 0.18,
      clearcoatRoughness: 0.18,
      envMapIntensity: 1.26,
    })
  }

  disposables.push(backTex)
  if (backNormalTex) disposables.push(backNormalTex)

  const backGeom = new THREE.ShapeGeometry(faceShape, 48)
  // Keep vertex XY aligned with ExtrudeGeometry (so asymmetric wings and holes match 1:1),
  // flip triangle winding & normals to face -Z cleanly, and mirror U so -Z view reads unmirrored.
  const backIdx = backGeom.getIndex()
  if (backIdx) {
    const arr = backIdx.array as Uint16Array | Uint32Array
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1]
      arr[i + 1] = arr[i + 2]
      arr[i + 2] = tmp
    }
    backIdx.needsUpdate = true
  }
  const backNorm = backGeom.attributes.normal
  for (let i = 0; i < backNorm.count; i++) {
    backNorm.setZ(i, -Math.abs(backNorm.getZ(i) || 1))
  }
  backNorm.needsUpdate = true
  normalizePlanarUVs(backGeom, facePlateRadius, true)
  disposables.push(backGeom, backMat)

  const backMesh = new THREE.Mesh(backGeom, backMat)
  backMesh.position.z = -(depth / 2 + bevel + 0.004)
  backMesh.userData = { medalId: medal.id }
  group.add(backMesh)

  // 4. Bail Ring & Clasp Hardware attached to exact top point of the 3D shape
  const bailMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(metal.rimHex),
    metalness: 0.96,
    roughness: 0.13,
    clearcoat: 0.55,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.6,
  })
  disposables.push(bailMat)

  const anchorX = Math.max(-0.42, Math.min(0.42, topAnchor.x))
  const anchorY = Math.max(0.35, topAnchor.y)
  const jumpRingGeom = new THREE.TorusGeometry(0.105, 0.026, 16, 32)
  disposables.push(jumpRingGeom)
  const jumpRing = new THREE.Mesh(jumpRingGeom, bailMat)
  jumpRing.position.set(anchorX, anchorY + 0.05, 0)
  jumpRing.rotation.y = Math.PI / 2
  jumpRing.castShadow = true
  jumpRing.userData = { medalId: medal.id }
  group.add(jumpRing)

  if (design.ribbonStyle !== 'none') {
    const claspGeom = new THREE.BoxGeometry(0.46, 0.085, 0.085)
    disposables.push(claspGeom)
    const clasp = new THREE.Mesh(claspGeom, bailMat)
    clasp.position.set(anchorX, anchorY + 0.155, 0)
    clasp.castShadow = true
    clasp.userData = { medalId: medal.id }
    group.add(clasp)

    // 5. Woven V-draped Lanyard Ribbon with Printed Event / Custom Text
    const effectiveStrapText =
      design.ribbonText !== undefined
        ? design.ribbonText
        : medal.event || medal.title || ''

    const leftTex = createRibbonTexture(
      design.ribbonStyle,
      design.ribbonPrimaryColor,
      design.ribbonSecondaryColor,
      effectiveStrapText,
      'left',
      design.ribbonTextColor
    )
    const rightTex = createRibbonTexture(
      design.ribbonStyle,
      design.ribbonPrimaryColor,
      design.ribbonSecondaryColor,
      effectiveStrapText,
      'right',
      design.ribbonTextColor
    )
    disposables.push(leftTex, rightTex)

    const leftMat = new THREE.MeshPhysicalMaterial({
      map: leftTex,
      roughness: 0.9,
      metalness: 0.02,
      sheen: 0.26,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color('#f8fafc'),
      side: THREE.DoubleSide,
    })
    const rightMat = new THREE.MeshPhysicalMaterial({
      map: rightTex,
      roughness: 0.9,
      metalness: 0.02,
      sheen: 0.26,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color('#f8fafc'),
      side: THREE.DoubleSide,
    })
    disposables.push(leftMat, rightMat)

    const stripGeom = new THREE.BoxGeometry(0.42, 1.44, 0.018)
    disposables.push(stripGeom)

    const leftStrip = new THREE.Mesh(stripGeom, leftMat)
    leftStrip.position.set(anchorX - 0.23, anchorY + 0.81, 0.01)
    leftStrip.rotation.z = 0.25
    leftStrip.rotation.y = 0.06
    leftStrip.castShadow = true
    leftStrip.userData = { medalId: medal.id }
    group.add(leftStrip)

    const rightStrip = new THREE.Mesh(stripGeom, rightMat)
    rightStrip.position.set(anchorX + 0.23, anchorY + 0.81, -0.01)
    rightStrip.rotation.z = -0.25
    rightStrip.rotation.y = -0.06
    rightStrip.castShadow = true
    rightStrip.userData = { medalId: medal.id }
    group.add(rightStrip)
  }

  return {
    group,
    dispose: () => {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
