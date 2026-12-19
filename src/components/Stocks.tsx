import { useDeferredValue, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowDownLeft, ArrowUpRight, Check, ChevronRight, Landmark, LineChart, Plus, RefreshCw, Search, ShoppingCart, Trash2, Wallet, X } from 'lucide-react'
import { shortDate } from '../analytics'
import { tidyNav } from '../funds'
import { addQty, averagePrice, cleanPrice, cleanQty, compareQty, listingKey, marketTotals, othersTotal, qtyValue, rupeesText, saleCost, searchStocks, tradePnl, tradeTotal, typeLabel, type Holding, type HoldingType, type OtherAsset, type StockIndex, type StockListing, type Trade } from '../stocks'
import { cachedStockIndex, getStockIndex } from '../stockService'
import { Chip, EmptyState, Segmented, Sheet, newId, todayISO, useFmt } from '../ui'
import { AmountInput, Err } from './Forms'

type Tab = HoldingType | 'other'
const DONT = '__dont__'
const pct = (part: number, whole: number) => whole > 0 ? `${part >= 0 ? '+' : '−'}${Math.abs(part / whole * 100).toFixed(2)}%` : ''
const ago = (ms: number) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }
/** A share price with Indian digit grouping, exactly as published: "1246.5" → "₹1,246.5". */
const priceText = (p: string) => { const t = tidyNav(p); const [w, f] = t.split('.'); return `₹${Number(w).toLocaleString('en-IN')}${f ? `.${f.padEnd(2, '0')}` : ''}` }
const qtyText = (q: string) => { const [w, f] = q.split('.'); return `${Number(w).toLocaleString('en-IN')}${f ? `.${f}` : ''}` }
const rupeesInput = (paise: number) => (paise / 100).toFixed(2).replace(/\.00$/, '')
const unit = (type: HoldingType, qty: string) => type === 'etf' ? (qty === '1' ? 'unit' : 'units') : (qty === '1' ? 'share' : 'shares')

function Signed({ value, base }: { value: number; base?: number }) {
  const fmt = useFmt()
  return <span className={value > 0 ? 'in' : value < 0 ? 'neg' : 'muted'}>{value > 0 ? '+' : value < 0 ? '−' : ''}{fmt(Math.abs(value))}{base !== undefined && base > 0 && ` · ${pct(value, base)}`}</span>
}

/** Stocks, ETFs and everything else you hold, under one "Others" card with a tab for each. */
export function OthersCard({ holdings, trades, others, refreshing, checkedAt, priceNote, onRefresh, onAddHolding, onOpenHolding, onAddOther, onOpenOther }: {
  holdings: Holding[]; trades: Trade[]; others: OtherAsset[]; refreshing: boolean; checkedAt: number | null; priceNote: string
  onRefresh: () => void; onAddHolding: (t: HoldingType) => void; onOpenHolding: (h: Holding) => void; onAddOther: () => void; onOpenOther: (o: OtherAsset) => void
}) {
  const fmt = useFmt()
  const stocks = holdings.filter(h => h.type === 'stock'), etfs = holdings.filter(h => h.type === 'etf')
  const [tab, setTab] = useState<Tab>(() => stocks.some(h => h.qty !== '0') ? 'stock' : etfs.some(h => h.qty !== '0') ? 'etf' : others.length ? 'other' : 'stock')
  const total = marketTotals(holdings).value + othersTotal(others)
  const count = (list: Holding[]) => list.filter(h => h.qty !== '0').length
  return <section className="card">
    <div className="card-head"><h2 className="card-title">Others</h2><b className="card-sum">{fmt(total)}</b></div>
    <Segmented label="Show" value={tab} onChange={setTab} options={[
      { value: 'stock', label: `Stocks${count(stocks) ? ` ${count(stocks)}` : ''}` },
      { value: 'etf', label: `ETFs${count(etfs) ? ` ${count(etfs)}` : ''}` },
      { value: 'other', label: `Other${others.length ? ` ${others.length}` : ''}` }
    ]} />
    {tab === 'other'
      ? <OtherList others={others} onAdd={onAddOther} onOpen={onOpenOther} />
      : <MarketList type={tab} holdings={tab === 'stock' ? stocks : etfs} trades={trades} refreshing={refreshing} checkedAt={checkedAt} priceNote={priceNote} onRefresh={onRefresh} onAdd={() => onAddHolding(tab)} onOpen={onOpenHolding} />}
  </section>
}

