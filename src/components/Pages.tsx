import { useMemo, useState } from 'react'
import { CalendarDays, Check, FolderPlus, Gem, Pencil, Plus, Receipt, Search, Target, Trash2 } from 'lucide-react'
import { buildActivity, monthLabel, monthOf, type ActivityItem } from '../analytics'
import { effectiveCategory, goalProgress, isSettled, type Bill, type Entry, type ExpenseGroup, type Goal } from '../model'
import { EmptyState, EntryRow, GroupRow, ordinal, Segmented, todayISO, useFmt } from '../ui'
import { monthlyNeeded } from './Forms'
import { SipRow } from './Sips'
import { confirmedRuns, type SipRun } from '../sip'
import type { Trade } from '../stocks'
import { TradeRow } from './Stocks'

type View = 'all' | 'expense' | 'income' | 'groups' | 'open'
type Row = ActivityItem | { type: 'sip'; run: SipRun; date: string } | { type: 'trade'; trade: Trade; date: string }

export function ActivityPage({ entries, sipRuns, onOpenRun, trades, onOpenTrade, groups, groupMap, onOpenEntry, onSettle, onOpenGroup, onNewGroup, onAdd }: { entries: Entry[]; sipRuns: SipRun[]; onOpenRun: (r: SipRun) => void; trades: Trade[]; onOpenTrade: (t: Trade) => void; groups: ExpenseGroup[]; groupMap: Map<string, ExpenseGroup>; onOpenEntry: (e: Entry) => void; onSettle: (e: Entry) => void; onOpenGroup: (id: string) => void; onNewGroup: () => void; onAdd: () => void }) {
  const fmt = useFmt()
  const [view, setView] = useState<View>('all')
  const [q, setQ] = useState('')
  const sections = useMemo(() => {
    const query = q.trim().toLowerCase()
    const hit = (e: Entry) => !query || [e.title, e.note ?? '', effectiveCategory(e, groupMap), e.paymentMethod ?? ''].some(t => t.toLowerCase().includes(query))
    let items: ActivityItem[]
    if (view === 'open') items = entries.filter(e => !isSettled(e) && hit(e)).map(e => ({ type: 'entry' as const, entry: e, date: e.date }))
    else {
      const pool = entries.filter(e => view === 'all' || view === 'groups' || e.kind === view)
      const shownGroups = view === 'income' ? [] : groups.filter(g => !query || g.title.toLowerCase().includes(query) || pool.some(e => e.groupId === g.id && hit(e)))
      items = buildActivity(pool.filter(e => e.groupId ? shownGroups.some(g => g.id === e.groupId) : hit(e)), shownGroups, true)
      if (view === 'groups') items = items.filter(i => i.type === 'group')
    }
    // Confirmed SIP instalments sit alongside; they're investments, not spending.
    const runs: Row[] = view === 'all' || view === 'expense' ? confirmedRuns(sipRuns).filter(r => !query || [r.fundName, 'sip', r.paidFrom ?? ''].some(t => t.toLowerCase().includes(query))).map(r => ({ type: 'sip' as const, run: r, date: r.date })) : []
    // Share purchases sit with them. A sale shows as its profit-or-loss entry, which is income.
    const buys: Row[] = view === 'all' || view === 'expense' ? trades.filter(t => t.side === 'buy' && (!query || [t.name, t.symbol, 'bought', t.method ?? ''].some(x => x.toLowerCase().includes(query)))).map(t => ({ type: 'trade' as const, trade: t, date: t.date })) : []
    const rows: Row[] = [...items, ...runs, ...buys].sort((x, y) => y.date.localeCompare(x.date))
    const byMonth = new Map<string, Row[]>()
    for (const item of rows) byMonth.set(monthOf(item.date), [...(byMonth.get(monthOf(item.date)) ?? []), item])
    return [...byMonth].map(([month, list]) => {
      let inn = 0, out = 0, invested = 0
      // Paid and received only, like your cash; the Unpaid view adds up what is still open.
      for (const i of list) { if (i.type === 'sip') invested += i.run.amount; else if (i.type === 'trade') invested += i.trade.amount; else if (i.type === 'group') out += view === 'open' ? i.total : i.settledTotal; else if (view === 'open' || isSettled(i.entry)) { if (i.entry.kind === 'income') inn += i.entry.amount; else out += i.entry.amount } }
      return { month, list, inn, out, invested }
    })
  }, [entries, sipRuns, trades, groups, groupMap, view, q])
  const openCount = entries.filter(e => !isSettled(e)).length

  return <div className="stack">
    <div className="toolbar">
      <label className="search"><Search size={17} aria-hidden /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search activity" aria-label="Search activity" /></label>
      <button className="btn soft" onClick={onNewGroup}><FolderPlus size={17} /><span className="hide-xs">New group</span></button>
    </div>
    <div className="scroll-x"><Segmented label="Show" value={view} onChange={setView} options={[{ value: 'all', label: 'All' }, { value: 'expense', label: 'Out' }, { value: 'income', label: 'In' }, { value: 'groups', label: 'Groups' }, ...(openCount ? [{ value: 'open' as View, label: `Unpaid (${openCount})` }] : [])]} /></div>
    {sections.length ? sections.map(sec => <section className="card" key={sec.month}>
      <div className="month-head"><h2>{monthLabel(sec.month, 'long')}</h2><span><b className="in">+{fmt(sec.inn)}</b><b>−{fmt(sec.out)}</b>{sec.invested > 0 && <b className="muted">{fmt(sec.invested)} invested</b>}</span></div>
      {sec.list.map(item => item.type === 'sip' ? <SipRow key={item.run.id} run={item.run} onOpen={onOpenRun} /> : item.type === 'trade' ? <TradeRow key={item.trade.id} trade={item.trade} onOpen={onOpenTrade} /> : item.type === 'entry'
        ? <EntryRow key={item.entry.id} entry={item.entry} groups={groupMap} onOpen={onOpenEntry} onSettle={onSettle} />
        : <GroupRow key={`${item.group.id}-${sec.month}`} group={item.group} total={item.total} count={item.entries.length} openCount={item.openCount} partOf={item.groupCount > item.entries.length ? { count: item.groupCount, total: item.groupTotal } : undefined} onOpen={() => onOpenGroup(item.group.id)} />)}
    </section>)
      : <section className="card">{entries.length || groups.length ? <EmptyState icon={<Search size={22} />} title="Nothing matches" copy="Try another search or switch the view above." /> : <EmptyState icon={<Receipt size={22} />} title="Your activity lives here" copy="Every expense and income you add shows up here, newest first. Tap any entry to change it." action="Add an entry" onAction={onAdd} />}</section>}
  </div>
}

