import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/**
 * Generates an HDR studio softbox PMREM environment texture combining
 * RoomEnvironment base bounce with high-contrast jewelry softbox light strips.
 * This pushes specular highlights above 1.0 for realistic metallic & clearcoat gleam.
 */
export function createStudioEnvironmentTexture(
  renderer: THREE.WebGLRenderer,
  isDaylight = false
): { envTexture: THREE.Texture; dispose: () => void } {
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()

  const baseEnv = new RoomEnvironment()
  const studioGroup = new THREE.Group()
  const disposables: { dispose: () => void }[] = []

  const addSoftbox = (
    w: number,
    h: number,
    color: string,
    intensity: number,
    pos: [number, number, number],
    rot: [number, number, number]
  ) => {
    const geom = new THREE.PlaneGeometry(w, h)
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(geom, mat)
    mesh.position.set(...pos)
    mesh.rotation.set(...rot)
    studioGroup.add(mesh)
    disposables.push(geom, mat)
  }

  // Balanced softboxes create smooth natural metallic gleam without harsh highlight blowout
  // Overhead warm-white main softbox strip
  addSoftbox(16, 6, '#fff8eb', isDaylight ? 2.2 : 2.9, [0, 9.5, 2.5], [Math.PI / 2.3, 0, 0])
  // Left cool specular kicker strip
  addSoftbox(5.5, 12, '#e2efff', isDaylight ? 1.7 : 2.35, [-9.5, 2.8, 4.5], [0, Math.PI / 3, 0])
  // Right warm champage kicker strip
  addSoftbox(5.5, 12, '#ffedd0', isDaylight ? 1.7 : 2.45, [9.5, 2.8, 4.5], [0, -Math.PI / 3, 0])
  // Wide soft front/back bounce cards so back photos stay luminous when rotated 180°
  addSoftbox(14, 5, '#edf4ff', isDaylight ? 1.65 : 2.2, [0, 5.2, -9.5], [0.3, 0, 0])
  addSoftbox(12, 4, '#f5efe6', isDaylight ? 1.2 : 1.55, [0, -5.5, -2], [-Math.PI / 2.2, 0, 0])

  baseEnv.add(studioGroup)
  const renderTarget = pmrem.fromScene(baseEnv, 0.032)

  // Clean up temporary geometry/scene after baking PMREM
  baseEnv.remove(studioGroup)
  disposables.forEach((d) => d.dispose())
  baseEnv.dispose()
  pmrem.dispose()

  return {
    envTexture: renderTarget.texture,
    dispose: () => {
      renderTarget.dispose()
    },
  }
}
