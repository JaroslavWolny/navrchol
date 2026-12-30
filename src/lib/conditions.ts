import { EXPOSED_ABOVE_M, IN_CLOUD_COVER, SNOW_CM_PER_MM } from './constants'
import { coverAt } from './clouds'
import { num, signed } from './format'
import type { HourPoint, Waypoint } from './types'

/** Co z hodiny túry potřebují pravidla: kdy, kde a jaké počasí. */
export interface Moment {
  at: Date
  where: Waypoint
  hour: HourPoint
  /** Místo je v tu hodinu v mraku nebo v mlze, viz `inFog`. */
  fog: boolean
}

export type HazardKey =
  | 'vitr'
  | 'bourka'
  | 'mlha'
  | 'podchlazeni'
  | 'mraz'
  | 'namraza'
  | 'dest'
  | 'snezi'
  | 'snih'

/**
 * Jev, na který člověk cestou narazí. Je to holý fakt: co, kdy, kde a jak moc.
 * Co s tím, si rozhodne sám — appka neradí a nic nezakazuje.
 */
export interface Hazard {
  key: HazardKey
  title: string
  detail: string
  /** Souvislé úseky, kdy jev trvá. */
  spans: Array<{ from: Date; to: Date }>
  /** Trvá od startu do návratu. */
  whole: boolean
  /** Místo, kde je jev nejsilnější. */
  place: string
  /** Hodnota, od které je to na horách nebezpečné. Jen barva, ne pokyn. */
  severe: boolean
}

/** Prahy, od kterých se jev vypíše barevně. Stejné používá tabulka hodin. */
export const SEVERE = { gust: 75, visibility: 300 } as const

const c = (t: number) => `${signed(Math.round(t))} °C`

/**
 * Kapalná část srážek v mm/h. Sníh nepromočí, takže se jeho vodní hodnota odečte.
 * Zbytek pod desetinu milimetru je šum, ne déšť.
 */
const liquid = (mm: number, snowCm: number) => {
  const rain = mm - snowCm / SNOW_CM_PER_MM
  return rain < 0.1 ? 0 : rain
}
export const rainOf = (h: HourPoint) => liquid(h.precipitation, h.snowfall)
export const rainRiskOf = (h: HourPoint) => liquid(h.precipitationRisk, h.snowfallRisk)

/** Součet hodinové veličiny přes túru; každá hodnota platí do dalšího vzorku. */
export function sumOver(moments: Moment[], value: (h: HourPoint) => number): number {
  let sum = 0
  for (let i = 0; i < moments.length - 1; i++) {
    sum += (value(moments[i].hour) * (moments[i + 1].at.getTime() - moments[i].at.getTime())) / 3_600_000
  }
  return sum
}

/**
 * Je místo v mraku nebo v mlze? Rozhoduje dohlednost a nad hranicí lesa i oblačnost
 * v jeho výšce. `aloft` je hodina na vrcholu, jen ta nese oblačnost po hladinách.
 * Níž se hladiny neberou: v údolí leží pod terénem modelu a jsou dopočítané.
 */
export function inFog(hour: HourPoint, elevation: number, aloft: HourPoint = hour): boolean {
  if (hour.inCloud || (hour.visibility !== null && hour.visibility < 1000)) return true
  return elevation >= EXPOSED_ABOVE_M && (coverAt(aloft, elevation) ?? 0) >= IN_CLOUD_COVER
}

/** Souvislé úseky vzorků, pro které podmínka platí. */
export function spansOf(moments: Moment[], hit: (m: Moment, i: number) => boolean): Array<{ from: Date; to: Date }> {
  const out: Array<{ from: Date; to: Date }> = []
  let open = false
  moments.forEach((m, i) => {
    if (!hit(m, i)) {
      open = false
      return
    }
    if (open) out[out.length - 1].to = m.at
    else out.push({ from: m.at, to: m.at })
    open = true
  })
  return out
}

/**
 * Projde túru hodinu po hodině a vypíše, na co se cestou narazí. Hlídá se
 * nepříznivá strana ansámblu: co se vypíše, nemusí přijít, ale může.
 */
