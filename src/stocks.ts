/**
 * Stocks, ETFs and other investments: the exchange price list, exact value and
 * profit maths, and the search. Pure, so it can be tested on its own.
 *
 * Money is in paise (integers). Quantities and prices are exact decimal text.
 */
import { acronym, divRound, fundChange, fundValue, isValidNav, nearly, normalize, parseDecimal } from './funds'
import type { SipRun } from './sip'

export type HoldingType = 'stock' | 'etf'
export type Exchange = 'NSE' | 'BSE'

/** One security from the exchanges' end-of-day files. */
export interface StockListing {
  type: HoldingType
  exchange: Exchange
  symbol: string
  /** Empty for a few SME shares the exchange lists without one. */
  isin: string
  name: string
  /** Closing price, exactly as published. */
  price: string
  /** The close before it, for the day's change. Empty when not published. */
  prevPrice: string
  /** ISO date of `price`. */
  date: string
  /** What an ETF follows, e.g. "Gold" or "Nifty 50". */
  tracks: string
  /** That day's traded value in ₹ lakh: busier shares rank higher when names tie. */
  turnover: number
}

/** Shares or ETF units you hold. `qty` is "0" once everything is sold; the holding stays for its history. */
export interface Holding {
  id: string
  type: HoldingType
  exchange: Exchange
  symbol: string
  isin: string
  name: string
  /** Quantity held, up to 4 decimals. */
  qty: string
  /** What the shares held cost you, in paise (quantity × average buy price). */
  invested: number
  price: string
  priceDate: string
  prevPrice?: string
  createdAt: string
  updatedAt?: string
}

/** A purchase or sale. Its money moves your cash; a sale's profit or loss counts as income. */
export interface Trade {
  id: string
  holdingId: string
  /** Copied so the history reads well after the holding is removed. */
  name: string
  symbol: string
  side: 'buy' | 'sell'
  date: string
  qty: string
  /** Price per share, as you entered it. */
  price: string
  /** Brokerage, taxes and other charges in paise: added to a purchase, taken off a sale. */
  charges: number
  /** Paise. Buy: what you paid in all. Sell: what you received in all. */
  amount: number
  /** Sell only: what the shares sold had cost you (at your average price). */
  cost?: number
  /** Buy: the payment method it came out of, or null for "don't deduct". Sell: where the money went (always one). */
  method: string | null
  createdAt: string
}

/** Anything else you hold, at a value you type: FD, PPF, gold, NPS… */
export interface OtherAsset { id: string; name: string; value: number; note?: string; createdAt: string; updatedAt?: string }

export const PROFIT_CATEGORY = 'Profit on shares'
export const LOSS_CATEGORY = 'Loss on shares'
/** The income entry that carries a sale's profit or loss has this id. */
export const pnlEntryId = (tradeId: string) => `pnl-${tradeId}`
export const typeLabel = (t: HoldingType) => t === 'etf' ? 'ETF' : 'Stock'

/* ---------- Exact maths ---------- */

const Q = 4
const DATE = /^\d{4}-\d{2}-\d{2}$/
const fromScaled = (v: bigint) => { const s = v.toString().padStart(Q + 1, '0'); const w = s.slice(0, -Q), f = s.slice(-Q).replace(/0+$/, ''); return f ? `${w}.${f}` : w }

