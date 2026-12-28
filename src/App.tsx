import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Box,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Contrast,
  Copy,
  Edit3,
  Eye,
  Globe,
  Layers,
  LayoutGrid,
  Lightbulb,
  Loader2,
  LogOut,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  RotateCw,
  Share2,
  Sparkles,
  Sun,
  SunMoon,
  Tag,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react'
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import { MedalForgeModal } from './components/MedalForgeModal'
import { ShareVaultModal } from './components/ShareVaultModal'
import {
  ShowcaseStage3D,
  type ShowcaseStageHandle,
  type StageCameraPreset,
} from './components/ShowcaseStage3D'
import { TrackerSidebar } from './components/TrackerSidebar'
import { auth, googleProvider, isFirebaseConfigured } from './firebase/client'
import {
  getTierMeta,
  MEDAL_TIERS,
  SHOWCASE_LAYOUTS,
  SHOWCASE_THEMES,
} from './constants/medalConfig'
import {
  deleteMedal,
  getAllMedals,
  getCloudCachedMedals,
  saveMedal,
  saveMedalsBatch,
} from './storage/medalDb'
import {
  deleteUserCloudMedal,
  fetchUserCloudMedals,
  saveUserCloudMedal,
  syncUserProfile,
} from './storage/cloudMedalStore'
import {
  buildPublicShareUrl,
  extractSharedSlugFromLocation,
  fetchPublicShowcaseBySlug,
  getOwnerPublicShowcase,
  getPublicShareOrigin,
  type PublicShowcaseConfig,
  syncSingleMedalToPublicShowcase,
} from './storage/publicShowcaseStore'
import type {
  MedalFilterState,
  MedalRecord,
  ShowcaseLayout,
  ShowcaseTheme,
} from './types/medal'

const INITIAL_FILTERS: MedalFilterState = {
  search: '',
  tier: 'all',
  category: 'all',
  year: 'all',
  favoritesOnly: false,
  sortBy: 'date-desc',
}

