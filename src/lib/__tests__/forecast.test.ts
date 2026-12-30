import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchForecast, ridgeWindOf } from '../openMeteo'
import { rainRiskOf } from '../conditions'
import { fetchProminence } from '../terrain'
import type { ForecastSite } from '../types'

const VRCHOL: ForecastSite = { id: 's0', lat: 50.7361, lon: 15.7397, elevation: 1600, trackIndex: 0 }

interface Stub {
  aladin?: Record<string, number> | null
  around?: number | null
  cloud?: number
}

/** Jedna hodina: best_match 0 °C a 36 km/h, ve výšce vrcholu fouká 72 km/h. */
function stubApi({ aladin = null, around = 1200, cloud = 0 }: Stub) {
  const time = ['2026-12-30T10:00']
  const reply = (hourly: Record<string, unknown>) => ({ latitude: 0, longitude: 0, elevation: 1600, hourly: { time, ...hourly } })
  const free: Record<string, number[]> = {}
  for (const [hpa, height] of [[900, 900], [850, 1400], [800, 1900], [700, 3000], [600, 4200]]) {
    free[`geopotential_height_${hpa}hPa`] = [height]
    free[`wind_speed_${hpa}hPa`] = [72]
    free[`cloud_cover_${hpa}hPa`] = [cloud]
  }
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
    const fail = { ok: false, status: 400, json: async () => ({}) }
    if (url.pathname.endsWith('/elevation')) {
      return around === null ? fail : ok({ elevation: url.searchParams.get('latitude')!.split(',').map(() => around) })
    }
    if (url.searchParams.get('models')?.startsWith('chmi')) {
      return aladin ? ok(reply(Object.fromEntries(Object.entries(aladin).map(([k, v]) => [k, [v]])))) : fail
    }
    if (url.searchParams.get('hourly')?.includes('wind_speed_850hPa')) return ok(reply(free))
    if (url.searchParams.get('hourly')?.includes('temperature_2m')) {
      return ok(
        reply({
          temperature_2m: [0], apparent_temperature: [-8], precipitation: [1], snowfall: [0],
          wind_speed_10m: [36], wind_gusts_10m: [50], visibility: [20000],
        }),
      )
    }
    return fail
  })
}

const hour = async () => (await fetchForecast([VRCHOL], 7)).points[0].hours[0]

afterEach(() => vi.unstubAllGlobals())

describe('vítr podle toho, jak místo vyčnívá', () => {
  it('plošina nad lesem zůstane u modelu, vrchol dostane volnou atmosféru', () => {
    expect(ridgeWindOf(20, 60, -8).wind).toBe(20)
    expect(ridgeWindOf(20, 60, 400).wind).toBe(60)
    expect(ridgeWindOf(20, 60, 250).wind).toBe(40)
  })

  it('nárazy se dorovnají dřív než průměrný vítr', () => {
    const r = ridgeWindOf(20, 60, 200)
    expect(r.wind).toBeCloseTo(20 + 40 / 3, 5)
    expect(r.gusts).toBeCloseTo(1.7 * 60, 5)
  })

  it('neznámé převýšení počítá s vrcholem, ne s plošinou', () => {
    expect(ridgeWindOf(20, 60, null)).toEqual(ridgeWindOf(20, 60, 1000))
  })

  it('převýšení je rozdíl proti průměru okolí a výpadek ho nevymyslí', async () => {
    stubApi({ around: 1234 })
    expect(await fetchProminence([VRCHOL])).toEqual([366])
    stubApi({ around: null })
    expect(await fetchProminence([VRCHOL])).toEqual([null])
  })
})

describe('složení předpovědi', () => {
  it('pocitová teplota počítá s větrem na hřebeni', async () => {
    stubApi({})
    const h = await hour()
    expect(h.windSpeed).toBe(72)
    // O 36 km/h (10 m/s) víc větru je o 7 °C míň.
    expect(h.apparentTemperature).toBeCloseTo(-15, 5)
    expect(h.temperature).toBe(0)
  })

  it('ukazuje průměr dvou modelů, riziko bere z horšího', async () => {
    stubApi({ around: 1600, aladin: { temperature_2m: 2, precipitation: 3, snowfall: 0, wind_gusts_10m: 90 } })
    const h = await hour()
    expect(h.temperature).toBe(1)
    expect(h.apparentTemperature).toBeCloseTo(-7, 5)
    expect(h.precipitation).toBe(2)
    expect(h.precipitationRisk).toBe(3)
    expect(h.windGusts).toBe(70)
    expect(h.windGustsRisk).toBe(90)
  })

  it('sníh z jednoho modelu nesmaže déšť z druhého', async () => {
    // best_match: 1 mm deště. ALADIN: 1 mm jako sníh.
    stubApi({ around: 1600, aladin: { temperature_2m: 0, precipitation: 1, snowfall: 0.7, wind_gusts_10m: 50 } })
    expect(rainRiskOf(await hour())).toBe(1)
    // ALADIN čeká víc srážek a všechno sníh: horší scénář je sníh, ne déšť.
    stubApi({ around: 1600, aladin: { temperature_2m: 0, precipitation: 3, snowfall: 2.1, wind_gusts_10m: 50 } })
    const h = await hour()
    expect(h.snowfallRisk).toBe(2.1)
    expect(rainRiskOf(h)).toBe(0)
  })

  it('bez ALADINu platí jen první model', async () => {
    stubApi({ around: 1600 })
    const h = await hour()
    expect(h.precipitation).toBe(1)
    expect(h.precipitationRisk).toBe(1)
  })

  it('vrchol v mraku nemá dohlednost dvacet kilometrů, ale ani tvrdý zákaz', async () => {
    stubApi({ cloud: 80 })
    expect(await hour()).toMatchObject({ inCloud: true, visibility: 500 })
    stubApi({ cloud: 20 })
    expect(await hour()).toMatchObject({ inCloud: false, visibility: 20000 })
  })
})
