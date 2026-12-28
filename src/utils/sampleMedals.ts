import type { MedalRecord } from '../types/medal'
import { processMedalFaceImage } from './imageProcessor'

interface SampleBlueprint {
  id: string
  title: string
  event: string
  location: string
  dateEarned: string
  category: MedalRecord['category']
  tier: MedalRecord['tier']
  metric: string
  notes: string
  favorite: boolean
  shape: MedalRecord['design']['shape']
  metalFinish: MedalRecord['design']['metalFinish']
  edgeStyle: MedalRecord['design']['edgeStyle']
  ribbonStyle: MedalRecord['design']['ribbonStyle']
  ribbonPrimaryColor: string
  ribbonSecondaryColor: string
  artwork: {
    bgTop: string
    bgBottom: string
    ring: string
    emblem: string
    headline: string
    subline: string
    year: string
  }
}

const SAMPLE_BLUEPRINTS: SampleBlueprint[] = [
  {
    id: 'sample-berlin-marathon',
    title: 'City Marathon Champion',
    event: 'Metropolitan 42.2K',
    location: 'Berlin, DE',
    dateEarned: '2026-09-27',
    category: 'Running & Endurance',
    tier: 'gold',
    metric: '2:54:18 PB',
    notes: 'Negative split over the final 10K through Brandenburg Gate.',
    favorite: true,
    shape: 'circle',
    metalFinish: 'gold',
    edgeStyle: 'reeded',
    ribbonStyle: 'navy-gold',
    ribbonPrimaryColor: '#0f172a',
    ribbonSecondaryColor: '#eab308',
    artwork: {
      bgTop: '#f8d76e',
      bgBottom: '#a67617',
      ring: '#593b08',
      emblem: '42.2K',
      headline: 'CITY MARATHON',
      subline: 'GOLD MEDALLION',
      year: '2026',
    },
  },
  {
    id: 'sample-stem-olympiad',
    title: 'Robotics & AI Olympiad',
    event: 'Global Engineering Finals',
    location: 'Tokyo, JP',
    dateEarned: '2026-05-14',
    category: 'Academics & STEM',
    tier: 'silver',
    metric: '98.4 / 100',
    notes: 'Autonomous navigation track — 2nd place overall out of 86 teams.',
    favorite: true,
    shape: 'hexagon',
    metalFinish: 'silver',
    edgeStyle: 'laurel',
    ribbonStyle: 'olympic',
    ribbonPrimaryColor: '#1d4ed8',
    ribbonSecondaryColor: '#dc2626',
    artwork: {
      bgTop: '#eef3f9',
      bgBottom: '#7e8da1',
      ring: '#2a3646',
      emblem: 'AI-II',
      headline: 'GLOBAL ROBOTICS',
      subline: 'SILVER LAUREATE',
      year: '2026',
    },
  },
  {
    id: 'sample-open-water',
    title: 'Harbor 5K Swim Classic',
    event: 'Pacific Aquatics Cup',
    location: 'Sydney, AU',
    dateEarned: '2025-11-08',
    category: 'Swimming & Aquatics',
    tier: 'bronze',
    metric: '1:04:52',
    notes: 'Challenging ocean swell across the final buoy turn.',
    favorite: false,
    shape: 'shield',
    metalFinish: 'bronze',
    edgeStyle: 'smooth',
    ribbonStyle: 'emerald',
    ribbonPrimaryColor: '#065f46',
    ribbonSecondaryColor: '#a7f3d0',
    artwork: {
      bgTop: '#e7a977',
      bgBottom: '#78401a',
      ring: '#3f1e09',
      emblem: '5000M',
      headline: 'PACIFIC SWIM',
      subline: '3RD OVERALL',
      year: '2025',
    },
  },
  {
    id: 'sample-alpine-ultra',
    title: 'Alpine Summit Trail 50K',
    event: 'Skyline Ultra Series',
    location: 'Chamonix, FR',
    dateEarned: '2025-07-19',
    category: 'Running & Endurance',
    tier: 'finisher',
    metric: '2,900m Gain',
    notes: 'First mountain ultra completed before sunset cut-off.',
    favorite: false,
    shape: 'octagon',
    metalFinish: 'obsidian',
    edgeStyle: 'reeded',
    ribbonStyle: 'crimson',
    ribbonPrimaryColor: '#991b1b',
    ribbonSecondaryColor: '#f5c451',
    artwork: {
      bgTop: '#4a5568',
      bgBottom: '#151922',
      ring: '#cbd5e1',
      emblem: '50K',
      headline: 'ALPINE SUMMIT',
      subline: 'FINISHER CREST',
      year: '2025',
    },
  },
]

