import { describe, expect, it } from 'vitest'
import { ensembleModelsFor, fetchForecast } from '../openMeteo'
import { haze, inversionIn } from '../inversion'
import { hazardsOf, inFog } from '../conditions'
import { fetchModels } from '../models'
import type { ForecastSite } from '../types'

/**
 * Open-Meteo má minutový limit a velký dotaz na ansámbl ho umí vyčerpat.
 * Vyčerpaný limit není rozbitá appka, tak ať to nevypadá jako rozbitý test.
 */
async function forecastOrSkip(...args: Parameters<typeof fetchForecast>) {
  try {
    return await fetchForecast(...args)
  } catch (e) {
    if (e instanceof Error && e.message.includes('429')) {
      console.warn('Open-Meteo hlásí limit (429), test přeskočen')
      return null
    }
    throw e
  }
}

const KRKONOSE: ForecastSite[] = [
  { id: 'pec', lat: 50.695, lon: 15.7392, elevation: 762, trackIndex: 0 },
  { id: 'ruzohorky', lat: 50.7104, lon: 15.7499, elevation: 1250, trackIndex: 100 },
  { id: 'snezka', lat: 50.7361, lon: 15.7397, elevation: 1603, trackIndex: 200 },
]
const SNEZKA_WP = { id: 'c', name: 'Sněžka', lat: 50.7361, lon: 15.7397, elevation: 1603 }

describe('výběr ansámblů', () => {
  it('Krkonoše dostanou jemný ICON-D2-EPS', () => {
    expect(ensembleModelsFor(50.74, 15.74)[0]).toBe('icon_d2_eps')
  })
  it('Alpy leží v doméně ICON-D2 taky', () => {
    for (const [lat, lon] of [[46.02, 7.75], [45.92, 6.87]] as const) {
      expect(ensembleModelsFor(lat, lon)).toContain('icon_d2_eps')
    }
  })
  it('Pyreneje jsou mimo, berou ICON-EU', () => {
    expect(ensembleModelsFor(42.7, 0.65)[0]).toBe('icon_eu_eps')
  })
  it('mimo Evropu se sáhne po globálních ansámblech', () => {
    expect(ensembleModelsFor(-33.9, 18.4)).toContain('ecmwf_ifs025')
    expect(ensembleModelsFor(-33.9, 18.4)).not.toContain('icon_d2_eps')
  })
})

