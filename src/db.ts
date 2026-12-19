import Dexie, { type Table } from 'dexie'
import type { Asset, Bill, Category, Entry, ExpenseGroup, FinanceBackup, Goal, Salary, Settings } from './model'
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS, paymentMethodsOf, validateBackup, validateEntry, validFund, type EntryKind } from './model'
import { cleanUnits, type MutualFund } from './funds'

class FinanceDatabase extends Dexie {
  entries!: Table<Entry, string>
  salaries!: Table<Salary, string>
  bills!: Table<Bill, string>
  goals!: Table<Goal, string>
  categories!: Table<Category, string>
  groups!: Table<ExpenseGroup, string>
  settings!: Table<Settings & { id: string }, string>
  assets!: Table<Asset, string>
  funds!: Table<MutualFund, string>
  /** Downloaded public data (the AMFI fund list). Not part of backups. */
  cache!: Table<{ key: string; text: string; fetchedAt: number }, string>
  constructor() {
    super('stillwell-finance')
    this.version(1).stores({ entries: 'id, kind, date, status', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', settings: 'id', assets: 'id' })
    this.version(2).stores({ entries: 'id, kind, date, status', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', settings: 'id', assets: 'id' })
    this.version(3).stores({ entries: 'id, kind, date, status, groupId', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', groups: 'id, closed', settings: 'id', assets: 'id' })
    this.version(4).stores({ entries: 'id, kind, date, status, groupId', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', groups: 'id, closed', settings: 'id', assets: 'id', funds: 'id, schemeCode', cache: 'key' })
  }
}
export const db = new FinanceDatabase()
const allStores = () => [db.entries, db.salaries, db.bills, db.goals, db.categories, db.groups, db.funds, db.settings, db.assets]

/** Settings without the storage key, dropping list fields that were never set. */
export function settingsOnly(s: Settings & { id?: string }): Settings {
  const out: Settings = { currency: s.currency, locale: s.locale, openingCash: s.openingCash, luxuryMultiplier: s.luxuryMultiplier, investmentValue: s.investmentValue }
  if (s.hiddenCategories) out.hiddenCategories = s.hiddenCategories
  if (s.paymentMethods) out.paymentMethods = s.paymentMethods
  return out
}
export async function updateSettings(patch: Partial<Settings>) {
  const next = { ...settingsOnly(await getSettings()), ...patch }
  await db.settings.put({ id: 'main', ...next })
  return next
}
export async function getSettings() { return await db.settings.get('main') ?? { id: 'main', ...DEFAULT_SETTINGS } }
async function blobToBase64(blob: Blob) { const bytes = new Uint8Array(await blob.arrayBuffer()); let binary = ''; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(binary) }

export async function exportBackup(): Promise<FinanceBackup> {
  const [entries, salaries, bills, goals, categories, groups, funds, settings, assets] = await Promise.all([db.entries.toArray(), db.salaries.toArray(), db.bills.toArray(), db.goals.toArray(), db.categories.toArray(), db.groups.toArray(), db.funds.toArray(), getSettings(), db.assets.toArray()])
  const packedAssets = await Promise.all(assets.map(async asset => ({ id: asset.id, name: asset.name, mimeType: asset.mimeType, data: await blobToBase64(asset.data) })))
  return { format: 'stillwell-backup', version: 4, exportedAt: new Date().toISOString(), entries, salaries, bills, goals, categories, groups, funds, settings: settingsOnly(settings), assets: packedAssets }
}
export async function restoreBackup(input: unknown) {
  const backup = validateBackup(input)
  const assets = backup.assets.map(asset => ({ ...asset, data: new Blob([Uint8Array.from(atob(asset.data), c => c.charCodeAt(0))], { type: asset.mimeType }) }))
  await db.transaction('rw', allStores(), async () => {
    await Promise.all(allStores().map(store => store.clear()))
    await Promise.all([db.entries.bulkPut(backup.entries), db.salaries.bulkPut(backup.salaries), db.bills.bulkPut(backup.bills), db.goals.bulkPut(backup.goals), db.categories.bulkPut(backup.categories ?? []), db.groups.bulkPut(backup.groups ?? []), db.funds.bulkPut(backup.funds ?? []), db.settings.put({ id: 'main', ...backup.settings }), db.assets.bulkPut(assets)])
  })
}
export async function clearLocalData() { await db.transaction('rw', allStores(), async () => { await Promise.all(allStores().map(store => store.clear())) }) }

/** Adds or replaces a mutual fund after checking units, invested amount and NAV. One entry per scheme. */
export async function saveFund(fund: MutualFund) {
  const units = cleanUnits(fund.units)
  if (!units) throw new Error('Enter the units you hold, e.g. 1234.567 (up to 4 decimals).')
  if (fund.invested !== undefined && (!Number.isSafeInteger(fund.invested) || fund.invested < 0)) throw new Error('Enter a valid amount invested, or leave it empty.')
  const clean: MutualFund = { ...fund, units }
  if (clean.invested === undefined) delete clean.invested
  if (!validFund(clean)) throw new Error('This fund is missing its price. Refresh and try again.')
  await db.transaction('rw', db.funds, async () => {
    const twin = await db.funds.where('schemeCode').equals(fund.schemeCode).first()
    if (twin && twin.id !== fund.id) throw new Error('You’ve already added this fund. Edit it instead.')
    await db.funds.put(clean)
  })
}
export async function deleteFund(id: string) { await db.funds.delete(id) }

export async function saveMonthlySalary(salary: Salary) {
  if (!salary.id || !salary.title.trim() || !Number.isSafeInteger(salary.amount) || salary.amount <= 0 || !Number.isInteger(salary.day) || salary.day < 1 || salary.day > 31) throw new Error('Enter a salary amount and a valid day of the month.')
  await db.transaction('rw', db.salaries, async () => { await db.salaries.clear(); await db.salaries.put(salary) })
}

/** Adds or replaces an entry after validating every field. */
export async function saveEntry(entry: Entry) {
  await db.transaction('rw', [db.entries, db.groups], async () => {
    const groups = await db.groups.toArray()
    await db.entries.put(validateEntry(entry, groups))
  })
}
export async function deleteEntry(id: string) { await db.entries.delete(id) }

export async function saveGroup(group: ExpenseGroup) {
  if (!group.title.trim()) throw new Error('Give this group a name.')
  if (group.budget !== undefined && (!Number.isSafeInteger(group.budget) || group.budget < 0)) throw new Error('Enter a valid budget.')
  if (group.startDate && group.endDate && group.endDate < group.startDate) throw new Error('The end date is before the start date.')
  await db.groups.put({ ...group, title: group.title.trim(), category: group.category.trim() })
}
/** Deletes a group; its expenses are either deleted with it or kept as ordinary expenses. */
export async function deleteGroup(id: string, mode: 'keep-entries' | 'delete-entries') {
  await db.transaction('rw', [db.entries, db.groups], async () => {
    const group = await db.groups.get(id)
    const members = await db.entries.where('groupId').equals(id).toArray()
    if (mode === 'delete-entries') await db.entries.bulkDelete(members.map(e => e.id))
    else await db.entries.bulkPut(members.map(({ groupId: _groupId, ...rest }) => ({ ...rest, category: rest.category || group?.category || '' })))
    await db.groups.delete(id)
  })
}

/** Adds or replaces a goal. Savings can't exceed the target or go below zero. */
export async function saveGoal(goal: Goal) {
  if (!goal.title.trim()) throw new Error('Give this goal a name.')
  if (!Number.isSafeInteger(goal.target) || goal.target <= 0) throw new Error('Enter a target greater than zero.')
  if (!Number.isSafeInteger(goal.saved) || goal.saved < 0) throw new Error('Saved so far can’t be negative.')
  if (goal.saved > goal.target) throw new Error('Saved so far can’t be more than the target.')
  if (goal.targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(goal.targetDate)) throw new Error('Pick a valid target date.')
  const clean: Goal = { id: goal.id, title: goal.title.trim(), target: goal.target, saved: goal.saved, kind: goal.kind }
  if (goal.targetDate) clean.targetDate = goal.targetDate
  if (goal.color) clean.color = goal.color
  await db.goals.put(clean)
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const isBuiltIn = (kind: EntryKind, name: string) => DEFAULT_CATEGORIES[kind].includes(name)

/**
 * Renames any category, built-in or your own, and every entry, group and bill that uses it.
 * A renamed built-in is hidden and your new name is kept as one of your categories.
 */
export async function renameCategory(kind: EntryKind, from: string, to: string) {
  const next = to.trim()
  if (!next) throw new Error('Type a name for the category.')
  if (from === 'Other') throw new Error('“Other” is always available and can’t be renamed.')
  if (next === from) return
  await db.transaction('rw', [db.categories, db.entries, db.groups, db.bills, db.settings], async () => {
    const settings = await getSettings()
    const hidden = settings.hiddenCategories ?? []
    const custom = await db.categories.where('kind').equals(kind).toArray()
    const own = custom.find(c => c.name === from)
    const taken = [...DEFAULT_CATEGORIES[kind].filter(n => !hidden.includes(`${kind}:${n}`) && n !== from), ...custom.filter(c => c !== own).map(c => c.name)]
    if (taken.some(n => same(n, next)) && !same(next, from)) throw new Error(`“${next}” already exists. Pick another name.`)
    await db.entries.where('kind').equals(kind).filter(e => e.category === from).modify({ category: next })
    if (kind === 'expense') {
      await db.groups.filter(g => g.category === from).modify({ category: next })
      await db.bills.filter(b => b.category === from).modify({ category: next })
    }
    let nextHidden = hidden
    if (isBuiltIn(kind, from)) nextHidden = [...hidden.filter(h => h !== `${kind}:${from}`), `${kind}:${from}`]
    const builtInTarget = DEFAULT_CATEGORIES[kind].find(n => same(n, next))
    if (builtInTarget) { nextHidden = nextHidden.filter(h => h !== `${kind}:${builtInTarget}`); if (own) await db.categories.delete(own.id) }
    else if (own) await db.categories.put({ ...own, name: next })
    else await db.categories.put({ id: crypto.randomUUID(), kind, name: next })
    if (nextHidden !== hidden) await db.settings.put({ id: 'main', ...settingsOnly(settings), hiddenCategories: nextHidden })
  })
}
/** Takes a category off the pick lists: yours is deleted, a built-in is hidden. Entries keep their label. */
export async function removeCategory(kind: EntryKind, name: string) {
  if (name === 'Other') throw new Error('“Other” is always available.')
  await db.transaction('rw', [db.categories, db.settings], async () => {
    const own = (await db.categories.where('kind').equals(kind).toArray()).find(c => c.name === name)
    if (own) await db.categories.delete(own.id)
    if (isBuiltIn(kind, name)) { const s = await getSettings(); await db.settings.put({ id: 'main', ...settingsOnly(s), hiddenCategories: [...(s.hiddenCategories ?? []).filter(h => h !== `${kind}:${name}`), `${kind}:${name}`] }) }
  })
}
export async function restoreCategory(kind: EntryKind, name: string) {
  const s = await getSettings()
  if ((await db.categories.where('kind').equals(kind).toArray()).some(c => same(c.name, name))) throw new Error(`You already have a category called “${name}”.`)
  await db.settings.put({ id: 'main', ...settingsOnly(s), hiddenCategories: (s.hiddenCategories ?? []).filter(h => h !== `${kind}:${name}`) })
}

export async function addPaymentMethod(name: string) {
  const next = name.trim()
  if (!next) throw new Error('Type a name for the payment method.')
  const s = await getSettings(), list = paymentMethodsOf(s)
  if (list.some(m => same(m, next))) throw new Error('That payment method already exists.')
  await db.settings.put({ id: 'main', ...settingsOnly(s), paymentMethods: [...list, next] })
}
/** Renames a payment method and every entry paid with it. */
export async function renamePaymentMethod(from: string, to: string) {
  const next = to.trim()
  if (!next) throw new Error('Type a name for the payment method.')
  if (next === from) return
  await db.transaction('rw', [db.entries, db.settings], async () => {
    const s = await getSettings(), list = paymentMethodsOf(s)
    if (list.some(m => m !== from && same(m, next))) throw new Error('That payment method already exists.')
    await db.entries.filter(e => e.paymentMethod === from).modify({ paymentMethod: next })
    await db.settings.put({ id: 'main', ...settingsOnly(s), paymentMethods: list.map(m => m === from ? next : m) })
  })
}
/** Takes a payment method off the list. Entries paid with it keep the label. */
export async function removePaymentMethod(name: string) {
  const s = await getSettings()
  await db.settings.put({ id: 'main', ...settingsOnly(s), paymentMethods: paymentMethodsOf(s).filter(m => m !== name) })
}
export async function movePaymentMethod(name: string, by: -1 | 1) {
  const s = await getSettings(), list = [...paymentMethodsOf(s)], i = list.indexOf(name), j = i + by
  if (i < 0 || j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j], list[i]]
  await db.settings.put({ id: 'main', ...settingsOnly(s), paymentMethods: list })
}
