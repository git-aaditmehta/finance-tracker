import { effectiveCategory, isSettled, type Entry, type EntryKind, type ExpenseGroup } from './model'

export type PeriodPreset = 'all' | 'this-month' | 'last-month' | 'last-3' | 'last-6' | 'this-year' | 'last-year' | 'months' | 'custom'
export type StatusFilter = 'settled' | 'open'
export interface Filters {
  kinds: EntryKind[]
  period: PeriodPreset
  /** YYYY-MM values, used when period is "months". */
  months: string[]
  /** YYYY-MM-DD bounds, used when period is "custom". */
  from: string
  to: string
  /** `${kind}:${category}` keys. */
  categories: string[]
  statuses: StatusFilter[]
  /** Group ids, or NO_GROUP. */
  groups: string[]
  /** Payment methods, or NOT_SET. */
  methods: string[]
  /** Rupee bounds as typed. */
  minAmount: string
  maxAmount: string
  search: string
}
export type FacetKey = 'kinds' | 'period' | 'categories' | 'statuses' | 'groups' | 'methods' | 'amount' | 'search'
export interface DateRange { from: string; to: string }

export const NO_GROUP = '__none__'
export const NOT_SET = '__unset__'
export const DEFAULT_FILTERS: Filters = { kinds: [], period: 'last-6', months: [], from: '', to: '', categories: [], statuses: ['settled'], groups: [], methods: [], minAmount: '', maxAmount: '', search: '' }
export const PERIOD_LABELS: Record<PeriodPreset, string> = { all: 'All time', 'this-month': 'This month', 'last-month': 'Last month', 'last-3': 'Last 3 months', 'last-6': 'Last 6 months', 'this-year': 'This year', 'last-year': 'Last year', months: 'Pick months', custom: 'Date range' }

/** Validated colour slots (light surface), assigned per category by all-time size so a filter never repaints them. */
export const CATEGORY_COLORS = ['#0a7a55', '#3d6cc4', '#e0782f', '#7a58cc', '#13a39b', '#c49412', '#d1507f']
export const FOLDED_COLOR = '#9aa39c'
export const INCOME_COLOR = '#0a7a55'
export const EXPENSE_COLOR = '#e0782f'

const pad = (n: number) => String(n).padStart(2, '0')
export const monthOf = (date: string) => date.slice(0, 7)
export function addMonths(month: string, n: number) { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}` }
export function monthEnd(month: string) { const [y, m] = month.split('-').map(Number); return `${month}-${pad(new Date(y, m, 0).getDate())}` }
export function monthLabel(month: string, style: 'short' | 'medium' | 'long' = 'short') { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-IN', style === 'long' ? { month: 'long', year: 'numeric' } : style === 'medium' ? { month: 'short', year: 'numeric' } : { month: 'short', year: '2-digit' }) }
export function shortDate(date: string) { return new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) }
function shiftDays(date: string, days: number) { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export function daysBetween(from: string, to: string) { return Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86400000) + 1 }
/** The same day-of-month in another month, clamped to that month's length. */
function sameDayIn(month: string, day: string) { const end = monthEnd(month); return `${month}-${pad(Math.min(Number(day), Number(end.slice(8))))}` }

export function periodRange(f: Filters, today: string): DateRange | null {
  const m = monthOf(today), y = Number(today.slice(0, 4))
  switch (f.period) {
    case 'this-month': return { from: `${m}-01`, to: monthEnd(m) }
    case 'last-month': { const p = addMonths(m, -1); return { from: `${p}-01`, to: monthEnd(p) } }
    case 'last-3': return { from: `${addMonths(m, -2)}-01`, to: monthEnd(m) }
    case 'last-6': return { from: `${addMonths(m, -5)}-01`, to: monthEnd(m) }
    case 'this-year': return { from: `${y}-01-01`, to: `${y}-12-31` }
    case 'last-year': return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` }
    case 'custom': return f.from || f.to ? { from: f.from || '0000-01-01', to: f.to || '9999-12-31' } : null
    default: return null
  }
}
/** The period to compare against. "This month" and "this year" compare to the same days of the period before, so a half-finished month is judged fairly. */
export function previousRange(f: Filters, today: string): (DateRange & { label: string }) | null {
  const m = monthOf(today), y = Number(today.slice(0, 4)), day = today.slice(8)
  switch (f.period) {
    case 'this-month': { const p = addMonths(m, -1); const to = sameDayIn(p, day); return { from: `${p}-01`, to, label: `1–${Number(to.slice(8))} ${monthLabel(p).split(' ')[0]}` } }
    case 'last-month': { const p = addMonths(m, -2); return { from: `${p}-01`, to: monthEnd(p), label: monthLabel(p, 'long') } }
    case 'last-3': return { from: `${addMonths(m, -5)}-01`, to: monthEnd(addMonths(m, -3)), label: 'the 3 months before' }
    case 'last-6': return { from: `${addMonths(m, -11)}-01`, to: monthEnd(addMonths(m, -6)), label: 'the 6 months before' }
    case 'this-year': return { from: `${y - 1}-01-01`, to: `${y - 1}-${today.slice(5)}`, label: `${y - 1} to date` }
    case 'last-year': return { from: `${y - 2}-01-01`, to: `${y - 2}-12-31`, label: String(y - 2) }
    case 'custom': {
      if (!f.from || !f.to || f.to < f.from) return null
      const span = daysBetween(f.from, f.to)
      return { from: shiftDays(f.from, -span), to: shiftDays(f.from, -1), label: `the ${span} days before` }
    }
    default: return null
  }
}

