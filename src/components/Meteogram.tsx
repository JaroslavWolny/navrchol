import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Icon, weatherColor, weatherIcon } from './Icon'
import { ceilingOf, cloudImage, tempColor } from './chart'
import { capital, clock, dayShort, deg, num, temp } from '../lib/format'
import { coverAt } from '../lib/clouds'
import type { DayInfo, HourPoint } from '../lib/types'

/** Pixelů na hodinu: na telefon se vejdou zhruba tři dny, zbytek se odroluje. */
export const PX = 4
const AXIS_W = 34

const DAY_Y = 12
const ICON_Y = 20
const TEMP_TOP = 56
const TEMP_BOTTOM = 112
const CLOUD_TOP = 134
const CLOUD_BOTTOM = 284
const RAIN_TOP = 308
const RAIN_BOTTOM = 338
const WIND_TOP = 378
const WIND_BOTTOM = 434
const ARROW_Y = 448
const TIME_Y = 468
const HEIGHT = 472

/** Pod desetinu milimetru to není déšť, jen šum kvantilu. */
const WET = 0.1

/**
 * Meteogram vrcholu na celý výhled: teplota, oblačnost po výškách s čarou vrcholu,
 * srážky a vítr se směrem. Hodnoty jsou tytéž co v tabulce hodin — vítr dorovnaný
 * na hřeben, světlejší část je horší varianta z ansámblu.
 */
