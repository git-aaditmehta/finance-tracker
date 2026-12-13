import { describe, expect, it } from 'vitest'
import { buildActivity, buildInsights, categoryBreakdown, coverage, recorded, DEFAULT_FILTERS, firstEntryDate, facetCounts, filterEntries, groupStats, monthlySeries, NO_GROUP, previousRange, summarize, type Filters } from '../src/analytics'
import type { Entry, ExpenseGroup } from '../src/model'

const today = '2026-12-13'
const goa: ExpenseGroup = { id: 'goa', title: 'Goa trip', category: 'Travel', createdAt: '2026-12-01T00:00:00Z', startDate: '2026-12-01', endDate: '2026-12-04', budget: 2000000 }
const groups = new Map([[goa.id, goa]])
const ctx = { groups, today }
const e = (id: string, kind: Entry['kind'], category: string, amount: number, date: string, extra: Partial<Entry> = {}): Entry => ({ id, kind, title: id, category, amount, date, status: kind === 'income' ? 'received' : 'paid', ...extra })
const entries: Entry[] = [
  e('salary-oct', 'income', 'Salary', 8000000, '2026-10-01', { paymentMethod: 'Bank transfer' }),
  e('rent-oct', 'expense', 'Home', 2500000, '2026-10-05', { paymentMethod: 'Bank transfer' }),
  e('salary-nov', 'income', 'Salary', 8000000, '2026-11-01'),
  e('food-nov', 'expense', 'Food', 600000, '2026-11-08', { paymentMethod: 'UPI' }),
  e('salary-dec', 'income', 'Salary', 8000000, '2026-12-01'),
  e('flight', 'expense', '', 1200000, '2026-12-01', { groupId: 'goa', paymentMethod: 'Card' }),
  e('beach-dinner', 'expense', 'Food', 300000, '2026-12-02', { groupId: 'goa', paymentMethod: 'UPI' }),
  e('unpaid-bill', 'expense', 'Bills', 99900, '2026-12-10', { status: 'unpaid' }),
  e('freelance', 'income', 'Freelance', 1500000, '2026-12-11', { status: 'pending' })
]
const f = (patch: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...patch })

describe('filters', () => {
  it('defaults to settled entries from the last 6 months', () => {
    expect(filterEntries(entries, DEFAULT_FILTERS, ctx).map(x => x.id)).not.toContain('unpaid-bill')
    expect(filterEntries(entries, DEFAULT_FILTERS, ctx)).toHaveLength(7)
  })
  it('combines month, type and category', () => {
    const r = filterEntries(entries, f({ period: 'months', months: ['2026-12'], kinds: ['expense'], categories: ['expense:Food'] }), ctx)
    expect(r.map(x => x.id)).toEqual(['beach-dinner'])
  })
  it('counts grouped items with no category under the group category', () => {
    expect(filterEntries(entries, f({ categories: ['expense:Travel'] }), ctx).map(x => x.id)).toEqual(['flight'])
  })
  it('filters by group, payment method, amount range and search', () => {
    expect(filterEntries(entries, f({ groups: ['goa'] }), ctx)).toHaveLength(2)
    expect(filterEntries(entries, f({ groups: [NO_GROUP], kinds: ['expense'] }), ctx).map(x => x.id)).toEqual(['rent-oct', 'food-nov'])
    expect(filterEntries(entries, f({ methods: ['UPI'] }), ctx).map(x => x.id)).toEqual(['food-nov', 'beach-dinner'])
    expect(filterEntries(entries, f({ minAmount: '5000', maxAmount: '13000' }), ctx).map(x => x.id)).toEqual(['food-nov', 'flight'])
    expect(filterEntries(entries, f({ search: 'goa' }), ctx)).toHaveLength(2)
  })
  it('includes open items when asked', () => {
    expect(filterEntries(entries, f({ statuses: ['open'] }), ctx).map(x => x.id)).toEqual(['unpaid-bill', 'freelance'])
  })
  it('counts each facet option given the other filters', () => {
    const counts = facetCounts(entries, f({ kinds: ['expense'], period: 'all' }), ctx)
    expect(counts.categories.get('expense:Food')).toBe(2)
    expect(counts.categories.get('income:Salary')).toBeUndefined()
    expect(counts.kinds.get('income')).toBe(3) // the type facet ignores its own selection
    expect(counts.months.get('2026-12')).toBe(2)
  })
})

