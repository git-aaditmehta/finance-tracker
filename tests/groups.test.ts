import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db, deleteEntry, deleteGroup, exportBackup, restoreBackup, saveEntry, saveGroup } from '../src/db'
import type { Entry, ExpenseGroup } from '../src/model'

const goa: ExpenseGroup = { id: 'goa', title: 'Goa trip', category: 'Travel', startDate: '2026-12-01', endDate: '2026-12-05', budget: 3000000, createdAt: '2026-12-01T00:00:00.000Z' }
const item = (id: string, amount: number, extra: Partial<Entry> = {}): Entry => ({ id, kind: 'expense', title: id, category: '', amount, date: '2026-12-02', status: 'paid', groupId: 'goa', ...extra })
afterEach(async () => { await Promise.all([db.entries.clear(), db.groups.clear(), db.settings.clear()]) })

describe('editing entries', () => {
  it('updates any field of an existing entry and trims text', async () => {
    await saveEntry({ id: 'x', kind: 'expense', title: 'Cab', category: 'Transport', amount: 50000, date: '2026-12-01', status: 'unpaid' })
    await saveEntry({ id: 'x', kind: 'income', title: '  Refund  ', category: 'Refund', amount: 20000, date: '2026-12-03', status: 'received', note: ' card refund ', paymentMethod: 'Card' })
    expect(await db.entries.get('x')).toEqual({ id: 'x', kind: 'income', title: 'Refund', category: 'Refund', amount: 20000, date: '2026-12-03', status: 'received', note: 'card refund', paymentMethod: 'Card' })
  })
  it('rejects invalid edits and leaves the stored entry unchanged', async () => {
    const original: Entry = { id: 'y', kind: 'expense', title: 'Lunch', category: 'Food', amount: 30000, date: '2026-12-01', status: 'paid' }
    await saveEntry(original)
    await expect(saveEntry({ ...original, amount: 0 })).rejects.toThrow('amount')
    await expect(saveEntry({ ...original, title: ' ' })).rejects.toThrow('name')
    await expect(saveEntry({ ...original, status: 'received' })).rejects.toThrow('status')
    await expect(saveEntry({ ...original, groupId: 'missing' })).rejects.toThrow('group')
    expect(await db.entries.get('y')).toEqual(original)
  })
  it('deletes an entry', async () => {
    await saveEntry(item('z', 100, { groupId: undefined }))
    await deleteEntry('z')
    expect(await db.entries.count()).toBe(0)
  })
})

describe('expense groups', () => {
  it('refuses income inside a group', async () => {
    await saveGroup(goa)
    await expect(saveEntry(item('i', 100, { kind: 'income', status: 'received' }))).rejects.toThrow('Only expenses')
  })
  it('deleting a group can keep its expenses, giving them the group category', async () => {
    await saveGroup(goa)
    await saveEntry(item('a', 100)); await saveEntry(item('b', 200, { category: 'Food' }))
    await deleteGroup('goa', 'keep-entries')
    expect(await db.groups.count()).toBe(0)
    const rows = (await db.entries.toArray()).sort((x, y) => x.id.localeCompare(y.id))
    expect(rows.map(r => [r.id, r.category, r.groupId])).toEqual([['a', 'Travel', undefined], ['b', 'Food', undefined]])
  })
  it('deleting a group can remove its expenses too', async () => {
    await saveGroup(goa)
    await saveEntry(item('a', 100)); await saveEntry({ ...item('solo', 50), groupId: undefined })
    await deleteGroup('goa', 'delete-entries')
    expect((await db.entries.toArray()).map(e => e.id)).toEqual(['solo'])
  })
  it('round-trips groups through a version 5 backup', async () => {
    await saveGroup(goa); await saveEntry(item('a', 100))
    const backup = await exportBackup()
    expect(backup.version).toBe(5)
    await Promise.all([db.entries.clear(), db.groups.clear()])
    await restoreBackup(JSON.parse(JSON.stringify(backup)))
    expect(await db.groups.get('goa')).toEqual(goa)
    expect((await db.entries.get('a'))?.groupId).toBe('goa')
  })
  it('rejects a backup whose entries point at a missing group', async () => {
    const backup = await exportBackup()
    backup.entries = [item('a', 100)]
    await expect(restoreBackup(backup)).rejects.toThrow('invalid activity entry')
  })
})
