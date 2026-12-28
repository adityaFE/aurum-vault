import type { User } from 'firebase/auth'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore'
import { requireFirestoreDb } from '../firebase/client'
import type { CropConfig, MedalDesign, MedalRecord } from '../types/medal'
import { encodeCloudFacePayload } from '../utils/cloudImageEncoder'
import {
  deleteCloudCachedMedal,
  getCloudCachedMedals,
  putCloudCachedMedal,
  putCloudCachedMedalsBatch,
} from './medalDb'

interface CloudDesignDoc {
  shape: MedalDesign['shape']
  metalFinish: MedalDesign['metalFinish']
  edgeStyle: MedalDesign['edgeStyle']
  thickness: number
  embossDepth: number
  ribbonStyle: MedalDesign['ribbonStyle']
  ribbonPrimaryColor: string
  ribbonSecondaryColor: string
  ribbonText?: string
  ribbonTextColor?: string
  cutoutMode?: 'ai' | 'color' | 'none'
  backMode?: 'engraved' | 'image'
  backCutoutMode?: 'ai' | 'color' | 'none'
  hasBackImage?: boolean
  cropConfig: CropConfig
  backCropConfig?: CropConfig
}

export interface CloudMedalMetaDoc {
  id: string
  ownerUid: string
  title: string
  event: string
  location: string
  dateEarned: string
  category: MedalRecord['category']
  tier: MedalRecord['tier']
  metric: string
  notes: string
  favorite: boolean
  isSample?: boolean
  createdAt: number
  updatedAt: number
  design: CloudDesignDoc
}

export interface CloudFaceDoc {
  ownerUid: string
  medalId: string
  face: 'front' | 'back'
  processedDataUrl: string
  rawDataUrl?: string
  workingDataUrl?: string
  updatedAt: number
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min
  return Math.max(min, Math.min(max, n))
}

function sanitizeCrop(c: CropConfig): CropConfig {
  return {
    zoom: clamp(Number(c.zoom ?? 1), 0.1, 10),
    offsetX: clamp(Number(c.offsetX ?? 0), -5, 5),
    offsetY: clamp(Number(c.offsetY ?? 0), -5, 5),
    rotationDeg: clamp(Number(c.rotationDeg ?? 0), -360, 360),
    removeBg: Boolean(c.removeBg),
    bgThreshold: clamp(Number(c.bgThreshold ?? 32), 0, 255),
  }
}

export function buildMetadataDoc(uid: string, medal: MedalRecord): CloudMedalMetaDoc {
  const createdAt = Math.max(1, Number(medal.createdAt || Date.now()))
  const updatedAt = Math.max(createdAt, Number(medal.updatedAt || Date.now()))
  const d = medal.design
  const hasBackImage = Boolean(
    d.backMode === 'image' && (d.processedBackDataUrl || d.rawBackImageDataUrl)
  )

  const design: CloudDesignDoc = {
    shape: d.shape,
    metalFinish: d.metalFinish,
    edgeStyle: d.edgeStyle,
    thickness: clamp(Number(d.thickness ?? 0.13), 0.04, 0.6),
    embossDepth: clamp(Number(d.embossDepth ?? 0.22), 0, 1.0),
    ribbonStyle: d.ribbonStyle,
    ribbonPrimaryColor: (d.ribbonPrimaryColor || '#1e3a8a').slice(0, 32),
    ribbonSecondaryColor: (d.ribbonSecondaryColor || '#eab308').slice(0, 32),
    cropConfig: sanitizeCrop(d.cropConfig),
    hasBackImage,
    ...(d.ribbonText !== undefined ? { ribbonText: d.ribbonText.slice(0, 200) } : {}),
    ...(d.ribbonTextColor ? { ribbonTextColor: d.ribbonTextColor.slice(0, 32) } : {}),
    ...(d.cutoutMode ? { cutoutMode: d.cutoutMode } : {}),
    ...(d.backMode ? { backMode: d.backMode } : {}),
    ...(d.backCutoutMode ? { backCutoutMode: d.backCutoutMode } : {}),
    ...(hasBackImage && d.backCropConfig ? { backCropConfig: sanitizeCrop(d.backCropConfig) } : {}),
  }

  return {
    id: medal.id.slice(0, 128),
    ownerUid: uid,
    title: (medal.title.trim() || 'Untitled Medal').slice(0, 160),
    event: (medal.event ?? '').slice(0, 200),
    location: (medal.location ?? '').slice(0, 160),
    dateEarned: (medal.dateEarned ?? '').slice(0, 40),
    category: (medal.category || 'Other').slice(0, 80) as MedalRecord['category'],
    tier: medal.tier,
    metric: (medal.metric ?? '').slice(0, 120),
    notes: (medal.notes ?? '').slice(0, 2000),
    favorite: Boolean(medal.favorite),
    ...(medal.isSample !== undefined ? { isSample: Boolean(medal.isSample) } : {}),
    createdAt,
    updatedAt,
    design,
  }
}

