import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  TrendingUp, Activity, XCircle,
  Clock, RefreshCw, ShieldAlert, Wifi,
} from 'lucide-react'
import { api, invalidateCache } from '../services/api'
import { Link } from 'react-router-dom'
import { useTranslation } from '../hooks/useTranslation'
import { fmtTs } from '../utils/time'

/** Bound a network call so one stuck endpoint cannot freeze the whole page. */
function withTimeout(promise, ms = 12000) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timeout')), ms)
    Promise.resolve(promise).then(
      (v) => { clearTimeout(id); resolve(v) },
      (e) => { clearTimeout(id); reject(e) },
    )
  })
}
const safeCall = (p, ms = 12000) => withTimeout(p, ms).catch(() => null)

/** Human age of a position: 3 дн, 5 ч, 12 мин. */
function tsAge(ts) {
  if (ts == null || ts === '') return null
  let ms
  if (typeof ts === 'number') ms = ts < 1e12 ? ts * 1000 : ts
  else if (/^\d+$/.test(String(ts))) ms = Number(ts) < 1e12 ? Number(ts) * 1000 : Number(ts)
  else ms = Date.parse(ts)
  if (!Number.isFinite(ms)) return null
  const diff = Date.now() - ms
  if (diff < 0) return null
  const days = Math.floor(diff / 86400000)
  if (days >= 1) return `${days} дн`
  const hours = Math.floor(diff / 3600000)
  if (hours >= 1) return `${hours} ч`
  return `${Math.max(1, Math.floor(diff / 60000))} мин`
}

function reasonChip(reason) {
  const r = String(reason || '').toLowerCase()
  if (!r) return null
  if (r.includes('stop') || r === 'sl') return { label: 'STOP', cls: 'text-[var(--loss)] bg-[var(--loss)]/10 border-[var(--loss)]/30' }
  if (r.includes('trail')) return { label: 'TRAIL', cls: 'text-[var(--info)] bg-[var(--info)]/10 border-[var(--info)]/30' }
  if (r.includes('take') || r === 'tp' || r === 'tp1' || r === 'tp2' || r.includes('partial')) return { label: 'TP', cls: 'text-[var(--profit)] bg-[var(--profit)]/10 border-[var(--profit)]/30' }
  if (r.includes('manual')) return { label: 'ВРУЧНУЮ', cls: 'text-[var(--warn)] bg-[var(--warn)]/10 border-[var(--warn)]/30' }
  if (r.includes('signal') || r.includes('ind_exit')) return { label: 'СИГНАЛ', cls: 'text-[var(--txt-secondary)] bg-[var(--surface)] border-[var(--border)]' }
  return { label: r.toUpperCase().slice(0, 10), cls: 'text-[var(--txt-muted)] bg-[var(--surface)] border-[var(--border)]' }
}

function priceStr(v) {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return '—'
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: n >= 1 ? 4 : 6 })}`
}

function dayStr(ts) {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return null
  return new Date(n).toLocaleDateString('ru-RU', {
    day: '2-digit', month: '2-digit', year: '2-digit',
  })
}

function SectionHead({ label, count, right }) {
  return (
    <div className="flex items-center gap-2 px-4 pt-3 pb-1.5">
      <span className="text-[0.62rem] font-semibold uppercase tracking-wider text-[var(--txt-muted)]">{label}</span>
      {count != null && <span className="text-2xs mono text-[var(--txt-muted)]">{count}</span>}
      <span className="h-px flex-1 bg-[var(--border)]/70" />
      {right}
    </div>
  )
}

/** One open position inside an engine card (paper or live). */
function PosRow({ p, onClose, closingId, badge }) {
  const isLong = String(p.posSide || 'long').toLowerCase() !== 'short'
  const coin = String(p.coin || p.instId || '').replace('-USDT-SWAP', '').replace('-USD-SWAP', '')
  const size = parseFloat(p.pos || 0)
  const entry = parseFloat(p.avgPx || 0)
  const mark = parseFloat(p.markPx || 0)
  const stop = parseFloat(p.stop || 0)
  const notional = Number(p.notional || 0)
  const upl = p.upl !== '' && p.upl != null && Number.isFinite(parseFloat(p.upl)) ? parseFloat(p.upl) : null
  const roe = Number.isFinite(parseFloat(p.uplRatio)) ? parseFloat(p.uplRatio) * 100 : null
  const age = tsAge(p.entry_ts)
  const sizeStr = size
    ? (size >= 1 ? size.toLocaleString(undefined, { maximumFractionDigits: 3 }) : size.toPrecision(4))
    : '—'
  const id = `${p.instId}_${p.posSide}_${p.account_mode}`
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 border-t border-[var(--border)]/40 text-2xs mono hover:bg-[var(--surface)]/40">
      <span className="w-10 font-bold text-[var(--txt)]">{coin}</span>
      <span className={`badge ${isLong ? 'badge-long' : 'badge-short'}`}>{isLong ? 'LONG' : 'SHORT'}</span>
      {badge && <span className="badge badge-demo">{badge}</span>}
      {p.trend_live && <span className="badge badge-ai">TREND</span>}
      <span className="text-[var(--txt-muted)]">разм <span className="text-[var(--txt)]">{sizeStr}</span></span>
      {notional > 0 && (
        <span className="text-[var(--txt-muted)]">объём <span className="text-[var(--txt)]">${notional.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span></span>
      )}
      <span className="text-[var(--txt-muted)]">вход <span className="text-[var(--txt)]">{priceStr(entry)}</span></span>
      {mark > 0 && <span className="text-[var(--txt-muted)]">марка <span className="text-[var(--txt)]">{priceStr(mark)}</span></span>}
      {stop > 0 && <span className="text-[var(--txt-muted)]">стоп <span className="text-[var(--loss)]">{priceStr(stop)}</span></span>}
      {age && <span className="text-[var(--txt-muted)]">{age}</span>}
      {upl != null ? (
        <span className={`ml-auto font-bold ${upl >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
          {upl >= 0 ? '+' : ''}{upl.toFixed(2)}
          {roe != null && <span className="ml-1 font-medium opacity-80">({roe >= 0 ? '+' : ''}{roe.toFixed(2)}%)</span>}
        </span>
      ) : <span className="ml-auto text-[var(--txt-muted)]">—</span>}
      {onClose && (
        <button
          type="button"
          onClick={() => onClose(p)}
          disabled={closingId === id}
          className="btn btn-danger btn-sm !py-0 !px-1.5"
          title="Закрыть демо-позицию"
        >
          {closingId === id ? '…' : <XCircle size={11} />}
        </button>
      )}
    </div>
  )
}

