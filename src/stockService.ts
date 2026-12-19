import { db, setHoldingPrices } from './db'
import { buildStockIndex, listingKey, parseStockList, priceUpdate, type Holding, type StockIndex } from './stocks'

/** How long the downloaded price list counts as fresh. The exchanges publish once each evening. */
const FRESH_MS = 3 * 60 * 60 * 1000
const CHECKED_KEY = 'stillwell-stocks-checked'
let memo: { index: StockIndex; fetchedAt: number } | null = null

async function download() {
  const res = await fetch('/api/stocks', { cache: 'no-store' })
  const text = res.ok ? await res.text() : ''
  const list = parseStockList(text)
  if (list.length < 500) throw new Error('The stock list didn’t load. Check your connection and try again.')
  const fetchedAt = Date.now()
  await db.cache.put({ key: 'stocks', text, fetchedAt })
  memo = { index: buildStockIndex(list), fetchedAt }
  return memo
}

/** Every NSE and BSE stock and ETF with its latest close, kept on the phone so search is instant. */
export async function getStockIndex(fresh = false): Promise<{ index: StockIndex; fetchedAt: number; offline?: boolean }> {
  if (!fresh && memo && Date.now() - memo.fetchedAt < FRESH_MS) return memo
  if (!memo) {
    const saved = await db.cache.get('stocks')
    if (saved) { const list = parseStockList(saved.text); if (list.length >= 500) memo = { index: buildStockIndex(list), fetchedAt: saved.fetchedAt } }
    if (memo && !fresh && Date.now() - memo.fetchedAt < FRESH_MS) return memo
  }
  try { return await download() }
  catch (e) { if (memo) return { ...memo, offline: true }; throw e }
}
export const cachedStockIndex = () => memo

/** Updates your holdings to the latest closing prices. Quantities and amounts invested never change here. */
export async function refreshHoldingPrices(holdings: Holding[]) {
  if (!holdings.length) return { updated: 0, notFound: [] as string[], offline: false }
  const { index, offline } = await getStockIndex(true)
  const notFound: string[] = []
  const updates: { id: string; price: string; priceDate: string; prevPrice?: string }[] = []
  for (const h of holdings) {
    const listing = index.byKey.get(listingKey(h)) ?? index.items.find(i => i.l.exchange === h.exchange && i.l.symbol === h.symbol)?.l
    if (!listing) { if (h.qty !== '0') notFound.push(h.symbol); continue }
    const next = priceUpdate(h, listing)
    if (next) updates.push({ id: h.id, ...next })
  }
  if (updates.length) await setHoldingPrices(updates)
  localStorage.setItem(CHECKED_KEY, String(Date.now()))
  return { updated: updates.length, notFound, offline: !!offline }
}
export const stockPricesDue = () => Date.now() - Number(localStorage.getItem(CHECKED_KEY) ?? 0) > FRESH_MS
export const stocksChecked = () => { const n = Number(localStorage.getItem(CHECKED_KEY) ?? 0); return n || null }