describe('aggregates', () => {
  it('summarises income, spending, net and savings rate', () => {
    const s = summarize(filterEntries(entries, f({ period: 'this-month' }), ctx))
    expect(s).toMatchObject({ income: 8000000, expense: 1500000, net: 6500000, count: 3 })
    expect(s.savingsRate).toBeCloseTo(0.8125)
  })
  it('builds a gap-free monthly series that stops at the current month', () => {
    const series = monthlySeries(filterEntries(entries, f({ period: 'last-3' }), ctx), f({ period: 'last-3' }), today)
    expect(series.map(m => [m.month, m.income, m.expense])).toEqual([['2026-10', 8000000, 2500000], ['2026-11', 8000000, 600000], ['2026-12', 8000000, 1500000]])
    expect(monthlySeries([], f({ period: 'this-year' }), today)).toHaveLength(12)
  })
  it('breaks categories down by share', () => {
    const cats = categoryBreakdown(filterEntries(entries, f({ period: 'this-month' }), ctx), 'expense', groups)
    expect(cats.map(c => [c.name, c.amount])).toEqual([['Travel', 1200000], ['Food', 300000]])
    expect(cats[0].share).toBeCloseTo(0.8)
  })
  it('compares this month with the same days of last month', () => {
    expect(previousRange(f({ period: 'this-month' }), today)).toMatchObject({ from: '2026-11-01', to: '2026-11-13' })
    expect(previousRange(f({ period: 'last-3' }), today)).toMatchObject({ from: '2026-07-01', to: '2026-09-30' })
    expect(previousRange(f({ period: 'custom', from: '2026-12-01', to: '2026-12-10' }), today)).toMatchObject({ from: '2026-11-21', to: '2026-11-30' })
    expect(previousRange(f({ period: 'all' }), today)).toBeNull()
    expect(previousRange(f({ period: 'this-month' }), '2026-03-31')).toMatchObject({ to: '2026-02-28' })
  })
  it('averages over recorded months: the first month whole, the current month for its days so far', () => {
    // Started 20 Oct: Oct and Nov count whole, Dec counts 13 of 31 days.
    const c = coverage(f({ period: 'last-6' }), today, '2026-10-20')!
    expect(c).toMatchObject({ from: '2026-10-01', to: '2026-12-13', days: 74, startsAtFirstEntry: true })
    expect(c.months).toBeCloseTo(2 + 13 / 31)
    // The worked example: ₹1,27,650 over 2 + 13/31 months is ₹52,762 a month, not ₹21,275 (÷6).
    expect(Math.round(12765000 / c.months / 100)).toBe(52762)
    // A month with even one entry counts whole.
    expect(coverage(f({ period: 'last-3' }), today, '2026-11-30')!.months).toBeCloseTo(1 + 13 / 31)
    // Started this month: only the days so far.
    expect(coverage(f({ period: 'last-6' }), today, '2026-12-10')).toMatchObject({ days: 13 })
    expect(coverage(f({ period: 'last-6' }), today, '2026-12-10')!.months).toBeCloseTo(13 / 31)
    // Finished months count exactly one each.
    expect(coverage(f({ period: 'last-month' }), today, '2026-01-01')).toMatchObject({ days: 30, months: 1, startsAtFirstEntry: false })
    expect(coverage(f({ period: 'last-month' }), today, '2026-11-25')).toMatchObject({ months: 1, startsAtFirstEntry: false })
    expect(coverage(f({ period: 'this-month' }), today, '2026-01-01')).toMatchObject({ days: 13 })
    expect(coverage(f({ period: 'months', months: ['2026-11', '2026-12'] }), today, '2026-01-01')).toMatchObject({ days: 43 })
    expect(coverage(f({ period: 'months', months: ['2026-06'] }), today, '2026-10-01')).toBeNull()
    expect(coverage(f({ period: 'all' }), today, '2026-10-20')).toMatchObject({ from: '2026-10-01', to: today, days: 74 })
    expect(coverage(DEFAULT_FILTERS, today, undefined)).toBeNull()
  })
  it('extends coverage to future-dated entries in view', () => {
    const expected = [e('x', 'income', 'Freelance', 100, '2026-12-20', { status: 'pending' })]
    expect(coverage(f({ period: 'this-month', statuses: [] }), today, '2026-01-01', expected)).toMatchObject({ to: '2026-12-20', days: 20 })
  })
  it('compares with an earlier period once it has any entry, even on one day', () => {
    expect(recorded({ from: '2026-11-01', to: '2026-11-13' }, entries)).toBe(true)
    expect(recorded({ from: '2026-11-01', to: '2026-11-13' }, [e('late', 'expense', 'Food', 1, '2026-11-13')])).toBe(true)
    expect(recorded({ from: '2026-09-01', to: '2026-09-30' }, entries)).toBe(false)
    expect(recorded(null, entries)).toBe(false)
    expect(firstEntryDate(entries)).toBe('2026-10-01')
  })
  it('writes plain-language observations', () => {
    const cur = filterEntries(entries, f({ period: 'this-month' }), ctx)
    const prev = filterEntries(entries, f({ period: 'months', months: ['2026-11'] }), ctx)
    const text = buildInsights(cur, prev, 'November', 13, groups, n => `₹${n / 100}`).map(i => i.text).join(' | ')
    expect(text).toContain('You kept 81%')
    expect(text).toContain('Travel is your biggest expense')
    expect(text).toContain('Spending is up 150%')
  })
})

