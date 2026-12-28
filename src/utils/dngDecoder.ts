/**
 * Client-side Adobe DNG / ProRAW preview extractor.
 * Parses TIFF IFDs (big- or little-endian) to locate the embedded full-resolution
 * baseline/progressive JPEG preview stream and falls back to scanning SOI/EOI markers.
 */

interface ParsedJpegCandidate {
  offset: number
  length: number
  hasExif: boolean
  isBaselineOrProgressive: boolean
}

function hasBaselineSofMarker(bytes: Uint8Array, start: number, length: number): boolean {
  const end = Math.min(bytes.length, start + length)
  let pos = start + 2
  while (pos + 4 < end) {
    if (bytes[pos] !== 0xff) {
      pos++
      continue
    }
    const marker = bytes[pos + 1]
    // Skip padding 0xFF bytes
    if (marker === 0xff) {
      pos++
      continue
    }
    // SOF0 (baseline) or SOF2 (progressive) -> browser decodable
    if (marker === 0xc0 || marker === 0xc2) return true
    // SOF3 (lossless RAW JPEG) -> not browser <img> decodable
    if (marker === 0xc3 || marker === 0xc7 || marker === 0xcb || marker === 0xcf) return false
    // SOS (start of scan) -> stop header scan
    if (marker === 0xda) break
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      pos += 2
      continue
    }
    const segLen = (bytes[pos + 2] << 8) | bytes[pos + 3]
    if (segLen < 2) break
    pos += 2 + segLen
  }
  return false
}

function hasExifOrientationTag(bytes: Uint8Array, start: number, length: number): boolean {
  const scanLimit = Math.min(bytes.length - 16, start + Math.min(length, 8192))
  for (let i = start + 2; i < scanLimit; i++) {
    if (
      bytes[i] === 0xff &&
      bytes[i + 1] === 0xe1 &&
      bytes[i + 4] === 0x45 &&
      bytes[i + 5] === 0x78 &&
      bytes[i + 6] === 0x69 &&
      bytes[i + 7] === 0x66 &&
      bytes[i + 8] === 0x00 &&
      bytes[i + 9] === 0x00
    ) {
      const t = i + 10
      if (t + 8 >= bytes.length) return false
      const isLE = bytes[t] === 0x49 && bytes[t + 1] === 0x49
      const isBE = bytes[t] === 0x4d && bytes[t + 1] === 0x4d
      if (!isLE && !isBE) return false
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const ifdOff = t + view.getUint32(t + 4, isLE)
      if (ifdOff + 2 >= bytes.length) return false
      const cnt = view.getUint16(ifdOff, isLE)
      for (let k = 0; k < cnt; k++) {
        const e = ifdOff + 2 + k * 12
        if (e + 12 > bytes.length) break
        if (view.getUint16(e, isLE) === 274) return true
      }
      return false
    }
  }
  return false
}