function MarketList({ type, holdings, trades, refreshing, checkedAt, priceNote, onRefresh, onAdd, onOpen }: { type: HoldingType; holdings: Holding[]; trades: Trade[]; refreshing: boolean; checkedAt: number | null; priceNote: string; onRefresh: () => void; onAdd: () => void; onOpen: (h: Holding) => void }) {
  const fmt = useFmt()
  const held = holdings.filter(h => h.qty !== '0').map(h => ({ h, value: qtyValue(h.qty, h.price) })).sort((a, b) => b.value - a.value)
  const sold = holdings.filter(h => h.qty === '0')
  const t = marketTotals(holdings)
  const ids = new Set(holdings.map(h => h.id))
  const sales = trades.filter(x => x.side === 'sell' && ids.has(x.holdingId))
  const booked = sales.reduce((n, x) => n + tradePnl(x), 0)
  const name = type === 'etf' ? 'ETF' : 'stock'
  if (!holdings.length) return <EmptyState icon={<LineChart size={22} />} title={type === 'etf' ? 'Add your ETFs' : 'Add your stocks'} copy={`Search by name or symbol (like “${type === 'etf' ? 'goldbees' : 'reliance'}”) and enter how many you hold and your average price from Dhan. Values update every evening.`} action={`Add ${type === 'etf' ? 'an ETF' : 'a stock'}`} onAction={onAdd} />
  return <div className="market">
    <div className="market-head">
      <p className="nav-status" aria-live="polite">{!held.length ? `No ${name}s held right now.` : refreshing ? 'Updating prices…' : <>Closing price as of <b>{t.priceDate ? shortDate(t.priceDate) : '—'}</b>{checkedAt && <> · checked {ago(checkedAt)}</>}</>}{priceNote && !refreshing && <span className="warn-line">{priceNote}</span>}</p>
      <div className="head-actions"><button className={`icon-button ${refreshing ? 'spin' : ''}`} onClick={onRefresh} disabled={refreshing} aria-label="Refresh prices" title="Refresh prices"><RefreshCw size={17} /></button><button className="btn soft small" onClick={onAdd}><Plus size={16} />Add {name}</button></div>
    </div>
    {held.length > 0 && <div className="kpis">
      <div className="kpi"><span className="kpi-label">Current value</span><span className="kpi-value">{fmt(t.value)}</span></div>
      <div className="kpi"><span className="kpi-label">Invested</span><span className="kpi-value">{fmt(t.invested)}</span><small>quantity × average price</small></div>
      <div className="kpi"><span className="kpi-label">Total returns</span><span className="kpi-value"><Signed value={t.gain} /></span><small>{t.invested > 0 ? `${pct(t.gain, t.invested)} on invested` : ''}</small></div>
      <div className="kpi"><span className="kpi-label">1-day change</span><span className="kpi-value">{t.withDayChange ? <Signed value={t.dayChange} /> : '—'}</span><small>{t.withDayChange ? pct(t.dayChange, t.dayBase) : 'Shows after the next price update'}</small></div>
    </div>}
    <div className="fund-list">{held.map(({ h, value }) => {
      const gain = value - h.invested, avg = averagePrice(h.invested, h.qty)
      return <div className="row" key={h.id}><button className="row-main" onClick={() => onOpen(h)} aria-label={`Open ${h.symbol}`}>
        <span className="row-text"><b>{h.name}</b><small>{h.symbol} · {h.exchange}</small><small>{qtyText(h.qty)} {unit(h.type, h.qty)} · {priceText(h.price)}{avg !== null && <> · avg {fmt(avg)}</>}</small></span>
        <span className="fund-figs"><span className="money">{fmt(value)}</span><small><Signed value={gain} base={h.invested} /></small></span>
        <ChevronRight size={17} className="row-chevron" />
      </button></div>
    })}</div>
    {booked !== 0 || sales.length ? <p className="booked">Booked on sales: <Signed value={booked} /> <span className="muted">· {sales.length} sale{sales.length === 1 ? '' : 's'}, counted as income</span></p> : null}
    {sold.length > 0 && <div className="sold-list"><h3 className="sub-title">Sold</h3>{sold.map(h => {
      const pnl = trades.filter(x => x.holdingId === h.id && x.side === 'sell').reduce((n, x) => n + tradePnl(x), 0)
      return <div className="row" key={h.id}><button className="row-main" onClick={() => onOpen(h)} aria-label={`Open ${h.symbol}`}><span className="row-text"><b>{h.name}</b><small>{h.symbol} · all sold</small></span><span className="fund-figs"><small><Signed value={pnl} /></small></span><ChevronRight size={17} className="row-chevron" /></button></div>
    })}</div>}
    {held.length > 0 && <p className="hint">Value = quantity × latest closing price on {held.some(x => x.h.exchange === 'BSE') ? 'NSE or BSE' : 'NSE'}, updated every evening. Tap one to buy more, sell or fix its numbers.</p>}
  </div>
}