/** Upserts the signed-in user's owner-only profile document while preserving any existing publicSlug. */
export async function syncUserProfile(user: User, explicitPublicSlug?: string): Promise<void> {
  const db = requireFirestoreDb()
  const userRef = doc(db, 'users', user.uid)
  let publicSlug = explicitPublicSlug
  if (publicSlug === undefined) {
    try {
      const existing = await getDoc(userRef)
      if (existing.exists()) {
        const prevSlug = existing.data()?.publicSlug
        if (typeof prevSlug === 'string' && prevSlug.length >= 3) {
          publicSlug = prevSlug
        }
      }
    } catch {
      // Proceed without failing profile upsert
    }
  }

  await setDoc(userRef, {
    uid: user.uid,
    email: (user.email ?? '').slice(0, 320),
    displayName: (user.displayName ?? '').slice(0, 160),
    photoURL: (user.photoURL ?? '').slice(0, 1024),
    ...(publicSlug ? { publicSlug } : {}),
    updatedAt: Date.now(),
  })
}

async function readFaceDoc(
  uid: string,
  medalId: string,
  face: 'front' | 'back'
): Promise<CloudFaceDoc | null> {
  const db = requireFirestoreDb()
  const snap = await getDoc(doc(db, 'users', uid, 'medals', medalId, 'faces', face))
  return snap.exists() ? (snap.data() as CloudFaceDoc) : null
}

/**
 * Fetches all cloud medals owned by `uid`, reusing IndexedDB cached textures whenever
 * `cached.updatedAt === cloudMeta.updatedAt` to minimize reads and decode latency.
 */
export async function fetchUserCloudMedals(uid: string): Promise<MedalRecord[]> {
  const db = requireFirestoreDb()
  const [metaSnap, cachedList] = await Promise.all([
    getDocs(collection(db, 'users', uid, 'medals')),
    getCloudCachedMedals(uid).catch(() => [] as MedalRecord[]),
  ])

  const cacheById = new Map(cachedList.map((m) => [m.id, m]))
  const metaDocs = metaSnap.docs.map((d) => d.data() as CloudMedalMetaDoc)

  const resolved = await Promise.all(
    metaDocs.map(async (meta): Promise<MedalRecord | null> => {
      const cached = cacheById.get(meta.id)
      if (
        cached &&
        cached.updatedAt === meta.updatedAt &&
        cached.design.processedFaceDataUrl &&
        (!meta.design.hasBackImage || cached.design.processedBackDataUrl)
      ) {
        return cached
      }

      const [frontFace, backFace] = await Promise.all([
        readFaceDoc(uid, meta.id, 'front'),
        meta.design.hasBackImage ? readFaceDoc(uid, meta.id, 'back') : Promise.resolve(null),
      ])

      if (!frontFace?.processedDataUrl) {
        return cached ?? null
      }

      const fullDesign: MedalDesign = {
        rawImageDataUrl: frontFace.rawDataUrl || frontFace.processedDataUrl,
        ...(frontFace.workingDataUrl ? { workingFrontDataUrl: frontFace.workingDataUrl } : {}),
        processedFaceDataUrl: frontFace.processedDataUrl,
        cropConfig: meta.design.cropConfig,
        ...(meta.design.cutoutMode ? { cutoutMode: meta.design.cutoutMode } : {}),
        ...(meta.design.backMode ? { backMode: meta.design.backMode } : {}),
        ...(backFace?.rawDataUrl ? { rawBackImageDataUrl: backFace.rawDataUrl } : {}),
        ...(backFace?.workingDataUrl ? { workingBackDataUrl: backFace.workingDataUrl } : {}),
        ...(backFace?.processedDataUrl ? { processedBackDataUrl: backFace.processedDataUrl } : {}),
        ...(meta.design.backCropConfig ? { backCropConfig: meta.design.backCropConfig } : {}),
        ...(meta.design.backCutoutMode ? { backCutoutMode: meta.design.backCutoutMode } : {}),
        shape: meta.design.shape,
        metalFinish: meta.design.metalFinish,
        edgeStyle: meta.design.edgeStyle,
        thickness: meta.design.thickness,
        embossDepth: meta.design.embossDepth,
        ribbonStyle: meta.design.ribbonStyle,
        ribbonPrimaryColor: meta.design.ribbonPrimaryColor,
        ribbonSecondaryColor: meta.design.ribbonSecondaryColor,
        ...(meta.design.ribbonText !== undefined ? { ribbonText: meta.design.ribbonText } : {}),
        ...(meta.design.ribbonTextColor ? { ribbonTextColor: meta.design.ribbonTextColor } : {}),
      }

      return {
        id: meta.id,
        title: meta.title,
        event: meta.event,
        location: meta.location,
        dateEarned: meta.dateEarned,
        category: meta.category,
        tier: meta.tier,
        metric: meta.metric,
        notes: meta.notes,
        favorite: meta.favorite,
        ...(meta.isSample !== undefined ? { isSample: meta.isSample } : {}),
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
        design: fullDesign,
      }
    })
  )

  const list = resolved.filter((m): m is MedalRecord => Boolean(m))
  if (list.length > 0) {
    await putCloudCachedMedalsBatch(uid, list).catch(() => {})
  }
  return list
}

