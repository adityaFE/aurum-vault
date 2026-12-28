import * as THREE from 'three'
import { SHOWCASE_THEMES } from '../constants/medalConfig'
import type { ShowcaseTheme } from '../types/medal'

export interface BuiltSceneEnvironment {
  group: THREE.Group
  floorTexture: THREE.CanvasTexture
  update: (elapsed: number, accentActive: boolean) => void
  dispose: () => void
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  return [c, ctx]
}

function buildMarbleFloorTexture(darkMode: boolean, accentHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512)
  ctx.fillStyle = darkMode ? '#121722' : '#ded7c8'
  ctx.fillRect(0, 0, 512, 512)

  // Subtle tile bevel seams
  ctx.strokeStyle = darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(40,32,20,0.12)'
  ctx.lineWidth = 3
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i, 512)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, i)
    ctx.lineTo(512, i)
    ctx.stroke()
  }

  // Soft natural stone veins
  ctx.strokeStyle = darkMode ? 'rgba(228,184,75,0.08)' : 'rgba(130,110,80,0.12)'
  ctx.lineWidth = 1.6
  for (let v = 0; v < 18; v++) {
    ctx.beginPath()
    let x = ((v * 83) % 512)
    let y = ((v * 47) % 512)
    ctx.moveTo(x, y)
    for (let s = 0; s < 5; s++) {
      x += Math.sin(v * 3 + s) * 48 + 24
      y += Math.cos(v * 2 + s) * 32 + 18
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }

  // Brass corner dots at tile intersections
  ctx.fillStyle = accentHex
  ctx.globalAlpha = darkMode ? 0.25 : 0.35
  for (let y = 0; y <= 512; y += 128) {
    for (let x = 0; x <= 512; x += 128) {
      ctx.beginPath()
      ctx.arc(x, y, 3.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1

  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(9, 9)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function buildWoodParquetTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512)
  ctx.fillStyle = '#2d1c13'
  ctx.fillRect(0, 0, 512, 512)

  const pw = 64
  const ph = 128
  for (let gy = 0; gy < 512; gy += ph) {
    for (let gx = 0; gx < 512; gx += pw) {
      const shade = ((gx / pw + gy / ph) % 3) * 8 - 8
      ctx.fillStyle = `rgb(${48 + shade}, ${29 + Math.round(shade * 0.6)}, ${19 + Math.round(shade * 0.4)})`
      ctx.fillRect(gx + 1, gy + 1, pw - 2, ph - 2)
      ctx.strokeStyle = 'rgba(18,10,6,0.45)'
      ctx.lineWidth = 1
      for (let g = 0; g < 6; g++) {
        ctx.beginPath()
        ctx.moveTo(gx + 6 + g * 9, gy + 2)
        ctx.lineTo(gx + 8 + g * 9, gy + ph - 2)
        ctx.stroke()
      }
    }
  }

  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(8, 8)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function buildHexGridTexture(accentHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512)
  ctx.fillStyle = '#0b1120'
  ctx.fillRect(0, 0, 512, 512)

  const r = 42
  const dx = r * 1.5
  const dy = r * Math.sqrt(3)
  ctx.strokeStyle = accentHex
  ctx.globalAlpha = 0.24
  ctx.lineWidth = 2

  for (let row = -1; row < 10; row++) {
    for (let col = -1; col < 10; col++) {
      const cx = col * dx
      const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2)
      ctx.beginPath()
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k
        const vx = cx + Math.cos(a) * (r - 2)
        const vy = cy + Math.sin(a) * (r - 2)
        if (k === 0) ctx.moveTo(vx, vy)
        else ctx.lineTo(vx, vy)
      }
      ctx.closePath()
      ctx.stroke()
    }
  }
  ctx.globalAlpha = 1

  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(8, 8)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function buildTurfAndTrackTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 1024)
  // Striped stadium turf center
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#14301f' : '#183825'
    ctx.fillRect(0, i * 64, 1024, 64)
  }

  // Surrounding red synthetic running track oval/circle
  const cx = 512
  const cy = 512
  ctx.strokeStyle = '#7c2520'
  ctx.lineWidth = 170
  ctx.beginPath()
  ctx.arc(cx, cy, 385, 0, Math.PI * 2)
  ctx.stroke()

  // Crisp white track lane dividers
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)'
  ctx.lineWidth = 3
  for (const rad of [305, 345, 385, 425, 465]) {
    ctx.beginPath()
    ctx.arc(cx, cy, rad, 0, Math.PI * 2)
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function buildSkyDomeTexture(topHex: string, horizonHex: string, stars: boolean): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256)
  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, topHex)
  grad.addColorStop(0.55, topHex)
  grad.addColorStop(1, horizonHex)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 512, 256)

  if (stars) {
    for (let i = 0; i < 190; i++) {
      const sx = (Math.sin(i * 12.9898) * 43758.5453) % 1
      const sy = (Math.sin(i * 78.233) * 19341.123) % 1
      const px = Math.abs(sx) * 512
      const py = Math.abs(sy) * 140
      ctx.fillStyle = `rgba(255,255,255,${0.25 + (i % 5) * 0.14})`
      ctx.fillRect(px, py, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1)
    }
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function tagInteractive(obj: THREE.Object3D, label: string) {
  obj.traverse((child) => {
    child.userData = {
      ...child.userData,
      interactiveProp: 'toggle-accent',
      interactiveLabel: label,
    }
  })
}

export function buildSceneEnvironment(themeId: ShowcaseTheme): BuiltSceneEnvironment {
  const group = new THREE.Group()
  const disposables: { dispose: () => void }[] = []
  const themeMeta = SHOWCASE_THEMES.find((t) => t.id === themeId) ?? SHOWCASE_THEMES[0]

  const lightsToToggle: { light: THREE.PointLight; base: number; boost: number }[] = []
  const emissivesToToggle: { mat: THREE.MeshStandardMaterial; base: number; boost: number }[] = []
  const animTargets: { obj: THREE.Object3D; baseY: number; kind: 'flame' | 'float' | 'pulse' }[] = []

  const addD = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  // Pick floor texture per scene
  let floorTexture: THREE.CanvasTexture
  if (themeId === 'stadium') {
    floorTexture = buildTurfAndTrackTexture()
  } else if (themeId === 'atelier') {
    floorTexture = buildWoodParquetTexture()
  } else if (themeId === 'midnight') {
    floorTexture = buildHexGridTexture(themeMeta.accent)
  } else {
    floorTexture = buildMarbleFloorTexture(!themeMeta.isLight, themeMeta.accent)
  }
  addD(floorTexture)

  // Shared materials
  const accentMat = addD(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(themeMeta.accent),
      metalness: 0.85,
      roughness: 0.24,
    })
  )

  if (themeId === 'obsidian') {
    // Museum Rotunda: fluted marble columns, velvet stanchion ropes, twin brass uplight sconces
    const stoneMat = addD(
      new THREE.MeshStandardMaterial({ color: '#1b202b', roughness: 0.55, metalness: 0.14 })
    )
    const velvetMat = addD(
      new THREE.MeshStandardMaterial({ color: '#7f1d1d', roughness: 0.85, metalness: 0.05 })
    )

    // Sweeping back colonnade arc
    const colGeom = addD(new THREE.CylinderGeometry(0.42, 0.48, 8.5, 16))
    const capGeom = addD(new THREE.BoxGeometry(1.15, 0.35, 1.15))
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue
      const ang = i * 0.36
      const rad = 11.5
      const cx = Math.sin(ang) * rad
      const cz = -Math.cos(ang) * rad + 2.5
      const col = new THREE.Mesh(colGeom, stoneMat)
      col.position.set(cx, 4.25, cz)
      col.castShadow = true
      col.receiveShadow = true
      const base = new THREE.Mesh(capGeom, stoneMat)
      base.position.set(cx, 0.18, cz)
      const cap = new THREE.Mesh(capGeom, accentMat)
      cap.position.set(cx, 8.5, cz)
      group.add(col, base, cap)
    }

    // Velvet stanchion barriers framing foreground gallery walkway
    const postGeom = addD(new THREE.CylinderGeometry(0.05, 0.06, 1.05, 14))
    const postBaseGeom = addD(new THREE.CylinderGeometry(0.22, 0.25, 0.08, 18))
    for (const side of [-1, 1]) {
      for (const zPos of [3.2, 5.4]) {
        const xPos = side * 5.2
        const post = new THREE.Mesh(postGeom, accentMat)
        post.position.set(xPos, 0.54, zPos)
        const pb = new THREE.Mesh(postBaseGeom, accentMat)
        pb.position.set(xPos, 0.04, zPos)
        group.add(post, pb)
      }
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 5.2, 0.92, 3.2),
        new THREE.Vector3(side * 5.2, 0.68, 4.3),
        new THREE.Vector3(side * 5.2, 0.92, 5.4),
      ])
      const ropeGeom = addD(new THREE.TubeGeometry(curve, 16, 0.032, 8, false))
      const rope = new THREE.Mesh(ropeGeom, velvetMat)
      group.add(rope)
    }

    // Interactive twin brass floor uplight pedestals
    const pedGeom = addD(new THREE.CylinderGeometry(0.32, 0.42, 1.15, 20))
    const orbGeom = addD(new THREE.SphereGeometry(0.22, 20, 16))
    const orbMat = addD(
      new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: new THREE.Color('#f59e0b'),
        emissiveIntensity: 1.4,
        roughness: 0.2,
      })
    )
    emissivesToToggle.push({ mat: orbMat, base: 1.0, boost: 2.8 })

    for (const sx of [-5.8, 5.8]) {
      const holder = new THREE.Group()
      holder.position.set(sx, 0, 1.6)
      const ped = new THREE.Mesh(pedGeom, stoneMat)
      ped.position.y = 0.58
      ped.castShadow = true
      const trim = new THREE.Mesh(addD(new THREE.TorusGeometry(0.34, 0.03, 12, 28)), accentMat)
      trim.rotation.x = Math.PI / 2
      trim.position.y = 1.14
      const orb = new THREE.Mesh(orbGeom, orbMat)
      orb.position.y = 1.38
      const pt = new THREE.PointLight('#ffd67a', 2.4, 14, 1.5)
      pt.position.y = 1.6
      lightsToToggle.push({ light: pt, base: 1.2, boost: 5.5 })
      animTargets.push({ obj: orb, baseY: 1.38, kind: 'pulse' })
      holder.add(ped, trim, orb, pt)
      tagInteractive(holder, `Click to toggle ${themeMeta.interactiveLabel}`)
      group.add(holder)
    }
  } else if (themeId === 'stadium') {
    // Olympic Stadium: floodlight towers, concrete bowl tiers, glowing Olympic cauldron
    const skyTex = addD(buildSkyDomeTexture('#061024', '#162844', true))
    const skyMat = addD(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide }))
    const skyDome = new THREE.Mesh(addD(new THREE.SphereGeometry(52, 32, 20)), skyMat)
    group.add(skyDome)

    const bowlMat = addD(
      new THREE.MeshStandardMaterial({ color: '#1b2434', roughness: 0.78, metalness: 0.1 })
    )
    const pylonMat = addD(
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.65 })
    )
    const floodMat = addD(
      new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        emissive: new THREE.Color('#bae6fd'),
        emissiveIntensity: 2.2,
      })
    )

    // Stadium concrete bowl tiers curving behind
    for (let tier = 0; tier < 3; tier++) {
      const rIn = 17 + tier * 2.3
      const rOut = rIn + 1.9
      const segGeom = addD(new THREE.CylinderGeometry(rOut, rIn, 1.4, 36, 1, false, Math.PI * 0.65, Math.PI * 0.7))
      const seg = new THREE.Mesh(segGeom, bowlMat)
      seg.position.y = 0.7 + tier * 1.4
      group.add(seg)
    }

    // 4 Stadium Floodlight Towers
    const towerGeom = addD(new THREE.CylinderGeometry(0.22, 0.36, 14, 12))
    const bankGeom = addD(new THREE.BoxGeometry(2.6, 1.2, 0.3))
    const towerPos: [number, number, number][] = [
      [-13, -10, 0.45],
      [13, -10, -0.45],
      [-16, 4, 1.15],
      [16, 4, -1.15],
    ]
    towerPos.forEach(([tx, tz, rotY]) => {
      const tower = new THREE.Mesh(towerGeom, pylonMat)
      tower.position.set(tx, 7, tz)
      const bank = new THREE.Mesh(bankGeom, floodMat)
      bank.position.set(tx, 14, tz)
      bank.rotation.y = rotY
      bank.rotation.x = 0.35
      group.add(tower, bank)
    })

    // Interactive Twin Olympic Cauldrons with animated flames
    const bowlCauldronGeom = addD(new THREE.CylinderGeometry(0.62, 0.28, 0.55, 24))
    const stemGeom = addD(new THREE.CylinderGeometry(0.22, 0.42, 1.4, 20))
    const flameMat = addD(
      new THREE.MeshStandardMaterial({
        color: '#fde047',
        emissive: new THREE.Color('#f97316'),
        emissiveIntensity: 2.6,
        roughness: 0.25,
        transparent: true,
        opacity: 0.92,
      })
    )
    emissivesToToggle.push({ mat: flameMat, base: 1.4, boost: 3.4 })

    const flameGeom = addD(new THREE.ConeGeometry(0.32, 0.95, 14))
    for (const sx of [-5.8, 5.8]) {
      const cauldron = new THREE.Group()
      cauldron.position.set(sx, 0, 1.4)
      const stem = new THREE.Mesh(stemGeom, pylonMat)
      stem.position.y = 0.7
      const dish = new THREE.Mesh(bowlCauldronGeom, accentMat)
      dish.position.y = 1.62
      const flame = new THREE.Mesh(flameGeom, flameMat)
      flame.position.y = 2.15
      const fireLight = new THREE.PointLight('#fb923c', 3.4, 16, 1.4)
      fireLight.position.y = 2.45
      lightsToToggle.push({ light: fireLight, base: 1.6, boost: 6.5 })
      animTargets.push({ obj: flame, baseY: 2.15, kind: 'flame' })
      cauldron.add(stem, dish, flame, fireLight)
      tagInteractive(cauldron, `Click to toggle ${themeMeta.interactiveLabel}`)
      group.add(cauldron)
    }
  } else if (themeId === 'summit') {
    // Alpine Summit: star twilight sky, 360° layered mountain peaks, pine ridge & beacon lanterns
    const skyTex = addD(buildSkyDomeTexture('#0a1326', '#2b3d5c', true))
    const skyMat = addD(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide }))
    group.add(new THREE.Mesh(addD(new THREE.SphereGeometry(54, 32, 20)), skyMat))

    const peakMat = addD(
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.88, metalness: 0.08, flatShading: true })
    )
    const snowMat = addD(
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.65, metalness: 0.05, flatShading: true })
    )
    const pineMat = addD(
      new THREE.MeshStandardMaterial({ color: '#0f2922', roughness: 0.85, metalness: 0.04, flatShading: true })
    )

    // 360° distant mountain peaks
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2
      const rad = 25 + (i % 3) * 4.5
      const h = 11 + ((i * 7) % 9)
      const w = 7.5 + ((i * 3) % 4)
      const px = Math.sin(ang) * rad
      const pz = Math.cos(ang) * rad
      const mGeom = addD(new THREE.ConeGeometry(w, h, 5))
      const peak = new THREE.Mesh(mGeom, peakMat)
      peak.position.set(px, h * 0.45, pz)
      peak.rotation.y = i * 0.9
      group.add(peak)

      const cap = new THREE.Mesh(addD(new THREE.ConeGeometry(w * 0.42, h * 0.38, 5)), snowMat)
      cap.position.set(px, h * 0.72, pz)
      cap.rotation.y = i * 0.9
      group.add(cap)
    }

    // Pine silhouettes on lower ring
    const treeGeom = addD(new THREE.ConeGeometry(0.9, 3.2, 6))
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2 + 0.14
      const rad = 14 + (i % 4) * 1.4
      const tree = new THREE.Mesh(treeGeom, pineMat)
      tree.position.set(Math.sin(ang) * rad, 1.5, Math.cos(ang) * rad)
      group.add(tree)
    }

    // Interactive warm Summit Beacon Lanterns
    const postMat = addD(new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.5, roughness: 0.45 }))
    const glowMat = addD(
      new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: new THREE.Color('#f59e0b'),
        emissiveIntensity: 2.2,
      })
    )
    emissivesToToggle.push({ mat: glowMat, base: 1.0, boost: 3.0 })

    for (const sx of [-5.4, 5.4]) {
      const lantern = new THREE.Group()
      lantern.position.set(sx, 0, 1.6)
      const base = new THREE.Mesh(addD(new THREE.BoxGeometry(0.7, 0.9, 0.7)), peakMat)
      base.position.y = 0.45
      const frame = new THREE.Mesh(addD(new THREE.BoxGeometry(0.45, 0.65, 0.45)), postMat)
      frame.position.y = 1.22
      const glass = new THREE.Mesh(addD(new THREE.OctahedronGeometry(0.24, 0)), glowMat)
      glass.position.y = 1.25
      const roof = new THREE.Mesh(addD(new THREE.ConeGeometry(0.42, 0.3, 4)), accentMat)
      roof.position.y = 1.68
      roof.rotation.y = Math.PI / 4
      const bLight = new THREE.PointLight('#fbbf24', 2.8, 15, 1.5)
      bLight.position.y = 1.4
      lightsToToggle.push({ light: bLight, base: 1.1, boost: 5.5 })
      animTargets.push({ obj: glass, baseY: 1.25, kind: 'pulse' })
      lantern.add(base, frame, glass, roof, bLight)
      tagInteractive(lantern, `Click to toggle ${themeMeta.interactiveLabel}`)
      group.add(lantern)
    }
  } else if (themeId === 'atelier') {
    // Walnut Study: mahogany wainscot panels, crimson felt carpet runner, twin emerald banker's lamps
    const woodMat = addD(
      new THREE.MeshStandardMaterial({ color: '#3b2416', roughness: 0.46, metalness: 0.1 })
    )
    const rugMat = addD(
      new THREE.MeshStandardMaterial({ color: '#6b141a', roughness: 0.92, metalness: 0.02 })
    )
    const shadeMat = addD(
      new THREE.MeshStandardMaterial({
        color: '#065f46',
        emissive: new THREE.Color('#10b981'),
        emissiveIntensity: 1.15,
        roughness: 0.25,
      })
    )
    emissivesToToggle.push({ mat: shadeMat, base: 0.65, boost: 2.0 })

    // Wainscot library back alcove wings
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(addD(new THREE.BoxGeometry(5.5, 7.2, 0.35)), woodMat)
      panel.position.set(side * 8.2, 3.6, -2.5)
      panel.rotation.y = -side * 0.45
      panel.receiveShadow = true
      const rail = new THREE.Mesh(addD(new THREE.BoxGeometry(5.6, 0.12, 0.4)), accentMat)
      rail.position.set(side * 8.2, 2.2, -2.5)
      rail.rotation.y = -side * 0.45
      group.add(panel, rail)
    }

    // Crimson felt gallery carpet runner
    const rug = new THREE.Mesh(addD(new THREE.BoxGeometry(7.2, 0.03, 14)), rugMat)
    rug.position.set(0, 0.016, 4.5)
    rug.receiveShadow = true
    group.add(rug)

    // Interactive twin Brass Banker's Lamps on oak side tables
    for (const sx of [-5.2, 5.2]) {
      const lamp = new THREE.Group()
      lamp.position.set(sx, 0, 1.4)
      const table = new THREE.Mesh(addD(new THREE.CylinderGeometry(0.42, 0.36, 1.15, 20)), woodMat)
      table.position.y = 0.58
      const stem = new THREE.Mesh(addD(new THREE.CylinderGeometry(0.05, 0.16, 0.65, 16)), accentMat)
      stem.position.y = 1.48
      const shade = new THREE.Mesh(
        addD(new THREE.CylinderGeometry(0.32, 0.36, 0.44, 16, 1, false, 0, Math.PI)),
        shadeMat
      )
      shade.rotation.z = Math.PI / 2
      shade.position.set(0, 1.82, 0.06)
      const warmLight = new THREE.PointLight('#fbbf24', 2.8, 13, 1.5)
      warmLight.position.y = 1.7
      lightsToToggle.push({ light: warmLight, base: 1.0, boost: 5.2 })
      lamp.add(table, stem, shade, warmLight)
      tagInteractive(lamp, `Click to toggle ${themeMeta.interactiveLabel}`)
      group.add(lamp)
    }
  } else if (themeId === 'midnight') {
    // Cyber Arena Vault: edge-lit monolith fins, gantry lighting truss, floating cyan pulse pylons
    const metalMat = addD(
      new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.72, roughness: 0.3 })
    )
    const neonMat = addD(
      new THREE.MeshStandardMaterial({
        color: '#7dd3fc',
        emissive: new THREE.Color('#38bdf8'),
        emissiveIntensity: 1.9,
      })
    )
    emissivesToToggle.push({ mat: neonMat, base: 1.0, boost: 3.1 })

    // Angled tech monolith fins flanking arena
    for (const side of [-1, 1]) {
      for (let idx = 0; idx < 3; idx++) {
        const fin = new THREE.Mesh(addD(new THREE.BoxGeometry(0.28, 6.2 - idx * 0.7, 1.6)), metalMat)
        fin.position.set(side * (7.2 + idx * 1.9), (6.2 - idx * 0.7) / 2, -2.0 + idx * 2.2)
        fin.rotation.y = side * 0.32
        const strip = new THREE.Mesh(addD(new THREE.BoxGeometry(0.32, 5.6 - idx * 0.7, 0.08)), neonMat)
        strip.position.set(side * (7.2 + idx * 1.9), (6.2 - idx * 0.7) / 2, -1.25 + idx * 2.2)
        strip.rotation.y = side * 0.32
        group.add(fin, strip)
      }
    }

    // Overhead gantry truss beam
    const truss = new THREE.Mesh(addD(new THREE.BoxGeometry(16, 0.28, 0.38)), metalMat)
    truss.position.set(0, 8.6, 0.5)
    group.add(truss)

    // Interactive Floating Pulse Pylons
    for (const sx of [-5.4, 5.4]) {
      const pylon = new THREE.Group()
      pylon.position.set(sx, 0, 1.8)
      const ped = new THREE.Mesh(addD(new THREE.CylinderGeometry(0.28, 0.42, 0.9, 6)), metalMat)
      ped.position.y = 0.45
      const core = new THREE.Mesh(addD(new THREE.OctahedronGeometry(0.28, 0)), neonMat)
      core.position.y = 1.45
      const cLight = new THREE.PointLight('#38bdf8', 2.8, 15, 1.4)
      cLight.position.y = 1.5
      lightsToToggle.push({ light: cLight, base: 1.1, boost: 5.8 })
      animTargets.push({ obj: core, baseY: 1.45, kind: 'float' })
      pylon.add(ped, core, cLight)
      tagInteractive(pylon, `Click to toggle ${themeMeta.interactiveLabel}`)
      group.add(pylon)
    }
  } else {
    // Daylight Gallery ('ivory'): warm travertine gallery, skylight architectural louvers & alabaster globes
    const stoneMat = addD(
      new THREE.MeshStandardMaterial({ color: '#ebe4d5', roughness: 0.62, metalness: 0.06 })
    )
    const oakMat = addD(
      new THREE.MeshStandardMaterial({ color: '#785a3a', roughness: 0.65, metalness: 0.04 })
    )
    const globeMat = addD(
      new THREE.MeshStandardMaterial({
        color: '#fffbeb',
        emissive: new THREE.Color('#f59e0b'),
        emissiveIntensity: 0.75,
        roughness: 0.25,
      })
    )
    emissivesToToggle.push({ mat: globeMat, base: 0.4, boost: 1.7 })

    // Overhead skylight architectural louvers casting natural gallery rhythm
    for (let z = -3; z <= 6; z += 1.5) {
      const beam = new THREE.Mesh(addD(new THREE.BoxGeometry(18, 0.24, 0.16)), oakMat)
      beam.position.set(0, 9.2, z)
      beam.castShadow = true
      group.add(beam)
    }

    // Minimalist alabaster gallery pedestals + glowing gold globes
    for (const sx of [-5.2, 5.2]) {
      const ped = new THREE.Group()
      ped.position.set(sx, 0, 1.6)
      const col = new THREE.Mesh(addD(new THREE.BoxGeometry(0.75, 1.35, 0.75)), stoneMat)
      col.position.y = 0.68
      col.castShadow = true
      const ring = new THREE.Mesh(addD(new THREE.TorusGeometry(0.32, 0.025, 12, 32)), accentMat)
      ring.rotation.x = Math.PI / 2
      ring.position.y = 1.38
      const globe = new THREE.Mesh(addD(new THREE.SphereGeometry(0.24, 24, 18)), globeMat)
      globe.position.y = 1.62
      const gLight = new THREE.PointLight('#fde68a', 1.8, 12, 1.4)
      gLight.position.y = 1.7
      lightsToToggle.push({ light: gLight, base: 0.7, boost: 3.4 })
      animTargets.push({ obj: globe, baseY: 1.62, kind: 'pulse' })
      ped.add(col, ring, globe, gLight)
      tagInteractive(ped, `Click to toggle ${themeMeta.interactiveLabel}`)
      group.add(ped)
    }
  }

  return {
    group,
    floorTexture,
    update: (elapsed: number, accentActive: boolean) => {
      lightsToToggle.forEach((item, idx) => {
        const target = accentActive ? item.boost : item.base
        const shimmer =
          animTargets[idx]?.kind === 'flame'
            ? Math.sin(elapsed * 11 + idx * 2) * 0.35 + Math.cos(elapsed * 7) * 0.2
            : 0
        item.light.intensity += (target + shimmer - item.light.intensity) * 0.12
      })
      emissivesToToggle.forEach((em) => {
        const target = accentActive ? em.boost : em.base
        em.mat.emissiveIntensity += (target - em.mat.emissiveIntensity) * 0.12
      })
      animTargets.forEach((anim, idx) => {
        if (anim.kind === 'flame') {
          const sy = 1 + Math.sin(elapsed * 9.5 + idx) * 0.12 + Math.cos(elapsed * 14) * 0.06
          anim.obj.scale.set(1 + (sy - 1) * 0.35, sy, 1 + (sy - 1) * 0.35)
          anim.obj.rotation.y = elapsed * 1.4
        } else if (anim.kind === 'float') {
          anim.obj.position.y = anim.baseY + Math.sin(elapsed * 2.2 + idx * 1.6) * 0.09
          anim.obj.rotation.y = elapsed * 1.1
        } else {
          anim.obj.position.y = anim.baseY + Math.sin(elapsed * 1.6 + idx * 1.2) * 0.025
        }
      })
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose())
    },
  }
}