export function hazardsOf(moments: Moment[]): Hazard[] {
  if (moments.length === 0) return []

  // Promočení se nevrací: jednou mokrý člověk je mokrý po zbytek túry.
  let soaked = 0
  const wet = moments.map((m, i) => {
    if (i > 0) soaked += sumOver([moments[i - 1], m], rainRiskOf)
    return rainRiskOf(m.hour) >= 0.4 || soaked >= 1.5
  })

  const out: Hazard[] = []
  const add = (
    key: HazardKey,
    severe: boolean,
    hit: (m: Moment, i: number) => boolean,
    size: (h: HourPoint) => number,
    text: (worst: HourPoint, hits: HourPoint[]) => { title: string; detail: string },
  ) => {
    if (out.some((h) => h.key === key)) return
    const hits = moments.filter(hit)
    if (hits.length === 0) return
    const worst = hits.reduce((a, b) => (size(b.hour) > size(a.hour) ? b : a))
    out.push({
      key,
      severe,
      ...text(worst.hour, hits.map((m) => m.hour)),
      spans: spansOf(moments, hit),
      whole: hits.length === moments.length,
      place: worst.where.name,
    })
  }

  const top = (hs: HourPoint[], f: (h: HourPoint) => number) => Math.round(Math.max(...hs.map(f)))
  const gusts = (limit: number) => (_: HourPoint, hs: HourPoint[]) => {
    const expected = top(hs, (h) => h.windGusts)
    return {
      title: expected >= limit ? `Nárazy přes ${limit} km/h` : `Nárazy možná přes ${limit} km/h`,
      detail: `čekané ${expected}, může být až ${top(hs, (h) => h.windGustsHigh)} km/h`,
    }
  }
  const fog = (title: string) => (_: HourPoint, hs: HourPoint[]) => {
    const seen = hs.map((h) => h.visibility).filter((v): v is number => v !== null)
    return { title, detail: seen.length ? `nejmíň ${Math.round(Math.min(...seen) / 10) * 10} m` : 'podle mraků ve výšce trasy' }
  }

  add('bourka', true, (m) => m.hour.capeRisk >= 1200 && m.hour.precipitationRisk > 0.2, (h) => h.capeRisk, (w) => ({
    title: 'Bouřky se srážkami',
    detail: `energie pro bouřky až ${Math.round(w.capeRisk)} J/kg`,
  }))
  add('vitr', true, (m) => m.hour.windGustsRisk >= SEVERE.gust, (h) => h.windGustsHigh, gusts(SEVERE.gust))
  add('mlha', true, (m) => m.hour.visibility !== null && m.hour.visibility < SEVERE.visibility, (h) => -(h.visibility ?? 1e9), fog(`Dohlednost pod ${SEVERE.visibility} m`))
  add(
    'podchlazeni',
    true,
    (m, i) => wet[i] && m.hour.apparentTemperatureRisk <= 6 && m.hour.windGustsRisk >= 40,
    (h) => -h.apparentTemperatureRisk,
    (w) => ({ title: 'Mokro, zima a vítr zároveň', detail: `pocitově až ${c(w.apparentTemperatureRisk)}` }),
  )
  add('mraz', true, (m) => m.hour.apparentTemperatureRisk <= -15 && m.hour.windGustsRisk >= 50, (h) => -h.apparentTemperatureRisk, (w) => ({
    title: `Pocitově až ${c(w.apparentTemperatureRisk)}`,
    detail: `skutečná teplota ${c(w.temperature)}, zbytek dělá vítr`,
  }))

  add('bourka', false, (m) => m.hour.capeRisk >= 500, (h) => h.capeRisk, (w) => ({
    title: 'Možné bouřky',
    detail: `energie pro bouřky až ${Math.round(w.capeRisk)} J/kg`,
  }))
  add('vitr', false, (m) => m.hour.windGustsRisk >= 50, (h) => h.windGustsHigh, gusts(50))
  add('mlha', false, (m) => m.fog, (h) => -(h.visibility ?? 1e9), fog('V mraku nebo mlze'))
  add(
    'namraza',
    false,
    (m) => m.hour.freezingLevel !== null && m.hour.freezingLevel < m.where.elevation && rainRiskOf(m.hour) > 0.2,
    rainRiskOf,
    (w) => ({ title: 'Déšť nad hranicí mrazu', detail: `0 °C leží v ${num(Math.round(w.freezingLevel ?? 0))} m` }),
  )
  add('dest', false, (m) => rainRiskOf(m.hour) >= 1, rainRiskOf, (w) => ({
    title: 'Déšť přes 1 mm/h',
    detail: `čekaný ${num(rainOf(w), 1)}, může být až ${num(rainRiskOf(w), 1)} mm/h`,
  }))
  add('snezi', false, (m) => m.hour.snowfallRisk >= 0.5, (h) => h.snowfallRisk, (w) => ({
    title: 'Sněžení',
    detail: `čekané ${num(w.snowfall, 1)}, může být až ${num(w.snowfallRisk, 1)} cm/h`,
  }))
  add('snih', false, (m) => m.hour.snowDepth >= 0.2, (h) => h.snowDepth, (w) => ({
    title: `Na zemi až ${Math.round(w.snowDepth * 100)} cm sněhu`,
    detail: w.snowDepth >= 0.3 ? 'čas chůze s ním už počítá' : 'na čase chůze se skoro nepozná',
  }))
  return out
}
