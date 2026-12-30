import { afterEach, describe, expect, it, vi } from 'vitest'
import { compassPoint, haversine, sunAzimuths } from '../geo'
import {
  exitMinutes,
  formatDuration,
  legsOf,
  planFromTrack,
  planRoute,
  snowFactor,
  snowProfileOf,
  toblerSpeed,
} from '../pace'
import { layersOf, coverAt } from '../clouds'
import { hazardsOf, inFog, rainOf, type HazardKey, type Moment } from '../conditions'
import { cloudsVsTop, describe as inWords, spanText } from '../describe'
import { agreementOf, parseModels } from '../models'
import { assess, daysAt, weekOutlook } from '../plan'
import { DEMO_ROUTE_ID, load } from '../../state/store'
import { scoreSky } from '../sky'
import type { Forecast } from '../openMeteo'
import { withReturn } from '../routing'
import type { Track } from '../routing'
import type { HourPoint, Route, Spread, Waypoint } from '../types'

const PEC: Waypoint = { id: 'a', name: 'Pec pod Sněžkou', lat: 50.6903, lon: 15.7322, elevation: 769 }
const RUZOVA: Waypoint = { id: 'b', name: 'Růžová hora', lat: 50.7253, lon: 15.7397, elevation: 1390 }
const SNEZKA: Waypoint = { id: 'c', name: 'Sněžka', lat: 50.7361, lon: 15.7397, elevation: 1603 }

const route: Route = {
  id: 'r',
  name: 'Sněžka z Pece',
  waypoints: [PEC, RUZOVA, SNEZKA],
  startTime: '07:00',
  pace: 'stredni',
}

/** Klidná hodina bez jediného problému. */
const calm: HourPoint = {
  time: '2026-09-20T09:00',
  temperature: 12,
  apparentTemperature: 11,
  apparentTemperatureRisk: 11,
  precipitation: 0,
  precipitationRisk: 0,
  precipitationProbability: 0,
  snowfall: 0,
  snowfallRisk: 0,
  windSpeed: 8,
  windDirection: 270,
  windGusts: 14,
  windGustsRisk: 14,
  windGustsHigh: 14,
  ridgeWind: false,
  cape: 0,
  capeRisk: 0,
  cloudCover: 20,
  cloudLow: 5,
  cloudMid: 10,
  cloudHigh: 30,
  visibility: 24000,
  freezingLevel: 3200,
  snowDepth: 0,
  humidity: 55,
  uvIndex: 3,
  // Normální profil: teplota klesá o 6,5 °C na kilometr, žádná inverze.
  levels: [
    { height: 200, temperature: 16 },
    { height: 800, temperature: 12 },
    { height: 1500, temperature: 7.5 },
    { height: 2000, temperature: 4 },
  ],
  aerosol: 0.12,
  members: 40,
}

/**
 * Hodina z klidného základu. Rizikové kvantily se dorovnají na ukazovanou hodnotu,
 * ať se v testech nemusí psát každá veličina dvakrát.
 */
const hour = (patch: Partial<HourPoint>): HourPoint => {
  const h = { ...calm, ...patch }
  return {
    ...h,
    apparentTemperatureRisk: patch.apparentTemperatureRisk ?? h.apparentTemperature,
    precipitationRisk: patch.precipitationRisk ?? h.precipitation,
    snowfallRisk: patch.snowfallRisk ?? h.snowfall,
    windGustsRisk: patch.windGustsRisk ?? h.windGusts,
    windGustsHigh: patch.windGustsHigh ?? h.windGusts,
    capeRisk: patch.capeRisk ?? h.cape,
  }
}

const noSpread: Spread = { temperature: 0, windGusts: 0, precipitation: 0, members: 40 }

describe('geo', () => {
  it('Pec–Sněžka je zhruba 5,2 km vzdušnou čarou', () => {
    expect(haversine(PEC, SNEZKA)).toBeGreaterThan(4.8)
    expect(haversine(PEC, SNEZKA)).toBeLessThan(5.6)
  })

  it('u rovnodennosti slunce vychází skoro přesně na východ', () => {
    const { sunrise, sunset } = sunAzimuths(50.74, new Date('2026-09-22T06:00:00Z'))
    expect(Math.abs(sunrise - 90)).toBeLessThan(3)
    expect(Math.abs(sunset - 270)).toBeLessThan(3)
  })

  it('azimut se překládá na světovou stranu', () => {
    expect(compassPoint(92)).toBe('V')
    expect(compassPoint(268)).toBe('Z')
    expect(compassPoint(1)).toBe('S')
  })
})

