import { useDeferredValue, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Check, ChevronRight, LineChart, Pencil, Plus, RefreshCw, Repeat, Search, Trash2, X } from 'lucide-react'
import { cleanUnits, fundTotals, fundType, fundValue, parseDecimal, planLabel, searchFunds, tidyNav, type FundIndex, type FundListing, type MutualFund } from '../funds'
import { cachedIndex, getFundIndex } from '../navService'
import { shortDate } from '../analytics'
import { EmptyState, Sheet, ShareList, newId, useFmt } from '../ui'
import { AmountInput, Err } from './Forms'
import { SipCard, sipStatus } from './Sips'
import { amountFor, monthKey, nextInstalment, sipPending, type Sip, type SipRun } from '../sip'
import { marketTotals, othersTotal, type Holding, type HoldingType, type OtherAsset, type Trade } from '../stocks'
import { OthersCard } from './Stocks'

const TYPE_ORDER = ['Equity', 'Debt', 'Hybrid', 'Index & ETF', 'Fund of funds', 'Solution oriented', 'Other']
const TYPE_COLORS = ['#0a7a55', '#3d6cc4', '#e0782f', '#7a58cc', '#13a39b', '#c49412', '#9aa39c']
const typeColor = (t: string) => TYPE_COLORS[Math.max(0, TYPE_ORDER.indexOf(t))]

const pct = (part: number, whole: number) => whole > 0 ? `${part >= 0 ? '+' : '−'}${Math.abs(part / whole * 100).toFixed(2)}%` : ''
const longDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const ago = (ms: number) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
const unitsText = (u: string) => { const [w, f] = u.split('.'); return `${Number(w).toLocaleString('en-IN')}${f ? `.${f}` : ''}` }

function Signed({ value, base, hideZero = false }: { value: number; base?: number; hideZero?: boolean }) {
  const fmt = useFmt()
  if (hideZero && value === 0) return null
  return <span className={value > 0 ? 'in' : value < 0 ? 'neg' : 'muted'}>{value > 0 ? '+' : value < 0 ? '−' : ''}{fmt(Math.abs(value))}{base !== undefined && base > 0 && ` · ${pct(value, base)}`}</span>
}

