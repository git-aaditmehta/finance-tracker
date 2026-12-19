import Dexie, { type Table } from 'dexie'
import type { Asset, Bill, Category, Entry, ExpenseGroup, FinanceBackup, Goal, Salary, Settings } from './model'
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS, paymentMethodsOf, validateBackup, validateEntry, validFund, type EntryKind } from './model'
import { addQty, cleanPrice, cleanQty, compareQty, listingKey, LOSS_CATEGORY, pnlEntryId, PROFIT_CATEGORY, saleCost, tradePnl, tradeTotal, validHolding, validOther, validTrade, type Holding, type OtherAsset, type Trade } from './stocks'
import { cleanUnits, type MutualFund } from './funds'
import { addUnits, amountFor, dueMonths, sipDate, sipUnits, validateSip, type Sip, type SipRun } from './sip'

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
  sips!: Table<Sip, string>
  sipRuns!: Table<SipRun, string>
  holdings!: Table<Holding, string>
  trades!: Table<Trade, string>
  others!: Table<OtherAsset, string>
  /** Downloaded public data (the AMFI fund list, the stock price list). Not part of backups. */
  cache!: Table<{ key: string; text: string; fetchedAt: number }, string>
  constructor() {
    super('stillwell-finance')
    this.version(1).stores({ entries: 'id, kind, date, status', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', settings: 'id', assets: 'id' })
    this.version(2).stores({ entries: 'id, kind, date, status', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', settings: 'id', assets: 'id' })
    this.version(3).stores({ entries: 'id, kind, date, status, groupId', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', groups: 'id, closed', settings: 'id', assets: 'id' })
    this.version(4).stores({ entries: 'id, kind, date, status, groupId', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', groups: 'id, closed', settings: 'id', assets: 'id', funds: 'id, schemeCode', cache: 'key' })
    this.version(5).stores({ entries: 'id, kind, date, status, groupId', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', groups: 'id, closed', settings: 'id', assets: 'id', funds: 'id, schemeCode', cache: 'key', sips: 'id, fundId', sipRuns: 'id, sipId, fundId, date' })
    // v6: stocks, ETFs and a list of other investments. The single "other investments" amount becomes the list's first item.
    this.version(6).stores({ entries: 'id, kind, date, status, groupId', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', groups: 'id, closed', settings: 'id', assets: 'id', funds: 'id, schemeCode', cache: 'key', sips: 'id, fundId', sipRuns: 'id, sipId, fundId, date', holdings: 'id, isin', trades: 'id, holdingId, date', others: 'id' })
      .upgrade(async tx => {
        const s = await tx.table('settings').get('main')
        if (s && Number.isSafeInteger(s.investmentValue) && s.investmentValue > 0) {
          await tx.table('others').put(legacyOther(s.investmentValue))
          await tx.table('settings').put({ ...s, investmentValue: 0 })
        }
      })
  }
}
export const db = new FinanceDatabase()
const allStores = () => [db.entries, db.salaries, db.bills, db.goals, db.categories, db.groups, db.funds, db.sips, db.sipRuns, db.holdings, db.trades, db.others, db.settings, db.assets]
/** Your earlier single “other investments” amount, as an item in the list. */
const legacyOther = (value: number): OtherAsset => ({ id: crypto.randomUUID(), name: 'Other investments', value, createdAt: new Date().toISOString() })

/** Settings without the storage key, dropping list fields that were never set. */
export function settingsOnly(s: Settings & { id?: string }): Settings {
  const out: Settings = { currency: s.currency, locale: s.locale, openingCash: s.openingCash, luxuryMultiplier: s.luxuryMultiplier, investmentValue: s.investmentValue }
  if (s.hiddenCategories) out.hiddenCategories = s.hiddenCategories
  if (s.paymentMethods) out.paymentMethods = s.paymentMethods
  if (s.sipAsk !== undefined) out.sipAsk = s.sipAsk
  if (s.sipAdvanced !== undefined) out.sipAdvanced = s.sipAdvanced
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
  const [entries, salaries, bills, goals, categories, groups, funds, sips, sipRuns, holdings, trades, others, settings, assets] = await Promise.all([db.entries.toArray(), db.salaries.toArray(), db.bills.toArray(), db.goals.toArray(), db.categories.toArray(), db.groups.toArray(), db.funds.toArray(), db.sips.toArray(), db.sipRuns.toArray(), db.holdings.toArray(), db.trades.toArray(), db.others.toArray(), getSettings(), db.assets.toArray()])
  const packedAssets = await Promise.all(assets.map(async asset => ({ id: asset.id, name: asset.name, mimeType: asset.mimeType, data: await blobToBase64(asset.data) })))
  return { format: 'stillwell-backup', version: 6, exportedAt: new Date().toISOString(), entries, salaries, bills, goals, categories, groups, funds, sips, sipRuns, holdings, trades, others, settings: settingsOnly(settings), assets: packedAssets }
}
export async function restoreBackup(input: unknown) {
  const backup = validateBackup(input)
  const assets = backup.assets.map(asset => ({ ...asset, data: new Blob([Uint8Array.from(atob(asset.data), c => c.charCodeAt(0))], { type: asset.mimeType }) }))
  // Older backups kept other investments as one amount; it becomes the first item of the list, as on upgrade.
  const others = [...(backup.others ?? [])]
  const settings = { ...backup.settings }
  if (settings.investmentValue > 0) { others.push(legacyOther(settings.investmentValue)); settings.investmentValue = 0 }
  await db.transaction('rw', allStores(), async () => {
    await Promise.all(allStores().map(store => store.clear()))
    await Promise.all([db.entries.bulkPut(backup.entries), db.salaries.bulkPut(backup.salaries), db.bills.bulkPut(backup.bills), db.goals.bulkPut(backup.goals), db.categories.bulkPut(backup.categories ?? []), db.groups.bulkPut(backup.groups ?? []), db.funds.bulkPut(backup.funds ?? []), db.sips.bulkPut(backup.sips ?? []), db.sipRuns.bulkPut(backup.sipRuns ?? []), db.holdings.bulkPut(backup.holdings ?? []), db.trades.bulkPut(backup.trades ?? []), db.others.bulkPut(others), db.settings.put({ id: 'main', ...settings }), db.assets.bulkPut(assets)])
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
/** Sets the amount invested for several funds at once (undefined = not tracked). Units are untouched. */
export async function setInvestedAmounts(amounts: Record<string, number | undefined>) {
  for (const v of Object.values(amounts)) if (v !== undefined && (!Number.isSafeInteger(v) || v < 0)) throw new Error('Enter valid amounts invested.')
  await db.transaction('rw', db.funds, async () => {
    for (const [id, invested] of Object.entries(amounts)) {
      const fund = await db.funds.get(id)
      if (!fund) continue
      const next: MutualFund = { ...fund, updatedAt: new Date().toISOString() }
      if (invested === undefined) delete next.invested; else next.invested = invested
      await db.funds.put(next)
    }
  })
}
/** Removes a fund, its SIPs and any of their instalments that never got units. Ones with units stay in your cash history. */
export async function deleteFund(id: string) {
  await db.transaction('rw', [db.funds, db.sips, db.sipRuns], async () => {
    await db.sipRuns.where('fundId').equals(id).filter(r => !r.applied).delete()
    await db.sips.where('fundId').equals(id).delete()
    await db.funds.delete(id)
  })
}

/* ---------- SIPs ---------- */

export async function saveSip(sip: Sip) {
  const problem = validateSip(sip)
  if (problem) throw new Error(problem)
  if (!(await db.funds.get(sip.fundId))) throw new Error('Add the fund first, then its SIP.')
  const clean: Sip = { ...sip, changes: [...sip.changes].sort((a, b) => a.from.localeCompare(b.from)) }
  if (!clean.paused) { delete clean.paused; delete clean.pausedFrom }
  if (clean.end === undefined) delete clean.end
  await db.sips.put(clean)
}
/** Deletes a SIP. Confirmed instalments stay (their money left your cash; units still arrive); unconfirmed ones go. */
export async function deleteSip(id: string) {
  await db.transaction('rw', [db.sips, db.sipRuns], async () => {
    await db.sipRuns.where('sipId').equals(id).filter(r => !r.confirmed).delete()
    await db.sips.delete(id)
  })
}

/** Takes an applied instalment's units and amount back out of its fund. */
async function revertRun(run: SipRun) {
  if (!run.applied || !run.units) return
  const fund = await db.funds.get(run.fundId)
  if (!fund) return
  const units = addUnits(fund.units, run.units, -1)
  if (!units) throw new Error(`Removing this instalment would leave ${fund.name} with no units. Edit the fund’s units instead.`)
  const next = { ...fund, units }
  if (fund.invested !== undefined) next.invested = Math.max(0, fund.invested - run.amount)
  await db.funds.put(next)
}

/**
 * Brings instalments in line with each SIP's schedule up to today: adds runs that fell due,
 * updates the amount of ones still waiting for a NAV, and removes ones you skipped since.
 */
export async function syncSipRuns(today: string) {
  await db.transaction('rw', [db.sips, db.sipRuns, db.funds], async () => {
    const [sips, runs, funds] = await Promise.all([db.sips.toArray(), db.sipRuns.toArray(), db.funds.toArray()])
    const fundById = new Map(funds.map(f => [f.id, f]))
    for (const sip of sips) {
      const fund = fundById.get(sip.fundId)
      if (!fund) continue
      const due = new Set(dueMonths(sip, today))
      for (const run of runs.filter(r => r.sipId === sip.id)) {
        if (due.has(run.month)) continue
        // A month you skipped (or that is now outside the SIP) after it was added.
        try { await revertRun(run); await db.sipRuns.delete(run.id) } catch { /* leave it; you can fix the fund's units by hand */ }
      }
      for (const month of due) {
        const id = `${sip.id}:${month}`
        const existing = runs.find(r => r.id === id)
        const amount = amountFor(sip, month)
        if (!existing) await db.sipRuns.put({ id, sipId: sip.id, fundId: sip.fundId, fundName: fund.name, month, date: sipDate(month, sip.day), amount, paidFrom: sip.paidFrom, confirmed: false, applied: false, createdAt: new Date().toISOString() })
        else if (!existing.confirmed && (existing.amount !== amount || existing.date !== sipDate(month, sip.day) || existing.paidFrom !== sip.paidFrom)) await db.sipRuns.put({ ...existing, amount, date: sipDate(month, sip.day), paidFrom: sip.paidFrom })
        else if (existing.confirmed && !existing.applied && (existing.amount !== amount || existing.date !== sipDate(month, sip.day))) await db.sipRuns.put({ ...existing, amount, date: sipDate(month, sip.day) })
      }
    }
  })
}

/** You confirmed the instalment went through (optionally with the amount Dhan actually took). */
export async function confirmSipRun(runId: string, amount?: number) {
  if (amount !== undefined && (!Number.isSafeInteger(amount) || amount <= 0)) throw new Error('Enter the amount that was invested.')
  await db.transaction('rw', [db.sipRuns, db.sips], async () => {
    const run = await db.sipRuns.get(runId)
    if (!run || run.confirmed) return
    const next = { ...run, confirmed: true, amount: amount ?? run.amount }
    await db.sipRuns.put(next)
    const sip = await db.sips.get(run.sipId)
    if (sip && amount !== undefined && amountFor(sip, run.month) !== amount) await db.sips.put({ ...sip, months: { ...sip.months, [run.month]: { ...sip.months[run.month], amount } } })
  })
}

/** Adds an instalment's units (bought at `nav` on `navDate`) to its fund, once. */
export async function applySipRun(runId: string, nav: string, navDate: string) {
  return db.transaction('rw', [db.sipRuns, db.funds], async () => {
    const run = await db.sipRuns.get(runId)
    if (!run || !run.confirmed || run.applied || navDate < run.date) return false
    const fund = await db.funds.get(run.fundId)
    const units = sipUnits(run.amount, nav)
    if (!fund || !units) return false
    const total = addUnits(fund.units, units)
    if (!total) return false
    const next = { ...fund, units: total }
    if (fund.invested !== undefined) next.invested = fund.invested + run.amount
    await db.funds.put(next)
    await db.sipRuns.put({ ...run, units, nav, navDate, applied: true })
    return true
  })
}

/** Changes a past instalment (amount, units or where it was paid from); the fund moves by the difference. */
export async function editSipRun(runId: string, patch: { amount: number; units?: string; paidFrom: string | null }) {
  if (!Number.isSafeInteger(patch.amount) || patch.amount <= 0) throw new Error('Enter the instalment amount.')
  await db.transaction('rw', [db.sipRuns, db.funds, db.sips], async () => {
    const run = await db.sipRuns.get(runId)
    if (!run) throw new Error('This instalment no longer exists.')
    const next: SipRun = { ...run, amount: patch.amount, paidFrom: patch.paidFrom }
    if (run.applied) {
      const units = patch.units !== undefined ? cleanUnits(patch.units) : run.units!
      if (!units) throw new Error('Enter the units bought, up to 4 decimals.')
      const fund = await db.funds.get(run.fundId)
      if (fund) {
        const withoutOld = addUnits(fund.units, run.units!, -1) ?? '0'
        const total = withoutOld === '0' ? units : addUnits(withoutOld, units)
        if (!total) throw new Error('The fund would be left with no units.')
        const f = { ...fund, units: total }
        if (fund.invested !== undefined) f.invested = Math.max(0, fund.invested - run.amount + patch.amount)
        await db.funds.put(f)
      }
      next.units = units
    }
    await db.sipRuns.put(next)
    // Keep the schedule in step so the next sync doesn't undo the change.
    const sip = await db.sips.get(run.sipId)
    if (sip && amountFor(sip, run.month) !== patch.amount) await db.sips.put({ ...sip, months: { ...sip.months, [run.month]: { ...sip.months[run.month], amount: patch.amount } } })
  })
}

/** Removes a past instalment: its units come out of the fund and its month is marked skipped. */
export async function undoSipRun(runId: string) {
  await db.transaction('rw', [db.sipRuns, db.funds, db.sips], async () => {
    const run = await db.sipRuns.get(runId)
    if (!run) return
    await revertRun(run)
    await db.sipRuns.delete(runId)
    const sip = await db.sips.get(run.sipId)
    if (sip) await db.sips.put({ ...sip, months: { ...sip.months, [run.month]: { skip: true } } })
  })
}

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
export async function deleteEntry(id: string) {
  if ((await db.entries.get(id))?.tradeId) throw new Error('This entry belongs to a share sale. Open the sale to change or remove it.')
  await db.entries.delete(id)
}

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
/** Renames a payment method and every entry, SIP and share trade that uses it. */
export async function renamePaymentMethod(from: string, to: string) {
  const next = to.trim()
  if (!next) throw new Error('Type a name for the payment method.')
  if (next === from) return
  await db.transaction('rw', [db.entries, db.settings, db.trades, db.sips, db.sipRuns], async () => {
    const s = await getSettings(), list = paymentMethodsOf(s)
    if (list.some(m => m !== from && same(m, next))) throw new Error('That payment method already exists.')
    await db.entries.filter(e => e.paymentMethod === from).modify({ paymentMethod: next })
    await db.trades.filter(t => t.method === from).modify({ method: next })
    await db.sips.filter(x => x.paidFrom === from).modify({ paidFrom: next })
    await db.sipRuns.filter(r => r.paidFrom === from).modify({ paidFrom: next })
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

/* ---------- Stocks, ETFs and other investments ---------- */

/** Adds or replaces a stock or ETF holding after checking it. One holding per security. */
export async function saveHolding(h: Holding) {
  const qty = h.qty === '0' ? '0' : cleanQty(h.qty)
  if (!qty) throw new Error('Enter how many you hold, e.g. 25 (up to 4 decimals).')
  if (!Number.isSafeInteger(h.invested) || h.invested < 0) throw new Error('Enter a valid average buy price.')
  const clean: Holding = { ...h, qty }
  if (clean.prevPrice === undefined) delete clean.prevPrice
  if (!validHolding(clean)) throw new Error('This stock is missing its price. Refresh and try again.')
  await db.transaction('rw', db.holdings, async () => {
    const twin = (await db.holdings.toArray()).find(x => x.id !== h.id && listingKey(x) === listingKey(h))
    if (twin) throw new Error(`You’ve already added ${twin.symbol}. Open it to buy more or edit it.`)
    await db.holdings.put(clean)
  })
}
/** Removes a holding. With 'keep-history' its purchases and sales stay (cash and income keep them); otherwise they're undone too. */
export async function deleteHolding(id: string, mode: 'keep-history' | 'delete-history' = 'keep-history') {
  await db.transaction('rw', [db.holdings, db.trades, db.entries], async () => {
    if (mode === 'delete-history') {
      const trades = await db.trades.where('holdingId').equals(id).toArray()
      await db.entries.bulkDelete(trades.map(t => pnlEntryId(t.id)))
      await db.trades.bulkDelete(trades.map(t => t.id))
    }
    await db.holdings.delete(id)
  })
}
/** Saves newer prices for several holdings at once. */
export async function setHoldingPrices(updates: { id: string; price: string; priceDate: string; prevPrice?: string }[]) {
  await db.transaction('rw', db.holdings, async () => {
    for (const u of updates) {
      const h = await db.holdings.get(u.id)
      if (!h) continue
      const next: Holding = { ...h, price: u.price, priceDate: u.priceDate, prevPrice: u.prevPrice }
      if (next.prevPrice === undefined) delete next.prevPrice
      if (validHolding(next)) await db.holdings.put(next)
    }
  })
}

export interface TradeInput { holdingId: string; side: Trade['side']; date: string; qty: string; price: string; charges: number; method: string | null }

/** A checked trade with its totals worked out against the holding as it stands. */
function buildTrade(h: Holding, input: TradeInput, base: { id: string; createdAt: string; cost?: number }): Trade {
  const qty = cleanQty(input.qty), price = cleanPrice(input.price)
  if (!qty) throw new Error('Enter how many shares, e.g. 10 (up to 4 decimals).')
  if (!price) throw new Error('Enter the price per share.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('Pick the date.')
  if (!Number.isSafeInteger(input.charges) || input.charges < 0) throw new Error('Enter charges in rupees, or leave them empty.')
  const amount = tradeTotal(input.side, qty, price, input.charges)
  const t: Trade = { id: base.id, holdingId: h.id, name: h.name, symbol: h.symbol, side: input.side, date: input.date, qty, price, charges: input.charges, amount, method: input.method, createdAt: base.createdAt }
  if (input.side === 'sell') {
    if (amount < 0) throw new Error('Charges can’t be more than the sale amount.')
    if (!input.method) throw new Error('Pick where the money from the sale went.')
    if (compareQty(qty, h.qty) > 0) throw new Error(`You hold ${h.qty} ${h.symbol}. You can’t sell more than that.`)
    t.cost = base.cost ?? saleCost(h.invested, h.qty, qty)
  } else if (amount <= 0) throw new Error('Enter the purchase amount.')
  if (!validTrade(t)) throw new Error('Check the details of this trade.')
  return t
}
/** The holding after a trade is applied (sign 1) or taken back (sign -1). */
function applyTrade(h: Holding, t: Trade, sign: 1 | -1): Holding {
  const buying = (t.side === 'buy') === (sign === 1)
  const qty = addQty(h.qty, t.qty, buying ? 1 : -1)
  if (qty === null) throw new Error(t.side === 'buy' ? `Undoing this purchase would leave less than 0 ${h.symbol}. Change the quantity held first.` : `You hold ${h.qty} ${h.symbol}. You can’t sell more than that.`)
  const move = t.side === 'buy' ? t.amount : (t.cost ?? 0)
  const invested = qty === '0' ? 0 : Math.max(0, h.invested + (buying ? move : -move))
  return { ...h, qty, invested, updatedAt: new Date().toISOString() }
}
/** Keeps a sale's profit-or-loss income entry in step with the sale. */
async function syncPnl(t: Trade) {
  if (t.side !== 'sell') { await db.entries.delete(pnlEntryId(t.id)); return }
  const pnl = tradePnl(t)
  await db.entries.put({ id: pnlEntryId(t.id), kind: 'income', title: `Sold ${t.qty} ${t.symbol}`, category: pnl >= 0 ? PROFIT_CATEGORY : LOSS_CATEGORY, amount: pnl, date: t.date, status: 'received', paymentMethod: t.method ?? undefined, tradeId: t.id })
}

/** Records a purchase or sale: the holding, your cash and (for a sale) the profit or loss all update together. */
export async function recordTrade(input: TradeInput) {
  return db.transaction('rw', [db.holdings, db.trades, db.entries], async () => {
    const h = await db.holdings.get(input.holdingId)
    if (!h) throw new Error('This holding no longer exists.')
    const t = buildTrade(h, input, { id: crypto.randomUUID(), createdAt: new Date().toISOString() })
    await db.holdings.put(applyTrade(h, t, 1))
    await db.trades.put(t)
    await syncPnl(t)
    return t
  })
}
/**
 * Changes a past trade. The holding moves by the difference. A sale keeps what its shares
 * cost unless you change how many were sold, so editing its price or date doesn't shift the cost.
 */
export async function editTrade(id: string, input: Omit<TradeInput, 'holdingId' | 'side'>) {
  return db.transaction('rw', [db.holdings, db.trades, db.entries], async () => {
    const old = await db.trades.get(id)
    if (!old) throw new Error('This trade no longer exists.')
    const h = await db.holdings.get(old.holdingId)
    const full: TradeInput = { ...input, holdingId: old.holdingId, side: old.side }
    const sameQty = cleanQty(input.qty) === old.qty
    if (!h) {
      // The holding was removed: keep the record right without touching any holding.
      if (!sameQty) throw new Error('This holding was removed, so the quantity can’t change. You can still fix the price, charges, date or method.')
      const ghost: Holding = { id: old.holdingId, type: 'stock', exchange: 'NSE', symbol: old.symbol, isin: '', name: old.name, qty: old.qty, invested: old.cost ?? 0, price: old.price, priceDate: old.date, createdAt: old.createdAt }
      const t = buildTrade(ghost, full, { id: old.id, createdAt: old.createdAt, cost: old.cost })
      await db.trades.put(t); await syncPnl(t); return t
    }
    const without = applyTrade(h, old, -1)
    const t = buildTrade(without, full, { id: old.id, createdAt: old.createdAt, cost: old.side === 'sell' && sameQty ? old.cost : undefined })
    await db.holdings.put(applyTrade(without, t, 1))
    await db.trades.put(t)
    await syncPnl(t)
    return t
  })
}
/** Removes a trade as if it never happened: the holding, cash and income go back. */
export async function deleteTrade(id: string) {
  await db.transaction('rw', [db.holdings, db.trades, db.entries], async () => {
    const old = await db.trades.get(id)
    if (!old) return
    const h = await db.holdings.get(old.holdingId)
    if (h) await db.holdings.put(applyTrade(h, old, -1))
    await db.trades.delete(id)
    await db.entries.delete(pnlEntryId(id))
  })
}

export async function saveOther(o: OtherAsset) {
  const clean: OtherAsset = { id: o.id, name: o.name.trim(), value: o.value, createdAt: o.createdAt, updatedAt: new Date().toISOString() }
  if (o.note?.trim()) clean.note = o.note.trim()
  if (!clean.name) throw new Error('Give this investment a name, e.g. Fixed deposit.')
  if (!Number.isSafeInteger(clean.value) || clean.value < 0) throw new Error('Enter its current value.')
  if (!validOther(clean)) throw new Error('Check the details.')
  await db.others.put(clean)
}
export async function deleteOther(id: string) { await db.others.delete(id) }
