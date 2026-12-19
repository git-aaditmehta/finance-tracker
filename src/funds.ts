/**
 * Mutual funds: the AMFI fund list, exact value maths and the fund search.
 * Everything here is pure so it can be tested and reused by the API function.
 */

/** One scheme from AMFI's daily NAV file. */
export interface FundListing {
  code: number
  /** Scheme name as AMFI publishes it, e.g. "Parag Parikh Flexi Cap Fund". */
  name: string
  /** "Direct Plan", "Regular Plan" or empty when the name already says it. */
  plan: string
  /** "Growth", "IDCW", … or empty. */
  option: string
  /** NAV exactly as published, e.g. "96.5337". */
  nav: string
  /** ISO date of that NAV. */
  date: string
  house: string
  /** e.g. "Equity Scheme - Flexi Cap Fund". */
  category: string
  /** "Open Ended Schemes", "Close Ended Schemes", "Interval Fund Schemes". */
  structure: string
}

/** A fund you hold. Units and NAV are kept as exact decimal text, never floats. */
export interface MutualFund {
  id: string
  schemeCode: number
  name: string
  plan?: string
  option?: string
  category?: string
  house?: string
  /** Units held, as Dhan shows them, up to 4 decimals. */
  units: string
  /** Amount invested in paise, as Dhan shows it. Optional. */
  invested?: number
  nav: string
  navDate: string
  /** The NAV before `nav`, used for the latest day's change. */
  prevNav?: string
  prevNavDate?: string
  createdAt: string
  updatedAt?: string
}

const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' }

/** "18-Dec-2026" or "18-12-2026" to "2026-12-18"; null if it isn't a real date. */
export function amfiDate(text: string): string | null {
  const m = /^(\d{1,2})-([A-Za-z]{3}|\d{1,2})-(\d{4})$/.exec(text.trim())
  if (!m) return null
  const month = /^\d+$/.test(m[2]) ? m[2].padStart(2, '0') : MONTHS[m[2].toLowerCase()]
  if (!month) return null
  const iso = `${m[3]}-${month}-${m[1].padStart(2, '0')}`
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null
}

/** Exact decimal text to a scaled integer: ("96.5337", 6) → 96533700n. Null when invalid or too precise. */
export function parseDecimal(text: string, scale: number): bigint | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text.trim())
  if (!m) return null
  const frac = m[2] ?? ''
  if (frac.length > scale) return null
  return BigInt(m[1]) * 10n ** BigInt(scale) + BigInt(frac.padEnd(scale, '0') || '0')
}

/** Units are entered with up to 4 decimals; AMFI publishes some NAVs with up to 8, so allow 10. */
const UNIT_SCALE = 4, NAV_SCALE = 10
/** Divides and rounds half away from zero. */
export function divRound(n: bigint, d: bigint) { const neg = n < 0n, a = neg ? -n : n, q = (a * 2n + d) / (2n * d); return neg ? -q : q }

/** Market value in paise: units × NAV, computed exactly and rounded to the nearest paisa. */
export function fundValue(units: string, nav: string): number {
  const u = parseDecimal(units, UNIT_SCALE), n = parseDecimal(nav, NAV_SCALE)
  if (u === null || n === null) return 0
  // u·10⁴ × n·10¹⁰ = rupees·10¹⁴; paise = rupees·10² → divide by 10¹².
  return Number(divRound(u * n, 10n ** 12n))
}
/** Change in paise between two NAVs for the units held. */
export function fundChange(units: string, nav: string, prevNav: string): number {
  const u = parseDecimal(units, UNIT_SCALE), a = parseDecimal(nav, NAV_SCALE), b = parseDecimal(prevNav, NAV_SCALE)
  if (u === null || a === null || b === null) return 0
  return Number(divRound(u * (a - b), 10n ** 12n))
}

