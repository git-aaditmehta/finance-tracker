import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, CircleAlert, CircleCheck, Info, Search, SearchX, SlidersHorizontal, X } from 'lucide-react'
import {
  activeFilterCount, buildInsights, categoryBreakdown, categoryColors, coverage, DEFAULT_FILTERS, facetCounts, firstEntryDate, recorded, filterEntries, groupBreakdown, inRange, methodBreakdown,
  monthLabel, monthlySeries, monthOf, NO_GROUP, NOT_SET, PERIOD_LABELS, periodRange, previousRange, shortDate, splitCategoryKey, summarize, type FacetKey, type Filters, type PeriodPreset, type StatusFilter
} from '../analytics'
import type { Entry, EntryKind, ExpenseGroup } from '../model'
import type { SipRun } from '../sip'
import { investFlows, type Trade } from '../stocks'
import { Chip, EmptyState, EntryRow, ShareList, Sheet, useFmt } from '../ui'
import { Donut, MonthlyBars } from './Charts'

type Facet = Exclude<FacetKey, 'search'> | 'all'
type Sort = 'new' | 'old' | 'high' | 'low'
const PRESETS: PeriodPreset[] = ['this-month', 'last-month', 'last-3', 'last-6', 'this-year', 'last-year', 'all', 'months', 'custom']
const AMOUNT_PRESETS = [{ label: 'Under ₹500', min: '', max: '500' }, { label: '₹500 – ₹2,000', min: '500', max: '2000' }, { label: '₹2,000 – ₹10,000', min: '2000', max: '10000' }, { label: 'Over ₹10,000', min: '10000', max: '' }]
const toggle = <T,>(list: T[], value: T) => list.includes(value) ? list.filter(v => v !== value) : [...list, value]
const kindLabel = (k: EntryKind) => k === 'income' ? 'Money in' : 'Money out'
const statusLabel = (s: StatusFilter) => s === 'settled' ? 'Paid & received' : 'Unpaid & expected'
const pct = (n: number) => `${Math.round(n * 100)}%`

