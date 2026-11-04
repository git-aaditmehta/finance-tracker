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

## Data portability

Use **Export my data** in the navigation to save a versioned JSON backup. It includes records, settings, the manually entered investment valuation, saved categories, and stored assets. **Restore from backup** replaces the local finance data with a validated supported backup. **Clear local data** removes all local finance records after a confirmation. Keep an export somewhere safe before clearing; this action cannot be undone.

## Checks

- `npm test` covers settled-cash and net-worth calculations, goal progress and allocations, backup validation, and full backup/restore including assets.
- `npm run build` type-checks and produces the PWA.
