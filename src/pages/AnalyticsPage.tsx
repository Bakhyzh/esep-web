import { OperationLink } from '../components/OperationLink'
import { tr, localize } from '../lib/i18n'
import { average, sumAmounts, toUnits } from '../lib/decimal'
import type { Decimal } from '../api/types'
import { useDataVersion } from '../lib/dataVersion'
import { useMemo, useState } from 'react'
import {
  Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { accountsApi, analyticsApi } from '../api/esep'
import type { Period } from '../api/types'
import { useToken } from '../auth/useAuth'
import { Alert } from '../components/Alert'
import { ChartTooltip } from '../components/ChartTooltip'
import { Field } from '../components/Field'
import { useThemeColors } from '../components/useThemeColors'
import { errorMessage } from '../lib/errors'
import { daysAgo, formatDateTime, formatDay, formatMoney, formatMonth, formatNumber } from '../lib/format'
import { useApi } from '../lib/useApi'

const PRESETS = [7, 30, 90]
const MOVING_WINDOW = 7

export function AnalyticsPage() {
  const token = useToken()
  const accounts = useApi(() => accountsApi.list(token), [token])
  const currencies = useMemo(
    () => [...new Set((accounts.data ?? []).map(a => a.currency))].sort(),
    [accounts.data])

  const [refreshVersion, setRefreshVersion] = useState(0)
  const [chosenCurrency, setCurrency] = useState('')
  const currency = chosenCurrency || (currencies.includes('KZT') ? 'KZT' : currencies[0]) || ''
  const [from, setFrom] = useState(daysAgo(29))
  const [to, setTo] = useState(daysAgo(0))
  const [period, setPeriod] = useState<Period>('DAY')
  const rangeInvalid = from > to

  if (accounts.loading && !accounts.data) {
    return <p className="spinner">{tr("Loading…")}</p>
  }
  if (accounts.error) {
    return <Alert kind="error">{errorMessage(accounts.error)}</Alert>
  }
  if (!currency) {
    return <div className="empty">{tr("Open an account to see analytics.")}</div>
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{tr("Analytics")}</h1>
          <p>{tr("Where your money went: outgoing transfers in one currency. Recent transfers may take a moment to appear.")}</p>
        </div>
        <button type="button" className="secondary" onClick={() => setRefreshVersion(n => n + 1)}>{tr("Refresh reports")}</button>
      </div>

      <section className="card">
        <div className="row" role="group" aria-label={tr("Report filters")}>
          <Field label={tr("Currency")}>
            <select value={currency} onChange={e => setCurrency(e.target.value)}>
              {currencies.map(c => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label={tr("From")} error={rangeInvalid ? tr("“From” is after “To”") : undefined}>
            <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} />
          </Field>
          <Field label={tr("To")}>
            <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} />
          </Field>
          <div className="presets" role="group" aria-label={tr("Quick ranges")}>
            {PRESETS.map(days => (
              <button key={days} type="button" className="secondary"
                      onClick={() => { setFrom(daysAgo(days - 1)); setTo(daysAgo(0)) }}>
                {days} {tr("days")}
              </button>
            ))}
          </div>
        </div>
      </section>

      {rangeInvalid ? <Alert kind="error">{tr("Choose a start date before the end date.")}</Alert> : (
        <Reports key={currency + refreshVersion} token={token} currency={currency} from={from} to={to} period={period} onPeriod={setPeriod} />
      )}
    </>
  )
}

interface ReportsProps {
  token: string
  currency: string
  from: string
  to: string
  period: Period
  onPeriod: (period: Period) => void
}

function Reports({ token, currency, from, to, period, onPeriod }: ReportsProps) {
  const colors = useThemeColors()
  const { version } = useDataVersion()
  const query = { currency, from, to }
  const spending = useApi(s => analyticsApi.spending(token, query, period, s), [token, version, currency, from, to, period])
  const daily = useApi(s => analyticsApi.movingAverage(token, query, MOVING_WINDOW, s), [token, version, currency, from, to])
  const top = useApi(s => analyticsApi.top(token, query, 10, s), [token, version, currency, from, to])
  const monthly = useApi(s => analyticsApi.monthly(token, currency, 6, s), [token, version, currency])

  const interval = localize(`${MOVING_WINDOW}-day average`, `среднее за ${MOVING_WINDOW} дней`)
  const money = (value: Decimal) => formatMoney(value, currency)
  const total = sumAmounts((spending.data ?? []).map(p => p.total))
  const operations = (spending.data ?? []).reduce((sum, p) => sum + p.operations, 0)
  const axis = { tick: { fill: colors.muted, fontSize: 12 }, axisLine: false, tickLine: false } as const
  const periodLabel = (start: string) => period === 'MONTH' ? formatMonth(start.slice(0, 7)) : formatDay(start)

  return (
    <>
      <div className="stats">
        <Stat label={tr("Spent")} value={spending.data ? money(total) : '…'} />
        <Stat label={tr("Outgoing transfers")} value={spending.data ? String(operations) : '…'} />
        <Stat label={tr("Average transfer")} value={spending.data ? (operations ? money(average(total, operations)) : '—') : '…'} />
      </div>

      <section className="card" aria-labelledby="spending-title">
        <div className="card-head">
          <h2 id="spending-title">{localize('Spending by ' + period.toLowerCase(), { DAY: 'Расходы по дням', WEEK: 'Расходы по неделям', MONTH: 'Расходы по месяцам' }[period])} · {currency}</h2>
          <div className="presets" role="group" aria-label={tr("Group by")}>
            {(['DAY', 'WEEK', 'MONTH'] as Period[]).map(p => (
              <button key={p} type="button" className={p === period ? '' : 'secondary'} aria-pressed={p === period}
                      onClick={() => onPeriod(p)}>{localize(p[0] + p.slice(1).toLowerCase(), { DAY: 'День', WEEK: 'Неделя', MONTH: 'Месяц' }[p])}</button>
            ))}
          </div>
        </div>
        {spending.error ? <Alert kind="error">{errorMessage(spending.error)}</Alert>
          : !spending.data ? <p className="spinner">{tr("Loading…")}</p>
          : spending.data.length === 0 ? <div className="empty">{tr("No spending in this period.")}</div>
          : (
            <>
              <div className="chart">
                <ResponsiveContainer>
                  <BarChart data={spending.data.map(p => ({ ...p, plotTotal: Number(p.total) }))} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={colors.grid} />
                    <XAxis dataKey="periodStart" tickFormatter={periodLabel} {...axis} minTickGap={16} />
                    <YAxis tickFormatter={formatNumber} width={64} {...axis} />
                    <Tooltip cursor={{ fill: colors.grid, opacity: 0.6 }}
                             content={props => <ChartTooltip {...props} formatLabel={periodLabel} formatValue={money} />} />
                    <Bar dataKey="plotTotal" name={tr("Spent")} fill={colors.series1} radius={[4, 4, 0, 0]} maxBarSize={32}
                         isAnimationActive={colors.animate} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <details>
                <summary>{tr("Show as table")}</summary>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th scope="col">{tr("Period")}</th><th scope="col" className="num">{tr("Spent")}</th><th scope="col" className="num">{tr("Transfers")}</th></tr></thead>
                    <tbody>
                      {spending.data.map(p => (
                        <tr key={p.periodStart}><td>{periodLabel(p.periodStart)}</td><td className="num">{money(p.total)}</td><td className="num">{p.operations}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
      </section>

      <section className="card" aria-labelledby="daily-title">
        <div className="card-head">
          <h2 id="daily-title">{localize('Daily spending and ', 'Расходы по дням и ')}{interval} · {currency}</h2>
          <div className="legend" aria-hidden="true">
            <span><i className="swatch" style={{ background: colors.series1 }} />{tr("Daily total")}</span>
            <span><i className="swatch" style={{ background: colors.series2 }} />{interval}</span>
          </div>
        </div>
        {daily.error ? <Alert kind="error">{errorMessage(daily.error)}</Alert>
          : !daily.data ? <p className="spinner">{tr("Loading…")}</p>
          : (
            <div className="chart">
              <ResponsiveContainer>
                <ComposedChart data={daily.data.map(p => ({ ...p, plotTotal: Number(p.total), plotMean: Number(p.movingAverage) }))} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={colors.grid} />
                  <XAxis dataKey="day" tickFormatter={d => formatDay(d)} {...axis} minTickGap={24} />
                  <YAxis tickFormatter={formatNumber} width={64} {...axis} />
                  <Tooltip cursor={{ stroke: colors.muted, strokeDasharray: '3 3' }}
                           content={props => <ChartTooltip {...props} formatLabel={d => formatDay(d, true)} formatValue={money} />} />
                  <Bar dataKey="plotTotal" name={tr("Daily total")} fill={colors.series1} radius={[4, 4, 0, 0]} maxBarSize={20}
                       isAnimationActive={colors.animate} />
                  <Line dataKey="plotMean" name={interval} stroke={colors.series2}
                        strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: colors.surface, strokeWidth: 2 }} type="monotone"
                        isAnimationActive={colors.animate} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        <p className="muted">{tr("Days without transfers count as zero, so the average reflects calendar days.")}</p>
      </section>

      <div className="grid-2">
        <section className="card" aria-labelledby="top-title">
          <h2 id="top-title">{tr("Largest transfers")} · {currency}</h2>
          {top.error ? <Alert kind="error">{errorMessage(top.error)}</Alert>
            : !top.data ? <p className="spinner">{tr("Loading…")}</p>
            : top.data.length === 0 ? <div className="empty">{tr("No transfers in this period.")}</div>
            : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th scope="col">#</th><th scope="col">{localize('To', 'Получатель')}</th><th scope="col">{tr("Date")}</th><th scope="col" className="num">{tr("Amount")}</th></tr></thead>
                  <tbody>
                    {top.data.map(t => (
                      <tr className="operation-row" key={t.transactionId}>
                        <td>{t.rank}</td><td><OperationLink id={t.transactionId} currency={currency}>#{t.toAccountId}</OperationLink></td><td>{formatDateTime(t.createdAt)}</td>
                        <td className="num">{money(t.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </section>

        <section className="card" aria-labelledby="monthly-title">
          <h2 id="monthly-title">{tr("Month over month")} · {currency}</h2>
          {monthly.error ? <Alert kind="error">{errorMessage(monthly.error)}</Alert>
            : !monthly.data ? <p className="spinner">{tr("Loading…")}</p>
            : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th scope="col">{tr("Month")}</th><th scope="col" className="num">{tr("Spent")}</th><th scope="col" className="num">{tr("Change")}</th></tr></thead>
                  <tbody>
                    {monthly.data.map(m => (
                      <tr key={m.month}>
                        <td>{formatMonth(m.month)}</td>
                        <td className="num">{money(m.total)}</td>
                        <td className="num">
                          {m.changePercent === null ? <span className="muted">—</span>
                            : `${toUnits(m.changePercent) > 0n ? '+' : ''}${formatNumber(m.changePercent)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </section>
      </div>
    </>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  )
}
