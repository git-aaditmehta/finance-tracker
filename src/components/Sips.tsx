import { useMemo, useState, type FormEvent } from 'react'
import { Check, ChevronRight, Pause, Play, Plus, Repeat, Square, Trash2, Undo2 } from 'lucide-react'
import type { MutualFund } from '../funds'
import { planLabel, tidyNav, parseDecimal } from '../funds'
import { addMonths, amountFor, monthKey, nextInstalment, runsToConfirm, sipDate, sipUnits, stampDuty, upcoming, type Sip, type SipRun } from '../sip'
import { monthLabel, shortDate } from '../analytics'
import { Chip, EmptyState, Sheet, newId, ordinal, useFmt } from '../ui'
import { AmountInput, Err } from './Forms'

const DONT = '__dont__'
const toPaise = (text: string) => { const v = parseDecimal(text.replace(/[,\s]/g, ''), 2); return v === null ? null : Number(v) }
const rupees = (paise: number) => (paise / 100).toFixed(2).replace(/\.00$/, '')

export function sipStatus(sip: Sip, today: string) {
  if (sip.end && sip.end < monthKey(today)) return 'Stopped'
  if (sip.end && !nextInstalment(sip, today)) return 'Stopped'
  if (sip.paused) return 'Paused'
  return null
}

/** The SIP list on the Investments page. */
export function SipCard({ sips, funds, runs, today, ask, onAdd, onOpen, onOpenRun, onConfirm }: { sips: Sip[]; funds: MutualFund[]; runs: SipRun[]; today: string; ask: boolean; onAdd: () => void; onOpen: (s: Sip) => void; onOpenRun: (r: SipRun) => void; onConfirm: () => void }) {
  const fmt = useFmt()
  const fundById = new Map(funds.map(f => [f.id, f]))
  const waiting = runs.filter(r => r.confirmed && !r.applied).sort((a, b) => a.date.localeCompare(b.date))
  const toConfirm = runsToConfirm(runs)
  return <section className="card">
    <div className="card-head">
      <h2 className="card-title">SIPs{sips.length > 0 && <span className="count">{sips.length}</span>}</h2>
      {funds.length > 0 && <button className="btn soft small" onClick={onAdd}><Plus size={16} />Add SIP</button>}
    </div>
    {!sips.length
      ? (funds.length
        ? <EmptyState icon={<Repeat size={22} />} title="Let your SIPs update themselves" copy={ask ? 'Add a SIP once. Each month the app asks if it went through, then adds the units for you.' : 'Add a SIP once. Each month the app adds the instalment and its units for you.'} action="Add a SIP" onAction={onAdd} />
        : <p className="muted small">Add a mutual fund first, then its SIP.</p>)
      : <>
        {toConfirm.length > 0 && <button className="alert-line" onClick={onConfirm}><Repeat size={16} /><span>{toConfirm.length === 1 ? `Did your ${fmt(toConfirm[0].amount)} SIP in ${toConfirm[0].fundName} go through on ${shortDate(toConfirm[0].date)}?` : `${toConfirm.length} SIP instalments to confirm`}</span><ChevronRight size={16} /></button>}
        {sips.map(sip => {
          const fund = fundById.get(sip.fundId)
          const next = nextInstalment(sip, today)
          const status = sipStatus(sip, today)
          return <div className="row" key={sip.id}>
            <button className="row-main" onClick={() => onOpen(sip)} aria-label={`Edit SIP for ${fund?.name ?? 'fund'}`}>
              <span className="row-icon in"><Repeat size={17} /></span>
              <span className="row-text">
                <b>{fund?.name ?? 'Removed fund'}{status && <span className="tag">{status}</span>}</b>
                <small>{fmt(amountFor(sip, next?.month ?? monthKey(today)))} on the {ordinal(sip.day)} · {sip.paidFrom ?? 'cash not changed'}</small>
                {!status && next && <small>Next {shortDate(next.date)}{next.amount !== sip.amount || sip.changes.length ? ` · ${fmt(next.amount)}` : ''}</small>}
              </span>
              <ChevronRight size={17} className="row-chevron" />
            </button>
          </div>
        })}
        {waiting.length > 0 && <div className="sip-waiting">{waiting.map(r => <button key={r.id} className="link inline" onClick={() => onOpenRun(r)}>{fmt(r.amount)} for {r.fundName} ({shortDate(r.date)}) gets its units once that day’s NAV is published.</button>)}</div>}
      </>}
  </section>
}