function extractTiffPreviewCandidates(bytes: Uint8Array): {
  candidates: ParsedJpegCandidate[]
  ifd0Orientation: number
} {
  if (bytes.length < 16) return { candidates: [], ifd0Orientation: 1 }

  const isLE = bytes[0] === 0x49 && bytes[1] === 0x49
  const isBE = bytes[0] === 0x4d && bytes[1] === 0x4d
  if (!isLE && !isBE) return { candidates: [], ifd0Orientation: 1 }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (off: number) => view.getUint16(off, isLE)
  const u32 = (off: number) => view.getUint32(off, isLE)

  if (u16(2) !== 42) return { candidates: [], ifd0Orientation: 1 }

  const ifd0Offset = u32(4)
  const candidates: ParsedJpegCandidate[] = []
  let ifd0Orientation = 1
  const visitedIfds = new Set<number>()

  const walkIfd = (off: number, isRoot: boolean) => {
    if (off <= 0 || off + 2 > bytes.length || visitedIfds.has(off)) return
    visitedIfds.add(off)

    const count = u16(off)
    if (off + 2 + count * 12 + 4 > bytes.length) return

    let compression = 0
    let subfileType = -1
    let stripOffset = 0
    let stripLength = 0
    let jpgOffset = 0
    let jpgLength = 0
    const subIfds: number[] = []

    for (let i = 0; i < count; i++) {
      const eOff = off + 2 + i * 12
      const tag = u16(eOff)
      const typ = u16(eOff + 2)
      const cnt = u32(eOff + 4)

      const scalarVal = () => {
        if (typ === 3 && cnt === 1) return u16(eOff + 8)
        if (typ === 4 && cnt === 1) return u32(eOff + 8)
        return 0
      }

      if (tag === 254) subfileType = scalarVal()
      else if (tag === 259) compression = scalarVal()
      else if (tag === 273 && cnt === 1) stripOffset = scalarVal()
      else if (tag === 279 && cnt === 1) stripLength = scalarVal()
      else if (tag === 513 && cnt === 1) jpgOffset = scalarVal()
      else if (tag === 514 && cnt === 1) jpgLength = scalarVal()
      else if (tag === 274 && isRoot) ifd0Orientation = scalarVal() || 1
      else if (tag === 330) {
        if (cnt === 1) {
          subIfds.push(u32(eOff + 8))
        } else if (cnt > 1 && cnt <= 16) {
          const arrOff = u32(eOff + 8)
          if (arrOff + cnt * 4 <= bytes.length) {
            for (let k = 0; k < cnt; k++) subIfds.push(u32(arrOff + k * 4))
          }
        }
      }
    }

    const tryAdd = (o: number, l: number) => {
      if (
        o > 0 &&
        l > 128 &&
        o + l <= bytes.length &&
        bytes[o] === 0xff &&
        bytes[o + 1] === 0xd8 &&
        bytes[o + 2] === 0xff
      ) {
        const isBaseline = hasBaselineSofMarker(bytes, o, l)
        if (isBaseline) {
          candidates.push({
            offset: o,
            length: l,
            hasExif: hasExifOrientationTag(bytes, o, l),
            isBaselineOrProgressive: true,
          })
        }
      }
    }

    // Standard DNG JPEG preview (compression 7 or thumbnail tag 513/514)
    if (compression === 7 || subfileType === 1) {
      tryAdd(stripOffset, stripLength)
    }
    tryAdd(jpgOffset, jpgLength)

    for (const sub of subIfds) walkIfd(sub, false)

    const nextIfd = u32(off + 2 + count * 12)
    if (nextIfd > 0) walkIfd(nextIfd, false)
  }

  walkIfd(ifd0Offset, true)
  return { candidates, ifd0Orientation }
}

function scanFallbackJpegs(bytes: Uint8Array): ParsedJpegCandidate[] {
  const results: ParsedJpegCandidate[] = []
  let pos = 0
  while (pos + 4 < bytes.length) {
    if (bytes[pos] === 0xff && bytes[pos + 1] === 0xd8 && bytes[pos + 2] === 0xff) {
      // Find matching EOI after reasonable scan
      let end = -1
      for (let j = pos + 4; j + 1 < bytes.length; j++) {
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          end = j + 2
          // Keep going only if nested thumbnail EOI came very early
          if (end - pos > 10000) break
        }
      }
      if (end > pos) {
        const len = end - pos
        if (hasBaselineSofMarker(bytes, pos, len)) {
          results.push({
            offset: pos,
            length: len,
            hasExif: hasExifOrientationTag(bytes, pos, len),
            isBaselineOrProgressive: true,
          })
        }
        pos = end
        continue
      }
    }
    pos++
  }
  return results
}

export async function decodeDngFileToBlob(file: File): Promise<{
  blob: Blob
  orientation: number
}> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)

  const { candidates, ifd0Orientation } = extractTiffPreviewCandidates(bytes)
  const pool = candidates.length > 0 ? candidates : scanFallbackJpegs(bytes)

  if (pool.length === 0) {
    throw new Error(
      'No embedded JPEG preview was found in this DNG file. Try exporting as JPG or PNG.'
    )
  }

  // Pick largest embedded baseline/progressive JPEG preview
  pool.sort((a, b) => b.length - a.length)
  const best = pool[0]
  const slice = bytes.slice(best.offset, best.offset + best.length)
  const blob = new Blob([slice], { type: 'image/jpeg' })

  // If the embedded JPEG already includes EXIF orientation, let browser handle it once;
  // otherwise pass IFD0 orientation so imageProcessor applies it cleanly.
  return {
    blob,
    orientation: best.hasExif ? 1 : ifd0Orientation,
  }
}

export function isDngFile(file: File): boolean {
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return (
    name.endsWith('.dng') ||
    type === 'image/x-adobe-dng' ||
    type === 'image/dng'
  )
}