/** Typed quantity ("1,250" or "12.5") to exact text, or null unless positive with up to 4 decimals. */
export function cleanQty(input: string): string | null {
  const v = parseDecimal(input.replace(/[,\s]/g, ''), Q)
  return v === null || v <= 0n ? null : fromScaled(v)
}
/** Typed price in rupees to exact text (up to 4 decimals), or null. */
export function cleanPrice(input: string): string | null {
  const v = parseDecimal(input.replace(/[,\s₹]/g, ''), Q)
  return v === null || v <= 0n ? null : fromScaled(v)
}
/** Rupees text (up to 2 decimals) to paise; '' is 0; null when invalid. */
export function rupeesText(input: string): number | null {
  const t = input.replace(/[,\s₹]/g, '')
  if (t === '') return 0
  const v = parseDecimal(t, 2)
  return v === null ? null : Number(v)
}
export const qtyValue = (qty: string, price: string) => qty === '0' ? 0 : fundValue(qty, price)
export function addQty(a: string, b: string, sign: 1 | -1 = 1): string | null {
  const x = parseDecimal(a, Q), y = parseDecimal(b, Q)
  if (x === null || y === null) return null
  const r = x + BigInt(sign) * y
  return r < 0n ? null : fromScaled(r)
}
export const compareQty = (a: string, b: string) => { const x = parseDecimal(a, Q) ?? 0n, y = parseDecimal(b, Q) ?? 0n; return x < y ? -1 : x > y ? 1 : 0 }
/** Average buy price per share in paise (rounded to the paisa), or null when nothing is held. */
export function averagePrice(invested: number, qty: string): number | null {
  const q = parseDecimal(qty, Q)
  return !q ? null : Number(divRound(BigInt(invested) * 10n ** BigInt(Q), q))
}
/**
 * What the shares sold had cost, at your average price: invested × sold ÷ held, to the nearest paisa.
 * Selling everything returns exactly what was invested, so nothing is left over from rounding.
 */
export function saleCost(invested: number, held: string, sold: string): number {
  const h = parseDecimal(held, Q), s = parseDecimal(sold, Q)
  if (!h || s === null || s > h) throw new Error('You can’t sell more than you hold.')
  return s === h ? invested : Number(divRound(BigInt(invested) * s, h))
}
/** Total of a trade in paise: shares × price, plus charges on a purchase or minus them on a sale. */
export function tradeTotal(side: Trade['side'], qty: string, price: string, charges: number): number {
  const gross = fundValue(qty, price)
  return side === 'buy' ? gross + charges : gross - charges
}

/* ---------- Totals ---------- */

export interface MarketTotals { value: number; invested: number; gain: number; dayChange: number; dayBase: number; withDayChange: number; count: number; priceDate: string | null }
export function marketTotals(holdings: Holding[]): MarketTotals {
  const t: MarketTotals = { value: 0, invested: 0, gain: 0, dayChange: 0, dayBase: 0, withDayChange: 0, count: 0, priceDate: null }
  for (const h of holdings) {
    if (h.qty === '0') continue
    const value = qtyValue(h.qty, h.price)
    t.value += value; t.invested += h.invested; t.gain += value - h.invested; t.count++
    if (h.prevPrice) { const c = fundChange(h.qty, h.price, h.prevPrice); t.dayChange += c; t.dayBase += value - c; t.withDayChange++ }
    if (!t.priceDate || h.priceDate > t.priceDate) t.priceDate = h.priceDate
  }
  return t
}
/** Profit (or loss, below zero) on a sale. */
export const tradePnl = (t: Trade) => t.side === 'sell' ? t.amount - (t.cost ?? 0) : 0
export const realisedPnl = (trades: Trade[]) => trades.reduce((n, t) => n + tradePnl(t), 0)
/**
 * How trades move your cash, apart from the profit/loss income entry: purchases paid from
 * a method take their amount out; sales bring back what the shares cost (the profit or loss
 * arrives through its income entry, so together the full sale amount lands in cash).
 */
export function tradeCash(trades: Trade[]) {
  let n = 0
  for (const t of trades) { if (t.side === 'buy') { if (t.method !== null) n -= t.amount } else n += t.cost ?? 0 }
  return n
}
export const othersTotal = (others: OtherAsset[]) => others.reduce((n, o) => n + o.value, 0)

/** Money put into investments, and taken back out, in a period: SIP instalments, purchases and sales. */
export function investFlows(sipRuns: SipRun[], trades: Trade[], keep: (date: string, method: string | null) => boolean) {
  let invested = 0, investedCash = 0, returned = 0, count = 0
  for (const r of sipRuns) if (r.confirmed && keep(r.date, r.paidFrom)) { invested += r.amount; if (r.paidFrom !== null) investedCash += r.amount; count++ }
  for (const t of trades) {
    if (!keep(t.date, t.method)) continue
    if (t.side === 'buy') { invested += t.amount; if (t.method !== null) investedCash += t.amount; count++ }
    else returned += t.cost ?? 0
  }
  return { invested, investedCash, returned, count }
}