export interface OthersProps {
  holdings: Holding[]; trades: Trade[]; others: OtherAsset[]; legacyOther: number; refreshing: boolean; checkedAt: number | null; priceNote: string
  onRefresh: () => void; onAddHolding: (t: HoldingType) => void; onOpenHolding: (h: Holding) => void; onAddOther: () => void; onOpenOther: (o: OtherAsset) => void
}
export function InvestmentsPage({ funds, sips, sipRuns, today, refreshing, checkedAt, priceNote, onRefresh, onAddFund, onEditFund, onAddSip, onEditSip, onOpenRun, onConfirmSips, onEditInvested, ask, market }: {
  funds: MutualFund[]; sips: Sip[]; sipRuns: SipRun[]; today: string; refreshing: boolean; checkedAt: number | null; priceNote: string
  onRefresh: () => void; onAddFund: () => void; onEditFund: (f: MutualFund) => void
  onAddSip: () => void; onEditSip: (s: Sip) => void; onOpenRun: (r: SipRun) => void; onConfirmSips: () => void; onEditInvested: () => void; ask: boolean; market: OthersProps
}) {
  const fmt = useFmt()
  const t = useMemo(() => fundTotals(funds), [funds])
  const rows = useMemo(() => funds.map(f => ({ f, value: fundValue(f.units, f.nav) })).sort((a, b) => b.value - a.value), [funds])
  const split = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows) { const k = fundType(r.f.category); m.set(k, (m.get(k) ?? 0) + r.value) }
    return [...m].sort((a, b) => b[1] - a[1]).map(([k, amount]) => ({ key: k, name: k, amount, share: t.value ? amount / t.value : 0 }))
  }, [rows, t.value])
  const pending = sipPending(sipRuns)
  const other = marketTotals(market.holdings).value + othersTotal(market.others) + market.legacyOther
  const total = t.value + pending + other
  const sipByFund = new Map(sips.map(s => [s.fundId, s]))

  return <div className="stack">
    <section className="card invest-hero">
      <span className="muted small">Total investments</span>
      <strong className="invest-total">{fmt(total)}</strong>
      <div className="invest-split">
        <div><span><i className="dot" style={{ background: '#0a7a55' }} />Mutual funds</span><b>{fmt(t.value + pending)}</b></div>
        <div><span><i className="dot" style={{ background: '#3d6cc4' }} />Others</span><b>{fmt(other)}</b></div>
      </div>
      <p className="hint">Both are added to your net worth.</p>
    </section>

    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Mutual funds{funds.length > 0 && <span className="count">{funds.length}</span>}</h2>
        <div className="head-actions">
          {funds.length > 0 && <button className={`icon-button ${refreshing ? 'spin' : ''}`} onClick={onRefresh} disabled={refreshing} aria-label="Refresh NAVs" title="Refresh NAVs"><RefreshCw size={17} /></button>}
          <button className="btn soft small" onClick={onAddFund}><Plus size={16} />Add fund</button>
        </div>
      </div>

      {funds.length === 0
        ? <EmptyState icon={<LineChart size={22} />} title="Add your mutual funds" copy="Search by name or initials (like “ppfc”) and enter your units from Dhan. Values update every day." action="Add a fund" onAction={onAddFund} />
        : <>
          <p className="nav-status" aria-live="polite">
            {refreshing ? 'Updating NAVs…' : <>NAV as of <b>{t.navDate ? shortDate(t.navDate) : '—'}</b>{checkedAt && <> · checked {ago(checkedAt)}</>}</>}
            {priceNote && !refreshing && <span className="warn-line">{priceNote}</span>}
            {pending > 0 && <span className="block-line">Includes {fmt(pending)} of SIP money waiting for its NAV, counted at cost until the units arrive.</span>}
          </p>
          <div className="kpis">
            <div className="kpi"><span className="kpi-label">Current value</span><span className="kpi-value">{fmt(t.value)}</span></div>
            <button type="button" className="kpi kpi-tap" onClick={onEditInvested} aria-label="Enter amounts invested"><span className="kpi-label">Invested <Pencil size={13} /></span><span className="kpi-value">{t.withInvested ? fmt(t.invested) : '—'}</span><small>{t.withInvested === 0 ? 'Tap to add from Dhan' : t.withInvested < funds.length ? `for ${t.withInvested} of ${funds.length} funds · tap to add` : 'Tap to edit'}</small></button>
            <button type="button" className="kpi kpi-tap" onClick={onEditInvested} aria-label="Returns: enter amounts invested"><span className="kpi-label">Total returns</span><span className="kpi-value">{t.withInvested ? <Signed value={t.gain} /> : '—'}</span><small>{t.withInvested ? (t.invested > 0 ? `${pct(t.gain, t.invested)} on invested` : '') : 'Add amounts invested to see returns'}</small></button>
            <div className="kpi"><span className="kpi-label">1-day change</span><span className="kpi-value">{t.withDayChange ? <Signed value={t.dayChange} /> : '—'}</span><small>{t.withDayChange ? `${pct(t.dayChange, t.dayBase)}${t.withDayChange < funds.length ? ` · ${t.withDayChange} of ${funds.length} funds` : ''}` : 'Shows after the next NAV update'}</small></div>
          </div>

          <div className="fund-list">
            {rows.map(({ f, value }) => {
              const gain = f.invested !== undefined ? value - f.invested : null
              const behind = t.navDate ? daysBetween(f.navDate, t.navDate) : 0
              return <div className="row" key={f.id}>
                <button className="row-main" onClick={() => onEditFund(f)} aria-label={`Edit ${f.name}`}>
                  <span className="row-text">
                    <b>{f.name}</b>
                    {(planLabel(f) || sipByFund.get(f.id)) && <small>{planLabel(f)}{(() => { const s = sipByFund.get(f.id); if (!s) return null; const st = sipStatus(s, today); const n = nextInstalment(s, today); return <span className="tag live">SIP {fmt(amountFor(s, n?.month ?? monthKey(today)))}{st ? ` · ${st.toLowerCase()}` : ''}</span> })()}</small>}
                    <small>{unitsText(f.units)} units · NAV ₹{tidyNav(f.nav)}{behind > 3 && <span className="warn-text"> · from {longDate(f.navDate)}</span>}</small>
                  </span>
                  <span className="fund-figs"><span className="money">{fmt(value)}</span>{gain !== null ? <small><Signed value={gain} base={f.invested} /></small> : <small className="muted">Add invested amount</small>}</span>
                  <ChevronRight size={17} className="row-chevron" />
                </button>
              </div>
            })}
          </div>

          {split.length > 1 && <div className="fund-split"><h3 className="sub-title">Split by type</h3><ShareList items={split} color={typeColor} /></div>}
          <p className="hint">Value = units × latest NAV (updated every evening). SIPs add units on their own; tap a fund to fix its units any time.</p>
        </>}
    </section>

    <SipCard sips={sips} funds={funds} runs={sipRuns} today={today} ask={ask} onAdd={onAddSip} onOpen={onEditSip} onOpenRun={onOpenRun} onConfirm={onConfirmSips} />

    <OthersCard holdings={market.holdings} trades={market.trades} others={market.others} refreshing={market.refreshing} checkedAt={market.checkedAt} priceNote={market.priceNote} onRefresh={market.onRefresh} onAddHolding={market.onAddHolding} onOpenHolding={market.onOpenHolding} onAddOther={market.onAddOther} onOpenOther={market.onOpenOther} />
  </div>
}

