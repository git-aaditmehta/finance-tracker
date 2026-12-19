import { useState, type FormEvent, type ReactNode } from 'react'
import { Banknote, Check, ChevronDown, ChevronUp, Download, Pencil, Plus, RefreshCw, ShieldCheck, Tags, Trash2, Upload } from 'lucide-react'
import { DEFAULT_CATEGORIES, money, rupeesToPaise, visibleCategories, type Bill, type Category, type Entry, type EntryKind, type Goal, type GoalKind, type Salary, type Settings } from '../model'
import { Chip, newId, Segmented, Sheet, todayISO, useFmt } from '../ui'

const parse = (v: string) => Number(v.replace(/,/g, ''))

export function SubmitFoot({ form, label }: { form: string; label: string }) { return <button type="submit" form={form} className="btn primary grow"><Check size={17} />{label}</button> }
export function Err({ text }: { text: string }) { return text ? <p className="form-error" role="alert">{text}</p> : null }
export function AmountInput({ value, onChange, label = 'Amount', autoFocus, placeholder = '0' }: { value: string; onChange: (v: string) => void; label?: string; autoFocus?: boolean; placeholder?: string }) {
  return <label><span className="label">{label}</span><span className="amount-box small"><span aria-hidden>₹</span><input autoFocus={autoFocus} inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={`${label} in rupees`} /></span></label>
}

/** Monthly amount needed to reach a goal by its date, or null without a date. */
export function monthlyNeeded(goal: Pick<Goal, 'target' | 'saved' | 'targetDate'>, today: string) {
  if (!goal.targetDate || goal.saved >= goal.target) return null
  const [ty, tm] = goal.targetDate.split('-').map(Number), [y, m] = today.split('-').map(Number)
  const months = Math.max(1, (ty - y) * 12 + (tm - m))
  return { months, amount: Math.ceil((goal.target - goal.saved) / months / 100) * 100, past: goal.targetDate < today }
}

