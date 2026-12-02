import React, { useState, useEffect, useCallback } from 'react'
import { TrendingUp, Clock, RotateCcw, ShieldCheck, ShieldAlert,
  AlertTriangle, Link, Unlink, Wifi, WifiOff
} from 'lucide-react'
import { api } from '../services/api'
import { StatusBadge, ConfirmDialog, Loader } from '../components/ui'
import { useTranslation } from '../hooks/useTranslation'

/** Daily trend portfolio + its optional LIVE mirror. Other bots are retired. */

function PerfTile({ label, value, tone = 'neutral' }) {
  const color = tone === 'profit' ? 'text-[var(--profit)]' : tone === 'loss' ? 'text-[var(--loss)]' : 'text-[var(--txt)]'
  return (
    <div className="rounded-lg bg-[var(--bg)] ring-1 ring-[var(--border)]/60 px-2.5 py-2">
      <div className="text-[0.62rem] text-[var(--txt-muted)] uppercase tracking-wide">{label}</div>
      <div className={`mono text-base font-bold mt-0.5 truncate ${color}`}>{value}</div>
    </div>
  )
}

function KV({ label, value, tone = 'default' }) {
  const color = tone === 'profit' ? 'text-[var(--profit)]' : tone === 'muted' ? 'text-[var(--txt-muted)]' : 'text-[var(--txt)]'
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[var(--txt-muted)]">{label}</span>
      <span className={`mono font-semibold ${color}`}>{value}</span>
    </div>
  )
}

