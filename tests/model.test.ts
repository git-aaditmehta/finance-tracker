import { describe, expect, it } from 'vitest'
import { allocateGoal, money, calculateSnapshot, cashHistory, categoryForEntry, expenseBreakdown, goalProgress, scaledProgress, settleEntry, validateBackup, type Entry, type Goal } from '../src/model'
const entries: Entry[] = [
 { id: '1', kind: 'income', title: 'Salary received', category: 'Salary', amount: 5000000, date: '2026-01-01', status: 'received' },
 { id: '2', kind: 'income', title: 'Expected salary', category: 'Salary', amount: 5000000, date: '2026-02-01', status: 'pending' },
 { id: '3', kind: 'expense', title: 'Rent paid', category: 'Home', amount: 1500000, date: '2026-01-02', status: 'paid' },
 { id: '4', kind: 'expense', title: 'Unpaid bill', category: 'Bills', amount: 200000, date: '2026-01-03', status: 'unpaid' }
]
describe('financial calculations', () => {
 it('counts only settled entries in cash and net worth', () => expect(calculateSnapshot(entries, 1000000, 2500000)).toEqual({ receivedIncome: 5000000, paidExpenses: 1500000, availableCash: 4500000, otherInvestments: 2500000, fundsValue: 0, marketValue: 0, investmentValue: 2500000, netWorth: 7000000 }))
 it('settles pending income and unpaid expenses once and updates net worth', () => {
  const pending = entries[1], unpaid = entries[3]
  const before = calculateSnapshot([pending, unpaid], 1000000, 2500000)
  expect(before.netWorth).toBe(3500000)
  const received = settleEntry(pending, '2026-02-05')
  const paid = settleEntry(unpaid, '2026-02-06')
  expect(received).toMatchObject({ status: 'received', date: '2026-02-05' })
  expect(paid).toMatchObject({ status: 'paid', date: '2026-02-06' })
  expect(calculateSnapshot([received, paid], 1000000, 2500000).netWorth).toBe(8300000)
  expect(() => settleEntry(received, '2026-02-07')).toThrow('Only pending income or unpaid expenses')
 })
 it('builds chronological cash history from settled activity only', () => expect(cashHistory(entries, 1000000)).toEqual([{ label: 'Opening', amount: 1000000 }, { label: '1 Jan', amount: 6000000 }, { label: '2 Jan', amount: 4500000 }]))
 it('groups paid expenses in the selected month and omits pending items', () => expect(expenseBreakdown(entries, '2026-01')).toEqual([{ category: 'Home', amount: 1500000 }]))
 it('lets Other resolve to an optional label, staying Other when blank', () => { expect(categoryForEntry('Other', '  Travel  ')).toBe('Travel'); expect(categoryForEntry('Other', '')).toBe('Other'); expect(categoryForEntry('Food', 'ignored')).toBe('Food') })
 it('clamps goal and benchmark progress', () => { expect(goalProgress({ id: 'g', title: 'g', target: 100, saved: 150, kind: 'goal' })).toBe(100); expect(scaledProgress(-5, 100)).toBe(0); expect(scaledProgress(25, 100)).toBe(25) })
 it('allocates without mutating or exceeding a goal', () => { const g: Goal = { id: 'g', title: 'Home', target: 10000, saved: 2000, kind: 'goal' }; expect(allocateGoal([g], 'g', 3000, 10000)[0].saved).toBe(5000); expect(g.saved).toBe(2000); expect(() => allocateGoal([g], 'g', 9000, 10000)).toThrow(); expect(() => allocateGoal([g], 'g', 1000, 2500)).toThrow('unallocated cash') })
 it('shows exact amounts, with paise only when there are some', () => { expect(money(117150)).toBe('₹1,171.50'); expect(money(117100)).toBe('₹1,171'); expect(money(1_00_00_000_00)).toBe('₹1,00,00,000') })
 it('rejects unknown backup versions', () => expect(() => validateBackup({ format: 'stillwell-backup', version: 8 })).toThrow())
})