describe('živé Open-Meteo', () => {
  it('vrátí sedm dní pro všechny body v jednom kole', { timeout: 40000 }, async () => {
    const f = await forecastOrSkip(KRKONOSE, 7)
    if (!f) return

    expect(f.points).toHaveLength(3)
    expect(f.days).toHaveLength(7)
    expect(f.days[0].sunrise).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    expect(f.days[0].sunset).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    // Dny dozadu se do seznamu dnů nesmějí dostat, i když hodinové řady je mají.
    expect(f.days[0].date >= new Date().toISOString().slice(0, 10)).toBe(true)

    for (const p of f.points) {
      expect(p.hours.length).toBeGreaterThanOrEqual(24 * 8)
      expect(p.spread).toHaveLength(p.hours.length)
    }

    // Nadmořská výška se opravdu promítá: vrchol musí být chladnější než údolí.
    const [pec, ruzova, snezka] = f.points
    const i = snezka.hours.findIndex((h) => h.members > 0) + 12
    expect(snezka.hours[i].temperature).toBeLessThan(pec.hours[i].temperature)
    expect(ruzova.hours[i].temperature).toBeLessThan(pec.hours[i].temperature)

    const h = snezka.hours[i]

    // Oblačnost po výškách: jen na vrcholu, odspodu nahoru, od nížin po cirry.
    const clouds = snezka.hours.filter((x) => (x.clouds?.length ?? 0) >= 8)
    expect(clouds.length).toBeGreaterThan(24 * 6)
    expect(pec.hours.every((x) => (x.clouds?.length ?? 0) === 0)).toBe(true)
    const c = clouds[0].clouds!
    for (let k = 1; k < c.length; k++) expect(c[k].height).toBeGreaterThan(c[k - 1].height)
    expect(c[0].height).toBeLessThan(600)
    expect(c.at(-1)!.height).toBeGreaterThan(8000)
    expect(c.every((l) => l.cover >= 0 && l.cover <= 100)).toBe(true)

    // Na hřebeni se vítr dorovná na volnou atmosféru; v údolí ne.
    const ridge = snezka.hours.filter((x) => x.ridgeWind).length / snezka.hours.length
    console.log(`vítr dopočtený z volné atmosféry na Sněžce: ${Math.round(ridge * 100)} % hodin`)
    expect(ridge).toBeGreaterThan(0.5)
    expect(pec.hours.some((x) => x.ridgeWind)).toBe(false)

    if (f.ensembles.length === 0) {
      console.warn('ansámbl nedorazil (minutový limit API), zbytek testu přeskočen')
      return
    }

    // Ansámbl dorazil a má desítky členů, ne čtyři modely.
    expect(h.members).toBeGreaterThan(20)
    expect(snezka.spread[i].members).toBe(h.members)

    // Riziková hodnota je vždycky ta horší z jemného modelu a kvantilu ansámblu.
    expect(h.precipitationRisk).toBeGreaterThanOrEqual(h.precipitation)
    expect(h.windGustsRisk).toBeGreaterThanOrEqual(h.windGusts)
    expect(h.windGustsHigh).toBeGreaterThanOrEqual(h.windGustsRisk)
    expect(h.apparentTemperatureRisk).toBeLessThanOrEqual(h.apparentTemperature)
    expect(h.precipitationProbability).toBeGreaterThanOrEqual(0)
    expect(h.precipitationProbability).toBeLessThanOrEqual(100)

    // Výpis jevů hodinu z živých dat unese a nikdy neřekne nic bez doby a místa.
    const jevy = hazardsOf([{ at: new Date(h.time), where: SNEZKA_WP, hour: h, fog: inFog(h, SNEZKA_WP.elevation) }])
    expect(jevy.every((j) => j.spans.length > 0 && j.place === 'Sněžka')).toBe(true)

    // Oblačnost po vrstvách a UV musí dorazit — bez nich nejde východ a západ.
    expect(h.cloudLow + h.cloudMid + h.cloudHigh).toBeGreaterThanOrEqual(0)
    expect(Number.isFinite(h.uvIndex)).toBe(true)

    // Teplotní profil: sedm hladin, odspodu nahoru, s rozumnými výškami.
    expect(h.levels.length).toBeGreaterThanOrEqual(5)
    for (let k = 1; k < h.levels.length; k++) {
      expect(h.levels[k].height).toBeGreaterThan(h.levels[k - 1].height)
    }
    expect(h.levels[0].height).toBeLessThan(600)
    expect(h.levels.at(-1)!.height).toBeGreaterThan(1500)
    // Inverze buď je, nebo není — obojí je platná odpověď, ale ne nesmysl.
    const inverze = inversionIn(h.levels)
    if (inverze) {
      expect(inverze.topM).toBeGreaterThan(inverze.baseM)
      expect(inverze.strengthK).toBeGreaterThan(0)
    }
    console.log(
      `profil na Sněžce: ${h.levels.map((l) => `${Math.round(l.height)}m ${l.temperature.toFixed(1)}°`).join(' · ')}` +
        ` → ${inverze ? `inverze do ${inverze.topM} m` : 'bez inverze'}`,
    )

    // Zákal dorazí na pár dní dopředu, dál ne — a to se nesmí tvářit jako nula.
    const sAerosolem = snezka.hours.filter((x) => x.aerosol !== null)
    expect(sAerosolem.length).toBeGreaterThan(24)
    const z = haze(sAerosolem[0])!
    expect(z.rangeKm).toBeGreaterThan(8)
    console.log(`zákal: ${sAerosolem[0].aerosol} → ${z.rangeKm} km, ${z.label}`)
  })

  it('rozptyl ansámblu roste s předstihem, ne naopak', { timeout: 40000 }, async () => {
    const f = await forecastOrSkip([KRKONOSE[2]], 7)
    if (!f) return
    if (f.ensembles.length === 0) {
      console.warn('ansámbl nedorazil (minutový limit API), test přeskočen')
      return
    }
    const p = f.points[0]
    const now = p.hours.findIndex((h) => new Date(h.time) >= new Date())

    const meanWidth = (from: number, to: number) => {
      const xs = p.spread
        .slice(from, to)
        .filter((s) => s.members > 0)
        .map((s) => s.temperature)
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0
    }
    const zitra = meanWidth(now, now + 24)
    const zaTyden = meanWidth(now + 120, now + 168)

    // Tohle je celý důvod, proč se opustilo porovnávání různě jemných modelů:
    // tam „shoda" s předstihem rostla, protože jemné modely prostě přestaly
    // vracet data a zbyly dva globály blízko sebe.
    console.log(`šířka p10—p90 teploty: zítra ${zitra.toFixed(1)} °C, za týden ${zaTyden.toFixed(1)} °C`)
    expect(zaTyden).toBeGreaterThan(zitra)
  })
})

describe('modely vedle sebe na živo', () => {
  it('Sněžku pokrývá aspoň osm modelů a teploty jsou rozumné', { timeout: 30000 }, async () => {
    const set = await fetchModels(SNEZKA_WP).catch((e: Error) => {
      if (e.message.includes('429')) return null
      throw e
    })
    if (!set) return console.warn('Open-Meteo hlásí limit (429), test přeskočen')
    expect(set.series.length).toBeGreaterThanOrEqual(8)
    expect(set.time).toHaveLength(168)
    for (const s of set.series) {
      const t = s.temperature.filter((v) => v !== null)
      expect(t.length).toBeGreaterThan(24)
      expect(Math.min(...t)).toBeGreaterThan(-45)
      expect(Math.max(...t)).toBeLessThan(35)
    }
  })
})
