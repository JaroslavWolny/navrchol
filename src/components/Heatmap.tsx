import { useState } from 'react'
import { scaleColor } from './chart'
import { Segmented } from './ui'
import { capital, daysFromToday, num, parseDay, signed, weekday } from '../lib/format'
import { dayKey, type DayOutlook, type StartOutlook } from '../lib/plan'

type Metric = 'gust' | 'apparent' | 'wet' | 'cloud'

interface MetricSpec {
  id: Metric
  label: string
  unit: string
  value: (o: StartOutlook) => number
  text: (v: number) => string
  /** Hodnoty na krajích stupnice; druhá je nejsytější. */
  scale: [number, number]
  note: string
}

const METRICS: MetricSpec[] = [
  {
    id: 'gust',
    label: 'Nárazy',
    unit: 'km/h',
    value: (o) => o.gust,
    text: (v) => String(Math.round(v)),
    scale: [20, 110],
    note: 'Nejsilnější čekaný náraz za celou túru.',
  },
  {
    id: 'apparent',
    label: 'Pocitově',
    unit: '°C',
    value: (o) => o.apparent,
    text: (v) => signed(Math.round(v)),
    scale: [15, -20],
    note: 'Nejnižší pocitová teplota za celou túru.',
  },
  {
    id: 'wet',
    label: 'Srážky',
    unit: 'mm',
    // Centimetr nového sněhu je zhruba 1,4 mm vody; sčítat jde jen stejné.
    value: (o) => o.rainMm + o.snowCm / 0.7,
    text: (v) => (v < 0.05 ? '0' : num(v, v < 10 ? 1 : 0)),
    scale: [0, 12],
    note: 'Déšť a sníh dohromady za celou túru, přepočteno na vodu.',
  },
  {
    id: 'cloud',
    label: 'Mraky',
    unit: '%',
    value: (o) => o.top.hour.cloudCover,
    text: (v) => String(Math.round(v)),
    scale: [0, 100],
    note: 'Oblačnost v hodinu, kdy budeš nahoře.',
  },
]

/** Mapa startů: řádek = den, sloupec = hodina startu, v políčku přímo hodnota. */
export function Heatmap({ week, picked, onPick }: { week: DayOutlook[]; picked: Date; onPick: (start: Date) => void }) {
  const [metric, setMetric] = useState<Metric>('gust')
  const spec = METRICS.find((m) => m.id === metric)!

  const used = [...new Set(week.flatMap((d) => d.starts.flatMap((s, h) => (s ? [h] : []))))]
  if (used.length === 0) return null
  const from = Math.min(...used)
  // V létě je světlo šestnáct hodin a do políčka se číslo nevejde — bere se každá druhá.
  const every = Math.max(...used) - from > 9 ? 2 : 1
  const cols = Array.from({ length: Math.floor((Math.max(...used) - from) / every) + 1 }, (_, i) => from + i * every)
  const [low, high] = spec.scale

  return (
    <>
      <Segmented label="Co ukázat" value={metric} options={METRICS.map((m) => ({ id: m.id, label: m.label }))} onChange={setMetric} />
      <div className="heat" style={{ gridTemplateColumns: `46px repeat(${cols.length}, minmax(0, 1fr))` }} role="grid" aria-label={`${spec.label} podle dne a hodiny startu`}>
        <span />
        {cols.map((h) => (
          <span key={h} className="heat-hd">
            {h}
          </span>
        ))}
        {week
          .filter((d) => d.starts.some(Boolean))
          .map((d) => {
            const date = parseDay(d.date)
            const rel = daysFromToday(date)
            return [
              <span key={d.date} className="heat-day">
                {rel === 0 ? 'Dnes' : rel === 1 ? 'Zítra' : `${capital(weekday(date))} ${date.getDate()}.`}
              </span>,
              ...cols.map((h) => {
                const s = d.starts[h]
                if (!s) return <span key={`${d.date}-${h}`} className="heat-cell" data-empty="true" />
                const v = spec.value(s)
                return (
                  <button
                    key={`${d.date}-${h}`}
                    className="heat-cell"
                    data-dark={s.dark}
                    data-picked={dayKey(picked) === d.date && picked.getHours() === h}
                    style={scaleColor((v - low) / (high - low))}
                    onClick={() => onPick(s.start)}
                    aria-label={`${capital(weekday(date))} ${date.getDate()}. v ${h}:00, ${spec.label.toLowerCase()} ${spec.text(v)} ${spec.unit}${s.dark ? ', návrat po tmě' : ''}`}
                  >
                    {spec.text(v)}
                  </button>
                )
              }),
            ]
          })}
      </div>
      <div className="legend">
        <span>
          <i className="ramp" />
          {signed(low)} až {signed(high)} {spec.unit}
        </span>
        <span className="end">
          <i className="line" style={{ background: 'var(--ink)' }} />
          návrat po tmě
        </span>
      </div>
      <p className="t-cap faint" style={{ marginTop: 10 }}>
        {spec.note}
      </p>
    </>
  )
}
