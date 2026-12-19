import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { applySipRun, clearLocalData, confirmSipRun, db, exportBackup, restoreBackup, saveEntry, saveFund, saveGoal, saveGroup, saveMonthlySalary, saveSip, syncSipRuns, updateSettings } from '../src/db'
import { validateBackup } from '../src/model'

/** Fills every part of the app, the way a real phone would be. */
async function fillEverything() {
  await updateSettings({ openingCash: 5000000, investmentValue: 2500000, luxuryMultiplier: 12, hiddenCategories: ['expense:Fun'], paymentMethods: ['UPI', 'HDFC bank', 'Cash'] })
  await db.categories.add({ id: 'c1', kind: 'expense', name: 'Pet care' })
  await saveGroup({ id: 'g1', title: 'Goa trip', category: 'Travel', startDate: '2026-11-01', endDate: '2026-11-05', budget: 3000000, createdAt: '2026-11-01T00:00:00.000Z' })
  await saveEntry({ id: 'e1', kind: 'expense', title: 'Beach shack', category: 'Food', amount: 123450, date: '2026-11-02', status: 'paid', groupId: 'g1', paymentMethod: 'UPI', note: 'sunset' })
  await saveEntry({ id: 'e2', kind: 'income', title: 'Salary', category: 'Salary', amount: 9000000, date: '2026-12-01', status: 'received', paymentMethod: 'HDFC bank' })
  await saveEntry({ id: 'e3', kind: 'expense', title: 'Rent', category: 'Home', amount: 2500000, date: '2026-12-02', status: 'unpaid' })
  await saveGoal({ id: 'gl1', title: 'Rainy day', target: 10000000, saved: 50000, kind: 'goal', targetDate: '2027-12-31' })
  await db.bills.put({ id: 'b1', title: 'Netflix', amount: 64900, dueDay: 7, cadence: 'monthly', category: 'Bills', active: false })
  await saveMonthlySalary({ id: 'sal', title: 'Salary', amount: 9000000, day: 1, active: true, lastReceived: '2026-12-01' })
  await db.assets.put({ id: 'a1', name: 'receipt.txt', mimeType: 'text/plain', data: new Blob(['hello']) })
  await saveFund({ id: 'f1', schemeCode: 122639, name: 'Parag Parikh Flexi Cap Fund', plan: 'Direct Plan', option: 'Growth', category: 'Equity Scheme - Flexi Cap Fund', house: 'PPFAS Mutual Fund', units: '1000.5', invested: 9000050, nav: '96.5337', navDate: '2026-12-18', prevNav: '96.4442', prevNavDate: '2026-12-17', createdAt: '2026-12-10T00:00:00.000Z' })
  await saveFund({ id: 'f2', schemeCode: 118989, name: 'HDFC Mid Cap Fund', units: '210.45', nav: '235.822', navDate: '2026-12-18', createdAt: '2026-12-10T00:00:00.000Z' })
  await saveSip({ id: 's1', fundId: 'f1', amount: 500000, day: 5, start: '2026-11', paidFrom: 'HDFC bank', changes: [{ from: '2027-02', amount: 600000 }], months: { '2027-01': { skip: true }, '2027-03': { amount: 250000 } }, createdAt: '2026-11-01T00:00:00.000Z' })
  await saveSip({ id: 's2', fundId: 'f2', amount: 200000, day: 28, start: '2026-12', paidFrom: null, changes: [], months: {}, paused: true, pausedFrom: '2027-01', createdAt: '2026-12-01T00:00:00.000Z' })
  await syncSipRuns('2026-12-19')
  await confirmSipRun('s1:2026-11'); await applySipRun('s1:2026-11', '95.8963', '2026-11-05')
  await confirmSipRun('s1:2026-12', 450000) // confirmed, waiting for NAV
  // s1:… none left unconfirmed; s2 starts on the 28th, so nothing due yet
}
const strip = (b: Awaited<ReturnType<typeof exportBackup>>) => ({ ...b, exportedAt: '' })

