import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { clearLocalData, db, deleteEntry, deleteHolding, deleteTrade, editTrade, exportBackup, recordTrade, renamePaymentMethod, restoreBackup, saveHolding, saveOther, updateSettings } from '../src/db'
import { calculateSnapshot, cashHistory, validateBackup } from '../src/model'
import { categoryBreakdown, summarize } from '../src/analytics'
import { averagePrice, buildStockIndex, cleanQty, investFlows, marketTotals, parseStockList, pnlEntryId, priceUpdate, qtyValue, saleCost, searchStocks, tradeCash, tradeTotal, type Holding } from '../src/stocks'

const LIST = [
  'S|NSE|RELIANCE|INE002A01018|Reliance Industries Limited|1246.00|1244.00|2026-12-18|',
  'S|NSE|TCS|INE467B01029|Tata Consultancy Services Limited|2540.00|2495.00|2026-12-18|',
  'S|NSE|HINDUNILVR|INE030A01027|Hindustan Unilever Limited|2301.10|2290.00|2026-12-18|',
  'S|NSE|TATAMOTORS|INE155A01022|Tata Motors Limited|690.50|688.00|2026-12-18|',
  'S|NSE|HDFCBANK|INE040A01034|HDFC Bank Limited|876.45|877.50|2026-12-18|',
  'E|NSE|NIFTYBEES|INF204KB14I2|Nippon India ETF Nifty BEES|294.23|292.62|2026-12-18|Nifty 50',
  'E|NSE|GOLDBEES|INF204KB17I5|Nippon India ETF Gold BEES|102.39|103.04|2026-12-18|Gold',
  'S|BSE|ANDHRAPET|INE714B01016|Andhra Petrochemicals Ltd|34.39|34.04|2026-12-18|',
  'S|NSE|OLDCO|INE000X01010|Old Company Limited|10.00||2026-10-01|',
  'bad|line',
  'S|NSE|NOPRICE|INE000Y01010|No Price Limited|0|0|2026-12-18|'
].join('\n')

const holding = (over: Partial<Holding> = {}): Holding => ({ id: 'h1', type: 'stock', exchange: 'NSE', symbol: 'RELIANCE', isin: 'INE002A01018', name: 'Reliance Industries Limited', qty: '10', invested: 1000000, price: '1246.00', priceDate: '2026-12-18', prevPrice: '1244.00', createdAt: '2026-12-01T00:00:00.000Z', ...over })

describe('price list', () => {
  it('reads the exchange list and skips broken or priceless lines', () => {
    const list = parseStockList(LIST)
    expect(list.map(l => l.symbol)).toEqual(['RELIANCE', 'TCS', 'HINDUNILVR', 'TATAMOTORS', 'HDFCBANK', 'NIFTYBEES', 'GOLDBEES', 'ANDHRAPET', 'OLDCO'])
    expect(list.find(l => l.symbol === 'NIFTYBEES')).toMatchObject({ type: 'etf', tracks: 'Nifty 50', price: '294.23', prevPrice: '292.62' })
    expect(list.find(l => l.symbol === 'OLDCO')!.prevPrice).toBe('')
  })
  it('never moves a holding back to an older price', () => {
    const [rel] = parseStockList(LIST)
    expect(priceUpdate(holding({ price: '1200', priceDate: '2026-12-17' }), rel)).toEqual({ price: '1246.00', priceDate: '2026-12-18', prevPrice: '1244.00' })
    expect(priceUpdate(holding({ priceDate: '2026-12-19', price: '1260' }), rel)).toBeNull()
    expect(priceUpdate(holding(), rel)).toBeNull() // already current
  })
})

