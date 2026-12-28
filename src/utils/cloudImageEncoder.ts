import { loadImage } from './imageProcessor'

export interface CloudFacePayload {
  processedDataUrl: string
  rawDataUrl?: string
  workingDataUrl?: string
}

const VALID_DATA_URL_RE = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/
const MAX_PROCESSED_CHARS = 540_000
const MAX_OPTIONAL_CHARS = 640_000
const MAX_TOTAL_FACE_CHARS = 980_000

async function reencodeImageDataUrl(
  src: string,
  maxDim: number,
  mime: 'image/webp' | 'image/jpeg' | 'image/png',
  quality: number
): Promise<string> {
  const img = await loadImage(src)
  const rawW = img.naturalWidth || img.width
  const rawH = img.naturalHeight || img.height
  const scale = Math.min(1, maxDim / Math.max(1, rawW, rawH))
  const w = Math.max(1, Math.round(rawW * scale))
  const h = Math.max(1, Math.round(rawH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return src
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)

  const out = canvas.toDataURL(mime, quality)
  if (!VALID_DATA_URL_RE.test(out)) {
    return canvas.toDataURL('image/png')
  }
  return out
}

async function compressUnderBudget(
  src: string,
  budgetChars: number,
  candidates: Array<{ maxDim: number; mime: 'image/webp' | 'image/jpeg' | 'image/png'; quality: number }>
): Promise<string> {
  if (VALID_DATA_URL_RE.test(src) && src.length <= budgetChars) {
    return src
  }
  let best = ''
  for (const step of candidates) {
    const encoded = await reencodeImageDataUrl(src, step.maxDim, step.mime, step.quality)
    if (!best || encoded.length < best.length) best = encoded
    if (encoded.length <= budgetChars) return encoded
  }
  return best
}

/**
 * Compresses face image data URLs (processed, working cutout, raw photo) cleanly using WebP alpha /
 * JPEG so each face document fits comfortably under Firestore's 1 MiB limit and passes strict rules.
 */
export async function encodeCloudFacePayload(
  processedSrc: string,
  rawSrc?: string,
  workingSrc?: string
): Promise<CloudFacePayload> {
  const processedDataUrl = await compressUnderBudget(processedSrc, Math.min(340_000, MAX_PROCESSED_CHARS), [
    { maxDim: 512, mime: 'image/webp', quality: 0.9 },
    { maxDim: 448, mime: 'image/webp', quality: 0.84 },
    { maxDim: 384, mime: 'image/webp', quality: 0.78 },
    { maxDim: 320, mime: 'image/png', quality: 0.9 },
  ])

  let remaining = MAX_TOTAL_FACE_CHARS - processedDataUrl.length
  let workingDataUrl: string | undefined
  let rawDataUrl: string | undefined

  if (workingSrc && remaining > 120_000) {
    const workingBudget = Math.min(Math.min(360_000, MAX_OPTIONAL_CHARS), remaining - 80_000)
    if (workingBudget >= 90_000) {
      const encoded = await compressUnderBudget(workingSrc, workingBudget, [
        { maxDim: 800, mime: 'image/webp', quality: 0.86 },
        { maxDim: 640, mime: 'image/webp', quality: 0.8 },
        { maxDim: 512, mime: 'image/webp', quality: 0.75 },
      ])
      if (VALID_DATA_URL_RE.test(encoded) && encoded.length <= workingBudget) {
        workingDataUrl = encoded
        remaining -= encoded.length
      }
    }
  }

  if (rawSrc && remaining > 60_000) {
    const rawBudget = Math.min(MAX_OPTIONAL_CHARS, remaining - 8_000)
    const encoded = await compressUnderBudget(rawSrc, rawBudget, [
      { maxDim: 800, mime: 'image/jpeg', quality: 0.82 },
      { maxDim: 640, mime: 'image/jpeg', quality: 0.75 },
      { maxDim: 480, mime: 'image/jpeg', quality: 0.68 },
    ])
    if (VALID_DATA_URL_RE.test(encoded) && encoded.length <= rawBudget) {
      rawDataUrl = encoded
    }
  }

  return {
    processedDataUrl,
    ...(rawDataUrl ? { rawDataUrl } : {}),
    ...(workingDataUrl ? { workingDataUrl } : {}),
  }
}
