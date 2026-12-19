import { db } from './db'
import { amfiDate, buildIndex, isValidNav, parseAmfi, type FundIndex, type MutualFund } from './funds'

/** How long the downloaded fund list counts as fresh for search. Prices refresh separately. */
const LIST_FRESH_MS = 3 * 60 * 60 * 1000
const CHECKED_KEY = 'stillwell-nav-checked'

let memo: { index: FundIndex; fetchedAt: number } | null = null

async function download(): Promise<{ index: FundIndex; fetchedAt: number }> {
  const res = await fetch('/api/nav?list=1', { cache: 'no-store' })
  const text = res.ok ? await res.text() : ''
  const list = parseAmfi(text)
  if (list.length < 1000) throw new Error('The fund list didn’t load. Check your connection and try again.')
  const fetchedAt = Date.now()
  await db.cache.put({ key: 'amfi', text, fetchedAt })
  memo = { index: buildIndex(list), fetchedAt }
  return memo
}

/**
 * The searchable list of every fund, kept on the phone so search is instant.
 * Uses the saved copy when it's fresh (or when offline), otherwise downloads today's.
 */
export async function getFundIndex(fresh = false): Promise<{ index: FundIndex; fetchedAt: number; offline?: boolean }> {
  if (!fresh && memo && Date.now() - memo.fetchedAt < LIST_FRESH_MS) return memo
  if (!memo) {
    const saved = await db.cache.get('amfi')
    if (saved) { const list = parseAmfi(saved.text); if (list.length >= 1000) memo = { index: buildIndex(list), fetchedAt: saved.fetchedAt } }
    if (memo && !fresh && Date.now() - memo.fetchedAt < LIST_FRESH_MS) return memo
  }
  try { return await download() }
  catch (e) { if (memo) return { ...memo, offline: true }; throw e }
}
/** The saved list straight away, if there is one, for showing results before the download finishes. */
export function cachedIndex() { return memo }

type Point = { nav: string; date: string }

/** Recent NAVs per scheme from the backup source, for the previous day's price. Empty on failure. */
async function recentNavs(codes: number[]): Promise<Record<number, Point[]>> {
  try {
    const res = await fetch(`/api/nav?history=${codes.join(',')}`, { cache: 'no-store' })
    if (!res.ok) return {}
    const body = await res.json() as { history?: Record<string, { date: string; nav: string }[]> }
    const out: Record<number, Point[]> = {}
    for (const [code, rows] of Object.entries(body.history ?? {})) {
      out[Number(code)] = rows.map(r => ({ nav: r.nav, date: amfiDate(r.date) ?? '' })).filter(r => r.date && isValidNav(r.nav))
    }
    return out
  } catch { return {} }
}

/**
 * Picks the newest NAV for one fund from AMFI's list and the recent history, and the
 * NAV just before it. Never moves a fund back to an older price than it already has.
 */
export function latestPrice(fund: MutualFund, amfi: Point | undefined, history: Point[] = []): Pick<MutualFund, 'nav' | 'navDate' | 'prevNav' | 'prevNavDate'> {
  const candidates = [...(amfi ? [amfi] : []), ...history, { nav: fund.nav, date: fund.navDate }]
  // Newest date wins; on the same date AMFI (first) is preferred.
  const latest = candidates.reduce((best, c) => c.date > best.date ? c : best)
  const earlier = [...history, ...(fund.prevNav && fund.prevNavDate ? [{ nav: fund.prevNav, date: fund.prevNavDate }] : []), ...(fund.navDate < latest.date ? [{ nav: fund.nav, date: fund.navDate }] : [])]
    .filter(p => p.date < latest.date)
  const prev = earlier.length ? earlier.reduce((best, c) => c.date > best.date ? c : best) : undefined
  return { nav: latest.nav, navDate: latest.date, ...(prev ? { prevNav: prev.nav, prevNavDate: prev.date } : {}) }
}

export interface RefreshResult { updated: number; navDate: string | null; notFound: string[]; offline: boolean }

/** Fetches today's NAVs for your funds and saves them. */
export async function refreshFundPrices(funds: MutualFund[]): Promise<RefreshResult> {
  if (!funds.length) return { updated: 0, navDate: null, notFound: [], offline: false }
  const [{ index, offline }, history] = await Promise.all([getFundIndex(true), recentNavs(funds.map(f => f.schemeCode))])
  const notFound: string[] = []
  const next: MutualFund[] = []
  for (const fund of funds) {
    const listing = index.byCode.get(fund.schemeCode)
    const hist = history[fund.schemeCode] ?? []
    if (!listing && !hist.length) notFound.push(fund.name)
    const price = latestPrice(fund, listing ? { nav: listing.nav, date: listing.date } : undefined, hist)
    const updated: MutualFund = { ...fund, ...price }
    if (!price.prevNav) { delete updated.prevNav; delete updated.prevNavDate }
    if (listing) Object.assign(updated, { name: listing.name, plan: listing.plan, option: listing.option, category: listing.category, house: listing.house })
    if (JSON.stringify(updated) !== JSON.stringify(fund)) next.push(updated)
  }
  if (next.length) {
    // Only price and name fields change here; units and invested stay exactly as you entered them.
    await db.transaction('rw', db.funds, async () => {
      for (const f of next) { const live = await db.funds.get(f.id); if (live) await db.funds.put({ ...live, nav: f.nav, navDate: f.navDate, prevNav: f.prevNav, prevNavDate: f.prevNavDate, name: f.name, plan: f.plan, option: f.option, category: f.category, house: f.house }) }
    })
  }
  localStorage.setItem(CHECKED_KEY, String(Date.now()))
  const all = funds.map(f => next.find(n => n.id === f.id) ?? f)
  return { updated: next.length, navDate: all.reduce<string | null>((d, f) => !d || f.navDate > d ? f.navDate : d, null), notFound, offline: !!offline }
}

/** True when prices haven't been checked in the last 3 hours. */
export const pricesDue = () => Date.now() - Number(localStorage.getItem(CHECKED_KEY) ?? 0) > LIST_FRESH_MS
export const lastChecked = () => { const n = Number(localStorage.getItem(CHECKED_KEY) ?? 0); return n || null }