describe('tempo', () => {
  it('Toblerovo maximum je na mírném klesání, ne na rovině', () => {
    expect(toblerSpeed(-0.05)).toBeCloseTo(6, 5)
    expect(toblerSpeed(0)).toBeLessThan(toblerSpeed(-0.05))
  })

  it('do kopce se jde pomaleji než z kopce', () => {
    expect(toblerSpeed(0.25)).toBeLessThan(toblerSpeed(-0.1))
  })

  it('stoupání a klesání se počítá zvlášť', () => {
    const ls = legsOf(route)
    expect(ls).toHaveLength(2)
    expect(ls.reduce((s, l) => s + l.ascentM, 0)).toBe(834)
    expect(ls.reduce((s, l) => s + l.descentM, 0)).toBe(0)
  })

  it('časy průchodu jdou po sobě a startují v zadanou hodinu', () => {
    const plan = planRoute(route, new Date('2026-09-20T00:00:00'))
    expect(plan.arrivals).toHaveLength(3)
    expect(plan.arrivals[0].at.getHours()).toBe(7)
    expect(plan.arrivals[1].at.getTime()).toBeGreaterThan(plan.arrivals[0].at.getTime())
    expect(plan.arrivals[2].at.getTime()).toBeGreaterThan(plan.arrivals[1].at.getTime())
  })

  it('svižné tempo je rychlejší než pomalé', () => {
    const fast = planRoute({ ...route, pace: 'svizne' }, new Date('2026-09-20T00:00:00'))
    const slow = planRoute({ ...route, pace: 'pomale' }, new Date('2026-09-20T00:00:00'))
    expect(fast.minutes).toBeLessThan(slow.minutes)
  })

  it('délka se formátuje česky', () => {
    expect(formatDuration(260)).toBe('4 h 20 min')
    expect(formatDuration(45)).toBe('45 min')
  })
})

/** Túra po hodinách od osmi: co řádek, to hodina na daném místě. */
const hike = (...rows: Array<[Waypoint, HourPoint]>): Moment[] =>
  rows.map(([where, h], i) => ({
    at: new Date(2026, 8, 20, 8 + i),
    where,
    hour: h,
    fog: inFog(h, where.elevation),
  }))
const found = (moments: Moment[], key: HazardKey) => hazardsOf(moments).find((h) => h.key === key)