/** Amount invested for every fund at once, with live returns, so you can copy them from Dhan in one go. */
export function InvestedSheet({ funds, onSave, onClose }: { funds: MutualFund[]; onSave: (amounts: Record<string, number | undefined>) => Promise<void>; onClose: () => void }) {
  const fmt = useFmt()
  const sorted = useMemo(() => [...funds].sort((a, b) => fundValue(b.units, b.nav) - fundValue(a.units, a.nav)), [funds])
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(funds.map(f => [f.id, f.invested !== undefined ? (f.invested / 100).toFixed(2).replace(/\.00$/, '') : ''])))
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const parsed = Object.fromEntries(sorted.map(f => { const v = text[f.id].replace(/[,\s]/g, ''); return [f.id, v === '' ? undefined : parseDecimal(v, 2)] })) as Record<string, bigint | null | undefined>
  const bad = sorted.filter(f => parsed[f.id] === null)
  let invested = 0, value = 0, counted = 0
  for (const f of sorted) { const p = parsed[f.id]; if (typeof p === 'bigint') { invested += Number(p); value += fundValue(f.units, f.nav); counted++ } }
  const gain = value - invested
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (bad.length) { setErr(`Check the amount for ${bad[0].name}: rupees with up to 2 decimals.`); return }
    setSaving(true); setErr('')
    try { await onSave(Object.fromEntries(sorted.map(f => { const p = parsed[f.id]; return [f.id, typeof p === 'bigint' ? Number(p) : undefined] }))) } catch (x) { setErr(x instanceof Error ? x.message : 'Couldn’t save.') } finally { setSaving(false) }
  }
  return <Sheet title="Amount invested" onClose={onClose} footer={<button type="submit" form="invested-form" className="btn primary grow" disabled={saving}><Check size={17} />Save amounts</button>}>
    <form id="invested-form" className="form" onSubmit={submit} noValidate>
      <p className="hint lead">Copy each fund’s “Invested” figure from Dhan. Leave a fund empty to skip it.</p>
      {sorted.map(f => {
        const p = parsed[f.id], v = fundValue(f.units, f.nav), g = typeof p === 'bigint' ? v - Number(p) : null
        return <div className="invested-row" key={f.id}>
          <div className="invested-name"><b>{f.name}</b><small>{planLabel(f) ? `${planLabel(f)} · ` : ''}Value {fmt(v)}</small></div>
          <span className="amount-box small"><span aria-hidden>₹</span><input inputMode="decimal" value={text[f.id]} onChange={e => setText(t => ({ ...t, [f.id]: e.target.value }))} placeholder="Invested" aria-label={`Amount invested in ${f.name}`} /></span>
          <small className="invested-gain">{p === null ? <span className="neg">Check this amount</span> : g !== null ? <Signed value={g} base={Number(p)} /> : <span className="muted">Not tracked</span>}</small>
        </div>
      })}
      <div className="fund-preview">
        <div><span>Invested{counted < sorted.length ? ` (${counted} of ${sorted.length})` : ''}</span><b>{fmt(invested)}</b></div>
        <div><span>Total returns</span><b>{counted ? <Signed value={gain} /> : '—'}</b>{counted > 0 && invested > 0 && <small>{pct(gain, invested)}</small>}</div>
      </div>
      <Err text={err} />
    </form>
  </Sheet>
}

