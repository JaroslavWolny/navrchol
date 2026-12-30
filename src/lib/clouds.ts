import type { HourPoint } from './types'

/** Od kolika procent oblačnosti v hladině se bere, že tam leží mrak. */
const LAYER_COVER = 50

export interface CloudLayer {
  /** Spodek v m n. m.; null = sahá až na dno údolí. */
  base: number | null
  top: number
}

/** Oblačnost (%) v dané nadmořské výšce. Null = hladiny nedorazily. */
export function coverAt(hour: HourPoint, elevation: number): number | null {
  const levels = hour.clouds
  if (!levels || levels.length < 2) return null
  if (elevation <= levels[0].height) return levels[0].cover
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i - 1]
    const b = levels[i]
    if (elevation <= b.height) {
      return a.cover + ((b.cover - a.cover) * (elevation - a.height)) / Math.max(1, b.height - a.height)
    }
  }
  return levels[levels.length - 1].cover
}

/**
 * Vrstvy mraků nade dnem údolí. Hladiny modelu jsou v horách 400–1 000 m od sebe,
 * takže hrana je odhad mezi nimi, ne měření.
 */
export function layersOf(hour: HourPoint, ground: number): CloudLayer[] {
  const levels = hour.clouds
  if (!levels || levels.length < 2) return []
  const above = [
    { height: ground, cover: coverAt(hour, ground) ?? 0 },
    ...levels.filter((l) => l.height > ground),
  ]
  const out: CloudLayer[] = []
  let base: number | null | undefined = above[0].cover >= LAYER_COVER ? null : undefined
  for (let i = 1; i < above.length; i++) {
    const a = above[i - 1]
    const b = above[i]
    if (a.cover >= LAYER_COVER === b.cover >= LAYER_COVER) continue
    const edge = a.height + ((b.height - a.height) * (LAYER_COVER - a.cover)) / (b.cover - a.cover)
    if (base === undefined) base = edge
    else {
      out.push({ base, top: edge })
      base = undefined
    }
  }
  if (base !== undefined) out.push({ base, top: above[above.length - 1].height })
  return out
}
