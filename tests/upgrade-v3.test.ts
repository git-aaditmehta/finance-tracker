import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'

describe('upgrading the current phone database (v3) to add mutual funds', () => {
  it('keeps every record and the other-investments value (now a list item)', async () => {
    const old = new Dexie('stillwell-finance')
    old.version(3).stores({ entries: 'id, kind, date, status, groupId', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', groups: 'id, closed', settings: 'id', assets: 'id' })
    await old.open()
    await old.table('entries').bulkAdd([
      { id: 'e1', kind: 'expense', title: 'Beach shack', category: 'Food', amount: 120000, date: '2026-11-02', status: 'paid', groupId: 'g1' },
      { id: 'e2', kind: 'income', title: 'Salary', category: 'Salary', amount: 9000000, date: '2026-11-01', status: 'received' }
    ])
    await old.table('groups').add({ id: 'g1', title: 'Goa trip', category: 'Travel', createdAt: '2026-11-01T00:00:00.000Z' })
    await old.table('settings').put({ id: 'main', currency: 'INR', locale: 'en-IN', openingCash: 500000, luxuryMultiplier: 10, investmentValue: 2000000, paymentMethods: ['UPI', 'HDFC card'] })
    old.close()

    const { db, saveFund } = await import('../src/db')
    expect((await db.entries.toArray()).map(e => e.id).sort()).toEqual(['e1', 'e2'])
    expect(await db.groups.get('g1')).toMatchObject({ title: 'Goa trip' })
    // The single other-investments amount moved into the new list, so net worth is unchanged.
    expect(await db.settings.get('main')).toMatchObject({ investmentValue: 0, paymentMethods: ['UPI', 'HDFC card'] })
    expect((await db.others.toArray()).map(o => [o.name, o.value])).toEqual([['Other investments', 2000000]])
    expect(await db.funds.count()).toBe(0)
    await saveFund({ id: 'f1', schemeCode: 122639, name: 'Parag Parikh Flexi Cap Fund', units: '10', nav: '96.5337', navDate: '2026-12-18', createdAt: '' })
    expect(await db.funds.count()).toBe(1)
  })
})
