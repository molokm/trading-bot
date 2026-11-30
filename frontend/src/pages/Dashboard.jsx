import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  Wallet, TrendingUp, TrendingDown, Activity, XCircle, Zap,
  ArrowUpRight, ArrowDownRight, BarChart3, ScrollText,
  Clock, RefreshCw, ShieldAlert, Wifi, WifiOff,
} from 'lucide-react'
import { api, invalidateCache } from '../services/api'
import { MetricCard, EnhancedMetricCard, StatusBadge, EmptyState, Loader } from '../components/ui'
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

/** Safe chronological compare for trade timestamps (ms number, ISO string, or empty). */
function cmpTimeDesc(a, b) {
  const toMs = (v) => {
    if (v == null || v === '') return 0
    if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v
    const s = String(v).trim()
    if (!s) return 0
    if (/^\d+$/.test(s)) {
      const n = Number(s)
      return n < 1e12 ? n * 1000 : n
    }
    const ms = Date.parse(s)
    return Number.isFinite(ms) ? ms : 0
  }
  return toMs(b) - toMs(a)
}

/* ======= Animated Value - smooth colour transition ======= */
function AnimatedValue({ children, className = '' }) {
  return (
    <span className={`transition-all duration-500 ${className}`}>
      {children}
    </span>
  )
}

