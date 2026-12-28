import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Brush,
  Camera,
  Check,
  Eraser,
  Hand,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  RotateCw,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import {
  EDGE_STYLES,
  MEDAL_CATEGORIES,
  MEDAL_SHAPES,
  MEDAL_TIERS,
  METAL_FINISHES,
  RIBBON_PRESETS,
} from '../constants/medalConfig'
import type {
  BackFaceMode,
  CropConfig,
  EdgeStyle,
  MedalCategory,
  MedalRecord,
  MedalShape,
  MedalTier,
  MetalFinish,
  RibbonStyle,
} from '../types/medal'
import {
  brushEditAlphaMask,
  fileToCompressedDataUrl,
  inspectUploadedBackground,
  magicWandEraseAtPoint,
  processMedalFaceImage,
  traceMedalShapePath,
} from '../utils/imageProcessor'
import { runNeuralMedalCutout } from '../utils/neuralSegmentation'
import { CameraScanModal } from './CameraScanModal'
import { MedalPreview3D } from './MedalPreview3D'
import { PhotoTipsBanner } from './PhotoTipsBanner'

interface MedalForgeModalProps {
  initialMedal: MedalRecord | null
  initialFile: File | null
  onClose: () => void
  onSave: (medal: MedalRecord) => Promise<void>
}

type CutoutMode = 'ai' | 'color' | 'none'
type CanvasTool = 'move' | 'wand' | 'erase' | 'restore'

const DEFAULT_CROP: CropConfig = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotationDeg: 0,
  removeBg: false,
  bgThreshold: 14,
}

function titleFromFilename(name: string): string {
  const base = name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim()
  if (!base) return 'Uploaded Medal'
  return base.replace(/\b\w/g, (c) => c.toUpperCase())
}

