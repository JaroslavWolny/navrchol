import { useEffect, useState } from 'react'
import { fetchModels, type ModelSet } from '../lib/models'

/** Modely vedle sebe se stahují až tehdy, když se na ně člověk podívá. */
export function useModels(site: { lat: number; lon: number; elevation: number } | null, enabled: boolean) {
  const [state, setState] = useState<{ key: string; set: ModelSet | null; error: boolean } | null>(null)
  const [nonce, setNonce] = useState(0)
  const key = site ? `${site.lat},${site.lon},${site.elevation}` : ''

  useEffect(() => {
    if (!enabled || !site) return
    let alive = true
    fetchModels(site).then(
      (set) => alive && setState({ key, set, error: false }),
      () => alive && setState({ key, set: null, error: true }),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, nonce])

  // Data cizí trasy ven nejdou ani na jeden render.
  const mine = state?.key === key ? state : null
  return {
    set: mine?.set ?? null,
    error: mine?.error ?? false,
    retry: () => {
      setState(null)
      setNonce((n) => n + 1)
    },
  }
}
