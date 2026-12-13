import { useMemo, useState, type FormEvent } from 'react'
import { Check, Plus, Trash2 } from 'lucide-react'
import { categoryForEntry, rupeesToPaise, visibleCategories, type Category, type Entry, type EntryKind, type EntryStatus, type ExpenseGroup } from '../model'
import { Chip, newId, Segmented, Sheet, todayISO } from '../ui'

export interface EntryFormProps {
  /** The entry being edited; omit to add a new one. */
  initial?: Entry
  /** Starting values for a new entry, such as the group it is added from. */
  preset?: Partial<Entry>
  categories: Category[]
  /** Built-in categories you've hidden. */
  hidden: string[]
  /** Your payment methods, in order. */
  methods: string[]
  groups: ExpenseGroup[]
  onSave: (entry: Entry) => Promise<void>
  onDelete?: (id: string) => Promise<void>
  onAddCategory: (kind: EntryKind, name: string) => Promise<Category>
  onCreateGroup: (title: string) => Promise<ExpenseGroup>
  onClose: () => void
}

export function categoryOptions(kind: EntryKind, categories: Category[], hidden: string[], current?: string) {
  const unique = visibleCategories(kind, categories, hidden)
  if (current && current !== 'Other' && !unique.some(n => n.toLowerCase() === current.toLowerCase())) unique.push(current)
  return [...unique, 'Other']
}
const toRupees = (paise?: number) => paise ? String(paise / 100) : ''

