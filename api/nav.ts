/**
 * Mutual fund prices for Stillwell, fetched server-side because the sources
 * don't allow calls straight from a web page.
 *
 *   GET /api/nav?list=1            AMFI's official daily NAV file (all schemes), as text;
 *                                  if AMFI is down, the same list rebuilt from mfapi.in
 *   GET /api/nav?history=1,2,3     recent NAVs per scheme code from mfapi.in, as JSON
 *       &from=YYYY-MM-DD           optional start date (default 21 days back, at most ~2 years)
 *
 * Read-only, public data. Nothing about you is sent or stored.
 * Kept self-contained (no local imports) so it runs as-is on Vercel.
 */

const AMFI_URL = 'https://portal.amfiindia.com/spages/NAVAll.txt'
const MFAPI_URL = 'https://api.mfapi.in/mf/'

async function fetchWithTimeout(url: string, ms: number) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try { return await fetch(url, { signal: ctrl.signal, headers: { Accept: 'text/plain, application/json' } }) }
  finally { clearTimeout(timer) }
}

const json = (body: unknown, status = 200, cache = 'no-store') => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache } })

async function amfiList(): Promise<Response> {
  let lastError = 'unavailable'
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(AMFI_URL, 15000)
      const text = res.ok ? await res.text() : ''
      // A real file has thousands of "code;isin;…;nav;date" rows.
      if (res.ok && text.includes('Scheme Code') && text.split(';').length > 5000) {
        return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=1800, stale-while-revalidate=86400' } })
      }
      lastError = `AMFI responded ${res.status}`
    } catch (e) { lastError = e instanceof Error ? e.message : String(e) }
  }
  const backup = await mfapiList().catch(() => null)
  if (backup) return new Response(backup, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600', 'X-Source': 'mfapi' } })
  return json({ error: `Couldn't load the fund list (${lastError}).` }, 502)
}

type MfapiScheme = { schemeCode?: unknown; schemeName?: unknown; fundHouse?: unknown; schemeType?: unknown; schemeCategory?: unknown; nav?: unknown; date?: unknown }
const clean = (v: unknown) => typeof v === 'string' ? v.replace(/[;\r\n]+/g, ' ').trim() : ''

/** mfapi.in's latest NAV for every scheme, written out in AMFI's file format so the app reads one format. */
async function mfapiList(): Promise<string | null> {
  const res = await fetchWithTimeout(`${MFAPI_URL}latest`, 25000)
  if (!res.ok) return null
  const rows = await res.json() as MfapiScheme[]
  if (!Array.isArray(rows)) return null
  const sections = new Map<string, Map<string, string[]>>()
  for (const r of rows) {
    const code = Number(r.schemeCode), name = clean(r.schemeName), nav = clean(r.nav), date = clean(r.date)
    if (!Number.isSafeInteger(code) || !name || !/^\d+(\.\d+)?$/.test(nav) || !/^\d{2}-\d{2}-\d{4}$/.test(date)) continue
    const section = `${clean(r.schemeType) || 'Open Ended Schemes'}(${clean(r.schemeCategory) || 'Other'})`
    const houses = sections.get(section) ?? new Map<string, string[]>()
    const house = clean(r.fundHouse) || 'Other'
    const list = houses.get(house) ?? []
    list.push(`${code};-;-;${name};;;${nav};${date}`)
    houses.set(house, list)
    sections.set(section, houses)
  }
  const lines = ['Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date']
  for (const [section, houses] of sections) { lines.push('', section, ''); for (const [house, list] of houses) lines.push(house, '', ...list, '') }
  return lines.length > 5000 ? lines.join('\n') : null
}

const iso = (d: Date) => d.toISOString().slice(0, 10)

async function history(codes: number[], from?: string): Promise<Response> {
  const end = new Date(), start = from ? new Date(`${from}T00:00:00Z`) : new Date(end.getTime() - 21 * 86400000)
  const out: Record<string, { date: string; nav: string }[]> = {}
  await Promise.all(codes.map(async code => {
    try {
      const res = await fetchWithTimeout(`${MFAPI_URL}${code}?startDate=${iso(start)}&endDate=${iso(end)}`, 10000)
      if (!res.ok) return
      const body = await res.json() as { data?: { date?: unknown; nav?: unknown }[] }
      const rows = (body.data ?? []).filter(r => typeof r.date === 'string' && typeof r.nav === 'string').map(r => ({ date: r.date as string, nav: r.nav as string }))
      if (rows.length) out[code] = rows
    } catch { /* that scheme is skipped; the app keeps its last known NAV */ }
  }))
  return json({ history: out }, 200, 'public, max-age=300, s-maxage=900')
}

export async function handleNav(request: Request): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'Only GET is supported.' }, 405)
  const params = new URL(request.url).searchParams
  if (params.get('list') === '1') return amfiList()
  const raw = params.get('history')
  if (raw !== null) {
    const codes = [...new Set(raw.split(',').map(s => s.trim()))]
    if (!codes.length || codes.length > 60 || !codes.every(c => /^\d{1,7}$/.test(c))) return json({ error: 'Pass up to 60 numeric scheme codes.' }, 400)
    const from = params.get('from') ?? undefined
    if (from !== undefined) {
      const t = Date.parse(`${from}T00:00:00Z`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || Number.isNaN(t) || t < Date.now() - 800 * 86400000 || t > Date.now() + 86400000) return json({ error: 'from must be a date within the last 2 years.' }, 400)
    }
    return history(codes.map(Number), from)
  }
  return json({ error: 'Use ?list=1 or ?history=code,code' }, 400)
}

export default { fetch: handleNav }
