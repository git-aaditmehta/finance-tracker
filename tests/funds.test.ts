import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { amfiDate, buildIndex, cleanUnits, fundChange, fundTotals, fundType, fundValue, parseAmfi, parseDecimal, planLabel, searchFunds, tidyNav, type MutualFund } from '../src/funds'
import { latestPrice } from '../src/navService'
import { calculateSnapshot, validateBackup } from '../src/model'
import { clearLocalData, db, deleteFund, exportBackup, restoreBackup, saveFund } from '../src/db'
import { handleNav } from '../api/nav'

// A slice of AMFI's real NAVAll.txt, with its CRLF line endings, section headers and odd rows.
const AMFI = [
  'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date',
  ' ',
  'Open Ended Schemes(Equity Scheme - Flexi Cap Fund)',
  ' ',
  'PPFAS Mutual Fund',
  ' ',
  '122639;INF879O01027;-;Parag Parikh Flexi Cap Fund;Direct Plan;Growth;96.5337;18-Dec-2026',
  '153964;-;INF879O01308;Parag Parikh Flexi Cap Fund;Direct Plan;Monthly IDCW Payout;96.5337;18-Dec-2026',
  '122640;INF879O01019;-;Parag Parikh Flexi Cap Fund;Regular Plan;Growth;87.8007;18-Dec-2026',
  ' ',
  'Open Ended Schemes(Equity Scheme - Mid Cap Fund)',
  ' ',
  'HDFC Mutual Fund',
  ' ',
  '118989;INF179K01XQ0;-;HDFC Mid Cap Fund;Direct Plan;Growth;235.822;18-Dec-2026',
  '105758;INF179K01CR2;-;HDFC Mid Cap Fund;Regular Plan;Growth;212.329;18-Dec-2026',
  'Open Ended Schemes(Equity Scheme - Multi Cap Fund)',
  'HDFC Mutual Fund',
  '149368;INF179KC1BW5;-;HDFC Multi Cap Fund;Direct Plan;Growth;20.556;18-Dec-2026',
  'Open Ended Schemes(Equity Scheme - Small Cap Fund)',
  'Nippon India Mutual Fund',
  '118778;INF204K01K15;-;Nippon India Small Cap Fund;Direct Plan;Growth;207.3201;18-Dec-2026',
  'Open Ended Schemes(Debt Scheme - Corporate Bond Fund)',
  'ICICI Prudential Mutual Fund',
  '130947;INF109KA1I84;-;ICICI Prudential Corporate Bond Fund;;;14.9782;24-Apr-2020',
  '148304;INF090I01VZ8;-;Franklin India Credit Risk Fund (No. of segregated portfolios-3);Direct Plan;Growth;0.0000;18-Dec-2026',
  '150001;INF000000001;-;Some Fund With Long NAV;Direct Plan;Growth;14.86269632;18-Dec-2026',
  'garbage;row',
].join('\r\n')

const fund = (over: Partial<MutualFund> = {}): MutualFund => ({ id: 'f1', schemeCode: 122639, name: 'Parag Parikh Flexi Cap Fund', plan: 'Direct Plan', option: 'Growth', category: 'Equity Scheme - Flexi Cap Fund', units: '1234.567', nav: '96.5337', navDate: '2026-12-18', createdAt: '2026-12-19T00:00:00.000Z', ...over })