function OtherList({ others, onAdd, onOpen }: { others: OtherAsset[]; onAdd: () => void; onOpen: (o: OtherAsset) => void }) {
  const fmt = useFmt()
  if (!others.length) return <EmptyState icon={<Landmark size={22} />} title="Anything else you hold" copy="Fixed deposits, PPF, gold, NPS, a loan you gave: add each with its current value. They count in your net worth." action="Add an investment" onAction={onAdd} />
  return <div className="market">
    <div className="market-head"><p className="nav-status">Values you enter yourself.</p><button className="btn soft small" onClick={onAdd}><Plus size={16} />Add</button></div>
    <div className="fund-list">{[...others].sort((a, b) => b.value - a.value).map(o => <div className="row" key={o.id}><button className="row-main" onClick={() => onOpen(o)} aria-label={`Edit ${o.name}`}>
      <span className="row-icon in"><Wallet size={17} /></span><span className="row-text"><b>{o.name}</b>{o.note && <small>{o.note}</small>}</span><span className="money">{fmt(o.value)}</span><ChevronRight size={17} className="row-chevron" />
    </button></div>)}</div>
    <p className="hint">Don’t include your mutual funds, stocks or ETFs here; they’re counted on their own.</p>
  </div>
}

/** Add a stock or ETF (search, then quantity and average price), or open one to edit, buy more or sell. */
export function HoldingSheet({ type, initial, holdings, trades, methods, onSave, onDelete, onTrade, onOpenTrade, onClose }: {
  type: HoldingType; initial?: Holding; holdings: Holding[]; trades: Trade[]; methods: string[]
  onSave: (h: Holding, purchase?: { method: string; date: string; price: string }) => Promise<void>; onDelete: (id: string, mode: 'keep-history' | 'delete-history') => Promise<void>
  onTrade: (h: Holding, side: Trade['side']) => void; onOpenTrade: (t: Trade) => void; onClose: () => void
}) {
  const fmt = useFmt()
  const fromHolding = (h: Holding): StockListing => ({ type: h.type, exchange: h.exchange, symbol: h.symbol, isin: h.isin, name: h.name, price: h.price, prevPrice: h.prevPrice ?? '', date: h.priceDate, tracks: '', turnover: 0 })
  const [picked, setPicked] = useState<StockListing | null>(initial ? fromHolding(initial) : null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<StockIndex | null>(() => cachedStockIndex()?.index ?? null)
  const [loadErr, setLoadErr] = useState('')
  const startAvg = initial ? averagePrice(initial.invested, initial.qty) : null
  const [qty, setQty] = useState(initial && initial.qty !== '0' ? initial.qty : '')
  const [avg, setAvg] = useState(startAvg !== null ? rupeesInput(startAvg) : '')
  const [paidFrom, setPaidFrom] = useState(DONT)
  const [date, setDate] = useState(todayISO())
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const deferred = useDeferredValue(query)

  useEffect(() => {
    let live = true
    getStockIndex().then(r => { if (live) setIndex(r.index) }).catch(e => { if (live) setLoadErr(e instanceof Error ? e.message : 'The stock list didn’t load.') })
    return () => { live = false }
  }, [])
  const heldKeys = useMemo(() => new Set(holdings.filter(h => h.id !== initial?.id).map(listingKey)), [holdings, initial])
  const results = useMemo(() => index ? searchStocks(index, deferred, type, 40) : [], [index, deferred, type])
  const current = picked ? (() => { const live = index?.byKey.get(listingKey(picked)); return live && live.date >= picked.date ? live : picked })() : null
  const history = useMemo(() => initial ? trades.filter(t => t.holdingId === initial.id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)) : [], [trades, initial])

  const cq = cleanQty(qty), ca = cleanPrice(avg)
  const untouched = initial && initial.qty !== '0' && qty === initial.qty && startAvg !== null && avg === rupeesInput(startAvg)
  const invested = untouched ? initial!.invested : cq && ca ? qtyValue(cq, ca) : null
  const value = current && cq ? qtyValue(cq, current.price) : null
  const label = typeLabel(type), noun = type === 'etf' ? 'units' : 'shares'

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!current) { setErr(`Pick ${type === 'etf' ? 'an ETF' : 'a stock'} first.`); return }
    if (!cq) { setErr(`Enter how many ${noun} you hold, e.g. 25.`); return }
    if (!ca && !untouched) { setErr('Enter your average buy price per share, as Dhan shows it.'); return }
    if (heldKeys.has(listingKey(current))) { setErr(`You’ve already added ${current.symbol}. Open it to buy more.`); return }
    const h: Holding = {
      id: initial?.id ?? newId(), type: current.type, exchange: current.exchange, symbol: current.symbol, isin: current.isin, name: current.name,
      qty: cq, invested: invested!, price: current.price, priceDate: current.date, prevPrice: current.prevPrice || undefined, createdAt: initial?.createdAt ?? new Date().toISOString(), updatedAt: new Date().toISOString()
    }
    if (initial && initial.priceDate > current.date) { h.price = initial.price; h.priceDate = initial.priceDate; h.prevPrice = initial.prevPrice }
    setSaving(true); setErr('')
    try { await onSave(h, !initial && paidFrom !== DONT && ca ? { method: paidFrom, date, price: ca } : undefined) } catch (x) { setErr(x instanceof Error ? x.message : 'Couldn’t save.') } finally { setSaving(false) }
  }

  if (!picked) return <Sheet title={`Add ${type === 'etf' ? 'an ETF' : 'a stock'}`} onClose={onClose}>
    <div className="fund-search">
      <label className="search"><Search size={18} /><input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={type === 'etf' ? 'ETF name, symbol or what it tracks' : 'Company name or symbol'} aria-label={`Search ${type === 'etf' ? 'ETFs' : 'stocks'}`} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" />{query && <button type="button" className="clear-x" onClick={() => setQuery('')} aria-label="Clear search"><X size={16} /></button>}</label>
      {!index && !loadErr && <p className="hint">Loading NSE and BSE prices… (first time only)</p>}
      {loadErr && <div className="form-error" role="alert">{loadErr} <button type="button" className="link inline" onClick={() => { setLoadErr(''); getStockIndex(true).then(r => setIndex(r.index)).catch(x => setLoadErr(x instanceof Error ? x.message : 'The stock list didn’t load.')) }}>Try again</button></div>}
      {index && !query.trim() && <p className="hint">{type === 'etf' ? 'Type the ETF symbol (“niftybees”), its name, or what it tracks (“gold”, “nifty 50”).' : 'Type the symbol (“reliance”), part of the name (“tata cons”) or initials (“hul”, “tcs”).'}</p>}
      {index && query.trim() !== '' && results.length === 0 && <p className="hint">Nothing matches “{query.trim()}”. Try the symbol or fewer letters.</p>}
      <ul className="fund-results">{results.map(r => {
        const added = heldKeys.has(listingKey(r))
        return <li key={listingKey(r)}><button type="button" disabled={added} onClick={() => { setPicked(r); setErr('') }}>
          <span className="row-text"><b>{r.name}</b><small>{r.symbol} · {r.exchange}{r.tracks && r.type === 'etf' ? ` · tracks ${r.tracks}` : ''}</small><small>{priceText(r.price)} · close on {shortDate(r.date)}</small></span>
          {added ? <span className="tag">Added</span> : <ChevronRight size={17} className="row-chevron" />}
        </button></li>
      })}</ul>
    </div>
  </Sheet>

  const soldOut = initial?.qty === '0'
  const footer = confirmDelete
    ? <div className="confirm-foot"><span className="foot-note">Remove {initial!.symbol}?{history.length ? ' Its purchases and sales:' : ''}</span>
      <div className="foot-row"><button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)}>Cancel</button>
        {history.length ? <><button type="button" className="btn soft" onClick={() => void onDelete(initial!.id, 'keep-history')}>Keep them</button><button type="button" className="btn danger" onClick={() => void onDelete(initial!.id, 'delete-history')}>Undo them too</button></>
          : <button type="button" className="btn danger" onClick={() => void onDelete(initial!.id, 'keep-history')}><Trash2 size={16} />Remove</button>}</div></div>
    : <>{initial && <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}><Trash2 size={16} />Remove</button>}{!soldOut && <button type="submit" form="holding-form" className="btn primary grow" disabled={saving}><Check size={17} />{initial ? 'Save changes' : `Add ${label.toLowerCase()}`}</button>}</>

  return <Sheet title={initial ? initial.symbol : `Add ${type === 'etf' ? 'an ETF' : 'a stock'}`} onClose={onClose} footer={footer}>
    <form id="holding-form" className="form" onSubmit={submit} noValidate>
      <div className="picked-fund">
        <span className="row-text"><b>{current!.name}</b><small>{current!.symbol} · {current!.exchange} · {label}</small><small>{priceText(current!.price)} · close on {shortDate(current!.date)}</small></span>
        {!initial && <button type="button" className="link" onClick={() => { setPicked(null); setQuery('') }}>Change</button>}
      </div>
      {initial && <div className="trade-actions">
        <button type="button" className="btn soft grow" onClick={() => onTrade(initial, 'buy')}><ShoppingCart size={17} />{soldOut ? 'Buy again' : 'Buy more'}</button>
        {!soldOut && <button type="button" className="btn soft grow" onClick={() => onTrade(initial, 'sell')}><ArrowDownLeft size={17} />Sell</button>}
      </div>}
      {!soldOut && <>
        {initial && <h3 className="sub-title">Fix the numbers</h3>}
        <div className="two">
          <label><span className="label">Quantity held</span><input autoFocus={!initial} inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} placeholder="e.g. 25" /></label>
          <AmountInput label="Average buy price" value={avg} onChange={setAvg} placeholder="e.g. 1000" />
        </div>
        <p className="hint">{initial ? 'Use this only to match Dhan (a split, bonus or missed trade). It doesn’t move your cash. To record a trade, use Buy more or Sell.' : 'Copy both exactly as Dhan shows them.'}</p>
        {!initial && <fieldset><legend className="label">Paid from</legend>
          <div className="chips wrap"><Chip selected={paidFrom === DONT} onClick={() => setPaidFrom(DONT)}>Don’t deduct</Chip>{methods.map(m => <Chip key={m} selected={paidFrom === m} onClick={() => setPaidFrom(m)}>{m}</Chip>)}</div>
          <p className="hint">{paidFrom === DONT ? 'For shares you already own: your cash stays the same.' : 'A new purchase: the amount comes out of your cash. It isn’t counted as spending.'}</p>
          {paidFrom !== DONT && <label className="mt"><span className="label">Bought on</span><input type="date" value={date} max={todayISO()} onChange={e => setDate(e.target.value)} /></label>}
        </fieldset>}
        {value !== null && <div className="fund-preview">
          <div><span>Current value</span><b>{fmt(value)}</b></div>
          {invested !== null && <div><span>Invested</span><b>{fmt(invested)}</b></div>}
          {invested !== null && <div><span>Returns</span><b><Signed value={value - invested} /></b>{invested > 0 && <small>{pct(value - invested, invested)}</small>}</div>}
        </div>}
      </>}
      {history.length > 0 && <div><h3 className="sub-title">Purchases and sales</h3>{history.map(t => <TradeRow key={t.id} trade={t} onOpen={onOpenTrade} compact />)}</div>}
      <Err text={err} />
    </form>
  </Sheet>
}