export interface Ctx { groups: Map<string, ExpenseGroup>; today: string }
export const categoryKey = (e: Entry, groups: Map<string, ExpenseGroup>) => `${e.kind}:${effectiveCategory(e, groups)}`
export const splitCategoryKey = (key: string) => { const i = key.indexOf(':'); return { kind: key.slice(0, i) as EntryKind, name: key.slice(i + 1) } }
const rupeeBound = (value: string) => value.trim() === '' || !Number.isFinite(Number(value)) ? null : Math.round(Number(value) * 100)

function matches(e: Entry, f: Filters, ctx: Ctx, skip?: FacetKey) {
  if (skip !== 'kinds' && f.kinds.length && !f.kinds.includes(e.kind)) return false
  if (skip !== 'period') {
    if (f.period === 'months') { if (f.months.length && !f.months.includes(monthOf(e.date))) return false }
    else { const r = periodRange(f, ctx.today); if (r && (e.date < r.from || e.date > r.to)) return false }
  }
  if (skip !== 'categories' && f.categories.length && !f.categories.includes(categoryKey(e, ctx.groups))) return false
  if (skip !== 'statuses' && f.statuses.length && !f.statuses.includes(isSettled(e) ? 'settled' : 'open')) return false
  if (skip !== 'groups' && f.groups.length && !f.groups.includes(e.groupId ?? NO_GROUP)) return false
  if (skip !== 'methods' && f.methods.length && !f.methods.includes(e.paymentMethod ?? NOT_SET)) return false
  if (skip !== 'amount') {
    const min = rupeeBound(f.minAmount), max = rupeeBound(f.maxAmount)
    if (min !== null && e.amount < min) return false
    if (max !== null && e.amount > max) return false
  }
  if (skip !== 'search' && f.search.trim()) {
    const q = f.search.trim().toLowerCase()
    const group = e.groupId ? ctx.groups.get(e.groupId)?.title ?? '' : ''
    if (![e.title, e.note ?? '', effectiveCategory(e, ctx.groups), group].some(text => text.toLowerCase().includes(q))) return false
  }
  return true
}
export function filterEntries(entries: Entry[], f: Filters, ctx: Ctx, skip?: FacetKey) { return entries.filter(e => matches(e, f, ctx, skip)) }
export function inRange(entries: Entry[], range: DateRange) { return entries.filter(e => e.date >= range.from && e.date <= range.to) }

const countBy = (entries: Entry[], key: (e: Entry) => string) => { const m = new Map<string, number>(); for (const e of entries) m.set(key(e), (m.get(key(e)) ?? 0) + 1); return m }
/** For each facet: how many entries each option would match, given every other active filter. */
export function facetCounts(entries: Entry[], f: Filters, ctx: Ctx) {
  return {
    kinds: countBy(filterEntries(entries, f, ctx, 'kinds'), e => e.kind),
    months: countBy(filterEntries(entries, f, ctx, 'period'), e => monthOf(e.date)),
    categories: countBy(filterEntries(entries, f, ctx, 'categories'), e => categoryKey(e, ctx.groups)),
    statuses: countBy(filterEntries(entries, f, ctx, 'statuses'), e => isSettled(e) ? 'settled' : 'open'),
    groups: countBy(filterEntries(entries, f, ctx, 'groups'), e => e.groupId ?? NO_GROUP),
    methods: countBy(filterEntries(entries, f, ctx, 'methods'), e => e.paymentMethod ?? NOT_SET)
  }
}
export function activeFilterCount(f: Filters) {
  return (f.kinds.length ? 1 : 0) + (f.period !== DEFAULT_FILTERS.period ? 1 : 0) + f.categories.length + (f.statuses.join() !== DEFAULT_FILTERS.statuses.join() ? 1 : 0) + f.groups.length + f.methods.length + (f.minAmount || f.maxAmount ? 1 : 0)
}

