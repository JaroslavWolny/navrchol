/**
 * Nad touto výškou bereme místo jako exponované: v českých horách zhruba hranice
 * lesa, odkud se před bouřkou ani větrem nemáš kam schovat.
 */
export const EXPOSED_ABOVE_M = 1200

/** Sníh se hlásí v centimetrech, srážky v milimetrech vody. Open-Meteo drží poměr 1 : 0,7. */
export const SNOW_CM_PER_MM = 0.7

/**
 * Od kolika do kolika metrů nad okolím (viz terrain.ts) se vítr dorovnává na volnou
 * atmosféru: pod dolní mezí vůbec, nad horní celý. Změřeno na sedmi stanicích ČHMÚ,
 * červenec—prosinec 2026: Labská bouda (−8 m) a Luční (−32 m) opravu nepotřebují,
 * Praděd (167 m) zčásti, Sněžka (366 m) celou. Nárazy mají rampu strmější schválně —
 * přehlédnutý vichr je horší chyba než planý poplach.
 */
export const RIDGE_WIND_RAMP_M = [100, 400] as const
export const RIDGE_GUST_RAMP_M = [100, 200] as const

/**
 * Nárazy jako násobek větru na hřebeni. Na stanicích ČHMÚ nad 1 200 m vychází medián
 * 1,5 až 2,1; s 1,7 se zachytí 73 % hodin s nárazy nad 75 km/h místo 61 %.
 */
export const RIDGE_GUST_FACTOR = 1.7

/**
 * Oblačnost ve výšce místa, od které je místo v mraku, a dohlednost, která se tam počítá.
 * Přízemní dohlednost z modelu pozná na Pradědu a Lysé hoře 46 % hodin
 * s mlhou, spolu s oblačností ve výšce místa 79 %. Dohlednost je odhad, proto zůstává
 * nad tvrdým zákazem (300 m).
 */
export const IN_CLOUD_COVER = 50
export const IN_CLOUD_VISIBILITY_M = 500