/** Plain-language description of the book, shown above its card. */
function TrendHowItWorks() {
  const steps = [
    ['Вселенная', '45 ликвидных USDT-пар, дневные свечи UTC. Отдельная «полка» на монету, только лонги.'],
    ['Гейт режима', 'BTC выше 200-дневной средней — новые входы разрешены; ниже — книга только выходит из позиций.'],
    ['Вход', 'Закрытие выше максимума 40 дней (Donchian-40) → лонг по открытию следующего бара + 0.02% слиппеджа.'],
    ['Выход', 'Закрытие ниже минимума 20 дней (по открытию следующего бара) или стоп Chandelier = пик закрытий − 5×ATR(14), который проверяется внутри дня.'],
    ['Размер', 'Риск 0.32 счёта делится на 45 полок = 0.71% на сделку; notional = риск / расстояние до стопа, плечо ≤ 3×.'],
    ['Издержки', '0.08%/сторона + 0.02% слиппедж + funding 0.005%/день; в исследовании консервативно 0.16%/сторона.'],
    ['Ритм', 'Проверка раз в час, действие по закрытию дневного бара в 00:00 UTC.'],
    ['LIVE-зеркало', 'Опционально копирует входы и выходы на OKX: ≤ $50 на ордер, ≤ $250 всего, 10 входов в день, 10 монет. Каждый вход сразу страхуется reduce-only стопом; если стоп не встал — вход закрывается.'],
  ]
  return (
    <div className="panel p-4">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <TrendingUp size={16} className="text-[var(--profit)]" />
        <span className="text-sm font-bold text-[var(--txt)]">Как работает Daily Trend Portfolio</span>
        <span className="text-2xs mono text-[var(--txt-muted)]">long-only Donchian · 1D</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
        {steps.map(([k, v]) => (
          <div key={k} className="text-2xs leading-snug">
            <span className="font-semibold text-[var(--txt)]">{k}. </span>
            <span className="text-[var(--txt-muted)]">{v}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 text-[0.6rem] text-[var(--txt-muted)] leading-snug">
        Это не скальпинг и не сетка: книга держит позиции днями и неделями, не усредняет убыток и не открывает шорты.
        Бумажный результат и LIVE-зеркало расходятся по цене исполнения, стопу и комиссии — сравнивать надо форму кривой и просадку, а не PnL до цента.
      </div>
    </div>
  )
}

/** OKX LIVE connection used by the trend mirror. Places nothing by itself. */
function LiveConnectionCard({
  connected, liveStatus, loading,
  liveKey, setLiveKey, liveSecret, setLiveSecret, livePass, setLivePass,
  liveCapital, setLiveCapital, onConnect, onDisconnect, isGuest,
}) {
  const [showForm, setShowForm] = useState(false)
  if (isGuest) return null

  if (!connected) {
    return (
      <div className="panel flex flex-col border-dashed border-[var(--warn)]/40 bg-[var(--warn)]/5">
        <div className="px-4 py-3 border-b border-[var(--border)]">
          <div className="flex items-center gap-2">
            <WifiOff size={14} className="text-[var(--warn)]" />
            <span className="text-sm font-bold text-[var(--txt)]">LIVE-подключение OKX</span>
            <span className="text-2xs px-1.5 py-0.5 rounded bg-[var(--warn)]/15 text-[var(--warn)] font-semibold">OFF</span>
          </div>
          <div className="text-2xs text-[var(--txt-muted)] mt-1">Нужно trend-зеркалу для реальных ордеров</div>
        </div>
        <div className="p-4 space-y-3">
          {!showForm ? (
            <button className="btn btn-primary btn-sm w-full" onClick={() => setShowForm(true)}>
              <Link size={12} /> Подключить LIVE
            </button>
          ) : (
            <div className="space-y-2">
              <input type="text" placeholder="API Key" value={liveKey}
                onChange={e => setLiveKey(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs mono"
              />
              <input type="password" placeholder="Secret Key" value={liveSecret}
                onChange={e => setLiveSecret(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs mono"
              />
              <input type="password" placeholder="Passphrase" value={livePass}
                onChange={e => setLivePass(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs mono"
              />
              <input type="number" min="10" step="1" placeholder="Лимит LIVE, USDT (мин. 10)"
                value={liveCapital}
                onChange={e => setLiveCapital(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs mono"
              />
              <div className="text-2xs text-[var(--txt-muted)]">Сумма, которую разрешено использовать на LIVE, а не весь счёт</div>
              <div className="flex gap-1.5">
                <button className="btn btn-ghost btn-sm flex-1" onClick={() => { setShowForm(false); setLiveKey(''); setLiveSecret(''); setLivePass(''); setLiveCapital('') }}>
                  Отмена
                </button>
                <button className="btn btn-primary btn-sm flex-1"
                  onClick={onConnect} disabled={loading || !liveKey || !liveSecret || !livePass || !(Number(liveCapital) >= 10)}>
                  {loading ? <Loader /> : <><Link size={11} /> Подключить</>}
                </button>
              </div>
              <div className="flex items-start gap-1.5 mt-1">
                <AlertTriangle size={11} className="text-[var(--warn)] flex-shrink-0 mt-0.5" />
                <span className="text-2xs text-[var(--txt-muted)] leading-snug">
                  Ключ нужен с правами Read + Trade, без Withdrawal. Подключение само по себе не торгует:
                  ордера отправляет только trend-зеркало после армирования.
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="panel flex flex-col border-[var(--profit)]/30 bg-[var(--profit)]/5">
      <div className="px-4 py-3 border-b border-[var(--border)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wifi size={14} className="text-[var(--profit)]" />
            <span className="text-sm font-bold text-[var(--txt)]">LIVE-подключение OKX</span>
            <span className="text-2xs px-1.5 py-0.5 rounded bg-[var(--profit)]/15 text-[var(--profit)] font-semibold">ON</span>
          </div>
          <button className="btn btn-ghost btn-sm text-[var(--loss)]" onClick={onDisconnect} disabled={loading}>
            {loading ? <Loader /> : <><Unlink size={11} /> Отключить</>}
          </button>
        </div>
      </div>
      <div className="p-4 space-y-2 text-2xs">
        <KV label="Ключ Read" value={liveStatus?.key_read ? 'есть' : 'нет'} tone={liveStatus?.key_read ? 'profit' : 'loss'} />
        <KV label="Ключ Trade" value={liveStatus?.key_trade ? 'есть' : 'нет'} tone={liveStatus?.key_trade ? 'profit' : 'loss'} />
        <KV label="Права" value={liveStatus?.key_perm || '—'} />
        <KV label="Лимит LIVE" value={`$${Number(liveStatus?.capital || 0).toFixed(0)}`} />
        <div className="text-[0.6rem] text-[var(--txt-muted)] leading-snug pt-1">
          Ключи хранятся в БД и используются только для ордеров trend-зеркала. Отключение снимает доступ,
          открытые позиции при этом остаются под стопом на бирже.
        </div>
      </div>
    </div>
  )
}

function TrendPortfolioCard({ status, positions = [], trades = [], onRunCycle, onMirrorArm, onMirrorDisarm, mirrorBusy, loading, isGuest, t }) {
  if (!status) return null
  const configRejected = !!status.reason
  const enabled = status.enabled !== false && !configRejected
  const running = !!status.running
  const eq = Number(status.equity ?? status.start_equity ?? 0)
  const start = Number(status.start_equity ?? 0)
  const retPct = status.return_pct != null ? Number(status.return_pct) : (start ? (eq / start - 1) * 100 : 0)
  const pnl = Number(status.realized_pnl ?? (eq - start))
  const tradeCount = status.trades ?? 0
  const wr = status.win_rate_pct
  const riskPct = status.risk_per_trade_pct
  const gate = status.regime_symbol ? `${status.regime_symbol} · ${status.regime_ma}d` : 'выкл'
  const venue = status.source === 'binance_vision'
    ? 'Binance Vision · UTC'
    : status.source === 'binance' ? 'Binance · UTC' : 'OKX · UTC+8'
  const fallback = status.sources_used
    ? Object.entries(status.sources_used).find(([v]) => v !== status.source)
    : null
  const lastBar = status.last_bar_ts ? new Date(Number(status.last_bar_ts)).toLocaleDateString() : '—'
  const lastErr = status.last_error

  return (
    <div className="panel !overflow-visible flex flex-col transition-colors hover:border-[var(--border-hover)]">
      <div className="relative px-4 py-3.5 border-b border-[var(--border)] bg-gradient-to-br from-[var(--profit-dim)] via-transparent to-transparent rounded-t-[var(--radius-lg)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[var(--bg)]/70 ring-1 ring-[var(--border)] flex items-center justify-center shadow-sm">
              <TrendingUp size={22} className="text-[var(--profit)]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-base font-bold text-[var(--txt)]">Daily Trend Portfolio</span>
                <span className="text-[0.6rem] font-bold mono px-1.5 py-0.5 rounded-md bg-[var(--info)]/15 text-[var(--info)]">1D</span>
                <span className="text-[0.6rem] font-bold mono px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-400">PAPER</span>
              </div>
              <div className="text-2xs text-[var(--txt-muted)] mono">trend_portfolio · long-only Donchian</div>
            </div>
          </div>
          <StatusBadge
            mode={running ? 'live' : 'stopped'}
            label={configRejected ? 'ошибка конфига' : !enabled ? 'выключен' : running ? t('bots.status_running') : t('bots.status_stopped')}
          />
        </div>
      </div>

      <div className="p-4 space-y-4 flex flex-col flex-1">
        {configRejected && (
          <div className="flex items-center gap-2 text-2xs text-[var(--loss)]">
            <AlertTriangle size={12} />
            <span>Конфиг отклонён: {status.reason}</span>
          </div>
        )}

        {!configRejected && !enabled && (
          <div className="text-2xs text-[var(--txt-muted)] leading-snug p-2 rounded-lg bg-[var(--bg)] ring-1 ring-[var(--border)]/60">
            Модуль выключен (<span className="mono">TREND_PORTFOLIO_ENABLE=0</span>). Кнопки старта здесь нет — бот запускается только переменной окружения на сервере, чтобы его нельзя было включить случайно.
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-2xs font-semibold text-[var(--txt-muted)] uppercase tracking-wider">Бумажный результат</span>
            {running && (
              <div className="flex items-center gap-1.5 text-2xs text-[var(--txt-muted)]">
                <Clock size={11} /><span>бары до {lastBar}</span>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <PerfTile label="Капитал" value={`$${eq.toFixed(2)}`} tone={pnl >= 0 ? 'profit' : 'loss'} />
            <PerfTile label="Доход" value={`${retPct >= 0 ? '+' : ''}${retPct.toFixed(2)}%`} tone={retPct >= 0 ? 'profit' : 'loss'} />
            <PerfTile label="Сделок" value={tradeCount} />
            <PerfTile label="Win rate" value={wr != null ? `${wr}%` : '—'} />
          </div>
          {running && status.live_since > 0 && (
            <div className="flex items-center justify-between gap-2 mt-2 text-2xs text-[var(--txt-muted)]">
              <span>Форвард с {new Date(Number(status.live_since)).toLocaleDateString()}</span>
              <span className={`mono font-semibold ${Number(status.forward_return_pct) >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                {status.forward_days} дн · {Number(status.forward_return_pct) >= 0 ? '+' : ''}{status.forward_return_pct}%
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
          <KV label="Вселенная" value={status.stale_coins ? `${(status.universe_size ?? 0) - status.stale_coins} из ${status.universe_size}` : `${status.universe_size ?? '—'} монет`} />
          <KV label="Риск/сделку" value={riskPct != null ? `${Number(riskPct).toFixed(2)}%` : '—'} />
          <KV label="Вход / выход" value={`${status.entry_lookback}/${status.exit_lookback} дн`} />
          <KV label="Трейл" value={`${status.chandelier_mult}×ATR`} />
          <KV label="Гейт режима" value={gate} tone={status.regime_symbol ? 'profit' : 'muted'} />
          <KV label="Позиций" value={positions.length} />
          <KV
            label="Данные"
            value={venue}
            tone={status.source !== 'okx' ? 'profit' : 'muted'}
          />
          <KV
            label="Фолбэк"
            value={fallback ? `${fallback[0]} · ${fallback[1]}` : '—'}
            tone={fallback ? 'loss' : 'muted'}
          />
        </div>

        {status.mirror && status.mirror.mode !== 'off' && (
          <div className="rounded-lg bg-[var(--bg)] ring-1 ring-[var(--border)]/60 p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-2xs">
              <span className="font-semibold text-[var(--txt-muted)] uppercase tracking-wider">
                Зеркало · {status.mirror.mode}
              </span>
              <span className={`mono ${status.mirror.mode === 'live' ? (status.mirror.live_enabled ? 'text-[var(--loss)] font-bold' : 'text-amber-400') : 'text-[var(--info)]'}`}>
                {status.mirror.mode === 'live'
                  ? (status.mirror.live_enabled ? 'РЕАЛЬНЫЕ ОРДЕРА' : 'live не армирован')
                  : 'ордера не отправляются'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              <KV
                label="OKX-инструменты"
                value={`${status.mirror.instruments ?? 0} из ${status.mirror.universe ?? 0}`}
                tone={(status.mirror.instruments ?? 0) < (status.mirror.universe ?? 0) ? 'loss' : 'profit'}
              />
              <KV label="Планов" value={`${status.mirror.opens ?? 0} откр · ${status.mirror.closes ?? 0} закр`} />
              <KV
                label="Пропусков"
                value={status.mirror.skips ?? 0}
                tone={status.mirror.skips ? 'loss' : 'muted'}
              />
              <KV label="Зеркальный notional" value={`$${Number(status.mirror.open_notional || 0).toFixed(0)}`} />
            </div>
            {status.mirror.mode === 'live' && (
              <div className="text-[0.6rem] mono text-[var(--txt-muted)]">
                монеты: {(status.mirror.coins || []).join(', ') || '—'} · ордеров сегодня{' '}
                {status.mirror.orders_today ?? 0}/{status.mirror.daily_cap ?? 0}
                {status.mirror.client_ready ? ' · клиент готов' : ' · клиент ещё не проверялся'}
              </div>
            )}
            {status.mirror.mode === 'live' && !isGuest && (
              <div className="pt-0.5">
                {status.mirror.live_enabled ? (
                  <button
                    className="btn btn-ghost btn-sm w-full text-[var(--loss)]"
                    onClick={onMirrorDisarm}
                    disabled={mirrorBusy}
                  >
                    {mirrorBusy ? <Loader /> : <><ShieldCheck size={11} /> Снять арминг live</>}
                  </button>
                ) : (
                  <button
                    className="btn btn-ghost btn-sm w-full text-[var(--loss)]"
                    onClick={onMirrorArm}
                    disabled={mirrorBusy}
                    title={status.mirror.client_ready ? 'Отправит реальные ордера после подтверждения' : 'LIVE-клиент ещё не проверялся — арминг это не блокирует, входы без клиента отклоняются'}
                  >
                    {mirrorBusy ? <Loader /> : <><ShieldAlert size={11} /> Армировать live</>}
                  </button>
                )}
              </div>
            )}
            {status.mirror.orders?.[0] && (
              <div className="text-[0.6rem] mono text-[var(--txt-muted)] truncate">
                последний план: {status.mirror.orders[0].kind} {status.mirror.orders[0].coin} ·{' '}
                {status.mirror.orders[0].inst_id} · {status.mirror.orders[0].side}{' '}
                {status.mirror.orders[0].sz} · ${status.mirror.orders[0].notional}
              </div>
            )}
          </div>
        )}

        {positions.length > 0 && (
          <div className="space-y-1">
            <div className="text-2xs text-[var(--txt-muted)] font-medium">Открытые позиции (бумага)</div>
            {positions.map((p, i) => {
              const upnl = Number(p.unrealized || 0)
              const isLong = p.side !== -1 && p.side !== 'short'
              return (
                <div key={`${p.coin}-${i}`} className="flex items-center justify-between gap-2 text-2xs p-1.5 rounded bg-[var(--bg)]">
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className={`px-1 py-0.5 rounded font-bold ${isLong ? 'bg-[var(--profit-dim)] text-[var(--profit)]' : 'bg-[var(--loss-dim)] text-[var(--loss)]'}`}>{isLong ? 'L' : 'S'}</span>
                    <span className="text-[var(--txt)] font-medium">{p.coin}</span>
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    {p.entry != null && <span className="mono text-[0.6rem] text-[var(--txt-muted)]">вх {Number(p.entry).toPrecision(5)}</span>}
                    {p.stop != null && <span className="mono text-[0.6rem] text-[var(--txt-muted)]">стоп {Number(p.stop).toPrecision(5)}</span>}
                    <span className={`mono font-semibold flex-shrink-0 ${upnl >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                      {upnl >= 0 ? '+' : ''}{upnl.toFixed(2)}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {trades.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-2xs text-[var(--txt-muted)] font-medium">Последние сделки</span>
              <span className="text-[0.6rem] text-[var(--txt-muted)] mono">{trades.length} из {tradeCount}</span>
            </div>
            <div className="max-h-52 overflow-y-auto space-y-1 pr-0.5">
              {trades.map((tr, i) => {
                const p = Number(tr.pnl || 0)
                const pct = Number(tr.pnl_pct || 0)
                const isLong = tr.side !== -1 && tr.side !== 'short'
                const exitD = tr.exit_ts ? new Date(Number(tr.exit_ts)).toLocaleDateString() : '—'
                const reason = tr.reason === 'stop' ? 'стоп' : tr.reason === 'trail' ? 'трейл' : tr.reason || ''
                return (
                  <div
                    key={`${tr.coin}-${tr.exit_ts}-${i}`}
                    className="flex items-center justify-between gap-2 text-2xs p-1.5 rounded bg-[var(--bg)] border border-[var(--border)]/50"
                    title={`${tr.entry} → ${tr.exit}${tr.r_multiple != null ? ` · ${tr.r_multiple}R` : ''}`}
                  >
                    <div className="flex items-center gap-1.5 flex-shrink-0 min-w-0">
                      <span className={`px-1 py-0.5 rounded font-bold ${isLong ? 'bg-[var(--profit-dim)] text-[var(--profit)]' : 'bg-[var(--loss-dim)] text-[var(--loss)]'}`}>{isLong ? 'L' : 'S'}</span>
                      <span className="text-[var(--txt)] font-medium">{tr.coin}</span>
                      <span className="mono text-[0.6rem] text-[var(--txt-muted)] truncate">{reason}</span>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="mono text-[0.6rem] text-[var(--txt-muted)]">{exitD}</span>
                      <span className={`mono font-semibold ${p >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                        {p >= 0 ? '+' : ''}{p.toFixed(2)}
                      </span>
                      <span className={`mono text-[0.6rem] w-10 text-right ${pct >= 0 ? 'text-[var(--profit)]' : 'text-[var(--loss)]'}`}>
                        {pct >= 0 ? '+' : ''}{pct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {lastErr && (
          <div className="flex items-start gap-2 text-[0.6rem] text-[var(--warn)]">
            <AlertTriangle size={11} className="mt-px flex-shrink-0" />
            <span className="break-words">Последняя ошибка цикла: {lastErr}</span>
          </div>
        )}

        {status.data_note && (
          <div className="flex items-start gap-2 text-[0.6rem] text-[var(--warn)]">
            <AlertTriangle size={11} className="mt-px flex-shrink-0" />
            <span className="break-words">{status.data_note}</span>
          </div>
        )}

        <div className="text-[0.6rem] text-[var(--txt-muted)] leading-snug">
          Бумажный портфель на публичных дневных свечах, ордера не выставляются. Гейт BTC200 + риск 0.32 → бэктест ≈ +29.7% CAGR при просадке ≈ 31% (mark-to-market, 0.16%/сторона, 7.9 лет).
        </div>

        {!isGuest && enabled && (
          <div className="flex gap-1.5 pt-1 mt-auto">
            <button className="btn btn-ghost btn-sm flex-1" onClick={onRunCycle} disabled={loading}>
              {loading ? <Loader /> : <><RotateCcw size={12} /> Прогнать цикл</>}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default function BotsPage({ connected, isGuest, isAdmin }) {
  const { t } = useTranslation()
  const [liveStatus, setLiveStatus] = useState(null)
  const [liveLoading, setLiveLoading] = useState(false)
  const [liveKey, setLiveKey] = useState('')
  const [liveCapital, setLiveCapital] = useState('')
  const [liveSecret, setLiveSecret] = useState('')
  const [livePass, setLivePass] = useState('')
  const [trendStatus, setTrendStatus] = useState(null)
  const [trendPositions, setTrendPositions] = useState([])
  const [trendTrades, setTrendTrades] = useState([])
  const [trendLoading, setTrendLoading] = useState(false)
  const [trendMirrorBusy, setTrendMirrorBusy] = useState(false)
  const [confirmMirrorArm, setConfirmMirrorArm] = useState(false)

  const refreshStatus = useCallback(async () => {
    // Only the trend book and the LIVE connection: other bots are retired.
    const [ls, tr, trp, trt] = await Promise.all([
      api.liveStatus().catch(() => null),
      isAdmin ? api.trendStatus().catch(() => null) : Promise.resolve(null),
      isAdmin ? api.trendPositions().catch(() => null) : Promise.resolve(null),
      isAdmin ? api.trendTrades(20).catch(() => null) : Promise.resolve(null),
    ])
    if (ls) setLiveStatus(ls)
    if (tr) setTrendStatus(tr)
    if (trp) setTrendPositions(trp.positions || [])
    if (trt) setTrendTrades(trt.trades || [])
  }, [isAdmin])

  useEffect(() => {
    refreshStatus()
    // Daily book + hourly cycle: 60s is enough and keeps the API quiet.
    const id = setInterval(refreshStatus, 60000)
    return () => clearInterval(id)
  }, [connected, refreshStatus])

  const trendCycle = async () => {
    setTrendLoading(true)
    try {
      await api.trendCycle()
      await refreshStatus()
    } catch (e) { alert(e?.message || String(e)) }
    setTrendLoading(false)
  }

  const trendMirrorToggle = async (enable) => {
    setTrendMirrorBusy(true)
    try {
      const r = enable ? await api.trendMirrorEnable() : await api.trendMirrorDisable()
      if (r && r.ok === false) alert(r.reason || 'не удалось изменить арминг зеркала')
      await refreshStatus()
    } catch (e) { alert(e?.message || String(e)) }
    setTrendMirrorBusy(false)
    setConfirmMirrorArm(false)
  }

  const liveConnect = async () => {
    const cap = Number(liveCapital)
    if (!(cap >= 10)) {
      alert('Укажите лимит LIVE (мин. $10)')
      return
    }
    if (!liveKey?.trim() || !liveSecret?.trim() || !livePass?.trim()) {
      alert('Заполните API Key, Secret и Passphrase')
      return
    }
    setLiveLoading(true)
    try {
      const res = await api.liveConnect({
        key: liveKey.trim(),
        secret: liveSecret.trim(),
        passphrase: livePass.trim(),
        confirm: 'LIVE',
        capital: cap,
      })
      setLiveKey(''); setLiveSecret(''); setLivePass(''); setLiveCapital('')
      // Optimistic UI — status may lag one poll
      setLiveStatus((prev) => ({
        ...(prev || {}),
        connected: true,
        enabled: true,
        capital: res?.capital ?? cap,
        equity: res?.equity ?? (prev?.equity || 0),
      }))
      await refreshStatus()
    } catch (e) {
      alert(e?.message || String(e) || 'Не удалось подключить LIVE')
    } finally {
      setLiveLoading(false)
    }
  }

  const liveDisconnect = async () => {
    setLiveLoading(true)
    try {
      await api.liveDisconnect()
      setLiveStatus({ connected: false, enabled: false })
      await refreshStatus()
    } catch (e) { alert(e?.message || String(e)) }
    setLiveLoading(false)
  }

  return (
    <div className="h-full flex flex-col p-4 gap-4 overflow-auto">
      <div className="flex items-center justify-between flex-shrink-0">
        <div>
          <h2 className="text-lg font-bold text-[var(--txt)]">{t('bots.title')}</h2>
          <p className="text-xs text-[var(--txt-muted)]">{t('bots.subtitle')}</p>
        </div>
      </div>

      <TrendHowItWorks />

      {!isAdmin ? (
        <div className="panel p-4 text-xs text-[var(--txt-muted)]">
          Карточка бота доступна только владельцу.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3 items-start">
          <div className="xl:col-span-2">
            <TrendPortfolioCard
              status={trendStatus}
              positions={trendPositions}
              trades={trendTrades}
              onRunCycle={trendCycle}
              onMirrorArm={() => setConfirmMirrorArm(true)}
              onMirrorDisarm={() => trendMirrorToggle(false)}
              mirrorBusy={trendMirrorBusy}
              loading={trendLoading}
              isGuest={isGuest}
              t={t}
            />
          </div>
          <LiveConnectionCard
            connected={!!liveStatus?.connected && liveStatus?.enabled !== false}
            liveStatus={liveStatus}
            loading={liveLoading}
            liveKey={liveKey} setLiveKey={setLiveKey}
            liveSecret={liveSecret} setLiveSecret={setLiveSecret}
            livePass={livePass} setLivePass={setLivePass}
            liveCapital={liveCapital} setLiveCapital={setLiveCapital}
            onConnect={liveConnect}
            onDisconnect={liveDisconnect}
            isGuest={isGuest}
          />
        </div>
      )}

      <ConfirmDialog
        open={confirmMirrorArm}
        onClose={() => setConfirmMirrorArm(false)}
        onConfirm={() => trendMirrorToggle(true)}
        title="Армировать trend-зеркало?"
        text={`После подтверждения бот начнёт отправлять РЕАЛЬНЫЕ market-ордера на OKX по монетам ${(trendStatus?.mirror?.coins || []).join(', ') || '—'}. Каждый вход ограничен $${Number(trendStatus?.mirror?.max_notional || 0).toFixed(0)}, всего не более $${Number(trendStatus?.mirror?.max_total_notional || 0).toFixed(0)}, и страхуется reduce-only стопом. Снять арминг можно той же кнопкой.`}
        danger
        confirmText="Армировать live"
      />
    </div>
  )
}
