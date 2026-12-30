import { useEffect, useRef, useState } from 'react'
import { Icon, weatherColor, type IconName } from './Icon'
import { PX } from './Meteogram'
import { dayShort, deg } from '../lib/format'
import type { ModelSeries, ModelSet } from '../lib/models'

const AXIS_W = 86
const DAY_Y = 12
const TEMP_TOP = 28
const TEMP_BOTTOM = 128
const RAIN_TOP = 156
const RAIN_BOTTOM = 196
const TIME_Y = 211
const ROWS_TOP = 224
const ROW_H = 38
const STRIP_H = 32

/** Ikona šestihodinového bloku: kolik v něm spadne a jak je zataženo. */
function iconOf(m: ModelSeries, i: number): IconName | null {
  const part = (xs: Array<number | null>) => xs.slice(i, i + 6).filter((v): v is number => v !== null)
  const cloud = part(m.cloudCover)
  if (cloud.length < 3) return null
  const mm = part(m.precipitation).reduce((a, b) => a + b, 0)
  if (mm >= 0.5) return part(m.snowfall).reduce((a, b) => a + b, 0) > 0.2 ? 'snow' : 'rain'
  const mean = cloud.reduce((a, b) => a + b, 0) / cloud.length
  return mean >= 75 ? 'cloud' : mean >= 25 ? 'cloudSun' : 'sun'
}

/**
 * Dvanáct modelů vedle sebe pro vrchol. Barva na model by byla dvanáct barev, které
 * nikdo nerozliší: všechny čáry jsou proto šedé, průměr černý a jeden model jde
 * ťuknutím zvýraznit.
 */
