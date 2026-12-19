import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { EXPENSE_COLOR, FOLDED_COLOR, INCOME_COLOR, type CategoryTotal, type MonthPoint } from '../analytics'
import { useFmt } from '../ui'

function compact(paise: number) {
  const r = paise / 100
  if (Math.abs(r) >= 1e7) return `₹${(r / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`
  if (Math.abs(r) >= 1e5) return `₹${(r / 1e5).toFixed(1).replace(/\.0$/, '')}L`
  if (Math.abs(r) >= 1e3) return `₹${(r / 1e3).toFixed(0)}k`
  return `₹${Math.round(r)}`
}

/** Donut with a centred total. Categories past the colour palette fold into one grey slice. */
export function Donut({ items, color, label, total }: { items: CategoryTotal[]; color: (key: string) => string; label: string; total: number }) {
  const fmt = useFmt()
  const positive = items.filter(i => i.amount > 0)
  const coloured = positive.filter(i => color(i.key) !== FOLDED_COLOR)
  const folded = positive.filter(i => color(i.key) === FOLDED_COLOR).reduce((n, i) => n + i.amount, 0)
  const data = [...coloured.map(i => ({ key: i.key, name: i.name, amount: i.amount, fill: color(i.key) })), ...(folded ? [{ key: 'folded', name: 'Smaller categories', amount: folded, fill: FOLDED_COLOR }] : [])]
  return <div className="donut" role="img" aria-label={`${label}: ${fmt(total)} across ${items.length} categories`}>
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie data={data} dataKey="amount" nameKey="name" innerRadius="70%" outerRadius="100%" paddingAngle={data.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
          {data.map(d => <Cell key={d.key} fill={d.fill} />)}
        </Pie>
        <Tooltip formatter={v => fmt(Number(v))} contentStyle={tooltipStyle} />
      </PieChart>
    </ResponsiveContainer>
    <div className="donut-center"><small>{label}</small><b>{fmt(total)}</b></div>
  </div>
}

export const tooltipStyle = { borderRadius: 10, border: '1px solid #e3e8e2', boxShadow: '0 6px 20px rgba(29,41,36,.12)', fontSize: 13, padding: '8px 10px' }

/** Income and spending side by side for each month. Tapping a month narrows the filters to it. */
export function MonthlyBars({ data, onPick, selected }: { data: MonthPoint[]; onPick?: (month: string) => void; selected?: string[] }) {
  const fmt = useFmt()
  const chart = data.map(d => ({ ...d, inR: d.income, outR: d.expense }))
  return <div className="bars">
    <div className="legend"><span><i className="dot" style={{ background: INCOME_COLOR }} />Money in</span><span><i className="dot" style={{ background: EXPENSE_COLOR }} />Money out</span></div>
    <div className="bars-plot">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chart} barGap={2} barCategoryGap={data.length > 8 ? '18%' : '28%'} margin={{ top: 6, right: 0, left: 0, bottom: 0 }} onClick={state => { const m = (state as { activePayload?: { payload: MonthPoint }[] } | null)?.activePayload?.[0]?.payload.month; if (m && onPick) onPick(m) }}>
          <CartesianGrid vertical={false} stroke="#edf0eb" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#6d776f', fontSize: 11 }} interval="preserveStartEnd" minTickGap={4} />
          <YAxis axisLine={false} tickLine={false} width={44} tick={{ fill: '#6d776f', fontSize: 11 }} tickFormatter={compact} />
          <Tooltip cursor={{ fill: '#f1f5f0' }} contentStyle={tooltipStyle} formatter={(v, name) => [fmt(Number(v)), name === 'inR' ? 'Money in' : 'Money out']} labelFormatter={(_, p) => { const d = p?.[0]?.payload as MonthPoint | undefined; return d ? `${d.label} · net ${d.net >= 0 ? '+' : '−'}${fmt(Math.abs(d.net))}` : '' }} />
          <Bar dataKey="inR" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} style={{ cursor: onPick ? 'pointer' : 'default' }}>{chart.map(d => <Cell key={d.month} fill={INCOME_COLOR} fillOpacity={selected?.length && !selected.includes(d.month) ? 0.35 : 1} />)}</Bar>
          <Bar dataKey="outR" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} style={{ cursor: onPick ? 'pointer' : 'default' }}>{chart.map(d => <Cell key={d.month} fill={EXPENSE_COLOR} fillOpacity={selected?.length && !selected.includes(d.month) ? 0.35 : 1} />)}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  </div>
}
