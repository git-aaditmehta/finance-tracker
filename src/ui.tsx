import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react'
import { ArrowDownLeft, ArrowUpRight, ChevronRight, FolderOpen, Plus, TrendingDown, TrendingUp, X } from 'lucide-react'
import { shortDate } from './analytics'
import type { Entry, ExpenseGroup } from './model'
import { effectiveCategory } from './model'

/** Formats paise for display, respecting the "hide amounts" switch. */
export const FmtContext = createContext<(paise: number) => string>(n => String(n))
export const useFmt = () => useContext(FmtContext)

export const todayISO = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` }
export const newId = () => crypto.randomUUID()
export const ordinal = (n: number) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]) }

let openSheets = 0
/** A dialog that rises as a bottom sheet on phones and sits centred on wider screens. */
export function Sheet({ title, onClose, children, footer, wide = false, side = false }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; side?: boolean }) {
  const titleId = useId()
  const ref = useRef<HTMLElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current?.closest('.sheet-backdrop') === [...document.querySelectorAll('.sheet-backdrop')].pop()) { e.stopPropagation(); closeRef.current() } }
    document.addEventListener('keydown', onKey)
    openSheets++
    document.body.classList.add('sheet-open')
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus()
    return () => { document.removeEventListener('keydown', onKey); openSheets--; if (openSheets <= 0) { openSheets = 0; document.body.classList.remove('sheet-open') } if (previous && document.contains(previous)) previous.focus() }
  }, [])
  return <div className={`sheet-backdrop ${side ? 'side' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <section ref={ref} tabIndex={-1} className={`sheet ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="sheet-head"><span className="sheet-grip" aria-hidden /><h2 id={titleId}>{title}</h2><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></header>
      <div className="sheet-body">{children}</div>
      {footer && <footer className="sheet-foot">{footer}</footer>}
    </section>
  </div>
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return <div className="segmented" role="radiogroup" aria-label={label}>{options.map(o => <button type="button" role="radio" aria-checked={value === o.value} key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
}

export function Chip({ selected, onClick, children, count, color, disabled }: { selected: boolean; onClick: () => void; children: ReactNode; count?: number; color?: string; disabled?: boolean }) {
  return <button type="button" className={`chip ${selected ? 'on' : ''}`} aria-pressed={selected} onClick={onClick} disabled={disabled}>
    {color && <i className="dot" style={{ background: color }} />}<span>{children}</span>{count !== undefined && <small>{count}</small>}
  </button>
}

export function EmptyState({ icon, title, copy, action, onAction }: { icon: ReactNode; title: string; copy: string; action?: string; onAction?: () => void }) {
  return <div className="empty"><span className="empty-icon">{icon}</span><h3>{title}</h3><p>{copy}</p>{action && onAction && <button className="btn primary" onClick={onAction}><Plus size={16} />{action}</button>}</div>
}

export function Money({ value, kind }: { value: number; kind?: Entry['kind'] }) {
  const fmt = useFmt()
  // An income below zero (a loss on a share sale) reads as money out.
  if (kind === 'income' && value < 0) return <span className="money neg">−{fmt(-value)}</span>
  return <span className={`money ${kind === 'income' ? 'in' : ''}`}>{kind ? (kind === 'income' ? '+' : '−') : ''}{fmt(value)}</span>
}

export function EntryRow({ entry, groups, onOpen, onSettle, showDate = true, showGroup = true }: { entry: Entry; groups: Map<string, ExpenseGroup>; onOpen: (e: Entry) => void; onSettle?: (e: Entry) => void; showDate?: boolean; showGroup?: boolean }) {
  const income = entry.kind === 'income'
  const open = entry.status === 'pending' || entry.status === 'unpaid'
  const group = entry.groupId ? groups.get(entry.groupId) : undefined
  const meta = [effectiveCategory(entry, groups), showDate ? shortDate(entry.date) : '', entry.paymentMethod ?? ''].filter(Boolean).join(' · ')
  return <div className="row">
    <button className="row-main" onClick={() => onOpen(entry)} aria-label={`Edit ${entry.title}`}>
      <span className={`row-icon ${income ? 'in' : 'out'}`}>{income ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}</span>
      <span className="row-text"><b>{entry.title}</b><small>{meta}{group && showGroup && <span className="tag">{group.title}</span>}</small></span>
      <Money value={entry.amount} kind={entry.kind} />
    </button>
    {open && onSettle && <button className="settle" onClick={() => onSettle(entry)}>{income ? 'Expected · mark received' : 'Unpaid · mark paid'}</button>}
  </div>
}

export function GroupRow({ group, total, count, openCount, onOpen, partOf }: { group: ExpenseGroup; total: number; count: number; openCount: number; onOpen: () => void; partOf?: { count: number; total: number } }) {
  const fmt = useFmt()
  const range = group.startDate ? `${shortDate(group.startDate)}${group.endDate ? ` – ${shortDate(group.endDate)}` : ''}` : ''
  return <div className="row">
    <button className="row-main" onClick={onOpen} aria-label={`Open group ${group.title}`}>
      <span className="row-icon group"><FolderOpen size={17} /></span>
      <span className="row-text"><b>{group.title}</b><small>{partOf ? `${count} of ${partOf.count} items this month · ${fmt(partOf.total)} in all` : `${count} item${count === 1 ? '' : 's'}`}{!partOf && range && ` · ${range}`}{openCount > 0 && ` · ${openCount} unpaid`}{!group.closed && <span className="tag live">Ongoing</span>}</small></span>
      <Money value={total} kind="expense" />
      <ChevronRight size={16} className="row-chevron" />
    </button>
  </div>
}

/** Horizontal share bar list: the readable companion to every donut. */
export function ShareList({ items, color, onSelect, selected, limit, vs = 'before' }: { items: { key: string; name: string; amount: number; share: number; count?: number; delta?: number | null }[]; color: (key: string) => string; onSelect?: (key: string) => void; selected?: string[]; limit?: number; vs?: string }) {
  const fmt = useFmt()
  const shown = limit ? items.slice(0, limit) : items
  return <ul className="share-list">{shown.map(item => {
    const body = <><span className="share-top"><span className="share-name"><i className="dot" style={{ background: color(item.key) }} />{item.name}</span><span className={`share-amt ${item.amount < 0 ? 'neg' : ''}`}>{item.amount < 0 ? `−${fmt(-item.amount)}` : fmt(item.amount)}</span></span>
      <span className="share-bar"><span style={{ width: `${Math.max(2, item.share * 100)}%`, background: color(item.key) }} /></span>
      <span className="share-meta"><span>{Math.round(item.share * 100)}%{item.count !== undefined && ` · ${item.count} entr${item.count === 1 ? 'y' : 'ies'}`}</span>{item.delta !== undefined && item.delta !== null && <span className={`delta ${item.delta > 0 ? 'up' : item.delta < 0 ? 'down' : ''}`}>{item.delta > 0 ? <TrendingUp size={13} /> : item.delta < 0 ? <TrendingDown size={13} /> : null}{item.delta === 0 ? `same as ${vs}` : `${item.delta > 0 ? '+' : '−'}${fmt(Math.abs(item.delta))} vs ${vs}`}</span>}</span></>
    return <li key={item.key}>{onSelect ? <button className={selected?.includes(item.key) ? 'on' : ''} aria-pressed={selected?.includes(item.key)} onClick={() => onSelect(item.key)}>{body}</button> : <div>{body}</div>}</li>
  })}</ul>
}
