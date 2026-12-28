import type {
  EdgeStyle,
  MedalCategory,
  MedalShape,
  MedalTier,
  MetalFinish,
  RibbonStyle,
  ShowcaseLayout,
  ShowcaseTheme,
} from '../types/medal'

export const MEDAL_CATEGORIES: MedalCategory[] = [
  'Running & Endurance',
  'Swimming & Aquatics',
  'Athletics',
  'Martial Arts',
  'Team Sports',
  'Academics & STEM',
  'Esports & Gaming',
  'Military & Service',
  'Arts & Music',
  'Other',
]

export const MEDAL_TIERS: {
  id: MedalTier
  label: string
  badgeBg: string
  badgeText: string
  accent: string
  rankWeight: number
}[] = [
  {
    id: 'gold',
    label: 'Gold / 1st',
    badgeBg: 'rgba(245, 196, 81, 0.16)',
    badgeText: '#f5c451',
    accent: '#eab308',
    rankWeight: 5,
  },
  {
    id: 'silver',
    label: 'Silver / 2nd',
    badgeBg: 'rgba(216, 224, 234, 0.16)',
    badgeText: '#dce4ee',
    accent: '#cbd5e1',
    rankWeight: 4,
  },
  {
    id: 'bronze',
    label: 'Bronze / 3rd',
    badgeBg: 'rgba(217, 138, 84, 0.18)',
    badgeText: '#e09a64',
    accent: '#c27438',
    rankWeight: 3,
  },
  {
    id: 'special',
    label: 'Special / MVP',
    badgeBg: 'rgba(167, 139, 250, 0.18)',
    badgeText: '#c4b5fd',
    accent: '#8b5cf6',
    rankWeight: 2,
  },
  {
    id: 'finisher',
    label: 'Finisher',
    badgeBg: 'rgba(56, 189, 248, 0.16)',
    badgeText: '#7dd3fc',
    accent: '#0ea5e9',
    rankWeight: 1,
  },
]

export const METAL_FINISHES: {
  id: MetalFinish
  label: string
  colorHex: string
  rimHex: string
  metalness: number
  roughness: number
  engravingColor: string
}[] = [
  {
    id: 'gold',
    label: '24k Gold',
    colorHex: '#d4af37',
    rimHex: '#f6dc82',
    metalness: 0.92,
    roughness: 0.22,
    engravingColor: '#5c450c',
  },
  {
    id: 'silver',
    label: 'Sterling Silver',
    colorHex: '#cfd6df',
    rimHex: '#eef2f7',
    metalness: 0.94,
    roughness: 0.19,
    engravingColor: '#414954',
  },
  {
    id: 'bronze',
    label: 'Antique Bronze',
    colorHex: '#b87333',
    rimHex: '#dda066',
    metalness: 0.88,
    roughness: 0.29,
    engravingColor: '#4a2910',
  },
  {
    id: 'copper',
    label: 'Rose Copper',
    colorHex: '#c87563',
    rimHex: '#e7a18f',
    metalness: 0.9,
    roughness: 0.24,
    engravingColor: '#562921',
  },
  {
    id: 'obsidian',
    label: 'Obsidian Steel',
    colorHex: '#2c333f',
    rimHex: '#596375',
    metalness: 0.85,
    roughness: 0.28,
    engravingColor: '#b9c4d4',
  },
  {
    id: 'emerald',
    label: 'Imperial Emerald',
    colorHex: '#1f7a5c',
    rimHex: '#42b88d',
    metalness: 0.82,
    roughness: 0.25,
    engravingColor: '#d1fae5',
  },
]

export const MEDAL_SHAPES: { id: MedalShape; label: string; description: string }[] = [
  {
    id: 'exact',
    label: 'Exact Shape',
    description: 'Extrudes the exact contour of your uploaded medal (bird, crest, star, etc.)',
  },
  { id: 'circle', label: 'Medallion', description: 'Classic circular coin disc' },
  { id: 'shield', label: 'Crest Shield', description: 'Championship crest silhouette' },
  { id: 'hexagon', label: 'Hexagon', description: 'Sharp geometric challenge shape' },
  { id: 'octagon', label: 'Octagon', description: 'Faceted tournament emblem' },
  { id: 'plaque', label: 'Square Plaque', description: 'Rounded award frame' },
]