describe('na co cestou narazíš', () => {
  it('klidná túra nic nehlásí', () => {
    expect(hazardsOf(hike([PEC, calm], [SNEZKA, calm]))).toEqual([])
    expect(hazardsOf([])).toEqual([])
  })

  it('silný vítr nese čekané i horší číslo, dobu a místo', () => {
    const vitr = found(
      hike([PEC, calm], [SNEZKA, hour({ windGusts: 82, windGustsHigh: 101 })], [RUZOVA, hour({ windGusts: 78 })], [PEC, calm]),
      'vitr',
    )!
    expect(vitr.severe).toBe(true)
    expect(vitr.title).toBe('Nárazy přes 75 km/h')
    expect(vitr.detail).toContain('82')
    expect(vitr.detail).toContain('101')
    expect(vitr.place).toBe('Sněžka')
    expect(vitr.whole).toBe(false)
    expect(spanText(vitr.spans)).toBe('9:00–10:00')
  })

  it('co přijde jen v horší variantě, se tak i nazve', () => {
    const vitr = found(hike([SNEZKA, hour({ windGusts: 60, windGustsRisk: 80, windGustsHigh: 90 })]), 'vitr')!
    expect(vitr.title).toBe('Nárazy možná přes 75 km/h')
  })

  it('slabší vítr je jen poznámka a jev se nikdy nevypíše dvakrát', () => {
    const slabsi = hazardsOf(hike([SNEZKA, hour({ windGusts: 55 })]))
    expect(slabsi).toHaveLength(1)
    expect(slabsi[0].severe).toBe(false)
    const oboje = hazardsOf(hike([PEC, hour({ windGusts: 55 })], [SNEZKA, hour({ windGusts: 90 })]))
    expect(oboje.filter((h) => h.key === 'vitr')).toHaveLength(1)
    expect(oboje[0].severe).toBe(true)
  })

  it('bouřka potřebuje energii i srážky, samotná energie je možnost', () => {
    expect(found(hike([SNEZKA, hour({ cape: 1500, precipitation: 3 })]), 'bourka')!.severe).toBe(true)
    expect(found(hike([SNEZKA, hour({ cape: 1500 })]), 'bourka')!.severe).toBe(false)
    expect(found(hike([SNEZKA, hour({ cape: 300, precipitation: 3 })]), 'bourka')).toBeUndefined()
  })

  it('mokro, zima a vítr se hlásí jen dohromady', () => {
    const spolu = hour({ apparentTemperature: 3, precipitation: 1.5, windGusts: 50 })
    expect(found(hike([SNEZKA, spolu]), 'podchlazeni')?.severe).toBe(true)
    for (const zvlast of [hour({ apparentTemperature: 3, windGusts: 50 }), hour({ apparentTemperature: 3, precipitation: 1.5 }), hour({ precipitation: 1.5, windGusts: 50 })]) {
      expect(found(hike([SNEZKA, zvlast]), 'podchlazeni')).toBeUndefined()
    }
  })

  it('promoklý člověk je mokrý i potom, co přestane pršet', () => {
    const zima = hour({ apparentTemperature: 2, windGusts: 50 })
    const po = found(hike([PEC, hour({ precipitation: 2 })], [SNEZKA, zima]), 'podchlazeni')!
    expect(po.spans).toHaveLength(1)
    expect(po.spans[0].from.getHours()).toBe(9)
    expect(found(hike([PEC, calm], [SNEZKA, zima]), 'podchlazeni')).toBeUndefined()
  })

  it('sníh není déšť', () => {
    // 2 cm sněhu je 2,86 mm vody — po odečtení nezbyde na déšť nic.
    const snezi = hour({ precipitation: 2.9, snowfall: 2, apparentTemperature: -2 })
    expect(rainOf(snezi)).toBe(0)
    expect(found(hike([SNEZKA, snezi]), 'snezi')).toBeDefined()
    expect(found(hike([SNEZKA, snezi]), 'dest')).toBeUndefined()
  })

  it('déšť nad hranicí mrazu, hustá mlha a sníh na zemi', () => {
    expect(found(hike([SNEZKA, hour({ freezingLevel: 900, precipitation: 1.5 })]), 'namraza')).toBeDefined()
    expect(found(hike([PEC, hour({ freezingLevel: 900, precipitation: 1.5 })]), 'namraza')).toBeUndefined()
    expect(found(hike([SNEZKA, hour({ visibility: 120 })]), 'mlha')).toMatchObject({ severe: true, detail: 'nejmíň 120 m', whole: true })
    expect(found(hike([SNEZKA, hour({ snowDepth: 0.71 })]), 'snih')!.title).toBe('Na zemi až 71 cm sněhu')
  })

  it('přerušovaný jev se vypíše po úsecích', () => {
    const f = hour({ visibility: 150 })
    expect(spanText(found(hike([PEC, f], [PEC, calm], [PEC, f], [PEC, f]), 'mlha')!.spans)).toBe('kolem 8:00 a 10:00–11:00')
    expect(spanText(found(hike([PEC, f], [PEC, calm], [PEC, f], [PEC, calm], [PEC, f]), 'mlha')!.spans)).toBe('místy 8:00–12:00')
  })
})

describe('mraky podle výšky', () => {
  const aloft = (...clouds: Array<[number, number]>) => hour({ clouds: clouds.map(([height, cover]) => ({ height, cover })) })
  const inverze = aloft([900, 100], [1200, 100], [1600, 0], [3000, 0])

  it('mezi hladinami se dopočítá, bez hladin je null', () => {
    expect(coverAt(inverze, 1400)).toBeCloseTo(50, 5)
    expect(coverAt(inverze, 500)).toBe(100)
    expect(coverAt(inverze, 9000)).toBe(0)
    expect(coverAt(calm, 1400)).toBeNull()
  })

  it('najde spodek i vršek každé vrstvy', () => {
    expect(layersOf(inverze, 800)).toEqual([{ base: null, top: 1400 }])
    const dve = layersOf(aloft([1000, 0], [2000, 100], [3000, 0], [4000, 0], [5000, 100]), 800)
    expect(dve).toEqual([
      { base: 1500, top: 2500 },
      { base: 4500, top: 5000 },
    ])
    expect(layersOf(aloft([1000, 10], [3000, 20]), 800)).toEqual([])
  })

  it('řekne, kde je mrak vůči vrcholu', () => {
    expect(cloudsVsTop(inverze, 800, 2000)).toContain('Vrchol je nad mrakem')
    expect(cloudsVsTop(inverze, 800, 2000)).toMatch(/600\s?m pod tebou/)
    expect(cloudsVsTop(inverze, 800, 1450)).toContain('těsně u jeho horní hrany')
    expect(cloudsVsTop(inverze, 800, 1000)).toContain('vrchol je v něm')
    const vysoko = aloft([1000, 0], [2000, 0], [3000, 100], [6000, 100])
    expect(cloudsVsTop(vysoko, 800, 1600)).toMatch(/Mraky začínají asi v 2\s500\s?m, 900\s?m nad vrcholem/)
    expect(cloudsVsTop(vysoko, 800, 2450)).toContain('těsně pod jeho spodkem')
    expect(cloudsVsTop(aloft([1000, 20], [3000, 20]), 800, 1600)).toContain('20 %')
    expect(cloudsVsTop(calm, 800, 1600)).toContain('není')
  })

  it('oblačnost ve výšce místa znamená mlhu jen nad hranicí lesa', () => {
    const mrak = aloft([700, 100], [2000, 100])
    expect(inFog(calm, 1600, mrak)).toBe(true)
    expect(inFog(calm, 800, mrak)).toBe(false)
    expect(inFog(hour({ visibility: 400 }), 800, mrak)).toBe(true)
  })
})

