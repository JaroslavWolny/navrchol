import { useEffect, useMemo, useState } from 'react'
import { Diagnostika } from '../components/Diagnostika'
import { Icon } from '../components/Icon'
import { Screen } from '../components/Screen'
import { Cell, Logo, Section } from '../components/ui'
import { calibrate, planFromTrack } from '../lib/pace'
import { walkedRoute } from '../lib/plan'
import { withReturn } from '../lib/routing'
import { duration, num } from '../lib/format'
import { readCached } from '../state/routeCache'
import type { Settings, StoredState } from '../state/store'

const HOW: Array<{ title: string; text: string }> = [
  {
    title: 'Předpověď podél celé trati',
    text: 'Trať se vzorkuje po kilometrech a do předpovědi jde nejvyšší místo, nejnižší místo i výrazné vrcholy po cestě, každé se svou nadmořskou výškou. Pro každou hodinu túry se pak podle tempa dohledá, kde zrovna jsi, a teplota se přepočítá na výšku tohohle místa.',
  },
  {
    title: 'Vítr na hřebenech',
    text: 'Model počítá vítr nad vyhlazeným terénem, na vrcholu proto fouká víc, než ukazuje. Nad hranicí lesa se vítr dorovná na volnou atmosféru podle toho, o kolik místo vyčnívá nad okolí: Sněžka celý, plošina u Labské boudy vůbec. Stejný vítr jde i do pocitové teploty. Ověřeno na sedmi horských stanicích ČHMÚ (červenec–prosinec 2026): chyba větru klesla z 9,9 na 6,6 km/h a appka zachytí 73 % hodin s nárazy nad 75 km/h.',
  },
  {
    title: 'Dva modely a mlha',
    text: 'První tři dny se ukazuje průměr modelů ICON-D2 a ALADIN od ČHMÚ, do rizika jde ten horší. Mlha na vrcholu se pozná podle oblačnosti v jeho výšce, ne jen podle přízemní dohlednosti: na Pradědu a Lysé hoře to zachytí 79 % mlhavých hodin místo 46 %.',
  },
  {
    title: 'Čekané a horší',
    text: 'První číslo je to, co předpověď čeká. „Může být až“ je horší varianta z ansámblu, tedy z desítek běhů modelů ICON-D2, ICON-EU a ECMWF s trochu jinými vstupy: u srážek a pocitové teploty nepříznivá čtvrtina scénářů, u nárazů nepříznivá desetina.',
  },
  {
    title: 'Mraky podle výšky',
    text: 'Oblačnost se bere v deseti výškách nad vrcholem i pod ním. Výšky jsou od sebe stovky metrů, takže spodek a vršek mraku v grafu je odhad mezi nimi, ne měření. Appka píše „v mraku“, když je v tvojí výšce aspoň 50 % oblačnosti nebo dohlednost pod kilometrem.',
  },
  {
    title: 'Modely vedle sebe',
    text: 'Záložka Modely ukazuje až dvanáct předpovědí pro stejný vrchol. Když se čáry drží u sebe, modely se shodnou; když se rozjedou, je předpověď nejistá. Jemné modely sahají jen na dva až pět dní. Nárazy v nich nejsou, protože bez opravy na hřeben by vycházely slabší, než budou.',
  },
  {
    title: 'Na co narazíš',
    text: 'Vypíše se, co na túře překročí pevnou hranici: nárazy 50 a 75 km/h, dohlednost 300 m, energie pro bouřky 500 a 1 200 J/kg, déšť 1 mm/h, sněžení 0,5 cm/h, 20 cm sněhu na zemi, mokro s pocitovou teplotou do 6 °C a nárazy nad 40 km/h, pocitově −15 °C s nárazy nad 50 km/h. Appka neříká, jestli jít. To je na tobě.',
  },
  {
    title: 'Čas chůze',
    text: 'Toblerova funkce na každém úseku trati zvlášť, s vyhlazenou výškou. Počítá se i pauza nahoře a sníh, který zpomaluje. Když si tempo zkalibruješ podle ušlé túry, odhady sedí na tebe, ne na průměr.',
  },
  {
    title: 'Obrat před bouřkou',
    text: 'Appka najde první hodinu, kdy energie pro bouřky (CAPE) přeleze 500 J/kg a v aspoň dvou pětinách scénářů prší. Od ní odečte sestup z vrcholu pod hranici lesa po skutečné trati a řekne, kdy se nejpozději otočit a kdy nejpozději vyrazit.',
  },
]

