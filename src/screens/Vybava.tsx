import { useState } from 'react'
import { Icon } from '../components/Icon'
import { Screen } from '../components/Screen'
import { Section } from '../components/ui'
import { Empty } from '../components/States'
import { newId, type BaseGearItem, type StoredState } from '../state/store'
import type { Route } from '../lib/types'

interface Props {
  route: Route | null
  state: StoredState
  onToggle: (name: string) => void
  onReset: () => void
  onBaseGearChange: (items: BaseGearItem[]) => void
}

export function VybavaScreen({ route, state, onToggle, onReset, onBaseGearChange }: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  if (!route) {
    return (
      <Screen title="Výbava">
        <Empty icon="vybava" title="Žádná trasa" hint="Vyber trasu a odškrtávej si, co už máš sbalené." />
      </Screen>
    )
  }
  const packed = new Set(state.packed[route.id] ?? [])
  const names = state.baseGear.map((g) => g.name)
  const done = names.filter((n) => packed.has(n)).length

  const addItem = () => {
    const name = draft.trim()
    if (!name) return
    onBaseGearChange([...state.baseGear, { id: newId(), name }])
    setDraft('')
  }

  return (
    <Screen
      title="Výbava"
      subtitle={route.name}
      titleAside={
        <span aria-live="polite" style={{ fontSize: 'var(--t-2xl)', lineHeight: 0.9, fontWeight: 800, fontStretch: 'var(--w-tight)', fontVariantNumeric: 'tabular-nums' }}>
          {done}
          <span style={{ color: '#9aa29c' }}>/{names.length}</span>
        </span>
      }
    >
      <div style={{ padding: '0 22px', marginTop: 18 }}>
        {/* Jeden dílek = jedna věc. Spojitý pruh by zatajil, kolik toho zbývá. */}
        <div className="progress" aria-hidden="true">
          {names.map((name) => (
            <i key={name} data-on={packed.has(name)} />
          ))}
        </div>
      </div>

      <Section
        title="Moje věci"
        aside={
          <button className="aside" onClick={() => setEditing((v) => !v)}>
            {editing ? 'Hotovo' : 'Upravit'}
          </button>
        }
      >
        <div className="list">
          {state.baseGear.map((item) => (
            <GearRow
              key={item.id}
              name={item.name}
              checked={packed.has(item.name)}
              onToggle={() => onToggle(item.name)}
              onRemove={editing ? () => onBaseGearChange(state.baseGear.filter((g) => g.id !== item.id)) : undefined}
            />
          ))}
          {editing && (
            <div className="cell" style={{ gap: 8 }}>
              <input
                className="field grow"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addItem()}
                placeholder="Přidat věc"
                enterKeyHint="done"
              />
              <button className="icon-btn icon-btn--filled" onClick={addItem} aria-label="Přidat položku" style={{ margin: 0, width: 40, height: 40 }}>
                <Icon name="plus" size={20} stroke={2.2} />
              </button>
            </div>
          )}
        </div>
      </Section>

      {done > 0 && (
        <div className="page mt-24">
          <button className="btn btn--gray" onClick={onReset}>
            Odškrtnout všechno
          </button>
        </div>
      )}
    </Screen>
  )
}

function GearRow({
  name,
  checked,
  onToggle,
  onRemove,
}: {
  name: string
  checked: boolean
  onToggle: () => void
  onRemove?: () => void
}) {
  return (
    <div className="cell" style={{ minHeight: 56, paddingRight: onRemove ? 6 : 16 }}>
      <button
        onClick={onToggle}
        className="row grow"
        style={{ gap: 14, textAlign: 'left' }}
        aria-pressed={checked}
        aria-label={checked ? `${name}, sbaleno` : `${name}, nesbaleno`}
      >
        <span className="check" data-on={checked}>
          <Icon name="check" size={16} stroke={3} />
        </span>
        <span className="grow">
          <span
            style={{
              display: 'block',
              fontSize: 'var(--t-m)',
              fontWeight: 500,
              color: checked ? 'var(--ink-3)' : undefined,
              textDecoration: checked ? 'line-through' : undefined,
            }}
          >
            {name}
          </span>
        </span>
      </button>
      {onRemove && (
        <button className="icon-btn" onClick={onRemove} aria-label={`Smazat ${name}`} style={{ color: 'var(--danger-icon)' }}>
          <Icon name="trash" size={18} stroke={2} />
        </button>
      )}
    </div>
  )
}
