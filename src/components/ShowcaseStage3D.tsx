import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { getMetalMeta, getTierMeta, SHOWCASE_THEMES } from '../constants/medalConfig'
import type { MedalRecord, ShowcaseLayout, ShowcaseTheme } from '../types/medal'
import { createMedal3DObject, type BuiltMedalObject } from '../three/medalMeshFactory'
import { buildSceneEnvironment, type BuiltSceneEnvironment } from '../three/sceneEnvironments'
import { createStudioEnvironmentTexture } from '../three/studioEnvironment'

export type StageCameraPreset = 'overview' | 'hero' | 'wide'

export interface ShowcaseStageHandle {
  exportMedalGlb: (medalId: string, filenameBase: string) => Promise<void>
}

interface ShowcaseStage3DProps {
  medals: MedalRecord[]
  layout: ShowcaseLayout
  theme: ShowcaseTheme
  lightAngleDeg?: number
  lightSweep?: boolean
  roomLightsBoost?: boolean
  onToggleRoomLights?: () => void
  onToggleInspectBack?: () => void
  onToggleLightSweep?: () => void
  viewportLeftInsetPx?: number
  show3dLabels?: boolean
  cameraPreset?: StageCameraPreset
  presetTrigger?: number
  bloomEnabled?: boolean
  selectedMedalId: string | null
  inspectBack: boolean
  inspectAutoSpin: boolean
  resetViewCounter: number
  onSelectMedal: (id: string | null) => void
}

interface PlacedSlot {
  medal: MedalRecord
  position: THREE.Vector3
  rotationY: number
  baseY: number
  hasStand: boolean
}

type HoverTip =
  | { kind: 'medal'; medal: MedalRecord; x: number; y: number }
  | { kind: 'prop'; title: string; subtitle: string; x: number; y: number }

function computeEffectiveStageMetrics(
  width: number,
  height: number,
  leftInsetPx: number
): { effectiveWidth: number; effectiveAspect: number; isCompactGrid: boolean } {
  const safeW = Math.max(320, width)
  const safeH = Math.max(1, height)
  const clampedInset = Math.max(0, Math.min(leftInsetPx, Math.round(safeW * 0.55)))
  const effectiveWidth = Math.max(320, safeW - clampedInset)
  return {
    effectiveWidth,
    effectiveAspect: effectiveWidth / safeH,
    isCompactGrid: effectiveWidth < 800,
  }
}

function applyCameraProjection(
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  leftInsetPx: number
) {
  if (width <= 0 || height <= 0) return
  camera.aspect = width / height
  if (Math.abs(leftInsetPx) > 0.5) {
    camera.setViewOffset(width, height, -leftInsetPx * 0.5, 0, width, height)
  } else {
    camera.clearViewOffset()
  }
  camera.updateProjectionMatrix()
}

function detachCss2DObject(label: CSS2DObject) {
  label.parent?.remove(label)
  label.element.remove()
}

function createVolumetricBeam(): {
  mesh: THREE.Mesh
  material: THREE.MeshBasicMaterial
  dispose: () => void
} {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, 'rgba(255, 245, 210, 0.24)')
  grad.addColorStop(0.5, 'rgba(255, 232, 165, 0.08)')
  grad.addColorStop(1, 'rgba(255, 224, 140, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 64, 256)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const geom = new THREE.CylinderGeometry(0.16, 1.35, 6.4, 32, 1, true)
  const material = new THREE.MeshBasicMaterial({
    map: tex,
    color: new THREE.Color('#fde68a'),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(geom, material)
  mesh.position.set(0, 4.4, 0)
  mesh.renderOrder = 2
  mesh.visible = false

  return {
    mesh,
    material,
    dispose: () => {
      tex.dispose()
      geom.dispose()
      material.dispose()
    },
  }
}

function createOverviewCss2DLabel(
  medal: MedalRecord,
  onSelect: (id: string) => void
): CSS2DObject {
  const tierMeta = getTierMeta(medal.tier)
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'spatial-badge-3d'
  btn.style.pointerEvents = 'auto'
  btn.setAttribute(
    'aria-label',
    `Inspect ${medal.title}${medal.metric ? ` (${medal.metric})` : ''} in 3D`
  )
  btn.title = `${medal.title}${medal.metric ? ` • ${medal.metric}` : ''}`

  const dot = document.createElement('span')
  dot.className = 'spatial-badge-dot'
  dot.style.backgroundColor = tierMeta.accent

  const label = document.createElement('span')
  label.className = 'spatial-badge-metric'
  if (medal.metric) {
    label.textContent = medal.metric
  } else {
    const shortTier = tierMeta.label.split(' ')[0]
    const yr = medal.dateEarned?.slice(0, 4)
    label.textContent = yr ? `${shortTier} · ${yr}` : shortTier
  }

  btn.append(dot, label)

  btn.addEventListener('pointerdown', (ev) => ev.stopPropagation())
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation()
    onSelect(medal.id)
  })

  return new CSS2DObject(btn)
}

function createInspectHotspotPin(
  tagText: string,
  detailText: string,
  variant: 'flip' | 'finish',
  onClick: () => void
): CSS2DObject {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = `spatial-hotspot-3d spatial-hotspot-${variant}`
  btn.style.pointerEvents = 'auto'
  btn.setAttribute('aria-label', `${tagText}: ${detailText}`)

  const pulse = document.createElement('span')
  pulse.className = 'hotspot-pulse'

  const copy = document.createElement('span')
  copy.className = 'hotspot-copy'
  const label = document.createElement('strong')
  label.textContent = tagText
  const sub = document.createElement('small')
  sub.textContent = detailText
  copy.append(label, sub)

  btn.append(pulse, copy)
  btn.addEventListener('pointerdown', (ev) => ev.stopPropagation())
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation()
    onClick()
  })

  return new CSS2DObject(btn)
}

function createPlaqueMesh(medal: MedalRecord, themeAccent: string): {
  mesh: THREE.Mesh
  dispose: () => void
} {
  const w = 512
  const h = 128
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, '#1e2028')
  grad.addColorStop(0.5, '#2b2d38')
  grad.addColorStop(1, '#161820')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  ctx.strokeStyle = themeAccent
  ctx.lineWidth = 6
  ctx.strokeRect(8, 8, w - 16, h - 16)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#f8fafc'
  ctx.font = medal.title.length > 20 ? '700 26px Georgia, serif' : '700 32px Georgia, serif'
  const title = medal.title.length > 34 ? `${medal.title.slice(0, 32)}...` : medal.title
  ctx.fillText(title, w / 2, 48, w - 36)

  const tier = getTierMeta(medal.tier)
  ctx.fillStyle = tier.badgeText
  ctx.font = '600 22px system-ui, sans-serif'
  const sub = [tier.label.split(' ')[0].toUpperCase(), medal.dateEarned || medal.event]
    .filter(Boolean)
    .join('  •  ')
  ctx.fillText(sub, w / 2, 88, w - 44)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const geom = new THREE.PlaneGeometry(1.5, 0.36)
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    metalness: 0.45,
    roughness: 0.35,
  })
  const mesh = new THREE.Mesh(geom, mat)
  return {
    mesh,
    dispose: () => {
      tex.dispose()
      geom.dispose()
      mat.dispose()
    },
  }
}

