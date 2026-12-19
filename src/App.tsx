import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, CalendarDays, Check, ChartPie, Eye, EyeOff, House, LayoutGrid, Plus, Settings2, ShieldCheck, Target, TrendingUp, X } from 'lucide-react'
import { addPaymentMethod, clearLocalData, confirmSipRun, db, deleteEntry, deleteHolding, deleteOther, deleteTrade, editTrade, recordTrade, saveHolding, saveOther, deleteFund, deleteSip, editSipRun, saveFund, saveSip, setInvestedAmounts, undoSipRun, deleteGroup, exportBackup, getSettings, movePaymentMethod, removeCategory, removePaymentMethod, renameCategory, renamePaymentMethod, restoreBackup, restoreCategory, saveEntry, saveGoal, saveGroup, saveMonthlySalary, updateSettings } from './db'
import { calculateSnapshot, DEFAULT_SETTINGS, effectiveCategory, money, paymentMethodsOf, settleEntry, visibleCategories, type Bill, type Category, type Entry, type EntryKind, type ExpenseGroup, type Goal, type Salary, type Settings } from './model'
import { DEFAULT_FILTERS, type Filters } from './analytics'
import { FmtContext, newId, Sheet, todayISO } from './ui'
import { updateApp } from './pwa'
import { EntryForm } from './components/EntryForm'
import { GroupForm, GroupView } from './components/Groups'
import { Insights } from './components/Insights'
import { Overview } from './components/Overview'
import { ActivityPage, BillsPage, GoalsPage } from './components/Pages'
import { FundForm, InvestedSheet, InvestmentsPage } from './components/Funds'
import { fundTotals, type MutualFund } from './funds'
import { lastChecked, pricesDue, processSips, refreshFundPrices } from './navService'
import { runsToConfirm, sipCash, sipPending, type Sip, type SipRun } from './sip'
import { SipConfirmSheet, SipForm, SipRunSheet } from './components/Sips'
import { marketTotals, othersTotal, tradeCash, type Holding, type HoldingType, type OtherAsset, type Trade } from './stocks'
import { refreshHoldingPrices, stockPricesDue, stocksChecked } from './stockService'
import { HoldingSheet, OtherSheet, TradeSheet } from './components/Stocks'
import { AllocateSheet, BillForm, Confirm, CustomiseSheet, GoalForm, SalaryForm, SettingsSheet, SettleSheet } from './components/Forms'

type Page = 'Overview' | 'Activity' | 'Insights' | 'Goals' | 'Bills' | 'Investments'
type SheetState =
  | { type: 'entry'; initial?: Entry; preset?: Partial<Entry> }
  | { type: 'group'; initial?: ExpenseGroup }
  | { type: 'goal'; initial?: Goal } | { type: 'salary' } | { type: 'customise' } | { type: 'removeSalary' } | { type: 'settings' } | { type: 'more' } | { type: 'clear' }
  | { type: 'bill'; initial?: Bill } | { type: 'fund'; initial?: MutualFund }
  | { type: 'holding'; holdingType: HoldingType; initial?: Holding } | { type: 'trade'; holdingId?: string; side?: Trade['side']; trade?: Trade } | { type: 'other'; initial?: OtherAsset }
  | { type: 'sip'; initial?: Sip; fundId?: string } | { type: 'sipRun'; run: SipRun } | { type: 'sipConfirm' } | { type: 'invested' }
  | { type: 'allocate'; goal: Goal } | { type: 'settle'; entry: Entry }
  | { type: 'deleteGoal'; goal: Goal } | { type: 'deleteBill'; bill: Bill }

const NAV: { page: Page; label: string; icon: typeof House }[] = [
  { page: 'Overview', label: 'Home', icon: House }, { page: 'Activity', label: 'Activity', icon: Activity }, { page: 'Insights', label: 'Insights', icon: ChartPie },
  { page: 'Goals', label: 'Goals', icon: Target }, { page: 'Bills', label: 'Bills', icon: CalendarDays }, { page: 'Investments', label: 'Investments', icon: TrendingUp }
]
const TITLES: Record<Page, string> = { Overview: 'Overview', Activity: 'Activity', Insights: 'Insights', Goals: 'Goals', Bills: 'Bills & subscriptions', Investments: 'Investments' }

