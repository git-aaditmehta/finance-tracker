export type EntryKind = 'income' | 'expense'
export type EntryStatus = 'received' | 'pending' | 'paid' | 'unpaid'
export type GoalKind = 'goal' | 'luxury'
export interface Entry { id: string; kind: EntryKind; title: string; category: string; amount: number; date: string; status: EntryStatus; note?: string }
export interface Category { id: string; kind: EntryKind; name: string }
export interface Salary { id: string; title: string; amount: number; day: number; active: boolean; lastReceived?: string }
export interface Bill { id: string; title: string; amount: number; dueDay: number; cadence: 'monthly' | 'yearly'; category: string; active: boolean }
export interface Goal { id: string; title: string; target: number; saved: number; kind: GoalKind; targetDate?: string; color?: string }
export interface Settings { currency: string; locale: string; openingCash: number; luxuryMultiplier: number; investmentValue: number }
export interface Asset { id: string; name: string; mimeType: string; data: Blob }
export interface BackupAsset { id: string; name: string; mimeType: string; data: string }
export interface FinanceBackup { format: 'stillwell-backup'; version: 1 | 2; exportedAt: string; entries: Entry[]; salaries: Salary[]; bills: Bill[]; goals: Goal[]; categories?: Category[]; settings: Settings; assets: BackupAsset[] }
export const DEFAULT_SETTINGS: Settings = { currency: 'INR', locale: 'en-IN', openingCash: 0, luxuryMultiplier: 10, investmentValue: 0 }
export const money = (paise: number, currency = 'INR', locale = 'en-IN') => new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format((paise || 0) / 100)
export const rupeesToPaise = (rupees: number) => Math.round(rupees * 100)
export const paiseToRupees = (paise: number) => paise / 100
export function calculateSnapshot(entries: Entry[], openingCash: number, investmentValue: number) {
  const receivedIncome = entries.filter(e => e.kind === 'income' && e.status === 'received').reduce((n, e) => n + e.amount, 0)
  const paidExpenses = entries.filter(e => e.kind === 'expense' && e.status === 'paid').reduce((n, e) => n + e.amount, 0)
  const availableCash = openingCash + receivedIncome - paidExpenses
  return { receivedIncome, paidExpenses, availableCash, investmentValue, netWorth: availableCash + investmentValue }
}
export function settleEntry(entry: Entry, settledOn: string): Entry {
  if (entry.kind === 'income' && entry.status === 'pending') return { ...entry, status: 'received', date: settledOn }
  if (entry.kind === 'expense' && entry.status === 'unpaid') return { ...entry, status: 'paid', date: settledOn }
  throw new Error('Only pending income or unpaid expenses can be settled.')
}
export function expenseBreakdown(entries: Entry[], month: string) {
  const totals = new Map<string, number>()
  for (const entry of entries) {
    if (entry.kind !== 'expense' || entry.status !== 'paid' || !entry.date.startsWith(month)) continue
    const category = entry.category.trim() || 'Uncategorised'
    totals.set(category, (totals.get(category) ?? 0) + entry.amount)
  }
  return [...totals].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount)
}
export function categoryForEntry(selected: string, otherLabel: string) { return selected === 'Other' ? otherLabel.trim() : selected }
export function cashHistory(entries: Entry[], openingCash: number) {
  const settled = entries.filter(e => (e.kind === 'income' && e.status === 'received') || (e.kind === 'expense' && e.status === 'paid'))
  const byDate = new Map<string, number>()
  for (const entry of settled) byDate.set(entry.date, (byDate.get(entry.date) ?? 0) + (entry.kind === 'income' ? entry.amount : -entry.amount))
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
export function validateBackup(value: unknown): FinanceBackup {
  if (!value || typeof value !== 'object') throw new Error('This file is not a Stillwell backup.')
  const b = value as Partial<FinanceBackup>
  if (b.format !== 'stillwell-backup' || (b.version !== 1 && b.version !== 2)) throw new Error('This backup format or version is not supported.')
  for (const key of ['entries', 'salaries', 'bills', 'goals', 'assets'] as const) if (!Array.isArray(b[key])) throw new Error(`Backup is missing ${key}.`)
  if (!b.settings || typeof b.settings !== 'object') throw new Error('Backup is missing settings.')
  const settings = b.settings as Partial<Settings>
  if (typeof settings.currency !== 'string' || typeof settings.locale !== 'string' || !Number.isSafeInteger(settings.openingCash) || settings.openingCash! < 0 || !Number.isFinite(settings.luxuryMultiplier) || settings.luxuryMultiplier! < 1 || settings.luxuryMultiplier! > 100 || !Number.isSafeInteger(settings.investmentValue) || settings.investmentValue! < 0) throw new Error('Backup settings are incomplete or invalid.')
  const arrays = b as Partial<FinanceBackup>
  if (b.version === 2 && !Array.isArray(arrays.categories)) throw new Error('Backup is missing categories.')
  if (arrays.categories?.some(item => !item || typeof item.id !== 'string' || typeof item.name !== 'string' || !item.name.trim() || !['income', 'expense'].includes(item.kind))) throw new Error('Backup contains an invalid category.')
  if (arrays.entries!.some(item => !item || typeof item.id !== 'string' || typeof item.title !== 'string' || !Number.isSafeInteger(item.amount) || item.amount < 0 || !['income', 'expense'].includes(item.kind) || !['received', 'pending', 'paid', 'unpaid'].includes(item.status))) throw new Error('Backup contains an invalid activity entry.')
  if (arrays.goals!.some(item => !item || typeof item.id !== 'string' || typeof item.title !== 'string' || !Number.isSafeInteger(item.target) || !Number.isSafeInteger(item.saved) || item.target < 0 || item.saved < 0 || item.saved > item.target)) throw new Error('Backup contains an invalid goal.')
  if (arrays.assets!.some(item => !item || typeof item.id !== 'string' || typeof item.name !== 'string' || typeof item.mimeType !== 'string' || typeof item.data !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(item.data))) throw new Error('Backup contains an invalid stored asset.')
  return b as FinanceBackup
}