describe('exact fund maths', () => {
  it('parses decimals exactly and refuses extra precision', () => {
    expect(parseDecimal('96.5337', 6)).toBe(96533700n)
    expect(parseDecimal('12', 2)).toBe(1200n)
    expect(parseDecimal('1.234', 2)).toBeNull()
    expect(parseDecimal('-1', 2)).toBeNull()
    expect(parseDecimal('1e3', 2)).toBeNull()
  })
  it('cleans units as typed in Dhan', () => {
    expect(cleanUnits('1,234.567')).toBe('1234.567')
    expect(cleanUnits(' 001.5000 ')).toBe('1.5')
    expect(cleanUnits('12')).toBe('12')
    expect(cleanUnits('0')).toBeNull()
    expect(cleanUnits('0.0000')).toBeNull()
    expect(cleanUnits('1.23456')).toBeNull()
    expect(cleanUnits('abc')).toBeNull()
    expect(cleanUnits('')).toBeNull()
  })
  it('values units × NAV to the paisa, without float error', () => {
    expect(fundValue('1234.567', '96.5337')).toBe(11917732) // ₹1,19,177.32
    expect(fundValue('152.3456', '14.86269632')).toBe(226427) // AMFI NAV with 8 decimals
    expect(fundValue('0.001', '10.0000')).toBe(1)
    expect(fundValue('1', '0.005')).toBe(1) // half a paisa rounds up
    expect(fundChange('1234.567', '96.5337', '96.4442')).toBe(11049)
    expect(fundChange('1234.567', '96.4442', '96.5337')).toBe(-11049)
  })
  it('totals value, gain only where invested is known, and the latest day', () => {
    const t = fundTotals([
      fund({ invested: 10000000, prevNav: '96.4442', prevNavDate: '2026-12-17' }),
      fund({ id: 'f2', schemeCode: 118989, units: '100', nav: '235.822', navDate: '2026-12-18' })
    ])
    expect(t.value).toBe(11917732 + 2358220)
    expect(t.invested).toBe(10000000)
    expect(t.gain).toBe(11917732 - 10000000)
    expect(t.withInvested).toBe(1)
    expect(t.dayChange).toBe(11049)
    expect(t.dayBase).toBe(11917732 - 11049)
    expect(t.withDayChange).toBe(1)
    expect(t.navDate).toBe('2026-12-18')
  })
  it('ignores a previous NAV that is not actually earlier', () => {
    expect(fundTotals([fund({ prevNav: '90', prevNavDate: '2026-12-18' })]).withDayChange).toBe(0)
  })
  it('adds funds to investments and net worth alongside other investments', () => {
    const s = calculateSnapshot([], 10000000, 8000000, 42000000)
    expect(s).toMatchObject({ otherInvestments: 8000000, fundsValue: 42000000, investmentValue: 50000000, netWorth: 60000000 })
    expect(calculateSnapshot([], 100, 200).netWorth).toBe(300)
  })
})

describe('AMFI list', () => {
  const list = parseAmfi(AMFI)
  it('reads every priced scheme with its house and category', () => {
    expect(list.map(f => f.code)).toEqual([122639, 153964, 122640, 118989, 105758, 149368, 118778, 130947, 150001])
    expect(list[0]).toEqual({ code: 122639, name: 'Parag Parikh Flexi Cap Fund', plan: 'Direct Plan', option: 'Growth', nav: '96.5337', date: '2026-12-18', house: 'PPFAS Mutual Fund', category: 'Equity Scheme - Flexi Cap Fund', structure: 'Open Ended Schemes' })
    expect(list.find(f => f.code === 130947)).toMatchObject({ plan: '', option: '', house: 'ICICI Prudential Mutual Fund', date: '2020-04-24' })
  })
  it('skips zero NAVs and broken rows', () => {
    expect(list.some(f => f.code === 148304)).toBe(false)
  })
  it('reads dates strictly', () => {
    expect(amfiDate('18-Dec-2026')).toBe('2026-12-18')
    expect(amfiDate('18-12-2026')).toBe('2026-12-18')
    expect(amfiDate('31-Feb-2026')).toBeNull()
    expect(amfiDate('2026-12-18')).toBeNull()
  })
  it('labels plans and types', () => {
    expect(planLabel(list[0])).toBe('Direct · Growth')
    expect(planLabel({ plan: '', option: '' })).toBe('')
    expect(tidyNav('96.53370')).toBe('96.5337')
    expect(tidyNav('100.000')).toBe('100')
    expect(fundType('Equity Scheme - Flexi Cap Fund')).toBe('Equity')
    expect(fundType('Debt Scheme - Liquid Fund')).toBe('Debt')
    expect(fundType('Hybrid Scheme - Balanced Advantage')).toBe('Hybrid')
    expect(fundType('Other Scheme - Index Funds')).toBe('Index & ETF')
  })
})