function renderSampleMedalArtwork(art: SampleBlueprint['artwork']): string {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  const grad = ctx.createRadialGradient(size * 0.35, size * 0.3, 24, size * 0.5, size * 0.5, size * 0.6)
  grad.addColorStop(0, art.bgTop)
  grad.addColorStop(1, art.bgBottom)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  // Sunburst / guilloche rays for relief normal map sparkle
  ctx.save()
  ctx.translate(size / 2, size / 2)
  for (let i = 0; i < 36; i++) {
    ctx.rotate((Math.PI * 2) / 36)
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.07)'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(-14, -size * 0.45)
    ctx.lineTo(14, -size * 0.45)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()

  // Outer engraved circles
  ctx.strokeStyle = art.ring
  ctx.lineWidth = 10
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, 206, 0, Math.PI * 2)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(255,255,255,0.38)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, 186, 0, Math.PI * 2)
  ctx.stroke()

  // Laurel dots around perimeter
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI * 2) / 24
    const x = size / 2 + Math.cos(a) * 196
    const y = size / 2 + Math.sin(a) * 196
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.5)' : art.ring
    ctx.beginPath()
    ctx.arc(x, y, 4.5, 0, Math.PI * 2)
    ctx.fill()
  }

  // Center raised shield/crest plate
  ctx.fillStyle = 'rgba(0,0,0,0.18)'
  ctx.beginPath()
  ctx.arc(size / 2, size / 2 + 4, 114, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = art.bgTop
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, 108, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = art.ring
  ctx.lineWidth = 5
  ctx.stroke()

  // Typographic stamp
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  ctx.fillStyle = art.ring
  ctx.font = '800 54px Georgia, serif'
  ctx.fillText(art.emblem, size / 2, size / 2 - 6)

  ctx.font = '700 18px system-ui, sans-serif'
  ctx.fillText(art.year, size / 2, size / 2 + 48)

  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.font = '800 22px system-ui, sans-serif'
  ctx.fillText(art.headline, size / 2, 102)

  ctx.fillStyle = art.ring
  ctx.font = '700 18px system-ui, sans-serif'
  ctx.fillText(art.subline, size / 2, 414)

  return canvas.toDataURL('image/png')
}

export async function buildSampleMedals(): Promise<MedalRecord[]> {
  const now = Date.now()
  const results: MedalRecord[] = []

  for (let i = 0; i < SAMPLE_BLUEPRINTS.length; i++) {
    const bp = SAMPLE_BLUEPRINTS[i]
    const rawDataUrl = renderSampleMedalArtwork(bp.artwork)
    const cropConfig = {
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
      rotationDeg: 0,
      removeBg: false,
      bgThreshold: 20,
    }
    const processed = await processMedalFaceImage(rawDataUrl, bp.shape, cropConfig)

    results.push({
      id: bp.id,
      title: bp.title,
      event: bp.event,
      location: bp.location,
      dateEarned: bp.dateEarned,
      category: bp.category,
      tier: bp.tier,
      metric: bp.metric,
      notes: bp.notes,
      favorite: bp.favorite,
      isSample: true,
      createdAt: now - (i + 1) * 86400000,
      updatedAt: now - (i + 1) * 86400000,
      design: {
        rawImageDataUrl: rawDataUrl,
        processedFaceDataUrl: processed.faceDataUrl,
        cropConfig,
        shape: bp.shape,
        metalFinish: bp.metalFinish,
        edgeStyle: bp.edgeStyle,
        thickness: 0.13,
        embossDepth: 0.72,
        ribbonStyle: bp.ribbonStyle,
        ribbonPrimaryColor: bp.ribbonPrimaryColor,
        ribbonSecondaryColor: bp.ribbonSecondaryColor,
      },
    })
  }

  return results
}
