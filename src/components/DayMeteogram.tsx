import { useMemo, useState, type PointerEvent } from 'react'
import { Icon, weatherColor, weatherIcon } from './Icon'
import { ceilingOf, CLOUD_ALPHA, cloudImage, coverAbove } from './chart'
import { useWidth } from './useWidth'
import { coverAt } from '../lib/clouds'
import { clock, deg, metres, num, temp } from '../lib/format'
import { hourIndex, type Assessment, type Sample } from '../lib/plan'
import type { Track } from '../lib/routing'
import type { HourPoint } from '../lib/types'

const AXIS = 34
const TEMP_Y = 36
const HIGH_Y = 48
const HIGH_H = 9
const CLOUD_TOP = 60
const CLOUD_BOTTOM = 240
const GUST_TOP = 276
const GUST_BOTTOM = 332
const ARROW_Y = 346
const RAIN_TOP = 382
const RAIN_BOTTOM = 414
const TIME_Y = 438
const HEIGHT = 442
const MIN_COL = 46
const HOUR = 3_600_000

/** Pod desetinu milimetru to není déšť, jen šum. */
const WET = 0.1

/**
 * Meteogram túry: mraky podle nadmořské výšky a v nich hora, po které jdeš —
 * v čase, ne ve vzdálenosti. Kde čára cesty vejde do šedé, vejdeš do mraku. Pod tím
 * vítr a srážky v místě, kde v tu hodinu podle tempa budeš.
 */