describe('fund search', () => {
  const index = buildIndex(parseAmfi(AMFI))
  const top = (q: string) => searchFunds(index, q)[0]?.code
  it('finds funds by initials', () => {
    expect(top('ppfc')).toBe(122639)
    expect(top('PPFC')).toBe(122639)
    expect(top('ppf')).toBe(122639)
    expect(top('hdfc mc')).toBe(118989)
    expect(top('hmc')).toBe(118989)
  })
  it('finds funds by word starts, the fund house and joined words', () => {
    expect(top('parag flexi')).toBe(122639)
    expect(top('ppfas')).toBe(122639)
    expect(top('hdfc mid')).toBe(118989)
    expect(top('midcap')).toBe(118989)
    expect(top('icici pru corp')).toBe(130947)
  })
  it('forgives a one-letter typo', () => {
    expect(top('nipon small')).toBe(118778)
    expect(top('parg parikh')).toBe(122639)
  })
  it('puts direct growth first, then regular, then payouts', () => {
    expect(searchFunds(index, 'parag parikh flexi').map(f => f.code)).toEqual([122639, 122640, 153964])
  })
  it('matches a scheme code exactly', () => {
    expect(searchFunds(index, '122640').map(f => f.code)).toEqual([122640])
  })
  it('ranks schemes without a recent NAV last', () => {
    const r = searchFunds(index, 'f').map(f => f.code)
    expect(r).toContain(130947)
    expect(r[r.length - 1]).toBe(130947)
  })
  it('returns nothing for empty or unmatched queries', () => {
    expect(searchFunds(index, '   ')).toEqual([])
    expect(searchFunds(index, 'zzzz qqq')).toEqual([])
  })
})

describe('choosing the latest NAV', () => {
  const f = fund({ nav: '96.4442', navDate: '2026-12-17', prevNav: '95.8963', prevNavDate: '2026-12-16' })
  it('takes the newest NAV and the one just before it', () => {
    expect(latestPrice(f, { nav: '96.5337', date: '2026-12-18' }, [{ nav: '96.5337', date: '2026-12-18' }, { nav: '96.4442', date: '2026-12-17' }]))
      .toEqual({ nav: '96.5337', navDate: '2026-12-18', prevNav: '96.4442', prevNavDate: '2026-12-17' })
  })
  it('uses the stored NAV as the previous one when history is unavailable', () => {
    expect(latestPrice(f, { nav: '96.5337', date: '2026-12-18' }, [])).toEqual({ nav: '96.5337', navDate: '2026-12-18', prevNav: '96.4442', prevNavDate: '2026-12-17' })
  })
  it('never moves back to an older NAV', () => {
    expect(latestPrice(f, { nav: '90', date: '2026-12-10' }, [])).toEqual({ nav: '96.4442', navDate: '2026-12-17', prevNav: '95.8963', prevNavDate: '2026-12-16' })
  })
  it('prefers a newer NAV from history over an older AMFI file', () => {
    expect(latestPrice(f, { nav: '96.4442', date: '2026-12-17' }, [{ nav: '96.6', date: '2026-12-18' }, { nav: '96.4442', date: '2026-12-17' }]))
      .toMatchObject({ nav: '96.6', navDate: '2026-12-18', prevNav: '96.4442' })
  })
})

describe('saving funds', () => {
  afterEach(async () => { await clearLocalData() })
  it('saves exact units and invested amount, and edits them', async () => {
    await saveFund(fund({ units: '1,234.5670', invested: 10000000 }))
    expect(await db.funds.get('f1')).toMatchObject({ units: '1234.567', invested: 10000000 })
    await saveFund({ ...(await db.funds.get('f1'))!, units: '1300.1', invested: undefined })
    const saved = (await db.funds.get('f1'))!
    expect(saved.units).toBe('1300.1')
    expect('invested' in saved).toBe(false)
  })
  it('refuses bad units, amounts, prices and duplicates', async () => {
    await expect(saveFund(fund({ units: '0' }))).rejects.toThrow(/units/)
    await expect(saveFund(fund({ units: '1.23456' }))).rejects.toThrow(/units/)
    await expect(saveFund(fund({ invested: -1 }))).rejects.toThrow(/invested/)
    await expect(saveFund(fund({ invested: 1.5 }))).rejects.toThrow(/invested/)
    await expect(saveFund(fund({ nav: '0' }))).rejects.toThrow(/price/)
    await saveFund(fund())
    await expect(saveFund(fund({ id: 'f2' }))).rejects.toThrow(/already added/)
    await deleteFund('f1')
    expect(await db.funds.count()).toBe(0)
  })
  it('backs funds up and restores them', async () => {
    await saveFund(fund({ invested: 10000000, prevNav: '96.4442', prevNavDate: '2026-12-17' }))
    const backup = await exportBackup()
    expect(backup.version).toBe(5)
    expect(backup.funds).toHaveLength(1)
    await clearLocalData()
    await restoreBackup(JSON.parse(JSON.stringify(backup)))
    expect(await db.funds.get('f1')).toMatchObject({ units: '1234.567', invested: 10000000, nav: '96.5337', prevNav: '96.4442' })
  })
  it('still restores older backups without funds', async () => {
    const v3 = { format: 'stillwell-backup', version: 3, exportedAt: '', entries: [], salaries: [], bills: [], goals: [], categories: [], groups: [], settings: { currency: 'INR', locale: 'en-IN', openingCash: 0, luxuryMultiplier: 10, investmentValue: 500000 }, assets: [] }
    await restoreBackup(v3)
    expect(await db.funds.count()).toBe(0)
  })
  it('rejects a backup with a broken fund', () => {
    const bad = { format: 'stillwell-backup', version: 4, exportedAt: '', entries: [], salaries: [], bills: [], goals: [], categories: [], groups: [], funds: [{ ...fund(), units: '1.234567' }], settings: { currency: 'INR', locale: 'en-IN', openingCash: 0, luxuryMultiplier: 10, investmentValue: 0 }, assets: [] }
    expect(() => validateBackup(bad)).toThrow(/mutual fund/)
  })
})