export function Insights({ entries, sipRuns, trades, groups, groupMap, methods, filters, setFilters, today, onOpenEntry }: { entries: Entry[]; sipRuns: SipRun[]; trades: Trade[]; groups: ExpenseGroup[]; groupMap: Map<string, ExpenseGroup>; methods: string[]; filters: Filters; setFilters: (f: Filters) => void; today: string; onOpenEntry: (e: Entry) => void }) {
  const fmt = useFmt()
  const [facet, setFacet] = useState<Facet | null>(null)
  const [sort, setSort] = useState<Sort>('new')
  const [limit, setLimit] = useState(20)
  const ctx = useMemo(() => ({ groups: groupMap, today }), [groupMap, today])
  const set = (patch: Partial<Filters>) => { setFilters({ ...filters, ...patch }); setLimit(20) }

  const filtered = useMemo(() => filterEntries(entries, filters, ctx), [entries, filters, ctx])
  const counts = useMemo(() => facetCounts(entries, filters, ctx), [entries, filters, ctx])
  const color = useMemo(() => categoryColors(entries, groupMap), [entries, groupMap])
  const prevRange = previousRange(filters, today)
  const previous = useMemo(() => { const r = previousRange(filters, today); return r ? inRange(filterEntries(entries, filters, ctx, 'period'), r) : null }, [entries, filters, ctx, today])
  const firstEntry = useMemo(() => firstEntryDate(entries), [entries])
  // Compare once the earlier period has any entry at all: a month with one entry counts as recorded.
  const hasPrev = !!previous && recorded(prevRange, entries)
  const s = summarize(filtered)
  const p = hasPrev ? summarize(previous!) : null
  const series = useMemo(() => monthlySeries(filtered, filters, today), [filtered, filters, today])
  // Averages divide by the months you have recorded: from the month of your first entry (counted whole)
  // up to today, with the current month counted for its days so far.
  const cov = coverage(filters, today, firstEntry, filtered)
  const days = cov?.days ?? null
  const since = cov?.startsAtFirstEntry ? ` · since ${monthLabel(monthOf(cov.from), 'medium')}` : ''
  const outCats = categoryBreakdown(filtered, 'expense', groupMap)
  const inCats = categoryBreakdown(filtered, 'income', groupMap)
  const before = (kind: EntryKind) => hasPrev ? new Map(categoryBreakdown(previous!, kind, groupMap).map(c => [c.key, c.amount])) : null
  const withDelta = (items: typeof outCats, kind: EntryKind) => { const b = before(kind); return items.map(i => ({ ...i, delta: b ? i.amount - (b.get(i.key) ?? 0) : null })) }
  const groupTotals = groupBreakdown(filtered, groupMap)
  const methodTotals = methodBreakdown(filtered)
  const methodOptions = [...new Set([...methods, ...entries.map(e => e.paymentMethod).filter((m): m is string => !!m)])]
  const notes = buildInsights(filtered, hasPrev ? previous : null, prevRange?.label ?? '', days, groupMap, fmt)
  const sorted = [...filtered].sort((a, b) => sort === 'new' ? b.date.localeCompare(a.date) : sort === 'old' ? a.date.localeCompare(b.date) : sort === 'high' ? b.amount - a.amount : a.amount - b.amount)
  const showOut = !filters.kinds.length || filters.kinds.includes('expense')
  const showIn = !filters.kinds.length || filters.kinds.includes('income')
  const nActive = activeFilterCount(filters)
  // SIPs are investments, kept out of spending. Shown for the period (and payment-method filter) unless
  // the view is narrowed to categories, groups, amounts, search or income only, which SIPs don't have.
  const range = periodRange(filters, today)
  const narrowed = filters.categories.length > 0 || filters.groups.length > 0 || !!filters.minAmount || !!filters.maxAmount || !!filters.search.trim() || (filters.kinds.length === 1 && filters.kinds[0] === 'income') || (filters.statuses.length === 1 && filters.statuses[0] === 'open')
  // SIPs and share purchases are investments, kept out of spending; a sale's own money coming back isn't income.
  const flows = narrowed ? { invested: 0, investedCash: 0, returned: 0, count: 0 } : investFlows(sipRuns, trades, (date, method) => (filters.period === 'months' ? !filters.months.length || filters.months.includes(monthOf(date)) : !range || (date >= range.from && date <= range.to)) && (!filters.methods.length || filters.methods.includes(method ?? NOT_SET)))
  const { invested, investedCash, returned } = flows
  const left = s.net - investedCash + returned

  // Pills for every applied filter, each removable on its own.
  const pills: { label: string; remove: () => void }[] = []
  for (const k of filters.kinds) pills.push({ label: kindLabel(k), remove: () => set({ kinds: filters.kinds.filter(x => x !== k) }) })
  if (filters.period !== DEFAULT_FILTERS.period) pills.push({ label: periodText(filters), remove: () => set({ period: DEFAULT_FILTERS.period, months: [], from: '', to: '' }) })
  for (const c of filters.categories) pills.push({ label: splitCategoryKey(c).name, remove: () => set({ categories: filters.categories.filter(x => x !== c) }) })
  if (filters.statuses.join() !== DEFAULT_FILTERS.statuses.join()) pills.push({ label: filters.statuses.length ? filters.statuses.map(statusLabel).join(', ') : 'Any status', remove: () => set({ statuses: DEFAULT_FILTERS.statuses }) })
  for (const g of filters.groups) pills.push({ label: g === NO_GROUP ? 'Not in a group' : groupMap.get(g)?.title ?? 'Group', remove: () => set({ groups: filters.groups.filter(x => x !== g) }) })
  for (const m of filters.methods) pills.push({ label: m === NOT_SET ? 'Payment not set' : m, remove: () => set({ methods: filters.methods.filter(x => x !== m) }) })
  if (filters.minAmount || filters.maxAmount) pills.push({ label: amountText(filters, fmt), remove: () => set({ minAmount: '', maxAmount: '' }) })

  const bar: { key: Facet; label: string; on: boolean }[] = [
    { key: 'period', label: periodText(filters), on: true },
    { key: 'kinds', label: filters.kinds.length === 1 ? kindLabel(filters.kinds[0]) : 'In & out', on: filters.kinds.length > 0 },
    { key: 'categories', label: filters.categories.length === 1 ? splitCategoryKey(filters.categories[0]).name : filters.categories.length ? `${filters.categories.length} categories` : 'Category', on: filters.categories.length > 0 },
    ...(groups.length ? [{ key: 'groups' as Facet, label: filters.groups.length ? `${filters.groups.length} group${filters.groups.length > 1 ? 's' : ''}` : 'Group', on: filters.groups.length > 0 }] : []),
    { key: 'methods', label: filters.methods.length ? `${filters.methods.length} method${filters.methods.length > 1 ? 's' : ''}` : 'Paid with', on: filters.methods.length > 0 },
    { key: 'amount', label: filters.minAmount || filters.maxAmount ? amountText(filters, fmt) : 'Amount', on: !!(filters.minAmount || filters.maxAmount) },
    { key: 'statuses', label: filters.statuses.length === 1 ? statusLabel(filters.statuses[0]) : 'Any status', on: filters.statuses.join() !== DEFAULT_FILTERS.statuses.join() }
  ]

  return <div className="stack insights">
    <div className="filter-bar">
      <label className="search"><Search size={17} aria-hidden /><input type="search" value={filters.search} onChange={e => set({ search: e.target.value })} placeholder="Search names, notes, groups" aria-label="Search entries" /></label>
      <div className="chip-scroll" role="toolbar" aria-label="Filters">
        <button className={`chip filter-all ${nActive ? 'on' : ''}`} onClick={() => setFacet('all')}><SlidersHorizontal size={15} />Filters{nActive > 0 && <small>{nActive}</small>}</button>
        {bar.map(b => <button key={b.key} className={`chip ${b.on ? 'on' : ''}`} onClick={() => setFacet(b.key)}>{b.label}<ChevronDown size={14} /></button>)}
      </div>
      {pills.length > 0 && <div className="pills">{pills.map(pl => <button key={pl.label} className="pill" onClick={pl.remove} aria-label={`Remove filter ${pl.label}`}>{pl.label}<X size={13} /></button>)}<button className="link" onClick={() => set({ ...DEFAULT_FILTERS, search: '' })}>Reset all</button></div>}
    </div>

    <section className="card glance" aria-label="At a glance">
      <div className="glance-head"><h2>{periodText(filters)}</h2><span>{s.count} entr{s.count === 1 ? 'y' : 'ies'}{p && prevRange ? ` · compared with ${prevRange.label}` : ''}</span></div>
      <div className="kpis">
        <Kpi label="Money in" value={fmt(s.income)} tone="in" delta={p ? change(s.income, p.income) : null} goodWhenUp />
        <Kpi label="Money out" value={fmt(s.expense)} tone="out" delta={p ? change(s.expense, p.expense) : null} />
        {investedCash > 0 || returned > 0
          ? <Kpi label={left >= 0 ? 'Left in cash' : 'Short in cash'} value={fmt(Math.abs(left))} tone={left >= 0 ? 'in' : 'out'} sub={[investedCash > 0 ? `after ${fmt(investedCash)} invested from cash` : '', returned > 0 ? `${fmt(returned)} back from sales` : ''].filter(Boolean).join(' · ')} />
          : <Kpi label={s.net >= 0 ? 'Saved' : 'Overspent'} value={fmt(Math.abs(s.net))} tone={s.net >= 0 ? 'in' : 'out'} sub={s.income === 0 ? 'No income in period' : s.net >= 0 ? `${pct(s.net / s.income)} of income` : `${pct(-s.net / s.income)} more than income`} />}
        {invested > 0 && <Kpi label="Invested" value={fmt(invested)} sub={`${flows.count} ${flows.count === 1 ? 'SIP or purchase' : 'SIPs and purchases'} · not spending`} />}
        <Kpi label={cov && cov.months < 1 ? 'Spend pace / month' : 'Avg spend / month'} value={cov ? fmt(perRupee(s.expense / cov.months)) : '–'} sub={cov ? monthsNote(cov.months, cov.days) + since : undefined} />
        <Kpi label={cov && cov.months < 1 ? 'Income pace / month' : 'Avg income / month'} value={cov ? fmt(perRupee(s.income / cov.months)) : '–'} sub={cov ? monthsNote(cov.months, cov.days) + since : undefined} />
        <Kpi label="Avg spend / day" value={days ? fmt(perRupee(s.expense / days)) : '–'} sub={days ? `over ${days} day${days === 1 ? '' : 's'}${since}` : undefined} />
        <Kpi label="Biggest expense" value={outCats[0] ? outCats[0].name : '–'} sub={outCats[0] ? `${fmt(outCats[0].amount)} · ${pct(outCats[0].share)}` : undefined} />
        <Kpi label="Top income source" value={inCats[0] ? inCats[0].name : '–'} sub={inCats[0] ? `${fmt(inCats[0].amount)} · ${pct(inCats[0].share)}` : undefined} />
      </div>
    </section>

    {filtered.length === 0 ? <section className="card"><EmptyState icon={<SearchX size={22} />} title="No entries match" copy={entries.length ? 'Try a wider period or remove a filter.' : 'Add your income and expenses, and this page will show where your money goes.'} action={nActive || filters.search ? 'Reset filters' : undefined} onAction={() => set({ ...DEFAULT_FILTERS, search: '' })} /></section> : <>
      {notes.length > 0 && <section className="card"><h3 className="card-title">What stands out</h3><ul className="notes">{notes.map(n => <li key={n.text} className={n.tone}>{n.tone === 'good' ? <CircleCheck size={17} /> : n.tone === 'warn' ? <CircleAlert size={17} /> : <Info size={17} />}<span>{n.text}</span></li>)}</ul></section>}

      {series.length > 0 && <section className="card">
        <div className="card-head"><h3 className="card-title">Month by month</h3><span className="muted">Tap a month to focus on it</span></div>
        <MonthlyBars data={series} selected={filters.period === 'months' ? filters.months : undefined} onPick={m => set({ period: 'months', months: filters.period === 'months' ? toggle(filters.months, m) : [m] })} />
        <table className="month-table"><thead><tr><th>Month</th><th>In</th><th>Out</th><th>Net</th></tr></thead>
          <tbody>{[...series].reverse().map(m => <tr key={m.month}><td>{monthLabel(m.month, 'medium')}</td><td className="num in">{fmt(m.income)}</td><td className="num">{fmt(m.expense)}</td><td className={`num ${m.net < 0 ? 'neg' : ''}`}>{m.net < 0 ? '−' : ''}{fmt(Math.abs(m.net))}</td></tr>)}</tbody>
          {series.length > 1 && <tfoot><tr><td>Total</td><td className="num in">{fmt(s.income)}</td><td className="num">{fmt(s.expense)}</td><td className={`num ${s.net < 0 ? 'neg' : ''}`}>{s.net < 0 ? '−' : ''}{fmt(Math.abs(s.net))}</td></tr></tfoot>}
        </table>
      </section>}

      <div className="split">
        {showOut && <section className="card"><div className="card-head"><h3 className="card-title">Where your money goes</h3><span className="muted">{fmt(s.expense)}</span></div>
          {outCats.length ? <div className="cat-block"><Donut items={outCats} color={color} label="Spent" total={s.expense} /><ShareList items={withDelta(outCats, 'expense')} color={color} selected={filters.categories} onSelect={k => set({ categories: toggle(filters.categories, k) })} /></div> : <p className="muted">No spending in this view.</p>}
        </section>}
        {showIn && <section className="card"><div className="card-head"><h3 className="card-title">Where it comes from</h3><span className="muted">{fmt(s.income)}</span></div>
          {inCats.length ? <div className="cat-block"><Donut items={inCats} color={color} label="Earned" total={s.income} /><ShareList items={withDelta(inCats, 'income')} color={color} selected={filters.categories} onSelect={k => set({ categories: toggle(filters.categories, k) })} /></div> : <p className="muted">No income in this view.</p>}
        </section>}
      </div>

      {(groupTotals.length > 0 || methodTotals.some(m => m.method !== NOT_SET)) && <div className="split">
        {groupTotals.length > 0 && <section className="card"><h3 className="card-title">Groups</h3><ul className="plain-list">{groupTotals.map(g => <li key={g.id}><button onClick={() => set({ groups: toggle(filters.groups, g.id) })} className={filters.groups.includes(g.id) ? 'on' : ''}><span>{g.title}<small>{g.count} item{g.count === 1 ? '' : 's'}</small></span><b>{fmt(g.amount)}</b></button></li>)}</ul></section>}
        {methodTotals.some(m => m.method !== NOT_SET) && <section className="card"><h3 className="card-title">Spending by payment method</h3><ul className="plain-list">{methodTotals.map(m => <li key={m.method}><button onClick={() => set({ methods: toggle(filters.methods, m.method) })} className={filters.methods.includes(m.method) ? 'on' : ''}><span>{m.method === NOT_SET ? 'Not recorded' : m.method}<small>{m.count} item{m.count === 1 ? '' : 's'} · {pct(s.expense ? m.amount / s.expense : 0)}</small></span><b>{fmt(m.amount)}</b></button></li>)}</ul></section>}
      </div>}

      <section className="card">
        <div className="card-head"><h3 className="card-title">Entries <span className="count">{filtered.length}</span></h3>
          <label className="sort"><span className="sr-only">Sort entries</span><select value={sort} onChange={e => setSort(e.target.value as Sort)}><option value="new">Newest first</option><option value="old">Oldest first</option><option value="high">Highest amount</option><option value="low">Lowest amount</option></select></label></div>
        {sorted.slice(0, limit).map(e => <EntryRow key={e.id} entry={e} groups={groupMap} onOpen={onOpenEntry} />)}
        {sorted.length > limit && <button className="btn soft full mt" onClick={() => setLimit(limit + 40)}>Show more ({sorted.length - limit} left)</button>}
      </section>
    </>}

    {facet && <Sheet title={facetTitle(facet)} onClose={() => setFacet(null)} side footer={<><button className="btn ghost" onClick={() => facet === 'all' ? set({ ...DEFAULT_FILTERS, search: filters.search }) : clearFacet(facet, set)}>Clear</button><button className="btn primary grow" onClick={() => setFacet(null)}>Show {filtered.length} entr{filtered.length === 1 ? 'y' : 'ies'}</button></>}>
      <div className="facets">
        {(facet === 'all' || facet === 'period') && <FacetSection title="Period" hide={facet !== 'all'}>
          <div className="chips wrap">{PRESETS.map(pr => <Chip key={pr} selected={filters.period === pr} onClick={() => set({ period: pr })}>{PERIOD_LABELS[pr]}</Chip>)}</div>
          {filters.period === 'months' && <div className="check-grid">{monthOptions(entries, today).map(m => <Chip key={m} selected={filters.months.includes(m)} count={counts.months.get(m) ?? 0} onClick={() => set({ months: toggle(filters.months, m) })}>{monthLabel(m)}</Chip>)}</div>}
          {filters.period === 'custom' && <div className="two mt"><label><span className="label">From</span><input type="date" value={filters.from} onChange={e => set({ from: e.target.value })} /></label><label><span className="label">To</span><input type="date" value={filters.to} min={filters.from} onChange={e => set({ to: e.target.value })} /></label></div>}
        </FacetSection>}
        {(facet === 'all' || facet === 'kinds') && <FacetSection title="Type" hide={facet !== 'all'}><div className="chips wrap">{(['expense', 'income'] as const).map(k => <Chip key={k} selected={filters.kinds.includes(k)} count={counts.kinds.get(k) ?? 0} onClick={() => set({ kinds: toggle(filters.kinds, k) })}>{kindLabel(k)}</Chip>)}</div></FacetSection>}
        {(facet === 'all' || facet === 'categories') && <FacetSection title="Category" hide={facet !== 'all'}>
          {(['expense', 'income'] as const).filter(k => !filters.kinds.length || filters.kinds.includes(k)).map(k => {
            const opts = categoryBreakdown(entries, k, groupMap)
            return opts.length > 0 && <div key={k} className="facet-sub"><span className="label">{k === 'expense' ? 'Spending' : 'Income'}</span><div className="chips wrap">{opts.map(o => { const n = counts.categories.get(o.key) ?? 0; return <Chip key={o.key} color={color(o.key)} selected={filters.categories.includes(o.key)} count={n} disabled={!n && !filters.categories.includes(o.key)} onClick={() => set({ categories: toggle(filters.categories, o.key) })}>{o.name}</Chip> })}</div></div>
          })}
        </FacetSection>}
        {(facet === 'all' || facet === 'groups') && groups.length > 0 && <FacetSection title="Group" hide={facet !== 'all'}><div className="chips wrap">{[...groups.map(g => ({ id: g.id, name: g.title })), { id: NO_GROUP, name: 'Not in a group' }].map(g => { const n = counts.groups.get(g.id) ?? 0; return <Chip key={g.id} selected={filters.groups.includes(g.id)} count={n} disabled={!n && !filters.groups.includes(g.id)} onClick={() => set({ groups: toggle(filters.groups, g.id) })}>{g.name}</Chip> })}</div></FacetSection>}
        {(facet === 'all' || facet === 'methods') && <FacetSection title="Paid with" hide={facet !== 'all'}><div className="chips wrap">{[...methodOptions, NOT_SET].map(m => { const n = counts.methods.get(m) ?? 0; return <Chip key={m} selected={filters.methods.includes(m)} count={n} disabled={!n && !filters.methods.includes(m)} onClick={() => set({ methods: toggle(filters.methods, m) })}>{m === NOT_SET ? 'Not recorded' : m}</Chip> })}</div></FacetSection>}
        {(facet === 'all' || facet === 'amount') && <FacetSection title="Amount" hide={facet !== 'all'}>
          <div className="chips wrap">{AMOUNT_PRESETS.map(a => <Chip key={a.label} selected={filters.minAmount === a.min && filters.maxAmount === a.max} onClick={() => set(filters.minAmount === a.min && filters.maxAmount === a.max ? { minAmount: '', maxAmount: '' } : { minAmount: a.min, maxAmount: a.max })}>{a.label}</Chip>)}</div>
          <div className="two mt"><label><span className="label">Min ₹</span><input inputMode="decimal" value={filters.minAmount} onChange={e => set({ minAmount: e.target.value })} placeholder="0" /></label><label><span className="label">Max ₹</span><input inputMode="decimal" value={filters.maxAmount} onChange={e => set({ maxAmount: e.target.value })} placeholder="Any" /></label></div>
        </FacetSection>}
        {(facet === 'all' || facet === 'statuses') && <FacetSection title="Status" hide={facet !== 'all'}><div className="chips wrap">{(['settled', 'open'] as const).map(st => <Chip key={st} selected={filters.statuses.includes(st)} count={counts.statuses.get(st) ?? 0} onClick={() => set({ statuses: toggle(filters.statuses, st) })}>{statusLabel(st)}</Chip>)}</div><p className="hint">Unpaid bills and expected income are left out by default, so totals match money that actually moved.</p></FacetSection>}
      </div>
    </Sheet>}
  </div>
}

