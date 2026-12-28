import type { User } from 'firebase/auth'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from 'firebase/firestore'
import { requireFirestoreDb } from '../firebase/client'
import type {
  MedalDesign,
  MedalRecord,
  ShowcaseLayout,
  ShowcaseTheme,
} from '../types/medal'
import { encodeCloudFacePayload } from '../utils/cloudImageEncoder'
import {
  buildMetadataDoc,
  type CloudFaceDoc,
  type CloudMedalMetaDoc,
  syncUserProfile,
} from './cloudMedalStore'

const FALLBACK_HOST_ORIGIN = 'https://aurum-vault-2026.web.app'

export function getPublicShareOrigin(): string {
  const configured = import.meta.env.VITE_PUBLIC_APP_ORIGIN?.trim()
  if (configured) return configured.replace(/\/+$/, '')
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin.replace(/\/+$/, '')
  }
  return FALLBACK_HOST_ORIGIN
}

export interface PublicShowcaseConfig {
  slug: string
  ownerUid: string
  displayTitle: string
  subtitle: string
  theme: ShowcaseTheme
  layout: ShowcaseLayout
  isPublic: boolean
  medalCount: number
  createdAt: number
  updatedAt: number
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/

export function normalizeShowcaseSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

export function isValidShowcaseSlug(slug: string): boolean {
  return SLUG_RE.test(slug)
}

export function suggestDefaultSlug(user: User): string {
  const seed = user.displayName || user.email?.split('@')[0] || 'medal-vault'
  const clean = normalizeShowcaseSlug(seed)
  if (isValidShowcaseSlug(clean)) return clean
  return `vault-${user.uid.slice(0, 6).toLowerCase()}`
}

export function buildPublicShareUrl(
  slug: string,
  origin = getPublicShareOrigin()
): string {
  return `${origin.replace(/\/+$/, '')}/u/${slug}`
}

export function extractSharedSlugFromLocation(): string | null {
  if (typeof window === 'undefined') return null
  const pathMatch = window.location.pathname.match(/^\/u\/([a-z0-9-]{3,40})\/?$/i)
  if (pathMatch) {
    const normalized = pathMatch[1].toLowerCase()
    return isValidShowcaseSlug(normalized) ? normalized : null
  }
  const param = new URLSearchParams(window.location.search).get('u')
  if (param) {
    const normalized = param.trim().toLowerCase()
    return isValidShowcaseSlug(normalized) ? normalized : null
  }
  return null
}

/** Fetches the signed-in owner's existing public showcase configuration (if claimed). */
export async function getOwnerPublicShowcase(
  uid: string
): Promise<PublicShowcaseConfig | null> {
  const db = requireFirestoreDb()
  const q = query(collection(db, 'publicShowcases'), where('ownerUid', '==', uid), limit(1))
  const snap = await getDocs(q)
  if (snap.empty) return null
  return snap.docs[0].data() as PublicShowcaseConfig
}

/** Checks whether a desired handle slug is free, already owned by `uid`, taken, or errored. */
export async function checkSlugAvailability(
  uid: string,
  slug: string
): Promise<'available' | 'owned' | 'taken' | 'error'> {
  if (!isValidShowcaseSlug(slug)) return 'taken'
  try {
    const db = requireFirestoreDb()
    const snap = await getDoc(doc(db, 'publicShowcases', slug))
    if (!snap.exists()) return 'available'
    const data = snap.data() as Partial<PublicShowcaseConfig>
    return data.ownerUid === uid ? 'owned' : 'taken'
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : ''
    if (code === 'permission-denied') {
      // Firestore throws permission-denied if an existing private showcase belongs to another user
      return 'taken'
    }
    return 'error'
  }
}

async function deletePublicMedalDocs(slug: string, medalId: string): Promise<void> {
  const db = requireFirestoreDb()
  await Promise.all([
    deleteDoc(doc(db, 'publicShowcases', slug, 'medals', medalId, 'faces', 'front')).catch(
      () => {}
    ),
    deleteDoc(doc(db, 'publicShowcases', slug, 'medals', medalId, 'faces', 'back')).catch(
      () => {}
    ),
  ])
  await deleteDoc(doc(db, 'publicShowcases', slug, 'medals', medalId)).catch(() => {})
}

async function deletePublicShowcaseTree(slug: string): Promise<void> {
  const db = requireFirestoreDb()
  const medalsSnap = await getDocs(collection(db, 'publicShowcases', slug, 'medals'))
  await Promise.all(medalsSnap.docs.map((d) => deletePublicMedalDocs(slug, d.id)))
  await deleteDoc(doc(db, 'publicShowcases', slug)).catch(() => {})
}

function formatStageError(stage: string, err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : ''
  const base = err instanceof Error ? err.message : String(err)
  const suffix = code ? ` [${code}]` : ''
  return new Error(`${stage}: ${base}${suffix}`)
}

async function runStage<T>(stage: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    console.error(`[Aurum Share] Failed at ${stage}`, err)
    throw formatStageError(stage, err)
  }
}