/* ---------- Checks ---------- */

const isQty = (v: unknown) => typeof v === 'string' && (v === '0' || cleanQty(v) === v)
const isPaise = (v: unknown, min = 0) => Number.isSafeInteger(v) && (v as number) >= min
export function validHolding(h: unknown): h is Holding {
  if (!h || typeof h !== 'object') return false
  const x = h as Partial<Holding>
  return typeof x.id === 'string' && (x.type === 'stock' || x.type === 'etf') && (x.exchange === 'NSE' || x.exchange === 'BSE')
    && typeof x.symbol === 'string' && !!x.symbol.trim() && typeof x.isin === 'string' && typeof x.name === 'string' && !!x.name.trim()
    && isQty(x.qty) && isPaise(x.invested) && isValidNav(x.price) && typeof x.priceDate === 'string' && DATE.test(x.priceDate)
    && (x.prevPrice === undefined || isValidNav(x.prevPrice)) && typeof x.createdAt === 'string'
}
export function validTrade(t: unknown): t is Trade {
  if (!t || typeof t !== 'object') return false
  const x = t as Partial<Trade>
  const base = typeof x.id === 'string' && typeof x.holdingId === 'string' && typeof x.name === 'string' && typeof x.symbol === 'string'
    && (x.side === 'buy' || x.side === 'sell') && typeof x.date === 'string' && DATE.test(x.date) && typeof x.qty === 'string' && cleanQty(x.qty) === x.qty
    && typeof x.price === 'string' && cleanPrice(x.price) === x.price && isPaise(x.charges) && isPaise(x.amount) && typeof x.createdAt === 'string'
  if (!base) return false
  if (x.side === 'buy') return (x.method === null || (typeof x.method === 'string' && !!x.method.trim())) && x.cost === undefined && x.amount! > 0
  return typeof x.method === 'string' && !!x.method.trim() && isPaise(x.cost)
}
export function validOther(o: unknown): o is OtherAsset {
  if (!o || typeof o !== 'object') return false
  const x = o as Partial<OtherAsset>
  return typeof x.id === 'string' && typeof x.name === 'string' && !!x.name.trim() && isPaise(x.value) && (x.note === undefined || typeof x.note === 'string') && typeof x.createdAt === 'string'
}

/* ---------- Price list ---------- */

export const listingKey = (l: { isin: string; exchange: string; symbol: string }) => l.isin || `${l.exchange}:${l.symbol}`

/** Reads the /api/stocks text. Lines that don't parse are skipped. */
export function parseStockList(text: string): StockListing[] {
  const out: StockListing[] = []
  for (const line of text.split(/\r?\n/)) {
    const c = line.split('|')
    if (c.length < 8) continue
    const [type, exchange, symbol, isin, name, price, prev, date, tracks = '', turnover = '0'] = c
    if ((type !== 'S' && type !== 'E') || (exchange !== 'NSE' && exchange !== 'BSE') || !symbol || !name || !isValidNav(price) || !DATE.test(date)) continue
    if (isin && !/^IN[A-Z0-9]{10}$/.test(isin)) continue
    out.push({ type: type === 'E' ? 'etf' : 'stock', exchange, symbol, isin, name, price, prevPrice: isValidNav(prev) ? prev : '', date, tracks, turnover: Math.max(0, Number(turnover) || 0) })
  }
  return out
}

/** The newest price for a holding from the list; never moves it back to an older one. */
export function priceUpdate(h: Holding, listing: StockListing | undefined): Pick<Holding, 'price' | 'priceDate' | 'prevPrice'> | null {
  if (!listing || listing.date < h.priceDate || (listing.date === h.priceDate && listing.price === h.price && (listing.prevPrice || undefined) === h.prevPrice)) return null
  return { price: listing.price, priceDate: listing.date, prevPrice: listing.prevPrice || undefined }
}

/* ---------- Search ---------- */

const STOP = new Set(['ltd', 'limited', 'the', 'of', 'and', 'co', 'company', 'pvt', 'private'])
const words = (s: string) => normalize(s).split(' ').filter(Boolean)
interface Indexed { l: StockListing; sym: string; name: string[]; tracks: string[]; joined: string; stale: boolean; busy: number }
export interface StockIndex { items: Indexed[]; byKey: Map<string, StockListing>; newest: string }