export function App() {
  const [authUser, setAuthUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [isSyncingCloud, setIsSyncingCloud] = useState(false)
  const [syncStatusLabel, setSyncStatusLabel] = useState<string | null>(null)
  const [pendingLocalMedals, setPendingLocalMedals] = useState<MedalRecord[]>([])

  const [sharedSlug, setSharedSlug] = useState<string | null>(() =>
    extractSharedSlugFromLocation()
  )
  const [publicShowcaseInfo, setPublicShowcaseInfo] = useState<PublicShowcaseConfig | null>(
    null
  )
  const [sharedNotFound, setSharedNotFound] = useState(false)
  const [ownerPublicConfig, setOwnerPublicConfig] = useState<PublicShowcaseConfig | null>(null)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [copiedPublicLink, setCopiedPublicLink] = useState(false)

  const isPublicView = sharedSlug !== null

  const [medals, setMedals] = useState<MedalRecord[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [filters, setFilters] = useState<MedalFilterState>(INITIAL_FILTERS)
  const [layout, setLayout] = useState<ShowcaseLayout>('rack')
  const [theme, setTheme] = useState<ShowcaseTheme>('obsidian')
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 900 : true
  )

  const [selectedMedalId, setSelectedMedalId] = useState<string | null>(null)
  const [inspectBack, setInspectBack] = useState(false)
  const [inspectAutoSpin, setInspectAutoSpin] = useState(false)
  const [resetViewCounter, setResetViewCounter] = useState(0)

  const [lightAngleDeg, setLightAngleDeg] = useState(35)
  const [lightSweep, setLightSweep] = useState(false)
  const [roomLightsBoost, setRoomLightsBoost] = useState(true)
  const [cameraPreset, setCameraPreset] = useState<StageCameraPreset>('overview')
  const [presetTrigger, setPresetTrigger] = useState(0)
  const [bloomEnabled, setBloomEnabled] = useState(true)
  const [show3dLabels, setShow3dLabels] = useState(true)
  const [exportingGlb, setExportingGlb] = useState(false)
  const [highContrastHud, setHighContrastHud] = useState(false)
  const [tourActive, setTourActive] = useState(false)
  const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 900 : true
  )
  const stageRef = useRef<ShowcaseStageHandle | null>(null)

  const [forgeModalOpen, setForgeModalOpen] = useState(false)
  const [editingMedal, setEditingMedal] = useState<MedalRecord | null>(null)
  const [droppedFile, setDroppedFile] = useState<File | null>(null)
  const [globalFileDrag, setGlobalFileDrag] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(t)
  }, [toast])

  useEffect(() => {
    const onPopState = () => {
      setSharedSlug(extractSharedSlugFromLocation())
      setSelectedMedalId(null)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigateToShowcasePath = useCallback((slug: string | null) => {
    const targetUrl = slug ? `/u/${slug}` : '/'
    const currentLocation = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (currentLocation !== targetUrl) {
      window.history.pushState({}, '', targetUrl)
    }
    setSelectedMedalId(null)
    setInspectBack(false)
    setInspectAutoSpin(false)
    setTourActive(false)
    setSharedSlug(slug)
  }, [])

  const migrateLocalMedalsToCloud = useCallback(
    async (uid: string, localList: MedalRecord[]) => {
      if (localList.length === 0) return []
      setIsSyncingCloud(true)
      const uploaded: MedalRecord[] = []
      try {
        for (let i = 0; i < localList.length; i++) {
          const item = localList[i]
          setSyncStatusLabel(`Syncing local medal ${i + 1} of ${localList.length}...`)
          const normalized: MedalRecord = {
            ...item,
            isSample: false,
            updatedAt: Math.max(item.createdAt || 1, item.updatedAt || Date.now()),
          }
          await saveUserCloudMedal(uid, normalized, null)
          await deleteMedal(item.id).catch(() => {})
          uploaded.push(normalized)
        }
        return uploaded
      } finally {
        setSyncStatusLabel(null)
        setIsSyncingCloud(false)
      }
    },
    []
  )

  // Keep authUser synced seamlessly across both owner mode and public showcase viewing
  useEffect(() => {
    if (!auth) {
      setAuthReady(true)
      return
    }
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user)
      setAuthReady(true)
    })
    return () => unsub()
  }, [])

  // Load public read-only trophy room when visiting /u/<slug>
  useEffect(() => {
    if (!sharedSlug) {
      setPublicShowcaseInfo(null)
      setSharedNotFound(false)
      return
    }
    let active = true
    setIsLoading(true)
    setSyncStatusLabel('Opening shared trophy room...')
    setSharedNotFound(false)

    fetchPublicShowcaseBySlug(sharedSlug)
      .then((res) => {
        if (!active) return
        if (!res) {
          setPublicShowcaseInfo(null)
          setMedals([])
          setSharedNotFound(true)
        } else {
          setPublicShowcaseInfo(res.config)
          setMedals(res.medals)
          setTheme(res.config.theme)
          setLayout(res.config.layout)
          setSharedNotFound(false)
        }
      })
      .catch((err) => {
        console.error('Failed to load shared showcase:', err)
        if (active) {
          setPublicShowcaseInfo(null)
          setMedals([])
          setSharedNotFound(true)
        }
      })
      .finally(() => {
        if (active) {
          setSyncStatusLabel(null)
          setIsLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [sharedSlug])

  // Load signed-in Cloud Vault or local guest IndexedDB vault when NOT in /u/<slug> public mode
  useEffect(() => {
    if (sharedSlug || !authReady) return
    let active = true

    async function loadPrivateOrGuest() {
      const user = authUser
      setPendingLocalMedals([])
      setSelectedMedalId(null)
      setInspectBack(false)
      setInspectAutoSpin(false)

      if (!user) {
        setOwnerPublicConfig(null)
        setIsLoading(true)
        try {
          const existing = await getAllMedals()
          const sampleRows = existing.filter((m) => m.isSample)
          if (sampleRows.length > 0) {
            await Promise.all(sampleRows.map((m) => deleteMedal(m.id).catch(() => {})))
          }
          if (active) {
            setMedals(isFirebaseConfigured ? [] : existing.filter((m) => !m.isSample))
          }
        } catch (err) {
          console.error(err)
        } finally {
          if (active) setIsLoading(false)
        }
        return
      }

      setIsSyncingCloud(true)
      setSyncStatusLabel('Loading your cloud vault...')
      try {
        const cached = await getCloudCachedMedals(user.uid).catch(() => [] as MedalRecord[])
        if (active && cached.length > 0) {
          setMedals(cached)
          setIsLoading(false)
        } else if (active) {
          setIsLoading(true)
        }

        await syncUserProfile(user)
        const [cloudMedals, ownerPublic] = await Promise.all([
          fetchUserCloudMedals(user.uid),
          getOwnerPublicShowcase(user.uid).catch(() => null),
        ])
        if (!active) return
        setOwnerPublicConfig(ownerPublic)

        const guestLocal = (await getAllMedals()).filter((m) => !m.isSample)
        const cloudIds = new Set(cloudMedals.map((m) => m.id))
        const unsyncedLocal = guestLocal.filter((m) => !cloudIds.has(m.id))

        if (cloudMedals.length === 0 && unsyncedLocal.length > 0) {
          const synced = await migrateLocalMedalsToCloud(user.uid, unsyncedLocal)
          if (active) {
            setMedals(synced)
            if (synced.length > 0) {
              showToast(`Synced ${synced.length} local medal(s) to your Google vault`)
            }
          }
        } else {
          setMedals(cloudMedals)
          if (unsyncedLocal.length > 0) {
            setPendingLocalMedals(unsyncedLocal)
          }
        }
      } catch (err) {
        console.error('Firebase vault load failed:', err)
        showToast(
          err instanceof Error
            ? `Cloud sync issue: ${err.message}`
            : 'Unable to load cloud medals'
        )
      } finally {
        if (active) {
          setSyncStatusLabel(null)
          setIsSyncingCloud(false)
          setIsLoading(false)
        }
      }
    }

    void loadPrivateOrGuest()
    return () => {
      active = false
    }
  }, [sharedSlug, authReady, authUser, migrateLocalMedalsToCloud, showToast])

  const handleGoogleSignIn = async () => {
    if (!auth || !googleProvider) {
      showToast('Cloud sign-in is unavailable until VITE_FIREBASE_* environment variables are configured.')
      return
    }
    if (isSigningIn) return
    setIsSigningIn(true)
    try {
      await signInWithPopup(auth, googleProvider)
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : ''
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showToast('Google sign-in cancelled')
      } else if (code === 'auth/popup-blocked') {
        showToast('Popup blocked by browser — allow popups for this site and retry')
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain'
        showToast(
          `Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains to enable Google Sign-In here.`
        )
      } else {
        showToast(err instanceof Error ? err.message : 'Google sign-in failed')
      }
    } finally {
      setIsSigningIn(false)
    }
  }

  const handleSignOut = async () => {
    if (!auth) return
    try {
      await signOut(auth)
      showToast('Signed out')
    } catch {
      showToast('Failed to sign out cleanly')
    }
  }

  const handleImportPendingLocalToCloud = async () => {
    if (!authUser || pendingLocalMedals.length === 0) return
    try {
      const uploaded = await migrateLocalMedalsToCloud(authUser.uid, pendingLocalMedals)
      setMedals((prev) => {
        const map = new Map(prev.map((m) => [m.id, m]))
        uploaded.forEach((m) => map.set(m.id, m))
        return [...map.values()]
      })
      setPendingLocalMedals([])
      showToast(`Imported ${uploaded.length} local medal(s) to your cloud vault`)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to sync local medals')
    }
  }

  const filteredMedals = useMemo(() => {
    const q = filters.search.trim().toLowerCase()
    const list = medals.filter((m) => {
      if (filters.tier !== 'all' && m.tier !== filters.tier) return false
      if (filters.category !== 'all' && m.category !== filters.category) return false
      if (filters.year !== 'all' && !m.dateEarned.startsWith(filters.year)) return false
      if (filters.favoritesOnly && !m.favorite) return false
      if (q) {
        const hay = `${m.title} ${m.event} ${m.location} ${m.metric} ${m.category} ${m.notes}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    list.sort((a, b) => {
      if (filters.sortBy === 'date-desc') return b.dateEarned.localeCompare(a.dateEarned)
      if (filters.sortBy === 'date-asc') return a.dateEarned.localeCompare(b.dateEarned)
      if (filters.sortBy === 'title') return a.title.localeCompare(b.title)
      const wa = getTierMeta(a.tier).rankWeight
      const wb = getTierMeta(b.tier).rankWeight
      return wb - wa || b.dateEarned.localeCompare(a.dateEarned)
    })

    return list
  }, [medals, filters])

  const selectedMedal = useMemo(
    () => medals.find((m) => m.id === selectedMedalId) ?? null,
    [medals, selectedMedalId]
  )

  const tierTallies = useMemo(() => {
    const map: Record<string, number> = { gold: 0, silver: 0, bronze: 0, finisher: 0, special: 0 }
    for (const m of medals) map[m.tier] = (map[m.tier] ?? 0) + 1
    return map
  }, [medals])

  const handleSelectMedal = useCallback((id: string | null) => {
    setSelectedMedalId(id)
    setInspectBack(false)
    setInspectAutoSpin(false)
    if (!id) setTourActive(false)
    if (id && typeof window !== 'undefined' && window.innerWidth <= 900) {
      setSidebarOpen(false)
    }
  }, [])

  // Guided curatorial tour: automatically cycles through filtered medals
  useEffect(() => {
    if (!tourActive || filteredMedals.length === 0) return
    if (!selectedMedalId) {
      setSelectedMedalId(filteredMedals[0].id)
      setInspectAutoSpin(true)
    }
    const timer = window.setInterval(() => {
      setSelectedMedalId((curr) => {
        if (filteredMedals.length === 0) return null
        const idx = filteredMedals.findIndex((m) => m.id === curr)
        const next = filteredMedals[(idx + 1) % filteredMedals.length]
        return next.id
      })
      setInspectBack(false)
      setInspectAutoSpin(true)
    }, 3800)
    return () => window.clearInterval(timer)
  }, [tourActive, filteredMedals, selectedMedalId])

  const handleSaveMedal = async (saved: MedalRecord) => {
    const previous = medals.find((m) => m.id === saved.id) ?? null
    const record: MedalRecord = authUser
      ? {
          ...saved,
          isSample: false,
          createdAt: previous?.createdAt ?? saved.createdAt ?? Date.now(),
          updatedAt: Math.max(
            previous?.createdAt ?? saved.createdAt ?? 1,
            (previous?.updatedAt ?? 0) + 1,
            Date.now()
          ),
        }
      : saved

    if (authUser) {
      setIsSyncingCloud(true)
      setSyncStatusLabel('Saving to cloud...')
      try {
        await saveUserCloudMedal(authUser.uid, record, previous)
        if (ownerPublicConfig?.isPublic) {
          const nextCount = previous ? medals.length : medals.length + 1
          const updatedPublic = await syncSingleMedalToPublicShowcase(
            authUser.uid,
            ownerPublicConfig,
            record,
            undefined,
            nextCount
          ).catch(() => null)
          if (updatedPublic) setOwnerPublicConfig(updatedPublic)
        }
      } finally {
        setSyncStatusLabel(null)
        setIsSyncingCloud(false)
      }
    } else {
      await saveMedal(record)
    }

    setMedals((prev) => {
      const idx = prev.findIndex((m) => m.id === record.id)
      if (idx >= 0) {
        const next = [...prev]
        next[idx] = record
        return next
      }
      return [record, ...prev]
    })
    setSelectedMedalId(record.id)
    setInspectBack(false)
    showToast(
      authUser
        ? `"${record.title}" forged & synced to your Google vault`
        : `"${record.title}" forged into your 3D showcase`
    )
  }

  const handleDeleteMedal = async (id: string) => {
    const target = medals.find((m) => m.id === id)
    if (authUser) {
      setIsSyncingCloud(true)
      try {
        await deleteUserCloudMedal(authUser.uid, id)
        if (ownerPublicConfig?.isPublic) {
          const updatedPublic = await syncSingleMedalToPublicShowcase(
            authUser.uid,
            ownerPublicConfig,
            null,
            id,
            Math.max(0, medals.length - 1)
          ).catch(() => null)
          if (updatedPublic) setOwnerPublicConfig(updatedPublic)
        }
      } finally {
        setIsSyncingCloud(false)
      }
    } else {
      await deleteMedal(id)
    }
    setMedals((prev) => prev.filter((m) => m.id !== id))
    if (selectedMedalId === id) setSelectedMedalId(null)
    if (target) showToast(`Removed "${target.title}"`)
  }

  const handleToggleFavorite = async (medal: MedalRecord) => {
    const updated: MedalRecord = {
      ...medal,
      favorite: !medal.favorite,
      updatedAt: Math.max(medal.createdAt || 1, (medal.updatedAt || 0) + 1, Date.now()),
    }
    if (authUser) {
      setIsSyncingCloud(true)
      try {
        await saveUserCloudMedal(authUser.uid, updated, medal)
        if (ownerPublicConfig?.isPublic) {
          const updatedPublic = await syncSingleMedalToPublicShowcase(
            authUser.uid,
            ownerPublicConfig,
            updated,
            undefined,
            medals.length
          ).catch(() => null)
          if (updatedPublic) setOwnerPublicConfig(updatedPublic)
        }
      } finally {
        setIsSyncingCloud(false)
      }
    } else {
      await saveMedal(updated)
    }
    setMedals((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
  }

  const handleExportJson = () => {
    const payload = JSON.stringify({ version: 1, exportedAt: Date.now(), medals }, null, 2)
    const blob = new Blob([payload], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `aurum-medals-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    showToast('Exported collection backup JSON')
  }

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      const list: MedalRecord[] = Array.isArray(parsed) ? parsed : parsed.medals
      if (!Array.isArray(list)) throw new Error('Invalid backup format')
      const valid = list.filter((m) => m && m.id && m.title && m.design?.processedFaceDataUrl)
      if (authUser) {
        setIsSyncingCloud(true)
        setSyncStatusLabel(`Importing ${valid.length} medals...`)
        try {
          for (const item of valid) {
            await saveUserCloudMedal(
              authUser.uid,
              {
                ...item,
                isSample: false,
                createdAt: item.createdAt || Date.now(),
                updatedAt: Math.max(item.createdAt || 1, item.updatedAt || Date.now()),
              },
              null
            )
          }
        } finally {
          setSyncStatusLabel(null)
          setIsSyncingCloud(false)
        }
      } else {
        await saveMedalsBatch(valid)
      }
      setMedals((prev) => {
        const map = new Map(prev.map((m) => [m.id, m]))
        valid.forEach((m) => map.set(m.id, m))
        return [...map.values()]
      })
      showToast(`Imported ${valid.length} medals into showcase`)
    } catch {
      showToast('Failed to import backup JSON')
    }
  }

  const stepSelectedMedal = useCallback(
    (dir: -1 | 1) => {
      if (filteredMedals.length === 0) return
      const idx = filteredMedals.findIndex((m) => m.id === selectedMedalId)
      const nextIdx =
        idx < 0
          ? 0
          : (idx + dir + filteredMedals.length) % filteredMedals.length
      handleSelectMedal(filteredMedals[nextIdx].id)
    },
    [filteredMedals, selectedMedalId, handleSelectMedal]
  )

  useEffect(() => {
    const onResize = () => setIsDesktopViewport(window.innerWidth > 900)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Keyboard 3D navigation & accessibility shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (forgeModalOpen || shareModalOpen) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === 'Escape') {
        if (selectedMedalId) handleSelectMedal(null)
        else if (tourActive) setTourActive(false)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        stepSelectedMedal(1)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        stepSelectedMedal(-1)
      } else if ((e.key === 'f' || e.key === 'F') && selectedMedalId) {
        setInspectAutoSpin(false)
        setInspectBack((b) => !b)
      } else if (e.key === 'r' || e.key === 'R') {
        setCameraPreset('overview')
        setResetViewCounter((c) => c + 1)
      } else if (e.key === '1' && !selectedMedalId) {
        setCameraPreset('overview')
        setPresetTrigger((n) => n + 1)
      } else if (e.key === '2' && !selectedMedalId) {
        setCameraPreset('hero')
        setPresetTrigger((n) => n + 1)
      } else if (e.key === '3' && !selectedMedalId) {
        setCameraPreset('wide')
        setPresetTrigger((n) => n + 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [forgeModalOpen, shareModalOpen, selectedMedalId, tourActive, handleSelectMedal, stepSelectedMedal])

  const viewportLeftInsetPx = sidebarOpen && !sharedNotFound && isDesktopViewport ? 338 : 0

  const handleExportGlb = async () => {
    if (!selectedMedal || exportingGlb || !stageRef.current) return
    setExportingGlb(true)
    try {
      await stageRef.current.exportMedalGlb(selectedMedal.id, selectedMedal.title)
      showToast(`Exported 3D model: ${selectedMedal.title}.glb`)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export .glb model')
    } finally {
      setExportingGlb(false)
    }
  }

  const openNewUpload = (file: File | null = null) => {
    if (!authUser && isFirebaseConfigured) {
      showToast('Sign in with Google to upload and save your medals')
      void handleGoogleSignIn()
      return
    }
    setEditingMedal(null)
    setDroppedFile(file)
    setForgeModalOpen(true)
  }

  return (
    <div
      className={`app-shell ${highContrastHud ? 'high-contrast-hud' : ''}`}
      style={{ '--stage-shift-x': `${viewportLeftInsetPx * 0.5}px` } as CSSProperties}
      onDragOver={(e) => {
        if (!isPublicView && e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setGlobalFileDrag(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalFileDrag(false)
      }}
      onDrop={(e) => {
        if (isPublicView || forgeModalOpen) {
          setGlobalFileDrag(false)
          return
        }
        const file = e.dataTransfer.files?.[0]
        if (
          file &&
          (file.type.startsWith('image/') || file.name.toLowerCase().endsWith('.dng'))
        ) {
          e.preventDefault()
          setGlobalFileDrag(false)
          openNewUpload(file)
        } else {
          setGlobalFileDrag(false)
        }
      }}
    >
      {/* TOP BAR */}
      <header className="top-bar">
        <div className="brand-cluster">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSidebarOpen((o) => !o)}
            title={sidebarOpen ? 'Hide tracker panel' : 'Show tracker panel'}
            aria-label={sidebarOpen ? 'Hide tracker panel' : 'Show tracker panel'}
          >
            {sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </button>

          <div className="brand-lockup">
            <div className="brand-emblem">
              {isPublicView ? <Globe size={17} /> : <Trophy size={17} />}
            </div>
            <div>
              <h1>
                {isPublicView
                  ? publicShowcaseInfo?.displayTitle || 'Public 3D Trophy Room'
                  : 'Aurum Vault'}
              </h1>
              <span className="brand-sub">
                {isPublicView
                  ? publicShowcaseInfo?.subtitle || 'Read-Only 3D Showcase'
                  : '3D Medal Showcase & Tracker'}
              </span>
            </div>
          </div>
        </div>

        <div className="tally-strip" aria-label="Medal tally summary">
          <div className="tally-chip total">
            <strong>{medals.length}</strong>
            <span>Total</span>
          </div>
          {MEDAL_TIERS.filter(
            (t, idx) => idx < 3 || (tierTallies[t.id] ?? 0) > 0
          ).map((t) => (
            <div key={t.id} className="tally-chip">
              <span className="tally-dot" style={{ backgroundColor: t.accent }} />
              <strong>{tierTallies[t.id] ?? 0}</strong>
              <span>{t.label.split(' ')[0]}</span>
            </div>
          ))}
        </div>

        <div className="stage-toolbar">
          <div className="stage-controls-group">
            <div className="segmented-group" role="group" aria-label="3D layout mode">
              {SHOWCASE_LAYOUTS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={`seg-btn ${layout === l.id ? 'active' : ''}`}
                  onClick={() => {
                    setLayout(l.id)
                    setSelectedMedalId(null)
                  }}
                  title={l.label}
                  aria-label={l.label}
                >
                  {l.id === 'rack' && <LayoutGrid size={14} />}
                  {l.id === 'arc' && <Layers size={14} />}
                  {l.id === 'carousel' && <Orbit size={14} />}
                  <span>{l.label}</span>
                </button>
              ))}
            </div>

            <div className="theme-picker" title="3D architectural scene & lighting">
              <SunMoon size={14} />
              <select
                aria-label="3D architectural scene"
                value={theme}
                onChange={(e) => {
                  const next = e.target.value as ShowcaseTheme
                  setTheme(next)
                  const meta = SHOWCASE_THEMES.find((t) => t.id === next)
                  if (meta) showToast(`Scene: ${meta.label}`)
                }}
              >
                {SHOWCASE_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="scene-cycle-btn"
                title="Cycle next 3D scene"
                aria-label="Cycle next 3D scene"
                onClick={() => {
                  const idx = SHOWCASE_THEMES.findIndex((t) => t.id === theme)
                  const next = SHOWCASE_THEMES[(idx + 1) % SHOWCASE_THEMES.length]
                  setTheme(next.id)
                  showToast(`Scene: ${next.label}`)
                }}
              >
                <ChevronRight size={13} />
              </button>
            </div>

            <button
              type="button"
              className={`icon-btn ${highContrastHud ? 'active-pill' : ''}`}
              onClick={() => setHighContrastHud((v) => !v)}
              title="Toggle high-contrast solid panels"
              aria-label="Toggle high-contrast panels"
            >
              <Contrast size={15} />
            </button>
          </div>

          <div className="top-actions-group">
            {isPublicView ? (
              <>
                {!sharedNotFound && sharedSlug && (
                  <button
                    type="button"
                    className="btn-secondary btn-share-header"
                    aria-label="Copy public trophy room link"
                    onClick={async () => {
                      const url = buildPublicShareUrl(sharedSlug, getPublicShareOrigin())
                      await navigator.clipboard.writeText(url).catch(() => {})
                      setCopiedPublicLink(true)
                      showToast('Copied public trophy room link')
                      window.setTimeout(() => setCopiedPublicLink(false), 2000)
                    }}
                  >
                    {copiedPublicLink ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedPublicLink ? 'Copied' : 'Copy Link'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn-primary upload-cta"
                  onClick={() => navigateToShowcasePath(null)}
                >
                  <Trophy size={15} />
                  <span>{authUser ? 'My Vault' : 'Create Your Vault'}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={`btn-share-header ${ownerPublicConfig?.isPublic ? 'is-live' : ''}`}
                  onClick={() => setShareModalOpen(true)}
                  title="Publish or manage your shareable 3D trophy room link"
                  aria-label="Share 3D trophy room"
                >
                  <Share2 size={14} />
                  <span>Share</span>
                  {ownerPublicConfig?.isPublic && (
                    <span className="share-live-dot" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  className="btn-primary upload-cta"
                  onClick={() => openNewUpload(null)}
                  aria-label="Upload Medal"
                >
                  <Plus size={16} />
                  <span className="cta-label-full">Upload Medal</span>
                  <span className="cta-label-short">Upload</span>
                </button>

                {authUser ? (
                  <div className="user-account-pill" title={authUser.email ?? 'Signed in with Google'}>
                    {authUser.photoURL ? (
                      <img
                        src={authUser.photoURL}
                        alt={authUser.displayName ?? 'User avatar'}
                        className="user-avatar"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="user-avatar-fallback">
                        {(authUser.displayName?.[0] || authUser.email?.[0] || 'G').toUpperCase()}
                      </span>
                    )}
                    <div className="user-meta-stack">
                      <span className="user-name-label">
                        {authUser.displayName?.split(' ')[0] ||
                          authUser.email?.split('@')[0] ||
                          'Cloud Vault'}
                      </span>
                      <span className="user-sync-sub">
                        {isSyncingCloud ? (
                          <>
                            <Loader2 size={10} className="spin-icon" />
                            <span>Syncing</span>
                          </>
                        ) : (
                          <>
                            <Cloud size={10} />
                            <span>Cloud Sync</span>
                          </>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="signout-icon-btn"
                      onClick={handleSignOut}
                      title="Sign out"
                      aria-label="Sign out"
                    >
                      <LogOut size={13} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn-auth-google"
                    onClick={handleGoogleSignIn}
                    disabled={!authReady || isSigningIn}
                    title="Sign in with your Gmail to persist medals across devices"
                    aria-label={isSigningIn ? 'Signing in' : 'Sign in with Google'}
                  >
                    {isSigningIn ? (
                      <Loader2 size={14} className="spin-icon" />
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.1 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.2-.2-1.8H12z"
                        />
                      </svg>
                    )}
                    <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      {pendingLocalMedals.length > 0 && authUser && !isPublicView && (
        <div className="guest-sync-banner" role="status">
          <span>
            Found <strong>{pendingLocalMedals.length}</strong> local medal(s) from guest mode on this
            browser. Save them to <strong>{authUser.email}</strong>?
          </span>
          <div className="guest-sync-actions">
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={isSyncingCloud}
              onClick={handleImportPendingLocalToCloud}
            >
              {isSyncingCloud ? (
                <>
                  <Loader2 size={12} className="spin-icon" />
                  <span>{syncStatusLabel ?? 'Syncing...'}</span>
                </>
              ) : (
                `Sync ${pendingLocalMedals.length} to Cloud`
              )}
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={isSyncingCloud}
              onClick={() => setPendingLocalMedals([])}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* MAIN WORKSPACE */}
      <main className="workspace-main">
        {sidebarOpen && !sharedNotFound && !isDesktopViewport && (
          <div
            className="sidebar-scrim"
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
          />
        )}
        {sidebarOpen && !sharedNotFound && (
          <TrackerSidebar
            allMedals={medals}
            filteredMedals={filteredMedals}
            filters={filters}
            selectedMedalId={selectedMedalId}
            readOnly={isPublicView}
            requiresSignIn={isFirebaseConfigured && !authUser}
            isSigningIn={isSigningIn}
            onSignIn={handleGoogleSignIn}
            showMobileClose={!isDesktopViewport}
            onCloseDrawer={() => setSidebarOpen(false)}
            onChangeFilters={setFilters}
            onSelectMedal={(id) => handleSelectMedal(id)}
            onEditMedal={(medal) => {
              if (isPublicView) return
              setEditingMedal(medal)
              setDroppedFile(null)
              setForgeModalOpen(true)
            }}
            onDeleteMedal={handleDeleteMedal}
            onToggleFavorite={handleToggleFavorite}
            onOpenUpload={() => {
              if (!isPublicView) openNewUpload(null)
            }}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
          />
        )}

        <section className="stage-container" aria-label="3D Medal Showcase Viewport">
          {isLoading ? (
            <div className="stage-loading">
              <Loader2 size={20} className="spin-icon" />
              <span>{syncStatusLabel ?? 'Polishing 3D showcase...'}</span>
            </div>
          ) : (
            <ShowcaseStage3D
              ref={stageRef}
              medals={filteredMedals}
              layout={layout}
              theme={theme}
              lightAngleDeg={lightAngleDeg}
              lightSweep={lightSweep}
              roomLightsBoost={roomLightsBoost}
              viewportLeftInsetPx={viewportLeftInsetPx}
              show3dLabels={show3dLabels}
              onToggleRoomLights={() => {
                setRoomLightsBoost((prev) => {
                  const next = !prev
                  const activeTheme = SHOWCASE_THEMES.find((t) => t.id === theme)
                  showToast(
                    `${activeTheme?.interactiveLabel ?? 'Room Lights'}: ${next ? 'On' : 'Soft'}`
                  )
                  return next
                })
              }}
              onToggleInspectBack={() => {
                setInspectAutoSpin(false)
                setInspectBack((b) => !b)
              }}
              onToggleLightSweep={() => setLightSweep((s) => !s)}
              cameraPreset={cameraPreset}
              presetTrigger={presetTrigger}
              bloomEnabled={bloomEnabled}
              selectedMedalId={selectedMedalId}
              inspectBack={inspectBack}
              inspectAutoSpin={inspectAutoSpin}
              resetViewCounter={resetViewCounter}
              onSelectMedal={handleSelectMedal}
            />
          )}

          {/* Empty Vault / Not Found Callout */}
          {!isLoading && (sharedNotFound || filteredMedals.length === 0) && (
            <div className="stage-empty-overlay">
              <div className="empty-glass-card">
                <Trophy size={32} />
                <h3>
                  {sharedNotFound
                    ? 'Trophy Room Not Found or Private'
                    : medals.length === 0
                      ? isPublicView
                        ? 'This Trophy Room Has No Medals Yet'
                        : authUser
                          ? 'Your Google Cloud Medal Vault is Empty'
                          : isFirebaseConfigured
                            ? 'Sign In to Build Your 3D Vault'
                            : 'Your 3D Medal Showcase is Ready'
                      : 'No Medals Match Current Filters'}
                </h3>
                <p>
                  {sharedNotFound
                    ? `No active public trophy room exists at "/u/${sharedSlug}". Its owner may have paused sharing or changed the handle.`
                    : medals.length === 0
                      ? isPublicView
                        ? 'Check back later when the athlete publishes medals to this room.'
                        : authUser
                          ? `Signed in as ${authUser.email ?? 'your Google account'}. Upload a medal photo and it will persist across sessions and devices.`
                          : isFirebaseConfigured
                            ? 'Sign in with Google to upload your own medal photos, sculpt custom 3D medallions, and save your showcase across devices.'
                            : 'Upload a photo of any medal to turn it into an interactive 3D medallion with custom ribbon, relief embossing, and engraved stats.'
                      : 'Try clearing search or filter chips, or view all medals.'}
                </p>
                <div className="empty-actions">
                  {sharedNotFound ? (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => navigateToShowcasePath(null)}
                    >
                      <Trophy size={15} /> Open Aurum Vault
                    </button>
                  ) : (
                    <>
                      {!isPublicView && (
                        medals.length === 0 && !authUser && isFirebaseConfigured ? (
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={!authReady || isSigningIn}
                            onClick={handleGoogleSignIn}
                          >
                            {isSigningIn ? (
                              <Loader2 size={15} className="spin-icon" />
                            ) : (
                              <Trophy size={15} />
                            )}
                            <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={() => openNewUpload(null)}
                          >
                            <Upload size={15} /> Upload Medal Image
                          </button>
                        )
                      )}
                      {medals.length > 0 && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => setFilters(INITIAL_FILTERS)}
                        >
                          Reset Filters
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Selected Medal Floating Inspector HUD */}
          {selectedMedal && (
            <div className="inspect-hud" role="region" aria-label="Selected Medal Details">
              <div className="inspect-header">
                <div className="inspect-title-wrap">
                  <span
                    className="tier-badge"
                    style={{
                      backgroundColor: getTierMeta(selectedMedal.tier).badgeBg,
                      color: getTierMeta(selectedMedal.tier).badgeText,
                    }}
                  >
                    {getTierMeta(selectedMedal.tier).label}
                  </span>
                  <h3>{selectedMedal.title}</h3>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => handleSelectMedal(null)}
                  title="Return to full showcase view"
                >
                  <Eye size={15} /> Overview
                </button>
              </div>

              <div className="inspect-meta-grid">
                {selectedMedal.metric && (
                  <div className="meta-kv">
                    <span>Result</span>
                    <strong>{selectedMedal.metric}</strong>
                  </div>
                )}
                {selectedMedal.dateEarned && (
                  <div className="meta-kv">
                    <span>Date</span>
                    <strong>{selectedMedal.dateEarned}</strong>
                  </div>
                )}
                {selectedMedal.event && (
                  <div className="meta-kv">
                    <span>Event</span>
                    <strong>{selectedMedal.event}</strong>
                  </div>
                )}
                {selectedMedal.location && (
                  <div className="meta-kv">
                    <span>Location</span>
                    <strong>{selectedMedal.location}</strong>
                  </div>
                )}
              </div>

              {selectedMedal.notes && (
                <p className="inspect-notes">“{selectedMedal.notes}”</p>
              )}

              <div className="inspect-controls">
                <div className="inspect-nav">
                  <button
                    type="button"
                    className="icon-chip"
                    onClick={() => stepSelectedMedal(-1)}
                    title="Previous medal"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-chip"
                    onClick={() => stepSelectedMedal(1)}
                    title="Next medal"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>

                <button
                  type="button"
                  className={`icon-chip ${inspectBack ? 'active' : ''}`}
                  onClick={() => {
                    setInspectAutoSpin(false)
                    setInspectBack((b) => !b)
                  }}
                >
                  <Repeat size={14} />
                  <span>
                    {inspectBack
                      ? 'Front Face'
                      : selectedMedal.design.backMode === 'image' &&
                          selectedMedal.design.processedBackDataUrl
                        ? 'Back Photo'
                        : 'Engraved Back'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`icon-chip ${inspectAutoSpin ? 'active' : ''}`}
                  onClick={() => setInspectAutoSpin((s) => !s)}
                >
                  <RotateCw size={14} />
                  <span>360° Spin</span>
                </button>

                <button
                  type="button"
                  className={`icon-chip ${lightSweep ? 'active' : ''}`}
                  onClick={() => setLightSweep((s) => !s)}
                  title="Sweep light across the medal to inspect natural metallic sheen"
                >
                  <Sun size={14} />
                  <span>Light Sweep</span>
                </button>

                <button
                  type="button"
                  className="icon-chip"
                  disabled={exportingGlb}
                  onClick={handleExportGlb}
                  title="Export 3D medal model as binary .glb"
                >
                  {exportingGlb ? <Loader2 size={14} className="spin-icon" /> : <Box size={14} />}
                  <span>3D .glb</span>
                </button>

                {!isPublicView && (
                  <>
                    <button
                      type="button"
                      className="icon-chip"
                      onClick={() => {
                        setEditingMedal(selectedMedal)
                        setDroppedFile(null)
                        setForgeModalOpen(true)
                      }}
                    >
                      <Edit3 size={14} />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      className="icon-chip danger"
                      onClick={() => handleDeleteMedal(selectedMedal.id)}
                      title="Delete medal"
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Floating Curatorial Studio Dock */}
          {!selectedMedal && filteredMedals.length > 0 && (
            <div className="museum-dock" role="toolbar" aria-label="3D Studio Controls">
              <button
                type="button"
                className={`dock-btn ${tourActive ? 'active' : ''}`}
                onClick={() => setTourActive((t) => !t)}
                title="Start guided curatorial tour through medals"
              >
                {tourActive ? <Pause size={13} /> : <Play size={13} />}
                <span>{tourActive ? 'Pause Tour' : 'Guided Tour'}</span>
              </button>

              <div className="dock-divider" />

              <label className="dock-light-control" title="Sweep studio spotlight angle">
                <Sun size={13} />
                <span className="dock-label">Light</span>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={5}
                  value={lightAngleDeg}
                  aria-label="Studio light angle"
                  onChange={(e) => {
                    setLightSweep(false)
                    setLightAngleDeg(parseInt(e.target.value, 10))
                  }}
                />
              </label>

              <button
                type="button"
                className={`dock-btn ${lightSweep ? 'active' : ''}`}
                onClick={() => setLightSweep((s) => !s)}
                title="Automatically sweep spotlight so metals shimmer"
              >
                <RotateCw size={12} />
                <span>Sweep</span>
              </button>

              <button
                type="button"
                className={`dock-btn ${roomLightsBoost ? 'active' : ''}`}
                onClick={() => setRoomLightsBoost((v) => !v)}
                title="Toggle surrounding room torches, lamps, and spotlights"
              >
                <Lightbulb size={13} />
                <span>Room Props</span>
              </button>

              <button
                type="button"
                className={`dock-btn ${bloomEnabled && theme !== 'ivory' ? 'active' : ''}`}
                onClick={() => setBloomEnabled((b) => !b)}
                title="Toggle subtle metallic specular bloom"
                disabled={theme === 'ivory'}
              >
                <Sparkles size={13} />
                <span>Bloom</span>
              </button>

              <button
                type="button"
                className={`dock-btn ${show3dLabels ? 'active' : ''}`}
                onClick={() => setShow3dLabels((v) => !v)}
                title="Toggle spatial 3D labels & hotspots"
              >
                <Tag size={13} />
                <span>3D Tags</span>
              </button>

              <div className="dock-divider" />

              <div className="dock-preset-group" role="group" aria-label="Camera angle presets">
                <Camera size={13} className="dock-cam-icon" />
                {(['overview', 'hero', 'wide'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`dock-btn dock-btn-sm ${cameraPreset === preset ? 'active' : ''}`}
                    onClick={() => {
                      setCameraPreset(preset)
                      setPresetTrigger((n) => n + 1)
                    }}
                  >
                    {preset === 'overview' ? 'Front' : preset === 'hero' ? 'Hero 3/4' : 'Wide Room'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="dock-btn"
                onClick={() => {
                  setCameraPreset('overview')
                  setResetViewCounter((c) => c + 1)
                }}
                title="Reset camera overview"
              >
                <RotateCcw size={13} />
                <span>Reset</span>
              </button>
            </div>
          )}
        </section>
      </main>

      {/* Global File Drag Drop Overlay */}
      {globalFileDrag && !forgeModalOpen && (
        <div className="global-drop-overlay">
          <div className="global-drop-box">
            <Upload size={40} />
            <h2>Drop Medal Image to Forge in 3D</h2>
            <p>Release to frame, emboss, and add to your showcase</p>
          </div>
        </div>
      )}

      {/* Upload / Edit Modal */}
      {forgeModalOpen && (
        <MedalForgeModal
          initialMedal={editingMedal}
          initialFile={droppedFile}
          onClose={() => {
            setForgeModalOpen(false)
            setEditingMedal(null)
            setDroppedFile(null)
          }}
          onSave={handleSaveMedal}
        />
      )}

      {/* Shareable Public Trophy Room Modal */}
      {shareModalOpen && !isPublicView && (
        <ShareVaultModal
          authUser={authUser}
          medals={medals}
          currentTheme={theme}
          currentLayout={layout}
          existingConfig={ownerPublicConfig}
          isSigningIn={isSigningIn}
          onSignIn={handleGoogleSignIn}
          onConfigUpdated={(next) => {
            setOwnerPublicConfig(next)
            showToast(
              next.isPublic
                ? `Trophy room live at /u/${next.slug}`
                : 'Public trophy room link paused'
            )
          }}
          onOpenPreviewSlug={(slug) => navigateToShowcasePath(slug)}
          onClose={() => setShareModalOpen(false)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="toast-pill" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}

export default App
