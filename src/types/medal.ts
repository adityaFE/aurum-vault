export type MedalTier = 'gold' | 'silver' | 'bronze' | 'finisher' | 'special'

export type MedalCategory =
  | 'Running & Endurance'
  | 'Swimming & Aquatics'
  | 'Athletics'
  | 'Martial Arts'
  | 'Team Sports'
  | 'Academics & STEM'
  | 'Esports & Gaming'
  | 'Military & Service'
  | 'Arts & Music'
  | 'Other'

export type MedalShape =
  | 'exact'
  | 'circle'
  | 'shield'
  | 'hexagon'
  | 'octagon'
  | 'plaque'
  | 'cutout'

export type MetalFinish =
  | 'gold'
  | 'silver'
  | 'bronze'
  | 'copper'
  | 'obsidian'
  | 'emerald'

export type EdgeStyle = 'reeded' | 'smooth' | 'laurel'

export type RibbonStyle =
  | 'olympic'
  | 'crimson'
  | 'navy-gold'
  | 'emerald'
  | 'obsidian'
  | 'auto'
  | 'none'

export type ShowcaseLayout = 'rack' | 'arc' | 'carousel'

export type ShowcaseTheme =
  | 'obsidian'
  | 'stadium'
  | 'summit'
  | 'atelier'
  | 'midnight'
  | 'ivory'

export type BackFaceMode = 'engraved' | 'image'

export interface CropConfig {
  zoom: number
  offsetX: number
  offsetY: number
  rotationDeg: number
  removeBg: boolean
  bgThreshold: number
}

export interface MedalDesign {
  rawImageDataUrl: string
  workingFrontDataUrl?: string
  processedFaceDataUrl: string
  cropConfig: CropConfig
  cutoutMode?: 'ai' | 'color' | 'none'
  backMode?: BackFaceMode
  rawBackImageDataUrl?: string
  workingBackDataUrl?: string
  processedBackDataUrl?: string
  backCropConfig?: CropConfig
  backCutoutMode?: 'ai' | 'color' | 'none'
  shape: MedalShape
  metalFinish: MetalFinish
  edgeStyle: EdgeStyle
  thickness: number
  embossDepth: number
  ribbonStyle: RibbonStyle
  ribbonPrimaryColor: string
  ribbonSecondaryColor: string
  ribbonText?: string
  ribbonTextColor?: string
}

export interface MedalRecord {
  id: string
  title: string
  event: string
  location: string
  dateEarned: string
  category: MedalCategory
  tier: MedalTier
  metric: string
  notes: string
  favorite: boolean
  isSample?: boolean
  createdAt: number
  updatedAt: number
  design: MedalDesign
}

export interface MedalFilterState {
  search: string
  tier: MedalTier | 'all'
  category: MedalCategory | 'all'
  year: string | 'all'
  favoritesOnly: boolean
  sortBy: 'date-desc' | 'date-asc' | 'tier' | 'title'
}
