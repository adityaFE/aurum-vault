import { CheckCircle2, Sparkles } from 'lucide-react'

interface PhotoTipsBannerProps {
  compact?: boolean
}

const PHOTO_TIPS = [
  {
    title: 'Plain, contrasting backdrop',
    detail: 'Dark matte surface for silver/gold, light matte for dark bronze or pewter',
  },
  {
    title: 'Top-down with clear margins',
    detail: 'Keep all corners inside the frame without harsh glare',
  },
  {
    title: 'Tuck strap behind or straight up',
    detail: 'Separates the ribbon cleanly at the clasp',
  },
] as const

/**
 * Concise shooting checklist shown before photo upload or camera capture
 * to maximize first-pass cutout precision.
 */
export function PhotoTipsBanner({ compact = false }: PhotoTipsBannerProps) {
  return (
    <div
      className={`photo-tips-banner ${compact ? 'compact' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="photo-tips-heading">
        <Sparkles size={13} />
        <span>For clean cutouts, click your photo against a plain background:</span>
      </div>
      <div className="photo-tips-grid">
        {PHOTO_TIPS.map((tip) => (
          <div key={tip.title} className="photo-tip-pill">
            <CheckCircle2 size={12} className="photo-tip-icon" />
            <div>
              <strong>{tip.title}</strong>
              {!compact && <span>{tip.detail}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