describe('modely vedle sebe', () => {
  const time = Array.from({ length: 24 }, (_, i) => `2026-09-20T${String(i).padStart(2, '0')}:00`)
  const col = (f: (i: number) => number | null) => time.map((_, i) => f(i))
  const set = parseModels({
    time: time as never,
    temperature_2m_icon_d2: col(() => 4),
    precipitation_icon_d2: col((i) => (i === 10 ? 3 : 0)),
    temperature_2m_ecmwf_ifs: col(() => 8),
    precipitation_ecmwf_ifs: col(() => 0),
    // Krátký model: na odpoledne už nedosáhne.
    temperature_2m_icon_eu: col((i) => (i < 9 ? 1 : null)),
    precipitation_icon_eu: col((i) => (i < 9 ? 5 : null)),
    temperature_2m_gfs_global: col(() => null),
  })
  const at = (h: number) => new Date(2026, 8, 20, h)

  it('model bez dat pro místo se vynechá', () => {
    expect(set.series.map((s) => s.id)).toEqual(['icon_d2', 'icon_eu', 'ecmwf_ifs'])
  })

  it('shoda se počítá jen z modelů, které túru pokryjí celou', () => {
    expect(agreementOf(set, at(8), at(14), at(11))).toEqual({ models: 2, wet: 1, total: [0, 3], temperature: [4, 8] })
    expect(agreementOf(set, new Date(2026, 8, 25, 8), new Date(2026, 8, 25, 14), new Date(2026, 8, 25, 11))).toBeNull()
  })
})

describe('barevnost oblohy', () => {
  it('vysoká oblačnost kolem poloviny a čistý obzor je nejlepší kombinace', () => {
    const r = scoreSky(hour({ cloudHigh: 45, cloudMid: 20, cloudLow: 3 }))
    expect(r.score).toBeGreaterThanOrEqual(75)
    expect(r.label).toBe('paráda')
  })

  it('úplně čistá obloha je fádní', () => {
    const r = scoreSky(hour({ cloudHigh: 0, cloudMid: 0, cloudLow: 0 }))
    expect(r.score).toBeLessThan(55)
    expect(r.reason).toContain('bez mráčku')
  })

  it('nízká oblačnost představení zruší', () => {
    const r = scoreSky(hour({ cloudHigh: 45, cloudMid: 30, cloudLow: 95 }))
    expect(r.score).toBeLessThan(30)
    expect(r.label).toBe('nic moc')
  })

  it('dvě vrstvy blízko ideálu nejsou zataženo, i když dají v součtu skoro sto', () => {
    const r = scoreSky(hour({ cloudHigh: 63, cloudMid: 34, cloudLow: 0 }))
    expect(r.score).toBeGreaterThanOrEqual(75)
    expect(r.reason).not.toContain('Zataženo')
  })

  it('zákal barvy vymyje', () => {
    const cisto = scoreSky(hour({ cloudHigh: 45, cloudMid: 20, cloudLow: 3, visibility: 30000 }))
    const zakal = scoreSky(hour({ cloudHigh: 45, cloudMid: 20, cloudLow: 3, visibility: 4000 }))
    expect(zakal.score).toBeLessThan(cisto.score)
  })
})

