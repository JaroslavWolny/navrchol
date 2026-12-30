import { coverAt, layersOf } from './clouds'
import { rainOf, spansOf } from './conditions'
import { atClock, capital, clock, metres, num, signed, temp } from './format'
import { IN_CLOUD_COVER } from './constants'
import { compassPoint } from './geo'
import { hourIndex, type Assessment } from './plan'
import type { HourPoint } from './types'

/** Úseky dne slovy: „8:00–11:00 a kolem 14:00". */
export function spanText(spans: Array<{ from: Date; to: Date }>): string {
  const one = (s: { from: Date; to: Date }) =>
    s.from.getTime() === s.to.getTime() ? `kolem ${clock(s.from)}` : `${clock(s.from)}–${clock(s.to)}`
  if (spans.length <= 2) return spans.map(one).join(' a ')
  return `místy ${clock(spans[0].from)}–${clock(spans[spans.length - 1].to)}`
}

const about = (m: number) => metres(Math.round(m / 50) * 50)

/** Kde leží mraky vůči vrcholu v jednu hodinu. */
export function cloudsVsTop(aloft: HourPoint, ground: number, top: number): string {
  if (!aloft.clouds || aloft.clouds.length < 2) return 'Oblačnost po výškách pro tuhle hodinu není.'
  const layers = layersOf(aloft, ground)
  if (layers.length === 0) {
    return `V žádné výšce mraky nezakrývají víc než půlku oblohy, u vrcholu je jich ${Math.round(coverAt(aloft, top) ?? 0)} %.`
  }
  const EDGE = 200
  const near = layers.find((l) => (l.base ?? -Infinity) <= top + EDGE && l.top >= top - EDGE)
  if (near) {
    const from = near.base === null ? 'ode dna údolí' : `asi od ${about(near.base)}`
    const range = `Mrak leží ${from} do ${about(near.top)}`
    if (Math.abs(near.top - top) < EDGE) return `${range}, takže vrchol je těsně u jeho horní hrany.`
    if (near.base !== null && near.base > top - EDGE) return `${range}, takže vrchol je těsně pod jeho spodkem.`
    return `${range} a vrchol je v něm.`
  }
  const below = [...layers].reverse().find((l) => l.top < top)
  const above = layers.find((l) => (l.base ?? 0) > top)
  const parts = []
  if (below) parts.push(`Vrchol je nad mrakem, jeho horní hrana je asi v ${about(below.top)}, ${about(top - below.top)} pod tebou.`)
  if (above) parts.push(`${below ? 'Další mraky' : 'Mraky'} začínají asi v ${about(above.base!)}, ${about(above.base! - top)} nad vrcholem.`)
  return parts.join(' ')
}

/**
 * Meteogram přečtený nahlas. Jen to, co v datech je — bez závěru, jestli jít.
 */
export function describe(a: Assessment, aloft: HourPoint[], ground: number): Array<{ label: string; text: string }> {
  const { top, samples } = a
  if (!top || samples.length === 0) return []
  const by = (f: (h: HourPoint) => number) => samples.reduce((x, s) => (f(s.hour) > f(x.hour) ? s : x))
  const out: Array<{ label: string; text: string }> = []

  const over = (at: Date): HourPoint | undefined => aloft[hourIndex(aloft, at)]
  const above = over(top.at)
  const known = (above?.clouds?.length ?? 0) > 1
  const covered = samples.map((s) => {
    const h = over(s.at)
    return h !== undefined && (coverAt(h, top.elevation) ?? 0) >= IN_CLOUD_COVER
  })
  const hidden = spansOf(samples, (_, i) => covered[i])
  const fog = spansOf(samples, (_, i) => samples[i].fog)
  const seen = top.hour.visibility
  out.push({
    label: 'Mraky',
    text: [
      above ? `${capital(atClock(top.at))}: ${lower(cloudsVsTop(above, ground, top.elevation))}` : '',
      !known ? '' : covered.every(Boolean) ? 'Vrchol je v mraku po celou dobu túry.' : hidden.length ? `Vrchol je během túry v mraku ${spanText(hidden)}.` : 'Přes vrchol během túry žádný mrak nepřechází.',
      top.fog && seen !== null && seen < 1000 ? `Dohlednost nahoře je v tu hodinu ${(coverAt(above ?? top.hour, top.elevation) ?? 100) < IN_CLOUD_COVER ? 'i tak jen ' : ''}${Math.round(seen / 10) * 10} m.` : '',
      samples.every((s) => s.fog) ? 'V mraku nebo mlze půjdeš celou túru.' : fog.length ? `V mraku nebo mlze půjdeš ${spanText(fog)}.` : 'Do mraku ani mlhy cestou nevejdeš.',
    ]
      .filter(Boolean)
      .join(' '),
  })

  const wet = spansOf(samples, (m) => m.hour.precipitation >= 0.1)
  const chance = by((h) => h.precipitationProbability)
  const falls = [a.total.rainMm >= 0.1 && `${num(a.total.rainMm, 1)} mm deště`, a.total.snowCm >= 0.1 && `${num(a.total.snowCm, 1)} cm sněhu`].filter(Boolean)
  const strongest = by((h) => h.precipitation)
  out.push({
    label: 'Srážky',
    text:
      falls.length && wet.length
        ? `Za túru ${falls.join(' a ')}, ${spanText(wet)}. Nejvíc ${atClock(strongest.at)}, ${num(strongest.hour.precipitation, 1)} mm/h${rainOf(strongest.hour) > 0 ? '' : ' jako sníh'}.`
        : `Sucho. Nejvyšší šance na srážky je ${Math.round(chance.hour.precipitationProbability)} %${chance.hour.precipitationProbability >= 1 ? ` ${atClock(chance.at)}` : ''}.`,
  })

  const gust = by((h) => h.windGusts)
  const calm = by((h) => -h.windGusts)
  out.push({
    label: 'Vítr',
    text: `Nahoře od ${compassPoint(top.hour.windDirection)}, průměrně ${Math.round(top.hour.windSpeed)} km/h. Nejsilnější nárazy ${Math.round(gust.hour.windGusts)} km/h ${atClock(gust.at)} (${gust.where.name}), nejslabší ${Math.round(calm.hour.windGusts)} ${atClock(calm.at)}.`,
  })

  const warm = by((h) => h.temperature).hour.temperature
  const cold = by((h) => -h.temperature).hour.temperature
  const feels = by((h) => -h.apparentTemperature)
  const zero = samples.map((s) => s.hour.freezingLevel).filter((f): f is number => f !== null)
  out.push({
    label: 'Teplota',
    text: `Na trase ${signed(Math.round(cold))} až ${temp(warm)}, pocitově nejmíň ${temp(feels.hour.apparentTemperature)} ${atClock(feels.at)}.${zero.length ? ` Nula leží v ${zeroRange(zero)}.` : ''}`,
  })
  return out
}

const zeroRange = (xs: number[]) => {
  const lo = Math.round(Math.min(...xs) / 50) * 50
  const hi = Math.round(Math.max(...xs) / 50) * 50
  return lo === hi ? metres(lo) : `${num(lo)}–${metres(hi)}`
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
