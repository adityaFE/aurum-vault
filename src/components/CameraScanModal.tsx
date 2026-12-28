import { useEffect, useRef, useState } from 'react'
import { Camera, Check, Layers, Loader2, RotateCcw, Sparkles, X } from 'lucide-react'
import { extractTwoShotDifferenceCutout } from '../utils/neuralSegmentation'
import { PhotoTipsBanner } from './PhotoTipsBanner'

interface CameraScanModalProps {
  title: string
  onClose: () => void
  onCaptured: (dataUrl: string, preCutOut: boolean) => void
}

export function CameraScanModal({ title, onClose, onCaptured }: CameraScanModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [mode, setMode] = useState<'two-shot' | 'single'>('two-shot')
  const [emptyFrameUrl, setEmptyFrameUrl] = useState<string | null>(null)
  const [camError, setCamError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    let active = true
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('Camera access is not available in this browser.')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        })
        if (!active) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
        }
      } catch (err) {
        setCamError(
          err instanceof Error
            ? err.message
            : 'Unable to access camera. Check browser permissions.'
        )
      }
    }
    start()
    return () => {
      active = false
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [])

  const captureVideoDataUrl = (): string | null => {
    const video = videoRef.current
    if (!video || video.videoWidth === 0) return null
    const maxDim = 1024
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight))
    const w = Math.max(1, Math.round(video.videoWidth * scale))
    const h = Math.max(1, Math.round(video.videoHeight * scale))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, w, h)
    return c.toDataURL('image/jpeg', 0.92)
  }

  const handleAction = async () => {
    const snap = captureVideoDataUrl()
    if (!snap) return

    if (mode === 'single') {
      onCaptured(snap, false)
      return
    }

    if (!emptyFrameUrl) {
      setEmptyFrameUrl(snap)
      return
    }

    setIsBusy(true)
    try {
      const cutout = await extractTwoShotDifferenceCutout(emptyFrameUrl, snap)
      onCaptured(cutout, true)
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="camera-scan-modal">
        <header className="forge-modal-header">
          <div>
            <h2>{title}</h2>
            <p className="forge-subtitle">
              Works on any phone or webcam (no LiDAR required). 2-Shot Clean Scan removes any patterned background precisely.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close scanner">
            <X size={18} />
          </button>
        </header>

        <div className="scan-mode-bar">
          <button
            type="button"
            className={`face-tab-btn ${mode === 'two-shot' ? 'active' : ''}`}
            onClick={() => {
              setMode('two-shot')
              setEmptyFrameUrl(null)
            }}
          >
            <Layers size={14} />
            <span>2-Shot Clean Scan (Exact Mat Removal)</span>
          </button>
          <button
            type="button"
            className={`face-tab-btn ${mode === 'single' ? 'active' : ''}`}
            onClick={() => setMode('single')}
          >
            <Sparkles size={14} />
            <span>Single Shot + AI Cutout</span>
          </button>
        </div>

        <PhotoTipsBanner compact />

        <div className="scan-viewport">
          {camError ? (
            <div className="scan-error-box">
              <Camera size={28} />
              <p>{camError}</p>
            </div>
          ) : (
            <>
              <video ref={videoRef} autoPlay playsInline muted className="scan-video" />
              {emptyFrameUrl && mode === 'two-shot' && (
                <img src={emptyFrameUrl} alt="Captured empty surface" className="scan-ghost-overlay" />
              )}
              <div className="scan-reticle" />
              {isBusy && (
                <div className="canvas-loader-overlay" role="status" aria-live="polite">
                  <Loader2 size={26} className="spin-icon loader-gold-icon" />
                  <span>Extracting medal cutout...</span>
                </div>
              )}
            </>
          )}
        </div>

        <footer className="scan-footer">
          {mode === 'two-shot' && (
            <span className="scan-step-hint">
              {!emptyFrameUrl
                ? 'Step 1: Point camera at empty surface/mat and capture.'
                : 'Step 2: Place medal inside frame (keep camera steady) and capture.'}
            </span>
          )}
          <div className="scan-btn-row">
            {emptyFrameUrl && mode === 'two-shot' && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setEmptyFrameUrl(null)}
              >
                <RotateCcw size={14} /> Retake Surface
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={Boolean(camError) || isBusy}
              onClick={handleAction}
            >
              {isBusy ? (
                <Loader2 size={15} className="spin-icon" />
              ) : emptyFrameUrl || mode === 'single' ? (
                <Check size={15} />
              ) : (
                <Camera size={15} />
              )}
              <span>
                {isBusy
                  ? 'Extracting Structure...'
                  : mode === 'single'
                    ? 'Capture Medal'
                    : !emptyFrameUrl
                      ? '1. Capture Empty Surface'
                      : '2. Scan Medal'}
              </span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
