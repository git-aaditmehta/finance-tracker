import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addMonths, addUnits, amountFor, dueMonths, navOnOrAfter, nextInstalment, runsToConfirm, sipCash, sipDate, sipPending, sipUnits, stampDuty, upcoming, validateSip, type Sip, type SipRun } from '../src/sip'
import { applySipRun, clearLocalData, confirmSipRun, db, deleteFund, deleteSip, editSipRun, exportBackup, restoreBackup, saveFund, saveSip, syncSipRuns, undoSipRun, updateSettings } from '../src/db'
import { processSips } from '../src/navService'
import { calculateSnapshot, cashHistory } from '../src/model'
import type { MutualFund } from '../src/funds'

const sip = (over: Partial<Sip> = {}): Sip => ({ id: 's1', fundId: 'f1', amount: 500000, day: 5, start: '2026-10', paidFrom: 'Bank transfer', changes: [], months: {}, createdAt: '', ...over })
const fund = (over: Partial<MutualFund> = {}): MutualFund => ({ id: 'f1', schemeCode: 122639, name: 'Parag Parikh Flexi Cap Fund', units: '1000', invested: 9000000, nav: '96.5337', navDate: '2026-12-18', createdAt: '', ...over })

describe('SIP schedule', () => {
  it('handles month maths and short months', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
    expect(sipDate('2027-02', 31)).toBe('2027-02-28')
    expect(sipDate('2028-02', 30)).toBe('2028-02-29')
    expect(sipDate('2026-12', 5)).toBe('2026-12-05')
  })
  it('lists instalments due by today, from the start month', () => {
    expect(dueMonths(sip(), '2026-12-04')).toEqual(['2026-10', '2026-11'])
    expect(dueMonths(sip(), '2026-12-05')).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(dueMonths(sip({ start: '2027-01' }), '2026-12-20')).toEqual([])
  })
  it('leaves out skipped months, paused months and months after a stop', () => {
    expect(dueMonths(sip({ months: { '2026-11': { skip: true } } }), '2026-12-19')).toEqual(['2026-10', '2026-12'])
    expect(dueMonths(sip({ paused: true, pausedFrom: '2026-11' }), '2026-12-19')).toEqual(['2026-10'])
    expect(dueMonths(sip({ end: '2026-11' }), '2026-12-19')).toEqual(['2026-10', '2026-11'])
  })
  it('applies step-ups from their month and one-month changes for that month only', () => {
    const s = sip({ changes: [{ from: '2027-01', amount: 600000 }], months: { '2026-12': { amount: 250000 } } })
    expect(amountFor(s, '2026-11')).toBe(500000)
    expect(amountFor(s, '2026-12')).toBe(250000)
    expect(amountFor(s, '2027-01')).toBe(600000)
    expect(amountFor(s, '2027-06')).toBe(600000)
  })
  it('shows what is coming up, with skips marked', () => {
    const s = sip({ months: { '2027-01': { skip: true } } })
    expect(upcoming(s, '2026-12-19', 3).map(u => [u.date, u.skipped])).toEqual([['2027-01-05', true], ['2027-02-05', false], ['2027-03-05', false]])
    expect(nextInstalment(s, '2026-12-19')?.date).toBe('2027-02-05')
    expect(upcoming(sip({ end: '2026-12' }), '2026-12-19', 3)).toEqual([])
  })
  it('validates SIPs', () => {
    expect(validateSip(sip())).toBeNull()
    expect(validateSip(sip({ amount: 0 }))).toMatch(/amount/)
    expect(validateSip(sip({ day: 32 }))).toMatch(/date/)
    expect(validateSip(sip({ start: '2026-13' }))).toMatch(/month/)
    expect(validateSip(sip({ paidFrom: '' }))).toMatch(/paid from/)
    expect(validateSip(sip({ paidFrom: null }))).toBeNull()
  })
})

describe('SIP units', () => {
  it('takes 0.005% stamp duty and rounds units to 3 decimals', () => {
    expect(stampDuty(500000)).toBe(25)
    expect(stampDuty(1234567)).toBe(62)
    expect(sipUnits(500000, '95.8963')).toBe('52.137')
    expect(sipUnits(500000, '96.4442')).toBe('51.841')
    expect(sipUnits(500000, '235.822')).toBe('21.201')
    expect(sipUnits(0, '10')).toBeNull()
  })
  it('adds and removes units exactly', () => {
    expect(addUnits('1234.567', '52.137')).toBe('1286.704')
    expect(addUnits('1286.704', '52.137', -1)).toBe('1234.567')
    expect(addUnits('10', '10', -1)).toBeNull()
  })
  it('uses the SIP date’s NAV, or the next business day’s', () => {
    const pts = [{ date: '2026-12-08', nav: '97.05' }, { date: '2026-12-04', nav: '96.9' }, { date: '2026-12-09', nav: '97.13' }]
    expect(navOnOrAfter(pts, '2026-12-06')).toEqual({ date: '2026-12-08', nav: '97.05' }) // Saturday → Monday
    expect(navOnOrAfter(pts, '2026-12-04')).toEqual({ date: '2026-12-04', nav: '96.9' })
    expect(navOnOrAfter(pts, '2026-12-10')).toBeUndefined()
  })
})