export function summarize(entries: Entry[]) {
  let income = 0, expense = 0, incomeCount = 0, expenseCount = 0
  for (const e of entries) { if (e.kind === 'income') { income += e.amount; incomeCount++ } else { expense += e.amount; expenseCount++ } }
  const net = income - expense
  return { income, expense, net, savingsRate: income > 0 ? net / income : null, count: entries.length, incomeCount, expenseCount }
}
export type Summary = ReturnType<typeof summarize>

export interface MonthPoint { month: string; label: string; income: number; expense: number; net: number; count: number }
/** One point per month, gaps filled with zero. Future months are left out. */
export function monthlySeries(entries: Entry[], f: Filters, today: string): MonthPoint[] {
  let months: string[]
  if (f.period === 'months' && f.months.length) months = [...f.months].sort()
  else {
    const range = periodRange(f, today)
    const dataMonths = entries.map(e => monthOf(e.date)).sort()
    let first = range && range.from > '0000-01-01' ? monthOf(range.from) : dataMonths[0]
    let last = range && range.to < '9999-12-31' ? monthOf(range.to) : dataMonths[dataMonths.length - 1]
    if (!first || !last) return []
    const latestData = dataMonths[dataMonths.length - 1] ?? first
    const cap = latestData > monthOf(today) ? latestData : monthOf(today)
    if (last > cap) last = cap
    if (first < dataMonths[0] && f.period === 'custom') first = dataMonths[0]
    months = []
    for (let m = first; m <= last && months.length < 120; m = addMonths(m, 1)) months.push(m)
  }
  const points = new Map(months.map(month => [month, { month, label: monthLabel(month), income: 0, expense: 0, net: 0, count: 0 }]))
  for (const e of entries) {
    const p = points.get(monthOf(e.date))
    if (!p) continue
    if (e.kind === 'income') p.income += e.amount; else p.expense += e.amount
    p.net = p.income - p.expense
    p.count++
  }
  return [...points.values()]
}

export interface CategoryTotal { key: string; name: string; amount: number; count: number; share: number }
export function categoryBreakdown(entries: Entry[], kind: EntryKind, groups: Map<string, ExpenseGroup>): CategoryTotal[] {
  const totals = new Map<string, { amount: number; count: number }>()
  let sum = 0
  for (const e of entries) {
    if (e.kind !== kind) continue
    const name = effectiveCategory(e, groups)
    const t = totals.get(name) ?? { amount: 0, count: 0 }
    t.amount += e.amount; t.count++
    totals.set(name, t)
  }
  // Shares are of the categories that add up above zero; a net loss (e.g. "Loss on shares") shows at 0%.
  for (const t of totals.values()) if (t.amount > 0) sum += t.amount
  return [...totals].map(([name, t]) => ({ key: `${kind}:${name}`, name, amount: t.amount, count: t.count, share: sum && t.amount > 0 ? t.amount / sum : 0 })).sort((a, b) => b.amount - a.amount)
}
/** Colour per category, fixed by all-time size so it stays put when filters change. */
export function categoryColors(allEntries: Entry[], groups: Map<string, ExpenseGroup>) {
  const colors = new Map<string, string>()
  for (const kind of ['expense', 'income'] as const) categoryBreakdown(allEntries.filter(isSettled), kind, groups).forEach((c, i) => colors.set(c.key, CATEGORY_COLORS[i] ?? FOLDED_COLOR))
  return (key: string) => colors.get(key) ?? FOLDED_COLOR
}
export function groupBreakdown(entries: Entry[], groups: Map<string, ExpenseGroup>) {
  const totals = new Map<string, { amount: number; count: number }>()
  for (const e of entries) { if (!e.groupId || e.kind !== 'expense') continue; const t = totals.get(e.groupId) ?? { amount: 0, count: 0 }; t.amount += e.amount; t.count++; totals.set(e.groupId, t) }
  return [...totals].map(([id, t]) => ({ id, title: groups.get(id)?.title ?? 'Removed group', ...t })).sort((a, b) => b.amount - a.amount)
}
export function methodBreakdown(entries: Entry[]) {
  const totals = new Map<string, { amount: number; count: number }>()
  for (const e of entries) { if (e.kind !== 'expense') continue; const key = e.paymentMethod ?? NOT_SET; const t = totals.get(key) ?? { amount: 0, count: 0 }; t.amount += e.amount; t.count++; totals.set(key, t) }
  return [...totals].map(([method, t]) => ({ method, ...t })).sort((a, b) => b.amount - a.amount)
}