export function GoalForm({ initial, multiplier: defaultMultiplier, unallocated, onSave, onDelete, onClose }: { initial?: Goal; multiplier: number; unallocated: number; onSave: (g: Goal, multiplier?: number) => Promise<void>; onDelete?: () => void; onClose: () => void }) {
  const fmt = useFmt()
  const [title, setTitle] = useState(initial?.title ?? ''), [kind, setKind] = useState<GoalKind>(initial?.kind ?? 'goal')
  const [amount, setAmount] = useState(initial ? String(initial.target / 100) : ''), [saved, setSaved] = useState(initial ? String(initial.saved / 100) : '0')
  const [multiplier, setMultiplier] = useState(String(defaultMultiplier)), [targetDate, setTargetDate] = useState(initial?.targetDate ?? ''), [err, setErr] = useState('')
  const n = parse(amount), m = Math.min(100, Math.max(1, Number(multiplier) || defaultMultiplier))
  // A new luxury goal's target is the price times the multiplier; once created you edit the target itself.
  const scaled = !initial && kind === 'luxury'
  const target = rupeesToPaise(n || 0) * (scaled ? m : 1)
  const savedPaise = rupeesToPaise(parse(saved) || 0)
  const plan = monthlyNeeded({ target, saved: savedPaise, targetDate: targetDate || undefined }, todayISO())
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || !n || n <= 0) { setErr('Add a name and an amount greater than zero.'); return }
    const s = parse(saved)
    if (!Number.isFinite(s) || s < 0) { setErr('Saved so far must be 0 or more.'); return }
    if (savedPaise > target) { setErr(`Saved so far can’t be more than the target of ${fmt(target)}.`); return }
    if (savedPaise - (initial?.saved ?? 0) > unallocated) { setErr(`You can set aside up to ${fmt((initial?.saved ?? 0) + unallocated)}: that’s the cash not already in other goals.`); return }
    try { await onSave({ id: initial?.id ?? newId(), title: title.trim(), target, saved: savedPaise, kind, targetDate: targetDate || undefined, color: initial?.color }, scaled ? m : undefined) }
    catch (error) { setErr(error instanceof Error ? error.message : 'Could not save this goal.') }
  }
  const footer = <>{initial && onDelete && <button type="button" className="btn ghost danger-text" onClick={onDelete}><Trash2 size={16} />Delete</button>}<SubmitFoot form="goal-form" label={initial ? 'Save changes' : 'Create goal'} /></>
  return <Sheet title={initial ? 'Edit goal' : 'New savings goal'} onClose={onClose} footer={footer}>
    <form id="goal-form" className="form" onSubmit={submit} noValidate>
      <Segmented label="Goal type" value={kind} onChange={setKind} options={[{ value: 'goal', label: 'Financial goal' }, { value: 'luxury', label: 'Luxury purchase' }]} />
      <label><span className="label">Name</span><input autoFocus={!initial} value={title} onChange={e => setTitle(e.target.value)} placeholder={kind === 'goal' ? 'e.g. Emergency fund' : 'e.g. New watch'} /></label>
      <AmountInput label={scaled ? 'Purchase price' : kind === 'luxury' ? 'Savings milestone' : 'Target amount'} value={amount} onChange={setAmount} />
      {scaled && <><label><span className="label">Save this many times the price first</span><input inputMode="numeric" value={multiplier} onChange={e => setMultiplier(e.target.value)} /></label><p className="hint">Savings milestone: <b>{money(target)}</b>. Buy it once your savings reach {m}× the price.</p></>}
      <div className="two">
        <AmountInput label="Saved so far" value={saved} onChange={setSaved} />
        <label><span className="label">Target date <span className="optional">optional</span></span><input type="date" value={targetDate} onChange={e => setTargetDate(e.target.value)} /></label>
      </div>
      {plan && <p className="hint">{plan.past ? 'This date has passed. ' : ''}Set aside about <b>{fmt(plan.amount)}</b> a month for {plan.months} month{plan.months === 1 ? '' : 's'} to get there.</p>}
      <p className="hint">Goal savings are a share of your cash, not extra money. You have {fmt(unallocated)} not yet set aside.</p>
      <Err text={err} />
    </form>
  </Sheet>
}

export function BillForm({ initial, categoryChoices, onSave, onDelete, onClose }: { initial?: Bill; categoryChoices: string[]; onSave: (b: Bill) => Promise<void>; onDelete?: () => void; onClose: () => void }) {
  const [active, setActive] = useState(initial?.active === false ? 'paused' : 'active')
  const [title, setTitle] = useState(initial?.title ?? ''), [amount, setAmount] = useState(initial ? String(initial.amount / 100) : ''), [category, setCategory] = useState(initial?.category ?? (categoryChoices.includes('Bills') ? 'Bills' : categoryChoices[0] ?? 'Other')), [cadence, setCadence] = useState<Bill['cadence']>(initial?.cadence ?? 'monthly'), [dueDay, setDueDay] = useState(String(initial?.dueDay ?? 1)), [err, setErr] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    const n = parse(amount), d = Number(dueDay)
    if (!title.trim() || !n || n <= 0) { setErr('Add a name and an amount greater than zero.'); return }
    if (!Number.isInteger(d) || d < 1 || d > 31) { setErr('Pick a due day between 1 and 31.'); return }
    await onSave({ id: initial?.id ?? newId(), title: title.trim(), amount: rupeesToPaise(n), category, cadence, dueDay: d, active: active === 'active' })
  }
  return <Sheet title={initial ? 'Edit bill' : 'Add a bill or subscription'} onClose={onClose} footer={<>{initial && onDelete && <button type="button" className="btn ghost danger-text" onClick={onDelete}><Trash2 size={16} />Delete</button>}<SubmitFoot form="bill-form" label={initial ? 'Save changes' : 'Add bill'} /></>}>
    <form id="bill-form" className="form" onSubmit={submit} noValidate>
      <label><span className="label">Name</span><input autoFocus={!initial} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Phone plan" /></label>
      <AmountInput value={amount} onChange={setAmount} />
      <fieldset><legend className="label">Category</legend><div className="chips wrap">{(initial && !categoryChoices.includes(initial.category) ? [...categoryChoices, initial.category] : [...categoryChoices, 'Other']).map(c => <Chip key={c} selected={category === c} onClick={() => setCategory(c)}>{c}</Chip>)}</div></fieldset>
      <div className="two"><div><span className="label">Repeats</span><Segmented label="Repeats" value={cadence} onChange={setCadence} options={[{ value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }]} /></div><label><span className="label">Due day</span><input inputMode="numeric" value={dueDay} onChange={e => setDueDay(e.target.value)} /></label></div>
      {initial && <div><span className="label">Status</span><Segmented label="Bill status" value={active} onChange={setActive} options={[{ value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }]} /><p className="hint mt">Paused bills stay listed but don’t count in your monthly commitment.</p></div>}
      <Err text={err} />
    </form>
  </Sheet>
}