describe('cash and net worth with SIPs', () => {
  const run = (over: Partial<SipRun>): SipRun => ({ id: 'r', sipId: 's1', fundId: 'f1', fundName: 'F', month: '2026-12', date: '2026-12-05', amount: 500000, paidFrom: 'Bank transfer', confirmed: true, applied: true, units: '52.137', nav: '95.8963', navDate: '2026-12-05', createdAt: '', ...over })
  it('only confirmed instalments paid from a method leave cash', () => {
    const runs = [run({ id: 'a' }), run({ id: 'b', paidFrom: null }), run({ id: 'c', confirmed: false, applied: false })]
    expect(sipCash(runs)).toBe(500000)
    expect(runsToConfirm(runs).map(r => r.id)).toEqual(['c'])
  })
  it('counts confirmed money waiting for its NAV at cost', () => {
    expect(sipPending([run({ applied: false, units: undefined }), run({ id: 'x', confirmed: false, applied: false })])).toBe(500000)
  })
  it('keeps net worth the same when a SIP moves cash into a fund', () => {
    // ₹50,000 cash; a ₹5,000 SIP from the bank, units not yet bought → counted at cost.
    const s = calculateSnapshot([], 5000000, 0, 10000000, { cash: 500000, pending: 500000 })
    expect(s).toMatchObject({ availableCash: 4500000, investmentValue: 10500000, netWorth: 15000000 })
  })
  it('shows SIP cash in the cash history', () => {
    const h = cashHistory([], 5000000, [run({}), run({ id: 'n', confirmed: false })])
    expect(h.map(p => p.amount)).toEqual([5000000, 4500000])
  })
})