describe('search', () => {
  const index = buildStockIndex(parseStockList(LIST))
  const first = (q: string, type?: 'stock' | 'etf') => searchStocks(index, q, type)[0]?.symbol
  it('finds by symbol, name, initials, what an ETF tracks, typos and ISIN', () => {
    expect(first('reliance')).toBe('RELIANCE')
    expect(first('RELI')).toBe('RELIANCE')
    expect(first('tcs')).toBe('TCS')
    expect(first('tata cons')).toBe('TCS')
    expect(first('hul')).toBe('HINDUNILVR')
    expect(first('hdfc bank')).toBe('HDFCBANK')
    expect(first('gold', 'etf')).toBe('GOLDBEES')
    expect(first('nifty 50', 'etf')).toBe('NIFTYBEES')
    expect(first('relaince')).toBe('RELIANCE')
    expect(first('INE467B01029')).toBe('TCS')
    expect(first('andhra')).toBe('ANDHRAPET')
    const amp = buildStockIndex(parseStockList('S|NSE|M&M|INE101A01026|Mahindra & Mahindra Limited|3500|3490|2026-12-18||90000\nS|NSE|LT|INE018A01030|Larsen & Toubro Limited|3900|3880|2026-12-18||80000\nS|NSE|MMTC|INE123F01029|MMTC Limited|70|69|2026-12-18||100'))
    expect(searchStocks(amp, 'm&m')[0].symbol).toBe('M&M')
    expect(searchStocks(amp, 'L&T')[0].symbol).toBe('LT')
    expect(searchStocks(amp, 'mahindra')[0].symbol).toBe('M&M')
  })
  it('keeps to the type you picked and ranks stale listings last', () => {
    expect(searchStocks(index, 'tata', 'etf')).toEqual([])
    expect(searchStocks(index, 'nifty', 'stock')).toEqual([])
    const two = buildStockIndex(parseStockList('S|NSE|AAA|INE000A00001|Alpha Old Limited|10|9|2026-10-01|\nS|NSE|AAB|INE000A00002|Alpha New Limited|10|9|2026-12-18|'))
    expect(searchStocks(two, 'alpha').map(l => l.symbol)).toEqual(['AAB', 'AAA'])
  })
})

describe('exact maths', () => {
  it('values holdings to the paisa', () => {
    expect(qtyValue('10', '1246.00')).toBe(1246000)
    expect(qtyValue('12.5', '294.23')).toBe(367788) // 3677.875 rounds half up
    expect(qtyValue('0', '1246')).toBe(0)
    expect(cleanQty('1,250')).toBe('1250')
    expect(cleanQty('0')).toBeNull()
  })
  it('works out sale cost at the average price, and selling everything returns exactly what was invested', () => {
    expect(saleCost(1000000, '10', '10')).toBe(1000000)
    expect(saleCost(1000000, '10', '3')).toBe(300000)
    expect(saleCost(100000, '3', '1')).toBe(33333)
    expect(saleCost(100000, '3', '2')).toBe(66667)
    expect(() => saleCost(100000, '3', '4')).toThrow(/more than you hold/)
    expect(averagePrice(1600000, '15')).toBe(106667) // ₹1,066.67
  })
  it('adds charges to purchases and takes them off sales', () => {
    expect(tradeTotal('buy', '5', '1200', 2000)).toBe(602000)
    expect(tradeTotal('sell', '10', '1250', 1500)).toBe(1248500)
  })
  it('totals value, invested, gain and the day’s change, leaving sold-out holdings out', () => {
    const t = marketTotals([holding(), holding({ id: 'h2', qty: '0', invested: 0 }), holding({ id: 'h3', symbol: 'NIFTYBEES', isin: 'X', qty: '100', invested: 2800000, price: '294.23', prevPrice: undefined })])
    expect(t).toMatchObject({ value: 1246000 + 2942300, invested: 3800000, gain: 246000 + 142300, dayChange: 2000, withDayChange: 1, count: 2 })
  })
})