describe('sníh', () => {
  it('prošlapávání zpomalí tempo', () => {
    expect(snowFactor(0.1)).toBe(1)
    expect(snowFactor(0.5)).toBeLessThan(0.6)

    const track = fakeTrack([PEC, RUZOVA, SNEZKA])
    const bez = planFromTrack(track, route, new Date('2026-09-20T00:00:00'))
    const snih = planFromTrack(
      track,
      route,
      new Date('2026-09-20T00:00:00'),
      snowProfileOf([
        { elevation: 769, depthM: 0 },
        { elevation: 1603, depthM: 0.6 },
      ]),
    )
    expect(snih.minutes).toBeGreaterThan(bez.minutes * 1.3)
  })

  it('sníh se interpoluje podle výšky, ne průměruje přes trasu', () => {
    const profil = snowProfileOf([
      { elevation: 700, depthM: 0 },
      { elevation: 1500, depthM: 0.8 },
    ])
    expect(profil(700)).toBe(0)
    expect(profil(1100)).toBeCloseTo(0.4, 2)
    expect(profil(2000)).toBe(0.8)
  })
})

describe('vzorkování po hodinách', () => {
  const DOLE: Waypoint = { id: 'd', name: 'Parkoviště', lat: 50.0, lon: 15.0, elevation: 600 }
  const NAHORE: Waypoint = { id: 'n', name: 'Hřeben', lat: 50.1, lon: 15.2, elevation: 1400 }
  const dlouha: Route = {
    id: 'dl',
    name: 'Dlouhý výstup',
    waypoints: [DOLE, NAHORE],
    startTime: '07:00',
    pace: 'stredni',
  }

  it('bouřka mezi dvěma body trasy nesmí propadnout sítem', () => {
    const forecast = fakeForecast([DOLE, NAHORE], (i) =>
      i === 9 ? { precipitation: 20, precipitationProbability: 100 } : {},
    )
    const a = assess(dlouha, fakeTrack([DOLE, NAHORE]), forecast, new Date('2026-09-20T07:00:00'))

    // Přesně ta situace, kvůli které vzorkování existuje: v žádném bodě trasy
    // nejsi v devět, takže staré skórování po waypointech tu hodinu nevidělo.
    expect(a.passes.some((p) => p.hour.time === '2026-09-20T09:00')).toBe(false)
    expect(a.samples.some((s) => s.hour.time === '2026-09-20T09:00')).toBe(true)

    expect(a.hazards.find((h) => h.key === 'dest')?.title).toBe('Déšť přes 1 mm/h')
    expect(a.total.rainMm).toBeCloseTo(20, 1)
  })

  it('vzorky pokryjí celou túru bez děr', () => {
    const forecast = fakeForecast([DOLE, NAHORE])
    const a = assess(dlouha, fakeTrack([DOLE, NAHORE]), forecast, new Date('2026-09-20T07:00:00'))
    const end = a.plan.arrivals.at(-1)!.at

    expect(a.samples[0].at.getTime()).toBe(new Date('2026-09-20T07:00:00').getTime())
    expect(a.samples.at(-1)!.at.getTime()).toBe(end.getTime())
    for (let i = 1; i < a.samples.length; i++) {
      const dt = a.samples[i].at.getTime() - a.samples[i - 1].at.getTime()
      expect(dt).toBeGreaterThan(0)
      expect(dt).toBeLessThanOrEqual(3_600_000)
    }
  })

  it('hodina mezi body se pojmenuje úsekem, ne nejbližším bodem', () => {
    const forecast = fakeForecast([DOLE, NAHORE], (i) => (i === 9 ? { windGusts: 60 } : {}))
    const a = assess(dlouha, fakeTrack([DOLE, NAHORE]), forecast, new Date('2026-09-20T07:00:00'))
    const mezi = a.samples.find((s) => s.hour.time === '2026-09-20T09:00')!
    expect(mezi.where.name).toBe('Parkoviště → Hřeben')
    // Výška je ze skutečné trati, takže se pozná hřeben i mezi body.
    expect(mezi.where.elevation).toBeGreaterThan(600)
    expect(mezi.where.elevation).toBeLessThan(1400)
  })

  it('rezerva do tmy a bouřkový obrat se spočítají', () => {
    const forecast = fakeForecast([DOLE, NAHORE], (i) =>
      i >= 13 ? { cape: 900, precipitationProbability: 60 } : {},
    )
    const a = assess(dlouha, fakeTrack([DOLE, NAHORE]), forecast, new Date('2026-09-20T07:00:00'))

    expect(a.daylightReserveMin).not.toBeNull()
    expect(a.daylightReserveMin!).toBeGreaterThan(0)
    expect(a.storm).not.toBeNull()
    expect(a.storm!.from.getHours()).toBe(13)
    // Obrat musí být dřív než bouřka, a to přesně o dobu sestupu pod hranici lesa.
    expect(a.storm!.turnaround.getTime()).toBeLessThan(a.storm!.from.getTime())
    expect(a.storm!.exitMin).toBeGreaterThan(0)
    expect(a.storm!.latestStart.getTime()).toBeLessThan(a.storm!.turnaround.getTime())
  })

  it('co spadlo před startem se sečte za 24 a 48 hodin', () => {
    // Předpověď začíná dva dny před túrou, takže hodiny před startem jsou v řadě.
    // Prší celý první den, pak nic: do 24 h před startem spadne 17 hodin dešťů.
    const forecast = fakeForecast([DOLE, NAHORE], (_i, _w, day) =>
      day === 0 ? { precipitation: 0.5 } : {},
    )
    const a = assess(dlouha, fakeTrack([DOLE, NAHORE]), forecast, new Date('2026-09-20T07:00:00'))
    expect(a.wetGround.mm24).toBeCloseTo(8.5, 1)
    expect(a.wetGround.mm48).toBeCloseTo(12, 1)
  })
})

