import { Fragment, type JSX } from 'react'
import { IconCopy } from '../components/icons'
import { IconButton } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useApp } from '../store'
import { edits, wordError, type Result } from './comparison'

import type { LabWord } from '../../../shared/lab'
import { formatTimestamp } from '../format'

export function Words({
  words,
  seek,
  changed
}: {
  words: LabWord[]
  seek: (seconds: number) => void
  changed?: Set<number>
}): JSX.Element {
  return (
    <>
      {words.map((word, j) => (
        <Fragment key={j}>
          {j > 0 ? ' ' : ''}
          <button
            type="button"
            className="cursor-pointer rounded-sm hover:underline hover:text-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => seek(word.start)}
            title={`Spela från ${formatTimestamp(word.start)} · ${word.start.toFixed(2)} s`}
          >
            {changed?.has(j) ? (
              <mark className="rounded-sm bg-accent-soft text-accent-soft-fg font-semibold">
                {word.text}
              </mark>
            ) : (
              word.text
            )}
          </button>
        </Fragment>
      ))}
    </>
  )
}

export function Results({
  seek,
  results,
  reference
}: {
  seek: (seconds: number) => void
  results: Result[]
  reference: string
}): JSX.Element {
  const toast = useApp((s) => s.toast)
  return (
    <section aria-label="Resultat" className="space-y-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="text-lg font-semibold">Resultat</h2>
        <p className="text-xs text-fg-muted">
          Klicka på ett ord för att lyssna. Markerade ord skiljer sig från föregående kolumn.
        </p>
      </div>
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 192px), 1fr))' }}
      >
        {results.map(({ beam, text, ms, phrases, words }, i) => {
          const diff = i
            ? edits(
                results[i - 1].words.map((w) => w.text),
                words.map((w) => w.text)
              )
            : null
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
                {Math.round(ms)} ms{i > 0 ? ' extra' : ''}
                {diff &&
                  (diff.count === 0
                    ? ' · Oförändrad'
                    : ` · ${diff.count} ${diff.count === 1 ? 'ändring' : 'ändringar'}`)}
              </div>
              <p className="select-text text-sm leading-6 [overflow-wrap:anywhere]">
                {words.length ? (
                  <Words words={words} seek={seek} changed={diff?.changed} />
                ) : (
                  <span className="text-fg-muted">
                    {i && results[0].words.length
                      ? 'Tomt resultat trots att beam 1 hittade tal.'
                      : 'Inget tal identifierades.'}
                  </span>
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