async function writeSinglePublicMedal(
  uid: string,
  slug: string,
  medal: MedalRecord
): Promise<void> {
  const db = requireFirestoreDb()
  const metaDoc = buildMetadataDoc(uid, medal)
  // Strip any sample marker on published items and omit raw background source photos for privacy
  const cleanMeta: CloudMedalMetaDoc = {
    ...metaDoc,
    isSample: false,
    design: {
      ...metaDoc.design,
      hasBackImage: Boolean(
        medal.design.backMode === 'image' && medal.design.processedBackDataUrl
      ),
    },
  }

  const frontPayload = await encodeCloudFacePayload(medal.design.processedFaceDataUrl)
  const frontDoc: CloudFaceDoc = {
    ownerUid: uid,
    medalId: cleanMeta.id,
    face: 'front',
    processedDataUrl: frontPayload.processedDataUrl,
    updatedAt: cleanMeta.updatedAt,
  }

  const writes: Promise<unknown>[] = [
    runStage(`medal(${cleanMeta.title}) metadata write`, () =>
      setDoc(doc(db, 'publicShowcases', slug, 'medals', cleanMeta.id), cleanMeta)
    ),
    runStage(`medal(${cleanMeta.title}) front face write`, () =>
      setDoc(
        doc(db, 'publicShowcases', slug, 'medals', cleanMeta.id, 'faces', 'front'),
        frontDoc
      )
    ),
  ]

  if (cleanMeta.design.hasBackImage && medal.design.processedBackDataUrl) {
    const backPayload = await encodeCloudFacePayload(medal.design.processedBackDataUrl)
    const backDoc: CloudFaceDoc = {
      ownerUid: uid,
      medalId: cleanMeta.id,
      face: 'back',
      processedDataUrl: backPayload.processedDataUrl,
      updatedAt: cleanMeta.updatedAt,
    }
    writes.push(
      runStage(`medal(${cleanMeta.title}) back face write`, () =>
        setDoc(
          doc(db, 'publicShowcases', slug, 'medals', cleanMeta.id, 'faces', 'back'),
          backDoc
        )
      )
    )
  } else {
    writes.push(
      deleteDoc(
        doc(db, 'publicShowcases', slug, 'medals', cleanMeta.id, 'faces', 'back')
      ).catch(() => {})
    )
  }

  await Promise.all(writes)
}

/**
 * Publishes or syncs the user's current medals to `/publicShowcases/{slug}`.
 * Writes root metadata first so child subcollection rule checks pass immediately.
 */
export async function publishPublicShowcase(params: {
  user: User
  slug: string
  previousConfig: PublicShowcaseConfig | null
  displayTitle: string
  subtitle: string
  theme: ShowcaseTheme
  layout: ShowcaseLayout
  medals: MedalRecord[]
}): Promise<PublicShowcaseConfig> {
  const { user, slug, previousConfig, displayTitle, subtitle, theme, layout, medals } = params
  const cleanSlug = normalizeShowcaseSlug(slug)
  if (!isValidShowcaseSlug(cleanSlug)) {
    throw new Error('Handle must be 3–40 lowercase letters, numbers, or hyphens.')
  }

  const db = requireFirestoreDb()
  let existingOwnedCreatedAt: number | null = null
  try {
    const snap = await getDoc(doc(db, 'publicShowcases', cleanSlug))
    if (snap.exists()) {
      const data = snap.data() as Partial<PublicShowcaseConfig>
      if (data.ownerUid !== user.uid) {
        throw new Error(`Handle "${cleanSlug}" is already claimed. Choose another handle.`)
      }
      if (typeof data.createdAt === 'number' && data.createdAt > 0) {
        existingOwnedCreatedAt = data.createdAt
      }
    }
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : ''
    if (code === 'permission-denied') {
      throw new Error(`Handle "${cleanSlug}" is already claimed. Choose another handle.`)
    }
    if (err instanceof Error && err.message.includes('already claimed')) {
      throw err
    }
  }

  const boundedMedals = medals.slice(0, 500)
  const now = Date.now()
  const createdAt =
    existingOwnedCreatedAt ??
    (previousConfig?.slug === cleanSlug ? previousConfig.createdAt : now)
  const updatedAt = Math.max(createdAt, now)

  const configDoc: PublicShowcaseConfig = {
    slug: cleanSlug,
    ownerUid: user.uid,
    displayTitle: (displayTitle.trim() || `${user.displayName || 'Medal'} Vault`).slice(0, 120),
    subtitle: subtitle.trim().slice(0, 180),
    theme,
    layout,
    isPublic: true,
    medalCount: boundedMedals.length,
    createdAt,
    updatedAt,
  }

  // Must write parent document first so subcollection security rules see parent.ownerUid
  await runStage(`publicShowcases/${cleanSlug} write`, () =>
    setDoc(doc(db, 'publicShowcases', cleanSlug), configDoc)
  )

  const existingSnap = await runStage(`publicShowcases/${cleanSlug}/medals list`, () =>
    getDocs(collection(db, 'publicShowcases', cleanSlug, 'medals'))
  )
  const nextIds = new Set(boundedMedals.map((m) => m.id))
  const staleDeletes = existingSnap.docs
    .filter((d) => !nextIds.has(d.id))
    .map((d) => deletePublicMedalDocs(cleanSlug, d.id))

  await Promise.all([
    ...staleDeletes,
    ...boundedMedals.map((m) => writeSinglePublicMedal(user.uid, cleanSlug, m)),
    runStage(`users/${user.uid} profile sync`, () => syncUserProfile(user, cleanSlug)),
  ])

  if (previousConfig && previousConfig.slug !== cleanSlug) {
    await deletePublicShowcaseTree(previousConfig.slug).catch(() => {})
  }

  return configDoc
}

