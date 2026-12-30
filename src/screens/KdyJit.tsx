import { Heatmap } from '../components/Heatmap'
import { Icon, weatherColor, weatherIcon } from '../components/Icon'
import { Screen } from '../components/Screen'
import { Section } from '../components/ui'
import { Empty, ErrorState, Loading } from '../components/States'
import { SEVERE } from '../lib/conditions'
import { capital, clock, daysFromToday, deg, num, parseDay, weekday } from '../lib/format'
import type { DayOutlook, StartOutlook } from '../lib/plan'
import type { RouteData } from '../state/useRouteData'
import type { Route } from '../lib/types'

interface Props {
  route: Route | null
  data: RouteData
  week: DayOutlook[] | null
  days: Array<{ date: string; outlook: StartOutlook | null }> | null
  start: Date
  onPickStart: (start: Date) => void
}

export function KdyJitScreen({ route, data, week, days, start, onPickStart }: Props) {
  if (!route || route.waypoints.length < 2) {
    return (
      <Screen title="Kdy jít">
        <Empty icon="kdy" title="Žádná trasa" hint="Vyber trasu a appka porovná počasí na ní po dnech i hodinách startu." />
      </Screen>
    )
  }

  const shell = (children: React.ReactNode) => (
    <Screen title="Kdy jít" subtitle={`${route.name} · ${week?.length ?? 7} dní`} onRefresh={data.reload} refreshing={data.loading && Boolean(week)}>
      {children}
    </Screen>
  )

  if (data.error) return shell(<ErrorState message={data.error} onRetry={data.reload} />)
  if (!week || !days) return shell(<Loading what="Procházím každou hodinu startu v týdnu" />)

  return shell(
    <>
      <Section
        title="Den po dni"
        aside={<span className="aside">start {clock(start)}</span>}
        footer="Teplota a mraky nahoře, až tam budeš. Nárazy nejsilnější a srážky součet za celou túru. Vzdálenější dny jsou méně jisté."
      >
        <div className="card hours">
          <div className="day-row hour-hd" aria-hidden="true">
            <span>den</span>
            <span />
            <span>°C</span>
            <span>nárazy</span>
            <span>srážky</span>
            <span>mraky</span>
          </div>
          {days.map((d) => (
            <DayRow key={d.date} date={d.date} outlook={d.outlook} onPick={onPickStart} />
          ))}
        </div>
      </Section>

      <Section
        title="Podle hodiny startu"
        footer="Každé políčko je celá túra při startu v danou hodinu, včetně cesty zpátky a pauzy. Sytější modrá je jen vyšší hodnota, u teploty větší zima. Ťuknutím si start naplánuješ."
      >
        <div className="card card-pad" style={{ margin: '0 var(--g)' }}>
          <Heatmap week={week} picked={start} onPick={onPickStart} />
        </div>
      </Section>
    </>,
  )
}

function DayRow({ date, outlook: o, onPick }: { date: string; outlook: StartOutlook | null; onPick: (start: Date) => void }) {
  const d = parseDay(date)
  const rel = daysFromToday(d)
  const name = rel === 0 ? 'Dnes' : rel === 1 ? 'Zítra' : `${capital(weekday(d))} ${d.getDate()}.`
  if (!o) {
    return (
      <div className="hour day-row" style={{ minHeight: 48 }}>
        <b>{name}</b>
        <span className="t-foot faint" style={{ gridColumn: '2 / -1' }}>
          {rel === 0 ? 'start už proběhl' : 'předpověď tak daleko nesahá'}
        </span>
      </div>
    )
  }
  const icon = weatherIcon(o.top.hour)
  const rain = o.rainMm >= 0.1
  const snow = o.snowCm >= 0.1
  return (
    <button className="hour day-row" onClick={() => onPick(o.start)}>
      <b>{name}</b>
      <Icon name={icon} size={20} stroke={2} color={weatherColor(icon)} />
      <b>
        {deg(o.top.hour.temperature)}
        <small>poc. {deg(o.apparent)}</small>
      </b>
      <b data-hot={o.gust >= SEVERE.gust}>
        {Math.round(o.gust)}
        <small data-hot={o.gustHigh >= SEVERE.gust}>až {Math.round(o.gustHigh)}</small>
      </b>
      <b>
        {rain ? `${num(o.rainMm, 1)} mm` : snow ? `${num(o.snowCm, 1)} cm` : '0'}
        <small>{rain && snow ? `+ ${num(o.snowCm, 1)} cm` : rain ? 'déšť' : snow ? 'sníh' : 'sucho'}</small>
      </b>
      <b>
        {Math.round(o.top.hour.cloudCover)} %<small>{o.top.fog ? 'mlha' : 'bez mlhy'}</small>
      </b>
    </button>
  )
}
