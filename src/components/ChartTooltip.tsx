import type { Decimal } from '../api/types'

interface Item {
  name?: string | number
  dataKey?: unknown
  payload?: { total?: Decimal; movingAverage?: Decimal }
  color?: string
}

interface ChartTooltipProps {
  active?: boolean
  label?: string | number
  payload?: readonly Item[]
  formatLabel: (label: string) => string
  formatValue: (value: Decimal) => string
}

/** Values in text colors; the colored swatch alone carries series identity. */
export function ChartTooltip({ active, label, payload, formatLabel, formatValue }: ChartTooltipProps) {
  if (!active || !payload?.length) {
    return null
  }
  return (
    <div className="chart-tooltip">
      <div className="muted">{formatLabel(String(label))}</div>
      {payload.map(item => {
        const exact = item.dataKey === 'plotMean' ? item.payload?.movingAverage : item.payload?.total
        if (exact === undefined) return null
        return (
          <div key={String(item.name)} className="row-item">
            <span className="swatch" style={{ background: item.color }} />
            <span>{item.name}: <strong>{formatValue(exact)}</strong></span>
          </div>
        )
      })}
    </div>
  )
}