/** Add or change a SIP, including skips, step-ups and one-month changes. */
export function SipForm({ initial, funds, methods, runs, today, presetFund, advanced, onSave, onDelete, onOpenRun, onClose }: {
  initial?: Sip; funds: MutualFund[]; methods: string[]; runs: SipRun[]; today: string; presetFund?: string; advanced: boolean
  onSave: (s: Sip) => Promise<void>; onDelete?: (id: string) => Promise<void>; onOpenRun: (r: SipRun) => void; onClose: () => void
}) {
  const fmt = useFmt()
  const thisMonth = monthKey(today)
  const [fundId, setFundId] = useState(initial?.fundId ?? presetFund ?? funds[0]?.id ?? '')
  const [day, setDay] = useState(String(initial?.day ?? Number(today.slice(8))))
  const dayN = Number(day)
  const validDay = Number.isInteger(dayN) && dayN >= 1 && dayN <= 31
  // When adding: the first instalment the app should add. Earlier ones are already in Dhan's units.
  const nextMonth = validDay ? (sipDate(thisMonth, dayN) >= today ? thisMonth : addMonths(thisMonth, 1)) : thisMonth
  const [startChoice, setStartChoice] = useState<'next' | 'previous'>('next')
  const start = initial?.start ?? (startChoice === 'next' ? nextMonth : addMonths(nextMonth, -1))
  const draftBase: Sip = initial ?? { id: newId(), fundId, amount: 0, day: validDay ? dayN : 1, start, paidFrom: methods.includes('Bank transfer') ? 'Bank transfer' : methods[0] ?? null, changes: [], months: {}, createdAt: new Date().toISOString() }
  const [paidFrom, setPaidFrom] = useState<string>(draftBase.paidFrom ?? DONT)
  const [months, setMonths] = useState(draftBase.months)
  const [changes] = useState(draftBase.changes)
  const [paused, setPaused] = useState(!!initial?.paused)
  const [ended, setEnded] = useState(initial?.end)
  const current = (() => { const probe: Sip = { ...draftBase, day: validDay ? dayN : draftBase.day, months: {}, changes }; const n = upcoming(probe, today, 1)[0]; return n ? amountFor(probe, n.month) : amountFor(probe, thisMonth) })()
  const [amount, setAmount] = useState(initial ? rupees(current) : '')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editMonth, setEditMonth] = useState<string | null>(null)
  const [monthAmount, setMonthAmount] = useState('')

  const amountP = toPaise(amount)
  const draft: Sip = { ...draftBase, fundId, day: validDay ? dayN : draftBase.day, start, paidFrom: paidFrom === DONT ? null : paidFrom, months, changes, paused: paused || undefined, pausedFrom: paused ? (initial?.pausedFrom ?? upcoming({ ...draftBase, paused: false }, today, 1)[0]?.month ?? thisMonth) : undefined, end: ended }
  const nextList = useMemo(() => upcoming({ ...draft, paused: false }, today, 6), [draft, today])
  const firstUpcoming = nextList[0]?.month ?? addMonths(thisMonth, 1)
  const [changeFrom, setChangeFrom] = useState(firstUpcoming)
  const amountChanged = !!initial && amountP !== null && amountP !== current
  const past = runs.filter(r => r.sipId === draft.id).sort((a, b) => b.date.localeCompare(a.date))
  const fund = funds.find(f => f.id === fundId)
  const preview = fund && amountP ? sipUnits(amountP, fund.nav) : null

  function toggleSkip(month: string) { setMonths(m => { const cur = m[month] ?? {}; const next = { ...m, [month]: { ...cur, skip: !cur.skip } }; if (!next[month].skip && next[month].amount === undefined) delete next[month]; else if (!next[month].skip) delete next[month].skip; return next }) }
  function setOnce(month: string) {
    const p = toPaise(monthAmount)
    if (!p || p <= 0) { setErr('Enter an amount for that month.'); return }
    setMonths(m => ({ ...m, [month]: { amount: p } })); setEditMonth(null); setErr('')
  }
  function clearOnce(month: string) { setMonths(m => { const next = { ...m }; delete next[month]; return next }) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!fund) { setErr('Pick a fund.'); return }
    if (!amountP || amountP <= 0) { setErr('Enter the SIP amount, e.g. 5000.'); return }
    if (!validDay) { setErr('Pick a SIP date from 1 to 31.'); return }
    let sip: Sip = { ...draft }
    if (!initial) sip = { ...sip, amount: amountP, changes: [] }
    else if (amountChanged) { const from = advanced ? changeFrom : firstUpcoming; sip = { ...sip, changes: [...changes.filter(c => c.from < from), { from, amount: amountP }] } }
    setSaving(true); setErr('')
    try { await onSave(sip) } catch (x) { setErr(x instanceof Error ? x.message : 'Couldn’t save this SIP.') } finally { setSaving(false) }
  }

  const footer = confirmDelete
    ? <><span className="foot-note">Delete this SIP? Instalments already added stay.</span><button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)}>Keep</button><button type="button" className="btn danger" onClick={() => void onDelete?.(initial!.id)}><Trash2 size={16} />Delete</button></>
    : <>{initial && onDelete && <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}><Trash2 size={16} />Delete</button>}<button type="submit" form="sip-form" className="btn primary grow" disabled={saving}><Check size={17} />{initial ? 'Save changes' : 'Add SIP'}</button></>

  return <Sheet title={initial ? 'Edit SIP' : 'Add a SIP'} onClose={onClose} footer={footer}>
    <form id="sip-form" className="form" onSubmit={submit} noValidate>
      <label><span className="label">Fund</span>
        <select value={fundId} onChange={e => setFundId(e.target.value)} disabled={!!initial}>{funds.map(f => <option key={f.id} value={f.id}>{f.name}{planLabel(f) ? ` (${planLabel(f)})` : ''}</option>)}</select>
      </label>
      <div className="two">
        <AmountInput autoFocus={!initial} label={initial ? 'Monthly amount' : 'SIP amount'} value={amount} onChange={setAmount} placeholder="5000" />
        <label><span className="label">SIP date (day)</span><input inputMode="numeric" value={day} onChange={e => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="5" /></label>
      </div>
      {validDay && dayN > 28 && <p className="hint">In shorter months the last day is used.</p>}
      {amountChanged && !advanced && <p className="hint">The new amount applies from {shortDate(nextList[0]?.date ?? sipDate(firstUpcoming, draft.day))}. Earlier instalments stay as they were.</p>}
      {amountChanged && advanced && <label><span className="label">New amount applies from</span>
        <select value={changeFrom} onChange={e => setChangeFrom(e.target.value)}>{nextList.map(u => <option key={u.month} value={u.month}>{monthLabel(u.month, 'long')} ({shortDate(u.date)})</option>)}</select>
        <small className="hint">Earlier instalments keep {fmt(current)}. Use this for a step-up.</small>
      </label>}
      {preview && fund && !initial && <p className="hint">About <b>{preview} units</b> at today’s NAV (₹{tidyNav(fund.nav)}), after {fmt(stampDuty(amountP!))} stamp duty.</p>}

      <fieldset><legend className="label">Paid from</legend>
        <div className="chips wrap">{methods.map(m => <Chip key={m} selected={paidFrom === m} onClick={() => setPaidFrom(m)}>{m}</Chip>)}<Chip selected={paidFrom === DONT} onClick={() => setPaidFrom(DONT)}>Don’t deduct</Chip></div>
        <p className="hint">{paidFrom === DONT ? 'Your cash stays the same.' : 'Comes out of your cash. Not counted as spending.'}</p>
      </fieldset>

      {!initial && validDay && !advanced && <p className="hint">The first instalment added is {shortDate(sipDate(nextMonth, dayN))}.</p>}
      {!initial && validDay && advanced && <fieldset><legend className="label">Start adding from</legend>
        <div className="chips wrap">
          <Chip selected={startChoice === 'next'} onClick={() => setStartChoice('next')}>{shortDate(sipDate(nextMonth, dayN))} (next)</Chip>
          <Chip selected={startChoice === 'previous'} onClick={() => setStartChoice('previous')}>{shortDate(sipDate(addMonths(nextMonth, -1), dayN))} (last one)</Chip>
        </div>
        <p className="hint">{startChoice === 'next' ? 'Your units from Dhan already include the last one.' : 'Only if Dhan hasn’t shown the last one’s units yet.'}</p>
      </fieldset>}

      {initial && <>
        {advanced && <fieldset><legend className="label">Coming up</legend>
          {paused ? <p className="hint">Paused: nothing is added until you resume.</p> : ended && !nextList.length ? <p className="hint">Stopped after {monthLabel(ended, 'long')}.</p> : <ul className="sip-months">{nextList.map(u => {
            const once = months[u.month]?.amount
            const amt = once ?? amountFor({ ...draft, months: {}, changes: amountChanged ? [...changes.filter(c => c.from < changeFrom), { from: changeFrom, amount: amountP! }] : changes }, u.month)
            return <li key={u.month} className={u.skipped ? 'skipped' : ''}>
              <span><b>{shortDate(u.date)}</b><small>{u.skipped ? 'Skipped' : fmt(amt)}{once !== undefined && !u.skipped ? ' · this month only' : ''}</small></span>
              {editMonth === u.month
                ? <span className="sip-once"><span className="amount-box small"><span aria-hidden>₹</span><input autoFocus inputMode="decimal" value={monthAmount} onChange={e => setMonthAmount(e.target.value)} aria-label={`Amount for ${monthLabel(u.month, 'long')}`} /></span><button type="button" className="btn soft small" onClick={() => setOnce(u.month)}>Set</button></span>
                : <span className="sip-actions">
                  {!u.skipped && (once !== undefined ? <button type="button" className="btn ghost small" onClick={() => clearOnce(u.month)}>Undo change</button> : <button type="button" className="btn ghost small" onClick={() => { setEditMonth(u.month); setMonthAmount(rupees(amt)) }}>Change</button>)}
                  <button type="button" className="btn ghost small" onClick={() => toggleSkip(u.month)}>{u.skipped ? 'Unskip' : 'Skip'}</button>
                </span>}
            </li>
          })}</ul>}
          <div className="sip-controls">
            {!ended && (paused
              ? <button type="button" className="btn soft small" onClick={() => setPaused(false)}><Play size={15} />Resume</button>
              : <button type="button" className="btn ghost small" onClick={() => setPaused(true)}><Pause size={15} />Pause</button>)}
            {ended
              ? <button type="button" className="btn soft small" onClick={() => setEnded(undefined)}><Play size={15} />Restart</button>
              : <button type="button" className="btn ghost small" onClick={() => { const last = past[0]?.month; setEnded(last && last >= addMonths(firstUpcoming, -1) ? last : addMonths(firstUpcoming, -1)); setPaused(false) }}><Square size={14} />Stop SIP</button>}
          </div>
          <p className="hint">Changes apply when you save.</p>
        </fieldset>}
        {!advanced && (paused || ended) && <p className="hint">This SIP is {paused ? 'paused' : 'stopped'}. Turn on Advanced SIP controls in Settings to resume it.</p>}

        {past.length > 0 && <fieldset><legend className="label">Added so far</legend>
          <ul className="sip-history">{past.slice(0, 12).map(r => <li key={r.id}><button type="button" onClick={() => onOpenRun(r)}>
            <span><b>{shortDate(r.date)} · {fmt(r.amount)}</b><small>{!r.confirmed ? 'Waiting for your confirmation' : r.applied ? `${r.units} units at ₹${tidyNav(r.nav!)} (${shortDate(r.navDate!)})` : 'Waiting for NAV'}{r.paidFrom ? ` · ${r.paidFrom}` : ''}</small></span>
            <ChevronRight size={16} className="row-chevron" />
          </button></li>)}</ul>
        </fieldset>}
      </>}
      <Err text={err} />
    </form>
  </Sheet>
}

