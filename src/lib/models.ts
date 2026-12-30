import { buildUrl, FORECAST_URL, getJson } from './openMeteo'

/**
 * Modely vedle sebe pro jedno místo. Slouží k porovnání, ne k výpočtu: čísla
 * v appce dál stojí na jemném modelu a ansámblu. Model, který na místo nedosáhne,
 * API vynechá.
 */
export const MODELS = [
  { id: 'icon_d2', name: 'ICON-D2', note: 'DWD · 2 km' },
  { id: 'chmi_aladin_central_europe_2km', name: 'ALADIN', note: 'ČHMÚ · 2 km' },
  { id: 'dmi_harmonie_arome_europe', name: 'HARMONIE', note: 'DMI · 2 km' },
  { id: 'knmi_harmonie_arome_europe', name: 'HARMONIE', note: 'KNMI · 5 km' },
  { id: 'icon_eu', name: 'ICON-EU', note: 'DWD · 7 km' },
  { id: 'ecmwf_ifs', name: 'ECMWF', note: 'IFS · 9 km' },
  { id: 'ukmo_global_deterministic_10km', name: 'UKMO', note: 'Brit. · 10 km' },
  { id: 'meteofrance_arpege_europe', name: 'ARPEGE', note: 'Franc. · 11 km' },
  { id: 'icon_global', name: 'ICON', note: 'DWD · 11 km' },
  { id: 'gfs_global', name: 'GFS', note: 'USA · 13 km' },
  { id: 'gem_global', name: 'GEM', note: 'Kanada · 15 km' },
  { id: 'ecmwf_aifs025_single', name: 'AIFS', note: 'AI · 28 km' },
] as const

export interface ModelSeries {
  id: string
  name: string
  note: string
  temperature: Array<number | null>
  /** mm/h */
  precipitation: Array<number | null>
  /** cm/h */
  snowfall: Array<number | null>
  cloudCover: Array<number | null>
}

export interface ModelSet {
  time: string[]
  series: ModelSeries[]
  fetchedAt: number
}

const VARS = ['temperature_2m', 'precipitation', 'snowfall', 'cloud_cover'] as const

const cache = new Map<string, ModelSet>()
const FRESH_MS = 3_600_000

export async function fetchModels(site: { lat: number; lon: number; elevation: number }): Promise<ModelSet> {
  const key = `${site.lat.toFixed(4)},${site.lon.toFixed(4)},${Math.round(site.elevation)}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.fetchedAt < FRESH_MS) return hit

  const raw = (await getJson(
    buildUrl(FORECAST_URL, {
      latitude: site.lat.toFixed(5),
      longitude: site.lon.toFixed(5),
      // Všechny modely se přepočítají na stejnou výšku, jinak by se porovnával terén.
      elevation: String(Math.round(site.elevation)),
      hourly: VARS.join(','),
      models: MODELS.map((m) => m.id).join(','),
      forecast_days: '7',
      timezone: 'auto',
    }),
  )) as { hourly: Record<string, Array<number | null>> & { time: string[] } }

  const set = parseModels(raw.hourly)
  cache.set(key, set)
  return set
}

export function parseModels(hourly: Record<string, Array<number | null>> & { time: string[] }): ModelSet {
  const series = MODELS.flatMap((m) => {
    const col = (v: (typeof VARS)[number]) => hourly[`${v}_${m.id}`] ?? []
    const temperature = col('temperature_2m')
    if (!temperature.some((t) => t !== null)) return []
    return [{ ...m, temperature, precipitation: col('precipitation'), snowfall: col('snowfall'), cloudCover: col('cloud_cover') }]
  })
  return { time: hourly.time, series, fetchedAt: Date.now() }
}

export interface ModelAgreement {
  /** Kolik modelů túru celou pokrývá. */
  models: number
  /** Kolika z nich na ní spadne aspoň 0,2 mm. */
  wet: number
  /** Nejmenší a největší úhrn srážek (mm vody) za túru. */
  total: [number, number]
  /** Rozpětí teplot v hodinu, kdy je člověk nahoře. */
  temperature: [number, number]
}

/** Co modely říkají o jedné túře. Null = nikdo tak daleko nedosáhne. */
export function agreementOf(set: ModelSet, start: Date, end: Date, topAt: Date): ModelAgreement | null {
  const t0 = new Date(set.time[0]).getTime()
  const i = (d: Date) => Math.round((d.getTime() - t0) / 3_600_000)
  const from = i(start)
  const to = Math.max(from + 1, i(end))
  const usable = set.series.filter((s) => {
    const part = s.precipitation.slice(from, to)
    return from >= 0 && part.length === to - from && part.every((v) => v !== null) && s.temperature[i(topAt)] != null
  })
  if (usable.length === 0) return null
  const totals = usable.map((s) => s.precipitation.slice(from, to).reduce<number>((a, v) => a + (v ?? 0), 0))
  const temps = usable.map((s) => s.temperature[i(topAt)]!)
  return {
    models: usable.length,
    wet: totals.filter((v) => v >= 0.2).length,
    total: [Math.min(...totals), Math.max(...totals)],
    temperature: [Math.min(...temps), Math.max(...temps)],
  }
}
