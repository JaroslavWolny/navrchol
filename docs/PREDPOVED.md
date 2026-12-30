# Předpověď: z čeho se skládá a jak je ověřená

Pravidla pro datovou vrstvu (`src/lib/openMeteo.ts`, `terrain.ts`, `constants.ts`). Změna
výpočtu = nejdřív měření a úprava tady, potom kód. Stav k 30. 12. 2026.

## Zdroje

Všechno je zdarma a bez klíče.

| co | k čemu | podmínky |
|---|---|---|
| [Open-Meteo Forecast](https://open-meteo.com/en/docs) (`best_match`, v Česku ICON-D2 2 km) | tvar počasí | CC-BY 4.0, jen nekomerčně, 600 / min, 10 000 / den |
| [ČHMÚ ALADIN přes Open-Meteo](https://open-meteo.com/en/docs/chmi-api) (2,3 km, 72 h, po 6 h) | druhý model | stejné |
| [Open-Meteo Ensemble](https://open-meteo.com/en/docs/ensemble-api) | rizika | stejné |
| [Open-Meteo Elevation](https://open-meteo.com/en/docs/elevation-api) (DEM 90 m) | převýšení nad okolím | stejné |
| [ČHMÚ otevřená data](https://opendata.chmi.cz/meteorology/climate/) | ověření, appka je nestahuje (nemají CORS) | [popis](https://opendata.chmi.cz/meteorology/climate/Klimatologicka_data_popis.pdf) |
| [IMGW](https://danepubliczne.imgw.pl/data/dane_pomiarowo_obserwacyjne/) | nezávislé ověření | |

## Jak se měřilo

14 stanic ČHMÚ v 1 000–1 602 m, hodinové hodnoty z desetiminutových dat, 1. 7.–28. 12. 2026.
Modely: předpověď vydaná den a dva dny předem (Previous Runs API). Tlakové hladiny se zpětně
dají stáhnout jen z nejčerstvějšího běhu (Historical Forecast API), takže čísla pro vítr na
hřebeni a mlhu jsou o něco lepší, než jaká budou s předstihem.

## Co se změnilo

**Vítr na hřebeni podle převýšení, ne podle nadmořské výšky.** Původní pravidlo
„nad 1 200 m vezmi volnou atmosféru" bylo odladěné na Sněžce a jinde přestřelovalo
(Labská bouda +16, Klínovec +14 km/h). Rozhoduje, o kolik místo vyčnívá nad průměr terénu
ve vzdálenosti 1 km: Sněžka 366 m, Lysá hora 281, Praděd 167, Klínovec 144, Churáňov 44,
Labská −8, Luční −32.

| 7 stanic s větrem | bez opravy | dřív | teď |
|---|---|---|---|
| průměrný vítr, střední chyba (parametry laděné bez testované stanice) | 7,7 km/h | 9,9 | **6,6** |
| nárazy ≥ 75 km/h: zachyceno | 46 % | 61 % | **73 %** |
| nárazy ≥ 75 km/h: plané poplachy | 59 % | 67 % | **60 %** |

Rampa a faktor nárazů jsou vybrané na týchž sedmi stanicích, proto kontrola na datech,
která se k ladění nepoužila (IMGW 2026, nárazy ≥ 75 km/h, zachyceno / plané):

| | dřív | teď |
|---|---|---|
| Sněžka, leden–červen | 77 / 17 % | 87 / 21 % |
| Sněžka, červenec–listopad (jiný přístroj, stejné období) | 61 / 16 % | 74 / 19 % |
| Kasprowy, leden–červen | 37 / 39 % | 44 / 44 % |
| Kasprowy, červenec–listopad | 32 / 26 % | 34 / 32 % |

Průměrný vítr na Sněžce je o 0,7 km/h horší než dřív (13,2 místo 12,5), na Kasprowém stejný.

**Pocitová teplota s větrem na hřebeni.** API ji počítá z větru v 10 m nad vyhlazeným
terénem, a appka ji nechávala, i když vítr dorovnala. Posun proti hodnotě spočtené
z naměřené teploty, vlhkosti a větru: +1,6 → +0,9 °C, na Sněžce +3,9 → +1,7 °C.

**ALADIN jako druhý model.** Sám lepší než ICON-D2 není, průměr obou ano:

| | best_match | ALADIN | průměr |
|---|---|---|---|
| teplota, den předem | 0,91 °C | 1,07 | **0,87** |
| teplota, dva dny předem | 1,30 °C | 1,18 | **1,08** |
| nárazy, den předem | 12,5 km/h | 11,0 | **10,5** |
| srážky ≥ 1 mm / 6 h, den předem (CSI, víc = líp) | 0,52 | 0,53 | **0,56** |

Průměr se ukazuje, do rizika jde horší z obou (srážky a sníh vždy z téhož modelu): průměr sám zachytí jen 20 % hodin
s nárazy nad 75 km/h, ICON-D2 46 %.

**Mlha z oblačnosti ve výšce místa.** Model na vrcholu hlásí dvacet kilometrů, i když
vrchol vězí v mraku. Nad 1 200 m se proto bere i oblačnost v tlakových hladinách
(≥ 50 %). Praděd a Lysá hora: zachyceno 46 → 79 % hodin s dohledností pod 1 km, planých
16 → 17 %. Na datech IMGW lepší ve všech čtyřech řezech. Je to odhad, takže bere body
a varuje, ale tvrdý zákaz pod 300 m nespouští.

## Co se zkusilo a nepoužilo

- **ALADIN místo ICON-D2**: teplota den předem horší (1,07 proti 0,91 °C).
- **ALADIN 1 km**: proti 2,3 km bez měřitelného rozdílu a jen pro Česko.
- **Teplota na vrcholu z tlakových hladin**: horší než 2 m (1,42 proti 0,86 °C).
- **ECMWF 9 km do průměru**: teplotu i vítr zhorší.

## Co zůstává otevřené

- Ansámbl ECMWF 9 km (`ecmwf_ifs_europe_ensemble`): nemá CAPE a členy se archivují jen tři
  dny, takže se zpětně ověřit nedá.
- Dorovnání podle živých stanic: IMGW má CORS, ČHMÚ ne — chtělo by to server.
- Sněžka má i po opravě vítr v průměru o 11 km/h nižší než skutečnost (IMGW).