/** Cleans typed units ("1,234.567") to exact text, or null when not a positive number with up to 4 decimals. */
export function cleanUnits(input: string): string | null {
  const text = input.replace(/[,\s]/g, '')
  const v = parseDecimal(text, UNIT_SCALE)
  if (v === null || v <= 0n) return null
  const [whole, frac = ''] = text.split('.')
  const w = whole.replace(/^0+(?=\d)/, ''), f = frac.replace(/0+$/, '')
  return f ? `${w}.${f}` : w
}
export const isValidNav = (nav: unknown) => typeof nav === 'string' && (parseDecimal(nav, NAV_SCALE) ?? 0n) > 0n
/** Trims trailing zeros from a NAV for display: "96.53370" → "96.5337". */
export const tidyNav = (nav: string) => nav.includes('.') ? nav.replace(/0+$/, '').replace(/\.$/, '') : nav

export interface FundTotals {
  value: number
  /** Sum of invested amounts, only for funds that have one. */
  invested: number
  /** Value minus invested, only for funds that have an invested amount. */
  gain: number
  /** How many funds have an invested amount. */
  withInvested: number
  /** Latest day's change, only for funds with a previous NAV. */
  dayChange: number
  /** Value of the funds counted in dayChange, before the change. */
  dayBase: number
  withDayChange: number
  /** Latest NAV date across funds. */
  navDate: string | null
}
export function fundTotals(funds: MutualFund[]): FundTotals {
  const t: FundTotals = { value: 0, invested: 0, gain: 0, withInvested: 0, dayChange: 0, dayBase: 0, withDayChange: 0, navDate: null }
  for (const f of funds) {
    const value = fundValue(f.units, f.nav)
    t.value += value
    if (f.invested !== undefined) { t.invested += f.invested; t.gain += value - f.invested; t.withInvested++ }
    if (f.prevNav && f.prevNavDate && f.prevNavDate < f.navDate) {
      const change = fundChange(f.units, f.nav, f.prevNav)
      t.dayChange += change; t.dayBase += value - change; t.withDayChange++
    }
    if (!t.navDate || f.navDate > t.navDate) t.navDate = f.navDate
  }
  return t
}

/** Reads AMFI's NAVAll.txt into listings. Lines that don't parse are skipped. */
export function parseAmfi(text: string): FundListing[] {
  const out: FundListing[] = []
  let structure = '', category = '', house = ''
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.includes(';')) {
      const cols = line.split(';').map(c => c.trim())
      if (cols.length < 8) continue
      const code = Number(cols[0]), date = amfiDate(cols[7]), nav = cols[6]
      if (!Number.isSafeInteger(code) || code <= 0 || !date || !isValidNav(nav) || !cols[3]) continue
      out.push({ code, name: cols[3], plan: cols[4], option: cols[5], nav, date, house, category, structure })
      continue
    }
    const section = /^(.*?Schemes?)\s*\((.*)\)$/.exec(line)
    if (section) { structure = section[1].trim(); category = section[2].trim(); house = '' }
    else house = line
  }
  return out
}

/** "Direct · Growth" style label from a listing or held fund. */
export function planLabel(f: { plan?: string; option?: string }) {
  return [f.plan?.replace(/\s*Plan$/i, ''), f.option?.replace(/\s*Option$/i, '')].filter(Boolean).join(' · ')
}
/** Short type for grouping: Equity, Debt, Hybrid, Index & ETF, … */
export function fundType(category = '') {
  const c = category.toLowerCase()
  if (c.includes('etf') || c.includes('index')) return 'Index & ETF'
  if (c.includes('fof') || c.includes('fund of funds')) return 'Fund of funds'
  if (c.includes('equity') || c.includes('elss')) return 'Equity'
  if (c.includes('hybrid')) return 'Hybrid'
  if (c.includes('debt') || c.includes('income') || c.includes('liquid') || c.includes('gilt')) return 'Debt'
  if (c.includes('solution') || c.includes('retirement') || c.includes('children')) return 'Solution oriented'
  return 'Other'
}

/* ---------- Search ---------- */