describe('sestup z hřebene', () => {
  it('bere kratší z obou směrů a nulu, když už jsi dole', () => {
    const points = [
      { lat: 50.0, lon: 15.0, elevation: 800 },
      { lat: 50.01, lon: 15.0, elevation: 1300 },
      { lat: 50.02, lon: 15.0, elevation: 1500 },
      { lat: 50.05, lon: 15.0, elevation: 1450 },
      { lat: 50.06, lon: 15.0, elevation: 900 },
    ]
    const track: Track = {
      points,
      lengthKm: 0,
      ascentM: 0,
      descentM: 0,
      waypointIndices: [0, 2, 4],
      fallback: true,
    }
    const dopredu = exitMinutes(track, 3, 1200, 'stredni')
    const dozadu = exitMinutes(track, 1, 1200, 'stredni')
    expect(exitMinutes(track, 0, 1200, 'stredni')).toBe(0)
    expect(dopredu).toBeGreaterThan(0)
    expect(dozadu).toBeGreaterThan(0)
    // Z bodu 1 je blíž dolů zpátky na začátek než dopředu přes vrchol.
    expect(dozadu).toBeLessThan(dopredu)
  })
})

/**
 * Předpověď z ruky: čtyři dny po hodinách od půlnoci, stejná ve všech bodech,
 * dokud si patch neřekne o jinou hodinu. Index hodiny je hodina v rámci dne.
 */
function fakeForecast(
  waypoints: Waypoint[],
  patchAt: (hourOfDay: number, w: Waypoint, dayIndex: number) => Partial<HourPoint> = () => ({}),
): Forecast {
  const days = ['2026-09-19', '2026-09-20', '2026-09-21']
  // Místa předpovědi leží v bodech trasy — fakeTrack je dává po dvaceti bodech trati.
  const sites = waypoints.map((w, i) => ({ id: `s${i}`, lat: w.lat, lon: w.lon, elevation: w.elevation, trackIndex: i * 20 }))
  const points = waypoints.map((w, k) => {
    const hours: HourPoint[] = []
    const spread: Spread[] = []
    for (let d = 0; d < days.length; d++) {
      for (let i = 0; i < 24; i++) {
        hours.push(hour({ time: `${days[d]}T${String(i).padStart(2, '0')}:00`, ...patchAt(i, w, d) }))
        spread.push(noSpread)
      }
    }
    return { siteId: sites[k].id, hours, spread }
  })
  return {
    sites,
    points,
    days: days.map((date) => ({ date, sunrise: `${date}T06:30`, sunset: `${date}T19:00` })),
    fetchedAt: Date.now(),
    ensembles: ['icon_d2_eps'],
  }
}

/** Trať jako lomená čára přes body trasy, s body mezi nimi. */
function fakeTrack(waypoints: Waypoint[]): Track {
  const points: Array<{ lat: number; lon: number; elevation: number }> = []
  const waypointIndices: number[] = []
  const STEPS = 20
  waypoints.forEach((w, i) => {
    waypointIndices.push(points.length)
    points.push({ lat: w.lat, lon: w.lon, elevation: w.elevation })
    const next = waypoints[i + 1]
    if (!next) return
    for (let s = 1; s < STEPS; s++) {
      const t = s / STEPS
      points.push({
        lat: w.lat + (next.lat - w.lat) * t,
        lon: w.lon + (next.lon - w.lon) * t,
        elevation: w.elevation + (next.elevation - w.elevation) * t,
      })
    }
  })
  return { points, lengthKm: 0, ascentM: 0, descentM: 0, waypointIndices, fallback: true }
}

