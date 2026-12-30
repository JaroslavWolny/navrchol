import { Icon, weatherColor, weatherIcon } from './Icon'
import { capital, daysFromToday, parseDay, weekday } from '../lib/format'
import type { StartOutlook } from '../lib/plan'

/** Výběr dne: den v týdnu, datum a ikona počasí nahoře, až tam budeš. */
export function DayStrip({
  days,
  selected,
  onSelect,
}: {
  days: Array<{ date: string; outlook: StartOutlook | null }>
  selected: string
  onSelect: (date: string) => void
}) {
  return (
    <div className="days" role="group" aria-label="Den túry">
      {days.map((d) => {
        const date = parseDay(d.date)
        const rel = daysFromToday(date)
        const name = rel === 0 ? 'Dnes' : rel === 1 ? 'Zítra' : capital(weekday(date))
        const icon = d.outlook ? weatherIcon(d.outlook.top.hour) : null
        const on = d.date === selected
        return (
          <button key={d.date} className="day" aria-pressed={on} onClick={() => onSelect(d.date)} aria-label={`${name} ${date.getDate()}. ${date.getMonth() + 1}.`}>
            <span className="day-name">{name}</span>
            <span className="day-num">{date.getDate()}</span>
            {icon ? <Icon name={icon} size={17} stroke={2} color={on ? 'var(--go)' : weatherColor(icon)} /> : <span style={{ height: 17 }}>–</span>}
          </button>
        )
      })}
    </div>
  )
}
