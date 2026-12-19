import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { applySipRun, clearLocalData, confirmSipRun, db, exportBackup, recordTrade, restoreBackup, saveEntry, saveFund, saveGoal, saveGroup, saveHolding, saveMonthlySalary, saveOther, saveSip, syncSipRuns, updateSettings } from '../src/db'
import { validateBackup } from '../src/model'

/** Fills every part of the app, the way a real phone would be. */
async function fillEverything() {
  await updateSettings({ openingCash: 5000000, investmentValue: 0, luxuryMultiplier: 12, hiddenCategories: ['expense:Fun'], paymentMethods: ['UPI', 'HDFC bank', 'Cash'] })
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
  await saveOther({ id: 'o1', name: 'Fixed deposit', value: 2500000, note: 'SBI, 7.1%', createdAt: '2026-12-01T00:00:00.000Z' })
  await saveOther({ id: 'o2', name: 'Gold', value: 450050, createdAt: '2026-12-01T00:00:00.000Z' })
  await saveHolding({ id: 'h1', type: 'stock', exchange: 'NSE', symbol: 'RELIANCE', isin: 'INE002A01018', name: 'Reliance Industries Limited', qty: '10', invested: 1000000, price: '1246.00', priceDate: '2026-12-18', prevPrice: '1244.00', createdAt: '2026-12-01T00:00:00.000Z' })
  await saveHolding({ id: 'h2', type: 'etf', exchange: 'NSE', symbol: 'NIFTYBEES', isin: 'INF204KB14I2', name: 'Nippon India ETF Nifty BEES', qty: '100', invested: 2800000, price: '294.23', priceDate: '2026-12-18', createdAt: '2026-12-01T00:00:00.000Z' })
  await recordTrade({ holdingId: 'h1', side: 'buy', date: '2026-12-10', qty: '5', price: '1200', charges: 2000, method: 'HDFC bank' })
  await recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-15', qty: '3', price: '1250', charges: 1500, method: 'HDFC bank' })
}
const strip = (b: Awaited<ReturnType<typeof exportBackup>>) => ({ ...b, exportedAt: '' })

describe('backup and restore of everything', () => {
  afterEach(async () => { await clearLocalData() })

  it('exports every store, and restoring gives back exactly the same data', async () => {
    await fillEverything()
    const first = await exportBackup()
    expect(first.version).toBe(6)
    expect(first.entries).toHaveLength(4) // 3 of yours + the sale's profit entry
    expect(first.groups).toHaveLength(1)
    expect(first.goals).toHaveLength(1)
    expect(first.bills).toHaveLength(1)
    expect(first.salaries).toHaveLength(1)
    expect(first.categories).toHaveLength(1)
    expect(first.assets).toHaveLength(1)
    expect(first.funds).toHaveLength(2)
    expect(first.sips).toHaveLength(2)
    expect(first.sipRuns!.map(r => [r.id, r.confirmed, r.applied])).toEqual(expect.arrayContaining([['s1:2026-11', true, true], ['s1:2026-12', true, false]]))
    expect(first.holdings).toHaveLength(2)
    expect(first.trades!.map(t => t.side)).toEqual(expect.arrayContaining(['buy', 'sell']))
    expect(first.others!.map(o => o.name).sort()).toEqual(['Fixed deposit', 'Gold'])
    expect(first.entries!.filter(e => e.tradeId)).toHaveLength(1)
    expect(first.settings).toMatchObject({ openingCash: 5000000, investmentValue: 0, hiddenCategories: ['expense:Fun'], paymentMethods: ['UPI', 'HDFC bank', 'Cash'] })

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
    for (const b of [{ ...base, version: 1 }, { ...base, version: 2, categories: [] }, { ...base, version: 3, categories: [], groups: [] }, { ...base, version: 4, categories: [], groups: [], funds: [] }, { ...base, version: 5, categories: [], groups: [], funds: [], sips: [], sipRuns: [] }]) {
      await restoreBackup(b)
      // The old single amount becomes the first item of the other-investments list.
      expect((await db.settings.get('main'))!.investmentValue).toBe(0)
      expect((await db.others.toArray()).map(o => [o.name, o.value])).toEqual([['Other investments', 100]])
      expect(await db.sips.count()).toBe(0)
    }
  })
})