/** Incrementally updates or deletes one medal in an active public showcase without re-uploading all others. */
export async function syncSingleMedalToPublicShowcase(
  uid: string,
  config: PublicShowcaseConfig,
  medal: MedalRecord | null,
  deletedId?: string,
  totalCount?: number
): Promise<PublicShowcaseConfig> {
  if (medal) {
    await writeSinglePublicMedal(uid, config.slug, medal)
  } else if (deletedId) {
    await deletePublicMedalDocs(config.slug, deletedId)
  }

  const db = requireFirestoreDb()
  const nextConfig: PublicShowcaseConfig = {
    ...config,
    medalCount: totalCount !== undefined ? Math.max(0, Math.min(500, totalCount)) : config.medalCount,
    updatedAt: Math.max(config.createdAt, Date.now()),
  }
  await setDoc(doc(db, 'publicShowcases', config.slug), nextConfig)
  return nextConfig
}

/** Toggles public readability (`isPublic`) without erasing claimed handle or data. */
export async function setPublicShowcaseVisibility(
  config: PublicShowcaseConfig,
  isPublic: boolean
): Promise<PublicShowcaseConfig> {
  const db = requireFirestoreDb()
  const nextConfig: PublicShowcaseConfig = {
    ...config,
    isPublic,
    updatedAt: Math.max(config.createdAt, Date.now()),
  }
  await setDoc(doc(db, 'publicShowcases', config.slug), nextConfig)
  return nextConfig
}

function isPrivateOrMissingError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : ''
  return code === 'permission-denied' || code === 'not-found'
}

/** Unauthenticated read-only loader for `/u/{slug}`. Returns null if non-existent or private. */
export async function fetchPublicShowcaseBySlug(
  slug: string
): Promise<{ config: PublicShowcaseConfig; medals: MedalRecord[] } | null> {
  const cleanSlug = normalizeShowcaseSlug(slug)
  if (!isValidShowcaseSlug(cleanSlug)) return null

  try {
    const db = requireFirestoreDb()
    const rootSnap = await getDoc(doc(db, 'publicShowcases', cleanSlug))
    if (!rootSnap.exists()) return null
    const config = rootSnap.data() as PublicShowcaseConfig
    if (!config.isPublic) return null

    const medalsSnap = await getDocs(collection(db, 'publicShowcases', cleanSlug, 'medals'))
    const metaDocs = medalsSnap.docs.map((d) => d.data() as CloudMedalMetaDoc)

    const resolved = await Promise.all(
      metaDocs.map(async (meta): Promise<MedalRecord | null> => {
        const [frontSnap, backSnap] = await Promise.all([
          getDoc(doc(db, 'publicShowcases', cleanSlug, 'medals', meta.id, 'faces', 'front')),
          meta.design.hasBackImage
            ? getDoc(doc(db, 'publicShowcases', cleanSlug, 'medals', meta.id, 'faces', 'back'))
            : Promise.resolve(null),
        ])

        if (!frontSnap.exists()) return null
        const front = frontSnap.data() as CloudFaceDoc
        const back = backSnap?.exists() ? (backSnap.data() as CloudFaceDoc) : null

        const design: MedalDesign = {
          rawImageDataUrl: front.processedDataUrl,
          processedFaceDataUrl: front.processedDataUrl,
          cropConfig: meta.design.cropConfig,
          ...(meta.design.cutoutMode ? { cutoutMode: meta.design.cutoutMode } : {}),
          ...(meta.design.backMode ? { backMode: meta.design.backMode } : {}),
          ...(back?.processedDataUrl
            ? {
                rawBackImageDataUrl: back.processedDataUrl,
                processedBackDataUrl: back.processedDataUrl,
              }
            : {}),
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
          createdAt: meta.createdAt,
          updatedAt: meta.updatedAt,
          design,
        }
      })
    )

    return {
      config,
      medals: resolved.filter((m): m is MedalRecord => Boolean(m)),
    }
  } catch (err) {
    // Non-existent or paused showcases deny unauthenticated reads by rule; map cleanly to null
    if (isPrivateOrMissingError(err)) return null
    throw err
  }
}
