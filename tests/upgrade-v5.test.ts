import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'

// The database on the phone today is version 5 (funds and SIPs). Opening the new app must keep all of it.
describe('upgrading the current phone database (v5) to add stocks', () => {
  it('keeps every record, and the other-investments amount becomes a list item', async () => {
    const old = new Dexie('stillwell-finance')
    old.version(5).stores({ entries: 'id, kind, date, status, groupId', salaries: 'id, active', bills: 'id, active, dueDay', goals: 'id, kind', categories: 'id, kind, name', groups: 'id, closed', settings: 'id', assets: 'id', funds: 'id, schemeCode', cache: 'key', sips: 'id, fundId', sipRuns: 'id, sipId, fundId, date' })
    await old.open()
    await old.table('entries').bulkAdd([{ id: 'e1', kind: 'income', title: 'Salary', category: 'Salary', amount: 9000000, date: '2026-12-01', status: 'received' }])
    await old.table('funds').add({ id: 'f1', schemeCode: 122639, name: 'Parag Parikh Flexi Cap Fund', units: '1051.62', invested: 9500000, nav: '96.5337', navDate: '2026-12-18', createdAt: '' })
    await old.table('sips').add({ id: 's1', fundId: 'f1', amount: 500000, day: 5, start: '2026-12', paidFrom: 'Bank transfer', changes: [], months: {}, createdAt: '' })
    await old.table('sipRuns').add({ id: 's1:2026-12', sipId: 's1', fundId: 'f1', fundName: 'Parag Parikh Flexi Cap Fund', month: '2026-12', date: '2026-12-05', amount: 500000, paidFrom: 'Bank transfer', confirmed: true, units: '51.62', nav: '96.8562', navDate: '2026-12-07', applied: true, createdAt: '' })
    await old.table('settings').put({ id: 'main', currency: 'INR', locale: 'en-IN', openingCash: 500000, luxuryMultiplier: 10, investmentValue: 2000000, sipAsk: true })
    old.close()

    const { db, exportBackup } = await import('../src/db')
    expect((await db.entries.toArray()).map(e => e.id)).toEqual(['e1'])
    expect(await db.funds.get('f1')).toMatchObject({ units: '1051.62', invested: 9500000 })
    expect(await db.sips.count()).toBe(1)
    expect(await db.sipRuns.get('s1:2026-12')).toMatchObject({ applied: true, units: '51.62' })
    expect(await db.settings.get('main')).toMatchObject({ investmentValue: 0, sipAsk: true, openingCash: 500000 })
    expect((await db.others.toArray()).map(o => [o.name, o.value])).toEqual([['Other investments', 2000000]])
    expect(await db.holdings.count()).toBe(0)
    const b = await exportBackup()
    expect(b.version).toBe(6)
    expect(b.others).toHaveLength(1)
  })
})
