import { coverAt } from '../lib/clouds'
import type { HourPoint } from '../lib/types'

/** Stupně šedé jako na meteogramu: od náznaku po zataženo. */
const STEPS: Array<[cover: number, alpha: number]> = [
  [90, 0.62],
  [70, 0.47],
  [50, 0.33],
  [30, 0.2],
  [10, 0.09],
]
export const CLOUD_ALPHA = (cover: number) => STEPS.find(([c]) => cover >= c)?.[1] ?? 0

/**
 * Oblačnost po výškách jako obrázek do SVG. Mezi hodinami i hladinami se plynule
 * přechází a výsledek se odstupňuje, takže je vidět tvar mraku.
 *
 * @param at index hodiny (i zlomek) pro sloupec v pixelech
 * @param altitude nadmořská výška pro řádek v pixelech
 */
export function cloudImage(
  hours: HourPoint[],
  width: number,
  height: number,
  at: (x: number) => number,
  altitude: (y: number) => number,
): string | null {
  const W = Math.round(width)
  const H = Math.round(height)
  if (W < 1 || H < 1 || !hours.some((h) => (h.clouds?.length ?? 0) > 1)) return null
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(W, H)
  const rows = Array.from({ length: H }, (_, y) => altitude(y))
  const columns = hours.map((h) => rows.map((m) => coverAt(h, m)))
  for (let x = 0; x < W; x++) {
    const pos = Math.max(0, Math.min(hours.length - 1, at(x)))
    const i = Math.floor(pos)
    const f = pos - i
    const a = columns[i]
    const b = columns[Math.min(hours.length - 1, i + 1)]
    for (let y = 0; y < H; y++) {
      const va = a[y]
      const vb = b[y]
      if (va === null && vb === null) continue
      const cover = (va ?? vb!) * (1 - f) + (vb ?? va!) * f
      const o = (y * W + x) * 4
      img.data[o] = 14
      img.data[o + 1] = 18
      img.data[o + 2] = 16
      img.data[o + 3] = Math.round(CLOUD_ALPHA(cover) * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL()
}

/** Největší oblačnost nad stropem grafu, v procentech. */
export function coverAbove(hour: HourPoint, ceiling: number): number {
  return Math.max(0, ...(hour.clouds ?? []).filter((l) => l.height > ceiling).map((l) => l.cover))
}

/** Strop výškové osy: aspoň dva kilometry nad vrchol, zaokrouhleno na půl kilometru. */
export const ceilingOf = (top: number) => Math.ceil(Math.max(3000, top + 1800) / 500) * 500

/** Barva teploty po třech stupních: modrá pod nulou, jantarová nad ní, u nuly skoro bílá. */
export function tempColor(t: number): string {
  const mix = (a: number[], b: number[], k: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(' ')})`
  const zero = [238, 242, 247]
  return t < 0 ? mix(zero, [58, 104, 222], Math.min(1, -t / 18)) : mix(zero, [255, 170, 70], Math.min(1, t / 27))
}

/** Modrá stupnice pro mapu startů a barva písma, která je na ní čitelná. */
export function scaleColor(k: number): { background: string; color: string } {
  const t = Math.max(0, Math.min(1, k))
  const rgb = [227, 231, 224].map((v, i) => Math.round(v + ([36, 83, 214][i] - v) * t))
  const lin = rgb.map((v) => ((v / 255 + (v > 10 ? 0.055 : 0)) / 1.055) ** 2.4)
  const light = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
  return { background: `rgb(${rgb.join(' ')})`, color: light > 0.18 ? 'var(--ink)' : '#fff' }
}