export default function App() {
  const [page, setPage] = useState<Page>('Overview')
  const [entries, setEntries] = useState<Entry[]>([])
  const [groups, setGroups] = useState<ExpenseGroup[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [bills, setBills] = useState<Bill[]>([])
  const [salaries, setSalaries] = useState<Salary[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [funds, setFunds] = useState<MutualFund[]>([])
  const [sips, setSips] = useState<Sip[]>([])
  const [sipRuns, setSipRuns] = useState<SipRun[]>([])
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [trades, setTrades] = useState<Trade[]>([])
  const [others, setOthers] = useState<OtherAsset[]>([])
  const [refreshingStocks, setRefreshingStocks] = useState(false)
  const [stocksAt, setStocksAt] = useState<number | null>(() => stocksChecked())
  const [stockNote, setStockNote] = useState('')
  const [askedSips, setAskedSips] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [refreshingNav, setRefreshingNav] = useState(false)
  const [checkedAt, setCheckedAt] = useState<number | null>(() => lastChecked())
  const [priceNote, setPriceNote] = useState('')
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [sheet, setSheet] = useState<SheetState | null>(null)
  const [openGroupId, setOpenGroupId] = useState<string | null>(null)
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS)
  const [hidden, setHidden] = useState(() => localStorage.getItem('stillwell-hide-amounts') === '1')
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    const [e, g, gl, b, s, c, f, sp, sr, h, tr, o, st] = await Promise.all([db.entries.toArray(), db.groups.toArray(), db.goals.toArray(), db.bills.toArray(), db.salaries.toArray(), db.categories.toArray(), db.funds.toArray(), db.sips.toArray(), db.sipRuns.toArray(), db.holdings.toArray(), db.trades.toArray(), db.others.toArray(), getSettings()])
    setEntries(e.sort((a, b) => b.date.localeCompare(a.date))); setGroups(g); setGoals(gl); setBills(b); setSalaries(s); setCategories(c); setFunds(f); setSips(sp); setSipRuns(sr); setHoldings(h); setTrades(tr); setOthers(o); setSettings(st); setLoaded(true)
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 3500); return () => clearTimeout(t) }, [notice])
  useEffect(() => { localStorage.setItem('stillwell-hide-amounts', hidden ? '1' : '0') }, [hidden])

  const fmt = useCallback((n: number) => hidden ? '₹ ••••' : money(n, settings.currency, settings.locale), [hidden, settings.currency, settings.locale])
  const groupMap = useMemo(() => new Map(groups.map(g => [g.id, g])), [groups])
  const fundsValue = useMemo(() => fundTotals(funds).value, [funds])
  const snapshot = useMemo(() => calculateSnapshot(entries, settings.openingCash, othersTotal(others) + (settings.investmentValue || 0), fundsValue, { cash: sipCash(sipRuns), pending: sipPending(sipRuns) }, { value: marketTotals(holdings).value, cash: tradeCash(trades) }), [entries, settings, fundsValue, sipRuns, holdings, trades, others])
  const toConfirm = useMemo(() => runsToConfirm(sipRuns), [sipRuns])
  const salary = salaries.find(s => s.active)
  const openGroup = openGroupId ? groupMap.get(openGroupId) : undefined
  const close = useCallback(() => setSheet(null), [])
  const hiddenCats = useMemo(() => settings.hiddenCategories ?? [], [settings.hiddenCategories])
  const methods = paymentMethodsOf(settings)
  const usage = useMemo(() => { const m = new Map<string, number>(); for (const e of entries) { const k = `${e.kind}:${effectiveCategory(e, groupMap)}`; m.set(k, (m.get(k) ?? 0) + 1) } return m }, [entries, groupMap])
  const methodUsage = useMemo(() => { const m = new Map<string, number>(); for (const e of entries) if (e.paymentMethod) m.set(e.paymentMethod, (m.get(e.paymentMethod) ?? 0) + 1); return m }, [entries])
  /** A sale's profit-or-loss entry opens its sale; every other entry opens the entry form. */
  const openEntry = useCallback((e: Entry) => { const t = e.tradeId ? trades.find(x => x.id === e.tradeId) : undefined; setSheet(t ? { type: 'trade', trade: t } : { type: 'entry', initial: e }) }, [trades])
  /** Runs a change to the lists, then reloads; errors reach the sheet that asked. */
  const listChange = async (fn: () => Promise<unknown>) => { await fn(); await refresh() }

  function go(next: Page) { setPage(next); setOpenGroupId(null); setSheet(null); window.scrollTo({ top: 0 }) }
  function openGroupView(id: string) { setPage('Activity'); setOpenGroupId(id); window.scrollTo({ top: 0 }) }

  async function addCategory(kind: EntryKind, name: string) {
    const normalized = name.trim()
    if (!normalized) throw new Error('Type a name for the category.')
    if ([...visibleCategories(kind, categories, hiddenCats), 'Other'].some(n => n.toLowerCase() === normalized.toLowerCase())) throw new Error('That category already exists.')
    const hiddenBuiltIn = hiddenCats.find(h => h.toLowerCase() === `${kind}:${normalized}`.toLowerCase())
    if (hiddenBuiltIn) { await restoreCategory(kind, hiddenBuiltIn.slice(kind.length + 1)); await refresh(); return { id: hiddenBuiltIn, kind, name: hiddenBuiltIn.slice(kind.length + 1) } }
    const item: Category = { id: newId(), kind, name: normalized }
    await db.categories.add(item); await refresh(); return item
  }
  async function createGroup(title: string) {
    const g: ExpenseGroup = { id: newId(), title: title.trim(), category: 'Travel', startDate: todayISO(), createdAt: new Date().toISOString() }
    await saveGroup(g); await refresh(); return g
  }
  async function onSaveEntry(entry: Entry, isNew: boolean) { await saveEntry(entry); await refresh(); setSheet(null); setNotice(isNew ? (entry.kind === 'income' ? 'Income added.' : 'Expense added.') : 'Changes saved.') }
  async function onDeleteEntry(id: string) { await deleteEntry(id); await refresh(); setSheet(null); setNotice('Entry deleted.') }
  async function confirmSettle(entry: Entry) { await db.entries.put(settleEntry(entry, todayISO())); await refresh(); setSheet(null); setNotice(entry.kind === 'income' ? 'Marked received. Cash updated.' : 'Marked paid. Cash updated.') }
  async function recordSalary() { if (!salary) return; await saveEntry({ id: newId(), kind: 'income', title: salary.title, category: 'Salary', amount: salary.amount, date: todayISO(), status: 'received', paymentMethod: 'Bank transfer' }); await db.salaries.update(salary.id, { lastReceived: todayISO() }); await refresh(); setNotice('Salary recorded.') }
  async function recordBill(bill: Bill) { await saveEntry({ id: newId(), kind: 'expense', title: bill.title, category: bill.category, amount: bill.amount, date: todayISO(), status: 'paid' }); await refresh(); setNotice(`${bill.title} recorded as paid.`) }
  async function saveSettings(patch: Partial<Settings>) { setSettings(await updateSettings(patch)) }
  async function downloadBackup() { const backup = await exportBackup(); const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = `stillwell-backup-${todayISO()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); setNotice('Backup downloaded.') }
  async function uploadBackup(file?: File) { if (!file) return; try { await restoreBackup(JSON.parse(await file.text())); await refresh(); setSheet(null); setNotice('Backup restored.') } catch (e) { setNotice(e instanceof Error ? e.message : 'Could not restore this backup.') } }
  /** Fetches today's NAVs. Quiet when automatic; reports problems when you tap refresh. */
  const refreshPrices = useCallback(async (manual: boolean) => {
    const list = await db.funds.toArray()
    if (!list.length) return
    setRefreshingNav(true)
    try {
      const r = await refreshFundPrices(list)
      await refresh(); setCheckedAt(lastChecked())
      const note = [r.offline ? 'Couldn’t reach AMFI; showing the last saved NAVs.' : '', r.notFound.length ? `No NAV found for ${r.notFound.join(', ')}.` : ''].filter(Boolean).join(' ')
      setPriceNote(note)
      if (manual) setNotice(r.offline ? 'Offline: showing the last saved NAVs.' : r.updated ? 'NAVs updated.' : 'NAVs are already up to date.')
    } catch (e) {
      setPriceNote('Couldn’t update NAVs. Showing the last saved values.')
      if (manual) setNotice(e instanceof Error ? e.message : 'Couldn’t update NAVs.')
    } finally { setRefreshingNav(false) }
  }, [refresh])
  useEffect(() => {
    if (!loaded || !funds.length) return
    if (pricesDue()) void refreshPrices(false)
    const onShow = () => { if (document.visibilityState === 'visible' && pricesDue()) void refreshPrices(false) }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [loaded, funds.length, refreshPrices])
  /** Adds SIP instalments that fell due and buys units for confirmed ones once their NAV is out. */
  const runSips = useCallback(async () => { try { const n = await processSips(todayISO()); await refresh(); return n } catch { return 0 } }, [refresh])
  useEffect(() => {
    if (!loaded || !sips.length) return
    void runSips()
    const onShow = () => { if (document.visibilityState === 'visible') void runSips() }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [loaded, sips.length, runSips])
  // Ask once per app visit when an instalment is waiting for your yes or no.
  useEffect(() => { if (settings.sipAsk && toConfirm.length && !askedSips && !sheet) { setAskedSips(true); setSheet({ type: 'sipConfirm' }) } }, [settings.sipAsk, toConfirm.length, askedSips, sheet])
  async function onSaveFund(fund: MutualFund, isNew: boolean, original?: MutualFund) {
    // If you didn't touch the units, keep the live figure (a SIP may have added units while the sheet was open).
    const live = original ? await db.funds.get(fund.id) : undefined
    const next = live && original && fund.units === original.units ? { ...fund, units: live.units, invested: fund.invested === original.invested ? live.invested : fund.invested } : fund
    if (next.invested === undefined) delete next.invested
    await saveFund(next); await refresh(); setSheet(null); setNotice(isNew ? 'Fund added.' : 'Fund updated.'); if (isNew && !fund.prevNav) void refreshPrices(false)
  }
  async function onSaveSip(sip: Sip, isNew: boolean) { await saveSip(sip); setSheet(null); const n = await runSips(); setNotice(isNew ? (n ? 'SIP added, with its latest instalment.' : 'SIP added.') : 'SIP updated.') }
  async function onDeleteSip(id: string) { await deleteSip(id); await refresh(); setSheet(null); setNotice('SIP deleted. Instalments already added stay.') }
  async function onConfirmRun(run: SipRun, amount?: number) { await confirmSipRun(run.id, amount); const n = await runSips(); setNotice(n ? `SIP confirmed. Units added to ${run.fundName}.` : 'SIP confirmed. Units are added once that day’s NAV is published.') }
  async function onSkipRun(run: SipRun) { await undoSipRun(run.id); await refresh(); setNotice(`Marked ${run.fundName} SIP as skipped this month.`) }
  /** Fetches the latest closing prices for your stocks and ETFs. */
  const refreshStocks = useCallback(async (manual: boolean) => {
    const list = await db.holdings.toArray()
    if (!list.length) return
    setRefreshingStocks(true)
    try {
      const r = await refreshHoldingPrices(list)
      await refresh(); setStocksAt(stocksChecked())
      setStockNote([r.offline ? 'Couldn’t reach NSE or BSE; showing the last saved prices.' : '', r.notFound.length ? `No price found for ${r.notFound.join(', ')}.` : ''].filter(Boolean).join(' '))
      if (manual) setNotice(r.offline ? 'Offline: showing the last saved prices.' : r.updated ? 'Prices updated.' : 'Prices are already up to date.')
    } catch (e) {
      setStockNote('Couldn’t update prices. Showing the last saved values.')
      if (manual) setNotice(e instanceof Error ? e.message : 'Couldn’t update prices.')
    } finally { setRefreshingStocks(false) }
  }, [refresh])
  useEffect(() => {
    if (!loaded || !holdings.length) return
    if (stockPricesDue()) void refreshStocks(false)
    const onShow = () => { if (document.visibilityState === 'visible' && stockPricesDue()) void refreshStocks(false) }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [loaded, holdings.length, refreshStocks])
  async function onSaveHolding(h: Holding, isNew: boolean, purchase?: { method: string; date: string; price: string }) {
    if (isNew && purchase) {
      // A new purchase: start from nothing and record the buy, so your cash moves by what you paid.
      await saveHolding({ ...h, qty: '0', invested: 0 })
      try { await recordTrade({ holdingId: h.id, side: 'buy', date: purchase.date, qty: h.qty, price: purchase.price, charges: 0, method: purchase.method }) }
      catch (e) { await deleteHolding(h.id, 'delete-history'); throw e }
    } else await saveHolding(h)
    await refresh(); setSheet(null); setNotice(isNew ? `${h.symbol} added.` : `${h.symbol} updated.`)
  }
  async function onDeleteFund(id: string) { await deleteFund(id); await refresh(); setSheet(null); setNotice('Fund removed.') }

  async function refreshApp() { setNotice('Checking for a new version…'); await updateApp() }
  function explore(patch: Partial<Filters>) { setFilters({ ...DEFAULT_FILTERS, ...patch }); go('Insights') }
  const addEntry = (preset?: Partial<Entry>) => setSheet({ type: 'entry', preset })

  const unallocated = Math.max(0, snapshot.availableCash - goals.reduce((n, g) => n + g.saved, 0))
  const title = TITLES[page]

  return <FmtContext.Provider value={fmt}>
    <div className="shell">
      <aside className="sidebar" aria-label="Main">
        <div className="brand"><span className="brand-mark" aria-hidden><span /></span>stillwell</div>
        <button className="btn primary full" onClick={() => addEntry()}><Plus size={18} />Add entry</button>
        <nav>{NAV.map(n => <button key={n.page} className={`nav-item ${page === n.page ? 'on' : ''}`} aria-current={page === n.page ? 'page' : undefined} onClick={() => go(n.page)}><n.icon size={19} />{n.label}{n.page === 'Activity' && entries.length > 0 && <small>{entries.length}</small>}</button>)}</nav>
        <div className="sidebar-foot"><p className="privacy"><ShieldCheck size={15} />Your data stays on this device.</p><button className="nav-item" onClick={() => setSheet({ type: 'settings' })}><Settings2 size={19} />Settings & backup</button></div>
      </aside>

      <main className="main">
        <header className="topbar">
          <h1>{title}</h1>
          <div className="top-actions">
            <button className="icon-button" onClick={() => setHidden(h => !h)} aria-label={hidden ? 'Show amounts' : 'Hide amounts'} title={hidden ? 'Show amounts' : 'Hide amounts'}>{hidden ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            <button className="icon-button mobile-only" onClick={() => setSheet({ type: 'settings' })} aria-label="Settings and backup"><Settings2 size={18} /></button>
          </div>
        </header>
        <div className="content">
          {page === 'Overview' && <Overview entries={entries} groups={groups} groupMap={groupMap} goals={goals} bills={bills} salary={salary} snapshot={snapshot} openingCash={settings.openingCash} sipRuns={sipRuns} trades={trades} onConfirmSips={() => setSheet({ type: 'sipConfirm' })}
            onAdd={() => addEntry()} onOpenEntry={openEntry} onSettle={e => setSheet({ type: 'settle', entry: e })} onOpenGroup={openGroupView} onAddToGroup={id => addEntry({ kind: 'expense', groupId: id })} onNewGroup={() => setSheet({ type: 'group' })}
            onRecordSalary={() => void recordSalary()} onEditSalary={() => setSheet({ type: 'salary' })} onNewGoal={() => setSheet({ type: 'goal' })} onGo={go} onExplore={explore} />}
          {page === 'Activity' && (openGroup
            ? <GroupView group={openGroup} entries={entries.filter(e => e.groupId === openGroup.id)} allEntries={entries} groups={groupMap} onBack={() => setOpenGroupId(null)} onAdd={() => addEntry({ kind: 'expense', groupId: openGroup.id })} onEdit={() => setSheet({ type: 'group', initial: openGroup })}
              onOpenEntry={openEntry} onSettle={e => setSheet({ type: 'settle', entry: e })} onToggleClosed={async () => { await saveGroup({ ...openGroup, closed: !openGroup.closed }); await refresh(); setNotice(openGroup.closed ? 'Group reopened.' : 'Group marked finished.') }}
              onDelete={async mode => { await deleteGroup(openGroup.id, mode); setOpenGroupId(null); await refresh(); setNotice(mode === 'delete-entries' ? 'Group and its expenses deleted.' : 'Group deleted. Its expenses are kept.') }} />
            : <ActivityPage entries={entries} sipRuns={sipRuns} onOpenRun={r => setSheet({ type: 'sipRun', run: r })} trades={trades} onOpenTrade={t => setSheet({ type: 'trade', trade: t })} groups={groups} groupMap={groupMap} onOpenEntry={openEntry} onSettle={e => setSheet({ type: 'settle', entry: e })} onOpenGroup={openGroupView} onNewGroup={() => setSheet({ type: 'group' })} onAdd={() => addEntry()} />)}
          {page === 'Insights' && <Insights entries={entries} sipRuns={sipRuns} trades={trades} groups={groups} groupMap={groupMap} methods={methods} filters={filters} setFilters={setFilters} today={todayISO()} onOpenEntry={openEntry} />}
          {page === 'Goals' && <GoalsPage goals={goals} onNew={() => setSheet({ type: 'goal' })} onAllocate={g => setSheet({ type: 'allocate', goal: g })} onEdit={g => setSheet({ type: 'goal', initial: g })} />}
          {page === 'Bills' && <BillsPage bills={bills} onNew={() => setSheet({ type: 'bill' })} onRecord={b => void recordBill(b)} onEdit={b => setSheet({ type: 'bill', initial: b })} onDelete={b => setSheet({ type: 'deleteBill', bill: b })} />}
          {page === 'Investments' && <InvestmentsPage funds={funds} sips={sips} sipRuns={sipRuns} today={todayISO()} onAddSip={() => setSheet({ type: 'sip' })} onEditSip={s => setSheet({ type: 'sip', initial: s })} onOpenRun={r => setSheet({ type: 'sipRun', run: r })} onConfirmSips={() => setSheet({ type: 'sipConfirm' })} onEditInvested={() => setSheet({ type: 'invested' })} ask={!!settings.sipAsk} market={{ holdings, trades, others, legacyOther: settings.investmentValue || 0, refreshing: refreshingStocks, checkedAt: stocksAt, priceNote: stockNote, onRefresh: () => void refreshStocks(true), onAddHolding: t => setSheet({ type: 'holding', holdingType: t }), onOpenHolding: h => setSheet({ type: 'holding', holdingType: h.type, initial: h }), onAddOther: () => setSheet({ type: 'other' }), onOpenOther: o => setSheet({ type: 'other', initial: o }) }} refreshing={refreshingNav} checkedAt={checkedAt} priceNote={priceNote} onRefresh={() => void refreshPrices(true)} onAddFund={() => setSheet({ type: 'fund' })} onEditFund={f => setSheet({ type: 'fund', initial: f })} />}
        </div>
      </main>

      <nav className="tabbar" aria-label="Main">
        {NAV.slice(0, 2).map(n => <button key={n.page} className={page === n.page ? 'on' : ''} aria-current={page === n.page ? 'page' : undefined} onClick={() => go(n.page)}><n.icon size={21} /><span>{n.label}</span></button>)}
        <button className="tab-add" onClick={() => addEntry(openGroup && page === 'Activity' ? { kind: 'expense', groupId: openGroup.id } : undefined)} aria-label="Add entry"><Plus size={26} /></button>
        <button className={page === 'Insights' ? 'on' : ''} aria-current={page === 'Insights' ? 'page' : undefined} onClick={() => go('Insights')}><ChartPie size={21} /><span>Insights</span></button>
        <button className={['Goals', 'Bills', 'Investments'].includes(page) ? 'on' : ''} onClick={() => setSheet({ type: 'more' })}><LayoutGrid size={21} /><span>More</span></button>
      </nav>

      {sheet?.type === 'entry' && <EntryForm initial={sheet.initial} preset={sheet.preset} categories={categories} hidden={hiddenCats} methods={methods} groups={groups} onClose={close} onSave={e => onSaveEntry(e, !sheet.initial)} onDelete={onDeleteEntry} onAddCategory={addCategory} onCreateGroup={createGroup} />}
      {sheet?.type === 'group' && <GroupForm initial={sheet.initial} categories={categories} hidden={hiddenCats} onClose={close} onSave={async g => { await saveGroup(g); await refresh(); setSheet(null); if (!sheet.initial) openGroupView(g.id); setNotice(sheet.initial ? 'Group updated.' : `${g.title.trim()} created. Add expenses as you go.`) }} />}
      {sheet?.type === 'goal' && <GoalForm initial={sheet.initial} multiplier={settings.luxuryMultiplier} unallocated={unallocated} onClose={close} onDelete={sheet.initial ? () => setSheet({ type: 'deleteGoal', goal: sheet.initial! }) : undefined} onSave={async (g, m) => { if (m) await saveSettings({ luxuryMultiplier: m }); await saveGoal(g); await refresh(); setSheet(null); setNotice(sheet.initial ? 'Goal updated.' : 'Goal created.') }} />}
      {sheet?.type === 'bill' && <BillForm initial={sheet.initial} categoryChoices={visibleCategories('expense', categories, hiddenCats)} onDelete={sheet.initial ? () => setSheet({ type: 'deleteBill', bill: sheet.initial! }) : undefined} onClose={close} onSave={async b => { await db.bills.put(b); await refresh(); setSheet(null); setNotice(sheet.initial ? 'Bill updated.' : 'Bill added.') }} />}
      {sheet?.type === 'salary' && <SalaryForm initial={salary} onRemove={() => setSheet({ type: 'removeSalary' })} onClose={close} onSave={async s => { await saveMonthlySalary(s); await refresh(); setSheet(null); setNotice('Salary saved.') }} />}
      {sheet?.type === 'fund' && <FundForm initial={sheet.initial} held={funds} sip={sheet.initial ? sips.find(s => s.fundId === sheet.initial!.id) : undefined} onSip={sheet.initial ? () => { const s = sips.find(x => x.fundId === sheet.initial!.id); setSheet({ type: 'sip', initial: s, fundId: sheet.initial!.id }) } : undefined} onClose={close} onSave={f => onSaveFund(f, !sheet.initial, sheet.initial)} onDelete={onDeleteFund} />}
      {sheet?.type === 'sip' && <SipForm advanced={!!settings.sipAdvanced} initial={sheet.initial} presetFund={sheet.fundId} funds={funds} methods={methods} runs={sipRuns} today={todayISO()} onClose={close} onSave={s => onSaveSip(s, !sheet.initial)} onDelete={onDeleteSip} onOpenRun={r => setSheet({ type: 'sipRun', run: r })} />}
      {sheet?.type === 'sipRun' && <SipRunSheet run={sheet.run} methods={methods} onClose={close} onSave={async patch => { if (sheet.run.confirmed) await editSipRun(sheet.run.id, patch); else await confirmSipRun(sheet.run.id, patch.amount); await runSips(); setSheet(null); setNotice('Instalment updated.') }} onUndo={async () => { await undoSipRun(sheet.run.id); await refresh(); setSheet(null); setNotice('Instalment removed. That month is marked skipped.') }} />}
      {sheet?.type === 'invested' && <InvestedSheet funds={funds} onClose={close} onSave={async a => { await setInvestedAmounts(a); await refresh(); setSheet(null); setNotice('Amounts invested saved.') }} />}
      {sheet?.type === 'sipConfirm' && (toConfirm.length ? <SipConfirmSheet runs={toConfirm} onClose={close} onConfirm={onConfirmRun} onSkip={onSkipRun} /> : null)}
      {sheet?.type === 'holding' && <HoldingSheet key={sheet.initial?.id ?? 'new'} type={sheet.holdingType} initial={sheet.initial ? holdings.find(h => h.id === sheet.initial!.id) ?? sheet.initial : undefined} holdings={holdings} trades={trades} methods={methods} onClose={close}
        onSave={(h, purchase) => onSaveHolding(h, !sheet.initial, purchase)} onDelete={async (id, mode) => { await deleteHolding(id, mode); await refresh(); setSheet(null); setNotice(mode === 'delete-history' ? 'Removed, with its purchases and sales undone.' : 'Removed. Its past purchases and sales stay.') }}
        onTrade={(h, side) => setSheet({ type: 'trade', holdingId: h.id, side })} onOpenTrade={t => setSheet({ type: 'trade', trade: t })} />}
      {sheet?.type === 'trade' && (() => {
        const holding = holdings.find(h => h.id === (sheet.trade?.holdingId ?? sheet.holdingId))
        const back = () => setSheet(holding ? { type: 'holding', holdingType: holding.type, initial: holding } : null)
        return <TradeSheet key={sheet.trade?.id ?? `${sheet.holdingId}-${sheet.side}`} holding={holding} trade={sheet.trade} side={sheet.side} methods={methods} onClose={close}
          onSave={async input => {
            if (sheet.trade) await editTrade(sheet.trade.id, input); else await recordTrade({ ...input, holdingId: sheet.holdingId! })
            await refresh(); back(); setNotice(sheet.trade ? 'Trade updated.' : input.side === 'buy' ? 'Purchase recorded.' : 'Sale recorded. Profit or loss added to your income.')
          }}
          onDelete={sheet.trade ? async () => { await deleteTrade(sheet.trade!.id); await refresh(); back(); setNotice('Trade removed. Holding, cash and income are back as before.') } : undefined} />
      })()}
      {sheet?.type === 'other' && <OtherSheet initial={sheet.initial} onClose={close} onSave={async o => { await saveOther(o); await refresh(); setSheet(null); setNotice(sheet.initial ? 'Investment updated.' : `${o.name.trim()} added.`) }} onDelete={async id => { await deleteOther(id); await refresh(); setSheet(null); setNotice('Investment removed.') }} />}
      {sheet?.type === 'settings' && <SettingsSheet settings={settings} onToggle={async patch => { await saveSettings(patch); if (patch.sipAsk === false) await runSips() }} onClose={close} onSave={async (o, m) => { await saveSettings({ openingCash: o, luxuryMultiplier: m }); setSheet(null); setNotice('Settings saved.') }} onExport={() => void downloadBackup()} onRestore={f => void uploadBackup(f)} onClear={() => setSheet({ type: 'clear' })} onRefresh={() => void refreshApp()} onCategories={() => setSheet({ type: 'customise' })} onSalary={() => setSheet({ type: 'salary' })} />}
      {sheet?.type === 'customise' && <CustomiseSheet categories={categories} hidden={hiddenCats} methods={methods} usage={usage} methodUsage={methodUsage} onClose={close}
        onAddCategory={(kind, name) => addCategory(kind, name)} onRenameCategory={(kind, from, to) => listChange(() => renameCategory(kind, from, to))} onRemoveCategory={(kind, name) => listChange(() => removeCategory(kind, name))} onRestoreCategory={(kind, name) => listChange(() => restoreCategory(kind, name))}
        onAddMethod={name => listChange(() => addPaymentMethod(name))} onRenameMethod={(from, to) => listChange(() => renamePaymentMethod(from, to))} onRemoveMethod={name => listChange(() => removePaymentMethod(name))} onMoveMethod={(name, by) => listChange(() => movePaymentMethod(name, by))} />}
      {sheet?.type === 'removeSalary' && salary && <Confirm title="Remove salary?" danger confirmLabel="Remove salary" onClose={close} onConfirm={async () => { await db.salaries.delete(salary.id); await refresh(); setSheet(null); setNotice('Salary removed. Past salary entries are kept.') }}><p>Stop the monthly salary reminder and remove it from your plan? Salary already recorded in your activity stays.</p></Confirm>}
      {sheet?.type === 'clear' && <Confirm title="Clear all data?" danger confirmLabel="Clear everything" onClose={close} onConfirm={async () => { await clearLocalData(); await refresh(); setSheet(null); go('Overview'); setNotice('All data on this device cleared.') }}><p>This removes every entry, group, goal, bill, category and setting from this device. It can’t be undone. Export a backup first if you might need it.</p></Confirm>}
      {sheet?.type === 'allocate' && <AllocateSheet goal={sheet.goal} available={unallocated} onClose={close} onSave={async amount => { await db.goals.put({ ...sheet.goal, saved: sheet.goal.saved + amount }); await refresh(); setSheet(null); setNotice('Savings added.') }} />}
      {sheet?.type === 'settle' && <SettleSheet entry={sheet.entry} onClose={close} onConfirm={() => confirmSettle(sheet.entry)} />}
      {sheet?.type === 'deleteGoal' && <Confirm title="Delete goal?" danger confirmLabel="Delete goal" onClose={close} onConfirm={async () => { await db.goals.delete(sheet.goal.id); await refresh(); setSheet(null); setNotice('Goal deleted.') }}><p>Delete <b>{sheet.goal.title}</b>? The {fmt(sheet.goal.saved)} set aside goes back to unallocated cash.</p></Confirm>}
      {sheet?.type === 'deleteBill' && <Confirm title="Delete bill?" danger confirmLabel="Delete bill" onClose={close} onConfirm={async () => { await db.bills.delete(sheet.bill.id); await refresh(); setSheet(null); setNotice('Bill deleted.') }}><p>Stop tracking <b>{sheet.bill.title}</b>? Past payments you recorded stay in your activity.</p></Confirm>}
      {sheet?.type === 'more' && <MoreSheet page={page} onGo={go} onSettings={() => setSheet({ type: 'settings' })} onClose={close} />}
      {notice && <div className="toast" role="status"><Check size={17} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
    </div>
  </FmtContext.Provider>
}

function MoreSheet({ page, onGo, onSettings, onClose }: { page: Page; onGo: (p: Page) => void; onSettings: () => void; onClose: () => void }) {
  return <Sheet title="More" onClose={onClose}>
    <div className="more-list">
      {NAV.slice(3).map(n => <button key={n.page} className={`list-action ${page === n.page ? 'on' : ''}`} onClick={() => onGo(n.page)}><n.icon size={19} />{TITLES[n.page]}</button>)}
      <button className="list-action" onClick={onSettings}><Settings2 size={19} />Settings & backup</button>
    </div>
  </Sheet>
}
