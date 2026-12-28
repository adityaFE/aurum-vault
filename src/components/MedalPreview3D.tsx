import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RotateCw, Repeat } from 'lucide-react'
import type { MedalRecord } from '../types/medal'
import { createMedal3DObject, type BuiltMedalObject } from '../three/medalMeshFactory'
import { createStudioEnvironmentTexture } from '../three/studioEnvironment'

interface MedalPreview3DProps {
  medal: MedalRecord
  focusSide?: 'front' | 'back'
  focusTrigger?: number
}

export function MedalPreview3D({ medal, focusSide, focusTrigger }: MedalPreview3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [autoSpin, setAutoSpin] = useState(true)
  const [showingBack, setShowingBack] = useState(false)
  const autoSpinRef = useRef(true)
  const targetRotYRef = useRef<number | null>(null)
  const builtRef = useRef<BuiltMedalObject | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)

  useEffect(() => {
    autoSpinRef.current = autoSpin
  }, [autoSpin])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(container.clientWidth || 320, container.clientHeight || 320)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    sceneRef.current = scene

    const studioEnv = createStudioEnvironmentTexture(renderer)
    scene.environment = studioEnv.envTexture

    const camera = new THREE.PerspectiveCamera(
      38,
      (container.clientWidth || 320) / (container.clientHeight || 320),
      0.1,
      50
    )
    camera.position.set(0, 0.45, 4.4)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = false
    controls.minDistance = 2.4
    controls.maxDistance = 7
    controls.target.set(0, 0.35, 0)
    controls.update()

    const keyLight = new THREE.DirectionalLight('#fff8e8', 2.2)
    keyLight.position.set(3, 5, 4)
    scene.add(keyLight)

    const rimLight = new THREE.DirectionalLight('#bae6fd', 1.05)
    rimLight.position.set(-4, 2, -3)
    scene.add(rimLight)

    const fillLight = new THREE.AmbientLight('#ffffff', 0.45)
    scene.add(fillLight)

    let resizeRaf = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(resizeRaf)
      resizeRaf = requestAnimationFrame(() => {
        if (!container) return
        const w = container.clientWidth
        const h = container.clientHeight
        if (w > 0 && h > 0) {
          camera.aspect = w / h
          camera.updateProjectionMatrix()
          renderer.setSize(w, h)
        }
      })
    })
    ro.observe(container)

    let raf = 0
    const clock = new THREE.Clock()

    const animate = () => {
      raf = requestAnimationFrame(animate)
      const dt = clock.getDelta()
      const obj = builtRef.current
      if (obj) {
        if (targetRotYRef.current !== null) {
          const diff = targetRotYRef.current - obj.group.rotation.y
          obj.group.rotation.y += diff * Math.min(1, dt * 8)
          if (Math.abs(diff) < 0.01) {
            obj.group.rotation.y = targetRotYRef.current
            targetRotYRef.current = null
          }
        } else if (autoSpinRef.current) {
          obj.group.rotation.y += dt * 0.55
        }
      }
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    return () => {
      cancelAnimationFrame(raf)
      cancelAnimationFrame(resizeRaf)
      ro.disconnect()
      controls.dispose()
      if (builtRef.current) {
        scene.remove(builtRef.current.group)
        builtRef.current.dispose()
        builtRef.current = null
      }
      studioEnv.dispose()
      renderer.dispose()
    }
  }, [])

  useEffect(() => {
    if (!focusSide) return
    setAutoSpin(false)
    const showBack = focusSide === 'back'
    setShowingBack(showBack)
    targetRotYRef.current = showBack ? Math.PI : 0
  }, [focusSide, focusTrigger])

  useEffect(() => {
    let cancelled = false
    const scene = sceneRef.current
    if (!scene) return

    const prevRotY = builtRef.current?.group.rotation.y ?? 0

    createMedal3DObject(medal).then((built) => {
      if (cancelled) {
        built.dispose()
        return
      }
      if (builtRef.current) {
        scene.remove(builtRef.current.group)
        builtRef.current.dispose()
      }
      built.group.rotation.y = prevRotY
      builtRef.current = built
      scene.add(built.group)
    })

    return () => {
      cancelled = true
    }
  }, [medal])

  const handleFlip = () => {
    setAutoSpin(false)
    const nextBack = !showingBack
    setShowingBack(nextBack)
    targetRotYRef.current = nextBack ? Math.PI : 0
  }

  return (
    <div className="preview-3d-shell">
      <div className="preview-3d-canvas" ref={containerRef} />
      <div className="preview-3d-overlay">
        <span className="preview-pill">Drag 360°</span>
        <div className="preview-actions">
          <button
            type="button"
            className={`icon-chip ${showingBack ? 'active' : ''}`}
            onClick={handleFlip}
            title="Flip between uploaded front and engraved back"
          >
            <Repeat size={14} />
            <span>{showingBack ? 'Show Front' : 'Flip Back'}</span>
          </button>
          <button
            type="button"
            className={`icon-chip ${autoSpin ? 'active' : ''}`}
            onClick={() => {
              targetRotYRef.current = null
              setAutoSpin((s) => !s)
            }}
            title="Toggle auto-rotation"
          >
            <RotateCw size={14} />
            <span>{autoSpin ? 'Spinning' : 'Spin'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
