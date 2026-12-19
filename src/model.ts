import { cleanUnits, isValidNav, type MutualFund } from './funds'
import { validateSip, validRun, type Sip, type SipRun } from './sip'
import { listingKey, pnlEntryId, tradePnl, validHolding, validOther, validTrade, type Holding, type OtherAsset, type Trade } from './stocks'

export type EntryKind = 'income' | 'expense'
export type EntryStatus = 'received' | 'pending' | 'paid' | 'unpaid'
export type GoalKind = 'goal' | 'luxury'
/** Any label you like; the defaults below can be renamed, removed or added to. */
export type PaymentMethod = string
export const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = ['UPI', 'Card', 'Cash', 'Bank transfer']

export interface Entry {
  id: string
  kind: EntryKind
  title: string
  category: string
  amount: number
  date: string
  status: EntryStatus
  note?: string
  /** Set when this entry belongs to an expense group (e.g. "Goa trip"). */
  groupId?: string
  paymentMethod?: PaymentMethod
  /** Set on the income entry that carries a share sale's profit or loss (it can be below zero). Managed by the sale. */
  tradeId?: string
}
/** A named bundle of expenses that shows up as one line in the activity list. */
export interface ExpenseGroup {
  id: string
  title: string
  /** Category used for items added without one of their own. */
  category: string
  startDate?: string
  endDate?: string
  /** Optional spending limit in paise. */
  budget?: number
  note?: string
  closed?: boolean
  createdAt: string
}
export interface Category { id: string; kind: EntryKind; name: string }
export interface Salary { id: string; title: string; amount: number; day: number; active: boolean; lastReceived?: string }
export interface Bill { id: string; title: string; amount: number; dueDay: number; cadence: 'monthly' | 'yearly'; category: string; active: boolean }
export interface Goal { id: string; title: string; target: number; saved: number; kind: GoalKind; targetDate?: string; color?: string }
export interface Settings {
  currency: string; locale: string; openingCash: number; luxuryMultiplier: number; investmentValue: number
  /** Built-in categories you have hidden or renamed, as `${kind}:${name}`. */
  hiddenCategories?: string[]
  /** Your payment methods, in display order. Missing means the defaults. */
  paymentMethods?: string[]
  /** Ask “did it go through?” before adding each SIP instalment. Off: added automatically on its date. */
  sipAsk?: boolean
  /** Show skip, step-up, one-month change, pause/stop and start choice on SIPs. */
  sipAdvanced?: boolean
}
export interface Asset { id: string; name: string; mimeType: string; data: Blob }
export interface BackupAsset { id: string; name: string; mimeType: string; data: string }
export interface FinanceBackup { format: 'stillwell-backup'; version: 1 | 2 | 3 | 4 | 5 | 6; exportedAt: string; entries: Entry[]; salaries: Salary[]; bills: Bill[]; goals: Goal[]; categories?: Category[]; groups?: ExpenseGroup[]; funds?: MutualFund[]; sips?: Sip[]; sipRuns?: SipRun[]; holdings?: Holding[]; trades?: Trade[]; others?: OtherAsset[]; settings: Settings; assets: BackupAsset[] }

export const DEFAULT_SETTINGS: Settings = { currency: 'INR', locale: 'en-IN', openingCash: 0, luxuryMultiplier: 10, investmentValue: 0 }
export const DEFAULT_CATEGORIES: Record<EntryKind, string[]> = {
  income: ['Salary', 'Freelance', 'Interest', 'Refund', 'Other'],
  expense: ['Food', 'Home', 'Transport', 'Travel', 'Stay', 'Shopping', 'Health', 'Bills', 'Fun', 'Other']
}
export const UNCATEGORISED = 'Uncategorised'
export const paymentMethodsOf = (settings: Settings) => settings.paymentMethods ?? DEFAULT_PAYMENT_METHODS
/** Categories offered when adding an entry: visible built-ins, then yours, then "Other". */
export function visibleCategories(kind: EntryKind, custom: Category[], hidden: string[] = []) {
  const names = [...DEFAULT_CATEGORIES[kind].filter(n => n !== 'Other' && !hidden.includes(`${kind}:${n}`)), ...custom.filter(c => c.kind === kind).map(c => c.name)]
  return names.filter((n, i) => names.findIndex(m => m.toLowerCase() === n.toLowerCase()) === i)
}

