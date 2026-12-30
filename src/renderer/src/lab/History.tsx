import { useState, type JSX } from 'react'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useApp } from '../store'
import { recurrent, type Entry } from './historyStats'

const key = 'referat.tinyLab.history.v1'
function read(): Entry[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (
      Array.isArray(data) &&
      data.every(
        (e) =>
          typeof e.id === 'string' &&
          typeof e.language === 'string' &&
          Array.isArray(e.passes) &&
          e.passes.every(
            (p: Entry['passes'][number]) =>
              typeof p.label === 'string' &&
              Number.isFinite(p.ms) &&
              Array.isArray(p.errors) &&
              p.errors.every(Array.isArray)
          )
      )
    )
      return data
  } catch {
    /* Storage may be disabled. */
  }
  return []
}

export function History({ entry }: { entry?: Entry }): JSX.Element {
  const [entries, setEntries] = useState(read)
  const toast = useApp((s) => s.toast)
  const repeated = recurrent(entries)
  const existing = entries.some((e) => e.id === entry?.id)
  function write(next: Entry[]): void {
    try {
      if (next.length) localStorage.setItem(key, JSON.stringify(next))
      else localStorage.removeItem(key)
      setEntries(next)
      toast(next.length ? 'Historiken har uppdaterats' : 'Historiken har rensats')
    } catch {
      toast('Kunde inte spara historiken', 'error')
    }
  }
  return (
    <Card className="p-4 text-sm">
      <div className="flex flex-wrap gap-3 justify-between items-center">
        <h2 className="font-semibold">Testhistorik · {entries.length}</h2>
        {entry && (
          <Button
            size="sm"
            onClick={() =>
              write([entry, ...entries.filter((e) => e.id !== entry.id)].slice(0, 100))
            }
          >
            {existing ? 'Uppdatera sparat test' : 'Spara test'}
          </Button>
        )}
      </div>
      <p className="text-xs text-fg-muted mt-2">
        Spara upp till 100 tester lokalt. Tider, språk och eventuella felord från facit och
        transkribering sparas. Ljudet sparas aldrig. Ett resultat per inläst klipp.
      </p>
      {!!entries.length && (
        <details className="mt-3">
          <summary className="cursor-pointer font-medium text-accent">
            Visa historik och återkommande fel
          </summary>
          <p className="mt-3 font-medium">Facit → tolkat ord</p>
          <p className="my-1 text-xs text-fg-muted">
            Visas från två sparade test med samma språk och sökinställning. ∅ betyder att ett ord
            saknas.
          </p>
          {repeated.length ? (
            <ul className="mb-3 max-h-52 overflow-auto">
              {repeated.map(({ label, count }) => (
                <li key={label} className="flex justify-between gap-2">
                  <span className="break-all">{label}</span>
                  <span className="shrink-0">{count} test</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-3">Inga återkommande fel ännu.</p>
          )}
          <div className="divide-y border-y max-h-72 overflow-auto">
            {entries.map((e) => (
              <div key={e.id} className="py-2">
                <div className="flex justify-between items-center">
                  <span className="font-medium">
                    {new Date(e.at).toLocaleString('sv-SE')} · {e.language.toUpperCase()} ·{' '}
                    {Math.round(e.duration)} s
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => write(entries.filter((row) => row.id !== e.id))}
                  >
                    Ta bort test
                  </Button>
                </div>
                <ul className="text-xs text-fg-muted tabular-nums flex gap-3 flex-wrap">
                  {e.passes.map((p) => (
                    <li key={p.label}>
                      {p.label} · {p.ms} ms
                      {e.length
                        ? ` · WER ${Math.round((1000 * p.errors.length) / e.length) / 10} %`
                        : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-3">
            <Button size="sm" variant="ghost" onClick={() => write([])}>
              Rensa historik
            </Button>
          </div>
        </details>
      )}
    </Card>
  )
}