export const EDGE_STYLES: { id: EdgeStyle; label: string }[] = [
  { id: 'reeded', label: 'Reeded Milled' },
  { id: 'laurel', label: 'Engraved Rim' },
  { id: 'smooth', label: 'Mirror Bevel' },
]

export const RIBBON_PRESETS: {
  id: RibbonStyle
  label: string
  primary: string
  secondary: string
  center?: string
}[] = [
  { id: 'auto', label: 'Auto-Match Image', primary: '#1e3a8a', secondary: '#d4af37' },
  { id: 'olympic', label: 'Tri-Color Heritage', primary: '#1d4ed8', secondary: '#dc2626', center: '#f8fafc' },
  { id: 'crimson', label: 'Championship Crimson', primary: '#991b1b', secondary: '#f5c451' },
  { id: 'navy-gold', label: 'Royal Navy & Gold', primary: '#0f172a', secondary: '#eab308' },
  { id: 'emerald', label: 'Marathon Emerald', primary: '#065f46', secondary: '#a7f3d0' },
  { id: 'obsidian', label: 'Midnight Satin', primary: '#18181b', secondary: '#94a3b8' },
  { id: 'none', label: 'Stand Only (No Ribbon)', primary: '#334155', secondary: '#64748b' },
]

export const SHOWCASE_LAYOUTS: { id: ShowcaseLayout; label: string }[] = [
  { id: 'rack', label: 'Display Rack' },
  { id: 'arc', label: 'Hall of Fame' },
  { id: 'carousel', label: 'Orbit Ring' },
]

export const SHOWCASE_THEMES: {
  id: ShowcaseTheme
  label: string
  bg: string
  fog: string
  fogDensity: number
  floor: string
  shelf: string
  accent: string
  isLight: boolean
  interactiveLabel: string
}[] = [
  {
    id: 'obsidian',
    label: 'Museum Rotunda',
    bg: '#0b0e14',
    fog: '#0b0e14',
    fogDensity: 0.017,
    floor: '#141923',
    shelf: '#231d19',
    accent: '#e4b84b',
    isLight: false,
    interactiveLabel: 'Gallery Brass Uplights',
  },
  {
    id: 'stadium',
    label: 'Olympic Stadium',
    bg: '#08101c',
    fog: '#0a1424',
    fogDensity: 0.014,
    floor: '#14261c',
    shelf: '#1a2333',
    accent: '#f59e0b',
    isLight: false,
    interactiveLabel: 'Olympic Cauldron Flame',
  },
  {
    id: 'summit',
    label: 'Alpine Summit',
    bg: '#0e172a',
    fog: '#14213a',
    fogDensity: 0.013,
    floor: '#1e2736',
    shelf: '#252b38',
    accent: '#fbbf24',
    isLight: false,
    interactiveLabel: 'Summit Beacon Lanterns',
  },
  {
    id: 'atelier',
    label: 'Walnut Study',
    bg: '#140f0c',
    fog: '#140f0c',
    fogDensity: 0.019,
    floor: '#2b1b12',
    shelf: '#362116',
    accent: '#eab308',
    isLight: false,
    interactiveLabel: 'Emerald Banker Lamps',
  },
  {
    id: 'midnight',
    label: 'Cyber Arena Vault',
    bg: '#070b18',
    fog: '#070b18',
    fogDensity: 0.018,
    floor: '#0d1426',
    shelf: '#162038',
    accent: '#38bdf8',
    isLight: false,
    interactiveLabel: 'Vault Pulse Pylons',
  },
  {
    id: 'ivory',
    label: 'Daylight Gallery',
    bg: '#eae6de',
    fog: '#eae6de',
    fogDensity: 0.012,
    floor: '#dfd9cd',
    shelf: '#523b28',
    accent: '#b48224',
    isLight: true,
    interactiveLabel: 'Skylight Gallery Globes',
  },
]

export function getTierMeta(tier: MedalTier) {
  return MEDAL_TIERS.find((t) => t.id === tier) ?? MEDAL_TIERS[0]
}

export function getMetalMeta(finish: MetalFinish) {
  return METAL_FINISHES.find((m) => m.id === finish) ?? METAL_FINISHES[0]
}