describe('buying and selling (the worked example)', () => {
  afterEach(async () => { await clearLocalData() })

  it('10 Reliance at ₹1,000 sold at ₹1,250: ₹12,500 into cash, ₹2,500 counted as income, net worth unchanged', async () => {
    await saveHolding(holding({ price: '1250', prevPrice: undefined }))
    const snap = async () => {
      const [entries, holdings, trades] = await Promise.all([db.entries.toArray(), db.holdings.toArray(), db.trades.toArray()])
      return calculateSnapshot(entries, 5000000, 0, 0, undefined, { value: marketTotals(holdings).value, cash: tradeCash(trades) })
    }
    const before = await snap()
    expect(before).toMatchObject({ availableCash: 5000000, marketValue: 1250000, netWorth: 6250000 })

    const sale = await recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '10', price: '1250', charges: 0, method: 'Bank transfer' })
    expect(sale).toMatchObject({ amount: 1250000, cost: 1000000 })
    expect(await db.holdings.get('h1')).toMatchObject({ qty: '0', invested: 0 })
    const entry = await db.entries.get(pnlEntryId(sale.id))
    expect(entry).toMatchObject({ kind: 'income', category: 'Profit on shares', amount: 250000, status: 'received', paymentMethod: 'Bank transfer', tradeId: sale.id, title: 'Sold 10 RELIANCE' })

    const after = await snap()
    expect(after).toMatchObject({ availableCash: 6250000, marketValue: 0, netWorth: 6250000 })
    expect(summarize(await db.entries.toArray()).income).toBe(250000) // only the profit is income
    const flows = investFlows([], await db.trades.toArray(), () => true)
    expect(flows.returned).toBe(1000000) // your own ₹10,000 came back
    expect(cashHistory(await db.entries.toArray(), 5000000, [], await db.trades.toArray()).at(-1)!.amount).toBe(6250000)
  })

  it('a loss lowers income and still brings the whole sale amount into cash', async () => {
    await saveHolding(holding())
    const sale = await recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '4', price: '900', charges: 1000, method: 'UPI' })
    // 4 × ₹900 − ₹10 = ₹3,590 received; cost 4 × ₹1,000 = ₹4,000; loss ₹410
    expect(sale).toMatchObject({ amount: 359000, cost: 400000 })
    expect(await db.holdings.get('h1')).toMatchObject({ qty: '6', invested: 600000 })
    const entries = await db.entries.toArray()
    expect(entries[0]).toMatchObject({ category: 'Loss on shares', amount: -41000 })
    expect(summarize(entries).income).toBe(-41000)
    const snap = calculateSnapshot(entries, 0, 0, 0, undefined, { value: 0, cash: tradeCash(await db.trades.toArray()) })
    expect(snap.availableCash).toBe(359000)
    const cats = categoryBreakdown(entries, 'income', new Map())
    expect(cats[0]).toMatchObject({ name: 'Loss on shares', amount: -41000, share: 0 })
  })

  it('buying more: cash only moves when you pick a payment method, and the average updates', async () => {
    await saveHolding(holding())
    await recordTrade({ holdingId: 'h1', side: 'buy', date: '2026-12-10', qty: '5', price: '1200', charges: 0, method: 'Bank transfer' })
    let h = (await db.holdings.get('h1'))!
    expect(h).toMatchObject({ qty: '15', invested: 1600000 })
    expect(averagePrice(h.invested, h.qty)).toBe(106667)
    await recordTrade({ holdingId: 'h1', side: 'buy', date: '2026-12-11', qty: '1', price: '1000', charges: 0, method: null })
    h = (await db.holdings.get('h1'))!
    expect(h).toMatchObject({ qty: '16', invested: 1700000 })
    expect(tradeCash(await db.trades.toArray())).toBe(-600000) // only the ₹6,000 paid from the bank
    expect(await db.entries.count()).toBe(0) // purchases aren't income or spending
  })

  it('refuses to sell more than you hold, or a sale with no destination', async () => {
    await saveHolding(holding())
    await expect(recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '11', price: '1250', charges: 0, method: 'UPI' })).rejects.toThrow(/can’t sell more/)
    await expect(recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '1', price: '1250', charges: 0, method: null })).rejects.toThrow(/where the money/)
    await expect(recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '1', price: '10', charges: 2000, method: 'UPI' })).rejects.toThrow(/Charges/)
    expect(await db.holdings.get('h1')).toMatchObject({ qty: '10', invested: 1000000 })
    expect(await db.trades.count()).toBe(0)
  })

  it('editing a sale’s price keeps its cost; changing the quantity works it out again', async () => {
    await saveHolding(holding())
    const sale = await recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '4', price: '1250', charges: 0, method: 'UPI' })
    await recordTrade({ holdingId: 'h1', side: 'buy', date: '2026-12-19', qty: '6', price: '2000', charges: 0, method: null }) // average moves up
    await editTrade(sale.id, { date: '2026-12-17', qty: '4', price: '1300', charges: 0, method: 'Bank transfer' })
    expect(await db.trades.get(sale.id)).toMatchObject({ amount: 520000, cost: 400000, date: '2026-12-17', method: 'Bank transfer' })
    expect(await db.entries.get(pnlEntryId(sale.id))).toMatchObject({ amount: 120000, date: '2026-12-17', paymentMethod: 'Bank transfer' })
    expect(await db.holdings.get('h1')).toMatchObject({ qty: '12', invested: 1800000 })
    await editTrade(sale.id, { date: '2026-12-17', qty: '2', price: '1300', charges: 0, method: 'UPI' })
    // Back to 16 shares costing ₹22,000, then 2 sold at the average ₹1,375 = ₹2,750 cost.
    expect(await db.trades.get(sale.id)).toMatchObject({ amount: 260000, cost: 275000 })
    expect(await db.entries.get(pnlEntryId(sale.id))).toMatchObject({ amount: -15000, category: 'Loss on shares' })
    expect(await db.holdings.get('h1')).toMatchObject({ qty: '14', invested: 1925000 })
  })

  it('deleting a trade undoes it completely, and the profit entry can only go with its sale', async () => {
    await saveHolding(holding())
    const buy = await recordTrade({ holdingId: 'h1', side: 'buy', date: '2026-12-10', qty: '5', price: '1200', charges: 0, method: 'UPI' })
    const sale = await recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '3', price: '1250', charges: 0, method: 'UPI' })
    await expect(deleteEntry(pnlEntryId(sale.id))).rejects.toThrow(/share sale/)
    await deleteTrade(sale.id)
    expect(await db.entries.count()).toBe(0)
    expect(await db.holdings.get('h1')).toMatchObject({ qty: '15', invested: 1600000 })
    await deleteTrade(buy.id)
    expect(await db.holdings.get('h1')).toMatchObject({ qty: '10', invested: 1000000 })
    expect(tradeCash(await db.trades.toArray())).toBe(0)
  })

  it('removing a holding keeps its history unless you ask to undo it too', async () => {
    await saveHolding(holding())
    await recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '2', price: '1250', charges: 0, method: 'UPI' })
    await deleteHolding('h1')
    expect(await db.trades.count()).toBe(1)
    expect(await db.entries.count()).toBe(1)
    await saveHolding(holding({ id: 'h2' }))
    await recordTrade({ holdingId: 'h2', side: 'sell', date: '2026-12-18', qty: '2', price: '1250', charges: 0, method: 'UPI' })
    await deleteHolding('h2', 'delete-history')
    expect(await db.trades.where('holdingId').equals('h2').count()).toBe(0)
    expect(await db.entries.count()).toBe(1)
  })

  it('won’t add the same stock twice', async () => {
    await saveHolding(holding())
    await expect(saveHolding(holding({ id: 'h2' }))).rejects.toThrow(/already added RELIANCE/)
  })

  it('renaming a payment method follows through trades and SIPs', async () => {
    await updateSettings({ paymentMethods: ['UPI', 'Bank transfer'] })
    await saveHolding(holding())
    const sale = await recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '2', price: '1250', charges: 0, method: 'Bank transfer' })
    await renamePaymentMethod('Bank transfer', 'HDFC bank')
    expect((await db.trades.get(sale.id))!.method).toBe('HDFC bank')
    expect((await db.entries.get(pnlEntryId(sale.id)))!.paymentMethod).toBe('HDFC bank')
  })

  it('backs everything up and refuses a backup whose sale and profit entry disagree', async () => {
    await saveHolding(holding())
    await saveOther({ id: 'o1', name: 'PPF', value: 8000000, createdAt: '' })
    const sale = await recordTrade({ holdingId: 'h1', side: 'sell', date: '2026-12-18', qty: '2', price: '1250', charges: 0, method: 'UPI' })
    const b = JSON.parse(JSON.stringify(await exportBackup()))
    await clearLocalData()
    await restoreBackup(b)
    expect(await db.trades.get(sale.id)).toMatchObject({ cost: 200000 })
    expect((await db.others.toArray()).map(o => o.name)).toEqual(['PPF'])
    expect(() => validateBackup({ ...b, entries: b.entries.map((e: { tradeId?: string; amount: number }) => e.tradeId ? { ...e, amount: e.amount + 1 } : e) })).toThrow(/don’t match/)
    expect(() => validateBackup({ ...b, entries: b.entries.filter((e: { tradeId?: string }) => !e.tradeId) })).toThrow(/don’t match/)
    expect(() => validateBackup({ ...b, holdings: [b.holdings[0], { ...b.holdings[0], id: 'x' }] })).toThrow(/same stock twice/)
    expect(() => validateBackup({ ...b, others: undefined })).toThrow(/stocks and other investments/)
  })
})
