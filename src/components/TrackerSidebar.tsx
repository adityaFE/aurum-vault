import { useMemo, useRef, useState } from 'react'
import {
  Award,
  BarChart3,
  Download,
  Edit3,
  FolderUp,
  Loader2,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { getMetalMeta, getTierMeta, MEDAL_CATEGORIES, MEDAL_TIERS } from '../constants/medalConfig'
import type { MedalFilterState, MedalRecord, MedalTier } from '../types/medal'

interface TrackerSidebarProps {
  allMedals: MedalRecord[]
  filteredMedals: MedalRecord[]
  filters: MedalFilterState
  selectedMedalId: string | null
  readOnly?: boolean
  requiresSignIn?: boolean
  isSigningIn?: boolean
  showMobileClose?: boolean
  onCloseDrawer?: () => void
  onChangeFilters: (next: MedalFilterState) => void
  onSelectMedal: (id: string) => void
  onEditMedal: (medal: MedalRecord) => void
  onDeleteMedal: (id: string) => void
  onToggleFavorite: (medal: MedalRecord) => void
  onOpenUpload: () => void
  onSignIn?: () => void
  onExportJson: () => void
  onImportJson: (file: File) => void
}

export function TrackerSidebar({
  allMedals,
  filteredMedals,
  filters,
  selectedMedalId,
  readOnly = false,
  requiresSignIn = false,
  isSigningIn = false,
  showMobileClose = false,
  onCloseDrawer,
  onChangeFilters,
  onSelectMedal,
  onEditMedal,
  onDeleteMedal,
  onToggleFavorite,
  onOpenUpload,
  onSignIn,
  onExportJson,
  onImportJson,
}: TrackerSidebarProps) {
  const [tab, setTab] = useState<'collection' | 'analytics'>('collection')
  const importRef = useRef<HTMLInputElement | null>(null)

  const years = useMemo(() => {
    const set = new Set<string>()
    for (const m of allMedals) {
      if (m.dateEarned && m.dateEarned.length >= 4) {
        set.add(m.dateEarned.slice(0, 4))
      }
    }
    return [...set].sort((a, b) => b.localeCompare(a))
  }, [allMedals])

  const stats = useMemo(() => {
    const tierCounts: Record<MedalTier, number> = {
      gold: 0,
      silver: 0,
      bronze: 0,
      special: 0,
      finisher: 0,
    }
    const categoryCounts = new Map<string, number>()
    const yearCounts = new Map<string, number>()

    for (const m of allMedals) {
      tierCounts[m.tier] = (tierCounts[m.tier] ?? 0) + 1
      categoryCounts.set(m.category, (categoryCounts.get(m.category) ?? 0) + 1)
      const yr = m.dateEarned?.slice(0, 4) || 'Unknown'
      yearCounts.set(yr, (yearCounts.get(yr) ?? 0) + 1)
    }

    return {
      total: allMedals.length,
      tierCounts,
      categories: [...categoryCounts.entries()].sort((a, b) => b[1] - a[1]),
      years: [...yearCounts.entries()].sort((a, b) => b[0].localeCompare(a[0])),
      favorites: allMedals.filter((m) => m.favorite).length,
    }
  }, [allMedals])

  return (
    <aside className="tracker-sidebar" aria-label="Medal Collection Tracker">
      <div className="sidebar-tabs">
        <button
          type="button"
          className={`tab-btn ${tab === 'collection' ? 'active' : ''}`}
          onClick={() => setTab('collection')}
        >
          <Award size={15} />
          <span>Tracked ({allMedals.length})</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'analytics' ? 'active' : ''}`}
          onClick={() => setTab('analytics')}
        >
          <BarChart3 size={15} />
          <span>{readOnly ? 'Vault Stats' : 'Stats & Backup'}</span>
        </button>
        {showMobileClose && onCloseDrawer && (
          <button
            type="button"
            className="drawer-close-btn"
            onClick={onCloseDrawer}
            aria-label="Close tracker drawer"
            title="Close drawer"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {tab === 'collection' ? (
        <>
          <div className="tracker-controls">
            <div className="search-box">
              <Search size={14} />
              <input
                type="search"
                placeholder="Search medals, events, metrics..."
                value={filters.search}
                onChange={(e) =>
                  onChangeFilters({ ...filters, search: e.target.value })
                }
              />
            </div>

            <div className="tier-filter-strip">
              <button
                type="button"
                className={`filter-pill ${filters.tier === 'all' ? 'active' : ''}`}
                onClick={() => onChangeFilters({ ...filters, tier: 'all' })}
              >
                All
              </button>
              {MEDAL_TIERS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`filter-pill ${filters.tier === t.id ? 'active' : ''}`}
                  onClick={() =>
                    onChangeFilters({
                      ...filters,
                      tier: filters.tier === t.id ? 'all' : t.id,
                    })
                  }
                >
                  <span className="pill-dot" style={{ backgroundColor: t.accent }} />
                  {t.label.split(' ')[0]}
                </button>
              ))}
            </div>

            <div className="compact-select-row">
              <select
                aria-label="Filter by category"
                value={filters.category}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    category: e.target.value as MedalFilterState['category'],
                  })
                }
              >
                <option value="all">All Categories</option>
                {MEDAL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by year"
                value={filters.year}
                onChange={(e) =>
                  onChangeFilters({ ...filters, year: e.target.value })
                }
              >
                <option value="all">All Years</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <select
                aria-label="Sort medals"
                value={filters.sortBy}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    sortBy: e.target.value as MedalFilterState['sortBy'],
                  })
                }
              >
                <option value="date-desc">Newest</option>
                <option value="date-asc">Oldest</option>
                <option value="tier">Rank</option>
                <option value="title">A–Z</option>
              </select>
            </div>

            <div className="quick-toggle-row">
              <button
                type="button"
                className={`mini-toggle ${filters.favoritesOnly ? 'active' : ''}`}
                onClick={() =>
                  onChangeFilters({ ...filters, favoritesOnly: !filters.favoritesOnly })
                }
              >
                <Star size={12} fill={filters.favoritesOnly ? 'currentColor' : 'none'} />
                <span>Pinned Only</span>
              </button>
            </div>
          </div>

          <div className="medal-card-list">
            {filteredMedals.length === 0 ? (
              <div className="empty-list-state">
                <Sparkles size={24} />
                <p>
                  {allMedals.length === 0
                    ? requiresSignIn
                      ? 'Sign in with Google to add and save your medals.'
                      : 'No medals in your vault yet.'
                    : 'No medals match your active filter.'}
                </p>
                {!readOnly && (
                  allMedals.length === 0 && requiresSignIn && onSignIn ? (
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={isSigningIn}
                      onClick={onSignIn}
                    >
                      {isSigningIn ? (
                        <>
                          <Loader2 size={14} className="spin-icon" />
                          <span>Signing in...</span>
                        </>
                      ) : (
                        <span>Sign in with Google</span>
                      )}
                    </button>
                  ) : (
                    <button type="button" className="btn-primary" onClick={onOpenUpload}>
                      <Upload size={14} /> Upload Medal Image
                    </button>
                  )
                )}
              </div>
            ) : (
              filteredMedals.map((medal) => {
                const tierMeta = getTierMeta(medal.tier)
                const metalMeta = getMetalMeta(medal.design.metalFinish)
                const isSelected = selectedMedalId === medal.id
                const isDualPhoto =
                  medal.design.backMode === 'image' && Boolean(medal.design.processedBackDataUrl)
                return (
                  <div
                    key={medal.id}
                    className={`medal-list-card ${isSelected ? 'selected' : ''}`}
                    style={{ borderLeftColor: tierMeta.accent }}
                    onClick={() => onSelectMedal(medal.id)}
                  >
                    <img
                      src={medal.design.processedFaceDataUrl}
                      alt={medal.title}
                      className="medal-thumb"
                      style={{
                        borderColor: metalMeta.rimHex,
                        boxShadow: `0 0 0 2px ${metalMeta.colorHex}55`,
                      }}
                    />
                    <div className="medal-card-meta">
                      <div className="medal-card-top">
                        <span
                          className="tier-badge"
                          style={{
                            backgroundColor: tierMeta.badgeBg,
                            color: tierMeta.badgeText,
                          }}
                        >
                          {tierMeta.label.split(' ')[0]}
                        </span>
                        {isDualPhoto && <span className="sample-tag">2-Sided</span>}
                        <span className="date-label">{medal.dateEarned}</span>
                      </div>
                      <h4 className="medal-card-title">{medal.title}</h4>
                      <div className="medal-card-sub">
                        {medal.metric ? (
                          <span className="metric-pill">{medal.metric}</span>
                        ) : null}
                        <span className="category-text">{medal.category}</span>
                      </div>
                    </div>
                    {!readOnly && (
                      <div
                        className="medal-card-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className={`micro-btn ${medal.favorite ? 'starred' : ''}`}
                          onClick={() => onToggleFavorite(medal)}
                          title={medal.favorite ? 'Unpin favorite' : 'Pin favorite'}
                          aria-label="Toggle favorite"
                        >
                          <Star size={13} fill={medal.favorite ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          type="button"
                          className="micro-btn"
                          onClick={() => onEditMedal(medal)}
                          title="Edit medal & 3D finish"
                          aria-label="Edit medal"
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="micro-btn danger"
                          onClick={() => onDeleteMedal(medal.id)}
                          title="Remove medal"
                          aria-label="Delete medal"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </>
      ) : (
        <div className="analytics-panel">
          <div className="stat-hero-grid">
            <div className="stat-box">
              <span className="stat-num">{stats.total}</span>
              <span className="stat-lbl">Total</span>
            </div>
            <div className="stat-box">
              <span className="stat-num" style={{ color: '#f5c451' }}>
                {stats.tierCounts.gold}
              </span>
              <span className="stat-lbl">Gold</span>
            </div>
            <div className="stat-box">
              <span className="stat-num" style={{ color: '#dce4ee' }}>
                {stats.tierCounts.silver}
              </span>
              <span className="stat-lbl">Silver</span>
            </div>
            <div className="stat-box">
              <span className="stat-num" style={{ color: '#e09a64' }}>
                {stats.tierCounts.bronze}
              </span>
              <span className="stat-lbl">Bronze</span>
            </div>
            <div className="stat-box">
              <span className="stat-num" style={{ color: '#60a5fa' }}>
                {stats.tierCounts.finisher}
              </span>
              <span className="stat-lbl">Finisher</span>
            </div>
            <div className="stat-box">
              <span className="stat-num" style={{ color: '#c084fc' }}>
                {stats.tierCounts.special}
              </span>
              <span className="stat-lbl">Special</span>
            </div>
          </div>

          <div className="analytics-section">
            <h5>By Category</h5>
            {stats.categories.length === 0 ? (
              <p className="muted-sm">Upload medals to populate category stats.</p>
            ) : (
              <div className="bar-list">
                {stats.categories.map(([cat, count]) => (
                  <div key={cat} className="bar-row">
                    <div className="bar-labels">
                      <span>{cat}</span>
                      <span>{count}</span>
                    </div>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{
                          width: `${Math.round((count / Math.max(1, stats.total)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="analytics-section">
            <h5>Yearly Timeline</h5>
            <div className="year-chips">
              {stats.years.map(([yr, count]) => (
                <div key={yr} className="year-chip">
                  <strong>{yr}</strong>
                  <span>{count} medal{count > 1 ? 's' : ''}</span>
                </div>
              ))}
            </div>
          </div>

          {!readOnly && !requiresSignIn && (
            <div className="analytics-section">
              <h5>Vault Backup & Portability</h5>
              <p className="muted-sm">
                Your uploaded medal images and 3D configurations are cached in IndexedDB and backed up to your signed-in account.
              </p>
              <div className="backup-actions">
                <button type="button" className="btn-secondary" onClick={onExportJson}>
                  <Download size={14} /> Export JSON
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => importRef.current?.click()}
                >
                  <FolderUp size={14} /> Import JSON
                </button>
                <input
                  ref={importRef}
                  type="file"
                  accept="application/json"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) onImportJson(f)
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  )
}