export function SalaryForm({ initial, onSave, onRemove, onClose }: { initial?: Salary; onSave: (s: Salary) => Promise<void>; onRemove?: () => void; onClose: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? 'Monthly salary'), [amount, setAmount] = useState(initial ? String(initial.amount / 100) : ''), [day, setDay] = useState(String(initial?.day ?? 1)), [err, setErr] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    const n = parse(amount)
    if (!n || n <= 0) { setErr('Enter your salary amount.'); return }
    try { await onSave({ id: initial?.id ?? newId(), title: title.trim() || 'Monthly salary', amount: rupeesToPaise(n), day: Math.min(31, Math.max(1, Number(day) || 1)), active: true, lastReceived: initial?.lastReceived }) }
    catch (error) { setErr(error instanceof Error ? error.message : 'Could not save salary.') }
  }
  return <Sheet title="Monthly salary" onClose={onClose} footer={<>{initial && onRemove && <button type="button" className="btn ghost danger-text" onClick={onRemove}><Trash2 size={16} />Remove</button>}<SubmitFoot form="salary-form" label="Save salary" /></>}>
    <form id="salary-form" className="form" onSubmit={submit} noValidate>
      <AmountInput autoFocus value={amount} onChange={setAmount} />
      <div className="two"><label><span className="label">Name</span><input value={title} onChange={e => setTitle(e.target.value)} /></label><label><span className="label">Arrives on day</span><input inputMode="numeric" value={day} onChange={e => setDay(e.target.value)} /></label></div>
      <p className="hint">You’ll get a reminder on that day. It counts as cash only once you mark it received.</p>
      <Err text={err} />
    </form>
  </Sheet>
}

export function InvestmentForm({ value, onSave, onClose }: { value: number; onSave: (paise: number) => Promise<void>; onClose: () => void }) {
  const [amount, setAmount] = useState(value ? String(value / 100) : ''), [err, setErr] = useState('')
  async function submit(e: FormEvent) { e.preventDefault(); const n = parse(amount); if (amount.trim() === '' || !Number.isFinite(n) || n < 0 || !/^\d+(\.\d{1,2})?$/.test(amount.replace(/[,\s]/g, ''))) { setErr('Enter the current total value, or 0.'); return } await onSave(rupeesToPaise(n)) }
  return <Sheet title="Other investments" onClose={onClose} footer={<SubmitFoot form="inv-form" label="Save value" />}>
    <form id="inv-form" className="form" onSubmit={submit} noValidate><AmountInput autoFocus label="Current total value" value={amount} onChange={setAmount} /><p className="hint">FDs, stocks, gold or anything else, as one total. Leave out your mutual funds; they’re tracked separately and added for you. Use 0 if you have nothing else.</p><Err text={err} /></form>
  </Sheet>
}