function computeFittedDistance(
  fovDeg: number,
  aspect: number,
  contentW: number,
  contentH: number,
  minDist: number
): number {
  const tanV = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5))
  const safeAspect = Math.max(0.38, aspect)
  const distV = (contentH * 0.5) / tanV
  const distH = (contentW * 0.5) / (tanV * safeAspect)
  return Math.max(minDist, distV * 1.18, distH * 1.16)
}

function getRackGridConfig(count: number, isPortraitStage: boolean) {
  const maxCols = count <= 3 ? Math.max(1, count) : isPortraitStage ? 2 : 4
  const rows = Math.max(1, Math.ceil(Math.max(1, count) / maxCols))
  const colSpacing = isPortraitStage ? 2.85 : 2.55
  const rowSpacing = isPortraitStage ? 3.65 : 3.25
  return { maxCols, rows, colSpacing, rowSpacing }
}

function computeOverviewCameraPose(
  medals: MedalRecord[],
  layout: ShowcaseLayout,
  effectiveAspect: number,
  isPortraitStage: boolean
): { camPos: THREE.Vector3; target: THREE.Vector3 } {
  const count = medals.length
  if (layout === 'rack') {
    const { maxCols, rows, colSpacing, rowSpacing } = getRackGridConfig(count, isPortraitStage)
    const contentW = Math.max(4.6, maxCols * colSpacing + 1.75)
    const contentH = rows * rowSpacing + 1.85
    const centerY = 1.65 + ((rows - 1) * rowSpacing) / 2 - (isPortraitStage ? 0.12 : 0)
    const minDist = Math.max(8.2, maxCols * 2.45 + rows * 1.85)
    const dist = computeFittedDistance(42, effectiveAspect, contentW, contentH, minDist)
    return {
      target: new THREE.Vector3(0, centerY, 0),
      camPos: new THREE.Vector3(0, centerY + (isPortraitStage ? 0.4 : 0.72), dist),
    }
  }
  if (layout === 'arc') {
    const radius = Math.max(4.4, count * 0.88)
    const maxSpan = Math.min(Math.PI * 1.15, Math.max(0.55, Math.max(0, count - 1) * 0.42))
    const chordW = Math.max(4.5, Math.sin(maxSpan * 0.5) * radius * 2 + 2.6)
    const dist = computeFittedDistance(
      42,
      effectiveAspect,
      chordW,
      4.4,
      Math.max(8.8, count * 1.15)
    )
    return {
      target: new THREE.Vector3(0, 1.85, 0),
      camPos: new THREE.Vector3(0, isPortraitStage ? 2.6 : 3.1, dist),
    }
  }
  const radius = Math.max(3.5, count * 0.72)
  const dist = computeFittedDistance(42, effectiveAspect, radius * 2 + 2.6, 4.4, radius + 6.4)
  return {
    target: new THREE.Vector3(0, 1.9, 0),
    camPos: new THREE.Vector3(0, isPortraitStage ? 3.0 : 3.6, dist),
  }
}

function computeInspectCameraPose(
  slot: PlacedSlot,
  carouselRotY: number,
  effectiveAspect: number
): { camPos: THREE.Vector3; targetCenter: THREE.Vector3 } {
  const facingAngle = slot.rotationY + carouselRotY
  const forward = new THREE.Vector3(Math.sin(facingAngle), 0, Math.cos(facingAngle))
  const worldPos = slot.position
    .clone()
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), carouselRotY)
    .add(forward.clone().multiplyScalar(0.68))

  const isPortrait = effectiveAspect < 0.85
  const tanV = Math.tan(THREE.MathUtils.degToRad(42 * 0.5))
  const inspectDist = isPortrait
    ? Math.min(9.4, Math.max(6.2, 1.38 / (tanV * Math.max(0.42, effectiveAspect))))
    : Math.max(8.6, 7.15 * (effectiveAspect < 1 ? Math.min(1.5, 1 / effectiveAspect) : 1.2))
  // On portrait phones, aim slightly below center so medal sits cleanly above bottom inspect HUD;
  // on desktop, aim near the ribbon+medal vertical midpoint so top ribbon clears .top-bar and base clears .inspect-hud
  const targetCenter = worldPos.clone().add(new THREE.Vector3(0, isPortrait ? -0.22 : 0.68, 0))
  const camPos = targetCenter
    .clone()
    .add(forward.multiplyScalar(inspectDist))
    .add(new THREE.Vector3(0, isPortrait ? 0.08 : 0.14, 0))

  return { camPos, targetCenter }
}

function computeMedalSlots(
  medals: MedalRecord[],
  layout: ShowcaseLayout,
  isPortraitStage: boolean
): PlacedSlot[] {
  const count = medals.length
  if (count === 0) return []

  if (layout === 'rack') {
    const { maxCols, rows, colSpacing, rowSpacing } = getRackGridConfig(count, isPortraitStage)
    const slots: PlacedSlot[] = []

    medals.forEach((medal, i) => {
      const row = Math.floor(i / maxCols)
      const col = i % maxCols
      const colsInThisRow = row === rows - 1 ? count - row * maxCols : maxCols
      const x = (col - (colsInThisRow - 1) / 2) * colSpacing
      const y = (rows - 1 - row) * rowSpacing + 1.65
      slots.push({
        medal,
        position: new THREE.Vector3(x, y, 0),
        rotationY: 0,
        baseY: y,
        hasStand: medal.design.ribbonStyle === 'none',
      })
    })
    return slots
  }

  if (layout === 'arc') {
    const radius = Math.max(4.4, count * 0.88)
    const maxSpan = Math.min(Math.PI * 1.15, Math.max(0.55, (count - 1) * 0.42))
    return medals.map((medal, i) => {
      const t = count === 1 ? 0.5 : i / (count - 1)
      const angle = (t - 0.5) * maxSpan
      const x = Math.sin(angle) * radius
      const z = -Math.cos(angle) * radius + radius * 0.72
      return {
        medal,
        position: new THREE.Vector3(x, 1.85, z),
        rotationY: -angle,
        baseY: 1.85,
        hasStand: true,
      }
    })
  }

  // 'carousel'
  const radius = Math.max(3.5, count * 0.72)
  return medals.map((medal, i) => {
    const angle = (i / count) * Math.PI * 2
    const x = Math.sin(angle) * radius
    const z = Math.cos(angle) * radius
    return {
      medal,
      position: new THREE.Vector3(x, 1.95, z),
      rotationY: angle,
      baseY: 1.95,
      hasStand: false,
    }
  })
}

