/**
 * Stock and ETF prices for Stillwell, from the exchanges' own end-of-day files,
 * fetched server-side because they can't be read straight from a web page.
 *
 *   GET /api/stocks    every NSE and BSE stock and ETF with its latest closing price, as text:
 *                      "type|exchange|symbol|isin|name|close|prevClose|YYYY-MM-DD|tracks|turnover" per line
 *                      (type S = stock, E = ETF; tracks = what an ETF follows, e.g. "Gold";
 *                      turnover = that day's traded value in ₹ lakh, used to rank search results).
 *                      NSE first; BSE adds shares not traded on NSE.
 *
 * Sources (public, read-only; nothing about you is sent):
 *   NSE  sec_bhavdata_full_DDMMYYYY.csv (prices), EQUITY_L.csv and eq_etfseclist.csv (names, ISINs)
 *   BSE  BhavCopy_BSE_CM_0_0_0_YYYYMMDD_F_0000.CSV (prices, names, ISINs)
 * Kept self-contained (no local imports) so it runs as-is on Vercel.
 */

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
/** Equity series that hold ordinary shares and ETFs (NSE). Bonds, warrants and the like are left out. */
const NSE_SERIES = new Set(['EQ', 'BE', 'BZ', 'SM', 'ST', 'SZ'])

async function get(url: string, referer: string, ms = 12000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: 'text/csv,text/plain,*/*', Referer: referer } })
    return res.ok ? await res.text() : null
  } catch { return null } finally { clearTimeout(timer) }
}

/** Splits one CSV line, honouring quotes. */
function cells(line: string): string[] {
  const out: string[] = []
  let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++ } else q = !q }
    else if (c === ',' && !q) { out.push(cur.trim()); cur = '' }
    else cur += c
  }
  out.push(cur.trim())
  return out
}
function table(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return []
  const head = cells(lines[0]).map(h => h.trim().toUpperCase())
  return lines.slice(1).map(l => { const c = cells(l); const row: Record<string, string> = {}; head.forEach((h, i) => { row[h] = c[i] ?? '' }); return row })
}

const price = (s: string | undefined) => { const t = (s ?? '').trim(); return /^\d+(\.\d+)?$/.test(t) && Number(t) > 0 ? t : '' }
const clean = (s: string | undefined) => (s ?? '').replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
const ISIN = /^IN[A-Z0-9]{10}$/
const pad = (n: number) => String(n).padStart(2, '0')

/** India's calendar days, newest first, starting today. */
function recentDays(n: number) {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000)
  return Array.from({ length: n }, (_, i) => { const d = new Date(ist.getTime() - i * 86400000); return { y: d.getUTCFullYear(), m: pad(d.getUTCMonth() + 1), d: pad(d.getUTCDate()) } })
}

interface Row { type: 'S' | 'E'; exchange: 'NSE' | 'BSE'; symbol: string; isin: string; name: string; close: string; prev: string; date: string; tracks: string; turnover: number }

/** "NIPPON INDIA ETF GOLD BEES" → "Nippon India ETF Gold Bees"; short or vowel-less words (ETF, HDFC, SBI) stay in capitals. */
const KEEP = new Set(['ICICI', 'IDFC', 'CPSE', 'BEES', 'AMC', 'ETF', 'NIFTY50'])
function titleCase(s: string) {
  if (/[a-z]/.test(s)) return s
  return s.split(' ').map(w => w.length <= 3 || KEEP.has(w.replace(/[^A-Z0-9]/g, '')) || !/[AEIOU]/.test(w) || /\d/.test(w) ? (w === 'LTD.' || w === 'LTD' ? 'Ltd' : w) : w[0] + w.slice(1).toLowerCase()).join(' ')
}