export type Tone = 'good' | 'warn' | 'neutral'
export interface Insight { tone: Tone; text: string }
/** Plain-language observations about the filtered entries. */
export function buildInsights(current: Entry[], previous: Entry[] | null, prevLabel: string, days: number | null, groups: Map<string, ExpenseGroup>, fmt: (paise: number) => string): Insight[] {
  const out: Insight[] = []
  const s = summarize(current)
  if (!current.length) return out
  if (s.income > 0) {
    if (s.net >= 0) out.push({ tone: 'good', text: `You kept ${Math.round(s.savingsRate! * 100)}% of what came in: ${fmt(s.net)} saved.` })
    else out.push({ tone: 'warn', text: `You spent ${fmt(-s.net)} more than you earned in this period.` })
  }
  const cats = categoryBreakdown(current, 'expense', groups)
  if (cats.length > 1) out.push({ tone: 'neutral', text: `${cats[0].name} is your biggest expense at ${fmt(cats[0].amount)}, ${Math.round(cats[0].share * 100)}% of spending.` })
  if (previous) {
    const p = summarize(previous)
    if (p.expense > 0 && s.expense > 0) {
      const change = (s.expense - p.expense) / p.expense
      if (Math.abs(change) >= 0.05) out.push({ tone: change > 0 ? 'warn' : 'good', text: `Spending is ${change > 0 ? 'up' : 'down'} ${Math.round(Math.abs(change) * 100)}% compared with ${prevLabel}.` })
      else out.push({ tone: 'neutral', text: `Spending is about the same as ${prevLabel}.` })
    }
    const before = new Map(categoryBreakdown(previous, 'expense', groups).map(c => [c.name, c.amount]))
    const jumps = cats.map(c => ({ name: c.name, diff: c.amount - (before.get(c.name) ?? 0) })).filter(c => c.diff > 0).sort((a, b) => b.diff - a.diff)
    if (jumps[0] && s.expense > 0 && jumps[0].diff / s.expense >= 0.1) out.push({ tone: 'warn', text: `${jumps[0].name} rose the most: ${fmt(jumps[0].diff)} more than ${prevLabel}.` })
  }
  const biggest = current.filter(e => e.kind === 'expense').sort((a, b) => b.amount - a.amount)[0]
  if (biggest && s.expenseCount > 2) out.push({ tone: 'neutral', text: `Largest single expense: ${biggest.title}, ${fmt(biggest.amount)} on ${shortDate(biggest.date)}.` })
  if (days && days > 1 && s.expense > 0) out.push({ tone: 'neutral', text: `That works out to ${fmt(Math.round(s.expense / days / 100) * 100)} a day across ${days} days.` })
  return out.slice(0, 5)
}

export type ActivityItem =
  | { type: 'entry'; entry: Entry; date: string }
  | { type: 'group'; group: ExpenseGroup; entries: Entry[]; total: number; settledTotal: number; openCount: number; date: string; groupCount: number; groupTotal: number }
/**
 * The activity list: ordinary entries, plus one line per group carrying the group's total.
 * With splitByMonth, a group spanning months gets one line per month carrying that month's part,
 * so every month's lines add up to that month's real total.
 */