export function SettingsSheet({ settings, onSave, onToggle, onExport, onRestore, onClear, onRefresh, onCategories, onSalary, onClose }: { settings: Settings; onSave: (openingCash: number, multiplier: number) => Promise<void>; onToggle: (patch: Partial<Settings>) => Promise<void>; onExport: () => void; onRestore: (f?: File) => void; onClear: () => void; onRefresh: () => void; onCategories: () => void; onSalary: () => void; onClose: () => void }) {
  const [opening, setOpening] = useState(String(settings.openingCash / 100)), [multiplier, setMultiplier] = useState(String(settings.luxuryMultiplier)), [err, setErr] = useState('')
  async function submit(e: FormEvent) { e.preventDefault(); const o = parse(opening), m = Number(multiplier); if (!Number.isFinite(o) || o < 0 || !(m >= 1 && m <= 100)) { setErr('Enter a starting cash of 0 or more, and a multiplier from 1 to 100.'); return } await onSave(rupeesToPaise(o), m) }
  return <Sheet title="Settings" onClose={onClose} footer={<SubmitFoot form="settings-form" label="Save settings" />}>
    <form id="settings-form" className="form" onSubmit={submit} noValidate>
      <AmountInput label="Cash you started with" value={opening} onChange={setOpening} />
      <p className="hint">Paid and received entries are added to this to give your available cash.</p>
      <label><span className="label">Default luxury multiplier</span><input inputMode="numeric" value={multiplier} onChange={e => setMultiplier(e.target.value)} /></label>
      <Err text={err} />
    </form>
    <div className="settings-data">
      <h3 className="card-title">Customise</h3>
      <button className="list-action" onClick={onCategories}><Tags size={18} />Categories & payment methods</button>
      <button className="list-action" onClick={onSalary}><Banknote size={18} />Monthly salary</button>
    </div>
    <div className="settings-data">
      <h3 className="card-title">SIP options</h3>
      <Toggle label="Ask before adding each SIP" hint="Off: each instalment is added on its date. On: the app asks “did it go through?” first." on={!!settings.sipAsk} onChange={v => void onToggle({ sipAsk: v })} />
      <Toggle label="Advanced SIP controls" hint="Skip a month, step up, change one month, pause or stop." on={!!settings.sipAdvanced} onChange={v => void onToggle({ sipAdvanced: v })} />
    </div>
    <div className="settings-data">
      <h3 className="card-title">Your data</h3>
      <p className="hint"><ShieldCheck size={15} /> Everything stays on this device. Export a backup now and then, and always before clearing data or switching phones.</p>
      <button className="list-action" onClick={onExport}><Download size={18} />Export backup</button>
      <label className="list-action"><Upload size={18} />Restore from backup<input type="file" accept="application/json,.json" className="sr-only" onChange={e => onRestore(e.target.files?.[0])} /></label>
      <button className="list-action" onClick={onRefresh}><RefreshCw size={18} />Check for app update</button>
      <button className="list-action danger-text" onClick={onClear}><Trash2 size={18} />Clear all data on this device</button>
    </div>
  </Sheet>
}

/** An on/off switch row. */
export function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} className="toggle-row" onClick={() => onChange(!on)}>
    <span className="toggle-text"><b>{label}</b>{hint && <small>{hint}</small>}</span>
    <span className={`switch ${on ? 'on' : ''}`} aria-hidden><span /></span>
  </button>
}

export function AllocateSheet({ goal, available, onSave, onClose }: { goal: Goal; available: number; onSave: (paise: number) => Promise<void>; onClose: () => void }) {
  const fmt = useFmt()
  const [amount, setAmount] = useState(''), [err, setErr] = useState('')
  async function submit(e: FormEvent) { e.preventDefault(); const p = rupeesToPaise(parse(amount)); if (!(p > 0) || p > goal.target - goal.saved || p > available) { setErr(`Enter up to ${fmt(Math.min(goal.target - goal.saved, available))}.`); return } await onSave(p) }
  return <Sheet title={`Add savings to ${goal.title}`} onClose={onClose} footer={<SubmitFoot form="alloc-form" label="Add savings" />}>
    <form id="alloc-form" className="form" onSubmit={submit} noValidate><p className="hint lead">{fmt(goal.target - goal.saved)} to go. You have {fmt(available)} of cash not yet set aside.</p><AmountInput autoFocus value={amount} onChange={setAmount} /><Err text={err} /></form>
  </Sheet>
}

