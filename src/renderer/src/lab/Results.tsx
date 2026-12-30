import { Fragment, type JSX } from 'react'
import { IconCopy } from '../components/icons'
import { IconButton } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useApp } from '../store'
import { edits, wordError, type Result } from './comparison'

export function Results({
  results,
  reference
}: {
  results: Result[]
  reference: string
}): JSX.Element {
  const toast = useApp((s) => s.toast)
  return (
    <section aria-label="Resultat" className="space-y-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="text-lg font-semibold">Resultat</h2>
        <p className="text-xs text-fg-muted">
          Nya och ändrade ord markeras jämfört med föregående körning.
        </p>
      </div>
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 192px), 1fr))' }}
      >
        {results.map(({ beam, text, ms, phrases }, i) => {
          const words = text ? text.split(/\s+/) : []
          const prev = results[i - 1]?.text
          const diff = i ? edits(prev ? prev.split(/\s+/) : [], words) : null
          const error = wordError(reference, text)
          const title = phrases.length ? 'Beam 4 + ordlista' : `Beam ${beam}`
          return (
            <Card key={title} className="flex flex-col p-4 min-w-0">
              <div className="flex items-center justify-between gap-1">
                <h3 className="font-semibold text-sm">{title}</h3>
                <IconButton
                  size="sm"
                  label={`Kopiera ${title}`}
                  disabled={!text}
                  onClick={() =>
                    void navigator.clipboard.writeText(text).then(
                      () => toast('Texten är kopierad'),
                      () => toast('Kunde inte kopiera texten', 'error')
                    )
                  }
                >
                  <IconCopy size={15} />
                </IconButton>
              </div>
              <div className="mb-3 text-xs text-fg-muted tabular-nums">
                {Math.round(ms)} ms
                {diff &&
                  (diff.count === 0
                    ? ' · Oförändrad'
                    : ` · ${diff.count} ${diff.count === 1 ? 'ändring' : 'ändringar'}`)}
              </div>
              <p className="select-text text-sm leading-6 [overflow-wrap:anywhere]">
                {words.length ? (
                  words.map((word, j) => (
                    <Fragment key={j}>
                      {j > 0 ? ' ' : ''}
                      {diff?.changed.has(j) ? (
                        <mark className="rounded-sm bg-accent-soft text-accent-soft-fg font-semibold">
                          {word}
                        </mark>
                      ) : (
                        word
                      )}
                    </Fragment>
                  ))
                ) : (
                  <span className="text-fg-muted">Inget tal identifierades.</span>
                )}
              </p>
              {error !== undefined && (
                <div className="mt-auto pt-3">
                  <p className="border-t pt-3 text-sm font-medium tabular-nums">
                    Ordfel (WER) ·{' '}
                    {(100 * error).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} %
                  </p>
                </div>
              )}
            </Card>
          )
        })}
      </div>
    </section>
  )
}