/** Add or edit a fund: find it by name or initials, then enter units and amount invested. */
export function FundForm({ initial, held, sip, onSip, onSave, onDelete, onClose }: { initial?: MutualFund; held: MutualFund[]; sip?: Sip; onSip?: () => void; onSave: (f: MutualFund) => Promise<void>; onDelete?: (id: string) => Promise<void>; onClose: () => void }) {
  const fmt = useFmt()
  const fromFund = (f: MutualFund): FundListing => ({ code: f.schemeCode, name: f.name, plan: f.plan ?? '', option: f.option ?? '', nav: f.nav, date: f.navDate, house: f.house ?? '', category: f.category ?? '', structure: '' })
  const [picked, setPicked] = useState<FundListing | null>(initial ? fromFund(initial) : null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<FundIndex | null>(() => cachedIndex()?.index ?? null)
  const [loadErr, setLoadErr] = useState('')
  const [units, setUnits] = useState(initial?.units ?? '')
  const [invested, setInvested] = useState(initial?.invested !== undefined ? (initial.invested / 100).toFixed(2).replace(/\.00$/, '') : '')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const deferred = useDeferredValue(query)

  useEffect(() => {
    let live = true
    setLoadErr('')
    getFundIndex().then(r => { if (live) setIndex(r.index) }).catch(e => { if (live) setLoadErr(e instanceof Error ? e.message : 'The fund list didn’t load.') })
    return () => { live = false }
  }, [])

  const heldCodes = useMemo(() => new Set(held.filter(h => h.id !== initial?.id).map(h => h.schemeCode)), [held, initial])
  const results = useMemo(() => index ? searchFunds(index, deferred, 40) : [], [index, deferred])
  // Prefer the freshest listing for the picked fund so the preview uses today's NAV.
  const current = picked ? (index?.byCode.get(picked.code) && index.byCode.get(picked.code)!.date >= picked.date ? index.byCode.get(picked.code)! : picked) : null

  const cleanU = cleanUnits(units)
  const investedText = invested.replace(/[,\s]/g, '')
  const investedPaise = investedText === '' ? undefined : parseDecimal(investedText, 2)
  const value = current && cleanU ? fundValue(cleanU, current.nav) : null
  const gain = value !== null && typeof investedPaise === 'bigint' ? value - Number(investedPaise) : null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!current) { setErr('Pick a fund first.'); return }
    if (!cleanU) { setErr('Enter the units you hold, e.g. 1234.567 (up to 4 decimals).'); return }
    if (investedPaise === null) { setErr('Enter the amount invested in rupees (up to 2 decimals), or leave it empty.'); return }
    if (heldCodes.has(current.code)) { setErr('You’ve already added this fund. Edit it instead.'); return }
    const keepPrev = initial && initial.schemeCode === current.code && initial.prevNav && initial.prevNavDate && initial.prevNavDate < current.date
    const fund: MutualFund = {
      id: initial?.id ?? newId(), schemeCode: current.code, name: current.name, plan: current.plan, option: current.option, category: current.category, house: current.house,
      units: cleanU, nav: current.nav, navDate: current.date, createdAt: initial?.createdAt ?? new Date().toISOString(), updatedAt: new Date().toISOString()
    }
    if (keepPrev) { fund.prevNav = initial!.prevNav; fund.prevNavDate = initial!.prevNavDate }
    if (initial && initial.schemeCode === current.code && initial.navDate > current.date) { fund.nav = initial.nav; fund.navDate = initial.navDate; fund.prevNav = initial.prevNav; fund.prevNavDate = initial.prevNavDate }
    if (typeof investedPaise === 'bigint') fund.invested = Number(investedPaise)
    setSaving(true); setErr('')
    try { await onSave(fund) } catch (x) { setErr(x instanceof Error ? x.message : 'Couldn’t save this fund.') } finally { setSaving(false) }
  }

  if (!picked) {
    return <Sheet title="Add a mutual fund" onClose={onClose}>
      <div className="fund-search">
        <label className="search"><Search size={18} /><input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Fund name or initials, e.g. ppfc" aria-label="Search mutual funds" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" />{query && <button type="button" className="clear-x" onClick={() => setQuery('')} aria-label="Clear search"><X size={16} /></button>}</label>
        {!index && !loadErr && <p className="hint">Loading the fund list… (first time only)</p>}
        {loadErr && <div className="form-error" role="alert">{loadErr} <button type="button" className="link inline" onClick={() => { setLoadErr(''); getFundIndex(true).then(r => setIndex(r.index)).catch(e => setLoadErr(e instanceof Error ? e.message : 'The fund list didn’t load.')) }}>Try again</button></div>}
        {index && !query.trim() && <p className="hint">Type a few letters of the name, or its initials: “ppfc” finds Parag Parikh Flexi Cap, “hdfc mc” finds HDFC Mid Cap. Direct growth plans are listed first.</p>}
        {index && query.trim() !== '' && results.length === 0 && <p className="hint">No fund matches “{query.trim()}”. Try fewer letters or the fund house name.</p>}
        <ul className="fund-results">{results.map(r => {
          const added = heldCodes.has(r.code)
          return <li key={r.code}><button type="button" disabled={added} onClick={() => { setPicked(r); setErr('') }}>
            <span className="row-text"><b>{r.name}</b><small>{[planLabel(r), r.category.replace(/^.*?-\s*/, '')].filter(Boolean).join(' · ')}</small><small>NAV ₹{tidyNav(r.nav)} · {shortDate(r.date)}{index?.stale.has(r.code) && <span className="warn-text"> · not updated since {longDate(r.date)}</span>}</small></span>
            {added ? <span className="tag">Added</span> : <ChevronRight size={17} className="row-chevron" />}
          </button></li>
        })}</ul>
      </div>
    </Sheet>
  }

  const footer = confirmDelete
    ? <><span className="foot-note">Remove “{initial?.name}”{sip ? ' and its SIP' : ''}?</span><button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)}>Keep</button><button type="button" className="btn danger" onClick={() => void onDelete?.(initial!.id)}><Trash2 size={16} />Remove</button></>
    : <>{initial && onDelete && <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}><Trash2 size={16} />Remove</button>}<button type="submit" form="fund-form" className="btn primary grow" disabled={saving}><Check size={17} />{initial ? 'Save changes' : 'Add fund'}</button></>

  return <Sheet title={initial ? 'Edit fund' : 'Add a mutual fund'} onClose={onClose} footer={footer}>
    <form id="fund-form" className="form" onSubmit={submit} noValidate>
      <div className="picked-fund">
        <span className="row-text"><b>{current!.name}</b><small>{planLabel(current!)}</small><small>NAV ₹{tidyNav(current!.nav)} on {longDate(current!.date)}</small></span>
        <button type="button" className="link" onClick={() => { setPicked(null); setQuery('') }}>Change</button>
      </div>
      <label><span className="label">Units held</span><input autoFocus={!initial} inputMode="decimal" value={units} onChange={e => setUnits(e.target.value)} placeholder="e.g. 1234.567" aria-describedby="units-hint" /></label>
      <p className="hint" id="units-hint">Copy it exactly as Dhan shows it, up to 4 decimals. You can correct it any time; SIP instalments add on top of what you enter.</p>
      <AmountInput label="Amount invested (optional)" value={invested} onChange={setInvested} placeholder="e.g. 100000" />
      <p className="hint">Used for your gain. Leave empty if you don’t want to track it.</p>
      {value !== null && <div className="fund-preview">
        <div><span>Current value</span><b>{fmt(value)}</b></div>
        {gain !== null && <div><span>Gain</span><b><Signed value={gain} /></b>{Number(investedPaise) > 0 && <small>{pct(gain, Number(investedPaise))}</small>}</div>}
      </div>}
      {initial && onSip && <button type="button" className="list-action" onClick={onSip}><Repeat size={18} />{sip ? `SIP: ${fmt(sip.amount)} on day ${sip.day}${sip.changes.length ? ' (with step-ups)' : ''} · edit` : 'Set up a SIP for this fund'}<ChevronRight size={16} className="row-chevron" /></button>}
      <Err text={err} />
    </form>
  </Sheet>
}