export function SettleSheet({ entry, onConfirm, onClose }: { entry: Entry; onConfirm: () => Promise<void>; onClose: () => void }) {
  const fmt = useFmt(), income = entry.kind === 'income'
  return <Confirm title={income ? 'Money received?' : 'Bill paid?'} onClose={onClose} confirmLabel={income ? 'Yes, received' : 'Yes, paid'} onConfirm={onConfirm}>
    <p>Did you {income ? 'receive' : 'pay'} <b>{fmt(entry.amount)}</b> for <b>{entry.title}</b>? The date changes to today and your cash updates.</p>
  </Confirm>
}

export function Confirm({ title, children, confirmLabel, onConfirm, onClose, danger = false }: { title: string; children: ReactNode; confirmLabel: string; onConfirm: () => Promise<void> | void; onClose: () => void; danger?: boolean }) {
  return <Sheet title={title} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className={`btn grow ${danger ? 'danger' : 'primary'}`} onClick={() => void onConfirm()}>{danger ? <Trash2 size={16} /> : <Check size={17} />}{confirmLabel}</button></>}>
    <div className="confirm-copy">{children}</div>
  </Sheet>
}

type ListItem = { name: string; builtIn: boolean; count: number }
/** One editable row: rename in place, or remove after a confirm. */
function ListRow({ item, onRename, onRemove, extra }: { item: ListItem; onRename?: (to: string) => Promise<void>; onRemove?: () => Promise<void>; extra?: ReactNode }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'confirm'>('view')
  const [name, setName] = useState(item.name)
  const [err, setErr] = useState('')
  const run = async (fn: () => Promise<void>) => { try { await fn(); setMode('view'); setErr('') } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.') } }
  return <li>
    {mode === 'edit' ? <form className="inline-add" onSubmit={e => { e.preventDefault(); void run(() => onRename!(name)) }}><input autoFocus value={name} onChange={e => setName(e.target.value)} aria-label={`New name for ${item.name}`} /><button type="button" className="btn ghost small" onClick={() => { setMode('view'); setName(item.name); setErr('') }}>Cancel</button><button className="btn soft small">Save</button></form>
      : mode === 'confirm' ? <div className="cat-confirm"><span>Remove <b>{item.name}</b>?{item.count > 0 && ` ${item.count} entr${item.count === 1 ? 'y keeps' : 'ies keep'} the label.`}{item.builtIn && ' You can bring it back later.'}</span><span className="cat-confirm-actions"><button className="btn ghost small" onClick={() => setMode('view')}>Keep</button><button className="btn danger small" onClick={() => void run(onRemove!)}>Remove</button></span></div>
        : <><span className="cat-name">{item.name}<small>{item.count} entr{item.count === 1 ? 'y' : 'ies'}{item.builtIn ? ' · built in' : ''}</small></span>{extra}{onRename && <button className="icon-button quiet" onClick={() => setMode('edit')} aria-label={`Rename ${item.name}`}><Pencil size={16} /></button>}{onRemove && <button className="icon-button quiet" onClick={() => setMode('confirm')} aria-label={`Remove ${item.name}`}><Trash2 size={16} /></button>}</>}
    {err && <p className="form-error mt" role="alert">{err}</p>}
  </li>
}

/** Every category and payment method in one place: rename (updating past entries), remove, restore, add. */
export function CustomiseSheet({ categories, hidden, methods, usage, methodUsage, onAddCategory, onRenameCategory, onRemoveCategory, onRestoreCategory, onAddMethod, onRenameMethod, onRemoveMethod, onMoveMethod, onClose }: {
  categories: Category[]; hidden: string[]; methods: string[]; usage: Map<string, number>; methodUsage: Map<string, number>
  onAddCategory: (kind: EntryKind, name: string) => Promise<unknown>; onRenameCategory: (kind: EntryKind, from: string, to: string) => Promise<void>; onRemoveCategory: (kind: EntryKind, name: string) => Promise<void>; onRestoreCategory: (kind: EntryKind, name: string) => Promise<void>
  onAddMethod: (name: string) => Promise<void>; onRenameMethod: (from: string, to: string) => Promise<void>; onRemoveMethod: (name: string) => Promise<void>; onMoveMethod: (name: string, by: -1 | 1) => Promise<void>; onClose: () => void
}) {
  const [tab, setTab] = useState<'expense' | 'income' | 'methods'>('expense')
  const [adding, setAdding] = useState('')
  const [err, setErr] = useState('')
  const add = async () => { try { if (tab === 'methods') await onAddMethod(adding); else await onAddCategory(tab, adding); setAdding(''); setErr('') } catch (e) { setErr(e instanceof Error ? e.message : 'Could not add that.') } }
  const kind = tab === 'methods' ? null : tab
  const visible: ListItem[] = kind ? [...visibleCategories(kind, categories, hidden).map(name => ({ name, builtIn: DEFAULT_CATEGORIES[kind].includes(name) && !categories.some(c => c.kind === kind && c.name === name), count: usage.get(`${kind}:${name}`) ?? 0 }))] : []
  const hiddenHere = kind ? DEFAULT_CATEGORIES[kind].filter(n => hidden.includes(`${kind}:${n}`)) : []
  return <Sheet title="Categories & payment methods" onClose={onClose}>
    <div className="form">
      <Segmented label="List" value={tab} onChange={t => { setTab(t); setAdding(''); setErr('') }} options={[{ value: 'expense', label: 'Spending' }, { value: 'income', label: 'Income' }, { value: 'methods', label: 'Paid with' }]} />
      {kind ? <>
        <ul className="cat-manage">{visible.map(item => <ListRow key={item.name} item={item} onRename={to => onRenameCategory(kind, item.name, to)} onRemove={() => onRemoveCategory(kind, item.name)} />)}
          <li><span className="cat-name">Other<small>{usage.get(`${kind}:Other`) ?? 0} entries · always available</small></span></li></ul>
        {hiddenHere.length > 0 && <section><h3 className="facet-title">Hidden</h3><div className="chips wrap">{hiddenHere.map(n => <button key={n} type="button" className="chip add" onClick={() => void onRestoreCategory(kind, n).catch(e => setErr(e instanceof Error ? e.message : 'Could not restore.'))}><Plus size={14} />{n}</button>)}</div><p className="hint mt">Tap to bring a hidden built-in category back.</p></section>}
        <p className="hint">Renaming updates every entry, group and bill that uses the category, including past ones.</p>
      </> : <>
        <ul className="cat-manage">{methods.map((m, i) => <ListRow key={m} item={{ name: m, builtIn: false, count: methodUsage.get(m) ?? 0 }} onRename={to => onRenameMethod(m, to)} onRemove={() => onRemoveMethod(m)} extra={<span className="move"><button className="icon-button quiet" disabled={i === 0} onClick={() => void onMoveMethod(m, -1)} aria-label={`Move ${m} up`}><ChevronUp size={16} /></button><button className="icon-button quiet" disabled={i === methods.length - 1} onClick={() => void onMoveMethod(m, 1)} aria-label={`Move ${m} down`}><ChevronDown size={16} /></button></span>} />)}</ul>
        <p className="hint">Add your cards, wallets or accounts, e.g. “HDFC card” or “Paytm”. Renaming updates past entries too.</p>
      </>}
      <form className="inline-add" onSubmit={e => { e.preventDefault(); void add() }}><input value={adding} onChange={e => setAdding(e.target.value)} placeholder={tab === 'methods' ? 'New payment method' : tab === 'expense' ? 'New spending category' : 'New income category'} aria-label="New name" /><button className="btn soft"><Plus size={15} />Add</button></form>
      {err && <p className="form-error" role="alert">{err}</p>}
    </div>
  </Sheet>
}