export function DayMeteogram({ assessment, track, aloft }: { assessment: Assessment; track: Track; aloft: HourPoint[] }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [picked, setPicked] = useState<number | null>(null)
  const { samples, start, end, plan, top } = assessment

  const from = start.getTime() - HOUR / 2
  const to = end.getTime() + HOUR / 2
  const W = width - AXIS
  const x = (t: number) => AXIS + ((t - from) / (to - from)) * W

  const elevations = track.points.map((p) => p.elevation)
  const low = Math.min(...elevations)
  const high = Math.max(...elevations)
  const floor = Math.max(0, low - 150)
  const ceiling = ceilingOf(high)
  const y = (m: number) => CLOUD_BOTTOM - ((Math.min(ceiling, m) - floor) / (ceiling - floor)) * (CLOUD_BOTTOM - CLOUD_TOP)

  const t0 = aloft.length ? new Date(aloft[0].time).getTime() : 0
  const clouds = useMemo(
    () =>
      cloudImage(
        aloft,
        W,
        CLOUD_BOTTOM - CLOUD_TOP,
        (px) => (from + (px / W) * (to - from) - t0) / HOUR,
        (py) => ceiling - (py / (CLOUD_BOTTOM - CLOUD_TOP)) * (ceiling - floor),
      ),
    [aloft, W, from, to, t0, ceiling, floor],
  )

  if (samples.length < 2 || !top || plan.elapsed.length !== track.points.length) return <div ref={ref} />

  // Hora v čase: před startem a po návratu se stojí na místě.
  const path = track.points
    .map((p, i) => ({ x: x(start.getTime() + plan.elapsed[i] * 60000), y: y(p.elevation) }))
    .filter((p, i, all) => i === 0 || i === all.length - 1 || Math.abs(p.x - all[i - 1].x) > 0.05)
  const walk = path.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')
  const last = path[path.length - 1]
  const hill = `M${AXIS} ${path[0].y}${walk.replace('M', 'L')}L${width} ${last.y}L${width} ${CLOUD_BOTTOM}L${AXIS} ${CLOUD_BOTTOM}Z`

  const inView = aloft.filter((h) => {
    const t = new Date(h.time).getTime()
    return t >= from - HOUR && t <= to + HOUR
  })
  const zero = inView.flatMap((h) => (h.freezingLevel === null ? [] : [{ x: x(new Date(h.time).getTime()), y: y(Math.max(floor, h.freezingLevel)) }]))
  const zeroIn = zero.filter((p) => p.x >= AXIS && p.x <= width)
  const zeroShown = zeroIn.some((p) => p.y > CLOUD_TOP + 8 && p.y < CLOUD_BOTTOM - 2)

  const ticks: number[] = []
  const step = ceiling - floor > 4000 ? 1000 : 500
  for (let m = Math.ceil((floor + 60) / step) * step; m <= ceiling; m += step) ticks.push(m)

  const gustMax = Math.max(60, Math.ceil((Math.max(...samples.map((s) => s.hour.windGustsHigh)) * 1.05) / 20) * 20)
  const gy = (v: number) => GUST_BOTTOM - (v / gustMax) * (GUST_BOTTOM - GUST_TOP)
  const line = (f: (s: Sample) => number, list = samples, first = 'M') =>
    list.map((s, i) => `${i ? 'L' : first}${x(s.at.getTime()).toFixed(1)} ${gy(f(s)).toFixed(1)}`).join('')
  const band = `${line((s) => s.hour.windGustsHigh)}${line((s) => s.hour.windGusts, [...samples].reverse(), 'L')}Z`
  const strongest = samples.reduce((a, s) => (s.hour.windGusts > a.hour.windGusts ? s : a))

  const rainMax = Math.max(1, ...samples.map((s) => s.hour.precipitationRisk))
  const ry = (v: number) => (v / rainMax) * (RAIN_BOTTOM - RAIN_TOP)
  const rainy = samples.some((s) => s.hour.precipitationRisk >= WET)

  const sun = [assessment.sunrise?.getTime() ?? from, assessment.sunset?.getTime() ?? to].map((t) => x(Math.min(to, Math.max(from, t))))

  const marks: Array<{ x: number; label: string; color: string }> = []
  const mark = (d: Date | null | undefined, label: string, color: string) => {
    if (d && d.getTime() > from && d.getTime() < to) marks.push({ x: x(d.getTime()), label, color })
  }
  mark(assessment.sunset, 'západ', 'var(--sun-ink)')
  mark(assessment.storm?.from, 'bouřky', 'var(--danger-icon)')
  mark(assessment.storm?.turnaround, 'obrat', 'var(--ink)')

  // Bez výběru se čte hodina nahoře.
  const shown = picked === null ? null : samples[picked]
  const at = shown?.at ?? top.at
  const hour = shown?.hour ?? top.hour
  const elevation = shown?.where.elevation ?? top.elevation
  const overhead = aloft[hourIndex(aloft, at)]
  const cover = overhead ? coverAt(overhead, elevation) : null

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    if (e.type === 'pointermove' && e.pointerType === 'touch' && e.pressure === 0) return
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    const dist = (s: Sample) => Math.abs(x(s.at.getTime()) - px)
    setPicked(samples.reduce((best, s, i) => (dist(s) < dist(samples[best]) ? i : best), 0))
  }

  const cols = columnsOf(samples, (s) => x(s.at.getTime()))

  return (
    <div ref={ref}>
      <div className="readout" aria-live="polite">
        <b>
          {clock(at)} · {shown?.where.name ?? top.name} · {metres(elevation)}
        </b>
        <span>
          {temp(hour.temperature)}, vítr {Math.round(hour.windSpeed)}, nárazy {Math.round(hour.windGusts)} km/h, srážky {num(hour.precipitation, 1)} mm/h
          {cover === null ? '' : `, mraky v téhle výšce ${Math.round(cover)} %`}
        </span>
      </div>
      <svg
        className="chart"
        width={width}
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="img"
        aria-label="Meteogram túry: mraky podle výšky, tvoje cesta, vítr a srážky po hodinách"
        style={{ touchAction: 'pan-y', cursor: 'crosshair' }}
        onPointerDown={pick}
        onPointerMove={pick}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setPicked(null)}
      >
        {cols.map((s) => {
          const icon = weatherIcon(s.hour)
          const cx = Math.min(width - 17, Math.max(AXIS + 12, x(s.at.getTime())))
          return (
            <g key={s.at.getTime()}>
              <g transform={`translate(${cx - 9} 0)`}>
                <Icon name={icon} size={18} stroke={2} color={weatherColor(icon)} />
              </g>
              <text x={cx} y={TEMP_Y} textAnchor="middle" className="big" style={{ fontSize: 'var(--t-m)' }}>
                {deg(s.hour.temperature)}
              </text>
              <text x={cx} y={TIME_Y} textAnchor="middle" className="val">
                {s.at.getMinutes() === 0 ? s.at.getHours() : clock(s.at)}
              </text>
            </g>
          )
        })}

        {/* Mraky nad stropem grafu v jednom proužku. */}
        <text x={AXIS - 5} y={HIGH_Y + HIGH_H - 1} textAnchor="end" className="axis" style={{ fontSize: 'var(--t-xs)' }}>
          výš
        </text>
        {inView.map((h) => {
          const a = Math.max(AXIS, x(new Date(h.time).getTime() - HOUR / 2))
          const b = Math.min(width, x(new Date(h.time).getTime() + HOUR / 2))
          return b > a ? (
            <rect key={h.time} x={a} y={HIGH_Y} width={b - a} height={HIGH_H} fill="var(--ink)" opacity={CLOUD_ALPHA(coverAbove(h, ceiling))} />
          ) : null
        })}

        <rect x={sun[0]} y={CLOUD_TOP} width={Math.max(0, sun[1] - sun[0])} height={CLOUD_BOTTOM - CLOUD_TOP} fill="var(--daylight)" />
        {clouds ? (
          <image href={clouds} x={AXIS} y={CLOUD_TOP} width={W} height={CLOUD_BOTTOM - CLOUD_TOP} preserveAspectRatio="none" />
        ) : (
          <text x={AXIS + W / 2} y={CLOUD_TOP + 30} textAnchor="middle" className="axis">
            Oblačnost po výškách nedorazila.
          </text>
        )}
        {ticks.map((m) => (
          <g key={m}>
            <line x1={AXIS} x2={width} y1={y(m)} y2={y(m)} className="grid" opacity="0.7" />
            {/* Strop osy by se srazil s popiskem proužku nad ním. */}
            {m < ceiling && (
              <text x={AXIS - 5} y={y(m) + 3.5} textAnchor="end" className="axis">
                {num(m)}
              </text>
            )}
          </g>
        ))}

        {zeroShown && (
          <g>
            <path d={zero.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')} fill="none" stroke="var(--rain)" strokeWidth="1.5" strokeDasharray="4 3" clipPath="url(#dm-clip)" />
            <text x={width - 3} y={zeroIn[zeroIn.length - 1].y - 5} textAnchor="end" className="axis halo" style={{ fill: 'var(--rain)', fontWeight: 600 }}>
              0 °C
            </text>
          </g>
        )}
        <clipPath id="dm-clip">
          <rect x={AXIS} y={CLOUD_TOP} width={W} height={CLOUD_BOTTOM - CLOUD_TOP} />
        </clipPath>

        <path d={hill} fill="var(--go)" />
        <path d={walk} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <line x1={AXIS} x2={width} y1={y(high)} y2={y(high)} stroke="var(--ink)" strokeWidth="1.25" strokeDasharray="4 4" />
        <path d={`M${x(top.at.getTime())} ${y(high) - 14}l8 13h-16z`} fill="var(--ink)" stroke="var(--surface)" strokeWidth="1.5" strokeLinejoin="round" />
        <text x={AXIS + 4} y={y(high) - 6} className="axis halo" style={{ fill: 'var(--ink)', fontWeight: 600 }}>
          {top.name.includes('→') ? 'nejvýš' : top.name} {metres(top.elevation)}
        </text>

        {marks.map((m, i) => (
          <g key={m.label}>
            <line x1={m.x} x2={m.x} y1={CLOUD_TOP} y2={CLOUD_BOTTOM} stroke={m.color} strokeWidth="1.5" strokeDasharray="3 3" />
            <text x={m.x + (m.x > width - 60 ? -4 : 4)} y={CLOUD_TOP + 12 + i * 13} textAnchor={m.x > width - 60 ? 'end' : 'start'} className="axis halo" style={{ fill: m.color, fontWeight: 600 }}>
              {m.label}
            </text>
          </g>
        ))}

        <text x={AXIS} y={GUST_TOP - 12} className="axis">
          nárazy a vítr, km/h
        </text>
        {[0, gustMax / 2, gustMax].map((v) => (
          <g key={v}>
            <line x1={AXIS} x2={width} y1={gy(v)} y2={gy(v)} className="grid" />
            <text x={AXIS - 5} y={gy(v) + 3.5} textAnchor="end" className="axis">
              {v}
            </text>
          </g>
        ))}
        <path d={band} fill="var(--line-2)" />
        <path d={line((s) => s.hour.windSpeed)} fill="none" stroke="var(--rain)" strokeWidth="2" strokeLinejoin="round" />
        <path d={line((s) => s.hour.windGusts)} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
        <text x={Math.min(width - 14, Math.max(AXIS + 14, x(strongest.at.getTime())))} y={gy(strongest.hour.windGusts) + 14} textAnchor="middle" className="val halo">
          {Math.round(strongest.hour.windGusts)}
        </text>
        {cols.map((s) => (
          // Šipka míří tam, kam vítr fouká: od severu dolů.
          <path
            key={s.at.getTime()}
            d="M0 -5L0 5M-3 1.5L0 5L3 1.5"
            transform={`translate(${Math.min(width - 14, Math.max(AXIS + 12, x(s.at.getTime())))} ${ARROW_Y}) rotate(${Math.round(s.hour.windDirection)})`}
            fill="none"
            stroke="var(--ink-2)"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}

        <text x={AXIS} y={RAIN_TOP - 10} className="axis">
          srážky, mm/h
        </text>
        <text x={AXIS - 5} y={RAIN_TOP + 7} textAnchor="end" className="axis">
          {num(rainMax, rainMax < 10 ? 1 : 0)}
        </text>
        <line x1={AXIS} x2={width} y1={RAIN_BOTTOM} y2={RAIN_BOTTOM} className="grid" />
        {!rainy && (
          <text x={AXIS + W / 2} y={RAIN_BOTTOM - 10} textAnchor="middle" className="axis">
            sucho
          </text>
        )}
        {samples.slice(0, -1).map((s, i) => {
          // Sloupec je široký tak, jak dlouho ta hodina platí.
          const a = x(s.at.getTime())
          const w = Math.max(1, x(samples[i + 1].at.getTime()) - a - 2)
          const risk = s.hour.precipitationRisk
          if (risk < WET) return null
          const snow = s.hour.snowfallRisk > WET
          return (
            <g key={s.at.getTime()}>
              <rect x={a + 1} y={RAIN_BOTTOM - ry(risk)} width={w} height={ry(risk)} rx="2" fill="#b9c8f3" />
              <rect x={a + 1} y={RAIN_BOTTOM - ry(s.hour.precipitation)} width={w} height={ry(s.hour.precipitation)} rx="2" fill="var(--rain)" />
              {snow && w > 8 && (
                <text x={a + 1 + w / 2} y={RAIN_BOTTOM + 11} textAnchor="middle" style={{ fill: 'var(--rain)', fontSize: 'var(--t-xs)', fontWeight: 600 }}>
                  *
                </text>
              )}
            </g>
          )
        })}

        <line x1={x(at.getTime())} x2={x(at.getTime())} y1={HIGH_Y} y2={RAIN_BOTTOM} stroke="var(--ink)" strokeWidth="1" opacity={shown ? 0.8 : 0} />
      </svg>
      <div className="legend">
        <span>
          <i style={{ background: 'var(--go)', boxShadow: 'inset 0 2px 0 var(--ink)' }} />
          tvoje cesta
        </span>
        <span>
          <i style={{ background: 'var(--ink)', opacity: 0.55 }} />
          mraky
        </span>
        <span>
          <i className="line" style={{ background: 'var(--ink)' }} />
          nárazy
        </span>
        <span>
          <i className="line" style={{ background: 'var(--rain)' }} />
          vítr
        </span>
        <span>
          <i style={{ background: 'linear-gradient(90deg, var(--line-2) 50%, #b9c8f3 50%)' }} />
          může být až
        </span>
        <span>
          <b style={{ color: 'var(--rain)' }}>*</b> sníh
        </span>
      </div>
    </div>
  )
}

/** Hodiny s ikonou, teplotou a časem: start, návrat a mezi nimi tolik, kolik se vejde. */
function columnsOf(samples: Sample[], x: (s: Sample) => number): Sample[] {
  const end = samples[samples.length - 1]
  const out = [samples[0]]
  for (const s of samples.slice(1, -1)) {
    if (x(s) - x(out[out.length - 1]) >= MIN_COL && x(end) - x(s) >= MIN_COL) out.push(s)
  }
  return [...out, end]
}
