import { useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowRight, Banknote, Check, ChevronLeft, ChevronRight, FolderOpen, Plus, Receipt, Target, Repeat } from 'lucide-react'
import { addMonths, buildActivity, categoryBreakdown, categoryColors, monthEnd, monthLabel, monthOf, summarize, type Filters } from '../analytics'
import { runsToConfirm, type SipRun } from '../sip'
import { investFlows, type Trade } from '../stocks'
import { cashHistory, isSettled, scaledProgress, type Bill, type Entry, type EntryKind, type ExpenseGroup, type Goal, type Salary } from '../model'
import { EmptyState, EntryRow, GroupRow, ordinal, Segmented, ShareList, todayISO, useFmt } from '../ui'
import { Donut, tooltipStyle } from './Charts'

interface Props {
  entries: Entry[]; groups: ExpenseGroup[]; groupMap: Map<string, ExpenseGroup>; goals: Goal[]; bills: Bill[]; salary?: Salary
  snapshot: { availableCash: number; netWorth: number; investmentValue: number }; openingCash: number
  sipRuns: SipRun[]; trades: Trade[]; onConfirmSips: () => void
  onAdd: () => void; onOpenEntry: (e: Entry) => void; onSettle: (e: Entry) => void; onOpenGroup: (id: string) => void; onAddToGroup: (id: string) => void; onNewGroup: () => void
  onRecordSalary: () => void; onEditSalary: () => void; onNewGoal: () => void; onGo: (page: 'Activity' | 'Bills' | 'Investments' | 'Goals') => void; onExplore: (patch: Partial<Filters>) => void
}

