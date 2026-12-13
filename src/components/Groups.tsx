import { useState, type FormEvent } from 'react'
import { ArrowLeft, Check, FolderOpen, Lock, Pencil, Plus, Trash2, Unlock } from 'lucide-react'
import { categoryColors, groupStats, shortDate } from '../analytics'
import { rupeesToPaise, type Category, type Entry, type ExpenseGroup } from '../model'
import { Chip, EmptyState, EntryRow, newId, Segmented, ShareList, Sheet, todayISO, useFmt } from '../ui'
import { categoryOptions } from './EntryForm'

export function GroupForm({ initial, categories, hidden, onSave, onClose }: { initial?: ExpenseGroup; categories: Category[]; hidden: string[]; onSave: (g: ExpenseGroup) => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [category, setCategory] = useState(initial?.category ?? (hidden.includes('expense:Travel') ? '' : 'Travel'))
  const [startDate, setStartDate] = useState(initial?.startDate ?? todayISO())
  const [endDate, setEndDate] = useState(initial?.endDate ?? '')
  const [budget, setBudget] = useState(initial?.budget ? String(initial.budget / 100) : '')
  const [note, setNote] = useState(initial?.note ?? '')
  const [closed, setClosed] = useState(initial?.closed ? 'closed' : 'open')
  const [error, setError] = useState('')
  const options = categoryOptions('expense', categories, hidden, initial?.category)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const budgetValue = budget.trim() ? Number(budget.replace(/,/g, '')) : undefined
    if (budgetValue !== undefined && (!Number.isFinite(budgetValue) || budgetValue < 0)) { setError('Enter a budget in rupees, or leave it empty.'); return }
    try {
      await onSave({ id: initial?.id ?? newId(), createdAt: initial?.createdAt ?? new Date().toISOString(), title, category, startDate: startDate || undefined, endDate: endDate || undefined, budget: budgetValue !== undefined ? rupeesToPaise(budgetValue) : undefined, note: note.trim() || undefined, closed: closed === 'closed' })
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save this group.') }
  }
  return <Sheet title={initial ? 'Edit group' : 'New expense group'} onClose={onClose} footer={<button type="submit" form="group-form" className="btn primary grow"><Check size={17} />{initial ? 'Save changes' : 'Create group'}</button>}>
    <form id="group-form" className="form" onSubmit={submit} noValidate>
      {!initial && <p className="hint lead">Bundle related spending, like a trip or a wedding, into one line. Each item keeps its own category for your insights.</p>}
      <label><span className="label">Name</span><input autoFocus={!initial} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Goa trip" /></label>
      <fieldset><legend className="label">Default category</legend><div className="chips wrap">{options.map(o => <Chip key={o} selected={category === o} onClick={() => setCategory(o)}>{o}</Chip>)}</div><p className="hint">Used for items you add without picking a category.</p></fieldset>
      <div className="two"><label><span className="label">Starts</span><input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} /></label><label><span className="label">Ends <span className="optional">optional</span></span><input type="date" value={endDate} min={startDate} onChange={e => setEndDate(e.target.value)} /></label></div>
      <label><span className="label">Budget <span className="optional">optional</span></span><span className="amount-box small"><span aria-hidden>₹</span><input inputMode="decimal" value={budget} onChange={e => setBudget(e.target.value)} placeholder="No limit" aria-label="Budget in rupees" /></span></label>
      <label><span className="label">Note <span className="optional">optional</span></span><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} /></label>
      {initial && <div><span className="label">Status</span><Segmented label="Group status" value={closed} onChange={setClosed} options={[{ value: 'open', label: 'Ongoing' }, { value: 'closed', label: 'Finished' }]} /></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  </Sheet>
}

