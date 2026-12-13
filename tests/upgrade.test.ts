import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'

describe('upgrading an existing phone database', () => {
  it('keeps every record saved by the previous version of the app', async () => {
    const old = new Dexie('stillwell-finance')
    old.version(2).stores({ entries: 'id, kind, date, status', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', settings: 'id', assets: 'id' })
    await old.open()
    await old.table('entries').bulkAdd([
      { id: 'e1', kind: 'expense', title: 'Groceries', category: 'Food', amount: 120000, date: '2026-11-02', status: 'paid' },
      { id: 'e2', kind: 'income', title: 'Salary', category: 'Salary', amount: 9000000, date: '2026-11-01', status: 'received' }
    ])
    await old.table('goals').add({ id: 'g1', title: 'Rainy day', target: 1000000, saved: 50000, kind: 'goal' })
    await old.table('categories').add({ id: 'c1', kind: 'expense', name: 'Pet care' })
    await old.table('settings').put({ id: 'main', currency: 'INR', locale: 'en-IN', openingCash: 500000, luxuryMultiplier: 10, investmentValue: 2000000 })
    old.close()

    const { db, saveEntry } = await import('../src/db')
    expect((await db.entries.toArray()).map(e => e.id).sort()).toEqual(['e1', 'e2'])
    expect(await db.goals.count()).toBe(1)
    expect(await db.categories.count()).toBe(1)
    expect((await db.settings.get('main'))?.openingCash).toBe(500000)
    expect(await db.groups.count()).toBe(0)
    // Old entries stay editable after the upgrade.
    const e1 = (await db.entries.get('e1'))!
    await saveEntry({ ...e1, amount: 150000, title: 'Groceries & fruit' })
    expect(await db.entries.get('e1')).toMatchObject({ amount: 150000, title: 'Groceries & fruit', category: 'Food' })
  })
})