/** One closed trade inside an engine card. */
function TradeRow({ tr, kind = 'paper', locale, preLive = false }) {
  const entry = Number(tr.entry ?? tr.entry_px ?? tr.entry_price ?? 0)
  const exit = Number(tr.exit ?? tr.price ?? tr.exit_px ?? tr.exit_price ?? 0)
  const pnl = Number(kind === 'live' ? (tr.pnl_net ?? tr.pnl ?? 0) : (tr.pnl ?? 0))
  const sideRaw = String(tr.side ?? '').toLowerCase()
  const isLong = kind === 'live' || sideRaw === '1' || sideRaw === 'long' || sideRaw === 'buy'
  const ts = tr.exit_ts ?? tr.ts ?? tr.exit_time ?? tr.time
  const chip = reasonChip(tr.reason)
  const r = Number(tr.r_multiple)
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-1.5 border-t border-[var(--border)]/40 text-2xs mono hover:bg-[var(--surface)]/40 ${preLive ? 'opacity-70' : ''}`}>
      <span className="w-16 text-[var(--txt-muted)]">{ts ? fmtTs(ts, locale) : '—'}</span>
      <span className="w-10 font-bold text-[var(--txt)]">{String(tr.coin || '').toUpperCase()}</span>
      <span className={`badge ${isLong ? 'badge-long' : 'badge-short'}`}>{isLong ? 'LONG' : 'SHORT'}</span>
      {preLive && (
        <span
          className="badge border text-[var(--txt-muted)] bg-[var(--surface)] border-[var(--border)]"
          title="До форвард-старта: прогон книги на истории, не форвард-рекорд"
        >
          БЭКТЕСТ
        </span>
      )}
      <span className="text-[var(--txt-muted)]">{priceStr(entry)} → <span className="text-[var(--txt)]">{priceStr(exit)}</span></span>
      {chip && <span className={`badge border ${chip.cls}`}>{chip.label}</span>}
      {Number.isFinite(r) && kind !== 'live' && (
        <span className="text-[var(--txt-muted)]">{r >= 0 ? '+' : ''}{r.toFixed(1)}R</span>
      )}
      <span className={`ml-auto font-bold ${pnl >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
        {kind === 'live' && '≈'}{pnl >= 0 ? '+' : '−'}${Math.abs(pnl).toFixed(2)}
      </span>
    </div>
  )
}