export function Overview(p: Props) {
  const fmt = useFmt()
  const today = todayISO(), thisMonth = monthOf(today)
  const [month, setMonth] = useState(thisMonth)
  const [kind, setKind] = useState<EntryKind>('expense')
  const color = useMemo(() => categoryColors(p.entries, p.groupMap), [p.entries, p.groupMap])
  const settled = useMemo(() => p.entries.filter(isSettled), [p.entries])

  // This month against the same days of last month.
  const now = summarize(settled.filter(e => monthOf(e.date) === thisMonth))
  const lastMonth = addMonths(thisMonth, -1)
  const sameDayLast = `${lastMonth}-${today.slice(8)}`
  const then = summarize(settled.filter(e => monthOf(e.date) === lastMonth && e.date <= sameDayLast))
  // Last month counts as recorded once it has any entry.
  const lastMonthCovered = p.entries.some(e => monthOf(e.date) === lastMonth)
  const spendChange = lastMonthCovered && then.expense > 0 ? (now.expense - then.expense) / then.expense : null
  // SIPs this month: investments, not spending. Only ones paid from cash change what's left.
  const flowsNow = investFlows(p.sipRuns, p.trades, date => monthOf(date) === thisMonth)
  const investedNow = flowsNow.invested
  const investedCashNow = flowsNow.investedCash
  const leftNow = now.net - investedCashNow + flowsNow.returned
  const toConfirm = runsToConfirm(p.sipRuns)
  const unpaid = p.entries.filter(e => e.status === 'unpaid')
  const expected = p.entries.filter(e => e.status === 'pending')

  // Category card for any month.
  const inMonth = settled.filter(e => monthOf(e.date) === month)
  const cats = categoryBreakdown(inMonth, kind, p.groupMap)
  // The month before, cut to the same days when looking at the current, unfinished month.
  const prevMonth = addMonths(month, -1)
  const prevEnd = month === thisMonth ? (`${prevMonth}-${today.slice(8)}` < monthEnd(prevMonth) ? `${prevMonth}-${today.slice(8)}` : monthEnd(prevMonth)) : monthEnd(prevMonth)
  const prevCovered = p.entries.some(e => monthOf(e.date) === prevMonth)
  const prevCats = new Map(prevCovered ? categoryBreakdown(settled.filter(e => monthOf(e.date) === prevMonth && e.date <= prevEnd), kind, p.groupMap).map(c => [c.key, c.amount]) : [])
  const vsLabel = month === thisMonth ? `1–${Number(prevEnd.slice(8))} ${monthLabel(prevMonth).split(' ')[0]}` : monthLabel(prevMonth).split(' ')[0]
  const catTotal = cats.reduce((n, c) => n + c.amount, 0)

  const activity = buildActivity(p.entries, p.groups).slice(0, 5)
  const activeGroups = buildActivity([...p.entries], p.groups.filter(g => !g.closed)).filter(i => i.type === 'group')
  const recurring = p.bills.filter(b => b.active).reduce((n, b) => n + b.amount * (b.cadence === 'yearly' ? 1 / 12 : 1), 0)
  const salaryDue = p.salary && new Date().getDate() >= p.salary.day && (!p.salary.lastReceived || monthOf(p.salary.lastReceived) !== thisMonth)
  const nextGoal = [...p.goals].sort((a, b) => a.target - b.target).find(g => g.target > p.snapshot.availableCash)
  const history = cashHistory(p.entries, p.openingCash, p.sipRuns, p.trades)

  return <div className="stack overview">
    {salaryDue && <section className="banner"><span className="banner-icon"><Banknote size={20} /></span><div><b>Salary day</b><p>{fmt(p.salary!.amount)} expected. Mark it once it lands.</p></div><button className="btn soft" onClick={p.onRecordSalary}><Check size={16} />Received</button></section>}

    <div className="top-grid">
      <section className="networth">
        <span className="nw-label">Net worth</span>
        <strong className="nw-amount">{fmt(p.snapshot.netWorth)}</strong>
        <div className="nw-split"><div><span>Cash</span><b>{fmt(p.snapshot.availableCash)}</b></div><div><span>Investments</span><b>{fmt(p.snapshot.investmentValue)}</b></div></div>
        <button className="nw-link" onClick={() => p.onGo('Investments')}>See investments<ArrowRight size={15} /></button>
      </section>

      <section className="card month-card">
        <div className="card-head"><h2 className="card-title">{monthLabel(thisMonth, 'long')}</h2><button className="link" onClick={() => p.onExplore({ period: 'this-month' })}>Insights<ArrowRight size={14} /></button></div>
        <div className="month-figs">
          <div><span>Money in</span><b className="in">{fmt(now.income)}</b></div>
          <div><span>Money out</span><b>{fmt(now.expense)}</b></div>
          {investedNow > 0 && <div><span>Invested</span><b>{fmt(investedNow)}</b></div>}
          {investedCashNow > 0 || flowsNow.returned > 0
            ? <div><span>{leftNow >= 0 ? 'Left in cash' : 'Short in cash'}</span><b className={leftNow < 0 ? 'neg' : ''}>{fmt(Math.abs(leftNow))}</b></div>
            : <div><span>{now.net >= 0 ? 'Saved' : 'Overspent'}</span><b className={now.net < 0 ? 'neg' : ''}>{fmt(Math.abs(now.net))}</b></div>}
        </div>
        {now.income > 0 && <div className="spend-meter" aria-label={`Spent ${Math.round(now.expense / now.income * 100)}% of income`}><span style={{ width: `${Math.min(100, now.expense / now.income * 100)}%` }} className={now.expense > now.income ? 'over' : ''} /></div>}
        <p className="muted small">{spendChange === null ? 'Comparisons with last month appear once last month has entries.' : Math.abs(spendChange) < 0.05 ? 'Spending is on par with this point last month.' : `Spending is ${spendChange > 0 ? 'up' : 'down'} ${Math.round(Math.abs(spendChange) * 100)}% vs this point last month.`}</p>
        {toConfirm.length > 0 && <button className="alert-line" onClick={p.onConfirmSips}><Repeat size={16} /><span>{toConfirm.length === 1 ? `Did your ${fmt(toConfirm[0].amount)} SIP in ${toConfirm[0].fundName} go through?` : `${toConfirm.length} SIP instalments to confirm`}</span></button>}
        {(unpaid.length > 0 || expected.length > 0) && <button className="alert-line" onClick={() => p.onGo('Activity')}><Receipt size={16} /><span>{unpaid.length > 0 && <span className="alert-part">{fmt(unpaid.reduce((n, e) => n + e.amount, 0))} to pay ({unpaid.length})</span>}{expected.length > 0 && <span className="alert-part">{fmt(expected.reduce((n, e) => n + e.amount, 0))} expected in ({expected.length})</span>}</span><ArrowRight size={15} /></button>}
      </section>
    </div>

    {activeGroups.length > 0 && <section className="card">
      <div className="card-head"><h2 className="card-title">Ongoing groups</h2><button className="link" onClick={p.onNewGroup}><Plus size={14} />New</button></div>
      {activeGroups.map(item => item.type === 'group' && <div key={item.group.id} className="group-line"><GroupRow group={item.group} total={item.total} count={item.entries.length} openCount={item.openCount} onOpen={() => p.onOpenGroup(item.group.id)} /><button className="btn soft add-to" onClick={() => p.onAddToGroup(item.group.id)} aria-label={`Add expense to ${item.group.title}`}><Plus size={16} /></button></div>)}
    </section>}

    <div className="two-col">
      <section className="card">
        <div className="card-head wrap-head">
          <h2 className="card-title">{kind === 'expense' ? 'Where it went' : 'Where it came from'}</h2>
          <div className="stepper"><button className="icon-button" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><ChevronLeft size={17} /></button><span>{monthLabel(month)}</span><button className="icon-button" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= thisMonth} aria-label="Next month"><ChevronRight size={17} /></button></div>
        </div>
        <Segmented label="Show" value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Spending' }, { value: 'income', label: 'Income' }]} />
        {cats.length ? <div className="cat-block mt"><Donut items={cats} color={color} label={kind === 'expense' ? 'Spent' : 'Earned'} total={catTotal} /><ShareList items={cats.map(c => ({ ...c, delta: prevCovered ? c.amount - (prevCats.get(c.key) ?? 0) : null }))} vs={vsLabel} color={color} limit={6} onSelect={k => p.onExplore({ period: 'months', months: [month], kinds: [kind], categories: [k] })} /></div>
          : <p className="muted pad">No {kind === 'expense' ? 'paid spending' : 'received income'} in {monthLabel(month, 'long')}.</p>}
        {cats.length > 0 && <button className="link mt" onClick={() => p.onExplore({ period: 'months', months: [month], kinds: [kind] })}>Full breakdown<ArrowRight size={14} /></button>}
      </section>

      <section className="card">
        <div className="card-head"><h2 className="card-title">Recent</h2><button className="link" onClick={() => p.onGo('Activity')}>See all<ArrowRight size={14} /></button></div>
        {activity.length ? activity.map(item => item.type === 'entry'
          ? <EntryRow key={item.entry.id} entry={item.entry} groups={p.groupMap} onOpen={p.onOpenEntry} onSettle={p.onSettle} />
          : <GroupRow key={item.group.id} group={item.group} total={item.total} count={item.entries.length} openCount={item.openCount} onOpen={() => p.onOpenGroup(item.group.id)} />)
          : <EmptyState icon={<Receipt size={22} />} title="Nothing logged yet" copy="Add what you spend and earn. This page fills in as you go." action="Add an entry" onAction={p.onAdd} />}
      </section>
    </div>

    <div className="two-col">
      <section className="card">
        <div className="card-head"><h2 className="card-title">Cash over time</h2><b className="small">{fmt(p.snapshot.availableCash)}</b></div>
        <div className="area-plot">{history.length > 1 ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={history.map(h => ({ label: h.label, value: h.amount }))} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}><defs><linearGradient id="cashFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0a7a55" stopOpacity={0.18} /><stop offset="100%" stopColor="#0a7a55" stopOpacity={0} /></linearGradient></defs><CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#edf0eb" /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#6d776f', fontSize: 11 }} minTickGap={16} /><YAxis hide /><Tooltip contentStyle={tooltipStyle} formatter={v => [fmt(Number(v)), 'Cash']} /><Area type="monotone" dataKey="value" stroke="#0a7a55" strokeWidth={2} fill="url(#cashFill)" isAnimationActive={false} /></AreaChart></ResponsiveContainer> : <p className="muted pad">Your cash line appears after your first paid or received entry.</p>}</div>
      </section>

      <section className="card">
        <div className="card-head"><h2 className="card-title">Monthly plan</h2></div>
        <dl className="plan">
          <div><dt>Expected salary</dt><dd>{p.salary ? fmt(p.salary.amount) : <button className="link" onClick={p.onEditSalary}>Set salary</button>}{p.salary && <small>on the {ordinal(p.salary.day)} · <button className="link inline" onClick={p.onEditSalary}>edit</button></small>}</dd></div>
          <div><dt>Bills & subscriptions</dt><dd>{fmt(Math.round(recurring))}<small><button className="link inline" onClick={() => p.onGo('Bills')}>{p.bills.filter(b => b.active).length} active</button></small></dd></div>
          {p.salary && <div className="plan-total"><dt>Left after bills</dt><dd>{fmt(Math.round(p.salary.amount - recurring))}</dd></div>}
        </dl>
        <div className="goal-line">
          <Target size={17} />
          {nextGoal ? <div><span>Next goal: <b>{nextGoal.title}</b></span><div className="thin-track"><span style={{ width: `${scaledProgress(Math.max(0, p.snapshot.availableCash), nextGoal.target)}%` }} /></div><small>{fmt(Math.max(0, p.snapshot.availableCash))} of {fmt(nextGoal.target)} in cash</small></div>
            : <div><span>{p.goals.length ? 'Your cash already covers every goal.' : 'No savings goals yet.'}</span><button className="link inline" onClick={p.goals.length ? () => p.onGo('Goals') : p.onNewGoal}>{p.goals.length ? 'See goals' : 'Add a goal'}</button></div>}
        </div>
      </section>
    </div>

    {p.groups.length === 0 && p.entries.length > 0 && <button className="tip" onClick={p.onNewGroup}><FolderOpen size={18} /><span><b>Going on a trip?</b> Start a group to log every expense as you go and see one total.</span><ArrowRight size={16} /></button>}
  </div>
}