describe('tam a zpět', () => {
  const DOLE: Waypoint = { id: 'd', name: 'Parkoviště', lat: 50.0, lon: 15.0, elevation: 600 }
  const NAHORE: Waypoint = { id: 'n', name: 'Hřeben', lat: 50.1, lon: 15.2, elevation: 1400 }
  const tam: Route = {
    id: 'tz',
    name: 'Výstup',
    waypoints: [DOLE, NAHORE],
    startTime: '07:00',
    pace: 'stredni',
  }
  const zpet: Route = { ...tam, roundTrip: true }

  it('trať se zrcadlí a body zůstanou na správných místech', () => {
    const jednosmerna = fakeTrack([DOLE, NAHORE])
    const obousmerna = withReturn(jednosmerna)

    expect(obousmerna.points).toHaveLength(jednosmerna.points.length * 2 - 1)
    expect(obousmerna.lengthKm).toBeCloseTo(jednosmerna.lengthKm * 2, 6)
    // Co se vystoupá, to se i sejde.
    expect(obousmerna.ascentM).toBe(jednosmerna.ascentM + jednosmerna.descentM)
    expect(obousmerna.descentM).toBe(obousmerna.ascentM)

    // Obrátka je jeden bod, ne dva: dva body tam → tři průchody celkem.
    expect(obousmerna.waypointIndices).toHaveLength(3)
    const [start, vrchol, navrat] = obousmerna.waypointIndices
    expect(start).toBe(0)
    expect(obousmerna.points[vrchol].elevation).toBe(1400)
    expect(obousmerna.points[navrat].elevation).toBe(600)
    expect(navrat).toBe(obousmerna.points.length - 1)
  })

  it('cesta zpátky se započítá do času i do bodů průchodu', () => {
    const forecast = fakeForecast([DOLE, NAHORE])
    const a = assess(tam, fakeTrack([DOLE, NAHORE]), forecast, new Date('2026-09-20T07:00:00'))
    const b = assess(zpet, withReturn(fakeTrack([DOLE, NAHORE])), forecast, new Date('2026-09-20T07:00:00'))

    expect(a.passes).toHaveLength(2)
    expect(b.passes).toHaveLength(3)
    // Sestup je rychlejší než výstup, takže návrat čas nezdvojnásobí, ale musí
    // ho výrazně prodloužit — a rezerva do tmy o stejný kus spadnout.
    expect(b.plan.minutes).toBeGreaterThan(a.plan.minutes * 1.5)
    expect(b.daylightReserveMin!).toBeLessThan(a.daylightReserveMin! - 60)
    expect(b.samples.length).toBeGreaterThan(a.samples.length)
  })

  it('odpolední bouřka na sestupu se vypíše až s návratem', () => {
    // Nahoře jsi kolem desáté, dole zpátky odpoledne. Bouřka ve 13:00 potká
    // jen toho, kdo počítá i cestu zpátky.
    const forecast = fakeForecast([DOLE, NAHORE], (i) =>
      i === 13 ? { cape: 1500, precipitation: 3, precipitationProbability: 90 } : {},
    )
    const track = fakeTrack([DOLE, NAHORE])
    const jenTam = assess(tam, track, forecast, new Date('2026-09-20T07:00:00'))
    const iZpet = assess(zpet, withReturn(track), forecast, new Date('2026-09-20T07:00:00'))

    expect(jenTam.samples.some((s) => s.hour.time === '2026-09-20T13:00')).toBe(false)
    expect(iZpet.samples.some((s) => s.hour.time === '2026-09-20T13:00')).toBe(true)
    expect(jenTam.hazards.some((h) => h.key === 'bourka')).toBe(false)
    expect(iZpet.hazards.some((h) => h.key === 'bourka' && h.severe)).toBe(true)
  })
})