describe('backup and restore of everything', () => {
  afterEach(async () => { await clearLocalData() })

  it('exports every store, and restoring gives back exactly the same data', async () => {
    await fillEverything()
    const first = await exportBackup()
    expect(first.version).toBe(5)
    expect(first.entries).toHaveLength(3)
    expect(first.groups).toHaveLength(1)
    expect(first.goals).toHaveLength(1)
    expect(first.bills).toHaveLength(1)
    expect(first.salaries).toHaveLength(1)
    expect(first.categories).toHaveLength(1)
    expect(first.assets).toHaveLength(1)
    expect(first.funds).toHaveLength(2)
    expect(first.sips).toHaveLength(2)
    expect(first.sipRuns!.map(r => [r.id, r.confirmed, r.applied])).toEqual(expect.arrayContaining([['s1:2026-11', true, true], ['s1:2026-12', true, false]]))
    expect(first.settings).toMatchObject({ openingCash: 5000000, investmentValue: 2500000, hiddenCategories: ['expense:Fun'], paymentMethods: ['UPI', 'HDFC bank', 'Cash'] })

    // Through a file and back, onto a phone with other data on it.
    const file = JSON.parse(JSON.stringify(first))
    await clearLocalData()
    await saveEntry({ id: 'other', kind: 'expense', title: 'Should disappear', category: 'Food', amount: 100, date: '2026-12-01', status: 'paid' })
    await restoreBackup(file)
    const second = await exportBackup()
    expect(strip(second)).toEqual(strip(first))
    expect(await db.entries.get('other')).toBeUndefined()
    expect(await (await db.assets.get('a1'))!.data.text()).toBe('hello')
  })

  it('keeps SIPs working after a restore: no double units, pending NAVs still arrive', async () => {
    await fillEverything()
    const file = JSON.parse(JSON.stringify(await exportBackup()))
    await clearLocalData(); await restoreBackup(file)
    const before = (await db.funds.get('f1'))!.units
    await syncSipRuns('2026-12-19')
    expect((await db.funds.get('f1'))!.units).toBe(before)
    expect(await applySipRun('s1:2026-11', '95.8963', '2026-11-05')).toBe(false) // already applied
    expect(await applySipRun('s1:2026-12', '96.8562', '2026-12-07')).toBe(true)
  })

  it('refuses inconsistent backups instead of half-restoring them', async () => {
    await fillEverything()
    const good = JSON.parse(JSON.stringify(await exportBackup()))
    expect(() => validateBackup({ ...good, sips: [{ ...good.sips[0], fundId: 'missing' }] })).toThrow(/fund that isn’t in it/)
    expect(() => validateBackup({ ...good, funds: [good.funds[0], { ...good.funds[1], schemeCode: good.funds[0].schemeCode }] })).toThrow(/same fund twice/)
    expect(() => validateBackup({ ...good, sipRuns: undefined })).toThrow(/SIPs/)
    await expect(restoreBackup({ ...good, sipRuns: [{ ...good.sipRuns[0], amount: -5 }] })).rejects.toThrow(/instalment/)
    // Nothing was changed by the refused restore.
    expect(await db.funds.count()).toBe(2)
  })

  it('still restores every older backup version', async () => {
    const base = { format: 'stillwell-backup', exportedAt: '', entries: [], salaries: [], bills: [], goals: [], settings: { currency: 'INR', locale: 'en-IN', openingCash: 0, luxuryMultiplier: 10, investmentValue: 100 }, assets: [] }
    for (const b of [{ ...base, version: 1 }, { ...base, version: 2, categories: [] }, { ...base, version: 3, categories: [], groups: [] }, { ...base, version: 4, categories: [], groups: [], funds: [] }]) {
      await restoreBackup(b)
      expect((await db.settings.get('main'))!.investmentValue).toBe(100)
      expect(await db.sips.count()).toBe(0)
    }
  })
})
