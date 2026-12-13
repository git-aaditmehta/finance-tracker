import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { addPaymentMethod, clearLocalData, db, exportBackup, getSettings, movePaymentMethod, removeCategory, removePaymentMethod, renameCategory, renamePaymentMethod, restoreBackup, restoreCategory, saveEntry, saveGoal, saveGroup } from '../src/db'
import { DEFAULT_PAYMENT_METHODS, paymentMethodsOf, visibleCategories, type Entry } from '../src/model'

const entry = (id: string, category: string, extra: Partial<Entry> = {}): Entry => ({ id, kind: 'expense', title: id, category, amount: 1000, date: '2026-12-01', status: 'paid', ...extra })
afterEach(async () => { await clearLocalData() })

describe('categories', () => {
  it('renames a built-in category everywhere and hides the old name', async () => {
    await saveGroup({ id: 'g', title: 'Trip', category: 'Food', createdAt: '2026-12-01' })
    await saveEntry(entry('a', 'Food')); await saveEntry(entry('b', 'Home'))
    await db.bills.put({ id: 'bill', title: 'Tiffin', amount: 100, dueDay: 1, cadence: 'monthly', category: 'Food', active: true })
    await renameCategory('expense', 'Food', 'Food & dining')
    expect((await db.entries.get('a'))?.category).toBe('Food & dining')
    expect((await db.entries.get('b'))?.category).toBe('Home')
    expect((await db.groups.get('g'))?.category).toBe('Food & dining')
    expect((await db.bills.get('bill'))?.category).toBe('Food & dining')
    const settings = await getSettings()
    expect(settings.hiddenCategories).toEqual(['expense:Food'])
    const list = visibleCategories('expense', await db.categories.toArray(), settings.hiddenCategories)
    expect(list).toContain('Food & dining'); expect(list).not.toContain('Food')
  })
  it('renames your own category, refusing a name that is taken', async () => {
    await db.categories.put({ id: 'c', kind: 'expense', name: 'Pets' })
    await saveEntry(entry('a', 'Pets'))
    await expect(renameCategory('expense', 'Pets', 'home')).rejects.toThrow('already exists')
    await renameCategory('expense', 'Pets', 'Pet care')
    expect(await db.categories.toArray()).toEqual([{ id: 'c', kind: 'expense', name: 'Pet care' }])
    expect((await db.entries.get('a'))?.category).toBe('Pet care')
  })
  it('only renames entries of the same kind', async () => {
    await saveEntry(entry('out', 'Other')); await saveEntry(entry('in', 'Refund', { kind: 'income', status: 'received' }))
    await db.categories.put({ id: 'x', kind: 'expense', name: 'Refund' })
    await renameCategory('expense', 'Refund', 'Returns')
    expect((await db.entries.get('in'))?.category).toBe('Refund')
  })
  it('hides and restores built-ins, deletes your own, and keeps entry labels', async () => {
    await db.categories.put({ id: 'c', kind: 'expense', name: 'Pets' })
    await saveEntry(entry('a', 'Health'))
    await removeCategory('expense', 'Health'); await removeCategory('expense', 'Pets')
    expect(await db.categories.count()).toBe(0)
    expect((await getSettings()).hiddenCategories).toEqual(['expense:Health'])
    expect((await db.entries.get('a'))?.category).toBe('Health')
    await restoreCategory('expense', 'Health')
    expect((await getSettings()).hiddenCategories).toEqual([])
    await expect(removeCategory('expense', 'Other')).rejects.toThrow('always available')
  })
})

describe('payment methods', () => {
  it('adds, renames everywhere, reorders and removes', async () => {
    await saveEntry(entry('a', 'Food', { paymentMethod: 'Card' }))
    await addPaymentMethod('Paytm')
    await expect(addPaymentMethod('paytm')).rejects.toThrow('already exists')
    await renamePaymentMethod('Card', 'HDFC card')
    expect((await db.entries.get('a'))?.paymentMethod).toBe('HDFC card')
    await movePaymentMethod('Paytm', -1)
    expect(paymentMethodsOf(await getSettings())).toEqual(['UPI', 'HDFC card', 'Cash', 'Paytm', 'Bank transfer'])
    await removePaymentMethod('Cash')
    expect(paymentMethodsOf(await getSettings())).not.toContain('Cash')
  })
  it('starts from the defaults', async () => { expect(paymentMethodsOf(await getSettings())).toEqual(DEFAULT_PAYMENT_METHODS) })
})

describe('goals', () => {
  it('saves edits and rejects invalid ones', async () => {
    const goal = { id: 'g', title: 'Bike', target: 100000, saved: 20000, kind: 'goal' as const }
    await saveGoal(goal)
    await saveGoal({ ...goal, title: ' Superbike ', target: 200000, saved: 50000, targetDate: '2027-06-01' })
    expect(await db.goals.get('g')).toEqual({ id: 'g', title: 'Superbike', target: 200000, saved: 50000, kind: 'goal', targetDate: '2027-06-01' })
    await expect(saveGoal({ ...goal, saved: 300000 })).rejects.toThrow('more than the target')
    await expect(saveGoal({ ...goal, target: 0 })).rejects.toThrow('greater than zero')
  })
})

describe('backups keep your customisations', () => {
  it('round-trips hidden categories and payment methods', async () => {
    await renameCategory('expense', 'Fun', 'Going out'); await addPaymentMethod('Paytm')
    const backup = JSON.parse(JSON.stringify(await exportBackup()))
    await clearLocalData()
    await restoreBackup(backup)
    const s = await getSettings()
    expect(s.hiddenCategories).toEqual(['expense:Fun'])
    expect(s.paymentMethods).toContain('Paytm')
    expect((await db.categories.toArray()).map(c => c.name)).toEqual(['Going out'])
  })
})
