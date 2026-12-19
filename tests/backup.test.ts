import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { clearLocalData, db, exportBackup, restoreBackup, saveMonthlySalary } from '../src/db'
import { DEFAULT_SETTINGS, type FinanceBackup } from '../src/model'

const sampleBackup = (): FinanceBackup => ({
  format: 'stillwell-backup', version: 2, exportedAt: '2026-11-04T00:00:00.000Z',
  entries: [{ id: 'entry-1', kind: 'expense', title: 'Market', category: 'Food', amount: 25000, date: '2026-11-03', status: 'paid' }],
  salaries: [{ id: 'salary-1', title: 'Salary', amount: 5000000, day: 1, active: true }],
  bills: [{ id: 'bill-1', title: 'Phone', amount: 50000, dueDay: 8, cadence: 'monthly', category: 'Utilities', active: true }],
  goals: [{ id: 'goal-1', title: 'Rainy day', target: 1000000, saved: 200000, kind: 'goal' }],
  categories: [{ id: 'category-1', kind: 'expense', name: 'Pet care' }],
  settings: { ...DEFAULT_SETTINGS, openingCash: 700000, investmentValue: 3000000, luxuryMultiplier: 12 },
  assets: [{ id: 'asset-1', name: 'receipt.png', mimeType: 'image/png', data: btoa('receipt-data') }]
})

afterEach(async () => { await clearLocalData() })

describe('local data controls', () => {
  it('saves one valid recurring salary and keeps the existing one if input is invalid', async () => {
    const salary = { id: 'salary-test', title: 'Monthly salary', amount: 4500000, day: 5, active: true }
    await saveMonthlySalary(salary)
    expect(await db.salaries.toArray()).toEqual([salary])
    await expect(saveMonthlySalary({ ...salary, amount: 0 })).rejects.toThrow('salary amount')
    expect(await db.salaries.toArray()).toEqual([salary])
  })
  it('clears all finance stores', async () => {
    await restoreBackup(sampleBackup())
    await clearLocalData()
    const [entries, salaries, bills, goals, categories, settings, assets] = await Promise.all([db.entries.toArray(), db.salaries.toArray(), db.bills.toArray(), db.goals.toArray(), db.categories.toArray(), db.settings.toArray(), db.assets.toArray()])
    expect([entries, salaries, bills, goals, categories, settings, assets].every(store => store.length === 0)).toBe(true)
  })
})

describe('versioned backup and restore', () => {
  it('restores a version 2 backup and re-exports it as version 6 with every store intact', async () => {
    const backup = sampleBackup()
    await restoreBackup(backup)
    const exported = await exportBackup()
    expect(exported.entries).toEqual(backup.entries)
    expect(exported.salaries).toEqual(backup.salaries)
    expect(exported.bills).toEqual(backup.bills)
    expect(exported.goals).toEqual(backup.goals)
    expect(exported.categories).toEqual(backup.categories)
    expect(exported.version).toBe(6)
    expect(exported.groups).toEqual([])
    // Other investments were one amount in older backups; it comes back as the first item of the list.
    expect(exported.settings).toEqual({ ...backup.settings, investmentValue: 0 })
    expect(backup.settings.investmentValue > 0 ? exported.others!.map(o => [o.name, o.value]) : exported.others).toEqual(backup.settings.investmentValue > 0 ? [['Other investments', backup.settings.investmentValue]] : [])
    expect(exported.assets).toEqual(backup.assets)
  })
  it('restores a version 1 backup without custom categories', async () => {
    const legacy = sampleBackup()
    legacy.version = 1
    delete legacy.categories
    await restoreBackup(legacy)
    expect(await db.categories.toArray()).toEqual([])
  })
  it('replaces existing data as one restore operation', async () => {
    await restoreBackup(sampleBackup())
    await expect(restoreBackup({ format: 'stillwell-backup', version: 99 })).rejects.toThrow('not supported')
    expect((await db.entries.toArray()).map(entry => entry.id)).toEqual(['entry-1'])
  })
})