export function ModelsChart({ set, focus }: { set: ModelSet; focus: Date }) {
  const [active, setActive] = useState<string | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const { time, series } = set
  const W = time.length * PX
  const HEIGHT = ROWS_TOP + series.length * ROW_H
  const x = (i: number) => i * PX + PX / 2
  const t0 = new Date(time[0]).getTime()
  const focusX = ((focus.getTime() - t0) / 3_600_000) * PX

  useEffect(() => {
    scroll.current?.scrollTo({ left: Math.max(0, focusX - 50) })
  }, [focusX])

  const all = series.flatMap((s) => s.temperature.filter((v): v is number => v !== null))
  const lo = Math.floor(Math.min(...all)) - 1
  const hi = Math.ceil(Math.max(...all)) + 1
  const ty = (v: number) => TEMP_BOTTOM - ((v - lo) / (hi - lo)) * (TEMP_BOTTOM - TEMP_TOP)
  const step = [2, 5, 10].find((s) => (hi - lo) / s <= 5) ?? 10
  const ticks: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v)

  const line = (ys: Array<number | null>) => {
    let pen = false
    return ys
      .map((v, i) => {
        if (v === null) {
          pen = false
          return ''
        }
        const d = `${pen ? 'L' : 'M'}${x(i)} ${ty(v).toFixed(1)}`
        pen = true
        return d
      })
      .join('')
  }
  const mean = time.map((_, i) => {
    const vs = series.map((s) => s.temperature[i]).filter((v): v is number => v != null)
    return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null
  })

  // Srážky: jak vysoko sahá aspoň jeden model, polovina a skoro všechny.
  const rains = time.map((_, i) =>
    series
      .map((s) => s.precipitation[i])
      .filter((v): v is number => v != null)
      .sort((a, b) => b - a),
  )
  const reach = (vs: number[], share: number) => (vs.length ? vs[Math.max(0, Math.ceil(vs.length * share) - 1)] : 0)
  const rMax = Math.max(2, Math.ceil(Math.max(...rains.map((r) => r[0] ?? 0))))
  const ry = (v: number) => (Math.min(v, rMax) / rMax) * (RAIN_BOTTOM - RAIN_TOP)

  const chosen = series.find((s) => s.id === active)
  const midnights = time.flatMap((t, i) => (t.endsWith('T00:00') ? [i] : []))

  return (
    <div>
      <div className="meteo">
        <div className="meteo-axis" style={{ width: AXIS_W, position: 'relative', height: HEIGHT }}>
          <svg className="chart" width={AXIS_W} height={ROWS_TOP} aria-hidden="true">
            <text x={0} y={TEMP_TOP + 4} className="axis">
              teplota
            </text>
            <text x={0} y={RAIN_TOP + 7} className="axis">
              mm/h
            </text>
            {ticks.map((v) => (
              <text key={v} x={AXIS_W - 6} y={ty(v) + 4} textAnchor="end" className="axis">
                {deg(v)}
              </text>
            ))}
            <text x={AXIS_W - 6} y={RAIN_TOP + 7} textAnchor="end" className="axis">
              {rMax}
            </text>
          </svg>
          {series.map((s, k) => (
            <button
              key={s.id}
              className="model"
              style={{ top: ROWS_TOP + k * ROW_H, height: ROW_H }}
              aria-pressed={active === s.id}
              onClick={() => setActive(active === s.id ? null : s.id)}
            >
              <b>{s.name}</b>
              <span>{s.note}</span>
            </button>
          ))}
        </div>
        <div className="meteo-scroll" ref={scroll}>
          <svg className="chart" width={W} height={HEIGHT} viewBox={`0 0 ${W} ${HEIGHT}`} role="img" aria-label="Teplota, srážky a oblačnost podle jednotlivých modelů">
            {midnights.map((i) => (
              <g key={i}>
                <line x1={i * PX} x2={i * PX} y1={0} y2={HEIGHT} stroke="var(--line-2)" />
                <text x={(i + 12) * PX} y={DAY_Y} textAnchor="middle" className="val">
                  {dayShort(new Date(time[i])).toUpperCase()}
                </text>
              </g>
            ))}
            {ticks.map((v) => (
              <line key={v} x1={0} x2={W} y1={ty(v)} y2={ty(v)} className="grid" />
            ))}
            {lo < 0 && hi > 0 && <line x1={0} x2={W} y1={ty(0)} y2={ty(0)} stroke="var(--rain)" strokeDasharray="3 3" />}
            {series.map((s) => (
              <path key={s.id} d={line(s.temperature)} fill="none" stroke="var(--ink-3)" strokeWidth="1" opacity="0.45" />
            ))}
            <path d={line(mean)} fill="none" stroke="var(--ink)" strokeWidth="2.5" />
            {chosen && <path d={line(chosen.temperature)} fill="none" stroke="var(--rain)" strokeWidth="2.5" />}

            {rains.map((r, i) =>
              (r[0] ?? 0) < 0.1 ? null : (
                <g key={i}>
                  {(
                    [
                      [r[0], '#c9d5f8'],
                      [reach(r, 0.5), '#7f9bea'],
                      [reach(r, 0.8), '#1b3fa8'],
                    ] as const
                  ).map(([v, fill]) => (
                    <rect key={fill} x={i * PX + 0.5} y={RAIN_BOTTOM - ry(v)} width={PX - 1} height={ry(v)} fill={fill} />
                  ))}
                </g>
              ),
            )}
            <line x1={0} x2={W} y1={RAIN_BOTTOM} y2={RAIN_BOTTOM} className="grid" />
            {time.map((t, i) => {
              const h = Number(t.slice(11, 13))
              return h % 6 === 0 && h !== 0 ? (
                <text key={t} x={x(i)} y={TIME_Y} textAnchor="middle" className="axis">
                  {h}
                </text>
              ) : null
            })}

            {series.map((s, k) =>
              time.map((t, i) => {
                if (Number(t.slice(11, 13)) % 6 !== 0) return null
                const icon = iconOf(s, i)
                if (!icon) return null
                const y = ROWS_TOP + k * ROW_H + (ROW_H - STRIP_H) / 2
                return (
                  <g key={`${s.id}${t}`}>
                    <rect x={i * PX + 0.5} y={y} width={6 * PX - 1} height={STRIP_H} rx="5" fill={active === s.id ? 'var(--rain-tint)' : 'var(--sunk)'} />
                    <g transform={`translate(${i * PX + 3} ${y + 7})`}>
                      <Icon name={icon} size={18} stroke={2} color={weatherColor(icon)} />
                    </g>
                  </g>
                )
              }),
            )}
            <line x1={focusX} x2={focusX} y1={DAY_Y + 5} y2={HEIGHT} stroke="var(--ink)" strokeDasharray="2 3" />
          </svg>
        </div>
      </div>
      <div className="legend">
        <span>
          <i className="line" style={{ background: 'var(--ink)' }} />
          průměr
        </span>
        <span>
          <i className="line" style={{ background: chosen ? 'var(--rain)' : 'var(--ink-3)', opacity: chosen ? 1 : 0.5 }} />
          {chosen ? `${chosen.name} ${chosen.note}` : 'jeden model'}
        </span>
        <span>
          <i style={{ background: '#c9d5f8' }} />
          srážky aspoň v 1 modelu
        </span>
        <span>
          <i style={{ background: '#7f9bea' }} />v polovině
        </span>
        <span>
          <i style={{ background: '#1b3fa8' }} />
          ve čtyřech z pěti
        </span>
      </div>
    </div>
  )
}