export function MedalForgeModal({
  initialMedal,
  initialFile,
  onClose,
  onSave,
}: MedalForgeModalProps) {
  const isEditing = Boolean(initialMedal)
  const frontFileInputRef = useRef<HTMLInputElement | null>(null)
  const backFileInputRef = useRef<HTMLInputElement | null>(null)
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const aiCacheRef = useRef<Map<string, string>>(new Map())
  const brushQueueRef = useRef<Promise<void>>(Promise.resolve())
  const dragState = useRef<{
    active: boolean
    x: number
    y: number
    ox: number
    oy: number
    lastNx: number
    lastNy: number
  }>({
    active: false,
    x: 0,
    y: 0,
    ox: 0,
    oy: 0,
    lastNx: 0,
    lastNy: 0,
  })

  // Front face state
  const [rawImageDataUrl, setRawImageDataUrl] = useState<string>(
    initialMedal?.design.rawImageDataUrl ?? ''
  )
  const [workingFrontUrl, setWorkingFrontUrl] = useState<string>(
    initialMedal?.design.workingFrontDataUrl ?? initialMedal?.design.rawImageDataUrl ?? ''
  )
  const [processedFaceDataUrl, setProcessedFaceDataUrl] = useState<string>(
    initialMedal?.design.processedFaceDataUrl ?? ''
  )
  const [crop, setCrop] = useState<CropConfig>(initialMedal?.design.cropConfig ?? DEFAULT_CROP)
  const [frontCutoutMode, setFrontCutoutMode] = useState<CutoutMode>(
    initialMedal?.design.cutoutMode ??
      (initialMedal?.design.cropConfig.removeBg ? 'color' : 'none')
  )
  const [undoFront, setUndoFront] = useState<string[]>([])

  // Back face state
  const [backMode, setBackMode] = useState<BackFaceMode>(
    initialMedal?.design.backMode ?? 'engraved'
  )
  const [rawBackImageDataUrl, setRawBackImageDataUrl] = useState<string>(
    initialMedal?.design.rawBackImageDataUrl ?? ''
  )
  const [workingBackUrl, setWorkingBackUrl] = useState<string>(
    initialMedal?.design.workingBackDataUrl ?? initialMedal?.design.rawBackImageDataUrl ?? ''
  )
  const [processedBackDataUrl, setProcessedBackDataUrl] = useState<string>(
    initialMedal?.design.processedBackDataUrl ?? ''
  )
  const [backCrop, setBackCrop] = useState<CropConfig>(
    initialMedal?.design.backCropConfig ?? DEFAULT_CROP
  )
  const [backCutoutMode, setBackCutoutMode] = useState<CutoutMode>(
    initialMedal?.design.backCutoutMode ??
      (initialMedal?.design.backCropConfig?.removeBg ? 'color' : 'none')
  )
  const [undoBack, setUndoBack] = useState<string[]>([])

  const [activeFaceTab, setActiveFaceTab] = useState<'front' | 'back'>('front')
  const [activeTool, setActiveTool] = useState<CanvasTool>('move')
  const [previewFocusTrigger, setPreviewFocusTrigger] = useState(0)
  const [cameraScanTarget, setCameraScanTarget] = useState<'front' | 'back' | null>(null)

  const [shape, setShape] = useState<MedalShape>(initialMedal?.design.shape ?? 'exact')
  const [metalFinish, setMetalFinish] = useState<MetalFinish>(
    initialMedal?.design.metalFinish ?? 'gold'
  )
  const [edgeStyle, setEdgeStyle] = useState<EdgeStyle>(
    initialMedal?.design.edgeStyle ?? 'reeded'
  )
  const [thickness, setThickness] = useState<number>(initialMedal?.design.thickness ?? 0.13)
  const [embossDepth, setEmbossDepth] = useState<number>(
    initialMedal?.design.embossDepth ?? 0.22
  )
  const [ribbonStyle, setRibbonStyle] = useState<RibbonStyle>(
    initialMedal?.design.ribbonStyle ?? 'auto'
  )
  const [ribbonPrimaryColor, setRibbonPrimaryColor] = useState<string>(
    initialMedal?.design.ribbonPrimaryColor ?? '#1e3a8a'
  )
  const [ribbonSecondaryColor, setRibbonSecondaryColor] = useState<string>(
    initialMedal?.design.ribbonSecondaryColor ?? '#eab308'
  )
  const [ribbonText, setRibbonText] = useState<string>(
    initialMedal?.design.ribbonText ?? ''
  )
  const [ribbonTextEnabled, setRibbonTextEnabled] = useState<boolean>(
    initialMedal?.design.ribbonText !== ''
  )
  const [ribbonTextColor, setRibbonTextColor] = useState<string>(
    initialMedal?.design.ribbonTextColor ?? ''
  )

  const [title, setTitle] = useState<string>(initialMedal?.title ?? '')
  const [event, setEvent] = useState<string>(initialMedal?.event ?? '')
  const [location, setLocation] = useState<string>(initialMedal?.location ?? '')
  const [dateEarned, setDateEarned] = useState<string>(
    initialMedal?.dateEarned ?? new Date().toISOString().slice(0, 10)
  )
  const [category, setCategory] = useState<MedalCategory>(
    initialMedal?.category ?? 'Running & Endurance'
  )
  const [tier, setTier] = useState<MedalTier>(initialMedal?.tier ?? 'gold')
  const [metric, setMetric] = useState<string>(initialMedal?.metric ?? '')
  const [notes, setNotes] = useState<string>(initialMedal?.notes ?? '')
  const [favorite, setFavorite] = useState<boolean>(initialMedal?.favorite ?? false)

  const [draggingSlot, setDraggingSlot] = useState<'front' | 'back' | null>(null)
  const [processingError, setProcessingError] = useState<string | null>(null)
  const [isDecodingImage, setIsDecodingImage] = useState(false)
  const [isRunningAi, setIsRunningAi] = useState(false)
  const [isUpdatingFace, setIsUpdatingFace] = useState(false)
  const [processingStage, setProcessingStage] = useState<{
    title: string
    detail: string
  } | null>(null)
  const [uploadInitialRotation, setUploadInitialRotation] = useState<number>(0)
  const [isSaving, setIsSaving] = useState(false)
  const [autoDetectedHint, setAutoDetectedHint] = useState<string | null>(null)

  const isBusyProcessing = isDecodingImage || isRunningAi || isSaving

  const normalizeAngle = (deg: number) => {
    let a = ((deg + 180) % 360 + 360) % 360 - 180
    if (a === -180) a = 180
    return a
  }

  const getOrComputeAiCutout = async (rawUrl: string): Promise<string> => {
    const cached = aiCacheRef.current.get(rawUrl)
    if (cached) return cached
    setIsRunningAi(true)
    setProcessingStage({
      title: 'Isolating exact medal cutout...',
      detail: 'Running local AI silhouette & strap removal (first upload may take a few seconds).',
    })
    try {
      const cutout = await runNeuralMedalCutout(rawUrl)
      aiCacheRef.current.set(rawUrl, cutout)
      return cutout
    } finally {
      setIsRunningAi(false)
    }
  }

  const applyFrontDataUrl = async (
    dataUrl: string,
    suggestedTitle: string | null,
    alreadyCutOut = false
  ) => {
    setProcessingError(null)
    const bgInfo = alreadyCutOut
      ? { hasTransparency: true, hasUniformBorder: false }
      : await inspectUploadedBackground(dataUrl)

    const initialRot = rawImageDataUrl ? 0 : uploadInitialRotation
    const nextShape: MedalShape = isEditing ? shape : 'exact'
    if (!isEditing) setShape('exact')
    if (!title.trim() && suggestedTitle) setTitle(suggestedTitle)

    setRawImageDataUrl(dataUrl)
    setUndoFront([])
    setActiveFaceTab('front')
    setPreviewFocusTrigger((t) => t + 1)

    if (bgInfo.hasTransparency) {
      const nextCrop: CropConfig = { ...DEFAULT_CROP, rotationDeg: initialRot, removeBg: false }
      setWorkingFrontUrl(dataUrl)
      setFrontCutoutMode('none')
      setCrop(nextCrop)
      const res = await processMedalFaceImage(dataUrl, nextShape, nextCrop)
      setProcessedFaceDataUrl(res.faceDataUrl)
      setRibbonPrimaryColor(res.primaryColor)
      setRibbonSecondaryColor(res.secondaryColor)
      if (!isEditing) {
        setMetalFinish(res.suggestedFinish)
        setAutoDetectedHint(`Exact ${res.suggestedFinish} silhouette traced`)
      }
      return
    }

    // Show immediate rotated preview while AI neural cutout runs (~1-2s locally)
    const tempCrop: CropConfig = { ...DEFAULT_CROP, rotationDeg: initialRot, removeBg: false }
    setWorkingFrontUrl(dataUrl)
    setCrop(tempCrop)
    setFrontCutoutMode('ai')

    try {
      const aiCutoutUrl = await getOrComputeAiCutout(dataUrl)
      setProcessingStage({
        title: 'Tracing 3D contour & finish...',
        detail: 'Extracting silhouette relief and rim tone for 3D preview.',
      })
      setWorkingFrontUrl(aiCutoutUrl)
      const res = await processMedalFaceImage(aiCutoutUrl, nextShape, tempCrop)
      setProcessedFaceDataUrl(res.faceDataUrl)
      setRibbonPrimaryColor(res.primaryColor)
      setRibbonSecondaryColor(res.secondaryColor)
      if (!isEditing) {
        setMetalFinish(res.suggestedFinish)
        if (res.suggestedFinish === 'gold') setTier('gold')
        else if (res.suggestedFinish === 'silver') setTier('silver')
        else if (res.suggestedFinish === 'bronze') setTier('bronze')
        setAutoDetectedHint(`AI cutout + ${res.suggestedFinish} exact shape`)
      }
    } catch {
      // Fallback to fast border flood-fill if neural WASM fails
      const fbCrop: CropConfig = {
        ...DEFAULT_CROP,
        rotationDeg: initialRot,
        removeBg: bgInfo.hasUniformBorder,
      }
      setFrontCutoutMode(bgInfo.hasUniformBorder ? 'color' : 'none')
      setCrop(fbCrop)
      const res = await processMedalFaceImage(dataUrl, nextShape, fbCrop)
      setProcessedFaceDataUrl(res.faceDataUrl)
      setRibbonPrimaryColor(res.primaryColor)
      setRibbonSecondaryColor(res.secondaryColor)
    } finally {
      setProcessingStage(null)
    }
  }

  const applyBackDataUrl = async (dataUrl: string, alreadyCutOut = false) => {
    setProcessingError(null)
    const bgInfo = alreadyCutOut
      ? { hasTransparency: true, hasUniformBorder: false }
      : await inspectUploadedBackground(dataUrl)

    const initialRot = rawImageDataUrl ? 0 : uploadInitialRotation
    setRawBackImageDataUrl(dataUrl)
    setUndoBack([])
    setBackMode('image')

    if (rawImageDataUrl) {
      setActiveFaceTab('back')
      setPreviewFocusTrigger((t) => t + 1)
    }

    if (bgInfo.hasTransparency) {
      const nextCrop: CropConfig = { ...DEFAULT_CROP, rotationDeg: initialRot, removeBg: false }
      setWorkingBackUrl(dataUrl)
      setBackCutoutMode('none')
      setBackCrop(nextCrop)
      const res = await processMedalFaceImage(dataUrl, shape, nextCrop)
      setProcessedBackDataUrl(res.faceDataUrl)
      setProcessingStage(null)
      return
    }

    const tempCrop: CropConfig = { ...DEFAULT_CROP, rotationDeg: initialRot, removeBg: false }
    setWorkingBackUrl(dataUrl)
    setBackCrop(tempCrop)
    setBackCutoutMode('ai')

    try {
      const aiCutoutUrl = await getOrComputeAiCutout(dataUrl)
      setProcessingStage({
        title: 'Aligning back 3D texture...',
        detail: 'Preparing reverse relief map for 3D preview.',
      })
      setWorkingBackUrl(aiCutoutUrl)
      const res = await processMedalFaceImage(aiCutoutUrl, shape, tempCrop)
      setProcessedBackDataUrl(res.faceDataUrl)
    } catch {
      const fbCrop: CropConfig = {
        ...DEFAULT_CROP,
        rotationDeg: initialRot,
        removeBg: bgInfo.hasUniformBorder,
      }
      setBackCutoutMode(bgInfo.hasUniformBorder ? 'color' : 'none')
      setBackCrop(fbCrop)
      const res = await processMedalFaceImage(dataUrl, shape, fbCrop)
      setProcessedBackDataUrl(res.faceDataUrl)
    } finally {
      setProcessingStage(null)
    }
  }

  const handleUploadFrontFile = async (file: File) => {
    try {
      setIsDecodingImage(true)
      setProcessingStage({
        title: 'Loading & decoding front photo...',
        detail: file.name.toLowerCase().endsWith('.dng')
          ? 'Decoding RAW (.DNG) image sensor data — please wait...'
          : 'Reading & compressing photo for cutout processing...',
      })
      const dataUrl = await fileToCompressedDataUrl(file)
      await applyFrontDataUrl(dataUrl, titleFromFilename(file.name), false)
    } catch (err) {
      setProcessingError(err instanceof Error ? err.message : 'Unable to process front image')
      setProcessingStage(null)
    } finally {
      setIsDecodingImage(false)
    }
  }

  const handleUploadBackFile = async (file: File) => {
    try {
      setIsDecodingImage(true)
      setProcessingStage({
        title: 'Loading & decoding back photo...',
        detail: file.name.toLowerCase().endsWith('.dng')
          ? 'Decoding RAW (.DNG) image sensor data — please wait...'
          : 'Reading & compressing back photo for cutout processing...',
      })
      const dataUrl = await fileToCompressedDataUrl(file)
      await applyBackDataUrl(dataUrl, false)
    } catch (err) {
      setProcessingError(err instanceof Error ? err.message : 'Unable to process back image')
      setProcessingStage(null)
    } finally {
      setIsDecodingImage(false)
    }
  }

  useEffect(() => {
    if (initialFile) {
      handleUploadFrontFile(initialFile)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile])

  // Re-process front face texture whenever working image, crop, or shape changes
  useEffect(() => {
    if (!workingFrontUrl) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setIsUpdatingFace(true)
      try {
        const res = await processMedalFaceImage(workingFrontUrl, shape, crop)
        if (!cancelled) {
          setProcessedFaceDataUrl(res.faceDataUrl)
          setRibbonPrimaryColor(res.primaryColor)
          setRibbonSecondaryColor(res.secondaryColor)
        }
      } catch {
        // Ignore transient decode error
      } finally {
        if (!cancelled) setIsUpdatingFace(false)
      }
    }, 50)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [workingFrontUrl, shape, crop])

  // Re-process back face texture whenever working back image, crop, or shape changes
  useEffect(() => {
    if (!workingBackUrl) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setIsUpdatingFace(true)
      try {
        const res = await processMedalFaceImage(workingBackUrl, shape, backCrop)
        if (!cancelled) {
          setProcessedBackDataUrl(res.faceDataUrl)
        }
      } catch {
        // Ignore transient decode error
      } finally {
        if (!cancelled) setIsUpdatingFace(false)
      }
    }, 50)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [workingBackUrl, shape, backCrop])

  const activeProcessedUrl =
    activeFaceTab === 'front' ? processedFaceDataUrl : processedBackDataUrl
  const activeCrop = activeFaceTab === 'front' ? crop : backCrop
  const activeCutoutMode = activeFaceTab === 'front' ? frontCutoutMode : backCutoutMode
  const activeUndoStack = activeFaceTab === 'front' ? undoFront : undoBack

  const updateActiveCrop = (updater: (prev: CropConfig) => CropConfig) => {
    if (activeFaceTab === 'front') setCrop(updater)
    else setBackCrop(updater)
  }

  const handleSwitchCutoutMode = async (mode: CutoutMode) => {
    const rawUrl = activeFaceTab === 'front' ? rawImageDataUrl : rawBackImageDataUrl
    if (!rawUrl) return

    if (activeFaceTab === 'front') setFrontCutoutMode(mode)
    else setBackCutoutMode(mode)

    if (mode === 'none') {
      if (activeFaceTab === 'front') setWorkingFrontUrl(rawUrl)
      else setWorkingBackUrl(rawUrl)
      updateActiveCrop((c) => ({ ...c, removeBg: false }))
      return
    }

    if (mode === 'color') {
      if (activeFaceTab === 'front') setWorkingFrontUrl(rawUrl)
      else setWorkingBackUrl(rawUrl)
      updateActiveCrop((c) => ({ ...c, removeBg: true }))
      return
    }

    // 'ai'
    updateActiveCrop((c) => ({ ...c, removeBg: false }))
    try {
      const aiUrl = await getOrComputeAiCutout(rawUrl)
      if (activeFaceTab === 'front') setWorkingFrontUrl(aiUrl)
      else setWorkingBackUrl(aiUrl)
    } catch {
      setProcessingError('AI cutout failed; switched to Color Key mode.')
      if (activeFaceTab === 'front') setFrontCutoutMode('color')
      else setBackCutoutMode('color')
      updateActiveCrop((c) => ({ ...c, removeBg: true }))
    } finally {
      setProcessingStage(null)
    }
  }

  const pushActiveUndo = (url: string) => {
    if (activeFaceTab === 'front') {
      setUndoFront((prev) => [...prev.slice(-7), url])
    } else {
      setUndoBack((prev) => [...prev.slice(-7), url])
    }
  }

  const handleUndoTouchUp = () => {
    if (activeFaceTab === 'front' && undoFront.length > 0) {
      const last = undoFront[undoFront.length - 1]
      setUndoFront((u) => u.slice(0, -1))
      setWorkingFrontUrl(last)
    } else if (activeFaceTab === 'back' && undoBack.length > 0) {
      const last = undoBack[undoBack.length - 1]
      setUndoBack((u) => u.slice(0, -1))
      setWorkingBackUrl(last)
    }
  }

  const setActiveWorkingUrl = (nextUrl: string) => {
    if (activeFaceTab === 'front') setWorkingFrontUrl(nextUrl)
    else setWorkingBackUrl(nextUrl)
  }

  // Draw 2D interactive alignment overlay canvas for active face tab
  useEffect(() => {
    const canvas = cropCanvasRef.current
    if (!canvas || !activeProcessedUrl) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const img = new Image()
    img.onload = () => {
      const size = canvas.width
      ctx.clearRect(0, 0, size, size)

      const sq = 12
      for (let y = 0; y < size; y += sq) {
        for (let x = 0; x < size; x += sq) {
          ctx.fillStyle = (x / sq + y / sq) % 2 === 0 ? '#1a202c' : '#232b3b'
          ctx.fillRect(x, y, sq, sq)
        }
      }

      ctx.drawImage(img, 0, 0, size, size)

      if (shape !== 'cutout' && shape !== 'exact') {
        ctx.save()
        traceMedalShapePath(ctx, shape, size, 6)
        ctx.strokeStyle = 'rgba(245, 196, 81, 0.9)'
        ctx.lineWidth = 2.5
        ctx.setLineDash([5, 4])
        ctx.stroke()
        ctx.restore()
      }
    }
    img.src = activeProcessedUrl
  }, [activeProcessedUrl, shape])

  const previewMedal: MedalRecord | null = useMemo(() => {
    if (!processedFaceDataUrl) return null
    return {
      id: initialMedal?.id ?? 'preview-medal',
      title: title.trim() || 'Untitled Medal',
      event: event.trim(),
      location: location.trim(),
      dateEarned,
      category,
      tier,
      metric: metric.trim(),
      notes: notes.trim(),
      favorite,
      createdAt: initialMedal?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
      design: {
        rawImageDataUrl,
        workingFrontDataUrl: workingFrontUrl || undefined,
        processedFaceDataUrl,
        cropConfig: crop,
        cutoutMode: frontCutoutMode,
        backMode: backMode === 'image' && processedBackDataUrl ? 'image' : 'engraved',
        rawBackImageDataUrl: rawBackImageDataUrl || undefined,
        workingBackDataUrl: workingBackUrl || undefined,
        processedBackDataUrl: processedBackDataUrl || undefined,
        backCropConfig: rawBackImageDataUrl ? backCrop : undefined,
        backCutoutMode: rawBackImageDataUrl ? backCutoutMode : undefined,
        shape,
        metalFinish,
        edgeStyle,
        thickness,
        embossDepth,
        ribbonStyle,
        ribbonPrimaryColor,
        ribbonSecondaryColor,
        ribbonText: ribbonTextEnabled
          ? ribbonText.trim() || event.trim() || title.trim() || undefined
          : '',
        ribbonTextColor: ribbonTextColor || undefined,
      },
    }
  }, [
    initialMedal,
    title,
    event,
    location,
    dateEarned,
    category,
    tier,
    metric,
    notes,
    favorite,
    rawImageDataUrl,
    workingFrontUrl,
    processedFaceDataUrl,
    crop,
    frontCutoutMode,
    backMode,
    rawBackImageDataUrl,
    workingBackUrl,
    processedBackDataUrl,
    backCrop,
    backCutoutMode,
    shape,
    metalFinish,
    edgeStyle,
    thickness,
    embossDepth,
    ribbonStyle,
    ribbonPrimaryColor,
    ribbonSecondaryColor,
    ribbonText,
    ribbonTextEnabled,
    ribbonTextColor,
  ])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!previewMedal) {
      setProcessingError('Please upload at least a front medal image first.')
      return
    }
    setIsSaving(true)
    try {
      const id = initialMedal?.id ?? crypto.randomUUID()
      await onSave({
        ...previewMedal,
        id,
        isSample: false,
        updatedAt: Date.now(),
      })
      onClose()
    } catch (err) {
      setProcessingError(err instanceof Error ? err.message : 'Failed to save medal')
    } finally {
      setIsSaving(false)
    }
  }

  const switchFaceTab = (side: 'front' | 'back') => {
    setActiveFaceTab(side)
    setPreviewFocusTrigger((t) => t + 1)
  }

  const hasBackImage = Boolean(rawBackImageDataUrl && processedBackDataUrl)

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = cropCanvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))

    if (activeTool === 'move') {
      dragState.current = {
        active: true,
        x: e.clientX,
        y: e.clientY,
        ox: activeCrop.offsetX,
        oy: activeCrop.offsetY,
        lastNx: nx,
        lastNy: ny,
      }
      ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
      return
    }

    const currWorking = activeFaceTab === 'front' ? workingFrontUrl : workingBackUrl
    const currRaw = activeFaceTab === 'front' ? rawImageDataUrl : rawBackImageDataUrl
    if (!currWorking) return

    if (activeTool === 'wand') {
      pushActiveUndo(currWorking)
      magicWandEraseAtPoint(currWorking, nx, ny, shape, activeCrop, 36).then((nextUrl) => {
        setActiveWorkingUrl(nextUrl)
      })
      return
    }

    // 'erase' or 'restore' brush
    pushActiveUndo(currWorking)
    dragState.current = {
      active: true,
      x: e.clientX,
      y: e.clientY,
      ox: activeCrop.offsetX,
      oy: activeCrop.offsetY,
      lastNx: nx,
      lastNy: ny,
    }
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    const mode = activeTool === 'erase' ? 'erase' : 'restore'
    brushQueueRef.current = brushQueueRef.current.then(async () => {
      const latest = activeFaceTab === 'front' ? workingFrontUrl : workingBackUrl
      const nextUrl = await brushEditAlphaMask(
        latest || currWorking,
        currRaw,
        nx,
        ny,
        nx,
        ny,
        mode,
        shape,
        activeCrop
      )
      setActiveWorkingUrl(nextUrl)
    })
  }

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragState.current.active) return
    const canvas = cropCanvasRef.current
    if (!canvas) return

    if (activeTool === 'move') {
      const dx = (e.clientX - dragState.current.x) / 90
      const dy = (e.clientY - dragState.current.y) / 90
      updateActiveCrop((c) => ({
        ...c,
        offsetX: Math.max(-1, Math.min(1, dragState.current.ox + dx)),
        offsetY: Math.max(-1, Math.min(1, dragState.current.oy + dy)),
      }))
      return
    }

    if (activeTool === 'erase' || activeTool === 'restore') {
      const rect = canvas.getBoundingClientRect()
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      const prevX = dragState.current.lastNx
      const prevY = dragState.current.lastNy
      dragState.current.lastNx = nx
      dragState.current.lastNy = ny
      const currRaw = activeFaceTab === 'front' ? rawImageDataUrl : rawBackImageDataUrl
      const mode = activeTool === 'erase' ? 'erase' : 'restore'

      brushQueueRef.current = brushQueueRef.current.then(async () => {
        const latest = activeFaceTab === 'front' ? workingFrontUrl : workingBackUrl
        if (!latest) return
        const nextUrl = await brushEditAlphaMask(
          latest,
          currRaw,
          prevX,
          prevY,
          nx,
          ny,
          mode,
          shape,
          activeCrop
        )
        setActiveWorkingUrl(nextUrl)
      })
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="forge-modal-title"
    >
      <div className="forge-modal">
        <header className="forge-modal-header">
          <div>
            <h2 id="forge-modal-title">
              {isEditing ? 'Edit Medal & 3D Finish' : 'Upload & Forge 3D Medal'}
            </h2>
            <p className="forge-subtitle">
              Upload front and optional back photos (or use Quick Camera Scan) to extract exact 3D medal geometry.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={18} />
          </button>
        </header>

        <form className="forge-form-shell" onSubmit={handleSubmit}>
          <div className="forge-body">
            {/* LEFT: Image Upload (Front & Back), AI Cutout + Touch-Up, Live 3D Preview */}
            <div className="forge-visual-col">
            {!rawImageDataUrl ? (
              <div className="initial-upload-stack">
                <div
                  className={`upload-dropzone ${draggingSlot === 'front' ? 'dragging' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (!isBusyProcessing) setDraggingSlot('front')
                  }}
                  onDragLeave={() => setDraggingSlot(null)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDraggingSlot(null)
                    if (isBusyProcessing) return
                    const file = e.dataTransfer.files?.[0]
                    if (file) handleUploadFrontFile(file)
                  }}
                  onClick={() => {
                    if (!isBusyProcessing) frontFileInputRef.current?.click()
                  }}
                >
                  <div className="dropzone-icon">
                    <Upload size={28} />
                  </div>
                  <h3>1. Upload Front Medal Photo *</h3>
                  <p>Supports PNG, JPG, WebP, and Apple/Adobe RAW (.DNG)</p>
                  <PhotoTipsBanner />
                  <div className="dropzone-cta-row" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={isBusyProcessing}
                      onClick={() => frontFileInputRef.current?.click()}
                    >
                      {isDecodingImage || isRunningAi ? (
                        <>
                          <Loader2 size={15} className="spin-icon" />
                          <span>Processing Photo...</span>
                        </>
                      ) : (
                        'Choose Front Image'
                      )}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={isBusyProcessing}
                      onClick={() => setCameraScanTarget('front')}
                    >
                      <Camera size={15} />
                      <span>Scan via Camera</span>
                    </button>
                  </div>
                </div>

                <div className="upload-rotate-bar" role="group" aria-label="Pre-upload rotation">
                  <span>Initial rotation while uploading:</span>
                  <div className="rotate-btn-group">
                    {[
                      { label: '0°', deg: 0 },
                      { label: '-90°', deg: -90 },
                      { label: '+90°', deg: 90 },
                      { label: '180°', deg: 180 },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={isBusyProcessing}
                        className={`rotate-chip ${uploadInitialRotation === opt.deg ? 'selected' : ''}`}
                        onClick={() => setUploadInitialRotation(opt.deg)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={`upload-dropzone-secondary ${draggingSlot === 'back' ? 'dragging' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (!isBusyProcessing) setDraggingSlot('back')
                  }}
                  onDragLeave={() => setDraggingSlot(null)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDraggingSlot(null)
                    if (isBusyProcessing) return
                    const file = e.dataTransfer.files?.[0]
                    if (file) handleUploadBackFile(file)
                  }}
                  onClick={() => {
                    if (!isBusyProcessing) backFileInputRef.current?.click()
                  }}
                >
                  {hasBackImage ? (
                    <div className="secondary-ready-row">
                      <img
                        src={processedBackDataUrl}
                        alt="Uploaded back preview"
                        className="secondary-thumb"
                      />
                      <div>
                        <strong>Back photo queued</strong>
                        <span>Will render on reverse face (click to replace)</span>
                      </div>
                    </div>
                  ) : (
                    <div className="secondary-empty-row">
                      <ImageIcon size={20} />
                      <div>
                        <strong>2. Add Back Medal Photo (Optional)</strong>
                        <span>
                          Click on a plain contrasting background, or leave empty to auto-engrave reverse
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        disabled={isBusyProcessing}
                        onClick={(e) => {
                          e.stopPropagation()
                          backFileInputRef.current?.click()
                        }}
                      >
                        Choose Back
                      </button>
                    </div>
                  )}
                </div>

                {(isDecodingImage || isRunningAi) && (
                  <div
                    className="forge-processing-overlay"
                    role="status"
                    aria-live="polite"
                    aria-label="Processing uploaded medal photo"
                  >
                    <div className="loader-card">
                      <Loader2 size={28} className="spin-icon loader-gold-icon" />
                      <strong>{processingStage?.title ?? 'Processing Medal Photo...'}</strong>
                      <p>
                        {processingStage?.detail ??
                          'Preparing high-resolution cutout and 3D geometry...'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="face-tab-bar" role="tablist" aria-label="Medal face editor">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeFaceTab === 'front'}
                    className={`face-tab-btn ${activeFaceTab === 'front' ? 'active' : ''}`}
                    onClick={() => switchFaceTab('front')}
                  >
                    <span>Front Image</span>
                    <span className="face-status-dot ready" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeFaceTab === 'back'}
                    className={`face-tab-btn ${activeFaceTab === 'back' ? 'active' : ''}`}
                    onClick={() => switchFaceTab('back')}
                  >
                    <span>
                      Back Face ({backMode === 'image' && hasBackImage ? 'Photo' : 'Engraved'})
                    </span>
                    <span
                      className={`face-status-dot ${backMode === 'image' && hasBackImage ? 'ready' : ''}`}
                    />
                  </button>
                </div>

                <div className="visual-split">
                  <div className="crop-card">
                    {activeFaceTab === 'back' && (
                      <div className="back-mode-switch" role="group" aria-label="Back face mode">
                        <button
                          type="button"
                          className={`mode-pill ${backMode === 'engraved' ? 'active' : ''}`}
                          onClick={() => setBackMode('engraved')}
                        >
                          Engraved Metal
                        </button>
                        <button
                          type="button"
                          className={`mode-pill ${backMode === 'image' ? 'active' : ''}`}
                          onClick={() => setBackMode('image')}
                        >
                          Back Photo
                        </button>
                      </div>
                    )}

                    {activeFaceTab === 'back' && backMode === 'engraved' ? (
                      <div className="engraved-info-box">
                        <Sparkles size={22} />
                        <strong>Auto-Engraved Reverse</strong>
                        <p>
                          Your title, tier, result, event, date, and note are stamped onto brushed{' '}
                          {metalFinish} metal.
                        </p>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => backFileInputRef.current?.click()}
                        >
                          <Upload size={14} />
                          <span>{hasBackImage ? 'Use Uploaded Back Photo' : 'Upload Back Photo'}</span>
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => setCameraScanTarget('back')}
                        >
                          <Camera size={13} />
                          <span>Scan Back via Camera</span>
                        </button>
                      </div>
                    ) : activeFaceTab === 'back' && backMode === 'image' && !hasBackImage ? (
                      <div
                        className={`back-inline-dropzone ${draggingSlot === 'back' ? 'dragging' : ''}`}
                        onDragOver={(e) => {
                          e.preventDefault()
                          if (!isBusyProcessing) setDraggingSlot('back')
                        }}
                        onDragLeave={() => setDraggingSlot(null)}
                        onDrop={(e) => {
                          e.preventDefault()
                          setDraggingSlot(null)
                          if (isBusyProcessing) return
                          const file = e.dataTransfer.files?.[0]
                          if (file) handleUploadBackFile(file)
                        }}
                        onClick={() => {
                          if (!isBusyProcessing) backFileInputRef.current?.click()
                        }}
                      >
                        <Upload size={22} />
                        <strong>Upload Back Photo</strong>
                        <p>Use a plain contrasting backdrop with margins & strap tucked</p>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={isBusyProcessing}
                          onClick={(e) => {
                            e.stopPropagation()
                            backFileInputRef.current?.click()
                          }}
                        >
                          Choose Back Image
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={isBusyProcessing}
                          onClick={(e) => {
                            e.stopPropagation()
                            setCameraScanTarget('back')
                          }}
                        >
                          <Camera size={13} />
                          <span>Scan via Camera</span>
                        </button>
                        {(isDecodingImage || isRunningAi) && (
                          <div className="canvas-loader-overlay" role="status" aria-live="polite">
                            <Loader2 size={22} className="spin-icon loader-gold-icon" />
                            <span>{processingStage?.title ?? 'Processing Back Photo...'}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="card-mini-header">
                          <span>
                            {activeFaceTab === 'front' ? 'Front Alignment' : 'Back Alignment'}
                          </span>
                          <div className="mini-header-actions">
                            <button
                              type="button"
                              className="text-link"
                              onClick={() =>
                                setCameraScanTarget(activeFaceTab === 'front' ? 'front' : 'back')
                              }
                              title="Scan with camera"
                            >
                              <Camera size={11} />
                            </button>
                            <button
                              type="button"
                              className="text-link"
                              onClick={() =>
                                activeFaceTab === 'front'
                                  ? frontFileInputRef.current?.click()
                                  : backFileInputRef.current?.click()
                              }
                            >
                              Replace
                            </button>
                            {activeFaceTab === 'back' && (
                              <button
                                type="button"
                                className="text-link danger-link"
                                onClick={() => {
                                  setRawBackImageDataUrl('')
                                  setWorkingBackUrl('')
                                  setProcessedBackDataUrl('')
                                  setBackCrop(DEFAULT_CROP)
                                  setBackMode('engraved')
                                }}
                                title="Remove back photo and use engraved metal"
                              >
                                <Trash2 size={11} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Interactive Tool Bar: Move | Magic Wand | Erase | Keep | Undo */}
                        <div className="touchup-toolbar" role="toolbar" aria-label="Cutout tools">
                          {[
                            { id: 'move' as const, icon: Hand, label: 'Move' },
                            { id: 'wand' as const, icon: Wand2, label: 'Wand' },
                            { id: 'erase' as const, icon: Eraser, label: 'Erase' },
                            { id: 'restore' as const, icon: Brush, label: 'Keep' },
                          ].map((t) => {
                            const Icon = t.icon
                            return (
                              <button
                                key={t.id}
                                type="button"
                                className={`tool-chip ${activeTool === t.id ? 'active' : ''}`}
                                onClick={() => setActiveTool(t.id)}
                                title={
                                  t.id === 'wand'
                                    ? 'Click a spot or strap pocket to remove it'
                                    : t.id === 'erase'
                                      ? 'Paint to erase unwanted strap/mat areas'
                                      : t.id === 'restore'
                                        ? 'Paint to restore medal detail'
                                        : 'Drag to center medal'
                                }
                              >
                                <Icon size={11} />
                                <span>{t.label}</span>
                              </button>
                            )
                          })}
                          <button
                            type="button"
                            className="tool-chip"
                            disabled={activeUndoStack.length === 0}
                            onClick={handleUndoTouchUp}
                            title="Undo last brush or wand edit"
                            aria-label="Undo touch-up"
                          >
                            <Undo2 size={11} />
                          </button>
                        </div>

                        <div className="canvas-wrap">
                          <canvas
                            ref={cropCanvasRef}
                            width={220}
                            height={220}
                            className={`crop-preview-canvas tool-${activeTool}`}
                            title={
                              activeTool === 'move'
                                ? 'Drag to center medal'
                                : activeTool === 'wand'
                                  ? 'Click a spot to flood-remove'
                                  : 'Paint on canvas'
                            }
                            onPointerDown={handleCanvasPointerDown}
                            onPointerMove={handleCanvasPointerMove}
                            onPointerUp={() => {
                              dragState.current.active = false
                            }}
                          />
                          {(isDecodingImage || isRunningAi) && (
                            <div className="canvas-loader-overlay" role="status" aria-live="polite">
                              <Loader2 size={24} className="spin-icon loader-gold-icon" />
                              <span>{processingStage?.title ?? 'Isolating medal cutout...'}</span>
                              {processingStage?.detail && (
                                <small>{processingStage.detail}</small>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="cutout-mode-strip" role="group" aria-label="Background cutout mode">
                          {[
                            { id: 'ai' as const, label: 'AI Exact' },
                            { id: 'color' as const, label: 'Color Key' },
                            { id: 'none' as const, label: 'Off' },
                          ].map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              className={`mode-pill ${activeCutoutMode === m.id ? 'active' : ''}`}
                              onClick={() => handleSwitchCutoutMode(m.id)}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        <div className="crop-sliders">
                          <label>
                            <span>Zoom ({activeCrop.zoom.toFixed(2)}x)</span>
                            <input
                              type="range"
                              min={0.6}
                              max={2.4}
                              step={0.05}
                              value={activeCrop.zoom}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value)
                                updateActiveCrop((c) => ({ ...c, zoom: val }))
                              }}
                            />
                          </label>
                          <label>
                            <div className="rotate-label-row">
                              <span>Rotate ({activeCrop.rotationDeg}°)</span>
                              <div className="rotate-btn-group">
                                <button
                                  type="button"
                                  className="rotate-mini-btn"
                                  onClick={() =>
                                    updateActiveCrop((c) => ({
                                      ...c,
                                      rotationDeg: normalizeAngle(c.rotationDeg - 90),
                                    }))
                                  }
                                  title="Rotate 90° counter-clockwise"
                                  aria-label="Rotate 90 degrees left"
                                >
                                  <RotateCcw size={11} /> 90°
                                </button>
                                <button
                                  type="button"
                                  className="rotate-mini-btn"
                                  onClick={() =>
                                    updateActiveCrop((c) => ({
                                      ...c,
                                      rotationDeg: normalizeAngle(c.rotationDeg + 90),
                                    }))
                                  }
                                  title="Rotate 90° clockwise"
                                  aria-label="Rotate 90 degrees right"
                                >
                                  <RotateCw size={11} /> 90°
                                </button>
                                <button
                                  type="button"
                                  className="rotate-mini-btn"
                                  onClick={() =>
                                    updateActiveCrop((c) => ({
                                      ...c,
                                      rotationDeg: normalizeAngle(c.rotationDeg + 180),
                                    }))
                                  }
                                  title="Rotate 180°"
                                  aria-label="Rotate 180 degrees"
                                >
                                  180°
                                </button>
                              </div>
                            </div>
                            <input
                              type="range"
                              min={-180}
                              max={180}
                              step={1}
                              value={activeCrop.rotationDeg}
                              onChange={(e) => {
                                const val = parseInt(e.target.value, 10)
                                updateActiveCrop((c) => ({ ...c, rotationDeg: val }))
                              }}
                            />
                          </label>
                          {activeCutoutMode === 'color' && (
                            <label>
                              <span>Mask Tolerance ({activeCrop.bgThreshold})</span>
                              <input
                                type="range"
                                min={5}
                                max={85}
                                step={1}
                                value={activeCrop.bgThreshold}
                                onChange={(e) => {
                                  const val = parseInt(e.target.value, 10)
                                  updateActiveCrop((c) => ({ ...c, bgThreshold: val }))
                                }}
                              />
                            </label>
                          )}
                          <div className="bg-remove-row">
                            <span className="tool-hint-mini">
                              {activeTool === 'move'
                                ? 'Drag to frame'
                                : activeTool === 'wand'
                                  ? 'Click spot to remove'
                                  : activeTool === 'erase'
                                    ? 'Swipe to erase'
                                    : 'Swipe to restore'}
                            </span>
                            <button
                              type="button"
                              className="text-link"
                              onClick={() => {
                                updateActiveCrop(() => DEFAULT_CROP)
                                if (activeCutoutMode === 'ai') {
                                  handleSwitchCutoutMode('ai')
                                }
                              }}
                              title="Reset framing"
                            >
                              <RotateCcw size={12} /> Reset
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="live-3d-card">
                    <div className="card-mini-header">
                      <span>Live 3D Preview</span>
                      {isDecodingImage || isRunningAi || isUpdatingFace ? (
                        <span className="hint-badge loading-pill" role="status" aria-live="polite">
                          <Loader2 size={11} className="spin-icon" />
                          <span>
                            {isDecodingImage || isRunningAi ? 'Processing...' : 'Updating 3D...'}
                          </span>
                        </span>
                      ) : (
                        autoDetectedHint && (
                          <span className="hint-badge">
                            <Sparkles size={11} /> Auto-styled
                          </span>
                        )
                      )}
                    </div>
                    {previewMedal && (
                      <MedalPreview3D
                        medal={previewMedal}
                        focusSide={activeFaceTab}
                        focusTrigger={previewFocusTrigger}
                      />
                    )}
                    {(isDecodingImage || isRunningAi) && (
                      <div className="preview-3d-loader" role="status" aria-live="polite">
                        <Loader2 size={18} className="spin-icon loader-gold-icon" />
                        <span>{processingStage?.title ?? 'Preparing 3D Preview...'}</span>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            <input
              ref={frontFileInputRef}
              data-testid="front-file-input"
              type="file"
              accept="image/*,.dng,.DNG,image/x-adobe-dng,image/dng"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleUploadFrontFile(file)
                e.target.value = ''
              }}
            />
            <input
              ref={backFileInputRef}
              data-testid="back-file-input"
              type="file"
              accept="image/*,.dng,.DNG,image/x-adobe-dng,image/dng"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleUploadBackFile(file)
                e.target.value = ''
              }}
            />

            {processingError && <div className="error-banner">{processingError}</div>}
          </div>

          {/* RIGHT: 3D Craft Options & Medal Tracking Metadata */}
          <div className="forge-form-col">
            <section className="form-section">
              <h4>3D Craft & Materials</h4>
              <div className="field-block">
                <span className="field-label">Silhouette Shape</span>
                <div className="chip-grid">
                  {MEDAL_SHAPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`select-chip ${shape === s.id ? 'selected' : ''}`}
                      onClick={() => setShape(s.id)}
                      title={s.description}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-block">
                <span className="field-label">Metal Finish</span>
                <div className="swatch-row">
                  {METAL_FINISHES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`metal-swatch ${metalFinish === m.id ? 'selected' : ''}`}
                      onClick={() => setMetalFinish(m.id)}
                      title={m.label}
                    >
                      <span
                        className="swatch-disc"
                        style={{
                          background: `linear-gradient(135deg, ${m.rimHex}, ${m.colorHex})`,
                        }}
                      />
                      <span>{m.label.split(' ')[1] ?? m.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="two-col-row">
                <label className="field-block">
                  <span className="field-label">Rim / Edge Style</span>
                  <select
                    value={edgeStyle}
                    onChange={(e) => setEdgeStyle(e.target.value as EdgeStyle)}
                  >
                    {EDGE_STYLES.map((es) => (
                      <option key={es.id} value={es.id}>
                        {es.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field-block">
                  <span className="field-label">Lanyard Ribbon</span>
                  <select
                    value={ribbonStyle}
                    onChange={(e) => setRibbonStyle(e.target.value as RibbonStyle)}
                  >
                    {RIBBON_PRESETS.map((rp) => (
                      <option key={rp.id} value={rp.id}>
                        {rp.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {ribbonStyle !== 'none' && (
                <div className="field-block strap-text-block">
                  <div className="strap-header-row">
                    <span className="field-label">Strap / Lanyard Text</span>
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={ribbonTextEnabled}
                        onChange={(e) => setRibbonTextEnabled(e.target.checked)}
                      />
                      <span>Print text on strap</span>
                    </label>
                  </div>
                  {ribbonTextEnabled && (
                    <div className="strap-input-row">
                      <input
                        type="text"
                        placeholder={
                          event.trim() ||
                          title.trim() ||
                          'e.g. Times Internet Half Marathon'
                        }
                        value={ribbonText}
                        onChange={(e) => setRibbonText(e.target.value)}
                      />
                      <div className="ink-swatch-group" title="Strap text ink color">
                        {[
                          { label: 'Auto', val: '' },
                          { label: 'White', val: '#ffffff' },
                          { label: 'Gold', val: '#fde047' },
                          { label: 'Dark', val: '#0b1120' },
                        ].map((ink) => (
                          <button
                            key={ink.label}
                            type="button"
                            className={`ink-dot ${ribbonTextColor === ink.val ? 'selected' : ''}`}
                            onClick={() => setRibbonTextColor(ink.val)}
                            title={`Strap ink: ${ink.label}`}
                          >
                            {ink.val ? (
                              <span style={{ backgroundColor: ink.val }} />
                            ) : (
                              'A'
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="two-col-row">
                <label className="field-block">
                  <span className="field-label">
                    Surface Relief ({Math.round(embossDepth * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={embossDepth}
                    onChange={(e) => setEmbossDepth(parseFloat(e.target.value))}
                  />
                </label>
                <label className="field-block">
                  <span className="field-label">
                    Medal Thickness ({Math.round(thickness * 100)}mm)
                  </span>
                  <input
                    type="range"
                    min={0.06}
                    max={0.22}
                    step={0.01}
                    value={thickness}
                    onChange={(e) => setThickness(parseFloat(e.target.value))}
                  />
                </label>
              </div>
            </section>

            <section className="form-section">
              <div className="section-head-row">
                <h4>
                  {backMode === 'image' && hasBackImage
                    ? 'Tracking Details'
                    : 'Tracking Details (Engraved on Back)'}
                </h4>
                <button
                  type="button"
                  className={`fav-toggle ${favorite ? 'active' : ''}`}
                  onClick={() => setFavorite((f) => !f)}
                >
                  <Star size={14} fill={favorite ? 'currentColor' : 'none'} />
                  <span>{favorite ? 'Pinned' : 'Pin Favorite'}</span>
                </button>
              </div>

              <div className="two-col-row">
                <label className="field-block">
                  <span className="field-label">Medal Title *</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Tokyo Marathon Finisher"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label className="field-block">
                  <span className="field-label">Tier / Placement</span>
                  <select value={tier} onChange={(e) => setTier(e.target.value as MedalTier)}>
                    {MEDAL_TIERS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="two-col-row">
                <label className="field-block">
                  <span className="field-label">Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MedalCategory)}
                  >
                    {MEDAL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-block">
                  <span className="field-label">Date Earned</span>
                  <input
                    type="date"
                    value={dateEarned}
                    onChange={(e) => setDateEarned(e.target.value)}
                  />
                </label>
              </div>

              <div className="two-col-row">
                <label className="field-block">
                  <span className="field-label">Result / Personal Best</span>
                  <input
                    type="text"
                    placeholder="e.g. 3:14:08 or 1st / 120"
                    value={metric}
                    onChange={(e) => setMetric(e.target.value)}
                  />
                </label>
                <label className="field-block">
                  <span className="field-label">Event / Organization</span>
                  <input
                    type="text"
                    placeholder="e.g. World Athletics Series"
                    value={event}
                    onChange={(e) => setEvent(e.target.value)}
                  />
                </label>
              </div>

              <div className="two-col-row">
                <label className="field-block">
                  <span className="field-label">Location</span>
                  <input
                    type="text"
                    placeholder="e.g. Tokyo, JP"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                  />
                </label>
                <label className="field-block">
                  <span className="field-label">Engraving Note / Memory</span>
                  <input
                    type="text"
                    placeholder="Short story engraved on reverse..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </label>
              </div>
            </section>
          </div>
          </div>

          <footer className="forge-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={!rawImageDataUrl || isBusyProcessing}
            >
              {isSaving ? (
                <>
                  <Loader2 size={16} className="spin-icon" />
                  <span>Forging 3D Medal...</span>
                </>
              ) : isDecodingImage || isRunningAi ? (
                <>
                  <Loader2 size={16} className="spin-icon" />
                  <span>Processing Photo...</span>
                </>
              ) : (
                <>
                  <Check size={16} />
                  <span>{isEditing ? 'Save 3D Changes' : 'Add Medal to 3D Showcase'}</span>
                </>
              )}
            </button>
          </footer>
        </form>
      </div>

      {cameraScanTarget && (
        <CameraScanModal
          title={cameraScanTarget === 'front' ? 'Quick Scan Front Medal' : 'Quick Scan Back Medal'}
          onClose={() => setCameraScanTarget(null)}
          onCaptured={(dataUrl, preCutOut) => {
            const target = cameraScanTarget
            setCameraScanTarget(null)
            if (target === 'front') {
              applyFrontDataUrl(dataUrl, 'Scanned Medal', preCutOut)
            } else {
              applyBackDataUrl(dataUrl, preCutOut)
            }
          }}
        />
      )}
    </div>
  )
}
