import { useState, type ReactNode } from 'react'
import { DayMeteogram } from '../components/DayMeteogram'
import { DayStrip } from '../components/DayStrip'
import { distance, HourTable } from '../components/HourTable'
import { Icon, type IconName } from '../components/Icon'
import { Meteogram } from '../components/Meteogram'
import { ModelsChart } from '../components/ModelsChart'
import { RadarMap } from '../components/RadarMap'
import { RouteMap } from '../components/RouteMap'
import { Screen } from '../components/Screen'
import { Cell, Section, Segmented, Sheet } from '../components/ui'
import { Empty, ErrorState, Loading } from '../components/States'
import { modelLabel } from '../lib/openMeteo'
import { compassPoint, haversine } from '../lib/geo'
import { coverAt } from '../lib/clouds'
import { IN_CLOUD_COVER } from '../lib/constants'
import { rainOf, SEVERE, type Hazard, type HazardKey } from '../lib/conditions'
import { describe, spanText } from '../lib/describe'
import { agreementOf } from '../lib/models'
import {
  ago,
  atClock,
  capital,
  fromWhen,
  clock,
  dayLabel,
  duration,
  hhmm,
  km,
  metres,
  num,
  parseDay,
  plural,
  signed,
  temp,
  vlna,
} from '../lib/format'
import { dayKey, hourIndex, summitHours, type Assessment, type Sample, type StartOutlook, type TopPoint } from '../lib/plan'
import { useModels } from '../state/useModels'
import type { RouteData } from '../state/useRouteData'
import type { Route } from '../lib/types'

const HAZARD_ICON: Record<HazardKey, IconName> = {
  vitr: 'wind',
  bourka: 'bolt',
  mlha: 'eye',
  podchlazeni: 'thermo',
  mraz: 'thermo',
  namraza: 'asterisk',
  dest: 'drop',
  snezi: 'snow',
  snih: 'snowflake',
}

interface Props {
  route: Route | null
  routes: Route[]
  data: RouteData
  assessment: Assessment | null
  days: Array<{ date: string; outlook: StartOutlook | null }> | null
  start: Date
  onStartChange: (d: Date) => void
  onPickRoute: (id: string) => void
  onEdit: () => void
  onNew: () => void
}