describe('starty v týdnu', () => {
  const DOLE: Waypoint = { id: 'd', name: 'Parkoviště', lat: 50.0, lon: 15.0, elevation: 600 }
  const NAHORE: Waypoint = { id: 'n', name: 'Hřeben', lat: 50.1, lon: 15.2, elevation: 1400 }
  const trasa: Route = { id: 't', name: 'T', waypoints: [DOLE, NAHORE], startTime: '07:00', pace: 'stredni', roundTrip: true }
  const track = withReturn(fakeTrack([DOLE, NAHORE]))
  afterEach(() => vi.useRealTimers())

  it('návrat po tmě se jen označí, neschová', () => {
    vi.useFakeTimers({ now: new Date('2026-09-19T00:00') })
    const week = weekOutlook(trasa, track, fakeForecast([DOLE, NAHORE], (i) => ({ windGusts: i })))
    const den = week[1]
    // V noci se nestartuje, od hodiny před východem do západu ano.
    expect(den.starts[4]).toBeNull()
    expect(den.starts[7]).toMatchObject({ dark: false })
    expect(den.starts[18]).toMatchObject({ dark: true })
    expect(den.starts[19]).toMatchObject({ dark: true })
    expect(den.starts[20]).toBeNull()
    // Číslo platí pro celou túru, ne pro hodinu startu.
    expect(den.starts[7]!.gust).toBeGreaterThan(10)
    // Poslední den: co přesáhne konec předpovědi, se nedomýšlí.
    expect(week[2].starts[18]).toBeNull()
  })

  it('dny ve stejný čas: co už proběhlo, je prázdné', () => {
    vi.useFakeTimers({ now: new Date('2026-09-19T09:00') })
    const days = daysAt(trasa, track, fakeForecast([DOLE, NAHORE]), { h: 7, m: 30 })
    expect(days.map((d) => d.outlook?.start.getHours() ?? null)).toEqual([null, 7, 7])
    expect(days[1].outlook!.start.getMinutes()).toBe(30)
    expect(days[1].outlook!.top.elevation).toBe(1400)
  })

  it('popis slovy sedí na data', () => {
    const forecast = fakeForecast([DOLE, NAHORE], (i) => (i === 9 ? { precipitation: 2, windGusts: 40 } : {}))
    const a = assess(trasa, track, forecast, new Date('2026-09-20T07:00:00'))
    const slova = Object.fromEntries(inWords(a, forecast.points[1].hours, 600).map((x) => [x.label, x.text]))
    expect(Object.keys(slova)).toEqual(['Mraky', 'Srážky', 'Vítr', 'Teplota'])
    expect(slova['Srážky']).toMatch(/^Za túru 2,0 mm deště/)
    expect(slova['Vítr']).toMatch(/40 km\/h v\s9:00/)
    const sucho = assess(trasa, track, fakeForecast([DOLE, NAHORE]), new Date('2026-09-20T07:00:00'))
    expect(inWords(sucho, [], 600)[1].text).toMatch(/^Sucho/)
  })
})

describe('uložená data', () => {
  // Testy běží v Node, kde localStorage není. Stačí ale to, co store používá.
  const pamet: Record<string, string> = {}
  globalThis.localStorage = {
    getItem: (k: string) => pamet[k] ?? null,
    setItem: (k: string, v: string) => {
      pamet[k] = v
    },
    removeItem: (k: string) => delete pamet[k],
    clear: () => Object.keys(pamet).forEach((k) => delete pamet[k]),
    key: () => null,
    length: 0,
  } as Storage

  it('ukázková trasa se překlopí na tam a zpět, vlastní zůstanou', () => {
    const stara: Route = { ...route, id: DEMO_ROUTE_ID, roundTrip: undefined }
    const vlastni: Route = { ...route, id: 'moje', roundTrip: undefined }
    const rucne: Route = { ...route, id: DEMO_ROUTE_ID, roundTrip: false }

    localStorage.setItem(
      'navrchol.v1',
      JSON.stringify({ routes: [stara, vlastni, rucne], activeRouteId: DEMO_ROUTE_ID }),
    )
    const [a, b, c] = load().routes
    expect(a.roundTrip).toBe(true)
    expect(b.roundTrip).toBeUndefined()
    // Kdo si ukázku vědomě přepnul na jednosměrnou, tomu to appka nepřepíše.
    expect(c.roundTrip).toBe(false)
    localStorage.clear()
  })

  it('nastavení ze starší verze, kde se ještě hodnotilo, nespadne a zákazy se zahodí', () => {
    localStorage.setItem(
      'navrchol.v1',
      JSON.stringify({ settings: { paceScale: 1.2, prefs: { comfort: { dest: 'nevadi' }, bansOff: ['mlha'] } } }),
    )
    expect(load().settings).toEqual({ paceScale: 1.2, calibratedFrom: undefined })
    expect(load().settings).not.toHaveProperty('prefs')
    localStorage.clear()
  })

  it('okruh uložený se zapnutým tam a zpět se nejde dvakrát', () => {
    const [start, vrchol] = route.waypoints
    const okruh: Route = { ...route, id: 'okruh', roundTrip: true, waypoints: [start, vrchol, { ...start, id: 'zpet' }] }
    const tamZpet: Route = { ...route, id: 'tam', roundTrip: true }

    localStorage.setItem('navrchol.v1', JSON.stringify({ routes: [okruh, tamZpet], activeRouteId: 'okruh' }))
    const [a, b] = load().routes
    expect(a.roundTrip).toBe(false)
    expect(b.roundTrip).toBe(true)
    localStorage.clear()
  })
})