export function GroupView({ group, entries, allEntries, groups, onBack, onAdd, onEdit, onOpenEntry, onSettle, onToggleClosed, onDelete }: { group: ExpenseGroup; entries: Entry[]; allEntries: Entry[]; groups: Map<string, ExpenseGroup>; onBack: () => void; onAdd: () => void; onEdit: () => void; onOpenEntry: (e: Entry) => void; onSettle: (e: Entry) => void; onToggleClosed: () => void; onDelete: (mode: 'keep-entries' | 'delete-entries') => void }) {
  const fmt = useFmt()
  const [confirm, setConfirm] = useState(false)
  const stats = groupStats(group, entries, groups, todayISO())
  const color = categoryColors(allEntries, groups)
  const budgetUse = group.budget ? stats.total / group.budget : null
  const range = group.startDate ? `${shortDate(group.startDate)}${group.endDate ? ` – ${shortDate(group.endDate)}` : ' onwards'}` : 'No dates set'
  return <div className="stack">
    <button className="back" onClick={onBack}><ArrowLeft size={17} />Activity</button>
    <section className="card group-hero">
      <div className="group-title"><span className="row-icon group big"><FolderOpen size={20} /></span><div><h2>{group.title}</h2><p>{range} · {group.closed ? 'Finished' : 'Ongoing'}</p></div></div>
      <div className="group-total"><span>Total spent</span><strong>{fmt(stats.total)}</strong>{stats.unpaid > 0 && <small>{fmt(stats.unpaid)} still unpaid</small>}</div>
      {budgetUse !== null && <div className="budget"><div className="budget-track"><span className={budgetUse > 1 ? 'over' : ''} style={{ width: `${Math.min(100, budgetUse * 100)}%` }} /></div><p>{budgetUse > 1 ? <b className="warn-text">{fmt(stats.total - group.budget!)} over</b> : <b>{fmt(group.budget! - stats.total)} left</b>} of {fmt(group.budget!)} budget</p></div>}
      <dl className="mini-stats"><div><dt>Items</dt><dd>{stats.count}</dd></div><div><dt>Days</dt><dd>{stats.days ?? '–'}</dd></div><div><dt>Per day</dt><dd>{stats.perDay !== null ? fmt(stats.perDay) : '–'}</dd></div></dl>
      {group.note && <p className="group-note">{group.note}</p>}
      <div className="actions-row"><button className="btn primary grow" onClick={onAdd}><Plus size={17} />Add expense</button><button className="btn soft" onClick={onEdit} aria-label="Edit group"><Pencil size={16} /><span className="hide-xs">Edit</span></button><button className="btn soft" onClick={onToggleClosed}>{group.closed ? <Unlock size={16} /> : <Lock size={16} />}<span className="hide-xs">{group.closed ? 'Reopen' : 'Finish'}</span></button></div>
    </section>

    {stats.byCategory.length > 0 && <section className="card"><h3 className="card-title">Where it went</h3><ShareList items={stats.byCategory} color={color} /></section>}

    <section className="card">
      <h3 className="card-title">Items</h3>
      {stats.byDay.length ? stats.byDay.map(([day, list]) => <div key={day} className="day-block"><div className="day-head"><span>{new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span><span>{fmt(list.reduce((n, e) => n + e.amount, 0))}</span></div>{list.map(e => <EntryRow key={e.id} entry={e} groups={groups} onOpen={onOpenEntry} onSettle={onSettle} showDate={false} showGroup={false} />)}</div>)
        : <EmptyState icon={<FolderOpen size={22} />} title="Nothing in this group yet" copy="Add each expense as it happens: meals, cabs, tickets. The group adds them up for you." action="Add the first expense" onAction={onAdd} />}
    </section>

    <section className="card danger-zone">
      {confirm ? <><p>Delete <b>{group.title}</b>? You can keep its {stats.count} expense{stats.count === 1 ? '' : 's'} as ordinary entries, or delete them too.</p><div className="actions-row wrap"><button className="btn ghost" onClick={() => setConfirm(false)}>Cancel</button><button className="btn soft" onClick={() => onDelete('keep-entries')}>Delete group, keep expenses</button>{stats.count > 0 && <button className="btn danger" onClick={() => onDelete('delete-entries')}><Trash2 size={16} />Delete everything</button>}</div></>
        : <button className="btn ghost danger-text" onClick={() => setConfirm(true)}><Trash2 size={16} />Delete group</button>}
    </section>
  </div>
}
