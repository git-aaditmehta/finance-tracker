# Stillwell

A private, offline-first personal finance tracker. All financial records live in this browser on this device. There is no account, server, bank connection, or AI feature.

## Start

```sh
npm install
npm run dev
```

Create an optimized installable PWA build with `npm run build`, then serve `dist/` over HTTPS (localhost is also supported by browsers for local development).

## Money rules

- Amounts are stored as integer paise. Display values use Indian rupees.
- Available cash starts at the opening cash amount, adds received income, and subtracts paid expenses.
- Expected income and unpaid bills are visible in the activity log but do not change available cash.
- Net worth is available cash plus the manually entered total investment valuation.
- Goal savings are allocations within available cash, not additional assets. Allocations cannot exceed unallocated cash or the goal target.
- Yearly recurring costs are divided by 12 for the monthly commitment summary.

## Everyday use

- **Add**: the green + button (bottom of the screen on a phone). Amount first, then a name and a category. Group, payment method and note are optional.
- **Edit anything**: tap any entry, in any list, to change any field or delete it. Bills are editable the same way.
- **Expense groups**: make a group such as "Goa trip", then add each expense to it as it happens. The activity list shows the group as one line with its total. Open it to see budget left, spend per day, a category split and every item by day. Each item keeps its own category, so Goa dinners count under Food in your insights. Items added without a category count under the group's default category.
- **Insights**: totals, averages and charts for any slice of your data. Filter by period (presets, specific months or a date range), type, category, group, payment method, amount and status, shop-style: each option shows how many entries it matches. Tap a month bar or a category to filter by it.

## Insights rules

- By default Insights counts only paid expenses and received income, so totals match money that actually moved. Use the Status filter to include unpaid and expected items.
- Averages divide by the time actually covered: the selected period, but never before your first entry and never past today. A partly covered month counts by the share of its days, so 13 days of December count as 13/31 of a month. When the covered time is under a month, the figure is labelled a monthly *pace*.
- Comparisons use the period just before. "This month" and "This year" compare with the same days of the previous month or year. A comparison only appears if you were already recording on the first day of the earlier period, so a part-recorded period never makes the change look bigger than it was. The home screen's category changes follow the same rules.
- In Activity, a group that spans months shows one line per month carrying that month's part, so each month's lines add up to its total. The group itself always shows its full total.
- Amounts are shown exactly: paise appear whenever an amount has them. Averages are rounded to whole rupees.

## Data portability

Use **Export my data** in the navigation to save a versioned JSON backup. It includes records, expense groups, settings, the manually entered investment valuation, saved categories, and stored assets. **Restore from backup** replaces the local finance data with a validated supported backup. **Clear local data** removes all local finance records after a confirmation. Keep an export somewhere safe before clearing; this action cannot be undone.

## Checks

- `npm test` covers settled-cash and net-worth calculations, goal progress and allocations, entry editing and validation, expense groups (including deleting them with or without their items), every Insights filter and aggregate, backup validation, version 1–3 backup/restore, and upgrading a database saved by the previous app version without losing data.
- `npm run build` type-checks and produces the PWA.