/** Fix or remove an instalment that was already added. */
export function SipRunSheet({ run, methods, onSave, onUndo, onClose }: { run: SipRun; methods: string[]; onSave: (patch: { amount: number; units?: string; paidFrom: string | null }) => Promise<void>; onUndo: () => Promise<void>; onClose: () => void }) {
  const fmt = useFmt()
  const [amount, setAmount] = useState(rupees(run.amount))
  const [units, setUnits] = useState(run.units ?? '')
  const [paidFrom, setPaidFrom] = useState(run.paidFrom ?? DONT)
  const [err, setErr] = useState('')
  const [confirm, setConfirm] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const p = toPaise(amount)
    if (!p || p <= 0) { setErr('Enter the instalment amount.'); return }
    try { await onSave({ amount: p, units: run.applied ? units : undefined, paidFrom: paidFrom === DONT ? null : paidFrom }) } catch (x) { setErr(x instanceof Error ? x.message : 'Couldn’t save.') }
  }
  const footer = confirm
    ? <><span className="foot-note">Remove this instalment? Its units come out of the fund and the month is marked skipped.</span><button type="button" className="btn ghost" onClick={() => setConfirm(false)}>Keep</button><button type="button" className="btn danger" onClick={() => void onUndo()}><Undo2 size={16} />Remove</button></>
    : <><button type="button" className="btn ghost danger-text" onClick={() => setConfirm(true)}><Undo2 size={16} />Remove</button><button type="submit" form="run-form" className="btn primary grow"><Check size={17} />Save</button></>
  return <Sheet title={`SIP · ${shortDate(run.date)}`} onClose={onClose} footer={footer}>
    <form id="run-form" className="form" onSubmit={submit} noValidate>
      <div className="picked-fund"><span className="row-text"><b>{run.fundName}</b><small>{run.applied ? `Bought at NAV ₹${tidyNav(run.nav!)} of ${shortDate(run.navDate!)}` : `Waiting for the NAV of ${shortDate(run.date)} or the next business day`}</small><small>{fmt(run.amount)} · {fmt(stampDuty(run.amount))} stamp duty</small></span></div>
      <AmountInput label="Amount" value={amount} onChange={setAmount} />
      {run.applied && <label><span className="label">Units bought</span><input inputMode="decimal" value={units} onChange={e => setUnits(e.target.value)} /><small className="hint">If Dhan shows a different number for this instalment, enter it here; the fund updates by the difference.</small></label>}
      <fieldset><legend className="label">Paid from</legend>
        <div className="chips wrap">{[...new Set([...methods, ...(run.paidFrom ? [run.paidFrom] : [])])].map(m => <Chip key={m} selected={paidFrom === m} onClick={() => setPaidFrom(m)}>{m}</Chip>)}<Chip selected={paidFrom === DONT} onClick={() => setPaidFrom(DONT)}>Don’t deduct</Chip></div>
      </fieldset>
      <Err text={err} />
    </form>
  </Sheet>
}