interface Props {
  state: StoredState
  onBack: () => void
  onSettings: (patch: Partial<Settings>) => void
  onShowIntro: () => void
}

export function NastaveniScreen({ state, onBack, onSettings, onShowIntro }: Props) {
  const [taps, setTaps] = useState(0)
  const standalone = typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches
  const scale = state.settings.paceScale
  const pct = Math.round((scale - 1) * 100)

  return (
    <Screen
      title="Nastavení"
      leading={
        <button className="hd-back" onClick={onBack}>
          <Icon name="back" size={22} stroke={2} />
          Trasy
        </button>
      }
    >
      <div className="settings">
      <Section
        title="Moje tempo"
        footer="Zadej, jak dlouho ti opravdu trvala některá z uložených tras — čistá chůze bez delších zastávek. Appka si podle toho upraví všechny odhady."
      >
        <div className="list">
          <Cell
            icon="walk"
            tone={pct === 0 ? undefined : 'jdi'}
            title={pct === 0 ? 'Průměrné tempo' : pct > 0 ? `O ${pct} % rychlejší než průměr` : `O ${-pct} % pomalejší než průměr`}
            sub={
              state.settings.calibratedFrom
                ? `Podle trasy ${state.settings.calibratedFrom.routeName}`
                : 'Zatím nekalibrováno'
            }
          >
            {pct !== 0 && (
              <button className="link t-sub" onClick={() => onSettings({ paceScale: 1, calibratedFrom: undefined })}>
                Zrušit
              </button>
            )}
          </Cell>
          <Calibration state={state} onSettings={onSettings} />
        </div>
      </Section>

      <Section title="Jak NaVrchol počítá">
        <div className="list">
          {HOW.map((h, i) => (
            <details key={h.title} className="cell how">
              <summary>
                <span className="label" style={{ width: 22 }}>
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="cell-title grow" style={{ fontWeight: 600 }}>
                  {h.title}
                </span>
                <Icon name="plus" size={18} stroke={2} color="var(--ink-3)" className="how-plus" />
              </summary>
              <p className="t-sub muted" style={{ padding: '0 0 10px 36px', textWrap: 'pretty' }}>
                {h.text}
              </p>
            </details>
          ))}
        </div>
      </Section>

      {!standalone && (
        <div className="install">
          <span>
            <Icon name="share" size={20} stroke={1.9} />
          </span>
          <span className="stack" style={{ gap: 4 }}>
            <span style={{ fontSize: 16, fontWeight: 650 }}>Přidej si NaVrchol na plochu</span>
            <span style={{ fontSize: 13, lineHeight: 1.4, color: 'var(--on-ink-2)' }}>
              Na iPhonu Sdílet → Přidat na plochu. Pak běží na celou obrazovku a funguje i offline.
            </span>
          </span>
        </div>
      )}

      <Section
        title="Data"
        footer="Žádný účet, žádné sledování, žádný server. Ven odcházejí jen souřadnice míst na trase, aby se k nim dala stáhnout předpověď."
      >
        <div className="list">
          <Cell title="Předpověď, výšky, geokódování" value="Open-Meteo" />
          <Cell title="Trasy po pěšinách" value="BRouter" />
          <Cell title="Mapa a značené trasy" value="OpenTopoMap" />
          <Cell title="Srážkový radar" value="RainViewer" />
          <Cell title="Ověření větru" value="IMGW" />
        </div>
      </Section>

      <Section title="O appce">
        <div className="list">
          <Cell title="Verze" value={__BUILD_ID__} onClick={() => setTaps((t) => t + 1)} />
          <Cell title="Zobrazit úvod" chevron onClick={onShowIntro} />
          <Cell
            title="Načíst znovu od nuly"
            sub="Když se po aktualizaci chová divně."
            chevron
            onClick={() => location.assign('/?clear-sw=1')}
          />
        </div>
      </Section>

      {taps >= 5 && (
        <Section title="Rozměry telefonu">
          <div className="list">
            <Diagnostika />
          </div>
        </Section>
      )}

      <div className="stack" style={{ alignItems: 'center', gap: 10, marginTop: 40 }}>
        <Logo size={30} />
        <span className="label" style={{ fontSize: 10.5, letterSpacing: '0.08em' }}>
          NaVrchol · bez účtu
        </span>
      </div>
      </div>
    </Screen>
  )
}