export function PocasiScreen(props: Props) {
  const { route, routes, data, assessment, days, start, onStartChange, onPickRoute, onEdit, onNew } = props
  const [switching, setSwitching] = useState(false)

  if (!route) {
    return (
      <Screen title="Počasí">
        <Empty
          title="Žádná trasa"
          hint="Přidej trasu a appka ukáže počasí na každém jejím kilometru."
          action={{ label: 'Nová trasa', onClick: onNew }}
        />
      </Screen>
    )
  }

  const title = (
    <button className="hd-route" onClick={() => setSwitching(true)}>
      <span>{route.name || 'Bez názvu'}</span>
      {routes.length > 1 && <Icon name="chevronDown" size={22} stroke={2.2} />}
    </button>
  )

  const switcher = (
    <Sheet open={switching} title="Trasy" onClose={() => setSwitching(false)}>
      <div className="list">
        {routes.map((r) => (
          <Cell
            key={r.id}
            title={r.name || 'Bez názvu'}
            sub={r.waypoints.map((w) => w.name).join(' → ')}
            onClick={() => {
              onPickRoute(r.id)
              setSwitching(false)
            }}
          >
            {r.id === route.id && <Icon name="check" size={20} stroke={2.4} />}
          </Cell>
        ))}
      </div>
      <div className="page mt-12">
        <button
          className="btn btn--gray"
          onClick={() => {
            setSwitching(false)
            onNew()
          }}
        >
          <Icon name="plus" size={18} stroke={2.2} />
          Nová trasa
        </button>
      </div>
    </Sheet>
  )

  const actions = (
    <>
      {assessment && (
        <button className="icon-btn icon-btn--card" onClick={() => void share(route, assessment)} aria-label="Sdílet plán">
          <Icon name="share" size={20} />
        </button>
      )}
      <button className="icon-btn icon-btn--card" onClick={onEdit} aria-label="Upravit trasu">
        <Icon name="edit" size={20} />
      </button>
    </>
  )

  const track = data.oneWay
  const first = route.waypoints[0]
  const last = route.waypoints[route.waypoints.length - 1]
  const loop = !route.roundTrip && route.waypoints.length > 2 && haversine(first, last) < 0.2
  const kind = route.roundTrip ? 'tam a zpět' : loop ? 'okruh' : 'jedním směrem'
  const subtitle = track
    ? `${km(route.roundTrip ? track.lengthKm * 2 : track.lengthKm)} · ↑ ${metres(route.roundTrip ? track.ascentM + track.descentM : track.ascentM)} · ${kind}`
    : route.waypoints.map((w) => w.name).join(' → ')

  const shell = (children: ReactNode) => (
    <Screen
      title={title}
      actions={actions}
      eyebrow={subtitle}
      onRefresh={data.reload}
      refreshing={data.loading && Boolean(assessment)}
    >
      {children}
      {switcher}
    </Screen>
  )

  if (route.waypoints.length < 2) {
    return shell(
      <Empty
        title="Trasa nemá dost bodů"
        hint="Přidej aspoň start a cíl, ať je co spočítat."
        action={{ label: 'Upravit trasu', onClick: onEdit, icon: 'edit' }}
      />,
    )
  }
  if (data.error) return shell(<ErrorState message={data.error} onRetry={data.reload} />)
  if (!assessment || !data.track) return shell(<Loading what="Počítám podmínky na trase" />)
  if (assessment.samples.length === 0 || !assessment.top) {
    return shell(
      <ErrorState
        message="Pro tenhle den předpověď nesahá. Vyber bližší den, nebo stáhni předpověď znovu."
        onRetry={data.reload}
      />,
    )
  }

  const a = assessment
  const top = assessment.top
  const samples = a.samples
  const selectedDay = dayKey(start)

  const pickDay = (date: string) => {
    const d = parseDay(date)
    d.setHours(start.getHours(), start.getMinutes(), 0, 0)
    // Dnešní start, který už proběhl, se posune na nejbližší celou hodinu.
    const now = new Date()
    if (d < now && dayKey(d) === dayKey(now)) d.setHours(now.getHours() + 1, 0, 0, 0)
    onStartChange(d)
  }

  const walked = data.track
  const elevations = walked.points.map((p) => p.elevation)
  const ground = Math.min(...elevations)
  const summit = data.forecast ? summitHours(walked, data.forecast) : null
  const aloft = summit?.hours ?? []
  const freezing = samples.map((s) => s.hour.freezingLevel).filter((f): f is number => f !== null)
  const freezeLow = freezing.length ? Math.min(...freezing) : null
  const maxSnow = Math.max(...samples.map((s) => s.hour.snowDepth))
  const reserve = a.daylightReserveMin
  const stale = data.fetchedAt !== null && Date.now() - data.fetchedAt > 3 * 3_600_000

  return shell(
    <>
      {(data.offline || stale) && data.fetchedAt !== null && (
        <div className="banner mt-8" data-tone="zvaz" style={{ marginBottom: 4 }}>
          <Icon name="clock" size={18} stroke={2} />
          <span>
            {data.offline
              ? `${data.offline}. Ukazuju předpověď ${fromWhen(data.fetchedAt)}.`
              : `Předpověď je ${fromWhen(data.fetchedAt)}. Novou stáhneš tažením dolů.`}
          </span>
        </div>
      )}

      {days && days.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <DayStrip days={days} selected={selectedDay} onSelect={pickDay} />
        </div>
      )}

      <div className="page" style={{ marginTop: 16 }}>
        <section className="now" aria-label="Počasí nahoře">
          <div className="now-meta">
            <span>
              Nahoře · {metres(top.elevation)}
            </span>
            <span>
              {capital(dayLabel(top.at))} {atClock(top.at)}
            </span>
          </div>
          <Now top={top} covered={(coverAt(aloft[hourIndex(aloft, top.at)], top.elevation) ?? 0) >= IN_CLOUD_COVER} />
          <div className="now-foot">
            <label className="pill pill--ink time-pick">
              <Icon name="clock" size={18} stroke={2} />
              Start {clock(start)}
              <input
                type="time"
                value={hhmm(start)}
                aria-label="Čas startu"
                onChange={(e) => {
                  if (!e.target.value) return
                  const [h, m] = e.target.value.split(':').map(Number)
                  const d = new Date(start)
                  d.setHours(h, m, 0, 0)
                  onStartChange(d)
                }}
              />
            </label>
            <span className="t-foot" style={{ textAlign: 'right', textWrap: 'balance' }}>
              <b>návrat {clock(a.end)}</b>
              <br />
              {duration(a.plan.minutes)}
              {a.plan.breakMin > 0 && `, pauza\u00a0${a.plan.breakMin}\u00a0min`}
            </span>
          </div>
        </section>
      </div>

      <WeatherCharts
        assessment={a}
        track={walked}
        data={data}
        aloft={aloft}
        ground={ground}
        summit={summit && data.forecast ? { ...summit.site, elevation: Math.round(summit.site.elevation) } : null}
      />

      <Section
        title="Na co narazíš"
        aside={<span className="aside">{capital(dayLabel(start))}</span>}
        footer="Vypisuje se i to, co nastane jen v horší variantě předpovědi."
      >
        <div className="list">
          {a.hazards.map((h) => (
            <HazardRow key={h.key} hazard={h} />
          ))}
          {reserve !== null && reserve < 0 && a.sunset && (
            <Cell icon="sunset" title="Návrat po západu slunce" sub={`Slunce zapadá ${atClock(a.sunset)}, vracíš se ${duration(-reserve)} po něm.`} />
          )}
          {a.hazards.length === 0 && !(reserve !== null && reserve < 0) && (
            <Cell
              icon="check"
              title="Nic z hlídaných jevů"
              sub="Bez nárazů nad 50 km/h, bouřek, mlhy, silnějšího deště, sněžení i sněhu na zemi."
            />
          )}
        </div>
      </Section>

      {a.storm && (
        <Section title="Bouřky" aside={<span className="aside">Od {clock(a.storm.from)}</span>}>
          <div className="list">
            <Cell
              icon="flag"
              tone="zvaz"
              title="Otoč se nejpozději"
              sub={`${a.storm.summit}, sestup pod hranici lesa ${duration(a.storm.exitMin)}`}
              value={clock(a.storm.turnaround)}
            />
            <Cell
              icon="walk"
              tone={a.storm.latestStart < start ? 'nejdi' : 'jdi'}
              title="Vyraž nejpozději"
              sub={
                a.storm.latestStart < start
                  ? `O ${duration((start.getTime() - a.storm.latestStart.getTime()) / 60000)} dřív, než máš v plánu.`
                  : 'Tvůj start se do okna vejde.'
              }
              value={clock(a.storm.latestStart)}
            />
          </div>
        </Section>
      )}

      <Section title="Hodinu po hodině" aside={<span className="aside">Ťukni na řádek</span>} footer={sourcesOf(a, data)}>
        <HourTable samples={samples} />
      </Section>

      <Section title="Světlo a terén">
        <div className="list">
          {a.sunset && (
            <Cell
              icon="sunset"
              tone="sun"
              title="Západ slunce"
              sub={
                reserve === null
                  ? undefined
                  : reserve < 0
                    ? `Vracíš se ${duration(-reserve)} po západu.`
                    : `Po návratu zbývá ${duration(reserve)} světla.`
              }
              value={clock(a.sunset)}
            />
          )}
          {a.startsBeforeSunrise && a.sunrise && (
            <Cell icon="sunrise" tone="sun" title="Start před východem" sub="Nahoru jdeš za tmy." value={clock(a.sunrise)} />
          )}
          <Cell
            icon="ground"
            title="Napršelo za 24 h"
            sub={`${groundLabel(a.wetGround.mm24)} · za 48 h ${num(a.wetGround.mm48, 1)} mm`}
            value={`${num(a.wetGround.mm24, 1)} mm`}
          />
          {maxSnow > 0.02 && (
            <Cell
              icon="snowflake"
              title="Sníh na trase"
              sub={maxSnow >= 0.3 ? 'Tempo je přepočítané na prošlapávání.' : 'Poprašek ve vyšších polohách.'}
              value={`${Math.round(maxSnow * 100)} cm`}
            />
          )}
          {freezeLow !== null && (
            <Cell
              icon="asterisk"
              title="Nula leží nejníž v"
              sub={freezeLow < top.elevation ? 'Výš na trase mrzne.' : 'Nad celou trasou.'}
              value={metres(freezeLow)}
            />
          )}
        </div>
      </Section>

      <MapSection track={data.track} samples={samples} center={highestPoint(data.track)} />

      <p className="footer-note">
        {data.fetchedAt ? `Aktualizováno ${ago(data.fetchedAt)}` : ''}
        {data.forecast ? ` · předpověď pro ${plural(data.forecast.sites.length, 'místo', 'místa', 'míst')} podél trati` : ''}
        {data.track.fallback ? ' · trať se nenašla, počítáno vzdušnou čarou' : ''}
        {data.track.fromGpx ? ' · trať z GPX' : ''}
      </p>
    </>,
  )
}