export const ShowcaseStage3D = forwardRef<ShowcaseStageHandle, ShowcaseStage3DProps>(
  function ShowcaseStage3D(
    {
      medals,
      layout,
      theme,
      lightAngleDeg = 35,
      lightSweep = false,
      roomLightsBoost = true,
      onToggleRoomLights,
      onToggleInspectBack,
      onToggleLightSweep,
      viewportLeftInsetPx = 0,
      show3dLabels = true,
      cameraPreset = 'overview',
      presetTrigger = 0,
      bloomEnabled = true,
      selectedMedalId,
      inspectBack,
      inspectAutoSpin,
      resetViewCounter,
      onSelectMedal,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null)
    const [webglError, setWebglError] = useState<string | null>(null)
    const [hoverTip, setHoverTip] = useState<HoverTip | null>(null)
    const [isCompactPhone, setIsCompactPhone] = useState(() =>
      typeof window !== 'undefined'
        ? computeEffectiveStageMetrics(window.innerWidth, window.innerHeight, viewportLeftInsetPx)
            .isCompactGrid
        : false
    )

    const medalsRef = useRef(medals)
    const isCompactPhoneRef = useRef(isCompactPhone)
    const layoutRef = useRef(layout)
    const selectedIdRef = useRef(selectedMedalId)
    const inspectBackRef = useRef(inspectBack)
    const inspectAutoSpinRef = useRef(inspectAutoSpin)
    const lightSweepRef = useRef(lightSweep)
    const lightAngleRef = useRef(lightAngleDeg)
    const roomLightsBoostRef = useRef(roomLightsBoost)
    const show3dLabelsRef = useRef(show3dLabels)
    const viewportLeftInsetRef = useRef(viewportLeftInsetPx)
    const onToggleRoomLightsRef = useRef(onToggleRoomLights)
    const onToggleInspectBackRef = useRef(onToggleInspectBack)
    const onToggleLightSweepRef = useRef(onToggleLightSweep)
    const onSelectRef = useRef(onSelectMedal)

    medalsRef.current = medals
    isCompactPhoneRef.current = isCompactPhone
    layoutRef.current = layout
    selectedIdRef.current = selectedMedalId
    inspectBackRef.current = inspectBack
    inspectAutoSpinRef.current = inspectAutoSpin
    lightSweepRef.current = lightSweep
    lightAngleRef.current = lightAngleDeg
    roomLightsBoostRef.current = roomLightsBoost
    show3dLabelsRef.current = show3dLabels
    viewportLeftInsetRef.current = viewportLeftInsetPx
    onToggleRoomLightsRef.current = onToggleRoomLights
    onToggleInspectBackRef.current = onToggleInspectBack
    onToggleLightSweepRef.current = onToggleLightSweep
    onSelectRef.current = onSelectMedal

    const engineRef = useRef<{
      scene: THREE.Scene
      camera: THREE.PerspectiveCamera
      controls: OrbitControls
      renderer: THREE.WebGLRenderer
      labelRenderer: CSS2DRenderer
      stageGroup: THREE.Group
      carouselGroup: THREE.Group
      envGroup: THREE.Group
      floorMat: THREE.MeshStandardMaterial
      keyLight: THREE.DirectionalLight
      rimLight: THREE.DirectionalLight
      ambientLight: THREE.AmbientLight
      glintLight: THREE.PointLight
      glintGoalPos: THREE.Vector3
      beamMesh: THREE.Mesh
      beamMat: THREE.MeshBasicMaterial
      beamAllowed: boolean
      beamGoalPos: THREE.Vector3
      bloomPass: UnrealBloomPass | null
      composer: EffectComposer | null
      medalEntries: Map<
        string,
        {
          built: BuiltMedalObject
          slot: PlacedSlot
          localSpinY: number
          overviewLabel: CSS2DObject
        }
      >
      inspectHotspots: CSS2DObject[]
      propsDisposables: { dispose: () => void }[]
      builtEnv: BuiltSceneEnvironment | null
      hoveredId: string | null
      camGoalPos: THREE.Vector3 | null
      camGoalTarget: THREE.Vector3 | null
      defaultCamPos: THREE.Vector3
      defaultTarget: THREE.Vector3
      particles: THREE.Points | null
      currentInsetPx: number
      reducedMotion: boolean
    } | null>(null)

    useImperativeHandle(
      ref,
      () => ({
        exportMedalGlb: async (medalId: string, filenameBase: string) => {
          const entry = engineRef.current?.medalEntries.get(medalId)
          if (!entry) throw new Error('Medal 3D geometry is still loading')
          const clone = entry.built.group.clone(true)
          clone.position.set(0, 0, 0)
          clone.rotation.set(0, 0, 0)
          clone.scale.set(1, 1, 1)
          const exporter = new GLTFExporter()
          const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
            exporter.parse(
              clone,
              (res) => {
                if (res instanceof ArrayBuffer) {
                  resolve(res)
                } else {
                  const json = JSON.stringify(res)
                  resolve(new TextEncoder().encode(json).buffer)
                }
              },
              (err) => reject(err instanceof Error ? err : new Error(String(err))),
              { binary: true }
            )
          })
          const blob = new Blob([buffer], { type: 'model/gltf-binary' })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          const safeName =
            filenameBase
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '') || 'aurum-medal'
          a.download = `${safeName}.glb`
          a.click()
          window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        },
      }),
      []
    )

  // Initialize Three.js WebGL stage once
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    } catch {
      setWebglError('WebGL 3D acceleration is unavailable in this browser context.')
      return
    }

    const w = container.clientWidth || window.innerWidth
    const h = container.clientHeight || window.innerHeight
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(w, h)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    renderer.domElement.setAttribute('role', 'img')
    renderer.domElement.setAttribute(
      'aria-label',
      'Interactive 3D medal showcase. Drag to orbit, scroll to zoom, click any medal or press left and right arrow keys to inspect.'
    )

    const labelRenderer = new CSS2DRenderer()
    labelRenderer.setSize(w, h)
    labelRenderer.domElement.className = 'stage-css2d-layer'
    labelRenderer.domElement.style.position = 'absolute'
    labelRenderer.domElement.style.inset = '0'
    labelRenderer.domElement.style.pointerEvents = 'none'
    labelRenderer.domElement.style.overflow = 'hidden'
    labelRenderer.domElement.style.zIndex = '4'

    container.innerHTML = ''
    container.appendChild(renderer.domElement)
    container.appendChild(labelRenderer.domElement)

    const scene = new THREE.Scene()
    const themeMeta = SHOWCASE_THEMES.find((t) => t.id === theme) ?? SHOWCASE_THEMES[0]
    scene.background = new THREE.Color(themeMeta.bg)
    scene.fog = new THREE.FogExp2(themeMeta.fog, 0.022)

    const studioEnv = createStudioEnvironmentTexture(renderer, theme === 'ivory')
    scene.environment = studioEnv.envTexture

    const initialInset = viewportLeftInsetRef.current
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 140)
    applyCameraProjection(camera, w, h, initialInset)
    camera.position.set(0, 3.3, 10.5)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.maxPolarAngle = Math.PI * 0.54
    controls.minPolarAngle = 0.14
    controls.minDistance = 2.4
    controls.maxDistance = 54
    controls.target.set(0, 2.0, 0)
    controls.update()

    // Lights
    const ambientLight = new THREE.AmbientLight('#ffffff', 0.5)
    scene.add(ambientLight)

    const keyLight = new THREE.DirectionalLight('#fff8eb', 2.05)
    keyLight.position.set(6, 12, 9)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(2048, 2048)
    keyLight.shadow.camera.near = 1
    keyLight.shadow.camera.far = 42
    keyLight.shadow.camera.left = -14
    keyLight.shadow.camera.right = 14
    keyLight.shadow.camera.top = 14
    keyLight.shadow.camera.bottom = -4
    keyLight.shadow.normalBias = 0.02
    keyLight.shadow.bias = -0.0002
    keyLight.shadow.radius = 2.2
    scene.add(keyLight)

    const beam = createVolumetricBeam()
    beam.mesh.visible = false
    beam.material.color = new THREE.Color(themeMeta.accent)
    scene.add(beam.mesh)

    const rimLight = new THREE.DirectionalLight('#7dd3fc', 0.95)
    rimLight.position.set(-8, 6, -7)
    scene.add(rimLight)

    // Interactive cursor catchlight that smoothly glides sheen across medal metal
    const glintLight = new THREE.PointLight('#fff6df', 0.95, 22, 1.4)
    glintLight.position.set(2.5, 4.2, 6.5)
    scene.add(glintLight)

    // Textured architectural floor
    const floorGeom = new THREE.CircleGeometry(46, 72)
    const floorMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.44,
      metalness: 0.16,
    })
    const floor = new THREE.Mesh(floorGeom, floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(floor)

    // Subtle inlaid gallery ring
    const ringGeom = new THREE.RingGeometry(4.2, 4.28, 72)
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(themeMeta.accent),
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
    })
    const floorRing = new THREE.Mesh(ringGeom, ringMat)
    floorRing.rotation.x = -Math.PI / 2
    floorRing.position.y = 0.005
    scene.add(floorRing)

    // Floating dust shimmer particles
    const pCount = 90
    const pPositions = new Float32Array(pCount * 3)
    for (let i = 0; i < pCount; i++) {
      pPositions[i * 3] = (Math.random() - 0.5) * 22
      pPositions[i * 3 + 1] = 0.5 + Math.random() * 8
      pPositions[i * 3 + 2] = (Math.random() - 0.5) * 18
    }
    const pGeom = new THREE.BufferGeometry()
    pGeom.setAttribute('position', new THREE.BufferAttribute(pPositions, 3))
    const pMat = new THREE.PointsMaterial({
      color: new THREE.Color(themeMeta.accent),
      size: 0.045,
      transparent: true,
      opacity: 0.42,
    })
    const particles = new THREE.Points(pGeom, pMat)
    scene.add(particles)

    const stageGroup = new THREE.Group()
    const carouselGroup = new THREE.Group()
    const envGroup = new THREE.Group()
    stageGroup.add(carouselGroup)
    scene.add(envGroup)
    scene.add(stageGroup)

    // Subtle radial museum pool glow on floor
    const glowCanvas = document.createElement('canvas')
    glowCanvas.width = 256
    glowCanvas.height = 256
    const gCtx = glowCanvas.getContext('2d')!
    const gGrad = gCtx.createRadialGradient(128, 128, 6, 128, 128, 124)
    gGrad.addColorStop(0, 'rgba(255, 240, 200, 0.22)')
    gGrad.addColorStop(0.5, 'rgba(234, 179, 8, 0.07)')
    gGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    gCtx.fillStyle = gGrad
    gCtx.fillRect(0, 0, 256, 256)
    const glowTex = new THREE.CanvasTexture(glowCanvas)
    const glowGeom = new THREE.PlaneGeometry(16, 16)
    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      depthWrite: false,
    })
    const glowMesh = new THREE.Mesh(glowGeom, glowMat)
    glowMesh.rotation.x = -Math.PI / 2
    glowMesh.position.y = 0.008
    scene.add(glowMesh)

    // Post-processing pipeline (MSAA render target + subtle high-threshold bloom + OutputPass)
    let composer: EffectComposer | null = null
    let bloomPass: UnrealBloomPass | null = null
    let msaaTarget: THREE.WebGLRenderTarget | null = null
    try {
      msaaTarget = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: 4,
      })
      composer = new EffectComposer(renderer, msaaTarget)
      composer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      composer.setSize(w, h)
      composer.addPass(new RenderPass(scene, camera))
      bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.13, 0.32, 0.95)
      bloomPass.enabled = bloomEnabled && theme !== 'ivory'
      composer.addPass(bloomPass)
      composer.addPass(new OutputPass())
    } catch {
      composer = null
      bloomPass = null
    }

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const engine = {
      scene,
      camera,
      controls,
      renderer,
      labelRenderer,
      stageGroup,
      carouselGroup,
      envGroup,
      floorMat,
      keyLight,
      rimLight,
      ambientLight,
      glintLight,
      glintGoalPos: new THREE.Vector3(2.5, 4.2, 6.5),
      beamMesh: beam.mesh,
      beamMat: beam.material,
      beamAllowed: !themeMeta.isLight && bloomEnabled,
      beamGoalPos: new THREE.Vector3(0, 4.4, 0),
      bloomPass,
      composer,
      medalEntries: new Map<
        string,
        {
          built: BuiltMedalObject
          slot: PlacedSlot
          localSpinY: number
          overviewLabel: CSS2DObject
        }
      >(),
      inspectHotspots: [] as CSS2DObject[],
      propsDisposables: [] as { dispose: () => void }[],
      builtEnv: null as BuiltSceneEnvironment | null,
      hoveredId: null as string | null,
      camGoalPos: null as THREE.Vector3 | null,
      camGoalTarget: null as THREE.Vector3 | null,
      defaultCamPos: new THREE.Vector3(0, 3.3, 10.5),
      defaultTarget: new THREE.Vector3(0, 2.0, 0),
      particles,
      currentInsetPx: initialInset,
      reducedMotion: motionQuery.matches,
    }
    engineRef.current = engine

    const onMotionChange = (ev: MediaQueryListEvent) => {
      engine.reducedMotion = ev.matches
    }
    motionQuery.addEventListener('change', onMotionChange)

    // Cancel automatic camera glide if user grabs controls manually
    const onControlStart = () => {
      engine.camGoalPos = null
      engine.camGoalTarget = null
    }
    controls.addEventListener('start', onControlStart)

    // Pointer hover + click raycasting for both medals and interactive surrounding props
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downPos = { x: 0, y: 0 }

    const findMedalIdFromHit = (obj: THREE.Object3D | null): string | null => {
      let cur: THREE.Object3D | null = obj
      while (cur) {
        if (typeof cur.userData?.medalId === 'string') return cur.userData.medalId
        cur = cur.parent
      }
      return null
    }

    const findInteractivePropFromHit = (
      obj: THREE.Object3D | null
    ): { label: string } | null => {
      let cur: THREE.Object3D | null = obj
      while (cur) {
        if (typeof cur.userData?.interactiveProp === 'string') {
          return {
            label:
              typeof cur.userData.interactiveLabel === 'string'
                ? cur.userData.interactiveLabel
                : 'Toggle scene lighting',
          }
        }
        cur = cur.parent
      }
      return null
    }

    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1

      // Update cursor catchlight goal relative to viewing direction so metal shines naturally
      const camDir = new THREE.Vector3()
      camera.getWorldDirection(camDir)
      const camRight = new THREE.Vector3().crossVectors(camDir, camera.up).normalize()
      const focusCenter = selectedIdRef.current
        ? controls.target.clone()
        : new THREE.Vector3(0, 2.2, 0)
      const toCam = camera.position.clone().sub(focusCenter).normalize()
      engine.glintGoalPos
        .copy(focusCenter)
        .add(toCam.multiplyScalar(5.5))
        .add(camRight.multiplyScalar(pointer.x * 4.5))
        .add(new THREE.Vector3(0, pointer.y * 2.8 + 1.8, 0))

      raycaster.setFromCamera(pointer, camera)

      const medalTargets: THREE.Object3D[] = []
      engine.medalEntries.forEach((entry) => medalTargets.push(entry.built.group))
      const medalHits = raycaster.intersectObjects(medalTargets, true)
      const hitId = medalHits.length > 0 ? findMedalIdFromHit(medalHits[0].object) : null

      if (hitId) {
        engine.hoveredId = hitId
        renderer.domElement.style.cursor = 'pointer'
        const entry = engine.medalEntries.get(hitId)
        if (entry) {
          setHoverTip({
            kind: 'medal',
            medal: entry.slot.medal,
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
          })
          return
        }
      }

      engine.hoveredId = null
      const propHits = raycaster.intersectObjects(engine.envGroup.children, true)
      const hitProp = propHits.length > 0 ? findInteractivePropFromHit(propHits[0].object) : null
      if (hitProp) {
        renderer.domElement.style.cursor = 'pointer'
        setHoverTip({
          kind: 'prop',
          title: hitProp.label.replace(/^Click to toggle\s+/i, ''),
          subtitle: 'Click in 3D room to toggle lighting',
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        })
        return
      }

      renderer.domElement.style.cursor = 'grab'
      setHoverTip(null)
    }

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY }
    }

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y)
      if (dist > 6) return

      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)

      const medalTargets: THREE.Object3D[] = []
      engine.medalEntries.forEach((entry) => medalTargets.push(entry.built.group))
      const medalHits = raycaster.intersectObjects(medalTargets, true)
      const hitId = medalHits.length > 0 ? findMedalIdFromHit(medalHits[0].object) : null

      if (hitId) {
        onSelectRef.current(hitId)
        return
      }

      const propHits = raycaster.intersectObjects(engine.envGroup.children, true)
      const hitProp = propHits.length > 0 ? findInteractivePropFromHit(propHits[0].object) : null
      if (hitProp) {
        onToggleRoomLightsRef.current?.()
        return
      }

      if (selectedIdRef.current) {
        onSelectRef.current(null)
      }
    }

    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)

    let resizeRaf = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(resizeRaf)
      resizeRaf = requestAnimationFrame(() => {
        const nw = container.clientWidth
        const nh = container.clientHeight
        if (nw > 0 && nh > 0) {
          const { effectiveAspect, isCompactGrid } = computeEffectiveStageMetrics(
            nw,
            nh,
            viewportLeftInsetRef.current
          )
          if (isCompactGrid !== isCompactPhoneRef.current) {
            isCompactPhoneRef.current = isCompactGrid
            setIsCompactPhone(isCompactGrid)
          }
          applyCameraProjection(camera, nw, nh, engine.currentInsetPx)
          renderer.setSize(nw, nh)
          labelRenderer.setSize(nw, nh)
          composer?.setSize(nw, nh)

          const fitted = computeOverviewCameraPose(
            medalsRef.current,
            layoutRef.current,
            effectiveAspect,
            isCompactGrid
          )
          engine.defaultTarget.copy(fitted.target)
          engine.defaultCamPos.copy(fitted.camPos)
          if (selectedIdRef.current) {
            const entry = engine.medalEntries.get(selectedIdRef.current)
            if (entry) {
              const pose = computeInspectCameraPose(
                entry.slot,
                engine.carouselGroup.rotation.y,
                effectiveAspect
              )
              engine.camGoalTarget = pose.targetCenter
              engine.camGoalPos = pose.camPos
            }
          } else {
            engine.camGoalPos = fitted.camPos
            engine.camGoalTarget = fitted.target
          }
        }
      })
    })
    ro.observe(container)

    let raf = 0
    let isDisposed = false
    const clock = new THREE.Clock()
    const tmpLabelWorld = new THREE.Vector3()
    const tmpCarouselOrigin = new THREE.Vector3()
    const tmpRadial = new THREE.Vector3()
    const tmpToCam = new THREE.Vector3()
    const tmpActiveWorld = new THREE.Vector3()

    const animate = () => {
      if (isDisposed || document.hidden) return
      raf = requestAnimationFrame(animate)
      const dt = Math.min(0.05, clock.getDelta())
      const elapsed = clock.elapsedTime
      const allowMotion = !engine.reducedMotion

      // Smoothly shift 3D projection center when the floating drawer opens/closes
      const goalInset = viewportLeftInsetRef.current
      if (Math.abs(engine.currentInsetPx - goalInset) > 0.5) {
        engine.currentInsetPx += (goalInset - engine.currentInsetPx) * Math.min(1, dt * 10)
        if (Math.abs(engine.currentInsetPx - goalInset) <= 0.5) {
          engine.currentInsetPx = goalInset
        }
        applyCameraProjection(
          camera,
          container.clientWidth || w,
          container.clientHeight || h,
          engine.currentInsetPx
        )
      }

      // Carousel rotation when in carousel mode and nothing selected or hovered
      if (
        allowMotion &&
        layoutRef.current === 'carousel' &&
        !selectedIdRef.current &&
        !engine.hoveredId
      ) {
        engine.carouselGroup.rotation.y += dt * 0.22
      } else if (layoutRef.current !== 'carousel') {
        engine.carouselGroup.rotation.y = 0
      }

      // Animate individual medals (hover lift, selected spin/flip, gentle ambient sway)
      engine.medalEntries.forEach((entry, id) => {
        const isSelected = selectedIdRef.current === id
        const isHovered = engine.hoveredId === id
        const group = entry.built.group

        const targetScale = isSelected ? 1.12 : isHovered ? 1.07 : 1.0
        group.scale.lerp(
          new THREE.Vector3(targetScale, targetScale, targetScale),
          Math.min(1, dt * 8)
        )

        const liftY = isSelected ? 0.16 : isHovered ? 0.12 : 0
        const floatY =
          allowMotion && layoutRef.current === 'carousel' && !isSelected
            ? Math.sin(elapsed * 1.5 + entry.slot.position.x) * 0.05
            : 0
        const forwardPull = isSelected ? 0.68 : 0
        const goalX = entry.slot.position.x + Math.sin(entry.slot.rotationY) * forwardPull
        const goalZ = entry.slot.position.z + Math.cos(entry.slot.rotationY) * forwardPull
        group.position.x += (goalX - group.position.x) * Math.min(1, dt * 8)
        group.position.y +=
          (entry.slot.baseY + liftY + floatY - group.position.y) * Math.min(1, dt * 8)
        group.position.z += (goalZ - group.position.z) * Math.min(1, dt * 8)

        if (isSelected) {
          if (inspectAutoSpinRef.current && allowMotion) {
            entry.localSpinY += dt * 0.65
          } else {
            const targetSpin = inspectBackRef.current ? Math.PI : 0
            // Shortest angle interpolation
            const delta = ((targetSpin - entry.localSpinY + Math.PI * 3) % (Math.PI * 2)) - Math.PI
            entry.localSpinY += delta * Math.min(1, dt * 7)
          }
          group.rotation.y = entry.slot.rotationY + entry.localSpinY
        } else {
          entry.localSpinY += (0 - entry.localSpinY) * Math.min(1, dt * 6)
          group.rotation.y = entry.slot.rotationY + entry.localSpinY
        }
      })

      if (engine.particles && allowMotion) {
        engine.particles.rotation.y = elapsed * 0.02
      }

      if (engine.builtEnv) {
        engine.builtEnv.update(allowMotion ? elapsed : 0, roomLightsBoostRef.current)
      }

      // Smoothly sweep key light when Light Sweep is active & glide cursor glint + hero beam
      if (lightSweepRef.current && allowMotion) {
        const sweepRad = ((lightAngleRef.current + elapsed * 42) * Math.PI) / 180
        engine.keyLight.position.set(Math.sin(sweepRad) * 10.5, 11.5, Math.cos(sweepRad) * 10.5)
      }
      engine.glintLight.position.lerp(engine.glintGoalPos, Math.min(1, dt * 6))

      const beamEntry =
        (selectedIdRef.current && engine.medalEntries.get(selectedIdRef.current)) ||
        (engine.hoveredId && engine.medalEntries.get(engine.hoveredId)) ||
        null
      if (beamEntry && engine.beamAllowed) {
        beamEntry.built.group.getWorldPosition(tmpActiveWorld)
        engine.beamGoalPos.set(tmpActiveWorld.x, tmpActiveWorld.y + 2.4, tmpActiveWorld.z + 0.25)
        engine.beamMat.opacity +=
          ((selectedIdRef.current ? 0.42 : 0.28) - engine.beamMat.opacity) * Math.min(1, dt * 5)
      } else {
        engine.beamMat.opacity += (0 - engine.beamMat.opacity) * Math.min(1, dt * 6)
      }
      engine.beamMesh.visible = engine.beamAllowed && engine.beamMat.opacity > 0.005
      engine.beamMesh.position.lerp(engine.beamGoalPos, Math.min(1, dt * 5))

      // Smooth camera fly-to tween
      if (engine.camGoalPos && engine.camGoalTarget) {
        camera.position.lerp(engine.camGoalPos, Math.min(1, dt * 5.2))
        controls.target.lerp(engine.camGoalTarget, Math.min(1, dt * 5.8))
        if (
          camera.position.distanceTo(engine.camGoalPos) < 0.03 &&
          controls.target.distanceTo(engine.camGoalTarget) < 0.03
        ) {
          engine.camGoalPos = null
          engine.camGoalTarget = null
        }
      }

      // Sync spatial 3D overview tags & backside carousel occlusion
      const showOverviewLabels = show3dLabelsRef.current && !selectedIdRef.current
      engine.medalEntries.forEach((entry) => {
        const lbl = entry.overviewLabel
        lbl.visible = showOverviewLabels
        lbl.element.style.display = showOverviewLabels ? 'inline-flex' : 'none'
        if (showOverviewLabels && layoutRef.current === 'carousel') {
          lbl.getWorldPosition(tmpLabelWorld)
          engine.carouselGroup.getWorldPosition(tmpCarouselOrigin)
          tmpRadial.subVectors(tmpLabelWorld, tmpCarouselOrigin).setY(0).normalize()
          tmpToCam.subVectors(camera.position, tmpLabelWorld).setY(0).normalize()
          const facing = tmpRadial.dot(tmpToCam)
          lbl.element.style.opacity = facing > -0.1 ? '1' : '0.16'
          lbl.element.style.pointerEvents = facing > -0.1 ? 'auto' : 'none'
        } else if (showOverviewLabels) {
          lbl.element.style.opacity = '1'
          lbl.element.style.pointerEvents = 'auto'
        }
      })

      controls.update()
      if (composer) {
        composer.render()
      } else {
        renderer.render(scene, camera)
      }
      labelRenderer.render(scene, camera)
    }

    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf)
      } else if (!isDisposed) {
        clock.getDelta()
        animate()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    animate()

    return () => {
      isDisposed = true
      cancelAnimationFrame(raf)
      cancelAnimationFrame(resizeRaf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      motionQuery.removeEventListener('change', onMotionChange)
      controls.removeEventListener('start', onControlStart)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      controls.dispose()
      engine.inspectHotspots.forEach(detachCss2DObject)
      engine.inspectHotspots = []
      engine.medalEntries.forEach((entry) => {
        detachCss2DObject(entry.overviewLabel)
        entry.built.dispose()
      })
      engine.medalEntries.clear()
      engine.propsDisposables.forEach((d) => d.dispose())
      engine.builtEnv?.dispose()
      beam.dispose()
      floorGeom.dispose()
      floorMat.dispose()
      ringGeom.dispose()
      ringMat.dispose()
      pGeom.dispose()
      pMat.dispose()
      glowTex.dispose()
      glowGeom.dispose()
      glowMat.dispose()
      composer?.dispose()
      msaaTarget?.dispose()
      studioEnv.dispose()
      labelRenderer.domElement.remove()
      renderer.dispose()
      engineRef.current = null
    }
  }, [])

  // Theme, architectural room environment & post-processing updates
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const themeMeta = SHOWCASE_THEMES.find((t) => t.id === theme) ?? SHOWCASE_THEMES[0]
    engine.scene.background = new THREE.Color(themeMeta.bg)
    engine.scene.fog = new THREE.FogExp2(themeMeta.fog, themeMeta.fogDensity)
    engine.ambientLight.intensity = themeMeta.isLight ? 0.85 : 0.48
    engine.keyLight.intensity = themeMeta.isLight ? 1.85 : 2.1
    engine.rimLight.color = new THREE.Color(
      theme === 'midnight' ? '#38bdf8' : theme === 'summit' ? '#93c5fd' : themeMeta.accent
    )

    // Rebuild rich surrounding room architecture & textured floor
    engine.builtEnv?.dispose()
    engine.envGroup.clear()
    const nextEnv = buildSceneEnvironment(theme)
    engine.builtEnv = nextEnv
    engine.envGroup.add(nextEnv.group)
    engine.floorMat.map = nextEnv.floorTexture
    engine.floorMat.color = new THREE.Color('#ffffff')
    engine.floorMat.needsUpdate = true

    if (engine.bloomPass) {
      engine.bloomPass.enabled = bloomEnabled && !themeMeta.isLight
    }
    engine.beamAllowed = !themeMeta.isLight && bloomEnabled
    engine.beamMat.color = new THREE.Color(themeMeta.accent)
    if (!engine.beamAllowed) {
      engine.beamMat.opacity = 0
      engine.beamMesh.visible = false
    }
    if (engine.particles) {
      const pMat = engine.particles.material as THREE.PointsMaterial
      pMat.color = new THREE.Color(theme === 'summit' ? '#e2e8f0' : themeMeta.accent)
      pMat.opacity = theme === 'summit' ? 0.62 : themeMeta.isLight ? 0.16 : 0.4
    }
  }, [theme, bloomEnabled])

  // Interactive studio key-light sweep angle
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const rad = (lightAngleDeg * Math.PI) / 180
    engine.keyLight.position.set(Math.sin(rad) * 10.5, 11.5, Math.cos(rad) * 10.5)
  }, [lightAngleDeg])

  // Rebuild 3D medals and architectural shelves/plinths whenever medals, layout, or theme change
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return

    let cancelled = false
    const themeMeta = SHOWCASE_THEMES.find((t) => t.id === theme) ?? SHOWCASE_THEMES[0]

    // Dispose old stage furniture & medals cleanly
    engine.inspectHotspots.forEach(detachCss2DObject)
    engine.inspectHotspots = []
    engine.medalEntries.forEach((entry) => {
      detachCss2DObject(entry.overviewLabel)
      engine.carouselGroup.remove(entry.built.group)
      entry.built.dispose()
    })
    engine.medalEntries.clear()

    engine.propsDisposables.forEach((d) => d.dispose())
    engine.propsDisposables = []
    engine.carouselGroup.clear()

    const slots = computeMedalSlots(medals, layout, isCompactPhone)

    const containerEl = containerRef.current
    const cw = containerEl?.clientWidth || window.innerWidth
    const ch = containerEl?.clientHeight || window.innerHeight
    const { effectiveAspect } = computeEffectiveStageMetrics(cw, ch, viewportLeftInsetRef.current)

    // Compute aspect-fitted overview camera position based on unobscured canvas area, collection size & layout
    const fittedPose = computeOverviewCameraPose(
      medals,
      layout,
      effectiveAspect,
      isCompactPhone
    )
    engine.defaultTarget.copy(fittedPose.target)
    engine.defaultCamPos.copy(fittedPose.camPos)

    if (!selectedIdRef.current) {
      engine.camGoalPos = engine.defaultCamPos.clone()
      engine.camGoalTarget = engine.defaultTarget.clone()
    }

    // Build architectural display props
    const shelfMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(themeMeta.shelf),
      roughness: 0.55,
      metalness: 0.15,
    })
    const brassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(themeMeta.accent),
      metalness: 0.88,
      roughness: 0.24,
    })
    const plinthMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(theme === 'ivory' ? '#d4cec2' : '#181d28'),
      roughness: 0.48,
      metalness: 0.22,
    })
    engine.propsDisposables.push(shelfMat, brassMat, plinthMat)

    if (layout === 'rack' && slots.length > 0) {
      const { maxCols, rows, colSpacing, rowSpacing } = getRackGridConfig(
        medals.length,
        isCompactPhone
      )
      const boardWidth = Math.max(4.4, maxCols * colSpacing + 1.1)
      const boardHeight = rows * rowSpacing + 1.35

      const boardGeom = new THREE.BoxGeometry(boardWidth, boardHeight, 0.22)
      const board = new THREE.Mesh(boardGeom, shelfMat)
      board.position.set(0, boardHeight / 2 + 0.15, -0.34)
      board.receiveShadow = true
      board.castShadow = true
      engine.carouselGroup.add(board)

      // Brass perimeter cabinet molding + subtle bay dividers behind medals
      const crownGeom = new THREE.BoxGeometry(boardWidth + 0.34, 0.16, 0.36)
      const crown = new THREE.Mesh(crownGeom, brassMat)
      crown.position.set(0, boardHeight + 0.2, -0.28)
      crown.castShadow = true
      engine.carouselGroup.add(crown)

      const sideRailGeom = new THREE.BoxGeometry(0.1, boardHeight + 0.12, 0.3)
      for (const sx of [-1, 1]) {
        const rail = new THREE.Mesh(sideRailGeom, brassMat)
        rail.position.set(sx * (boardWidth / 2 + 0.05), boardHeight / 2 + 0.15, -0.28)
        engine.carouselGroup.add(rail)
      }

      const bayDividerGeom = new THREE.BoxGeometry(0.035, boardHeight - 0.35, 0.04)
      for (let c = 1; c < maxCols; c++) {
        const divX = (c - maxCols / 2) * colSpacing
        const div = new THREE.Mesh(bayDividerGeom, brassMat)
        div.position.set(divX, boardHeight / 2 + 0.15, -0.22)
        engine.carouselGroup.add(div)
      }

      engine.propsDisposables.push(boardGeom, crownGeom, sideRailGeom, bayDividerGeom)

      // Shelf ledges per row
      for (let r = 0; r < rows; r++) {
        const yBase = (rows - 1 - r) * rowSpacing + 0.45
        const ledgeGeom = new THREE.BoxGeometry(boardWidth + 0.18, 0.16, 0.72)
        const ledge = new THREE.Mesh(ledgeGeom, shelfMat)
        ledge.position.set(0, yBase, -0.02)
        ledge.receiveShadow = true
        ledge.castShadow = true
        engine.carouselGroup.add(ledge)

        const trimGeom = new THREE.BoxGeometry(boardWidth + 0.2, 0.04, 0.04)
        const trim = new THREE.Mesh(trimGeom, brassMat)
        trim.position.set(0, yBase + 0.06, 0.34)
        engine.carouselGroup.add(trim)

        engine.propsDisposables.push(ledgeGeom, trimGeom)
      }
    }

    if (layout === 'carousel' && slots.length > 0) {
      const radius = Math.max(3.5, medals.length * 0.72)
      const ringGeom = new THREE.TorusGeometry(radius, 0.045, 16, 96)
      const ring = new THREE.Mesh(ringGeom, brassMat)
      ring.rotation.x = Math.PI / 2
      ring.position.y = 0.22
      engine.carouselGroup.add(ring)
      engine.propsDisposables.push(ringGeom)
    }

    // Build each medal asynchronously and place onto its slot
    Promise.all(
      slots.map(async (slot) => {
        const built = await createMedal3DObject(slot.medal)
        return { slot, built }
      })
    ).then((results) => {
      if (cancelled) {
        results.forEach((r) => r.built.dispose())
        return
      }

      const pegGeom = new THREE.CylinderGeometry(0.055, 0.055, 0.36, 16)
      const standBaseGeom = new THREE.CylinderGeometry(0.55, 0.65, 0.18, 28)
      const standPillarGeom = new THREE.CylinderGeometry(0.45, 0.55, 0.75, 28)
      engine.propsDisposables.push(pegGeom, standBaseGeom, standPillarGeom)

      results.forEach(({ slot, built }) => {
        built.group.position.copy(slot.position)
        built.group.rotation.y = slot.rotationY
        engine.carouselGroup.add(built.group)

        const overviewLabel = createOverviewCss2DLabel(slot.medal, (id) =>
          onSelectRef.current(id)
        )
        overviewLabel.visible = show3dLabelsRef.current && !selectedIdRef.current
        overviewLabel.element.style.display = overviewLabel.visible ? 'inline-flex' : 'none'

        engine.medalEntries.set(slot.medal.id, {
          built,
          slot,
          localSpinY: 0,
          overviewLabel,
        })

        // Hanging peg or plinth stand + engraved brass nameplate
        const plaque = createPlaqueMesh(slot.medal, themeMeta.accent)
        engine.propsDisposables.push(plaque)

        if (layout === 'rack') {
          if (!slot.hasStand) {
            const peg = new THREE.Mesh(pegGeom, brassMat)
            peg.rotation.x = Math.PI / 2
            peg.position.set(slot.position.x, slot.position.y + 2.02, -0.14)
            engine.carouselGroup.add(peg)
          } else {
            const cradle = new THREE.Mesh(standBaseGeom, plinthMat)
            cradle.position.set(slot.position.x, slot.position.y - 1.05, 0)
            cradle.castShadow = true
            cradle.receiveShadow = true
            engine.carouselGroup.add(cradle)
          }

          plaque.mesh.position.set(slot.position.x, slot.position.y - 1.2, 0.38)
          plaque.mesh.rotation.x = -0.18
          engine.carouselGroup.add(plaque.mesh)

          overviewLabel.position.set(slot.position.x, slot.position.y - 1.56, 0.44)
          engine.carouselGroup.add(overviewLabel)
        } else if (layout === 'arc') {
          const pillar = new THREE.Mesh(standPillarGeom, plinthMat)
          pillar.position.set(slot.position.x, 0.38, slot.position.z)
          pillar.castShadow = true
          pillar.receiveShadow = true
          engine.carouselGroup.add(pillar)

          plaque.mesh.position.set(
            slot.position.x + Math.sin(slot.rotationY) * 0.56,
            0.48,
            slot.position.z + Math.cos(slot.rotationY) * 0.56
          )
          plaque.mesh.rotation.y = slot.rotationY
          engine.carouselGroup.add(plaque.mesh)

          overviewLabel.position.set(
            slot.position.x + Math.sin(slot.rotationY) * 0.64,
            0.16,
            slot.position.z + Math.cos(slot.rotationY) * 0.64
          )
          engine.carouselGroup.add(overviewLabel)
        } else {
          plaque.mesh.position.set(
            slot.position.x + Math.sin(slot.rotationY) * 0.12,
            0.48,
            slot.position.z + Math.cos(slot.rotationY) * 0.12
          )
          plaque.mesh.rotation.y = slot.rotationY
          engine.carouselGroup.add(plaque.mesh)

          overviewLabel.position.set(
            slot.position.x + Math.sin(slot.rotationY) * 0.24,
            0.16,
            slot.position.z + Math.cos(slot.rotationY) * 0.24
          )
          engine.carouselGroup.add(overviewLabel)
        }
      })

      if (selectedIdRef.current) {
        const selectedEntry = engine.medalEntries.get(selectedIdRef.current)
        if (selectedEntry) {
          const contEl = containerRef.current
          const sw = contEl?.clientWidth || window.innerWidth
          const sh = contEl?.clientHeight || window.innerHeight
          const { effectiveAspect: inspAspect } = computeEffectiveStageMetrics(
            sw,
            sh,
            viewportLeftInsetRef.current
          )
          const pose = computeInspectCameraPose(
            selectedEntry.slot,
            engine.carouselGroup.rotation.y,
            inspAspect
          )
          engine.camGoalTarget = pose.targetCenter
          engine.camGoalPos = pose.camPos
          syncInspectHotspots(
            engine,
            selectedIdRef.current,
            inspectBackRef.current,
            show3dLabelsRef.current
          )
        }
      }
    })

    return () => {
      cancelled = true
    }
  }, [medals, layout, theme, isCompactPhone])

  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    syncInspectHotspots(engine, selectedMedalId, inspectBack, show3dLabels)
  }, [selectedMedalId, inspectBack, show3dLabels, isCompactPhone])

  // Helper to attach/refresh interactive 3D Inspector Hotspots on the active medal
  const syncInspectHotspots = (
    engine: NonNullable<typeof engineRef.current>,
    targetMedalId: string | null,
    isBackFace: boolean,
    labelsVisible: boolean
  ) => {
    engine.inspectHotspots.forEach(detachCss2DObject)
    engine.inspectHotspots = []
    if (!targetMedalId || !labelsVisible) return
    const entry = engine.medalEntries.get(targetMedalId)
    if (!entry) return

    const compact = isCompactPhoneRef.current
    const medalData = entry.slot.medal
    const metal = getMetalMeta(medalData.design.metalFinish)
    const finishPin = createInspectHotspotPin(
      metal.label,
      'Tap to sweep light',
      'finish',
      () => onToggleLightSweepRef.current?.()
    )
    finishPin.position.set(compact ? 0.44 : 1.18, compact ? -0.98 : 0.16, 0.16)
    entry.built.group.add(finishPin)

    const flipPin = createInspectHotspotPin(
      isBackFace ? 'Show Front' : 'Inspect Back',
      medalData.design.backMode === 'image' ? 'Reverse photo' : 'Engraved reverse',
      'flip',
      () => onToggleInspectBackRef.current?.()
    )
    flipPin.position.set(compact ? -0.44 : -1.06, compact ? 1.14 : 0.9, 0.16)
    entry.built.group.add(flipPin)
    engine.inspectHotspots = [finishPin, flipPin]
  }

  // Refit camera pose & responsive grid when left drawer inset toggles
  useEffect(() => {
    const engine = engineRef.current
    const cont = containerRef.current
    if (!engine || !cont) return
    const nw = cont.clientWidth
    const nh = cont.clientHeight
    if (nw <= 0 || nh <= 0) return

    const { effectiveAspect, isCompactGrid } = computeEffectiveStageMetrics(
      nw,
      nh,
      viewportLeftInsetPx
    )
    if (isCompactGrid !== isCompactPhoneRef.current) {
      isCompactPhoneRef.current = isCompactGrid
      setIsCompactPhone(isCompactGrid)
    }
    const fitted = computeOverviewCameraPose(
      medalsRef.current,
      layoutRef.current,
      effectiveAspect,
      isCompactGrid
    )
    engine.defaultTarget.copy(fitted.target)
    engine.defaultCamPos.copy(fitted.camPos)
    if (selectedIdRef.current) {
      const entry = engine.medalEntries.get(selectedIdRef.current)
      if (entry) {
        const pose = computeInspectCameraPose(
          entry.slot,
          engine.carouselGroup.rotation.y,
          effectiveAspect
        )
        engine.camGoalTarget = pose.targetCenter
        engine.camGoalPos = pose.camPos
      }
    } else {
      engine.camGoalPos = fitted.camPos
      engine.camGoalTarget = fitted.target
    }
  }, [viewportLeftInsetPx])

  // Camera fly-to when selectedMedalId, cameraPreset, or resetViewCounter changes
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return

    if (!selectedMedalId) {
      const basePos = engine.defaultCamPos.clone()
      const baseTarget = engine.defaultTarget.clone()
      if (cameraPreset === 'hero') {
        engine.camGoalPos = new THREE.Vector3(-basePos.z * 0.56, basePos.y + 0.65, basePos.z * 0.88)
        engine.camGoalTarget = baseTarget
      } else if (cameraPreset === 'wide') {
        engine.camGoalPos = new THREE.Vector3(basePos.z * 0.25, basePos.y + 3.1, basePos.z * 1.55)
        engine.camGoalTarget = new THREE.Vector3(0, baseTarget.y + 0.5, 0)
      } else {
        engine.camGoalPos = basePos
        engine.camGoalTarget = baseTarget
      }
      return
    }

    const entry = engine.medalEntries.get(selectedMedalId)
    if (!entry) return

    const cont = containerRef.current
    const sw = cont?.clientWidth || window.innerWidth
    const sh = cont?.clientHeight || window.innerHeight
    const { effectiveAspect } = computeEffectiveStageMetrics(sw, sh, viewportLeftInsetRef.current)
    const pose = computeInspectCameraPose(
      entry.slot,
      engine.carouselGroup.rotation.y,
      effectiveAspect
    )
    engine.camGoalTarget = pose.targetCenter
    engine.camGoalPos = pose.camPos
  }, [selectedMedalId, resetViewCounter, cameraPreset, presetTrigger])

  if (webglError) {
    return (
      <div className="webgl-fallback">
        <p>{webglError}</p>
      </div>
    )
  }

  return (
    <div className="stage-3d-wrapper">
      <div className="stage-3d-canvas" ref={containerRef} />

      {hoverTip &&
        (hoverTip.kind === 'prop' || hoverTip.medal.id !== selectedMedalId) && (
          <div
            className="stage-hover-tooltip"
            style={{
              left: Math.min(window.innerWidth - 250, hoverTip.x + 16),
              top: Math.max(80, hoverTip.y - 12),
            }}
          >
            {hoverTip.kind === 'medal' ? (
              <>
                <span
                  className="tier-dot"
                  style={{ backgroundColor: getTierMeta(hoverTip.medal.tier).accent }}
                />
                <div>
                  <div className="tooltip-title">{hoverTip.medal.title}</div>
                  <div className="tooltip-meta">
                    {getTierMeta(hoverTip.medal.tier).label}
                    {hoverTip.medal.metric ? ` • ${hoverTip.medal.metric}` : ''}
                  </div>
                </div>
              </>
            ) : (
              <>
                <span className="tier-dot" style={{ backgroundColor: '#f5c451' }} />
                <div>
                  <div className="tooltip-title">{hoverTip.title}</div>
                  <div className="tooltip-meta">{hoverTip.subtitle}</div>
                </div>
              </>
            )}
          </div>
        )}
    </div>
  )
})