describe('/api/nav', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const call = (q: string, method = 'GET') => handleNav(new Request(`https://x.test/api/nav${q}`, { method }))
  it('rejects anything but a list or numeric history request', async () => {
    expect((await call('')).status).toBe(400)
    expect((await call('?history=abc')).status).toBe(400)
    expect((await call('?history=1,https://evil')).status).toBe(400)
    expect((await call('?list=1', 'POST')).status).toBe(405)
  })
  it('passes AMFI’s file through with CDN caching', async () => {
    const big = AMFI + '\r\n' + Array.from({ length: 800 }, (_, i) => `${200000 + i};X;-;Filler ${i};Direct Plan;Growth;10.0000;18-Dec-2026`).join('\r\n')
    const fetchMock = vi.fn(async () => new Response(big, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const res = await call('?list=1')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('s-maxage')
    expect(parseAmfi(await res.text()).length).toBe(809)
  })
  it('rebuilds the list from mfapi.in when AMFI is down', async () => {
    const rows = Array.from({ length: 6000 }, (_, i) => ({ schemeCode: 300000 + i, schemeName: `Filler Fund ${i} - Direct Plan - Growth`, fundHouse: 'Filler MF', schemeType: 'Open Ended Schemes', schemeCategory: 'Equity Scheme - Flexi Cap Fund', nav: '10.50000', date: '18-12-2026' }))
    rows.push({ schemeCode: 122639, schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth', fundHouse: 'PPFAS Mutual Fund', schemeType: 'Open Ended Schemes', schemeCategory: 'Equity Scheme - Flexi Cap Fund', nav: '96.53370', date: '18-12-2026' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('amfiindia') ? new Response('down', { status: 503 }) : new Response(JSON.stringify(rows))))
    const res = await call('?list=1')
    expect(res.status).toBe(200)
    expect(res.headers.get('x-source')).toBe('mfapi')
    const list = parseAmfi(await res.text())
    expect(list).toHaveLength(6001)
    expect(list.find(f => f.code === 122639)).toMatchObject({ nav: '96.53370', date: '2026-12-18', house: 'PPFAS Mutual Fund', category: 'Equity Scheme - Flexi Cap Fund' })
    expect(searchFunds(buildIndex(list), 'ppfc')[0].code).toBe(122639)
  })
  it('reports a failure instead of passing on a bad file', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>maintenance</html>', { status: 200 })))
    expect((await call('?list=1')).status).toBe(502)
  })
  it('returns recent NAVs per scheme and skips failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/122639?')
      ? new Response(JSON.stringify({ data: [{ date: '18-12-2026', nav: '96.53370' }, { date: '17-12-2026', nav: '96.44420' }] }))
      : new Response('nope', { status: 500 })))
    const body = await (await call('?history=122639,999999')).json()
    expect(body).toEqual({ history: { 122639: [{ date: '18-12-2026', nav: '96.53370' }, { date: '17-12-2026', nav: '96.44420' }] } })
  })
})