export function Meteogram({
  hours,
  days,
  elevation,
  ground,
  hike,
}: {
  hours: HourPoint[]
  days: DayInfo[]
  /** Výška vrcholu a nejnižšího místa trasy. */
  elevation: number
  ground: number
  hike: { start: Date; end: Date }
}) {
  const id = useId().replace(/:/g, '')
  const scroll = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<number | null>(null)

  const midnight = new Date()
  midnight.setHours(0, 0, 0, 0)
  const t0 = midnight.getTime()
  const series = useMemo(() => hours.filter((h) => new Date(h.time).getTime() >= t0), [hours, t0])

  const W = series.length * PX
  const x = (i: number) => i * PX + PX / 2
  const xAt = (ms: number) => ((ms - t0) / 3_600_000) * PX + PX / 2

  const floor = Math.max(0, ground - 300)
  const ceiling = ceilingOf(elevation)
  const altY = (m: number) => CLOUD_BOTTOM - ((m - floor) / (ceiling - floor)) * (CLOUD_BOTTOM - CLOUD_TOP)
  const clouds = useMemo(
    () =>
      cloudImage(
        series,
        W,
        CLOUD_BOTTOM - CLOUD_TOP,
        (px) => (px - PX / 2) / PX,
        (py) => ceiling - (py / (CLOUD_BOTTOM - CLOUD_TOP)) * (ceiling - floor),
      ),
    [series, W, ceiling, floor],
  )

  // Otevře se na dni, který je vybraný, ne vždycky na dnešku.
  const hikeX = xAt(hike.start.getTime())
  useEffect(() => {
    scroll.current?.scrollTo({ left: Math.max(0, hikeX - 60) })
  }, [hikeX])

  if (series.length < 24) return <p className="t-foot faint">Předpověď pro vrchol je na meteogram moc krátká.</p>

  const line = (ys: number[]) => ys.map((y, i) => `${i ? 'L' : 'M'}${x(i)} ${y.toFixed(1)}`).join('')

  const temps = series.map((h) => h.temperature)
  const tLo = Math.floor(Math.min(...temps)) - 2
  const tHi = Math.ceil(Math.max(...temps)) + 1
  const ty = (v: number) => TEMP_BOTTOM - ((v - tLo) / (tHi - tLo)) * (TEMP_BOTTOM - TEMP_TOP)
  const tStep = [1, 2, 5, 10].find((s) => (tHi - tLo) / s <= 3) ?? 10
  const tTicks: number[] = []
  for (let v = Math.ceil(tLo / tStep) * tStep; v <= tHi; v += tStep) tTicks.push(v)
  const bands: number[] = []
  for (let v = Math.floor(tLo / 3) * 3; v < tHi; v += 3) bands.push(v)

  const altTicks: number[] = []
  const altStep = ceiling - floor > 4000 ? 1000 : 500
  for (let m = Math.ceil((floor + 60) / altStep) * altStep; m <= ceiling; m += altStep) altTicks.push(m)

  const rMax = Math.max(2, Math.ceil(Math.max(...series.map((h) => h.precipitationRisk))))
  const ry = (v: number) => (v / rMax) * (RAIN_BOTTOM - RAIN_TOP)
  const gusts = series.map((h) => h.windGusts)
  const wMax = Math.max(60, Math.ceil((Math.max(...series.map((h) => h.windGustsHigh)) * 1.1) / 20) * 20)
  const wy = (v: number) => WIND_BOTTOM - (v / wMax) * (WIND_BOTTOM - WIND_TOP)
  const windBand = `${line(series.map((h) => wy(h.windGustsHigh)))}${gusts
    .map((g, i) => `L${x(i)} ${wy(g).toFixed(1)}`)
    .reverse()
    .join('')}Z`

  const dayStarts = series.flatMap((h, i) => (h.time.endsWith('T00:00') ? [i] : []))
  const dayRanges = dayStarts.map((from, k) => ({ from, to: (dayStarts[k + 1] ?? series.length) - 1 }))
  const argBy = (from: number, to: number, val: (i: number) => number, better: (a: number, b: number) => boolean) => {
    let best = from
    for (let i = from + 1; i <= to; i++) if (better(val(i), val(best))) best = i
    return best
  }

  // Maximum jednoho dne a minimum druhého bývají obě kolem půlnoci; popíše se jen první.
  const taken: number[] = []
  const free = (px: number) => {
    if (taken.some((t) => Math.abs(t - px) < 28)) return false
    taken.push(px)
    return true
  }

  const daylight = days
    .map((d) => ({ from: xAt(new Date(d.sunrise).getTime()), to: xAt(new Date(d.sunset).getTime()) }))
    .filter((d) => Number.isFinite(d.from) && Number.isFinite(d.to) && d.to > 0 && d.from < W)

  const zero = series.flatMap((h, i) => (h.freezingLevel === null ? [] : [{ i, y: altY(h.freezingLevel) }]))
  const nowI = Math.max(0, Math.min(series.length - 1, Math.round((Date.now() - t0) / 3_600_000)))
  const nowX = xAt(Date.now())
  const shown = picked ?? Math.max(0, Math.min(series.length - 1, Math.round((hike.start.getTime() + hike.end.getTime()) / 2 / 3_600_000 - t0 / 3_600_000)))
  const s = series[shown] ?? series[nowI]
  const cover = coverAt(s, elevation)
  const summitY = altY(elevation)

  const pick = (e: MouseEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    setPicked(Math.max(0, Math.min(series.length - 1, Math.floor(px / PX))))
  }

  return (
    <div>
      <div className="readout" aria-live="polite">
        <b>
          {capital(dayShort(new Date(s.time)))} {clock(new Date(s.time))} · vrchol
        </b>
        <span>
          {temp(s.temperature)}, vítr {Math.round(s.windSpeed)}, nárazy {Math.round(s.windGusts)} km/h, srážky {num(s.precipitation, 1)} mm/h
          {cover === null ? '' : `, mraky ve výšce vrcholu ${Math.round(cover)} %`}
        </span>
      </div>
      <div className="meteo">
        <svg className="chart meteo-axis" width={AXIS_W} height={HEIGHT} aria-hidden="true">
          {tTicks.map((v) => (
            <text key={v} x={AXIS_W - 5} y={ty(v) + 4} textAnchor="end" className="axis">
              {deg(v)}
            </text>
          ))}
          {altTicks
            .filter((m) => Math.abs(altY(m) - summitY) > 9)
            .map((m) => (
              <text key={m} x={AXIS_W - 5} y={altY(m) + 3.5} textAnchor="end" className="axis">
                {num(m)}
              </text>
            ))}
          <path d={`M${AXIS_W - 14} ${summitY + 4}L${AXIS_W - 9} ${summitY - 5}L${AXIS_W - 4} ${summitY + 4}Z`} fill="var(--ink)" />
          <text x={AXIS_W - 5} y={RAIN_TOP + 7} textAnchor="end" className="axis">
            {rMax}
          </text>
          {[wMax, wMax / 2, 0].map((v) => (
            <text key={v} x={AXIS_W - 5} y={wy(v) + 3.5} textAnchor="end" className="axis">
              {v}
            </text>
          ))}
        </svg>

        <div className="meteo-scroll" ref={scroll}>
          <svg
            className="chart"
            width={W}
            height={HEIGHT}
            viewBox={`0 0 ${W} ${HEIGHT}`}
            role="img"
            aria-label="Meteogram vrcholu: teplota, oblačnost po výškách, srážky a vítr na celý výhled"
            onClick={pick}
          >
            <defs>
              <clipPath id={`${id}t`}>
                <path d={`${line(temps.map(ty))}L${x(series.length - 1)} ${TEMP_BOTTOM}L${x(0)} ${TEMP_BOTTOM}Z`} />
              </clipPath>
              <clipPath id={`${id}c`}>
                <rect x={0} y={CLOUD_TOP} width={W} height={CLOUD_BOTTOM - CLOUD_TOP} />
              </clipPath>
            </defs>

            {daylight.map((d) =>
              [
                [TEMP_TOP - 6, TEMP_BOTTOM],
                [CLOUD_TOP, CLOUD_BOTTOM],
                [RAIN_TOP, RAIN_BOTTOM],
                [WIND_TOP, WIND_BOTTOM],
              ].map(([a, b]) => <rect key={`${d.from}${a}`} x={d.from} y={a} width={d.to - d.from} height={b - a} fill="var(--daylight)" />),
            )}
            {dayStarts.map((i) => (
              <line key={i} x1={i * PX} x2={i * PX} y1={0} y2={TIME_Y - 12} stroke="var(--line-2)" />
            ))}
            {/* Naplánovaná túra. */}
            <rect x={hikeX} y={DAY_Y + 3} width={Math.max(6, xAt(hike.end.getTime()) - hikeX)} height="4" rx="2" fill="var(--ink)" />

            {series.map((h, i) => {
              if (Number(h.time.slice(11, 13)) % 6 !== 3) return null
              const icon = weatherIcon(h)
              return (
                <g key={h.time} transform={`translate(${x(i) - 9} ${ICON_Y + 2})`}>
                  <Icon name={icon} size={18} stroke={2} color={weatherColor(icon)} />
                </g>
              )
            })}

            <g clipPath={`url(#${id}t)`}>
              {bands.map((v) => (
                <rect key={v} x={0} y={ty(v + 3)} width={W} height={ty(v) - ty(v + 3) + 0.5} fill={tempColor(v + 1.5)} />
              ))}
            </g>
            {tLo < 0 && tHi > 0 && <line x1={0} x2={W} y1={ty(0)} y2={ty(0)} stroke="var(--rain)" strokeDasharray="3 3" />}
            <path d={line(temps.map(ty))} fill="none" stroke="var(--ink)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />

            {dayRanges.map(({ from, to }) => {
              const hi = argBy(from, to, (i) => temps[i], (a, b) => a > b)
              const lo = argBy(from, to, (i) => temps[i], (a, b) => a < b)
              const g = argBy(from, to, (i) => gusts[i], (a, b) => a > b)
              const edge = (i: number) => Math.min(W - 12, Math.max(12, x(i)))
              return (
                <g key={from}>
                  {to - from >= 10 && (
                    <text x={((from + to + 1) / 2) * PX} y={DAY_Y} textAnchor="middle" className="val">
                      {dayShort(new Date(series[from].time)).toUpperCase()}
                    </text>
                  )}
                  {free(edge(hi)) && <text x={edge(hi)} y={ty(temps[hi]) - 5} textAnchor="middle" className="val-2 halo">
                    {deg(temps[hi])}
                  </text>}
                  {lo !== hi && free(edge(lo)) && (
                    <text x={edge(lo)} y={Math.min(TEMP_BOTTOM - 3, ty(temps[lo]) + 13)} textAnchor="middle" className="val-2 halo">
                      {deg(temps[lo])}
                    </text>
                  )}
                  <text x={edge(g)} y={wy(gusts[g]) - 5} textAnchor="middle" className="val-2 halo">
                    {Math.round(gusts[g])}
                  </text>
                </g>
              )
            })}

            {clouds ? (
              <image href={clouds} x={0} y={CLOUD_TOP} width={W} height={CLOUD_BOTTOM - CLOUD_TOP} preserveAspectRatio="none" />
            ) : (
              <text x={150} y={CLOUD_TOP + 40} textAnchor="middle" className="axis">
                Oblačnost po výškách se ukáže po obnovení předpovědi.
              </text>
            )}
            {altTicks.map((m) => (
              <line key={m} x1={0} x2={W} y1={altY(m)} y2={altY(m)} className="grid" opacity="0.7" />
            ))}
            {/* Dno údolí: níž než start trasy mraky nikoho nezajímají. */}
            <rect x={0} y={altY(ground)} width={W} height={CLOUD_BOTTOM - altY(ground)} fill="#cbbfa9" />
            <path
              d={zero.map((p, k) => `${k ? 'L' : 'M'}${x(p.i)} ${p.y.toFixed(1)}`).join('')}
              fill="none"
              stroke="var(--rain)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              clipPath={`url(#${id}c)`}
            />
            <line x1={0} x2={W} y1={summitY} y2={summitY} stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="5 4" />

            {series.map((h, i) => {
              if (h.precipitationRisk < WET) return null
              const snow = h.snowfallRisk > WET
              return (
                <g key={h.time}>
                  <rect x={i * PX + 0.5} y={RAIN_BOTTOM - ry(h.precipitationRisk)} width={PX - 1} height={ry(h.precipitationRisk)} fill="#b9c8f3" />
                  <rect x={i * PX + 0.5} y={RAIN_BOTTOM - ry(h.precipitation)} width={PX - 1} height={ry(h.precipitation)} fill="var(--rain)" />
                  {snow && i % 3 === 1 && (
                    <text x={x(i)} y={RAIN_BOTTOM + 9} textAnchor="middle" style={{ fill: 'var(--rain)', fontSize: 'var(--t-xs)', fontWeight: 600 }}>
                      *
                    </text>
                  )}
                </g>
              )
            })}
            <line x1={0} x2={W} y1={RAIN_BOTTOM} y2={RAIN_BOTTOM} className="grid" />

            <path d={windBand} fill="var(--line-2)" />
            <path d={line(series.map((h) => wy(h.windSpeed)))} fill="none" stroke="var(--rain)" strokeWidth="1.75" strokeLinejoin="round" />
            <path d={line(gusts.map(wy))} fill="none" stroke="var(--ink)" strokeWidth="1.75" strokeLinejoin="round" />
            <line x1={0} x2={W} y1={WIND_BOTTOM} y2={WIND_BOTTOM} className="grid" />
            {series.map((h, i) =>
              i % 3 === 1 ? (
                // Šipka míří tam, kam vítr fouká: od severu dolů.
                <path
                  key={h.time}
                  d="M0 -5L0 5M-3 1.5L0 5L3 1.5"
                  transform={`translate(${x(i)} ${ARROW_Y}) rotate(${Math.round(h.windDirection)})`}
                  fill="none"
                  stroke="var(--ink-2)"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null,
            )}
            {series.map((h, i) => {
              const hour = Number(h.time.slice(11, 13))
              return hour % 6 === 0 && hour !== 0 ? (
                <text key={h.time} x={x(i)} y={TIME_Y} textAnchor="middle" className="axis">
                  {hour}
                </text>
              ) : null
            })}

            {/* Popisky řádků rolují s grafem, ať nezakrývají data. */}
            {dayStarts.map((i) => (
              <g key={i} className="axis-names">
                <text x={i * PX + 4} y={CLOUD_TOP - 6} className="axis">
                  mraky, m n. m.
                </text>
                <text x={i * PX + 4} y={RAIN_TOP - 6} className="axis">
                  srážky, mm/h
                </text>
                <text x={i * PX + 4} y={WIND_TOP - 15} className="axis">
                  vítr, km/h
                </text>
              </g>
            ))}

            {nowX > 0 && nowX < W && <line x1={nowX} x2={nowX} y1={DAY_Y + 8} y2={TIME_Y - 12} stroke="var(--ink)" strokeDasharray="2 3" />}
            <line x1={x(shown)} x2={x(shown)} y1={DAY_Y + 8} y2={TIME_Y - 12} stroke="var(--ink)" opacity={picked === null ? 0 : 0.8} />
          </svg>
        </div>
      </div>
      <div className="legend">
        <span>
          <i className="line" style={{ background: 'var(--ink)' }} />
          teplota, nárazy
        </span>
        <span>
          <i className="line" style={{ background: 'var(--rain)' }} />
          průměrný vítr
        </span>
        <span>
          <i className="dash" style={{ color: 'var(--ink)' }} />
          vrchol
        </span>
        <span>
          <i className="dash" style={{ color: 'var(--rain)' }} />0 °C
        </span>
        <span>
          <i style={{ background: 'linear-gradient(90deg, var(--line-2) 50%, #b9c8f3 50%)' }} />
          může být až
        </span>
        <span>
          <i style={{ background: '#cbbfa9' }} />
          údolí
        </span>
      </div>
    </div>
  )
}