function faceImagesChanged(
  next: MedalDesign,
  prev: MedalDesign | undefined,
  side: 'front' | 'back'
): boolean {
  if (!prev) return true
  if (side === 'front') {
    return (
      next.processedFaceDataUrl !== prev.processedFaceDataUrl ||
      next.rawImageDataUrl !== prev.rawImageDataUrl ||
      next.workingFrontDataUrl !== prev.workingFrontDataUrl
    )
  }
  return (
    next.processedBackDataUrl !== prev.processedBackDataUrl ||
    next.rawBackImageDataUrl !== prev.rawBackImageDataUrl ||
    next.workingBackDataUrl !== prev.workingBackDataUrl
  )
}

/**
 * Persists a medal to Cloud Firestore (`users/{uid}/medals/{id}` + `faces/{front|back}`),
 * compressing face textures only when image payloads changed and updating IndexedDB cache.
 */
export async function saveUserCloudMedal(
  uid: string,
  medal: MedalRecord,
  previous?: MedalRecord | null
): Promise<void> {
  const db = requireFirestoreDb()
  const metaDoc = buildMetadataDoc(uid, medal)
  const medalRef = doc(db, 'users', uid, 'medals', metaDoc.id)
  const tasks: Promise<unknown>[] = [setDoc(medalRef, metaDoc)]

  if (faceImagesChanged(medal.design, previous?.design, 'front')) {
    const frontEncoded = await encodeCloudFacePayload(
      medal.design.processedFaceDataUrl,
      medal.design.rawImageDataUrl,
      medal.design.workingFrontDataUrl
    )
    const frontDoc: CloudFaceDoc = {
      ownerUid: uid,
      medalId: metaDoc.id,
      face: 'front',
      ...frontEncoded,
      updatedAt: metaDoc.updatedAt,
    }
    tasks.push(setDoc(doc(db, 'users', uid, 'medals', metaDoc.id, 'faces', 'front'), frontDoc))
  }

  const hasBack = Boolean(
    metaDoc.design.hasBackImage && medal.design.processedBackDataUrl
  )
  if (hasBack && faceImagesChanged(medal.design, previous?.design, 'back')) {
    const backEncoded = await encodeCloudFacePayload(
      medal.design.processedBackDataUrl!,
      medal.design.rawBackImageDataUrl,
      medal.design.workingBackDataUrl
    )
    const backDoc: CloudFaceDoc = {
      ownerUid: uid,
      medalId: metaDoc.id,
      face: 'back',
      ...backEncoded,
      updatedAt: metaDoc.updatedAt,
    }
    tasks.push(setDoc(doc(db, 'users', uid, 'medals', metaDoc.id, 'faces', 'back'), backDoc))
  } else if (!hasBack && previous?.design.processedBackDataUrl) {
    tasks.push(
      deleteDoc(doc(db, 'users', uid, 'medals', metaDoc.id, 'faces', 'back')).catch(() => {})
    )
  }

  await Promise.all(tasks)
  await putCloudCachedMedal(uid, medal).catch(() => {})
}

export async function deleteUserCloudMedal(uid: string, medalId: string): Promise<void> {
  const db = requireFirestoreDb()
  await Promise.all([
    deleteDoc(doc(db, 'users', uid, 'medals', medalId, 'faces', 'front')).catch(() => {}),
    deleteDoc(doc(db, 'users', uid, 'medals', medalId, 'faces', 'back')).catch(() => {}),
    deleteDoc(doc(db, 'users', uid, 'medals', medalId)),
  ])
  await deleteCloudCachedMedal(uid, medalId).catch(() => {})
}