/** Exact amount: whole rupees when there are no paise, otherwise two decimals, so shown items always add up to shown totals. */
export const money = (paise: number, currency = 'INR', locale = 'en-IN') => {
  const value = Math.round(paise || 0)
  const digits = value % 100 === 0 ? 0 : 2
  return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value / 100)
}
export const rupeesToPaise = (rupees: number) => Math.round(rupees * 100)
export const paiseToRupees = (paise: number) => paise / 100
export const isSettled = (entry: Entry) => entry.status === 'received' || entry.status === 'paid'

/**
 * Cash, investments and net worth. `otherInvestments` is the values you type in yourself;
 * `fundsValue` is your mutual funds at their latest NAV; `market` is your stocks and ETFs at
 * their latest close, and how their purchases and sales moved your cash.
 */
export function calculateSnapshot(entries: Entry[], openingCash: number, otherInvestments: number, fundsValue = 0, sip: { cash: number; pending: number } = { cash: 0, pending: 0 }, market: { value: number; cash: number } = { value: 0, cash: 0 }) {
  // SIP instalments leave cash when paid from one of your methods; until their units arrive they count at cost.
  const investmentValue = otherInvestments + fundsValue + sip.pending + market.value
  const receivedIncome = entries.filter(e => e.kind === 'income' && e.status === 'received').reduce((n, e) => n + e.amount, 0)
  const paidExpenses = entries.filter(e => e.kind === 'expense' && e.status === 'paid').reduce((n, e) => n + e.amount, 0)
  const availableCash = openingCash + receivedIncome - paidExpenses - sip.cash + market.cash
  return { receivedIncome, paidExpenses, availableCash, otherInvestments, fundsValue, marketValue: market.value, investmentValue, netWorth: availableCash + investmentValue }
}
export function settleEntry(entry: Entry, settledOn: string): Entry {
  if (entry.kind === 'income' && entry.status === 'pending') return { ...entry, status: 'received', date: settledOn }
  if (entry.kind === 'expense' && entry.status === 'unpaid') return { ...entry, status: 'paid', date: settledOn }
  throw new Error('Only pending income or unpaid expenses can be settled.')
}
/** The category an entry counts under: its own, else its group's, else Uncategorised. */
export function effectiveCategory(entry: Entry, groups?: Map<string, ExpenseGroup>) {
  const own = entry.category.trim()
  if (own) return own
  const group = entry.groupId ? groups?.get(entry.groupId) : undefined
  return group?.category.trim() || UNCATEGORISED
}
export function expenseBreakdown(entries: Entry[], month: string, groups?: Map<string, ExpenseGroup>) {
  const totals = new Map<string, number>()
  for (const entry of entries) {
    if (entry.kind !== 'expense' || entry.status !== 'paid' || !entry.date.startsWith(month)) continue
    const category = effectiveCategory(entry, groups)
    totals.set(category, (totals.get(category) ?? 0) + entry.amount)
  }
  return [...totals].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount)
}
/** "Other" with a typed label becomes that label; "Other" left blank stays "Other". */
export function categoryForEntry(selected: string, otherLabel: string) { return selected === 'Other' ? (otherLabel.trim() || 'Other') : selected }
export function cashHistory(entries: Entry[], openingCash: number, sipRuns: SipRun[] = [], trades: Trade[] = []) {
  const settled = entries.filter(isSettled)
  const byDate = new Map<string, number>()
  for (const entry of settled) byDate.set(entry.date, (byDate.get(entry.date) ?? 0) + (entry.kind === 'income' ? entry.amount : -entry.amount))
  for (const run of sipRuns) if (run.confirmed && run.paidFrom !== null) byDate.set(run.date, (byDate.get(run.date) ?? 0) - run.amount)
  // Purchases paid from cash leave it; a sale brings back what the shares cost (its profit or loss is an income entry).
  for (const t of trades) { const change = t.side === 'buy' ? (t.method !== null ? -t.amount : 0) : (t.cost ?? 0); if (change) byDate.set(t.date, (byDate.get(t.date) ?? 0) + change) }
  let balance = openingCash
  const points = [{ label: 'Opening', amount: balance }]
  for (const [date, change] of [...byDate].sort(([a], [b]) => a.localeCompare(b))) {
    balance += change
    points.push({ label: new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), amount: balance })
  }
  if (points.length === 1 && openingCash > 0) points.push({ label: 'Today', amount: openingCash })
  return points
}
export function goalProgress(goal: Goal) { return goal.target > 0 ? Math.min(100, Math.max(0, goal.saved / goal.target * 100)) : 0 }
export function allocateGoal(goals: Goal[], goalId: string, amount: number, availableCash = Number.MAX_SAFE_INTEGER): Goal[] {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Enter a positive amount in paise.')
  const goal = goals.find(g => g.id === goalId)
  if (!goal) throw new Error('Goal not found.')
  if (goal.saved + amount > goal.target) throw new Error('This amount is more than the remaining goal amount.')
  if (amount > Math.max(0, availableCash - goals.reduce((sum, item) => sum + item.saved, 0))) throw new Error('This amount is more than your unallocated cash.')
  return goals.map(g => g.id === goalId ? { ...g, saved: g.saved + amount } : g)
}
export function scaledProgress(saved: number, benchmark: number) { return benchmark > 0 ? Math.min(100, Math.max(0, saved / benchmark * 100)) : 0 }