function FacetSection({ title, hide, children }: { title: string; hide: boolean; children: ReactNode }) {
  return <section className="facet"><h3 className={hide ? 'sr-only' : 'facet-title'}>{title}</h3>{children}</section>
}
function Kpi({ label, value, sub, tone, delta, goodWhenUp = false }: { label: string; value: string; sub?: string; tone?: 'in' | 'out'; delta?: number | null; goodWhenUp?: boolean }) {
  const good = delta !== null && delta !== undefined && (goodWhenUp ? delta > 0 : delta < 0)
  return <div className={`kpi ${tone ?? ''}`}><span className="kpi-label">{label}</span><b className="kpi-value">{value}</b>
    {delta !== null && delta !== undefined && Number.isFinite(delta) ? <small className={`kpi-delta ${Math.abs(delta) < 0.005 ? '' : good ? 'good' : 'bad'}`}>{delta > 0 ? '+' : delta < 0 ? '−' : ''}{pct(Math.abs(delta))} vs before</small> : sub ? <small>{sub}</small> : null}
  </div>
}
/** Averages are shown in whole rupees. */
const perRupee = (paise: number) => Math.round(paise / 100) * 100
function monthsNote(months: number, days: number) {
  if (months < 1) return `projected from ${days} day${days === 1 ? '' : 's'}`
  const m = Math.round(months * 10) / 10
  return `over ${Number.isInteger(m) ? m : m.toFixed(1)} month${m === 1 ? '' : 's'}`
}
const change = (now: number, before: number) => before > 0 ? (now - before) / before : null
function periodText(f: Filters) {
  if (f.period === 'months') return f.months.length ? (f.months.length <= 2 ? [...f.months].sort().map(m => monthLabel(m)).join(', ') : `${f.months.length} months`) : 'Pick months'
  if (f.period === 'custom') return f.from || f.to ? `${f.from ? shortDate(f.from) : 'Start'} – ${f.to ? shortDate(f.to) : 'today'}` : 'Date range'
  return PERIOD_LABELS[f.period]
}
function amountText(f: Filters, fmt: (n: number) => string) {
  const min = f.minAmount ? fmt(Number(f.minAmount) * 100) : '', max = f.maxAmount ? fmt(Number(f.maxAmount) * 100) : ''
  return min && max ? `${min} – ${max}` : min ? `${min} or more` : `Up to ${max}`
}
function facetTitle(f: Facet) { return { all: 'Filters', period: 'Period', kinds: 'Type', categories: 'Category', statuses: 'Status', groups: 'Group', methods: 'Paid with', amount: 'Amount' }[f] }
function clearFacet(f: Facet, set: (p: Partial<Filters>) => void) {
  const map: Record<Exclude<Facet, 'all'>, Partial<Filters>> = { period: { period: DEFAULT_FILTERS.period, months: [], from: '', to: '' }, kinds: { kinds: [] }, categories: { categories: [] }, statuses: { statuses: DEFAULT_FILTERS.statuses }, groups: { groups: [] }, methods: { methods: [] }, amount: { minAmount: '', maxAmount: '' } }
  if (f !== 'all') set(map[f])
}
function monthOptions(entries: Entry[], today: string) {
  const set = new Set(entries.map(e => monthOf(e.date)))
  set.add(monthOf(today))
  return [...set].sort().reverse()
}