/** Čtyři velká čísla: počasí na nejvyšším místě v hodinu, kdy tam budeš. */
function Now({ top, covered }: { top: TopPoint; covered: boolean }) {
  const h = top.hour
  const snow = h.snowfallRisk > 0.1
  const rain = rainOf(h) > 0
  const kind = snow ? (rain ? 'déšť se sněhem' : 'sníh') : 'déšť'
  const [seen, unit] = distance(h.visibility).split(' ')
  return (
    <div className="now-grid">
      <Fact icon="thermo" label="Teplota" value={signed(Math.round(h.temperature))} unit="°C" strong={`pocitově ${temp(h.apparentTemperature)}`} note={
          Math.round(h.apparentTemperatureRisk) < Math.round(h.apparentTemperature)
            ? `může být až ${temp(h.apparentTemperatureRisk)}`
            : h.freezingLevel === null
              ? `vlhkost ${Math.round(h.humidity)} %`
              : `0 °C leží v ${metres(h.freezingLevel)}`
        } />
      <Fact
        icon="wind"
        label="Nárazy"
        value={Math.round(h.windGusts)}
        unit="km/h"
        hot={h.windGusts >= SEVERE.gust}
        strong={`může být až ${Math.round(h.windGustsHigh)}`}
        note={`průměrný vítr ${Math.round(h.windSpeed)}, ${compassPoint(h.windDirection)}`}
      />
      <Fact
        icon="drop"
        label="Srážky"
        value={num(h.precipitation, 1)}
        unit="mm/h"
        strong={h.precipitationRisk >= 0.1 ? `může být až ${num(h.precipitationRisk, 1)}` : 'sucho'}
        note={`${h.precipitationRisk >= 0.1 ? `${kind}, ` : ''}šance ${Math.round(h.precipitationProbability)} %`}
      />
      <Fact
        icon="eye"
        label="Dohlednost"
        value={seen}
        unit={unit}
        hot={h.visibility !== null && h.visibility < SEVERE.visibility}
        strong={covered || h.inCloud ? 'vrchol v mraku' : top.fog ? 'mlha' : 'vrchol mimo mrak'}
        note={`oblačnost ${Math.round(h.cloudCover)} %`}
      />
    </div>
  )
}

