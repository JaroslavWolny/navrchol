import { destination, ELEVATION_URL } from './horizon'
import type { ForecastSite } from './types'

const RING_KM = 1
const BEARINGS = [0, 45, 90, 135, 180, 225, 270, 315]
/** Kolik souřadnic snese jeden dotaz na výšky: 12 míst po osmi bodech. */
const MAX_PROBED = 12

/**
 * O kolik metrů místo vyčnívá nad terén v okruhu jednoho kilometru.
 *
 * Nadmořská výška sama neřekne, jestli na místě fouká jako na vrcholu: Labská bouda
 * a Sněžka jsou obě nad hranicí lesa, ale plošina má nad okolím −8 m a vrchol 366 m.
 * Null = výšky se nestáhly; volající pak má počítat s horší variantou.
 */
export async function fetchProminence(sites: ForecastSite[], signal?: AbortSignal): Promise<Array<number | null>> {
  const none = sites.map(() => null)
  if (sites.length === 0 || sites.length > MAX_PROBED) return none
  const ring = sites.flatMap((s) => BEARINGS.map((b) => destination(s, b, RING_KM)))
  try {
    const res = await fetch(
      `${ELEVATION_URL}?latitude=${ring.map((p) => p.lat.toFixed(5)).join(',')}` +
        `&longitude=${ring.map((p) => p.lon.toFixed(5)).join(',')}`,
      { signal },
    )
    if (!res.ok) return none
    const { elevation } = (await res.json()) as { elevation?: number[] }
    if (elevation?.length !== ring.length) return none
    return sites.map((s, i) => {
      const around = elevation.slice(i * BEARINGS.length, (i + 1) * BEARINGS.length)
      return Math.round(s.elevation - around.reduce((a, b) => a + b, 0) / around.length)
    })
  } catch {
    return none
  }
}