/** Checks every editable field of an entry before it is saved. */
export function validateEntry(entry: Entry, groups: ExpenseGroup[]): Entry {
  if (!entry.title.trim()) throw new Error('Give this entry a name.')
  if (!Number.isSafeInteger(entry.amount) || entry.amount <= 0) throw new Error('Enter an amount greater than zero.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) throw new Error('Pick a date.')
  const statuses = entry.kind === 'income' ? ['received', 'pending'] : ['paid', 'unpaid']
  if (!statuses.includes(entry.status)) throw new Error('Pick a status that matches the entry type.')
  if (entry.groupId && entry.kind !== 'expense') throw new Error('Only expenses can belong to a group.')
  if (entry.groupId && !groups.some(g => g.id === entry.groupId)) throw new Error('That group no longer exists.')
  const clean: Entry = { id: entry.id, kind: entry.kind, title: entry.title.trim(), category: entry.category.trim(), amount: entry.amount, date: entry.date, status: entry.status }
  if (entry.note?.trim()) clean.note = entry.note.trim()
  if (entry.groupId) clean.groupId = entry.groupId
  if (entry.paymentMethod?.trim()) clean.paymentMethod = entry.paymentMethod.trim()
  return clean
}

/** A stored mutual fund with exact units, a real NAV and dates. */
export function validFund(f: unknown): f is MutualFund {
  if (!f || typeof f !== 'object') return false
  const x = f as Partial<MutualFund>, date = /^\d{4}-\d{2}-\d{2}$/
  return typeof x.id === 'string' && Number.isSafeInteger(x.schemeCode) && x.schemeCode! > 0 && typeof x.name === 'string' && !!x.name.trim()
    && typeof x.units === 'string' && cleanUnits(x.units) === x.units && isValidNav(x.nav) && typeof x.navDate === 'string' && date.test(x.navDate)
    && (x.invested === undefined || (Number.isSafeInteger(x.invested) && x.invested >= 0))
    && (x.prevNav === undefined || isValidNav(x.prevNav)) && (x.prevNavDate === undefined || (typeof x.prevNavDate === 'string' && date.test(x.prevNavDate)))
    && typeof x.createdAt === 'string'
}

export function validateBackup(value: unknown): FinanceBackup {
  if (!value || typeof value !== 'object') throw new Error('This file is not a Stillwell backup.')
  const b = value as Partial<FinanceBackup>
  if (b.format !== 'stillwell-backup' || !b.version || ![1, 2, 3, 4, 5, 6].includes(b.version)) throw new Error('This backup format or version is not supported.')
  const version = b.version
  for (const key of ['entries', 'salaries', 'bills', 'goals', 'assets'] as const) if (!Array.isArray(b[key])) throw new Error(`Backup is missing ${key}.`)
  if (!b.settings || typeof b.settings !== 'object') throw new Error('Backup is missing settings.')
  const settings = b.settings as Partial<Settings>
  if (typeof settings.currency !== 'string' || typeof settings.locale !== 'string' || !Number.isSafeInteger(settings.openingCash) || settings.openingCash! < 0 || !Number.isFinite(settings.luxuryMultiplier) || settings.luxuryMultiplier! < 1 || settings.luxuryMultiplier! > 100 || !Number.isSafeInteger(settings.investmentValue) || settings.investmentValue! < 0) throw new Error('Backup settings are incomplete or invalid.')
  const isStringList = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(x => typeof x === 'string'))
  if (!isStringList(settings.hiddenCategories) || !isStringList(settings.paymentMethods) || ![undefined, true, false].includes(settings.sipAsk) || ![undefined, true, false].includes(settings.sipAdvanced)) throw new Error('Backup settings are incomplete or invalid.')
  const arrays = b as Partial<FinanceBackup>
  if (b.version !== 1 && !Array.isArray(arrays.categories)) throw new Error('Backup is missing categories.')
  if (version >= 3 && !Array.isArray(arrays.groups)) throw new Error('Backup is missing groups.')
  if (version >= 4 && !Array.isArray(arrays.funds)) throw new Error('Backup is missing mutual funds.')
  if (version >= 5 && (!Array.isArray(arrays.sips) || !Array.isArray(arrays.sipRuns))) throw new Error('Backup is missing SIPs.')
  if (version >= 6 && (!Array.isArray(arrays.holdings) || !Array.isArray(arrays.trades) || !Array.isArray(arrays.others))) throw new Error('Backup is missing stocks and other investments.')
  if (arrays.holdings?.some(h => !validHolding(h))) throw new Error('Backup contains an invalid stock or ETF.')
  if (new Set((arrays.holdings ?? []).map(h => listingKey(h))).size !== (arrays.holdings ?? []).length) throw new Error('Backup lists the same stock twice.')
  if (arrays.trades?.some(t => !validTrade(t))) throw new Error('Backup contains an invalid purchase or sale.')
  if (arrays.others?.some(o => !validOther(o))) throw new Error('Backup contains an invalid investment.')
  // Every sale has exactly its profit-or-loss entry, and every such entry belongs to a sale.
  const sales = new Map((arrays.trades ?? []).filter(t => t.side === 'sell').map(t => [t.id, t]))
  const linked = (arrays.entries ?? []).filter(e => e && e.tradeId !== undefined)
  if (linked.some(e => { const t = sales.get(e.tradeId!); return !t || e.id !== pnlEntryId(t.id) || e.kind !== 'income' || e.status !== 'received' || e.amount !== tradePnl(t) }) || linked.length !== sales.size) throw new Error('Backup’s share sales don’t match their profit and loss entries.')
  if (arrays.sips?.some(s => !s || validateSip(s) !== null)) throw new Error('Backup contains an invalid SIP.')
  const fundIds = new Set((arrays.funds ?? []).map(f => f.id))
  if (arrays.sips?.some(s => !fundIds.has(s.fundId))) throw new Error('Backup contains a SIP for a fund that isn’t in it.')
  if (new Set((arrays.funds ?? []).map(f => f.schemeCode)).size !== (arrays.funds ?? []).length) throw new Error('Backup lists the same fund twice.')
  if (arrays.sipRuns?.some(r => !validRun(r))) throw new Error('Backup contains an invalid SIP instalment.')
  if (arrays.funds?.some(f => !validFund(f))) throw new Error('Backup contains an invalid mutual fund.')
  if (arrays.categories?.some(item => !item || typeof item.id !== 'string' || typeof item.name !== 'string' || !item.name.trim() || !['income', 'expense'].includes(item.kind))) throw new Error('Backup contains an invalid category.')
  if (arrays.groups?.some(item => !item || typeof item.id !== 'string' || typeof item.title !== 'string' || !item.title.trim() || typeof item.category !== 'string' || (item.budget !== undefined && (!Number.isSafeInteger(item.budget) || item.budget < 0)))) throw new Error('Backup contains an invalid group.')
  const groupIds = new Set((arrays.groups ?? []).map(g => g.id))
  if (arrays.entries!.some(item => !item || typeof item.id !== 'string' || typeof item.title !== 'string' || !Number.isSafeInteger(item.amount) || (item.amount < 0 && item.tradeId === undefined) || !['income', 'expense'].includes(item.kind) || !['received', 'pending', 'paid', 'unpaid'].includes(item.status) || (item.groupId !== undefined && !groupIds.has(item.groupId)))) throw new Error('Backup contains an invalid activity entry.')
  if (arrays.goals!.some(item => !item || typeof item.id !== 'string' || typeof item.title !== 'string' || !Number.isSafeInteger(item.target) || !Number.isSafeInteger(item.saved) || item.target < 0 || item.saved < 0 || item.saved > item.target)) throw new Error('Backup contains an invalid goal.')
  if (arrays.assets!.some(item => !item || typeof item.id !== 'string' || typeof item.name !== 'string' || typeof item.mimeType !== 'string' || typeof item.data !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(item.data))) throw new Error('Backup contains an invalid stored asset.')
  return b as FinanceBackup
}