async function nse(): Promise<Row[]> {
  const ref = 'https://www.nseindia.com/'
  let bhav: string | null = null, date = ''
  for (const day of recentDays(8)) {
    const text = await get(`https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_${day.d}${day.m}${day.y}.csv`, ref)
    if (text && /CLOSE_PRICE/.test(text) && text.split('\n').length > 500) { bhav = text; date = `${day.y}-${day.m}-${day.d}`; break }
  }
  if (!bhav) return []
  const [equities, etfs] = await Promise.all([
    get('https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv', ref),
    get('https://nsearchives.nseindia.com/content/equities/eq_etfseclist.csv', ref)
  ])
  const names = new Map<string, { name: string; isin: string; etf: boolean; tracks: string }>()
  for (const r of table(equities ?? '')) if (r.SYMBOL) names.set(r.SYMBOL, { name: clean(r['NAME OF COMPANY']), isin: clean(r['ISIN NUMBER']), etf: false, tracks: '' })
  for (const r of table(etfs ?? '')) if (r.SYMBOL) { const u = clean(r['UNDERLYING ASSET']); names.set(r.SYMBOL, { name: /etf|bees/i.test(u) ? u : `${u} ETF`, isin: clean(r.ISINNUMBER), etf: true, tracks: u }) }
  const out: Row[] = []
  for (const r of table(bhav)) {
    const symbol = clean(r.SYMBOL), series = clean(r.SERIES), close = price(r.CLOSE_PRICE)
    if (!symbol || !NSE_SERIES.has(series) || !close) continue
    const info = names.get(symbol)
    const isin = info && ISIN.test(info.isin) ? info.isin : ''
    out.push({ type: info?.etf || isin.startsWith('INF') ? 'E' : 'S', exchange: 'NSE', symbol, isin, name: titleCase(info?.name || symbol), close, prev: price(r.PREV_CLOSE), date, tracks: info?.tracks ?? '', turnover: Math.round(Number(r.TURNOVER_LACS) || 0) })
  }
  return out
}

async function bse(): Promise<Row[]> {
  for (const day of recentDays(8)) {
    const text = await get(`https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_${day.y}${day.m}${day.d}_F_0000.CSV`, 'https://www.bseindia.com/')
    if (!text || !/CLSPRIC/i.test(text)) continue
    const out: Row[] = []
    for (const r of table(text)) {
      const isin = clean(r.ISIN), close = price(r.CLSPRIC), symbol = clean(r.TCKRSYMB)
      if (!ISIN.test(isin) || !close || !symbol || (r.FININSTRMTP && r.FININSTRMTP !== 'STK')) continue
      if (!isin.startsWith('INE') && !isin.startsWith('INF')) continue
      const date = /^\d{4}-\d{2}-\d{2}$/.test(r.TRADDT) ? r.TRADDT : `${day.y}-${day.m}-${day.d}`
      out.push({ type: isin.startsWith('INF') ? 'E' : 'S', exchange: 'BSE', symbol, isin, name: titleCase(clean(r.FININSTRMNM)) || symbol, close, prev: price(r.PRVSCLSGPRIC), date, tracks: '', turnover: Math.round((Number(r.TTLTRFVAL) || 0) / 1e5) })
    }
    if (out.length > 500) return out
  }
  return []
}

export async function handleStocks(request: Request): Promise<Response> {
  if (request.method !== 'GET') return new Response(JSON.stringify({ error: 'Only GET is supported.' }), { status: 405, headers: { 'Content-Type': 'application/json' } })
  const [n, b] = await Promise.all([nse(), bse()])
  // One line per security: NSE's price where it trades there, BSE's otherwise (matched by ISIN).
  const seen = new Set(n.map(r => r.isin).filter(Boolean))
  // ETFs: BSE lists the fund's full name ("Nippon India ETF Gold Bees") where NSE gives only what it tracks.
  const bseName = new Map(b.map(r => [r.isin, r.name]))
  for (const r of n) if (r.type === 'E' && bseName.has(r.isin)) r.name = bseName.get(r.isin)!
  const rows = [...n, ...b.filter(r => !seen.has(r.isin))]
  if (rows.length < 500) return new Response(JSON.stringify({ error: 'Couldn’t load stock prices from NSE or BSE right now.' }), { status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  const text = rows.map(r => [r.type, r.exchange, r.symbol, r.isin, r.name, r.close, r.prev, r.date, r.tracks, r.turnover].join('|')).join('\n')
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=1800, stale-while-revalidate=86400', 'X-Sources': [n.length ? 'NSE' : '', b.length ? 'BSE' : ''].filter(Boolean).join('+') } })
}

export default { fetch: handleStocks }
