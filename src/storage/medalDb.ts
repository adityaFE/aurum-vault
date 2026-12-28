import type { MedalRecord } from '../types/medal'

const DB_NAME = 'aurum-medal-vault-db'
const DB_VERSION = 2
const STORE_MEDALS = 'medals'
const STORE_META = 'meta'
const STORE_CLOUD_CACHE = 'cloud_cache'

interface CloudCacheEntry {
  cacheKey: string
  uid: string
  medal: MedalRecord
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_MEDALS)) {
        db.createObjectStore(STORE_MEDALS, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains(STORE_CLOUD_CACHE)) {
        const store = db.createObjectStore(STORE_CLOUD_CACHE, { keyPath: 'cacheKey' })
        store.createIndex('by_uid', 'uid', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'))
  })
}

export async function getAllMedals(): Promise<MedalRecord[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MEDALS, 'readonly')
    const store = tx.objectStore(STORE_MEDALS)
    const req = store.getAll()
    req.onsuccess = () => resolve((req.result as MedalRecord[]) ?? [])
    req.onerror = () => reject(req.error ?? new Error('Failed to read medals'))
  })
}

export async function saveMedal(medal: MedalRecord): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MEDALS, 'readwrite')
    tx.objectStore(STORE_MEDALS).put(medal)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save medal'))
  })
}

export async function saveMedalsBatch(medals: MedalRecord[]): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MEDALS, 'readwrite')
    const store = tx.objectStore(STORE_MEDALS)
    for (const m of medals) store.put(m)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save medals batch'))
  })
}

export async function deleteMedal(id: string): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MEDALS, 'readwrite')
    tx.objectStore(STORE_MEDALS).delete(id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete medal'))
  })
}

export async function clearAllMedals(): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MEDALS, 'readwrite')
    tx.objectStore(STORE_MEDALS).clear()
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Failed to clear medals'))
  })
}

export async function hasSeededSamples(): Promise<boolean> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly')
    const req = tx.objectStore(STORE_META).get('seeded')
    req.onsuccess = () => resolve(Boolean(req.result?.value))
    req.onerror = () => reject(req.error ?? new Error('Failed to read meta'))
  })
}

export async function markSeededSamples(value = true): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite')
    tx.objectStore(STORE_META).put({ key: 'seeded', value })
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update meta'))
  })
}

export async function getCloudCachedMedals(uid: string): Promise<MedalRecord[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLOUD_CACHE, 'readonly')
    const idx = tx.objectStore(STORE_CLOUD_CACHE).index('by_uid')
    const req = idx.getAll(uid)
    req.onsuccess = () => {
      const rows = (req.result as CloudCacheEntry[]) ?? []
      resolve(rows.map((r) => r.medal))
    }
    req.onerror = () => reject(req.error ?? new Error('Failed to read cached cloud medals'))
  })
}

export async function putCloudCachedMedal(uid: string, medal: MedalRecord): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLOUD_CACHE, 'readwrite')
    tx.objectStore(STORE_CLOUD_CACHE).put({
      cacheKey: `${uid}::${medal.id}`,
      uid,
      medal,
    } satisfies CloudCacheEntry)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Failed to cache cloud medal'))
  })
}

export async function putCloudCachedMedalsBatch(uid: string, medals: MedalRecord[]): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLOUD_CACHE, 'readwrite')
    const store = tx.objectStore(STORE_CLOUD_CACHE)
    for (const medal of medals) {
      store.put({
        cacheKey: `${uid}::${medal.id}`,
        uid,
        medal,
      } satisfies CloudCacheEntry)
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Failed to cache cloud medals'))
  })
}

export async function deleteCloudCachedMedal(uid: string, medalId: string): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLOUD_CACHE, 'readwrite')
    tx.objectStore(STORE_CLOUD_CACHE).delete(`${uid}::${medalId}`)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete cached cloud medal'))
  })
}