describe('SIP storage', () => {
  afterEach(async () => { await clearLocalData() })
  async function setup(over: Partial<Sip> = {}) { await saveFund(fund()); await saveSip(sip(over)) }

  it('adds due instalments waiting for your confirmation, without touching anything', async () => {
    await setup()
    await syncSipRuns('2026-12-19')
    const runs = await db.sipRuns.toArray()
    expect(runs.map(r => r.id).sort()).toEqual(['s1:2026-10', 's1:2026-11', 's1:2026-12'])
    expect(runs.every(r => !r.confirmed && !r.applied)).toBe(true)
    expect(await db.funds.get('f1')).toMatchObject({ units: '1000', invested: 9000000 })
    // Not yet confirmed → units can't be added.
    expect(await applySipRun('s1:2026-12', '95.8963', '2026-12-05')).toBe(false)
  })
  it('adds units and invested only after you confirm, exactly once', async () => {
    await setup({ start: '2026-12' })
    await syncSipRuns('2026-12-19')
    await confirmSipRun('s1:2026-12')
    expect(await applySipRun('s1:2026-12', '95.8963', '2026-12-04')).toBe(false) // NAV before the SIP date
    expect(await applySipRun('s1:2026-12', '95.8963', '2026-12-05')).toBe(true)
    expect(await applySipRun('s1:2026-12', '95.8963', '2026-12-05')).toBe(false) // never twice
    expect(await db.funds.get('f1')).toMatchObject({ units: '1052.137', invested: 9500000 })
    expect(await db.sipRuns.get('s1:2026-12')).toMatchObject({ confirmed: true, applied: true, units: '52.137', nav: '95.8963' })
  })
  it('confirms with a different amount and remembers it for that month', async () => {
    await setup({ start: '2026-12' })
    await syncSipRuns('2026-12-19')
    await confirmSipRun('s1:2026-12', 450000)
    await syncSipRuns('2026-12-19')
    expect((await db.sipRuns.get('s1:2026-12'))!.amount).toBe(450000)
    expect((await db.sips.get('s1'))!.months['2026-12']).toEqual({ amount: 450000 })
  })
  it('“No, skipped” removes the instalment and marks the month skipped', async () => {
    await setup({ start: '2026-12' })
    await syncSipRuns('2026-12-19')
    await undoSipRun('s1:2026-12')
    await syncSipRuns('2026-12-19')
    expect(await db.sipRuns.count()).toBe(0)
    expect((await db.sips.get('s1'))!.months['2026-12']).toEqual({ skip: true })
  })
  it('removing an applied instalment takes its units and amount back out', async () => {
    await setup({ start: '2026-12' })
    await syncSipRuns('2026-12-19'); await confirmSipRun('s1:2026-12'); await applySipRun('s1:2026-12', '95.8963', '2026-12-05')
    await undoSipRun('s1:2026-12')
    expect(await db.funds.get('f1')).toMatchObject({ units: '1000', invested: 9000000 })
  })
  it('editing an instalment moves the fund by the difference', async () => {
    await setup({ start: '2026-12' })
    await syncSipRuns('2026-12-19'); await confirmSipRun('s1:2026-12'); await applySipRun('s1:2026-12', '95.8963', '2026-12-05')
    await editSipRun('s1:2026-12', { amount: 500000, units: '52.2', paidFrom: 'UPI' })
    expect(await db.funds.get('f1')).toMatchObject({ units: '1052.2', invested: 9500000 })
    expect(await db.sipRuns.get('s1:2026-12')).toMatchObject({ units: '52.2', paidFrom: 'UPI' })
  })
  it('your manual units stay; later instalments add on top', async () => {
    await setup({ start: '2026-11' })
    await syncSipRuns('2026-11-30'); await confirmSipRun('s1:2026-11'); await applySipRun('s1:2026-11', '95.8963', '2026-11-05')
    await saveFund({ ...(await db.funds.get('f1'))!, units: '1060.5' }) // you corrected it from Dhan
    await syncSipRuns('2026-12-19'); await confirmSipRun('s1:2026-12'); await applySipRun('s1:2026-12', '96.4442', '2026-12-05')
    expect((await db.funds.get('f1'))!.units).toBe('1112.341')
    expect((await db.sipRuns.get('s1:2026-11'))!.applied).toBe(true)
  })
  it('a step-up changes only instalments from its month', async () => {
    await setup({ start: '2026-11', changes: [{ from: '2026-12', amount: 700000 }] })
    await syncSipRuns('2026-12-19')
    expect((await db.sipRuns.get('s1:2026-11'))!.amount).toBe(500000)
    expect((await db.sipRuns.get('s1:2026-12'))!.amount).toBe(700000)
  })
  it('skipping a month later removes an unconfirmed instalment', async () => {
    await setup({ start: '2026-12' })
    await syncSipRuns('2026-12-19')
    await saveSip(sip({ start: '2026-12', months: { '2026-12': { skip: true } } }))
    await syncSipRuns('2026-12-19')
    expect(await db.sipRuns.count()).toBe(0)
  })
  it('deleting a SIP keeps confirmed instalments; deleting the fund removes its SIPs', async () => {
    await setup({ start: '2026-11' })
    await syncSipRuns('2026-12-19'); await confirmSipRun('s1:2026-11')
    await deleteSip('s1')
    expect((await db.sipRuns.toArray()).map(r => r.id)).toEqual(['s1:2026-11'])
    await saveSip(sip({ id: 's2' }))
    await syncSipRuns('2026-12-19')
    await deleteFund('f1')
    expect(await db.sips.count()).toBe(0)
    expect(await db.sipRuns.where('sipId').equals('s2').count()).toBe(0)
  })
  it('backs up SIPs and instalments', async () => {
    await setup({ start: '2026-12' })
    await syncSipRuns('2026-12-19'); await confirmSipRun('s1:2026-12')
    const backup = await exportBackup()
    expect(backup.version).toBe(5)
    await clearLocalData()
    await restoreBackup(JSON.parse(JSON.stringify(backup)))
    expect(await db.sips.get('s1')).toMatchObject({ amount: 500000, day: 5 })
    expect(await db.sipRuns.get('s1:2026-12')).toMatchObject({ confirmed: true, applied: false })
  })
  it('refuses a SIP for a fund that doesn’t exist', async () => {
    await expect(saveSip(sip())).rejects.toThrow(/fund/)
  })
})

describe('ask before adding (setting)', () => {
  afterEach(async () => { await clearLocalData(); vi.unstubAllGlobals() })
  const history = () => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ history: { 122639: [{ date: '07-12-2026', nav: '96.85620' }, { date: '04-12-2026', nav: '96.90000' }] } }))))
  it('off (default): due instalments are added automatically, with units at the next business day’s NAV', async () => {
    history()
    await saveFund(fund()); await saveSip(sip({ start: '2026-12' }))
    expect(await processSips('2026-12-19')).toBe(1)
    expect(await db.sipRuns.get('s1:2026-12')).toMatchObject({ confirmed: true, applied: true, units: '51.62', navDate: '2026-12-07' })
    expect((await db.funds.get('f1'))!.units).toBe('1051.62')
    expect(await processSips('2026-12-19')).toBe(0) // nothing twice
    expect((await db.funds.get('f1'))!.units).toBe('1051.62')
  })
  it('on: nothing changes until you confirm', async () => {
    history()
    await updateSettings({ sipAsk: true })
    await saveFund(fund()); await saveSip(sip({ start: '2026-12' }))
    expect(await processSips('2026-12-19')).toBe(0)
    expect(await db.sipRuns.get('s1:2026-12')).toMatchObject({ confirmed: false, applied: false })
    expect((await db.funds.get('f1'))!.units).toBe('1000')
    await confirmSipRun('s1:2026-12')
    expect(await processSips('2026-12-19')).toBe(1)
  })
  it('keeps the settings in backups', async () => {
    await updateSettings({ sipAsk: true, sipAdvanced: true })
    const b = await exportBackup()
    expect(b.settings).toMatchObject({ sipAsk: true, sipAdvanced: true })
  })
})