export function buildActivity(entries: Entry[], groups: ExpenseGroup[], splitByMonth = false): ActivityItem[] {
  const members = new Map<string, Entry[]>(groups.map(g => [g.id, []]))
  const items: ActivityItem[] = []
  for (const e of entries) { const list = e.groupId ? members.get(e.groupId) : undefined; if (list) list.push(e); else items.push({ type: 'entry', entry: e, date: e.date }) }
  const line = (g: ExpenseGroup, list: Entry[], all: Entry[], date: string): ActivityItem => {
    const settled = list.filter(isSettled)
    return { type: 'group', group: g, entries: list, total: list.reduce((n, e) => n + e.amount, 0), settledTotal: settled.reduce((n, e) => n + e.amount, 0), openCount: list.length - settled.length, date, groupCount: all.length, groupTotal: all.reduce((n, e) => n + e.amount, 0) }
  }
  for (const g of groups) {
    const list = members.get(g.id)!.sort((a, b) => b.date.localeCompare(a.date))
    const fallback = g.startDate ?? g.createdAt.slice(0, 10)
    if (!splitByMonth || !list.length) { items.push(line(g, list, list, list[0]?.date ?? fallback)); continue }
    const byMonth = new Map<string, Entry[]>()
    for (const e of list) byMonth.set(monthOf(e.date), [...(byMonth.get(monthOf(e.date)) ?? []), e])
    for (const part of byMonth.values()) items.push(line(g, part, list, part[0].date))
  }
  return items.sort((a, b) => b.date.localeCompare(a.date))
}
export function groupStats(group: ExpenseGroup, members: Entry[], groups: Map<string, ExpenseGroup>, today: string) {
  const total = members.reduce((n, e) => n + e.amount, 0)
  const paid = members.filter(isSettled).reduce((n, e) => n + e.amount, 0)
  const dates = members.map(e => e.date).sort()
  const first = dates[0], last = dates[dates.length - 1]
  // From the trip's start (or first item) to today, or to its end date once that has passed,
  // and always far enough to include every item.
  const from = [group.startDate, first].filter(Boolean).sort()[0]
  let to = group.endDate ? (group.endDate < today ? group.endDate : today) : group.closed ? (last ?? today) : today
  if (last && last > to) to = last
  const days = from && to >= from ? daysBetween(from, to) : null
  const byDay = new Map<string, Entry[]>()
  for (const e of [...members].sort((a, b) => b.date.localeCompare(a.date))) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e])
  return { total, paid, unpaid: total - paid, count: members.length, days, perDay: days ? Math.round(total / days / 100) * 100 : null, byCategory: categoryBreakdown(members, 'expense', groups), byDay: [...byDay] }
}

export interface Coverage {
  /** First and last day counted. */
  from: string
  to: string
  /** Calendar days counted. */
  days: number
  /** Months counted. Every month you have recorded counts whole; the current month counts its days so far. */
  months: number
  /** True when the period starts before the month of your first entry, so counting starts there instead. */
  startsAtFirstEntry: boolean
}
/**
 * The stretch of time an average divides by: the selected period, starting no earlier than the
 * 1st of the month of your first entry (a month with even one entry counts as a whole month),
 * and ending today, so the current month counts only for the days so far. Entries in view dated
 * after today extend the end. A custom date range that cuts a month counts that month by its share of days.
 */
export function coverage(f: Filters, today: string, firstEntryDate: string | undefined, entriesInView: Entry[] = []): Coverage | null {
  if (!firstEntryDate) return null
  const firstEntry = `${monthOf(firstEntryDate)}-01`
  const latest = entriesInView.reduce((m, e) => e.date > m ? e.date : m, '')
  const end = latest > today ? latest : today
  const spans: DateRange[] = []
  let nominalFrom: string
  if (f.period === 'months' && f.months.length) {
    const sorted = [...f.months].sort()
    nominalFrom = `${sorted[0]}-01`
    for (const m of sorted) spans.push({ from: `${m}-01`, to: monthEnd(m) })
  } else {
    const r = periodRange(f, today)
    nominalFrom = r && r.from > '0000-01-01' ? r.from : firstEntry
    spans.push({ from: nominalFrom, to: r && r.to < '9999-12-31' ? r.to : end })
  }
  let days = 0, months = 0, from = '', to = ''
  for (const span of spans) {
    const a = span.from > firstEntry ? span.from : firstEntry
    const b = span.to < end ? span.to : end
    if (b < a) continue
    if (!from || a < from) from = a
    if (!to || b > to) to = b
    days += daysBetween(a, b)
    for (let m = monthOf(a); m <= monthOf(b); m = addMonths(m, 1)) {
      const ms = `${m}-01`, me = monthEnd(m)
      months += daysBetween(ms > a ? ms : a, me < b ? me : b) / Number(me.slice(8))
    }
  }
  if (!days) return null
  return { from, to, days, months, startsAtFirstEntry: firstEntry > nominalFrom }
}
/** An earlier period can be compared with once it has at least one entry of any kind. */
export function recorded(range: DateRange | null, entries: Entry[]) { return !!range && entries.some(e => e.date >= range.from && e.date <= range.to) }
export const firstEntryDate = (entries: Entry[]) => entries.reduce<string | undefined>((m, e) => !m || e.date < m ? e.date : m, undefined)
