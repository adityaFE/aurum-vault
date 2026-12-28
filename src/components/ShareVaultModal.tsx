import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import {
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  Globe,
  Loader2,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react'
import { SHOWCASE_LAYOUTS, SHOWCASE_THEMES } from '../constants/medalConfig'
import {
  buildPublicShareUrl,
  checkSlugAvailability,
  getPublicShareOrigin,
  isValidShowcaseSlug,
  normalizeShowcaseSlug,
  type PublicShowcaseConfig,
  publishPublicShowcase,
  setPublicShowcaseVisibility,
  suggestDefaultSlug,
} from '../storage/publicShowcaseStore'
import type { MedalRecord, ShowcaseLayout, ShowcaseTheme } from '../types/medal'

interface ShareVaultModalProps {
  authUser: User | null
  medals: MedalRecord[]
  currentTheme: ShowcaseTheme
  currentLayout: ShowcaseLayout
  existingConfig: PublicShowcaseConfig | null
  isSigningIn: boolean
  onSignIn: () => Promise<void>
  onConfigUpdated: (next: PublicShowcaseConfig) => void
  onOpenPreviewSlug: (slug: string) => void
  onClose: () => void
}

function formatDefaultTrophyTitle(user: User | null): string {
  const firstName = user?.displayName?.trim().split(/\s+/)[0]
  return firstName ? `${firstName}'s 3D Trophy Room` : 'My 3D Trophy Room'
}

export function ShareVaultModal({
  authUser,
  medals,
  currentTheme,
  currentLayout,
  existingConfig,
  isSigningIn,
  onSignIn,
  onConfigUpdated,
  onOpenPreviewSlug,
  onClose,
}: ShareVaultModalProps) {
  const [slugInput, setSlugInput] = useState<string>(() =>
    existingConfig?.slug ?? (authUser ? suggestDefaultSlug(authUser) : 'my-medals')
  )
  const [displayTitle, setDisplayTitle] = useState<string>(() =>
    existingConfig?.displayTitle ?? formatDefaultTrophyTitle(authUser)
  )
  const [subtitle, setSubtitle] = useState<string>(
    () => existingConfig?.subtitle ?? 'Finisher Medals & Milestones'
  )
  const [theme, setTheme] = useState<ShowcaseTheme>(() => existingConfig?.theme ?? currentTheme)
  const [layout, setLayout] = useState<ShowcaseLayout>(
    () => existingConfig?.layout ?? currentLayout
  )
  const [userEditedSlug, setUserEditedSlug] = useState(false)
  const [userEditedTitle, setUserEditedTitle] = useState(false)

  const [slugStatus, setSlugStatus] = useState<
    'idle' | 'checking' | 'available' | 'owned' | 'taken' | 'invalid' | 'error'
  >(existingConfig ? 'owned' : 'idle')
  const [isPublishing, setIsPublishing] = useState(false)
  const [isToggling, setIsToggling] = useState(false)
  const [copied, setCopied] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (existingConfig) {
      if (!userEditedSlug) setSlugInput(existingConfig.slug)
      if (!userEditedTitle) setDisplayTitle(existingConfig.displayTitle)
      setSubtitle(existingConfig.subtitle)
      setTheme(existingConfig.theme)
      setLayout(existingConfig.layout)
      setSlugStatus('owned')
    } else if (authUser) {
      if (!userEditedSlug) setSlugInput(suggestDefaultSlug(authUser))
      if (!userEditedTitle) setDisplayTitle(formatDefaultTrophyTitle(authUser))
    }
  }, [existingConfig, authUser, userEditedSlug, userEditedTitle])

  useEffect(() => {
    if (!authUser) return
    const normalized = normalizeShowcaseSlug(slugInput)
    if (!isValidShowcaseSlug(normalized)) {
      setSlugStatus('invalid')
      return
    }
    if (existingConfig?.slug === normalized) {
      setSlugStatus('owned')
      return
    }

    let cancelled = false
    setSlugStatus('checking')
    const timer = window.setTimeout(async () => {
      const res = await checkSlugAvailability(authUser.uid, normalized)
      if (!cancelled) setSlugStatus(res)
    }, 320)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [authUser, slugInput, existingConfig?.slug])

  const shareOrigin = getPublicShareOrigin()
  const shareHost = (() => {
    try {
      return new URL(shareOrigin).host
    } catch {
      return shareOrigin.replace(/^https?:\/\//, '')
    }
  })()
  const cleanSlug = normalizeShowcaseSlug(slugInput)
  const shareUrl = cleanSlug ? buildPublicShareUrl(cleanSlug, shareOrigin) : `${shareOrigin}/u/`
  const isLive = Boolean(existingConfig?.isPublic)

  const handleCopyUrl = async (url = shareUrl, showFeedbackOnBlocked = true) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      if (showFeedbackOnBlocked) {
        setErrorMsg('Clipboard access blocked — copy the URL directly above.')
      }
    }
  }

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!authUser) return
    setErrorMsg(null)

    if (!isValidShowcaseSlug(cleanSlug)) {
      setErrorMsg('Use 3–40 lowercase letters, numbers, or hyphens for your handle.')
      return
    }
    if (slugStatus === 'taken') {
      setErrorMsg(`"${cleanSlug}" is already taken — choose another handle.`)
      return
    }

    setIsPublishing(true)
    try {
      const published = await publishPublicShowcase({
        user: authUser,
        slug: cleanSlug,
        previousConfig: existingConfig,
        displayTitle,
        subtitle,
        theme,
        layout,
        medals,
      })
      onConfigUpdated(published)
      void handleCopyUrl(buildPublicShareUrl(published.slug, shareOrigin), false)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish showcase')
    } finally {
      setIsPublishing(false)
    }
  }

  const handleToggleVisibility = async () => {
    if (!existingConfig) return
    setIsToggling(true)
    setErrorMsg(null)
    try {
      const next = await setPublicShowcaseVisibility(existingConfig, !existingConfig.isPublic)
      onConfigUpdated(next)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update visibility')
    } finally {
      setIsToggling(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="share-modal">
        <header className="forge-modal-header">
          <div className="share-title-cluster">
            <div className="share-badge-icon">
              <Share2 size={17} />
            </div>
            <div>
              <h2 id="share-modal-title">Shareable 3D Trophy Room</h2>
              <p className="forge-subtitle">
                Publish a read-only 3D showcase link anyone can spin and inspect without signing in.
              </p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close share dialog">
            <X size={18} />
          </button>
        </header>

        {!authUser ? (
          <div className="share-signin-gate">
            <Globe size={32} className="loader-gold-icon" />
            <h3>Sign in with Google to Claim Your Link</h3>
            <p>
              Your shareable trophy room URL stays linked to your Google vault so visitors only see your published medals (never your email or raw photos).
            </p>
            <button
              type="button"
              className="btn-primary"
              disabled={isSigningIn}
              onClick={() => void onSignIn()}
            >
              {isSigningIn ? <Loader2 size={15} className="spin-icon" /> : <Globe size={15} />}
              <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
          </div>
        ) : (
          <form className="share-form" onSubmit={handlePublish}>
            <div className="share-url-preview">
              <div className="share-status-row">
                <span className={`live-dot-pill ${isLive ? 'live' : 'draft'}`}>
                  <span className="dot" />
                  {isLive ? 'Public Link Active' : existingConfig ? 'Paused (Private)' : 'Not Published Yet'}
                </span>
                {existingConfig && (
                  <span className="muted-sm">{existingConfig.medalCount} medal(s) synced</span>
                )}
              </div>

              <div className="share-url-bar">
                <code title={shareUrl}>{shareUrl}</code>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={!isValidShowcaseSlug(cleanSlug)}
                  onClick={() => void handleCopyUrl()}
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {isLive && (
                <div className="share-quick-links">
                  <button
                    type="button"
                    className="text-link inline-link"
                    onClick={() => {
                      onClose()
                      onOpenPreviewSlug(existingConfig!.slug)
                    }}
                  >
                    <ExternalLink size={12} />
                    <span>Preview Trophy Room Here</span>
                  </button>
                  <a
                    href={buildPublicShareUrl(existingConfig!.slug, shareOrigin)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-link inline-link"
                  >
                    <Globe size={12} />
                    <span>Open Live Web URL</span>
                  </a>
                </div>
              )}
            </div>

            <div className="field-block">
              <div className="share-label-row">
                <span className="field-label">Custom Handle ({shareHost}/u/...)</span>
                <span className={`slug-status-tag status-${slugStatus}`}>
                  {slugStatus === 'checking' && 'Checking...'}
                  {slugStatus === 'available' && 'Available'}
                  {slugStatus === 'owned' && 'Your handle'}
                  {slugStatus === 'taken' && 'Already taken'}
                  {slugStatus === 'invalid' && '3–40 a–z, 0–9, hyphens'}
                  {slugStatus === 'error' && 'Unable to check right now'}
                </span>
              </div>
              <input
                type="text"
                value={slugInput}
                onChange={(e) => {
                  setUserEditedSlug(true)
                  setSlugInput(e.target.value)
                }}
                placeholder="e.g. aditya-medals"
              />
            </div>

            <div className="two-col-row">
              <label className="field-block">
                <span className="field-label">Trophy Room Title *</span>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={displayTitle}
                  onChange={(e) => {
                    setUserEditedTitle(true)
                    setDisplayTitle(e.target.value)
                  }}
                  placeholder="Aditya's 3D Medal Vault"
                />
              </label>
              <label className="field-block">
                <span className="field-label">Subtitle / Tagline</span>
                <input
                  type="text"
                  maxLength={180}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Finisher Medals & Milestones"
                />
              </label>
            </div>

            <div className="two-col-row">
              <label className="field-block">
                <span className="field-label">Default Visitor Room</span>
                <select value={theme} onChange={(e) => setTheme(e.target.value as ShowcaseTheme)}>
                  {SHOWCASE_THEMES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-block">
                <span className="field-label">Default Layout</span>
                <select value={layout} onChange={(e) => setLayout(e.target.value as ShowcaseLayout)}>
                  {SHOWCASE_LAYOUTS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {medals.length === 0 && (
              <div className="error-banner">
                Your vault currently has 0 medals. Upload at least one medal so visitors see it in 3D, or publish an empty placeholder first.
              </div>
            )}

            {errorMsg && <div className="error-banner">{errorMsg}</div>}

            <footer className="share-footer">
              {existingConfig ? (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isToggling || isPublishing}
                  onClick={() => void handleToggleVisibility()}
                >
                  {isToggling ? (
                    <Loader2 size={14} className="spin-icon" />
                  ) : existingConfig.isPublic ? (
                    <EyeOff size={14} />
                  ) : (
                    <Globe size={14} />
                  )}
                  <span>{existingConfig.isPublic ? 'Pause Sharing' : 'Resume Sharing'}</span>
                </button>
              ) : (
                <span className="muted-sm">Only medal silhouettes &amp; titles are public</span>
              )}

              <div className="share-footer-right">
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Close
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={
                    isPublishing ||
                    isToggling ||
                    slugStatus === 'taken' ||
                    slugStatus === 'invalid' ||
                    slugStatus === 'checking' ||
                    slugStatus === 'error'
                  }
                >
                  {isPublishing ? (
                    <>
                      <Loader2 size={15} className="spin-icon" />
                      <span>Publishing {medals.length} Medal(s)...</span>
                    </>
                  ) : (
                    <>
                      {existingConfig ? <RefreshCw size={14} /> : <Share2 size={14} />}
                      <span>
                        {isLive
                          ? 'Update & Copy Link'
                          : existingConfig
                            ? 'Republish & Copy Link'
                            : 'Publish & Copy Link'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </footer>
          </form>
        )}
      </div>
    </div>
  )
}