/** Kalibrace tempa z trasy, kterou člověk opravdu ušel. */
function Calibration({ state, onSettings }: { state: StoredState; onSettings: (s: Partial<Settings>) => void }) {
  const routes = state.routes.filter((r) => r.waypoints.length > 1)
  const [routeId, setRouteId] = useState(routes[0]?.id ?? '')
  const [hours, setHours] = useState('')
  const [minutes, setMinutes] = useState('')
  const [predicted, setPredicted] = useState<number | null>(null)
  const route = routes.find((r) => r.id === routeId) ?? null

  useEffect(() => {
    setPredicted(null)
    if (!route) return
    let alive = true
    void readCached(route).then((bundle) => {
      if (!alive || !bundle) return
      const track = route.roundTrip ? withReturn(bundle.track) : bundle.track
      const plan = planFromTrack(track, { ...walkedRoute(route), paceScale: state.settings.paceScale }, new Date())
      setPredicted(plan.walkingMinutes)
    })
    return () => {
      alive = false
    }
  }, [route, state.settings.paceScale])

  const actual = (Number(hours) || 0) * 60 + (Number(minutes) || 0)
  const next = useMemo(
    () => (predicted && actual > 0 ? Math.min(1.8, Math.max(0.5, state.settings.paceScale * calibrate(predicted, actual))) : null),
    [predicted, actual, state.settings.paceScale],
  )

  if (routes.length === 0) return null

  return (
    <>
      <div className="cell">
        <span className="grow" style={{ fontSize: 15 }}>Trasa</span>
        <label className="row" style={{ gap: 4, maxWidth: '62%' }}>
          <select
            value={routeId}
            onChange={(e) => setRouteId(e.target.value)}
            aria-label="Trasa"
            style={{ appearance: 'none', border: 'none', background: 'none', color: 'var(--ink)', fontSize: 15, fontWeight: 650, textAlign: 'right', minWidth: 0, maxWidth: '100%' }}
          >
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={16} stroke={2.2} />
        </label>
      </div>
      <div className="cell">
        <span className="grow" style={{ fontSize: 15 }}>Odhad appky</span>
        <span className="cell-value">{predicted ? duration(predicted) : 'otevři trasu'}</span>
      </div>
      <div className="cell" style={{ gap: 8, minHeight: 64 }}>
        <span className="grow" style={{ fontSize: 15 }}>Šel jsem ji za</span>
        <label className="unit-field" style={{ width: 74 }}>
          <input
            inputMode="numeric"
            value={hours}
            onChange={(e) => setHours(e.target.value.replace(/\D/g, '').slice(0, 2))}
            aria-label="Hodiny"
          />
          <span>h</span>
        </label>
        <label className="unit-field" style={{ width: 88 }}>
          <input
            inputMode="numeric"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value.replace(/\D/g, '').slice(0, 2))}
            aria-label="Minuty"
          />
          <span>min</span>
        </label>
      </div>
      {next !== null && route && (
        <div className="cell">
          <div className="cell-main">
            <div className="cell-title">
              {next >= state.settings.paceScale ? 'Jsi rychlejší' : 'Jsi pomalejší'}, nové tempo {num(next * 100)} %
            </div>
            <div className="cell-sub">Všechny časy se přepočítají.</div>
          </div>
          <button
            className="btn btn--small"
            onClick={() => {
              onSettings({ paceScale: next, calibratedFrom: { routeName: route.name, at: Date.now() } })
              setHours('')
              setMinutes('')
            }}
          >
            Uložit
          </button>
        </div>
      )}
    </>
  )
}