function Fact({
  icon,
  label,
  value,
  unit,
  strong,
  note,
  hot,
}: {
  icon: IconName
  label: string
  value: ReactNode
  unit?: string
  strong: string
  note: string
  hot?: boolean
}) {
  return (
    <div className="fact">
      <span className="fact-label">
        <Icon name={icon} size={16} stroke={1.9} />
        {label}
      </span>
      <span className="fact-value" data-hot={hot}>
        {value}
        {unit && <small>{unit}</small>}
      </span>
      <b>{strong}</b>
      <span className="fact-note">{note}</span>
    </div>
  )
}

type ChartView = 'den' | 'tyden' | 'modely'

/** Meteogram ve třech pohledech a pod ním tentýž obsah slovy. */
function WeatherCharts({
  assessment: a,
  track,
  data,
  aloft,
  ground,
  summit,
}: {
  assessment: Assessment
  track: NonNullable<RouteData['track']>
  data: RouteData
  aloft: Sample['hour'][]
  ground: number
  summit: { lat: number; lon: number; elevation: number } | null
}) {
  const [view, setView] = useState<ChartView>('den')
  const models = useModels(summit, view === 'modely')
  const agreement = models.set && a.top ? agreementOf(models.set, a.start, a.end, a.top.at) : null
  const text = a.top ? describe(a, aloft, ground) : []

  return (
    <Section title="Meteogram" aside={<span className="aside">{view === 'den' ? `${clock(a.start)}–${clock(a.end)}` : 'Vrchol'}</span>}>
      <div className="card card-pad" style={{ margin: '0 var(--g)' }}>
        <Segmented<ChartView>
          label="Meteogram"
          value={view}
          options={[
            { id: 'den', label: 'Túra' },
            { id: 'tyden', label: 'Celý týden' },
            { id: 'modely', label: 'Modely' },
          ]}
          onChange={setView}
        />
        <div style={{ marginTop: 14 }}>
          {view === 'den' && <DayMeteogram assessment={a} track={track} aloft={aloft} />}
          {view === 'tyden' && summit && (
            <Meteogram hours={aloft} days={data.forecast?.days ?? []} elevation={a.top?.elevation ?? summit.elevation} ground={ground} hike={{ start: a.start, end: a.end }} />
          )}
          {view === 'modely' &&
            (models.set ? (
              <ModelsChart set={models.set} focus={a.top?.at ?? a.start} />
            ) : models.error ? (
              <div className="stack" style={{ alignItems: 'flex-start', gap: 12, padding: '12px 0' }}>
                <p className="t-sub muted">Modely se nestáhly. Zkus to za chvíli, potřebují připojení.</p>
                <button className="btn btn--gray btn--small" onClick={models.retry}>
                  Zkusit znovu
                </button>
              </div>
            ) : (
              <div className="skel" style={{ height: 420 }} aria-busy="true" aria-label="Stahuju modely" />
            ))}
        </div>
        {view !== 'modely' ? (
          <dl className="words">
            {text.map((t) => (
              <div key={t.label}>
                <dt>{t.label}</dt>
                <dd>{vlna(t.text)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          models.set && (
            <dl className="words">
              <div>
                <dt>Shoda</dt>
                <dd>{vlna(agreementText(agreement))}</dd>
              </div>
            </dl>
          )
        )}
      </div>
    </Section>
  )
}

function agreementText(g: ReturnType<typeof agreementOf>): string {
  if (!g) return 'Na den túry žádný z modelů celý nedosáhne.'
  const [lo, hi] = g.total
  const [cold, warm] = g.temperature
  const rain =
    g.wet === 0
      ? 'Srážky na túře nečeká žádný.'
      : `Srážky na túře čeká ${g.wet} z ${g.models}, úhrn vychází na ${num(lo, 1)} až ${num(hi, 1)} mm vody.`
  return `Den túry pokrývá ${plural(g.models, 'model', 'modely', 'modelů')}. ${rain} Teplota nahoře ${signed(Math.round(cold))} až ${temp(warm)}.`
}

function HazardRow({ hazard: h }: { hazard: Hazard }) {
  return (
    <div className="issue" data-tone={h.severe ? 'nejdi' : 'none'}>
      <span className="cell-icon" data-tone={h.severe ? 'nejdi' : undefined}>
        <Icon name={HAZARD_ICON[h.key]} size={18} stroke={2} />
      </span>
      <div className="grow">
        <div className="issue-title">{h.title}</div>
        <div className="issue-meta">{vlna(capital(h.detail))}</div>
        <div className="issue-when">
          {h.whole ? 'celou túru' : spanText(h.spans)} · nejvíc {h.place}
        </div>
      </div>
    </div>
  )
}

/** Mapa trasy a pod ní radar v jedné kartě. Radar se stahuje až na požádání. */
function MapSection({
  track,
  samples,
  center,
}: {
  track: NonNullable<RouteData['track']>
  samples: Sample[]
  center: { lat: number; lon: number }
}) {
  const [open, setOpen] = useState(false)
  return (
    <Section title="Mapa" aside={<span className="aside">OpenTopoMap</span>}>
      <div className="card" style={{ margin: '0 var(--g)', overflow: 'hidden' }}>
        <RouteMap track={track} samples={samples} height={196} />
        {open ? (
          <RadarMap track={track} center={center} />
        ) : (
          <Cell icon="radar" tone="rain" title="Srážkový radar" sub="Poslední dvě hodiny, s trasou navrch." chevron onClick={() => setOpen(true)} />
        )}
      </div>
    </Section>
  )
}

function highestPoint(track: NonNullable<RouteData['track']>) {
  return track.points.reduce((a, p) => (p.elevation > a.elevation ? p : a), track.points[0])
}

/** Co dělá spadlá voda s terénem. */
function groundLabel(mm24: number): string {
  if (mm24 >= 20) return 'bahno, potoky vysoko'
  if (mm24 >= 8) return 'mokré kameny a kořeny'
  if (mm24 >= 2) return 'vlhko'
  return 'sucho'
}

/** Odkud čísla jsou a jak moc se scénáře rozcházejí. */
function sourcesOf(a: Assessment, data: RouteData): string {
  const models = data.forecast?.ensembles.map(modelLabel).join(' + ')
  if (!models) return 'Ansámbl se nestáhl, horší varianta je jen z jemných modelů.'
  const members = Math.max(0, ...a.samples.map((s) => s.hour.members))
  return `Horší varianta je z ${plural(members, 'scénáře', 'scénářů', 'scénářů')} (${models}). Rozcházejí se nejvíc o ${num(a.spread.temperature, 1)} °C, v nárazech o ${num(a.spread.windGusts)} km/h.`
}

async function share(route: Route, a: Assessment) {
  const lines = [
    `${route.name} · ${dayLabel(a.start)}`,
    `Start ${clock(a.start)}, návrat ${clock(a.end)} (${duration(a.plan.minutes)})`,
    ...(a.top
      ? [
          `Nahoře ${atClock(a.top.at)}: ${temp(a.top.hour.temperature)} (pocitově ${temp(a.top.hour.apparentTemperature)}), nárazy ${Math.round(a.top.hour.windGusts)} km/h (až ${Math.round(a.top.hour.windGustsHigh)}), dohlednost ${distance(a.top.hour.visibility)}`,
        ]
      : []),
    ...a.hazards.slice(0, 4).map((h) => `– ${h.title}, ${h.whole ? 'celou túru' : spanText(h.spans)}`),
  ]
  const text = lines.join('\n')
  const url = location.origin
  try {
    if (navigator.share) await navigator.share({ title: `NaVrchol: ${route.name}`, text, url })
    else await navigator.clipboard?.writeText(`${text}\n${url}`)
  } catch {
    // Zavřený dialog sdílení není chyba.
  }
}

