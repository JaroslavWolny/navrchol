import { useState } from 'react'
import { Icon, weatherColor, weatherIcon } from './Icon'
import { SEVERE } from '../lib/conditions'
import { clock, deg, metres, num, temp } from '../lib/format'
import { compassPoint } from '../lib/geo'
import type { Sample } from '../lib/plan'

export const distance = (v: number | null) =>
  v === null ? '—' : v >= 10000 ? '10+ km' : v >= 1000 ? `${num(v / 1000, 1)} km` : `${Math.round(v / 10) * 10} m`

/** Túra hodinu po hodině: řádek = kde v tu hodinu jsi. Ťuknutím se rozbalí všechno ostatní. */
export function HourTable({ samples }: { samples: Sample[] }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="card hours">
      <div className="hour-row hour-hd" aria-hidden="true">
        <span>Čas</span>
        <span />
        <span>°C</span>
        <span>Nárazy</span>
        <span>Srážky</span>
        <span>Dohled</span>
      </div>
      {samples.map((s, i) => {
        const h = s.hour
        const icon = weatherIcon(h)
        const on = open === i
        return (
          <div key={s.at.getTime()} className="hour" data-open={on}>
            <button onClick={() => setOpen(on ? null : i)} aria-expanded={on}>
              <span className="hour-row">
                <span className="hour-time">{clock(s.at)}</span>
                <Icon name={icon} size={19} stroke={2} color={weatherColor(icon)} />
                <b>{deg(h.temperature)}</b>
                <b data-hot={h.windGusts >= SEVERE.gust}>
                  {Math.round(h.windGusts)}
                  <small data-hot={h.windGustsHigh >= SEVERE.gust}>až {Math.round(h.windGustsHigh)}</small>
                </b>
                <b>
                  {num(h.precipitation, 1)}
                  <small>{Math.round(h.precipitationProbability)} %</small>
                </b>
                <b data-hot={h.visibility !== null && h.visibility < SEVERE.visibility}>{distance(h.visibility)}</b>
              </span>
              <span className="hour-place truncate">
                pocitově {deg(h.apparentTemperature)} · {metres(s.where.elevation)} · {s.where.name}
              </span>
            </button>
            {on && (
              <dl className="hour-more">
                {details(s).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        )
      })}
    </div>
  )
}

function details(s: Sample): Array<[string, string]> {
  const h = s.hour
  const known = s.spread.members > 0
  return [
    ['Pocitově, horší', temp(h.apparentTemperatureRisk)],
    ['Vítr', `${Math.round(h.windSpeed)} km/h, ${compassPoint(h.windDirection)}`],
    ['Srážky, horší', `${num(h.precipitationRisk, 1)} mm/h`],
    ['Nový sníh', `${num(h.snowfall, 1)} cm/h`],
    ['Oblačnost', `${Math.round(h.cloudCover)} %`],
    ['Mrak nebo mlha', s.fog ? 'ano' : 'ne'],
    ['Nízké mraky', `${Math.round(h.cloudLow)} %`],
    ['Střední / vys.', `${Math.round(h.cloudMid)} / ${Math.round(h.cloudHigh)} %`],
    ['0 °C leží v', h.freezingLevel === null ? '—' : metres(h.freezingLevel)],
    ['Sníh na zemi', `${Math.round(h.snowDepth * 100)} cm`],
    ['Bouřky (CAPE)', `${Math.round(h.capeRisk)} J/kg`],
    ['Vlhkost', `${Math.round(h.humidity)} %`],
    ['UV index', num(h.uvIndex)],
    ['Scénářů', known ? String(h.members) : 'žádný'],
    ...(known
      ? ([
          ['Rozptyl teplot', `${num(s.spread.temperature, 1)} °C`],
          ['Rozptyl nárazů', `${num(s.spread.windGusts)} km/h`],
        ] as Array<[string, string]>)
      : []),
  ]
}