export function buildStockIndex(list: StockListing[]): StockIndex {
  const newest = list.reduce((d, l) => l.date > d ? l.date : d, '')
  const cutoff = newest ? new Date(Date.parse(`${newest}T00:00:00Z`) - 10 * 86400000).toISOString().slice(0, 10) : ''
  const items = list.map(l => { const name = words(l.name); return { l, sym: normalize(l.symbol).replace(/ /g, ''), name, tracks: words(l.tracks), joined: name.filter(w => !STOP.has(w)).join(''), stale: l.date < cutoff, busy: Math.min(3, Math.log10(1 + l.turnover) * 0.6) } })
  return { items, byKey: new Map(list.map(l => [listingKey(l), l])), newest }
}

function scoreToken(t: string, it: Indexed): number {
  if (it.sym === t) return 20
  if (t.length >= 2 && it.sym.startsWith(t)) return 14
  if (t === 'etf' && it.l.type === 'etf') return 4
  let best = 0
  it.name.forEach((w, i) => {
    if (w === t) best = Math.max(best, i === 0 ? 12 : 10)
    else if (w.startsWith(t)) best = Math.max(best, i === 0 ? 9 : 7)
  })
  if (best >= 7) return best
  // True initials, one letter per word in a row ("hul" = Hindustan Unilever Limited), beat looser abbreviations.
  if (t.length >= 2) for (let i = 0; i + t.length <= it.name.length; i++) if (it.name.slice(i, i + t.length).every((w, k) => w[0] === t[k])) return i === 0 ? 11 : 8
  if (t.length >= 2) for (let i = 0; i < it.name.length; i++) if (acronym(t, it.name, i, STOP)) { best = Math.max(best, i === 0 ? 9 : 6); break }
  if (best) return best
  if (it.tracks.some(w => w.startsWith(t))) return 5
  if (t.length >= 3 && (it.joined.includes(t) || it.sym.includes(t))) return 3
  if (t.length >= 4 && it.name.some(w => nearly(t, w.slice(0, t.length)) || nearly(t, w))) return 2
  return 0
}

/**
 * Finds stocks or ETFs as you type: the symbol ("reliance", "niftybees"), words or word starts
 * ("tata cons"), initials ("tcs", "hul"), what an ETF tracks ("gold"), one-letter typos and ISINs.
 */
export function searchStocks(index: StockIndex, query: string, type?: HoldingType, limit = 30): StockListing[] {
  const raw = query.trim().toUpperCase()
  if (/^IN[A-Z0-9]{10}$/.test(raw)) { const hit = index.byKey.get(raw); return hit && (!type || hit.type === type) ? [hit] : [] }
  // Symbols typed as written, ampersand and all: "m&m" is M&M, "l&t" is LT.
  const compact = query.trim().toLowerCase().replace(/[^a-z0-9&-]/g, '')
  const symbolHit = (it: Indexed) => compact.length >= 2 && (it.l.symbol.toLowerCase() === compact || it.l.symbol.toLowerCase().replace(/[&-]/g, '') === compact.replace(/[&-]/g, ''))
  const tokens = normalize(query).split(' ').filter(t => t && !STOP.has(t))
  if (!tokens.length && !compact) return []
  const scored: { it: Indexed; s: number }[] = []
  for (const it of index.items) {
    if (type && it.l.type !== type) continue
    if (symbolHit(it)) { scored.push({ it, s: 100 }); continue }
    if (!tokens.length) continue
    let s = 0
    for (const t of tokens) { const v = scoreToken(t, it); if (!v) { s = -1; break } s += v }
    if (s < 0) continue
    s += (it.l.exchange === 'NSE' ? 1 : 0) + it.busy + (it.stale ? -8 : 0)
    scored.push({ it, s })
  }
  scored.sort((a, b) => b.s - a.s || a.it.l.symbol.length - b.it.l.symbol.length || a.it.l.symbol.localeCompare(b.it.l.symbol))
  return scored.slice(0, limit).map(x => x.it.l)
}