const STOP = new Set(['fund', 'funds', 'plan', 'option', 'the', 'of', 'and', 'scheme', 'mutual', 'mf'])
export const normalize = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/['’`.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const words = (s: string) => normalize(s).split(' ').filter(Boolean)

interface Indexed { f: FundListing; name: string[]; extra: string[]; house: string[]; joined: string; stale: boolean; direct: boolean; growth: boolean; open: boolean }
export interface FundIndex { items: Indexed[]; byCode: Map<number, FundListing>; /** Schemes whose NAV is over 45 days older than the newest in the list. */ stale: Set<number> }

export function buildIndex(list: FundListing[]): FundIndex {
  const newest = list.reduce((d, f) => f.date > d ? f.date : d, '')
  const cutoff = newest ? new Date(Date.parse(`${newest}T00:00:00Z`) - 45 * 86400000).toISOString().slice(0, 10) : ''
  const items = list.map(f => {
    const name = words(f.name), extra = words(`${f.plan} ${f.option}`)
    const all = `${f.name} ${f.plan} ${f.option}`.toLowerCase()
    return { f, name, extra, house: words(f.house).filter(w => !STOP.has(w)), joined: name.join(''), stale: f.date < cutoff, direct: /direct/.test(all), growth: /growth/.test(all) && !/idcw|dividend/.test(all), open: /open/i.test(f.structure) }
  })
  return { items, byCode: new Map(list.map(f => [f.code, f])), stale: new Set(items.filter(i => i.stale).map(i => i.f.code)) }
}

/** True when `t` spells out two or more consecutive words by their starting letters, e.g. "ppfc" or "parpfc". */
export function acronym(t: string, ws: string[], start: number, stop: Set<string> = STOP): boolean {
  const go = (ti: number, wi: number, used: number): boolean => {
    if (ti === t.length) return used >= 2
    if (wi >= ws.length) return false
    const w = ws[wi]
    for (let k = Math.min(w.length, t.length - ti); k >= 1; k--) if (t.startsWith(w.slice(0, k), ti) && go(ti + k, wi + 1, used + 1)) return true
    return used > 0 && stop.has(w) ? go(ti, wi + 1, used) : false
  }
  return go(0, start, 0)
}
/** At most one edit (typo, missing or extra letter, or swapped pair) between a and b. */
export function nearly(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  if (i >= a.length || i >= b.length) return true
  const ra = a.slice(i + 1), rb = b.slice(i + 1)
  return ra === rb || a.slice(i) === rb || ra === b.slice(i) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
}

function scoreToken(t: string, it: Indexed): number {
  let best = 0
  it.name.forEach((w, i) => {
    if (w === t) best = Math.max(best, i === 0 ? 12 : 10)
    else if (w.startsWith(t)) best = Math.max(best, i === 0 ? 9 : 7)
  })
  if (best >= 7) return best
  if (t.length >= 2) for (let i = 0; i < it.name.length; i++) if (acronym(t, it.name, i)) { best = Math.max(best, i === 0 ? 9 : 6); break }
  if (best) return best
  if (it.house.some(w => w.startsWith(t))) return 5
  if (it.extra.some(w => w.startsWith(t))) return 3
  if (t.length >= 3 && it.joined.includes(t)) return 3
  if (t.length >= 4 && it.name.some(w => nearly(t, w.slice(0, t.length)) || nearly(t, w))) return 2
  return 0
}

/**
 * Finds funds as you type. Matches whole words, word starts ("parag flexi"),
 * initials ("ppfc", "hdfc mc"), the fund house ("ppfas"), joined words ("midcap"),
 * one-letter typos, and scheme codes. Direct growth plans rank first.
 */
export function searchFunds(index: FundIndex, query: string, limit = 30): FundListing[] {
  const tokens = normalize(query).split(' ').filter(t => t && !STOP.has(t))
  if (!tokens.length) return []
  if (tokens.length === 1 && /^\d{5,6}$/.test(tokens[0])) { const hit = index.byCode.get(Number(tokens[0])); if (hit) return [hit] }
  const scored: { it: Indexed; s: number }[] = []
  for (const it of index.items) {
    let s = 0
    for (const t of tokens) { const v = scoreToken(t, it); if (!v) { s = -1; break } s += v }
    if (s < 0) continue
    s += (it.direct ? 1.5 : 0) + (it.growth ? 2 : 0) + (it.open ? 0 : -2) + (it.stale ? -8 : 0)
    scored.push({ it, s })
  }
  scored.sort((a, b) => b.s - a.s || a.it.f.name.length - b.it.f.name.length || a.it.f.name.localeCompare(b.it.f.name) || planLabel(a.it.f).localeCompare(planLabel(b.it.f)))
  return scored.slice(0, limit).map(x => x.it.f)
}