/** Record a purchase or sale, or change or remove one you recorded. */
export function TradeSheet({ holding, trade, side: startSide, methods, onSave, onDelete, onClose }: {
  holding?: Holding; trade?: Trade; side?: Trade['side']; methods: string[]
  onSave: (input: { side: Trade['side']; date: string; qty: string; price: string; charges: number; method: string | null }) => Promise<void>; onDelete?: () => Promise<void>; onClose: () => void
}) {
  const fmt = useFmt()
  const side = trade?.side ?? startSide ?? 'buy'
  const [date, setDate] = useState(trade?.date ?? todayISO())
  const [qty, setQty] = useState(trade?.qty ?? '')
  const [price, setPrice] = useState(trade?.price ?? (holding ? tidyNav(holding.price) : ''))
  const [charges, setCharges] = useState(trade && trade.charges ? rupeesInput(trade.charges) : '')
  const [method, setMethod] = useState<string>(trade ? (trade.method ?? DONT) : side === 'sell' ? (methods.find(m => /bank/i.test(m)) ?? methods[0] ?? '') : DONT)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const symbol = holding?.symbol ?? trade?.symbol ?? ''
  const noun = holding?.type === 'etf' ? 'units' : 'shares'

  // The holding as it was before this trade, so an edit is judged against the right numbers.
  const base = useMemo(() => {
    if (!holding) return null
    if (!trade) return { qty: holding.qty, invested: holding.invested }
    if (trade.side === 'sell') return { qty: addQty(holding.qty, trade.qty) ?? holding.qty, invested: holding.invested + (trade.cost ?? 0) }
    const q = addQty(holding.qty, trade.qty, -1)
    return q === null ? null : { qty: q, invested: q === '0' ? 0 : Math.max(0, holding.invested - trade.amount) }
  }, [holding, trade])
  const cq = cleanQty(qty), cp = cleanPrice(price), ch = rupeesText(charges)
  const total = cq && cp && ch !== null ? tradeTotal(side, cq, cp, ch) : null
  const tooMany = side === 'sell' && base && cq ? compareQty(cq, base.qty) > 0 : false
  const cost = side === 'sell' && cq && !tooMany ? (trade && trade.qty === cq ? trade.cost ?? 0 : base ? saleCost(base.invested, base.qty, cq) : trade?.cost ?? null) : null
  const after = base && cq && !tooMany ? addQty(base.qty, cq, side === 'buy' ? 1 : -1) : null
  const newAvg = side === 'buy' && base && after && total !== null ? averagePrice(base.invested + total, after) : null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!cq) { setErr(`Enter how many ${noun}, e.g. 10.`); return }
    if (!cp) { setErr('Enter the price per share.'); return }
    if (ch === null) { setErr('Enter charges in rupees, or leave them empty.'); return }
    if (tooMany) { setErr(`You hold ${base!.qty} ${symbol}. You can’t sell more than that.`); return }
    if (side === 'sell' && (method === DONT || !method)) { setErr('Pick where the money from the sale went.'); return }
    setSaving(true); setErr('')
    try { await onSave({ side, date, qty: cq, price: cp, charges: ch, method: method === DONT ? null : method }) } catch (x) { setErr(x instanceof Error ? x.message : 'Couldn’t save.') } finally { setSaving(false) }
  }
  const title = trade ? `${side === 'buy' ? 'Purchase' : 'Sale'} · ${symbol}` : `${side === 'buy' ? 'Buy' : 'Sell'} ${symbol}`
  const footer = confirmDelete
    ? <><span className="foot-note">Remove this {side === 'buy' ? 'purchase' : 'sale'}? {side === 'buy' ? 'The shares come off the holding' : 'The shares go back to the holding'} and your cash{side === 'sell' ? ' and income' : ''} go back.</span><button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)}>Keep</button><button type="button" className="btn danger" onClick={() => void onDelete?.()}><Trash2 size={16} />Remove</button></>
    : <>{trade && onDelete && <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}><Trash2 size={16} />Remove</button>}<button type="submit" form="trade-form" className="btn primary grow" disabled={saving}><Check size={17} />{trade ? 'Save changes' : side === 'buy' ? 'Record purchase' : 'Record sale'}</button></>

  return <Sheet title={title} onClose={onClose} footer={footer}>
    <form id="trade-form" className="form" onSubmit={submit} noValidate>
      {holding && base && <p className="hint lead">You hold {qtyText(base.qty)} {noun}{averagePrice(base.invested, base.qty) !== null && <> at an average of {fmt(averagePrice(base.invested, base.qty)!)}</>}. Latest close {priceText(holding.price)}.</p>}
      <div className="two">
        <label><span className="label">{side === 'buy' ? 'Quantity bought' : 'Quantity sold'}</span><input autoFocus={!trade} inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} placeholder="e.g. 10" /></label>
        <AmountInput label="Price per share" value={price} onChange={setPrice} placeholder="e.g. 1250" />
      </div>
      {side === 'sell' && base && !trade && <button type="button" className="link" onClick={() => setQty(base.qty)}>Sell all {qtyText(base.qty)}</button>}
      <div className="two">
        <AmountInput label="Charges (optional)" value={charges} onChange={setCharges} placeholder="0" />
        <label><span className="label">{side === 'buy' ? 'Bought on' : 'Sold on'}</span><input type="date" value={date} max={todayISO()} onChange={e => setDate(e.target.value)} /></label>
      </div>
      <p className="hint">Charges are brokerage and taxes from your contract note: {side === 'buy' ? 'added to what you paid' : 'taken off what you receive'}.</p>
      <fieldset><legend className="label">{side === 'buy' ? 'Paid from' : 'Money went to'}</legend>
        <div className="chips wrap">{side === 'buy' && <Chip selected={method === DONT} onClick={() => setMethod(DONT)}>Don’t deduct</Chip>}{methods.map(m => <Chip key={m} selected={method === m} onClick={() => setMethod(m)}>{m}</Chip>)}</div>
        <p className="hint">{side === 'buy' ? (method === DONT ? 'Your cash stays the same.' : 'Comes out of your cash. Not counted as spending.') : 'The whole amount lands in your cash. Only the profit (or loss) counts as income.'}</p>
      </fieldset>
      {total !== null && <div className="fund-preview">
        <div><span>{side === 'buy' ? 'You pay' : 'You receive'}</span><b>{fmt(total)}</b></div>
        {side === 'sell' && cost !== null && <><div><span>Cost of these {noun}</span><b>{fmt(cost)}</b><small>at your average price</small></div><div><span>{total - cost >= 0 ? 'Profit (income)' : 'Loss'}</span><b><Signed value={total - cost} /></b>{cost > 0 && <small>{pct(total - cost, cost)}</small>}</div></>}
        {after !== null && <div><span>{side === 'buy' ? 'You’ll hold' : 'Left after sale'}</span><b>{qtyText(after)}</b>{newAvg !== null && <small>new average {fmt(newAvg)}</small>}</div>}
      </div>}
      {tooMany && <p className="form-error" role="alert">You hold {qtyText(base!.qty)} {symbol}.</p>}
      <Err text={err} />
    </form>
  </Sheet>
}