export default function Dashboard({ health, connected, isGuest, isAdmin }) {
  const demoMode = health?.demo !== false
  const [portfolio, setPortfolio] = useState(null)
  const [positions, setPositions] = useState([])
  const [trendStatus, setTrendStatus] = useState(null)
  const [trendTrades, setTrendTrades] = useState([])
  const [liveStatus, setLiveStatus] = useState(null)
  const [livePnl, setLivePnl] = useState(null)
  const [pnl, setPnl] = useState(null)
  // Drop PnL when switching Demo ↔ Live - never mix modes
  useEffect(() => {
    setPnl(null)
    setPositions([])
  }, [demoMode])

  // Paper trend book (ADMIN only) — own light poll, independent of the AI tiers.
  useEffect(() => {
    if (!isAdmin) { setTrendStatus(null); setTrendTrades([]); return }
    let cancelled = false
    const pull = async () => {
      try {
        const [st, pos, tr] = await Promise.all([
          api.trendStatus().catch(() => null),
          api.trendPositions().catch(() => null),
          api.trendTrades(10).catch(() => null),
        ])
        if (cancelled || !st) return
        setTrendStatus({ ...st, open_positions: pos?.positions || [] })
        setTrendTrades(tr?.trades || [])
      } catch { /* ignore */ }
    }
    pull()
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      pull()
    }, 30000)
    return () => { cancelled = true; clearInterval(id) }
  }, [isAdmin])

  const [closing, setClosing] = useState(null)
  const [closingAll, setClosingAll] = useState(null)
  const [loading, setLoading] = useState(true)
  const [dataFreshAt, setDataFreshAt] = useState(null)
  const [reconcileOpen, setReconcileOpen] = useState(false)
  const [reconcileLoading, setReconcileLoading] = useState(false)
  const [reconcileResult, setReconcileResult] = useState(null)
  const [reconcileError, setReconcileError] = useState('')



  const { t, locale } = useTranslation()

  const REASON_MAP = {
    tp: { label: 'TP', color: 'text-[var(--profit)]' },
    sl: { label: 'SL', color: 'text-[var(--loss)]' },
    trail: { label: t('reason.trail_stop'), color: 'text-[var(--info)]' },
    breakeven: { label: 'BE', color: 'text-[var(--warn)]' },
    manual: { label: t('reason.manual'), color: 'text-[var(--txt-secondary)]' },
    roe_threshold: { label: 'ROE', color: 'text-accent-purple' },
    range_target: { label: t('reason.range_target'), color: 'text-[var(--info)]' },
  }
  const STAGE_MAP = {
    initial:    { label: t('stage.initial'), color: 'text-[var(--txt-muted)]' },
    sl1_trimmed:{ label: 'SL1',    color: 'text-[var(--loss)]' },
    breakeven:  { label: 'BE',     color: 'text-[var(--warn)]' },
    trailing:   { label: 'Trail',  color: 'text-[var(--info)]' },
  }

  // Fast tier ~20s (bot pulse / prices). Slow tier ~75s (PnL + trades).
  const slowRef = useRef(0)
  useEffect(() => {
    // First paint: only fast tier (status + prices). Heavy PnL/trades after a
    // short delay — 50ms was too tight, both requests left at the same time.
    loadData({ fastOnly: true })
    const slowTimer = setTimeout(() => {
      slowRef.current = Date.now()
      loadData({ fastOnly: false })
    }, 300)
    const fastId = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      const now = Date.now()
      if (now - (slowRef.current || 0) >= 90000) {
        slowRef.current = now
        loadData({ fastOnly: false })
      } else {
        loadData({ fastOnly: true })
      }
    }, 25000)
    return () => {
      clearInterval(fastId)
      clearTimeout(slowTimer)
    }
  }, [connected, demoMode])

  useEffect(() => {
    const onVis = () => { if (!document.hidden) loadData({ fastOnly: true }) }
    const onMode = () => {
      invalidateCache()
      slowRef.current = 0
      loadData({ fastOnly: false })
    }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('trading-mode-changed', onMode)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('trading-mode-changed', onMode)
    }
  }, [connected, demoMode])

  async function loadData(opts = {}) {
    if (!connected) { setLoading(false); return }
    if (document.hidden && !opts.force) return

    const hasAuth = !!(typeof localStorage !== 'undefined' && localStorage.getItem('auth_token'))

    try {
      // Fast tier: auth-only account calls. Public tickers and the AI status
      // feed were only used by the retired bot cards, so they are gone.
      const tasks = []
      if (hasAuth) {
        tasks.push(safeCall(api.getPortfolio()))
        tasks.push(safeCall(api.getPositions('SWAP')))
        tasks.push(safeCall(api.liveStatus()))
      }
      const results = await Promise.all(tasks)
      if (hasAuth) {
        const pf = results[0]
        const pos = results[1]
        const liveSt = results[2]
        if (pf) setPortfolio(pf)
        if (pos) setPositions(pos.positions || [])
        if (liveSt) setLiveStatus(liveSt)
      }
      setLoading(false)
    } catch { setLoading(false) }
    if (opts.fastOnly) return

    // Slow tier: single public payload (20s server cache) — PnL + trades + demo/live cards.
    try {
      const dash = await safeCall(api.meDashboard(), 6000)
      let pnlData = null
      let livePnlData = null
      if (dash) {
        pnlData = dash?.pnl || {}
        if (pnlData && pnlData.total != null) {
          setPnl({ ...pnlData, account_mode: pnlData.account_mode || 'demo' })
        }
        // LIVE card: the engine payload lives under pnl.live / pnl.live_total
        // (top-level dash.live is the legacy mirror summary and has neither).
        const liveEngine = (pnlData && pnlData.live) || null
        if (liveEngine && liveEngine.total != null) {
          livePnlData = { ...liveEngine, account_mode: 'live' }
          setLivePnl(livePnlData)
        } else if (pnlData && pnlData.live_total != null) {
          livePnlData = { ...pnlData, account_mode: 'live', total: pnlData.live_total }
          setLivePnl(livePnlData)
        }
      } else {
        const [_pnlData, _livePnlData] = await Promise.all([
          safeCall(api.getPnlSummary({ mode: 'demo' }).catch(() => api.getPnl({ mode: 'demo' })), 15000),
          safeCall(api.getPnlSummary({ mode: 'live' }).catch(() => api.getPnl({ mode: 'live' })), 15000),
        ])
        livePnlData = _livePnlData
        if (livePnlData && !livePnlData.detail && livePnlData.total != null) {
          setLivePnl({ ...livePnlData, account_mode: 'live' })
        }
        pnlData = _pnlData
      }
      if (pnlData && !pnlData.detail && (pnlData.total != null || pnlData['1d'] != null || pnlData.per_bot)) {
        // ONLY accept pnl_engine payloads - never bot-status seeds
        const src = String(pnlData.source || '')
        const okSrc = (
          src.startsWith('exchange')
          || src.startsWith('db_trades')
          || src.startsWith('app_closed')
          || src === 'error'
          || !!pnlData.engine
          || !!pnlData.pnl_epoch
        )
        if (okSrc || pnlData.pnl_epoch) {
          const wantMode = demoMode ? 'demo' : 'live'
          const gotMode = String(pnlData.account_mode || '').toLowerCase()
          // Ignore payload from the other account mode
          if (gotMode && gotMode !== wantMode) {
            console.warn('[pnl] ignore mismatched mode', gotMode, 'want', wantMode)
          } else {
            setPnl(prev => {
              const newTot = Math.abs(Number(pnlData.total ?? 0))
              const oldTot = Math.abs(Number(prev?.total ?? 0))
              const newSrc = String(pnlData.source || '')
              const prevMode = String(prev?.account_mode || '').toLowerCase()
              // Zero on purpose when live has no closes - do not keep demo total
              if (prevMode && prevMode !== wantMode) {
                return { ...pnlData, account_mode: gotMode || wantMode }
              }
              if (prev && oldTot > 0.01 && newTot < 0.01 && (newSrc === 'error' || newSrc === 'none')) {
                return prev
              }
              return { ...pnlData, account_mode: gotMode || wantMode }
            })
          }
        }
      } else if (health?.sm_diag && (health.sm_diag.pnl_total != null || health.sm_diag.pnl_per_bot)) {
        const sd = health.sm_diag
        setPnl({
          total: Number(sd.pnl_total ?? 0),
          '1d': Number(sd.pnl_1d ?? 0),
          week: Number(sd.pnl_week ?? 0),
          '7d': Number(sd.pnl_week ?? 0),
          '30d': Number(sd.pnl_total ?? 0),
          unrealized: Number(sd.pnl_unrealized ?? 0),
          per_bot: sd.pnl_per_bot || {},
          per_bot_all: sd.pnl_per_bot || {},
          source: sd.pnl_source || 'health_fallback',
        })
      }
      setDataFreshAt(Date.now())
    } catch {}
  }

  const totalEquity = portfolio ? portfolio.totalEqUsd || 0 : 0
  // Prefer sum of live OKX position rows (same source as the positions table).
  // /api/pnl.unrealized is a slower cached path and can disagree with the table.
  const unrealizedFromPositions = positions.reduce(
    (s, p) => s + (parseFloat(p.upl) || 0), 0
  )
  const unrealizedPnl = positions.length > 0
    ? unrealizedFromPositions
    : (pnl?.unrealized || 0)
  // DEMO positions from the exchange (paper account).  In live view the same
  // rows arrive through /api/live/status, so we skip them here to avoid dupes.
  const demoPositions = useMemo(() => {
    if (!demoMode) return []
    const result = []
    const keys = new Set()
    for (const p of (positions || [])) {
      const key = `${p.instId || ''}|${(p.posSide || 'long').toLowerCase()}`
      if (keys.has(key)) continue
      keys.add(key)
      result.push({ ...p, account_mode: 'demo', bot: p.bot || 'Daily Trend' })
    }
    return result
  }, [positions, demoMode])

  // Live-mirror detail from the trend book: stop, notional and entry time.
  const trendMirrorByCoin = useMemo(() => {
    const m = {}
    for (const p of (trendStatus?.mirror?.positions || [])) {
      const coin = String(p.coin || p.inst_id || '').replace('-USDT-SWAP', '').toUpperCase()
      if (coin) m[coin] = p
    }
    return m
  }, [trendStatus?.mirror?.positions])

  // Paper positions of the trend book (off-exchange, read-only).
  const paperPositions = useMemo(() => {
    return (trendStatus?.open_positions || []).map((p) => {
      const coin = String(p.coin || '').toUpperCase()
      const isShort = p.side === -1 || p.side === 'short'
      return {
        instId: `${coin}-USDT-SWAP`,
        coin,
        posSide: isShort ? 'short' : 'long',
        pos: String(p.qty ?? ''),
        avgPx: String(p.entry ?? ''),
        markPx: String(p.mark ?? ''),
        upl: p.unrealized ?? '',
        uplRatio: p.unrealized_pct != null ? Number(p.unrealized_pct) / 100 : '',
        notional: Number(p.notional || 0),
        stop: p.stop,
        entry_ts: p.entry_ts,
        account_mode: 'paper',
        bot: 'Daily Trend',
        readonly: true,
      }
    })
  }, [trendStatus?.open_positions])

  // Real positions on the LIVE account (the trend mirror executes here).
  const mirrorPositions = useMemo(() => {
    const result = []
    const keys = new Set()
    for (const lp of (liveStatus?.open_positions || [])) {
      const coin = (lp.coin || lp.symbol || '').replace('-USDT-SWAP', '').toUpperCase()
      const side = (lp.side || 'long').toLowerCase().includes('short') ? 'short' : 'long'
      const sz = parseFloat(lp.size || 0)
      if (!sz && sz !== 0) continue
      if (!coin && !lp.symbol) continue
      const instId = lp.symbol || `${coin}-USDT-SWAP`
      const key = `${instId}|${side}`
      if (keys.has(key)) continue
      keys.add(key)
      const tm = trendMirrorByCoin[coin]
      result.push({
        instId,
        coin,
        posSide: side,
        pos: String(sz || lp.size || 0),
        avgPx: String(lp.entry_price || 0),
        markPx: String(lp.mark_px || lp.markPx || ''),
        upl: lp.upl ?? lp.unrealized_pnl ?? '',
        uplRatio: lp.upl_ratio ?? '',
        lever: lp.leverage ? String(lp.leverage) : '',
        notional: Number(tm?.notional || 0),
        stop: tm?.stop,
        entry_ts: tm?.ts,
        trend_live: !!tm,
        account_mode: 'live',
        bot: tm ? 'Daily Trend' : (lp.bot || 'LIVE'),
        readonly: true,
      })
    }
    return result
  }, [liveStatus?.open_positions, trendMirrorByCoin])

  // One list for the single «Открытые позиции» panel: PAPER + LIVE + DEMO.
  const displayPositions = useMemo(
    () => [...paperPositions, ...mirrorPositions, ...demoPositions],
    [paperPositions, mirrorPositions, demoPositions]
  )
  const pnlTz = pnl?.pnl_tz || pnl?.timezone || 'Europe/Moscow'
  // ── Single source: /api/pnl (pnl_engine, epoch 2026-09-01) ──
  const wantPnlMode = demoMode ? 'demo' : 'live'
  const pnlModeOk = (() => {
    const m = String(pnl?.account_mode || '').toLowerCase()
    // Live: require explicit live - missing mode = treat as not ready (show 0)
    if (!demoMode) return m === 'live'
    // Demo: demo or untagged legacy payload
    return !m || m === 'demo'
  })()


  // Single source of truth: /api/pnl engine (epoch 2026-09-01).
  // Never sum exchange rows client-side - that path mixed untagged/legacy rows.
  const pnlTotal = (() => {
    if (!pnlModeOk) return 0
    if (pnl && pnl.total != null) return Number(pnl.total)
    return 0
  })()
  const pnlDay = (() => {
    if (!pnlModeOk) return 0
    if (pnl && pnl['1d'] != null) return Number(pnl['1d'])
    return 0
  })()

  // Exchange positions that no live-mirror trade owns (manual or lost claim).
  // Only meaningful in live view: in demo view the list is a different account.
  const orphanPositions = useMemo(() => {
    if (demoMode) return []
    const managed = new Set()
    for (const p of (liveStatus?.open_positions || [])) {
      const inst = p.inst_id || p.instId || (p.coin ? `${String(p.coin).toUpperCase()}-USDT-SWAP` : '')
      if (!inst) continue
      const side = (p.side || p.pos_side || 'long').toLowerCase() === 'short' ? 'short' : 'long'
      managed.add(`${inst}|${side}`)
      managed.add(`${String(inst).replace('-USDT-SWAP', '')}|${side}`)
    }
    return (positions || []).filter((p) => {
      const posSz = Math.abs(parseFloat(p.pos || p.size || 0))
      if (!posSz) return false
      if (p.bot) return false
      const side = (p.posSide || 'long').toLowerCase() === 'short' ? 'short' : 'long'
      const inst = p.instId || p.inst_id || ''
      if (!inst) return false
      return !managed.has(`${inst}|${side}`)
        && !managed.has(`${String(inst).replace('-USDT-SWAP', '')}|${side}`)
    })
  }, [positions, liveStatus?.open_positions, demoMode])


  const handleClosePosition = async (p) => {
    const mode = String(p.account_mode || 'demo').toLowerCase() === 'live' ? 'live' : 'demo'
    const posId = `${p.instId}_${p.posSide}_${mode}`
    if (mode === 'live') {
      const ok = window.confirm('Закрыть позицию на LIVE-счёте? Это реальное закрытие на бирже.')
      if (!ok) return
    }
    setClosing(posId)
    try {
      // Pass posSide ONLY when it's a valid OKX value from the position data.
      // p.side is the strategy's internal view ('long'/'short') and must NOT
      // be used - on net-mode accounts OKX rejects it with error 51011.
      const okxPosSide = ['net', 'long', 'short'].includes(String(p.posSide || '')) ? p.posSide : undefined
      // Use user endpoint for regular users, admin endpoint for owner (guest)
      if (isGuest) {
        await api.closePosition(
          p.instId,
          okxPosSide,
          p.pos || p.size,
          p.mgnMode || 'cross',
          mode,
        )
      } else {
        await api.closePositionMe(
          p.instId,
          okxPosSide,
          p.pos || p.size,
          p.mgnMode || 'cross',
        )
      }
      loadData()
    } catch (e) { alert((t('dash.error') || 'Ошибка: ') + (e.message || e)) }
    finally { setClosing(null) }
  }

  const handleCloseAll = async (mode) => {
    const label = mode === 'live' ? 'LIVE' : 'DEMO'
    if (mode === 'live') {
      const ok = window.confirm(`Закрыть ВСЕ позиции на LIVE-счёте? Это необратимо.`)
      if (!ok) return
    }
    setClosingAll(mode)
    try {
      // Use user endpoint for regular users, admin endpoint for owner (guest)
      const r = isGuest
        ? await api.closeAllPositions(mode)
        : await api.closeAllPositionsMe()
      const closed = (r.results || []).filter(x => x.ok).length
      const total = (r.results || []).length
      if (closed < total) {
        const fails = (r.results || []).filter(x => !x.ok).map(x => `${x.instId}: ${x.msg}`).join('; ')
        alert(`Закрыто ${closed}/${total}. Ошибки: ${fails}`)
      } else {
        alert(`Все позиции закрыты (${closed})`)
      }
      loadData()
    } catch (e) { alert((t('dash.error') || 'Ошибка: ') + (e.message || e)) }
    finally { setClosingAll(null) }
  }

  const handleReconcile = async () => {
    setReconcileOpen(true)
    setReconcileLoading(true)
    setReconcileError('')
    setReconcileResult(null)
    try {
      const r = await api.pnlReconcile()
      setReconcileResult(r)
    } catch (e) {
      setReconcileError(e.message || String(e))
    } finally {
      setReconcileLoading(false)
    }
  }

  // UX badges (Phase 5)
  const dataAgeSec = dataFreshAt ? Math.floor((Date.now() - dataFreshAt) / 1000) : null
  const dataStale = dataAgeSec != null && dataAgeSec > 90
  const claimMissing = (orphanPositions || []).length > 0
  const pnlSource = pnl?.source || ''
  const fundingNote = Number(pnl?.funding || 0)

  // LIVE numbers: prefer Mirror status (engine+bills), then /api/pnl?mode=live
  const liveConnected = !!(liveStatus?.connected)
  const liveUnreal = Number(liveStatus?.unrealized_pnl ?? liveStatus?.unrealized ?? 0)
  const liveToday = Number(
    liveStatus?.session_pnl ?? liveStatus?.pnl_1d ?? livePnl?.['1d'] ?? 0,
  )
  const liveTotal = Number(
    liveStatus?.total_pnl ?? liveStatus?.strategy_realized ?? livePnl?.total ?? 0,
  )
  const liveEquity = Number(liveStatus?.equity ?? 0)

  const dualPnlNode = (demoVal, liveVal, { forceSigned = true } = {}) => {
    const one = (v) => {
      const n = Number(v)
      if (v == null || Number.isNaN(n)) return '-'
      const abs = Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      if (!forceSigned && n === 0) return `$${abs}`
      return `${n >= 0 ? '+' : '−'}$${abs}`
    }
    const cls = (v) => {
      const n = Number(v)
      if (v == null || Number.isNaN(n) || n === 0) return 'text-[var(--txt-secondary)]'
      return n > 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'
    }
    return (
      <span className="inline-flex items-baseline gap-0.5 flex-wrap mono leading-tight">
        <span className={cls(demoVal)} title="Демо">{one(demoVal)}</span>
        <span className="text-[var(--txt-muted)] font-normal text-[0.85em]">/</span>
        <span className={liveConnected ? cls(liveVal) : 'text-[var(--txt-muted)]'} title="Лайф">
          {liveConnected ? one(liveVal) : '-'}
        </span>
      </span>
    )
  }



  const fmt = (v, d = 2) => v != null ? v.toFixed(d) : '---'

  // ── Card view models ────────────────────────────────────────────────
  const trendRunning = !!trendStatus?.running
  const trendEnabled = trendStatus?.enabled !== false && !trendStatus?.reason
  const trendPnl = Number(trendStatus?.realized_pnl ?? 0)
  const trendRet = Number(trendStatus?.return_pct ?? 0)
  const trendWr = trendStatus?.win_rate_pct
  const trendRisk = trendStatus?.risk_per_trade_pct
  const trendGate = trendStatus?.regime_symbol ? `${trendStatus.regime_symbol} ${trendStatus.regime_ma}d` : '—'
  const regimeOn = trendStatus?.regime_ok
  const regimeClose = trendStatus?.regime_close
  const regimeMaValue = trendStatus?.regime_ma_value
  const lastBarTs = Number(trendStatus?.last_bar_ts || 0)
  const lastTradeTs = Number(trendStatus?.last_trade_ts || 0)
  // Why the book (and therefore the LIVE mirror) is quiet right now.
  const idleNote = trendStatus?.regime_symbol ? (
    <div className="space-y-0.5">
      {regimeOn === false ? (
        <div className="text-amber-400">
          Гейт выключен: {trendStatus.regime_symbol} {priceStr(regimeClose)} ниже MA{trendStatus.regime_ma} {priceStr(regimeMaValue)} — новые входы запрещены.
        </div>
      ) : regimeOn === true ? (
        <div className="text-[var(--profit)]">
          Гейт включён: {trendStatus.regime_symbol} {priceStr(regimeClose)} выше MA{trendStatus.regime_ma} {priceStr(regimeMaValue)}.
        </div>
      ) : null}
      <div className="mono">
        {lastBarTs ? `последний бар ${dayStr(lastBarTs)}` : 'бар ещё не получен'}
        {lastTradeTs ? ` · последняя сделка ${dayStr(lastTradeTs)}` : ' · сделок ещё не было'}
      </div>
    </div>
  ) : null
  const trendSource = trendStatus?.source === 'binance' ? 'Binance' : 'OKX'
  const trendSince = trendStatus?.live_since ? new Date(Number(trendStatus.live_since)).toLocaleDateString() : null
  const trendSinceMs = Number(trendStatus?.live_since || 0)
  const isPreLive = (tr) => {
    if (!trendSinceMs) return false
    const ms = Number(tr.exit_ts ?? tr.ts ?? 0)
    return Number.isFinite(ms) && ms > 0 && ms < trendSinceMs
  }
  const paperHistory = trendTrades.slice(0, 10)
  const paperBacktestCount = paperHistory.filter(isPreLive).length
  const trendCount = trendStatus?.trades ?? trendTrades.length
  const mirror = trendStatus?.mirror || {}
  const mirrorTrades = mirror.trades || []
  const mirrorHistory = mirrorTrades.slice(0, 10)
  const mirrorArmed = !!mirror.live_enabled
  const mirrorClientReady = !!mirror.client_ready
  const mirrorMaxOrder = Number(mirror.max_notional ?? mirror.limits?.max_notional ?? 0)
  const mirrorMaxTotal = Number(mirror.max_total_notional ?? mirror.limits?.max_total_notional ?? 0)
  const mirrorDailyCap = Number(mirror.daily_cap ?? mirror.limits?.daily_cap ?? 0)
  const mirrorOrdersToday = Number(mirror.orders_today ?? 0)

  return (
    <div className="dash-root h-full flex flex-col p-3 md:p-4 gap-3 overflow-y-auto">

      {!connected && (
        <div className="flex-shrink-0 flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--loss)]/30 bg-[var(--loss-dim)] text-2xs text-[var(--loss)]">
          <Activity size={14} />
          <span>{t('dash.offline_banner')}</span>
        </div>
      )}

      {/* === Status strip === */}
      <div className="dash-status-strip flex-shrink-0 flex flex-wrap items-center gap-2 px-1">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs border ${
            !connected
              ? 'border-[var(--loss)]/40 bg-[var(--loss-dim)] text-[var(--loss)]'
              : dataStale
                ? 'border-[var(--warn)]/40 bg-[var(--warn-dim)] text-[var(--warn)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--txt-muted)]'
          }`}
          title={dataFreshAt ? `Обновлено ${new Date(dataFreshAt).toLocaleTimeString()}` : 'Нет данных'}
        >
          <Clock size={11} />
          {!connected ? 'Нет связи' : dataStale ? `Данные устарели · ${dataAgeSec}с` : dataAgeSec != null ? `Свежие · ${dataAgeSec}с` : 'Загрузка…'}
        </span>

        {claimMissing && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs border border-[var(--loss)]/40 bg-[var(--loss-dim)] text-[var(--loss)]" title="Позиции на бирже без claim стратегии">
            <ShieldAlert size={11} />
            Без стратегии: {orphanPositions.length}
          </span>
        )}

        {pnlSource && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs border border-[var(--border)] text-[var(--txt-muted)]" title="Источник расчёта PnL">
            PnL: {String(pnlSource).slice(0, 24)}
            {pnl?.pnl_tz ? ` · ${pnl.pnl_tz}` : ''}
          </span>
        )}

        {fundingNote !== 0 && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs border border-[var(--border)] text-[var(--txt-muted)]" title="Funding - уровень аккаунта, не фильтр стратегий">
            Funding (acc): {fundingNote >= 0 ? '+' : ''}{fmt(fundingNote)}
          </span>
        )}

        {!isGuest && (
          <button
            type="button"
            onClick={handleReconcile}
            className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-2xs font-semibold border border-[var(--border)] bg-[var(--surface)] text-[var(--txt-secondary)] hover:border-[var(--info)] hover:text-[var(--info)] active:opacity-80"
            title="Сверить strategy PnL с bills OKX"
          >
            <RefreshCw size={12} className={reconcileLoading ? 'animate-spin' : ''} />
            Сверка OKX
          </button>
        )}
      </div>

      {/* Reconcile panel */}
      {reconcileOpen && (
        <div className="flex-shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--txt)]">Сверка PnL с OKX</span>
            <button type="button" className="text-[var(--txt-muted)] hover:text-[var(--txt)]" onClick={() => setReconcileOpen(false)}>Закрыть</button>
          </div>
          {reconcileLoading && <div className="text-[var(--txt-muted)]">Запрос bills / positions…</div>}
          {reconcileError && <div className="text-[var(--loss)]">{reconcileError}</div>}
          {reconcileResult && !reconcileLoading && (() => {
            const d = reconcileResult.dashboard || {}
            const strategy = Number(d.realized_tagged ?? reconcileResult.dashboard_total ?? 0)
            const okxTrade = Number(reconcileResult.okx_trade_pnl ?? 0)
            const tagged = Number(reconcileResult.okx_tagged_pnl ?? 0)
            const untagged = Number(reconcileResult.okx_untagged_pnl ?? 0)
            const gap = Number(
              reconcileResult.gap_tagged
              ?? reconcileResult.gap
              ?? (tagged - strategy)
            )
            const fund = Number(d.funding ?? reconcileResult.funding ?? 0)
            const uplD = Number(d.unrealized ?? 0)
            const uplO = Number(reconcileResult.okx_upl ?? reconcileResult.unrealized_okx ?? 0)
            return (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div className="p-2 rounded-lg bg-[var(--bg)]">
                <div className="text-[var(--txt-muted)]">Strategy realized</div>
                <div className="mono font-semibold text-[var(--txt)]">{fmt(strategy)}</div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--bg)]">
                <div className="text-[var(--txt-muted)]">OKX tagged bills</div>
                <div className="mono font-semibold text-[var(--txt)]">{fmt(tagged)}</div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--bg)]">
                <div className="text-[var(--txt-muted)]">Untagged OKX</div>
                <div className="mono font-semibold text-[var(--txt)]">{fmt(untagged)}</div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--bg)]">
                <div className="text-[var(--txt-muted)]">Gap (tagged − strategy)</div>
                <div className={`mono font-semibold ${gap >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                  {fmt(gap)}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--bg)]">
                <div className="text-[var(--txt-muted)]">UPL dash / OKX</div>
                <div className="mono text-[var(--txt)]">{fmt(uplD)} / {fmt(uplO)}</div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--bg)]">
                <div className="text-[var(--txt-muted)]">Funding (account)</div>
                <div className="mono text-[var(--txt)]">{fmt(fund)}</div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--bg)] col-span-2">
                <div className="text-[var(--txt-muted)]">Статус</div>
                <div className={`font-semibold ${reconcileResult.ok ? 'text-[var(--profit)]' : 'text-[var(--warn)]'}`}>
                  {reconcileResult.ok ? 'Согласовано' : 'Есть расхождения - проверьте untagged / claims'}
                </div>
              </div>
            </div>
            )
          })()}
        </div>
      )}

      {/* === KPI strip - one line, no boxes === */}
      <div className="dash-kpi flex-shrink-0 flex flex-wrap items-stretch gap-x-6 gap-y-2 px-1">
        <div className="min-w-[8.5rem]">
          <div className="text-[0.6rem] uppercase tracking-wider text-[var(--txt-muted)]">Equity · демо / лайф</div>
          <div className="mono text-lg md:text-xl font-bold text-[var(--txt)] leading-tight">
            {totalEquity ? `$${Number(totalEquity).toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '—'}
            <span className="mx-1 text-[var(--txt-muted)] font-normal">/</span>
            <span className={liveConnected ? '' : 'text-[var(--txt-muted)]'}>
              {liveConnected && liveEquity ? `$${liveEquity.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '—'}
            </span>
          </div>
        </div>
        <div className="w-px bg-[var(--border)] self-stretch hidden sm:block" />
        <div className="min-w-[8.5rem]">
          <div className="text-[0.6rem] uppercase tracking-wider text-[var(--txt-muted)]">Общий PnL · демо / лайф</div>
          <div className="text-lg md:text-xl font-bold leading-tight">{dualPnlNode(pnlTotal, liveTotal)}</div>
        </div>
        <div className="w-px bg-[var(--border)] self-stretch hidden sm:block" />
        <div className="min-w-[8rem]">
          <div className="text-[0.6rem] uppercase tracking-wider text-[var(--txt-muted)]">PnL за день · демо / лайф</div>
          <div className="text-lg md:text-xl font-bold leading-tight">{dualPnlNode(pnlDay, liveToday)}</div>
        </div>
        <div className="w-px bg-[var(--border)] self-stretch hidden sm:block" />
        <div className="min-w-[7rem]">
          <div className="text-[0.6rem] uppercase tracking-wider text-[var(--txt-muted)]">Открыто · бумага / лайф</div>
          <div className="mono text-lg md:text-xl font-bold leading-tight">
            <span className="text-amber-400">{paperPositions.length}</span>
            <span className="mx-1 text-[var(--txt-muted)] font-normal">/</span>
            <span className="text-[var(--profit)]">{mirrorPositions.length}</span>
          </div>
        </div>
      </div>

      {/* === Two engine cards: OPEN + HISTORY inside each === */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">

        {/* Daily Trend · PAPER */}
        <div className="panel flex flex-col !border-amber-500/25">
          <div className="flex items-start gap-3 px-4 py-3">
            <TrendingUp size={16} className="text-amber-400 mt-0.5 flex-shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm text-[var(--txt)]">Daily Trend</span>
                <span className="badge bg-amber-500/15 text-amber-400">PAPER</span>
                <span className={`inline-flex items-center gap-1 text-2xs ${trendRunning ? 'text-[var(--profit)]' : 'text-[var(--txt-muted)]'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${trendRunning ? 'bg-[var(--profit)]' : 'bg-[var(--txt-muted)]'}`} />
                  {trendRunning ? t('dash.running') : (trendEnabled ? t('dash.stopped') : 'OFF')}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-2xs text-[var(--txt-muted)] mono">
                <span>сделок <span className="text-[var(--txt)]">{trendCount}</span></span>
                <span>WR <span className="text-[var(--txt)]">{trendWr != null ? `${trendWr}%` : '—'}</span></span>
                <span>риск <span className="text-[var(--txt)]">{trendRisk != null ? `${Number(trendRisk).toFixed(2)}%` : '—'}</span></span>
                <span>гейт <span className="text-[var(--txt)]">{trendGate}</span></span>
              </div>
            </div>
            <div className="text-right flex-shrink-0">
              <div className={`mono text-xl font-bold leading-tight ${trendRet >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                {trendRet >= 0 ? '+' : ''}{trendRet.toFixed(2)}%
              </div>
              <div className={`mono text-2xs ${trendPnl >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                {trendPnl >= 0 ? '+' : '−'}${Math.abs(trendPnl).toFixed(2)}
              </div>
            </div>
          </div>

          <SectionHead label={t('dash.open_positions')} count={paperPositions.length} />
          {paperPositions.length === 0 ? (
            <div className="px-4 py-3 text-2xs text-[var(--txt-muted)] space-y-1">
              <div>{loading ? 'Загрузка…' : 'Нет открытых позиций. Вход — на закрытии дневного бара (00:00 UTC).'}</div>
              {!loading && idleNote}
            </div>
          ) : paperPositions.map((p, i) => <PosRow key={`${p.instId}_${i}`} p={p} />)}

          {/* OKX demo account: same "no real money" family, different ledger.
              Hidden while empty - nothing trades there right now. */}
          {demoPositions.length > 0 && (
            <>
              <SectionHead
                label="OKX DEMO"
                count={demoPositions.length}
                right={(
                  <button
                    type="button"
                    onClick={() => handleCloseAll('demo')}
                    disabled={closingAll === 'demo'}
                    className="text-[0.6rem] px-2 py-0.5 rounded bg-[var(--warn-dim)] text-[var(--warn)] hover:bg-[var(--warn)]/20 transition disabled:opacity-50"
                  >
                    {closingAll === 'demo' ? '…' : 'Закрыть все'}
                  </button>
                )}
              />
              {demoPositions.map((p, i) => (
                <PosRow
                  key={`${p.instId}_${p.posSide}_${i}`}
                  p={p}
                  onClose={handleClosePosition}
                  closingId={closing}
                  badge="DEMO"
                />
              ))}
            </>
          )}

          <SectionHead
            label={t('dash.trades')}
            count={paperHistory.length}
            right={paperBacktestCount > 0 ? (
              <span
                className="text-[0.6rem] text-[var(--txt-muted)]"
                title="Эти сделки книга сделала при прогоне на истории до форвард-старта"
              >
                {paperBacktestCount} до форварда
              </span>
            ) : null}
          />
          {paperHistory.length === 0 ? (
            <div className="px-4 py-3 text-2xs text-[var(--txt-muted)]">История пуста.</div>
          ) : paperHistory.map((tr, i) => (
            <TradeRow key={`${tr.exit_ts}_${tr.coin}_${i}`} tr={tr} locale={locale} preLive={isPreLive(tr)} />
          ))}

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 border-t border-[var(--border)]/60 text-2xs text-[var(--txt-muted)]">
            <span>Данные: <span className="mono text-[var(--txt)]">{trendSource}</span></span>
            {trendSince && <span>Форвард с <span className="mono text-[var(--txt)]">{trendSince}</span></span>}
            <Link to="/bots" className="ml-auto text-[var(--info)] hover:underline">Открыть бота →</Link>
          </div>
          {trendStatus?.last_error && (
            <div className="px-4 pb-2 text-[0.6rem] text-[var(--warn)] break-words">Ошибка: {trendStatus.last_error}</div>
          )}
        </div>

        {/* LIVE Mirror · OKX */}
        <div className="panel flex flex-col !border-[var(--profit)]/30">
          <div className="flex items-start gap-3 px-4 py-3">
            <Wifi size={16} className="text-[var(--profit)] mt-0.5 flex-shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm text-[var(--txt)]">LIVE Mirror</span>
                <span className="badge badge-live">OKX</span>
                {liveConnected ? (
                  <span className={`inline-flex items-center gap-1 text-2xs ${mirrorArmed ? 'text-[var(--profit)]' : 'text-[var(--txt-muted)]'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${mirrorArmed ? 'bg-[var(--profit)]' : 'bg-[var(--txt-muted)]'}`} />
                    {mirrorArmed ? 'ARMED' : 'SAFE'}
                  </span>
                ) : (
                  <span className="text-2xs text-[var(--txt-muted)]">не подключён</span>
                )}
                {liveConnected && !mirrorClientReady && (
                  <span className="text-2xs text-[var(--warn)]">клиент не готов</span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-2xs text-[var(--txt-muted)] mono">
                <span>сделок <span className="text-[var(--txt)]">{liveStatus?.lifetime_trades ?? 0}</span></span>
                <span>WR <span className="text-[var(--txt)]">{liveStatus?.win_rate != null ? `${liveStatus.win_rate}%` : '—'}</span></span>
                <span>сессия <span className={liveToday >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}>{liveToday >= 0 ? '+' : '−'}{Math.abs(liveToday).toFixed(2)}</span></span>
                <span>uPnL <span className={liveUnreal >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}>{liveUnreal >= 0 ? '+' : '−'}{Math.abs(liveUnreal).toFixed(2)}</span></span>
              </div>
            </div>
            <div className="text-right flex-shrink-0">
              <div className="mono text-xl font-bold leading-tight text-[var(--txt)]">
                {liveConnected ? `$${Number(liveEquity).toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '—'}
              </div>
              <div className={`mono text-2xs ${liveTotal >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                {liveConnected ? `${liveTotal >= 0 ? '+' : '−'}$${Math.abs(liveTotal).toFixed(2)}` : '—'}
              </div>
            </div>
          </div>

          <SectionHead label={t('dash.open_positions')} count={mirrorPositions.length} />
          {mirrorPositions.length === 0 ? (
            <div className="px-4 py-3 text-2xs text-[var(--txt-muted)] space-y-1">
              <div>Зеркало не держит позиций. Оно повторяет входы книги после их появления.</div>
              {!loading && idleNote}
            </div>
          ) : mirrorPositions.map((p, i) => <PosRow key={`${p.instId}_${i}`} p={p} />)}

          <SectionHead label={t('dash.trades')} count={mirrorHistory.length} />
          {mirrorHistory.length === 0 ? (
            <div className="px-4 py-3 text-2xs text-[var(--txt-muted)]">Зеркало ещё не закрывало сделок.</div>
          ) : mirrorHistory.map((tr, i) => (
            <TradeRow key={`${tr.ts}_${tr.coin}_${i}`} tr={tr} kind="live" locale={locale} />
          ))}

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 border-t border-[var(--border)]/60 text-2xs text-[var(--txt-muted)]">
            <span>лимит <span className="mono text-[var(--txt)]">${mirrorMaxOrder.toFixed(0)}/ордер</span></span>
            <span>всего <span className="mono text-[var(--txt)]">${mirrorMaxTotal.toFixed(0)}</span></span>
            <span>день <span className="mono text-[var(--txt)]">{mirrorOrdersToday}/{mirrorDailyCap || '—'}</span></span>
            {Number(mirror.open_notional) > 0 && (
              <span>занято <span className="mono text-[var(--txt)]">${Number(mirror.open_notional).toFixed(0)}</span></span>
            )}
            <Link to="/bots" className="ml-auto text-[var(--info)] hover:underline">Открыть бота →</Link>
          </div>
          {(mirror.live_error || mirror.last_error) && (
            <div className="px-4 pb-2 text-[0.6rem] text-[var(--warn)] break-words">
              Ошибка: {mirror.live_error || mirror.last_error}
            </div>
          )}
        </div>
      </div>

    </div>
  )
}
