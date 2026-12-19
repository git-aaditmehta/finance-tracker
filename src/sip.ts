/**
 * SIPs: monthly instalments that add units to a fund on their own.
 * Pure schedule and unit maths; storage lives in db.ts, NAV fetching in navService.ts.
 */
import { parseDecimal } from './funds'

export interface SipMonth {
  /** Skip this month's instalment. */
  skip?: boolean
  /** A different amount (paise) for this month only. */
  amount?: number
}
export interface Sip {
  id: string
  fundId: string
  /** Monthly amount in paise, before any step-ups. */
  amount: number
  /** Day of the month, 1–31. Shorter months use their last day. */
  day: number
  /** First month the app adds, YYYY-MM. */
  start: string
  /** Last month included after you stop the SIP, YYYY-MM. */
  end?: string
  /** Payment method the money leaves from, or null to leave cash untouched. */
  paidFrom: string | null
  /** Step-ups or other lasting changes: the amount from that month on. */
  changes: { from: string; amount: number }[]
  /** One-month changes, keyed by YYYY-MM. */
  months: Record<string, SipMonth>
  /** While paused, no instalments are added from `pausedFrom` on. */
  paused?: boolean
  pausedFrom?: string
  createdAt: string
}
/** One instalment that has fallen due. */
export interface SipRun {
  /** `${sipId}:${YYYY-MM}` */
  id: string
  sipId: string
  fundId: string
  fundName: string
  month: string
  /** The SIP date (ISO). Cash leaves on this date. */
  date: string
  amount: number
  paidFrom: string | null
  /** You said it went through. Until then nothing changes: no cash out, no units. */
  confirmed: boolean
  /** Set once the NAV is known and units are added to the fund. */
  units?: string
  nav?: string
  navDate?: string
  applied: boolean
  createdAt: string
}

const pad = (n: number) => String(n).padStart(2, '0')
export const monthKey = (date: string) => date.slice(0, 7)
export function addMonths(month: string, n: number) {
  const [y, m] = month.split('-').map(Number)
  const t = y * 12 + (m - 1) + n
  return `${Math.floor(t / 12)}-${pad(t % 12 + 1)}`
}
const daysIn = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate() }
/** The SIP date in a month: the chosen day, or the month's last day if it is shorter. */
export const sipDate = (month: string, day: number) => `${month}-${pad(Math.min(day, daysIn(month)))}`

/** Amount for a month: a one-month change, else the latest lasting change, else the base amount. */
export function amountFor(sip: Sip, month: string) {
  const once = sip.months[month]?.amount
  if (once !== undefined) return once
  const lasting = [...sip.changes].filter(c => c.from <= month).sort((a, b) => a.from.localeCompare(b.from)).pop()
  return lasting ? lasting.amount : sip.amount
}
export const isSkipped = (sip: Sip, month: string) => !!sip.months[month]?.skip
const inPause = (sip: Sip, month: string) => !!sip.paused && !!sip.pausedFrom && month >= sip.pausedFrom
const afterEnd = (sip: Sip, month: string) => !!sip.end && month > sip.end

/** Months whose instalment has fallen due by `today` and should exist as a run. */
export function dueMonths(sip: Sip, today: string): string[] {
  const out: string[] = []
  for (let m = sip.start; m <= monthKey(today); m = addMonths(m, 1)) {
    if (afterEnd(sip, m)) break
    if (sipDate(m, sip.day) > today || isSkipped(sip, m) || inPause(sip, m)) continue
    out.push(m)
  }
  return out
}
/** The next instalments after today, with skipped months marked. */
export function upcoming(sip: Sip, today: string, count: number) {
  const out: { month: string; date: string; amount: number; skipped: boolean }[] = []
  let m = sip.start > monthKey(today) ? sip.start : monthKey(today)
  for (let guard = 0; out.length < count && guard < 120; guard++, m = addMonths(m, 1)) {
    if (afterEnd(sip, m)) break
    const date = sipDate(m, sip.day)
    if (date <= today || inPause(sip, m)) continue
    out.push({ month: m, date, amount: amountFor(sip, m), skipped: isSkipped(sip, m) })
  }
  return out
}
export const nextInstalment = (sip: Sip, today: string) => upcoming(sip, today, 12).find(u => !u.skipped) ?? null

/** Stamp duty on mutual fund purchases: 0.005% of the amount, to the paisa. */
export const stampDuty = (paise: number) => Math.round(paise * 5 / 100000)