/** One purchase or sale, for Activity and a holding's history. */
export function TradeRow({ trade: t, onOpen, compact = false }: { trade: Trade; onOpen: (t: Trade) => void; compact?: boolean }) {
  const fmt = useFmt()
  const buy = t.side === 'buy'
  return <div className="row">
    <button className="row-main" onClick={() => onOpen(t)} aria-label={`${buy ? 'Purchase' : 'Sale'} of ${t.symbol}`}>
      <span className={`row-icon ${buy ? 'group' : 'in'}`}>{buy ? <ArrowUpRight size={17} /> : <ArrowDownLeft size={17} />}</span>
      <span className="row-text"><b>{buy ? 'Bought' : 'Sold'} {qtyText(t.qty)} {compact ? '' : t.symbol} @ {priceText(t.price)}</b><small>{shortDate(t.date)} · {buy ? (t.method ?? 'cash not changed') : `to ${t.method}`}{!buy && <> · <Signed value={tradePnl(t)} /></>}</small></span>
      <span className="money">{buy ? (t.method ? '−' : '') : '+'}{fmt(t.amount)}</span>
    </button>
  </div>
}

/** Add or edit something you hold at a value you type. */
export function OtherSheet({ initial, onSave, onDelete, onClose }: { initial?: OtherAsset; onSave: (o: OtherAsset) => Promise<void>; onDelete?: (id: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [value, setValue] = useState(initial ? rupeesInput(initial.value) : '')
  const [note, setNote] = useState(initial?.note ?? '')
  const [err, setErr] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const v = rupeesText(value)
    if (!name.trim()) { setErr('Give it a name, e.g. Fixed deposit.'); return }
    if (v === null || value.trim() === '') { setErr('Enter its current value in rupees.'); return }
    try { await onSave({ id: initial?.id ?? newId(), name, value: v, note, createdAt: initial?.createdAt ?? new Date().toISOString() }) } catch (x) { setErr(x instanceof Error ? x.message : 'Couldn’t save.') }
  }
  const footer = confirmDelete
    ? <><span className="foot-note">Remove “{initial?.name}”?</span><button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)}>Keep</button><button type="button" className="btn danger" onClick={() => void onDelete?.(initial!.id)}><Trash2 size={16} />Remove</button></>
    : <>{initial && onDelete && <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}><Trash2 size={16} />Remove</button>}<button type="submit" form="other-form" className="btn primary grow"><Check size={17} />{initial ? 'Save changes' : 'Add'}</button></>
  return <Sheet title={initial ? 'Edit investment' : 'Add an investment'} onClose={onClose} footer={footer}>
    <form id="other-form" className="form" onSubmit={submit} noValidate>
      <label><span className="label">Name</span><input autoFocus={!initial} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Fixed deposit, PPF, Gold" /></label>
      {!initial && <div className="chips wrap">{['Fixed deposit', 'PPF', 'NPS', 'Gold', 'EPF', 'Bonds'].map(s => <Chip key={s} selected={name === s} onClick={() => setName(s)}>{s}</Chip>)}</div>}
      <AmountInput label="Current value" value={value} onChange={setValue} placeholder="e.g. 200000" />
      <label><span className="label">Note (optional)</span><input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. SBI, 7.1%, matures Mar 2028" /></label>
      <p className="hint">Update the value whenever it changes. It counts in your net worth.</p>
      <Err text={err} />
    </form>
  </Sheet>
}