export function GoalsPage({ goals, onNew, onAllocate, onEdit }: { goals: Goal[]; onNew: () => void; onAllocate: (g: Goal) => void; onEdit: (g: Goal) => void }) {
  const fmt = useFmt()
  if (!goals.length) return <section className="card"><EmptyState icon={<Target size={22} />} title="Give your savings a direction" copy="Add a practical goal or a special purchase, then set money aside for it as you go." action="Create a goal" onAction={onNew} /></section>
  return <div className="stack">
    <div className="toolbar end"><button className="btn primary" onClick={onNew}><Plus size={17} />New goal</button></div>
    <div className="goal-grid">{goals.map(g => <section className="card goal" key={g.id}>
      <div className="goal-top"><span className={`row-icon ${g.kind === 'luxury' ? 'gold' : 'in'}`}>{g.kind === 'luxury' ? <Gem size={17} /> : <Target size={17} />}</span><span className="tag">{g.kind === 'luxury' ? 'Luxury purchase' : 'Financial goal'}</span><button className="icon-button quiet" onClick={() => onEdit(g)} aria-label={`Edit ${g.title}`}><Pencil size={16} /></button></div>
      <h3>{g.title}</h3>
      <p className="goal-values"><b>{fmt(g.saved)}</b> of {fmt(g.target)}</p>
      <div className="thin-track"><span style={{ width: `${goalProgress(g)}%` }} /></div>
      {(() => { const plan = monthlyNeeded(g, todayISO()); return g.targetDate ? <p className="goal-date"><CalendarDays size={14} />By {new Date(`${g.targetDate}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}{plan && ` · ${plan.past ? 'date passed, ' : ''}${fmt(plan.amount)}/month needed`}</p> : null })()}
      <div className="goal-foot"><span>{Math.round(goalProgress(g))}% there</span>{g.saved < g.target && <button className="link" onClick={() => onAllocate(g)}><Plus size={14} />Add savings</button>}</div>
    </section>)}</div>
  </div>
}

export function BillsPage({ bills, onNew, onRecord, onEdit, onDelete }: { bills: Bill[]; onNew: () => void; onRecord: (b: Bill) => void; onEdit: (b: Bill) => void; onDelete: (b: Bill) => void }) {
  const fmt = useFmt()
  const monthly = bills.filter(b => b.active).reduce((n, b) => n + b.amount * (b.cadence === 'yearly' ? 1 / 12 : 1), 0)
  if (!bills.length) return <section className="card"><EmptyState icon={<CalendarDays size={22} />} title="The small repeats add up" copy="Add rent, phone, streaming and other repeat costs to see your monthly commitment." action="Add a bill" onAction={onNew} /></section>
  return <div className="stack">
    <section className="card summary-line"><div><span className="muted small">Monthly commitment</span><strong>{fmt(Math.round(monthly))}</strong><span className="muted small">Yearly costs counted as a twelfth each month</span></div><button className="btn primary" onClick={onNew}><Plus size={17} />Add</button></section>
    <section className="card">{[...bills].sort((a, b) => a.dueDay - b.dueDay).map(b => <div className="row bill" key={b.id}>
      <button className="row-main" onClick={() => onEdit(b)} aria-label={`Edit ${b.title}`}><span className="row-icon out"><CalendarDays size={17} /></span><span className="row-text"><b>{b.title}{!b.active && <span className="tag">Paused</span>}</b><small>{b.category} · {b.cadence === 'monthly' ? 'Monthly' : 'Yearly'} · due {ordinal(b.dueDay)}</small></span><span className="money">{fmt(b.amount)}<small>/{b.cadence === 'monthly' ? 'mo' : 'yr'}</small></span></button>
      <div className="row-actions">{b.active && <button className="btn soft small" onClick={() => onRecord(b)}><Check size={15} />Record paid</button>}<button className="icon-button quiet" onClick={() => onEdit(b)} aria-label={`Edit ${b.title}`}><Pencil size={15} /></button><button className="icon-button quiet" onClick={() => onDelete(b)} aria-label={`Delete ${b.title}`}><Trash2 size={15} /></button></div>
    </div>)}</section>
  </div>
}