function divRound(n: bigint, d: bigint) { const neg = n < 0n, a = neg ? -n : n, q = (a * 2n + d) / (2n * d); return neg ? -q : q }
const fromMilli = (v: bigint) => { const s = v.toString().padStart(4, '0'); const w = s.slice(0, -3), f = s.slice(-3).replace(/0+$/, ''); return f ? `${w}.${f}` : w }
const fromScaled = (v: bigint, scale: number) => { const s = v.toString().padStart(scale + 1, '0'); const w = s.slice(0, -scale), f = s.slice(-scale).replace(/0+$/, ''); return f ? `${w}.${f}` : w }

/** Units bought: (amount − stamp duty) ÷ NAV, rounded to 3 decimals like fund houses do. */
export function sipUnits(paise: number, nav: string): string | null {
  const n = parseDecimal(nav, 10)
  if (n === null || n <= 0n || !Number.isSafeInteger(paise) || paise <= 0) return null
  const net = BigInt(paise - stampDuty(paise))
  // units·10³ = (net/100) ÷ (n/10¹⁰) × 10³ = net·10¹¹ / n
  const milli = divRound(net * 10n ** 11n, n)
  return milli > 0n ? fromMilli(milli) : null
}
/** Exact sum or difference of unit counts (up to 4 decimals). Null if the result isn't positive. */
export function addUnits(a: string, b: string, sign: 1 | -1 = 1): string | null {
  const x = parseDecimal(a, 4), y = parseDecimal(b, 4)
  if (x === null || y === null) return null
  const r = x + BigInt(sign) * y
  return r > 0n ? fromScaled(r, 4) : null
}

/** The first NAV published on or after a date: the SIP date's NAV, or the next business day's. */
export function navOnOrAfter(points: { nav: string; date: string }[], date: string) {
  return points.filter(p => p.date >= date).sort((a, b) => a.date.localeCompare(b.date))[0]
}

export function validateSip(sip: Sip): string | null {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/
  if (!sip.id || !sip.fundId) return 'Pick a fund for this SIP.'
  if (!Number.isSafeInteger(sip.amount) || sip.amount <= 0) return 'Enter the SIP amount.'
  if (!Number.isInteger(sip.day) || sip.day < 1 || sip.day > 31) return 'Pick a SIP date from 1 to 31.'
  if (!month.test(sip.start)) return 'Pick the month to start from.'
  if (sip.end !== undefined && (!month.test(sip.end) || sip.end < addMonths(sip.start, -1))) return 'The stop month is before the start.'
  if (sip.paidFrom !== null && (typeof sip.paidFrom !== 'string' || !sip.paidFrom.trim())) return 'Pick where the money is paid from.'
  if (!Array.isArray(sip.changes) || sip.changes.some(c => !month.test(c.from) || !Number.isSafeInteger(c.amount) || c.amount <= 0)) return 'A step-up amount is invalid.'
  if (!sip.months || typeof sip.months !== 'object' || Object.entries(sip.months).some(([k, v]) => !month.test(k) || !v || (v.amount !== undefined && (!Number.isSafeInteger(v.amount) || v.amount <= 0)))) return 'A monthly change is invalid.'
  if (sip.paused && (!sip.pausedFrom || !month.test(sip.pausedFrom))) return 'The pause month is invalid.'
  return null
}
export function validRun(r: unknown): r is SipRun {
  if (!r || typeof r !== 'object') return false
  const x = r as Partial<SipRun>
  return typeof x.id === 'string' && typeof x.sipId === 'string' && typeof x.fundId === 'string' && typeof x.fundName === 'string'
    && typeof x.month === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date ?? '') && Number.isSafeInteger(x.amount) && x.amount! > 0
    && (x.paidFrom === null || typeof x.paidFrom === 'string') && typeof x.confirmed === 'boolean' && typeof x.applied === 'boolean'
    && (!x.applied || x.confirmed) && (!x.applied || (typeof x.units === 'string' && typeof x.nav === 'string' && typeof x.navDate === 'string'))
}

/** Instalments you confirmed went through. Only these touch cash, units and stats. */
export const confirmedRuns = (runs: SipRun[]) => runs.filter(r => r.confirmed)
/** Instalments that fell due and are waiting for your yes or no. */
export const runsToConfirm = (runs: SipRun[]) => runs.filter(r => !r.confirmed).sort((a, b) => a.date.localeCompare(b.date))
/** Cash taken out by confirmed instalments paid from one of your methods. */
export const sipCash = (runs: SipRun[]) => runs.reduce((n, r) => n + (r.confirmed && r.paidFrom !== null ? r.amount : 0), 0)
/** Money sent for confirmed instalments still waiting for their NAV; counted at cost until units arrive. */
export const sipPending = (runs: SipRun[]) => runs.reduce((n, r) => n + (r.confirmed && !r.applied ? r.amount : 0), 0)