/** An instalment in the Activity list. */
export function SipRow({ run, onOpen }: { run: SipRun; onOpen: (r: SipRun) => void }) {
  const fmt = useFmt()
  return <div className="row">
    <button className="row-main" onClick={() => onOpen(run)} aria-label={`SIP instalment for ${run.fundName}`}>
      <span className="row-icon group"><Repeat size={17} /></span>
      <span className="row-text"><b>SIP · {run.fundName}</b><small>Invested · {shortDate(run.date)} · {run.paidFrom ?? 'cash not changed'}<span className="tag">{run.applied ? `${run.units} units` : 'units pending'}</span></small></span>
      <span className="money">{run.paidFrom ? '−' : ''}{fmt(run.amount)}</span>
    </button>
  </div>
}

/** Asks once per instalment whether it went through, before anything changes. */
export function SipConfirmSheet({ runs, onConfirm, onSkip, onClose }: { runs: SipRun[]; onConfirm: (r: SipRun, amount?: number) => Promise<void>; onSkip: (r: SipRun) => Promise<void>; onClose: () => void }) {
  const fmt = useFmt()
  const [editing, setEditing] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  async function run(r: SipRun, fn: () => Promise<void>) { setBusy(r.id); setErr(''); try { await fn() } catch (x) { setErr(x instanceof Error ? x.message : 'Couldn’t save.') } finally { setBusy(null) } }
  return <Sheet title={runs.length === 1 ? 'Confirm your SIP' : `Confirm ${runs.length} SIPs`} onClose={onClose} footer={<button type="button" className="btn ghost grow" onClick={onClose}>Ask me later</button>}>
    <div className="stack">
      <p className="hint lead">Nothing is deducted or added until you confirm. Check Dhan if you’re not sure.</p>
      {runs.map(r => <div className="sip-confirm" key={r.id}>
        <p><b>Did your {fmt(r.amount)} SIP in {r.fundName} go through on {shortDate(r.date)}?</b></p>
        <small className="muted">{r.paidFrom ? `It will come out of your cash, paid with ${r.paidFrom}.` : 'Your cash won’t change.'} Units are added at the NAV of {shortDate(r.date)} or the next business day.</small>
        {editing === r.id
          ? <div className="sip-once"><span className="amount-box small"><span aria-hidden>₹</span><input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} aria-label="Amount actually invested" /></span>
            <button type="button" className="btn primary small" disabled={busy === r.id} onClick={() => { const p = toPaise(amount); if (!p || p <= 0) { setErr('Enter the amount that was invested.'); return } void run(r, () => onConfirm(r, p)) }}><Check size={15} />Yes, this amount</button></div>
          : <div className="sip-confirm-actions">
            <button type="button" className="btn primary small" disabled={busy === r.id} onClick={() => void run(r, () => onConfirm(r))}><Check size={15} />Yes, it went through</button>
            <button type="button" className="btn ghost small" disabled={busy === r.id} onClick={() => { setEditing(r.id); setAmount(rupees(r.amount)) }}>Different amount</button>
            <button type="button" className="btn ghost small danger-text" disabled={busy === r.id} onClick={() => void run(r, () => onSkip(r))}>No, skipped</button>
          </div>}
      </div>)}
      <Err text={err} />
    </div>
  </Sheet>
}