describe('activity list and group stats', () => {
  it('splits a group across months so each month adds up', () => {
    const spanning = [e('nov-part', 'expense', 'Food', 1000, '2026-11-30', { groupId: 'goa' }), e('dec-part', 'expense', 'Food', 2500, '2026-12-01', { groupId: 'goa' })]
    const lines = buildActivity(spanning, [goa], true).filter(i => i.type === 'group')
    expect(lines.map(i => i.type === 'group' && [i.date.slice(0, 7), i.total, i.groupTotal, i.groupCount])).toEqual([['2026-12', 2500, 3500, 2], ['2026-11', 1000, 3500, 2]])
    expect(buildActivity(spanning, [goa]).filter(i => i.type === 'group')).toHaveLength(1)
  })
  it('shows a group as one line carrying its total', () => {
    const items = buildActivity(entries, [goa])
    const group = items.find(i => i.type === 'group')
    expect(group).toMatchObject({ type: 'group', total: 1500000, date: '2026-12-02' })
    expect(items.filter(i => i.type === 'entry').map(i => i.type === 'entry' && i.entry.id)).not.toContain('flight')
  })
  it('works out budget use, days and spend per day', () => {
    const stats = groupStats(goa, entries.filter(x => x.groupId === 'goa'), groups, today)
    expect(stats).toMatchObject({ total: 1500000, count: 2, days: 4, perDay: 375000 })
    // Mid-trip, per day divides by the days so far, not the planned length.
    expect(groupStats(goa, entries.filter(x => x.groupId === 'goa'), groups, '2026-12-02')).toMatchObject({ days: 2, perDay: 750000 })
    // An ongoing group with no end date counts up to today.
    expect(groupStats({ ...goa, endDate: undefined }, entries.filter(x => x.groupId === 'goa'), groups, today).days).toBe(13)
    expect(stats.byDay.map(([d]) => d)).toEqual(['2026-12-02', '2026-12-01'])
  })
})
