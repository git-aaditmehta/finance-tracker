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
- Net worth is available cash plus investments. Investments = your mutual funds at their latest NAV plus “Other investments”, a total you type in yourself (FDs, stocks, gold…).
- Goal savings are allocations within available cash, not additional assets. Allocations cannot exceed unallocated cash or the goal target.
- Yearly recurring costs are divided by 12 for the monthly commitment summary.

## Everyday use

- **Add**: the green + button (bottom of the screen on a phone). Amount first, then a name and a category. Group, payment method and note are optional.
- **Edit anything**: tap any entry, in any list, to change any field or delete it. Bills are editable the same way.
- **Expense groups**: make a group such as "Goa trip", then add each expense to it as it happens. The activity list shows the group as one line with its total. Open it to see budget left, spend per day, a category split and every item by day. Each item keeps its own category, so Goa dinners count under Food in your insights. Items added without a category count under the group's default category.
- **Insights**: totals, averages and charts for any slice of your data. Filter by period (presets, specific months or a date range), type, category, group, payment method, amount and status, shop-style: each option shows how many entries it matches. Tap a month bar or a category to filter by it.

## Mutual funds

Investments → **Add fund**: search by name or initials (“ppfc” finds Parag Parikh Flexi Cap, “hdfc mc” finds HDFC Mid Cap; one-letter typos and scheme codes work too), then enter units and the amount invested exactly as Dhan shows them. After a SIP or new purchase, edit the fund and copy the new figures.

- Value = units × NAV, computed exactly to the paisa. Gain = value − amount invested, only for funds where you entered it. Latest day = units × (latest NAV − previous NAV).
- NAVs come from AMFI’s official daily file (published each evening), fetched by the small server function `api/nav.ts` because AMFI doesn’t allow calls straight from a web page. If AMFI is down it falls back to mfapi.in. Only public price data passes through it; your holdings never leave the phone.
- The full fund list (~14,000 schemes) is saved on the phone, so search works instantly and offline. Prices refresh automatically when you open the app (at most every 3 hours) or with the refresh button.

## Stocks, ETFs and other investments

Investments → **Others** has three tabs: **Stocks**, **ETFs** and **Other**. Mutual funds stay the main card above it.

- **Prices:** the official end-of-day files from NSE (`sec_bhavdata_full`, plus `EQUITY_L` and the ETF list for names and ISINs) and BSE (the UDiFF bhavcopy, for shares not traded on NSE), fetched by `api/stocks.ts`. Value = quantity × latest closing price, exact to the paisa; the day's change uses the previous close. Prices update each evening after the exchanges publish, not during market hours.
- **Search:** symbol (“reliance”, “m&m”, “l&t”), words or word starts (“tata cons”), initials (“hul”), what an ETF tracks (“gold”, “nifty 50”), one-letter typos and ISINs. Busier shares rank first when names tie.
- **Adding:** enter quantity and average buy price from Dhan. “Paid from: Don't deduct” (the default) is for shares you already own; pick a payment method for a new purchase and it comes out of your cash.
- **Buy more:** adds to the quantity and invested amount, so the average price updates. Paid from a method, or “Don't deduct”. Purchases are investments, never spending.
- **Sell:** the whole amount received (after charges) goes into your cash through the method you pick. The cost of the shares sold is taken at your average price (selling everything returns exactly what was invested). Only the profit is income, as an entry in “Profit on shares”; a loss is “Loss on shares” and lowers income. Example: 10 bought at ₹1,000, all sold at ₹1,250 → ₹12,500 to cash, ₹2,500 income, net worth unchanged.
- **Editing:** tap a holding to buy more, sell, or fix its numbers (a split or bonus; this doesn't move cash). Tap any purchase or sale (in the holding or in Activity) to change its date, quantity, price, charges or method, or remove it; the holding, cash and income follow. Changing a sale's price keeps its cost; changing its quantity works the cost out again.
- **Removing a holding:** keep its past purchases and sales (cash and income keep them) or undo them too.
- **Other:** named items at values you type (FD, PPF, gold, NPS…). The old single “other investments” amount becomes the first item on upgrade and when restoring an older backup, so net worth doesn't change.

## SIPs

Investments → **Add SIP**: pick the fund, amount, day of the month and where it's paid from (any of your payment methods, or “Don't deduct”).

- On each SIP date the instalment is added: units = (amount − 0.005% stamp duty) ÷ NAV of that day, or the next business day's if markets were shut, rounded to 3 decimals. Until that NAV is published the money counts at cost.
- Paid from a method: it leaves your cash and shows in Activity as “Invested”. SIPs are never counted as spending; Home and Insights show them as **Invested**, and “Saved” becomes **Left in cash** (income − spending − invested from cash).
- Settings → SIP options: **Ask before adding each SIP** (off by default) asks “did it go through?” before anything changes. **Advanced SIP controls** (off by default) adds skip a month, step-up from a month, one-month change, pause/stop and the start choice. Without it, changing the amount applies from the next instalment.
- Tap any added instalment to fix its amount, units or source, or remove it (its units come out of the fund). You can always type the fund's units from Dhan; later instalments add on top.
- Investments → tap **Invested** to enter every fund's amount invested in one sheet and see your returns.

## Insights rules

- By default Insights counts only paid expenses and received income, so totals match money that actually moved. Use the Status filter to include unpaid and expected items.
- Averages divide by the months you have recorded within the selected period. A month with even one entry counts as a whole month, so counting starts on the 1st of the month of your first entry. The current month counts only for the days so far (13 days of December = 13/31 of a month). Per-day averages use the same days. When that adds up to less than a month, the figure is labelled a monthly *pace*.
- Comparisons use the period just before. "This month" and "This year" compare with the same days of the previous month or year. A comparison shows once the earlier period has at least one entry. The home screen's category changes follow the same rules.
- In Activity, a group that spans months shows one line per month carrying that month's part, so each month's lines add up to its total. The group itself always shows its full total.
- Amounts are shown exactly: paise appear whenever an amount has them. Averages are rounded to whole rupees.

## Data portability

Use **Export my data** in the navigation to save a versioned JSON backup. It includes records, expense groups, settings, your mutual funds, SIPs and their instalments, stocks, ETFs, every purchase and sale, other investments, SIP settings, saved categories, and stored assets. **Restore from backup** replaces the local finance data with a validated supported backup. **Clear local data** removes all local finance records after a confirmation. Keep an export somewhere safe before clearing; this action cannot be undone.

## Checks

- `npm test` covers settled-cash and net-worth calculations, goal progress and allocations, entry editing and validation, expense groups (including deleting them with or without their items), every Insights filter and aggregate, backup validation, version 1–3 backup/restore, and upgrading a database saved by the previous app version without losing data.
- `npm run build` type-checks and produces the PWA.