/** Compact paper Trend book panel (ADMIN). No controls — env-gated on server. */
function TrendDashPanel({ status, lastTrade, t }) {
  if (!status) return null
  const running = !!status.running
  const enabled = status.enabled !== false && !status.reason
  const pnl = Number(status.realized_pnl ?? 0)
  const ret = Number(status.return_pct ?? 0)
  const wr = status.win_rate_pct
  const npos = (status.open_positions || []).length
  const riskPct = status.risk_per_trade_pct
  const gate = status.regime_symbol ? `${status.regime_symbol} ${status.regime_ma}d` : 'выкл'
  const tp = lastTrade ? Number(lastTrade.pnl || 0) : null
  const exitD = lastTrade?.exit_ts ? new Date(Number(lastTrade.exit_ts)).toLocaleDateString() : null
  return (
    <div className="panel flex-shrink-0 !border-[var(--profit)]/30">
      <div className="panel-header">
        <TrendingUp size={13} className="text-[var(--profit)]" />
        <span className="flex-1 truncate">Daily Trend Portfolio</span>
        <span className="text-2xs px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-semibold">PAPER</span>
        {running
          ? <StatusBadge mode="live" label={t('dash.running')} />
          : <StatusBadge mode="stopped" label={enabled ? t('dash.stopped') : 'OFF'} />}
      </div>
      <div className="p-3 space-y-2 text-2xs">
        <div className="grid grid-cols-4 gap-1.5">
          <div className="rounded-md bg-[var(--bg)] border border-[var(--border)] p-1.5">
            <div className="text-[var(--txt-muted)]">PnL</div>
            <div className={`mono font-semibold ${pnl >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
              {pnl >= 0 ? '+' : ''}{pnl.toFixed(2)}
            </div>
          </div>
          <div className="rounded-md bg-[var(--bg)] border border-[var(--border)] p-1.5">
            <div className="text-[var(--txt-muted)]">Сделок</div>
            <div className="mono font-semibold">{status.trades ?? 0}</div>
          </div>
          <div className="rounded-md bg-[var(--bg)] border border-[var(--border)] p-1.5">
            <div className="text-[var(--txt-muted)]">WR</div>
            <div className="mono font-semibold">{wr != null ? `${wr}%` : '-'}</div>
          </div>
          <div className="rounded-md bg-[var(--bg)] border border-[var(--border)] p-1.5">
            <div className="text-[var(--txt-muted)]">Поз.</div>
            <div className="mono font-semibold">{npos}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[var(--txt-muted)]">
          <span>Доход: <span className={`mono ${ret >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>{ret >= 0 ? '+' : ''}{ret.toFixed(2)}%</span></span>
          {riskPct != null && <span>Риск: <span className="mono text-[var(--txt)]">{Number(riskPct).toFixed(2)}%/сделку</span></span>}
          <span>Гейт: <span className="mono text-[var(--txt)]">{gate}</span></span>
          <span>Данные: <span className="mono text-[var(--txt)]">{status.source === 'binance' ? 'Binance' : 'OKX'}</span></span>
        </div>
        {lastTrade && (
          <div className="flex items-center justify-between gap-2 text-[0.6rem] pt-1 border-t border-[var(--border)]/60">
            <span className="text-[var(--txt-muted)] truncate">
              Последняя: <span className="text-[var(--txt)] font-medium">{lastTrade.coin}</span>
              {exitD ? ` · ${exitD}` : ''}
            </span>
            <span className={`mono font-semibold flex-shrink-0 ${tp >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
              {tp >= 0 ? '+' : ''}{tp.toFixed(2)}
            </span>
          </div>
        )}
        {status.last_error && (
          <div className="text-[0.6rem] text-[var(--warn)] break-words">Ошибка: {status.last_error}</div>
        )}
      </div>
    </div>
  )
}

export default function Dashboard({ health, connected, isGuest, isAdmin }) {
  const demoMode = health?.demo !== false
  const [portfolio, setPortfolio] = useState(null)
  const [positions, setPositions] = useState([])
  const [trendStatus, setTrendStatus] = useState(null)
  const [trendLastTrade, setTrendLastTrade] = useState(null)
  const [liveStatus, setLiveStatus] = useState(null)
  const [livePnl, setLivePnl] = useState(null)
  const [tradeLog, setTradeLog] = useState([])
  const [pnl, setPnl] = useState(null)
  // Drop PnL + trade log when switching Demo ↔ Live - never mix modes
  useEffect(() => {
    setPnl(null)
    setTradeLog([])
    setPositions([])
  }, [demoMode])

  // Paper trend book (ADMIN only) — own light poll, independent of the AI tiers.
  useEffect(() => {
    if (!isAdmin) { setTrendStatus(null); setTrendLastTrade(null); return }
    let cancelled = false
    const pull = async () => {
      try {
        const [st, pos, tr] = await Promise.all([
          api.trendStatus().catch(() => null),
          api.trendPositions().catch(() => null),
          api.trendTrades(1).catch(() => null),
        ])
        if (cancelled || !st) return
        setTrendStatus({ ...st, open_positions: pos?.positions || [] })
        setTrendLastTrade((tr?.trades || [])[0] || null)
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
        const demoRows = (dash.trades || []).filter(t => (t.account_mode || 'demo') !== 'live')
        const liveRows = (dash.trades || []).filter(t => (t.account_mode || 'demo') === 'live')
        const byKey = new Map()
        for (const t of demoRows) {
          const k = `${t.ord_id || ''}|${t.inst || t.symbol || ''}|${t.time || ''}|demo`
          byKey.set(k, { ...t, account_mode: 'demo', symbol: t.symbol || t.inst || t.coin || '', coin: t.coin || t.inst || t.symbol || '', inst_id: t.inst_id || (t.inst ? `${String(t.inst).replace(/-USDT-SWAP$/,'')}-USDT-SWAP` : '') || t.symbol || '', entry_px: t.entry_px ?? t.entry_price ?? t.entry ?? t.avg_px, exit_px: t.exit_px ?? t.exit_price ?? t.exit ?? t.avg_px ?? t.px, bot: t.bot || 'Daily Trend' })
        }
        for (const t of liveRows) {
          const k = `${t.ord_id || ''}|${t.inst || t.symbol || ''}|${t.time || ''}|live`
          byKey.set(k, { ...t, account_mode: 'live', symbol: t.symbol || t.inst || t.coin || '', coin: t.coin || t.inst || t.symbol || '', inst_id: t.inst_id || (t.inst ? `${String(t.inst).replace(/-USDT-SWAP$/,'')}-USDT-SWAP` : '') || t.symbol || '', entry_px: t.entry_px ?? t.entry_price ?? t.entry ?? t.avg_px, exit_px: t.exit_px ?? t.exit_price ?? t.exit ?? t.avg_px ?? t.px, bot: t.bot || 'Daily Trend' })
        }
        setTradeLog([...byKey.values()])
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
        const [trades, liveTr, _pnlData, _livePnlData] = await Promise.all([
          safeCall(api.getPairedTrades(500), 15000),
          safeCall(api.liveTrades(), 15000),
          safeCall(api.getPnlSummary({ mode: 'demo' }).catch(() => api.getPnl({ mode: 'demo' })), 15000),
          safeCall(api.getPnlSummary({ mode: 'live' }).catch(() => api.getPnl({ mode: 'live' })), 15000),
        ])
        livePnlData = _livePnlData
        if (livePnlData && !livePnlData.detail && livePnlData.total != null) {
          setLivePnl({ ...livePnlData, account_mode: 'live' })
        }
        const demoRows = trades?.trades || []
        const liveRows = (liveTr?.trades || liveTr || []).map(t => ({
          ...t,
          account_mode: 'live',
          inst_id: t.inst_id || t.symbol,
          entry_px: t.entry_px ?? t.entry_price ?? t.entry,
          exit_px: t.exit_px ?? t.exit_price ?? t.exit,
          bot: t.bot || 'Daily Trend',
        }))
        const byKey = new Map()
        for (const t of demoRows) {
          const k = `${t.ord_id || t.entry_ord_id || ''}|${t.inst_id}|${t.exit_time || t.time}|demo`
          byKey.set(k, { ...t, account_mode: t.account_mode || 'demo' })
        }
        for (const t of liveRows) {
          const k = `${t.ord_id || ''}|${t.inst_id || t.symbol}|${t.time || t.exit_time}|live`
          byKey.set(k, t)
        }
        setTradeLog([...byKey.values()])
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
  // Do NOT sum tradeLog client-side - that path mixed untagged/legacy rows.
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
  const pnlWeek = (() => {
    if (!pnlModeOk) return 0
    if (pnl && pnl.week != null) return Number(pnl.week)
    return 0
  })()

  // Closed trades for the card: OKX-paired log only (no in-memory bot log merges).
  const allTrades = useMemo(() => {
    // Keep full log; UI splits DEMO vs MIRROR below
    const combined = [...(tradeLog || [])]
    combined.sort((a, b) => {
      const ta = a.exit_time || a.entry_time || a.time || a.timestamp || ''
      const tb = b.exit_time || b.entry_time || b.time || b.timestamp || ''
      return cmpTimeDesc(ta, tb)
    })
    return combined
  }, [tradeLog])

  // Closed trades for the single «Сделки» panel - DEMO + LIVE, badge per row
  const closedTradesForTable = useMemo(() => {
    return allTrades.filter(t => {
      const r = (t.reason || t.state || '').toLowerCase()
      if (r === 'open' || r === 'add' || r === 'tp1' || r === 'partial_tp') return false
      return true
    }).map(t => {
      const m = String(t.account_mode || t.mode || '').toLowerCase()
      return {
        ...t,
        account_mode: m === 'live' ? 'live' : 'demo',
        bot: t.bot || 'Daily Trend',
      }
    })
  }, [allTrades])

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


  // Sparkline data for golden-zone MetricCards (stable random 10-point trends)
  const sparkData = useMemo(() =>
    Array.from({ length: 10 }, () =>
      Array.from({ length: 10 }, () => Math.random() * 100)
    )
  , [])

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
  const liveWeek = Number(
    liveStatus?.week ?? liveStatus?.pnl_week ?? livePnl?.week ?? 0,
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
  const fmtTime = (ts) => fmtTs(ts, locale)
  const ageLabel = (ts) => {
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

  return (
    <div className="dash-root h-full flex flex-col p-4 gap-3 overflow-hidden">

      {!connected && (
        <div className="flex-shrink-0 flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--loss)]/30 bg-[var(--loss-dim)] text-2xs text-[var(--loss)]">
          <Activity size={14} />
          <span>{t('dash.offline_banner')}</span>
        </div>
      )}

      {/* === Status strip (Phase 5 UX) === */}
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

      {/* === GOLDEN ZONE - Key Metrics === */}
      <div data-tour="metrics" className="dash-metrics flex-shrink-0 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <EnhancedMetricCard
          className="metric-hide-mobile max-md:hidden"
          label={t('dash.balance')}
          value={
            <span className="inline-flex items-baseline gap-0.5 mono">
              <span title="Демо">{totalEquity ? `$${Number(totalEquity).toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '-'}</span>
              <span className="text-[var(--txt-muted)] text-[0.85em]">/</span>
              <span title="Лайф" className={liveConnected ? '' : 'text-[var(--txt-muted)]'}>
                {liveConnected && liveEquity ? `$${liveEquity.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '-'}
              </span>
            </span>
          }
          icon={Wallet}
          mono
          tip={`${t('dash.balance_tip')} · демо / лайф`}
          sparkData={sparkData[0]}
          subtitle="демо / лайф"
        />
        <EnhancedMetricCard
          label={t('dash.unrealized')}
          value={dualPnlNode(unrealizedPnl, liveUnreal)}
          changeType={unrealizedPnl >= 0 ? 'positive' : 'negative'}
          icon={Activity}
          mono
          tip={`${t('dash.unrealized_tip')} · демо / лайф`}
          sparkData={sparkData[1]}
        />
        <EnhancedMetricCard
          label={t('dash.pnl_day')}
          value={dualPnlNode(pnlDay, liveToday)}
          changeType={pnlDay >= 0 ? 'positive' : 'negative'}
          icon={pnlDay >= 0 ? TrendingUp : TrendingDown}
          mono
          tip={`${t('dash.pnl_day_tip')} · демо / лайф`}
          sparkData={sparkData[2]}
        />
        <EnhancedMetricCard
          label={t('dash.pnl_week')}
          value={dualPnlNode(pnlWeek, liveWeek)}
          changeType={pnlWeek >= 0 ? 'positive' : 'negative'}
          icon={BarChart3}
          mono
          tip={`${t('dash.pnl_week_tip')} · демо / лайф`}
          sparkData={sparkData[3]}
        />
        <EnhancedMetricCard
          label={t('dash.total_pnl')}
          value={
            <div className="flex flex-col gap-0.5">
              <span>{dualPnlNode(pnlTotal, liveTotal)}</span>
              {pnl?.before_week != null && (
                <div className="text-[0.55rem] leading-tight text-[var(--txt-muted)]">
                  до пн: {Number(pnl.before_week) >= 0 ? '+' : ''}{Number(pnl.before_week).toFixed(0)}
                  {' · '}нед: {Number(pnl.week) >= 0 ? '+' : ''}{Number(pnl.week || 0).toFixed(0)}
                  {pnl.trades_before_week != null ? ` (${pnl.trades_before_week}+${pnl.trades_week || 0})` : ''}
                </div>
              )}
            </div>
          }
          changeType={pnlTotal >= 0 ? 'positive' : 'negative'}
          icon={pnlTotal >= 0 ? ArrowUpRight : ArrowDownRight}
          mono
          tip={t('dash.total_pnl_tip')}
          sparkData={sparkData[4]}
        />
        <MetricCard
          className="metric-hide-mobile max-md:hidden"
          label={t('dash.positions_count')}
          value={<AnimatedValue>{displayPositions.length}</AnimatedValue>}
          mono
          tip={t('dash.positions_count_tip')}
          sparkData={sparkData[5]}
        />
      </div>


      <div className="dash-main-grid flex-1 grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-3 min-h-0 main-grid">

        {/* === LEFT - Positions + Trades === */}
        <div className="dash-left flex flex-col gap-3 min-h-0 overflow-hidden">

          {/* Open Positions - PAPER + LIVE + DEMO in one panel */}
          <div className="dash-positions dash-panel panel flex-1 flex flex-col min-h-0">
            <div className="panel-header">
              <Zap size={13} className="text-[var(--profit)]" />
              <span>{t('dash.open_positions')}</span>
              <span className="ml-auto flex items-center gap-2 text-[var(--txt-muted)] mono text-2xs">
                <span className="text-amber-400" title="Бумажная книга тренда — вне биржи">PAPER {paperPositions.length}</span>
                <span className="text-[var(--profit)]" title="Реальные позиции зеркала на OKX">LIVE {mirrorPositions.length}</span>
                <span className="text-[var(--txt-secondary)]" title="Демо-счёт биржи">DEMO {demoPositions.length}</span>
              </span>
            </div>
            <div className="flex items-center gap-1 px-2 pt-1 pb-0">
              {demoPositions.length > 0 && (
                <button
                  onClick={() => handleCloseAll('demo')}
                  disabled={closingAll === 'demo'}
                  className="text-[0.6rem] px-2 py-0.5 rounded bg-[var(--warn-dim)] text-[var(--warn)] hover:bg-[var(--warn)]/20 transition disabled:opacity-50"
                >
                  {closingAll === 'demo' ? '...' : 'Закрыть все DEMO'}
                </button>
              )}
            </div>
            <div className="flex-1 overflow-auto p-2 space-y-2">
              {loading ? (
                <div className="flex items-center justify-center py-12"><Loader /></div>
              ) : displayPositions.length === 0 ? (
                <EmptyState icon={Zap} text={t('dash.no_positions')} sub={t('dash.positions_hint')} />
              ) : (
                displayPositions.map((p, i) => {
                  const upl = parseFloat(p.upl || 0)
                  const hasUpl = p.upl !== '' && p.upl != null && Number.isFinite(upl)
                  const roe = parseFloat(p.uplRatio || 0) * 100
                  const rawMode = String(p.account_mode || 'demo').toLowerCase()
                  const mode = rawMode === 'paper' || rawMode === 'live' ? rawMode : 'demo'
                  const posId = `${p.instId}_${p.posSide}_${mode}`
                  const side = (p.posSide || 'long').toLowerCase()
                  const isLong = side !== 'short'
                  const pair = (p.instId || p.coin || '').replace('-USDT-SWAP', '').replace('-USD-SWAP', '')
                  const lever = p.lever ? `${p.lever}x` : ''
                  const entry = parseFloat(p.avgPx || 0)
                  const mark = parseFloat(p.markPx || 0)
                  const size = parseFloat(p.pos || 0)
                  const notional = Number(p.notional || 0)
                  const stop = parseFloat(p.stop || 0)
                  const age = ageLabel(p.entry_ts)
                  const sizeStr = size
                    ? (size >= 1 ? size.toLocaleString(undefined, { maximumFractionDigits: 3 }) : size.toPrecision(4))
                    : '-'
                  return (
                    <div
                      key={posId || i}
                      className={`pos-card ${mode === 'live' ? 'pos-live' : ''}`}
                      style={{ boxShadow: `inset 3px 0 0 ${upl >= 0 ? 'var(--profit)' : 'var(--loss)'}` }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          <span className="font-semibold text-[var(--txt)] text-sm">{pair || '-'}</span>
                          <span className={`badge ${isLong ? 'badge-long' : 'badge-short'}`}>
                            {isLong ? 'LONG' : 'SHORT'}{lever ? ` · ${lever}` : ''}
                          </span>
                          {mode === 'paper' ? (
                            <span className="badge bg-amber-500/15 text-amber-400">PAPER</span>
                          ) : mode === 'live' ? (
                            <span className="badge badge-live">LIVE</span>
                          ) : (
                            <span className="badge badge-demo">DEMO</span>
                          )}
                          {mode === 'live' && p.trend_live && (
                            <span className="badge badge-ai">TREND</span>
                          )}
                        </div>
                        <div className={`text-right mono font-bold text-sm ${upl >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                          {hasUpl ? `${upl >= 0 ? '+' : ''}${upl.toFixed(2)}` : '—'}
                          {hasUpl && (
                            <div className={`text-2xs font-medium ${roe >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                              {roe >= 0 ? '+' : ''}{roe.toFixed(2)}%
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-[var(--txt-muted)] mono">
                        <span>Размер <span className="text-[var(--txt)]">{sizeStr}</span></span>
                        {notional > 0 && (
                          <span>Объём <span className="text-[var(--txt)]">${notional.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span></span>
                        )}
                        <span>Вход <span className="text-[var(--txt)]">{entry ? `$${entry.toLocaleString(undefined, { maximumFractionDigits: 4 })}` : '-'}</span></span>
                        <span>Марка <span className="text-[var(--txt)]">{mark ? `$${mark.toLocaleString(undefined, { maximumFractionDigits: 4 })}` : '-'}</span></span>
                        {stop > 0 && (
                          <span>Стоп <span className="text-[var(--loss)]">${stop.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span></span>
                        )}
                        {age && <span className="text-[var(--txt-muted)]">{age}</span>}
                        {mode === 'demo' && !isGuest ? (
                          <button
                            type="button"
                            className="ml-auto btn btn-danger btn-sm !py-0.5 !px-2 inline-flex items-center gap-1"
                            onClick={() => handleClosePosition(p)}
                            disabled={closing === posId}
                            title={t('dash.close') || 'Закрыть'}
                          >
                            {closing === posId ? <Loader /> : <XCircle size={11} />}
                            {t('dash.close') || 'Закрыть'}
                          </button>
                        ) : (
                          <span className="ml-auto text-[0.6rem] text-[var(--txt-muted)]" title="LIVE и бумажные позиции закрывает только бот.">
                            только чтение
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {/* Trades - DEMO + LIVE; mobile shows last 3 */}
          <div className="dash-trades dash-panel panel flex-1 flex flex-col min-h-0">
            <div className="panel-header">
              <Activity size={13} className="text-accent-purple" />
              <span>{t('dash.trades')}</span>
              <span className="ml-auto flex items-center gap-2 text-[var(--txt-muted)] mono text-2xs">
                <span className="text-blue-400">DEMO {closedTradesForTable.filter(t => t.account_mode !== 'live').length}</span>
                <span className="text-[var(--profit)]">LIVE {closedTradesForTable.filter(t => t.account_mode === 'live').length}</span>
              </span>
            </div>
            <div className="flex-1 overflow-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Время</th>
                    <th>Пара</th>
                    <th>Напр.</th>
                    <th className="text-right col-hide-mobile">Вход</th>
                    <th className="text-right col-hide-mobile">Выход</th>
                    <th className="text-right">PnL</th>
                    <th className="col-hide-mobile">Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {closedTradesForTable.slice(0, 200).map((tr, i) => {
                    const pnlVal = parseFloat(tr.pnl || 0)
                    const sideRaw = String(tr.pos_side || tr.side || '').toLowerCase()
                    const sideKnown = ['long', 'short', 'buy', 'sell'].includes(sideRaw)
                    const isLong = sideRaw === 'long' || sideRaw === 'buy'
                    const pair = String(tr.symbol || tr.inst || tr.inst_id || tr.coin || '')
                      .replace(/-USDT-SWAP$/i, '').replace(/-USDT$/i, '').replace(/-SWAP$/i, '')
                    const reason = (tr.reason || tr.state || 'closed').toLowerCase()
                    const reasonLabel = (() => {
                      if (reason.startsWith('ind_exit')) return 'СИГНАЛ'
                      if (reason.includes('stop') || reason === 'sl') return 'SL'
                      if (reason.includes('trail')) return 'TRAIL'
                      if (reason.includes('take') || reason === 'tp' || reason === 'tp1' || reason === 'tp2') return 'TP'
                      if (reason === 'partial' || reason === 'partial_tp') return 'TP1'
                      if (reason === 'manual' || reason === 'manual_close') return 'ВРУЧНУЮ'
                      if (reason === 'liq' || reason.includes('liquid')) return 'ЛИКВИДАЦИЯ'
                      if (reason === 'disaster_stop') return 'DISASTER'
                      if (reason.includes('guard')) return 'GUARD'
                      if (reason === 'closed' || reason === 'close' || reason === '') return 'ЗАКРЫТА'
                      return reason.toUpperCase()
                    })()
                    const mode = String(tr.account_mode || 'demo').toLowerCase() === 'live' ? 'live' : 'demo'
                    return (
                      <tr key={`${mode}_${tr.ord_id || i}_${tr.time || i}`} className={i >= 3 ? 'row-hide-mobile' : undefined}>
                        <td className="text-2xs mono text-[var(--txt-muted)]">{fmtTime(tr.exit_time || tr.time || tr.entry_time)}</td>
                        <td className="text-[var(--txt)] font-medium whitespace-nowrap">
                          {pair || '-'}
                          {mode === 'live' ? (
                            <span className="badge badge-live ml-1">LIVE</span>
                          ) : (
                            <span className="badge badge-demo ml-1">DEMO</span>
                          )}
                        </td>
                        <td>
                          {sideKnown ? (
                            <span className={`badge ${isLong ? 'badge-long' : 'badge-short'}`}>
                              {isLong ? 'LONG' : 'SHORT'}
                            </span>
                          ) : (
                            <span className="text-2xs text-[var(--txt-muted)]">—</span>
                          )}
                        </td>
                        <td className="text-right mono text-2xs col-hide-mobile">
                          {(() => {
                            const v = Number(tr.entry_px ?? tr.entry_price ?? tr.entry ?? 0)
                            return Number.isFinite(v) && v > 0
                              ? `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                              : '—'
                          })()}
                        </td>
                        <td className="text-right mono text-2xs col-hide-mobile">
                          {(() => {
                            const v = Number(tr.exit_px ?? tr.exit_price ?? tr.exit ?? tr.avg_px ?? tr.px ?? 0)
                            return Number.isFinite(v) && v > 0
                              ? `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                              : '—'
                          })()}
                        </td>
                        <td className="text-right">
                          {tr.pnl != null ? (
                            <span className={`mono text-2xs font-bold ${pnlVal >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                              {pnlVal >= 0 ? '+' : ''}{pnlVal.toFixed(2)}
                            </span>
                          ) : '-'}
                        </td>
                        <td className="col-hide-mobile">
                          <span className={`text-2xs font-bold px-1.5 py-0.5 rounded ${pnlVal >= 0 ? 'bg-[var(--profit)]/10 text-[var(--profit)] border border-[var(--profit)]/30' : 'bg-[var(--loss)]/10 text-[var(--loss)] border border-[var(--loss)]/30'}`}>
                            {reason === 'open' ? 'ОТКРЫТА' : reasonLabel}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {closedTradesForTable.length === 0 && <EmptyState icon={ScrollText} text={t('dash.no_trades')} />}
            </div>
          </div>

        </div>

                {/* === RIGHT - Trend book + LIVE mirror === */}
        <div className="dash-right-panel flex flex-col gap-3 min-h-0 right-panel overflow-y-auto">


          <TrendDashPanel status={trendStatus} lastTrade={trendLastTrade} t={t} />

          {/* ─── LIVE Mirror Panel ─── */}
          {liveStatus?.connected && (
            <div className="panel !border-[var(--profit)]/30 !bg-[var(--profit)]/5">
              <div className="px-3 py-2 border-b border-[var(--border)] flex items-center gap-2">
                <Wifi size={13} className="text-[var(--profit)]" />
                <span className="text-xs font-bold text-[var(--txt)]">LIVE Mirror</span>
                <span className="text-2xs px-1.5 py-0.5 rounded bg-[var(--profit)]/15 text-[var(--profit)] font-semibold">ON</span>
              </div>
              <div className="p-3 space-y-2 text-2xs">
                <div className="grid grid-cols-4 gap-1.5">
                  <div className="rounded-md bg-[var(--bg)] border border-[var(--border)] p-1.5">
                    <div className="text-[var(--txt-muted)]">PnL</div>
                    <div className={`mono font-semibold ${(liveStatus?.total_pnl ?? 0) >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                      {(liveStatus?.total_pnl ?? 0) >= 0 ? '+' : ''}{Number(liveStatus?.total_pnl ?? 0).toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-md bg-[var(--bg)] border border-[var(--border)] p-1.5">
                    <div className="text-[var(--txt-muted)]">Сделок</div>
                    <div className="mono font-semibold">{liveStatus?.lifetime_trades ?? 0}</div>
                  </div>
                  <div className="rounded-md bg-[var(--bg)] border border-[var(--border)] p-1.5">
                    <div className="text-[var(--txt-muted)]">WR</div>
                    <div className="mono font-semibold">{liveStatus?.win_rate != null ? `${liveStatus.win_rate}%` : '-'}</div>
                  </div>
                  <div className="rounded-md bg-[var(--bg)] border border-[var(--border)] p-1.5">
                    <div className="text-[var(--txt-muted)]">Equity</div>
                    <div className="mono font-semibold">${Number(liveStatus?.equity ?? 0).toFixed(0)}</div>
                  </div>
                </div>
                {(liveStatus?.open_positions || []).length > 0 && (
                  <div className="space-y-1 mt-1">
                    <div className="text-2xs text-[var(--txt-muted)] font-medium">LIVE позиции</div>
                    {liveStatus.open_positions.map((p, i) => {
                      const isLong = p.side !== 'short'
                      return (
                        <div key={i} className="flex items-center justify-between gap-2 p-1.5 rounded bg-[var(--bg)]">
                          <div className="flex items-center gap-1.5">
                            <span className={`px-1 py-0.5 rounded font-bold ${isLong ? 'bg-[var(--profit-dim)] text-[var(--profit)]' : 'bg-[var(--loss-dim)] text-[var(--loss)]'}`}>{isLong ? 'L' : 'S'}</span>
                            <span className="text-[var(--txt)] font-medium">{p.coin}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="mono text-[0.6rem] text-[var(--txt-muted)]">вх {Number(p.entry_price).toFixed(4)}</span>
                            <span className="mono text-[0.6rem] text-[var(--txt-muted)]">SL {Number(p.stop_price).toFixed(4)}</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {!liveStatus?.connected && liveStatus && (
            <div className="panel border-dashed border-[var(--border)] bg-transparent">
              <div className="px-3 py-2 flex items-center gap-2">
                <WifiOff size={13} className="text-[var(--txt-muted)]" />
                <span className="text-xs text-[var(--txt-muted)]">LIVE Mirror отключён</span>
              </div>
            </div>
          )}


        </div>
      </div>
    </div>
  )
}