export function EntryForm({ initial, preset, categories, hidden, methods, groups, onSave, onDelete, onAddCategory, onCreateGroup, onClose }: EntryFormProps) {
  const start = { ...preset, ...initial }
  const [kind, setKind] = useState<EntryKind>(start.kind ?? 'expense')
  const [amount, setAmount] = useState(toRupees(start.amount))
  const [title, setTitle] = useState(start.title ?? '')
  const [category, setCategory] = useState(start.category ?? '')
  const [otherLabel, setOtherLabel] = useState('')
  const [newCategory, setNewCategory] = useState<string | null>(null)
  const [date, setDate] = useState(start.date ?? todayISO())
  const [status, setStatus] = useState<EntryStatus>(start.status ?? (kind === 'income' ? 'received' : 'paid'))
  const [method, setMethod] = useState<string | undefined>(start.paymentMethod)
  const [groupId, setGroupId] = useState<string | undefined>(start.groupId)
  const [newGroup, setNewGroup] = useState<string | null>(null)
  const [note, setNote] = useState(start.note ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const options = useMemo(() => categoryOptions(kind, categories, hidden, initial?.kind === kind ? initial.category : undefined), [kind, categories, hidden, initial])
  const groupChoices = groups.filter(g => !g.closed || g.id === groupId)
  const group = groups.find(g => g.id === groupId)

  function switchKind(next: EntryKind) {
    if (next === kind) return
    setKind(next)
    setStatus(next === 'income' ? (status === 'unpaid' ? 'pending' : 'received') : (status === 'pending' ? 'unpaid' : 'paid'))
    if (!categoryOptions(next, categories, hidden).includes(category)) setCategory('')
    if (next === 'income') setGroupId(undefined)
  }
  async function addCategory() {
    try { const item = await onAddCategory(kind, newCategory ?? ''); setCategory(item.name); setNewCategory(null); setError('') }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not add that category.') }
  }
  async function addGroup() {
    if (!newGroup?.trim()) { setError('Give the new group a name.'); return }
    try { const g = await onCreateGroup(newGroup); setGroupId(g.id); setNewGroup(null); setError('') }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not create that group.') }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = Number(amount.replace(/,/g, ''))
    if (!amount.trim() || !Number.isFinite(value) || value <= 0) { setError('Enter an amount greater than zero.'); return }
    if (!title.trim()) { setError('Give this entry a name, like “Dinner at the beach”.'); return }
    setSaving(true)
    try {
      await onSave({ id: initial?.id ?? newId(), kind, title, amount: rupeesToPaise(value), category: categoryForEntry(category, otherLabel), date, status, paymentMethod: method, groupId: kind === 'expense' ? groupId : undefined, note })
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save this entry.'); setSaving(false) }
  }

  const footer = confirmDelete
    ? <><span className="foot-note">Delete “{initial?.title}” for good?</span><button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)}>Keep</button><button type="button" className="btn danger" onClick={() => void onDelete?.(initial!.id)}><Trash2 size={16} />Delete</button></>
    : <>{initial && onDelete && <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}><Trash2 size={16} />Delete</button>}<button type="submit" form="entry-form" className="btn primary grow" disabled={saving}><Check size={17} />{initial ? 'Save changes' : kind === 'income' ? 'Add income' : 'Add expense'}</button></>

  return <Sheet title={initial ? 'Edit entry' : group ? `Add to ${group.title}` : 'Add an entry'} onClose={onClose} footer={footer}>
    <form id="entry-form" className="form" onSubmit={submit} noValidate>
      <Segmented label="Entry type" value={kind} onChange={switchKind} options={[{ value: 'expense', label: 'Money out' }, { value: 'income', label: 'Money in' }]} />
      <label className="amount-field"><span className="label">Amount</span><span className="amount-box"><span aria-hidden>₹</span><input autoFocus={!initial} inputMode="decimal" enterKeyHint="next" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" aria-label="Amount in rupees" /></span></label>
      <label><span className="label">What was it?</span><input value={title} onChange={e => setTitle(e.target.value)} placeholder={kind === 'expense' ? 'e.g. Dinner at the beach' : 'e.g. Freelance project'} enterKeyHint="done" /></label>

      <fieldset><legend className="label">Category</legend>
        <div className="chips wrap">{options.map(o => <Chip key={o} selected={category === o} onClick={() => setCategory(category === o ? '' : o)}>{o}</Chip>)}<button type="button" className="chip add" onClick={() => setNewCategory(newCategory === null ? '' : null)}><Plus size={14} />New</button></div>
        {category === 'Other' && <input className="mt" value={otherLabel} onChange={e => setOtherLabel(e.target.value)} placeholder="Name it (optional), e.g. Gifts" aria-label="Other category name" />}
        {newCategory !== null && <div className="inline-add"><input autoFocus value={newCategory} onChange={e => setNewCategory(e.target.value)} placeholder={kind === 'expense' ? 'e.g. Pet care' : 'e.g. Bonus'} aria-label="New category name" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void addCategory() } }} /><button type="button" className="btn soft" onClick={() => void addCategory()}>Save</button></div>}
        {kind === 'expense' && group && !category && <p className="hint">Counts as {group.category || 'Uncategorised'}, the group’s category, unless you pick one.</p>}
      </fieldset>

      {kind === 'expense' && <fieldset><legend className="label">Group <span className="optional">optional</span></legend>
        <div className="chips wrap"><Chip selected={!groupId} onClick={() => setGroupId(undefined)}>None</Chip>{groupChoices.map(g => <Chip key={g.id} selected={groupId === g.id} onClick={() => setGroupId(g.id)}>{g.title}</Chip>)}<button type="button" className="chip add" onClick={() => setNewGroup(newGroup === null ? '' : null)}><Plus size={14} />New group</button></div>
        {newGroup !== null && <div className="inline-add"><input autoFocus value={newGroup} onChange={e => setNewGroup(e.target.value)} placeholder="e.g. Goa trip" aria-label="New group name" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void addGroup() } }} /><button type="button" className="btn soft" onClick={() => void addGroup()}>Create</button></div>}
      </fieldset>}

      <div className="two">
        <label><span className="label">Date</span><input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <div><span className="label">Status</span><Segmented label="Status" value={status} onChange={setStatus} options={kind === 'income' ? [{ value: 'received', label: 'Received' }, { value: 'pending', label: 'Expected' }] : [{ value: 'paid', label: 'Paid' }, { value: 'unpaid', label: 'Unpaid' }]} /></div>
      </div>
      <p className="hint">Only {kind === 'income' ? 'received income' : 'paid expenses'} change your available cash.</p>

      <fieldset><legend className="label">Paid with <span className="optional">optional</span></legend>
        <div className="chips wrap">{(method && !methods.includes(method) ? [...methods, method] : methods).map(m => <Chip key={m} selected={method === m} onClick={() => setMethod(method === m ? undefined : m)}>{m}</Chip>)}</div>
      </fieldset>
      <label><span className="label">Note <span className="optional">optional</span></span><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Anything worth remembering" /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  </Sheet>
}
