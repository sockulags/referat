import type { JSX } from 'react'
import { IconCheck } from './icons'
import { cn } from './ui/cn'

export interface Choice<K extends string> {
  key: K
  icon: JSX.Element
  title: string
  body: string
  /** A short tag after the title, e.g. "Hittad på datorn". */
  badge?: string
}

/** Pick one of a few options, each a card with an icon and a line of text. */
export function ChoiceCards<K extends string>({
  choices,
  value,
  onChange,
  label,
  columns = 1
}: {
  choices: Choice<K>[]
  value: K
  onChange: (key: K) => void
  label: string
  columns?: 1 | 2
}): JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('grid gap-2.5', columns === 2 ? 'sm:grid-cols-2' : 'grid-cols-1')}
    >
      {choices.map((c) => {
        const active = value === c.key
        return (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(c.key)}
            className={cn(
              'flex items-start gap-3.5 text-left p-4 rounded-xl border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              active
                ? 'border-accent bg-accent-soft shadow-card'
                : 'border-border-strong hover:bg-surface-2'
            )}
          >
            <span
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                active ? 'bg-accent text-accent-fg' : 'bg-surface-2 text-fg-muted'
              )}
            >
              {c.icon}
            </span>
            <span className="flex-1 min-w-0">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium text-fg">
                {c.title}
                {c.badge && (
                  <span className="rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
                    {c.badge}
                  </span>
                )}
              </span>
              <span className="block text-sm text-fg-muted mt-0.5 leading-relaxed">{c.body}</span>
            </span>
            <span
              className={cn(
                'mt-1 h-5 w-5 shrink-0 rounded-full border-2 flex items-center justify-center transition-colors',
                active ? 'border-accent bg-accent text-accent-fg' : 'border-border-strong'
              )}
            >
              {active && <IconCheck size={13} />}
            </span>
          </button>
        )
      })}
    </div>
  )
}
