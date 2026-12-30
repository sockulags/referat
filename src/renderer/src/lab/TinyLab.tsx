import { useEffect, useRef, useState, type JSX } from 'react'
import { IconImport, IconMic, IconStop, IconTrash, IconWave } from '../components/icons'
import { Button, IconButton } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Select, Textarea } from '../components/ui/Field'
import { Spinner } from '../components/ui/Spinner'
import { useAutofocusHeading } from '../components/useAutofocusHeading'
import { formatTimestamp } from '../format'
import { useApp } from '../store'
import { limitSeconds, microphone, readClip, type Recorder } from './audio'
import {
  splitPhrases,
  type Language,
  type Request,
  type ResponseMessage,
  type Result
} from './comparison'
import { Playback } from './Playback'
import { Results } from './Results'
import wasm from './tinyasr.wasm?url'
import sv from './models/nl-sv-no-da-is-af.tzf.gz?url'
import en from './models/en-ru-uk.tzf.gz?url'
import vad from './models/silero_vad.onnx.gz?url'

type Clip = { audio: Float32Array<ArrayBuffer>; name: string }
type Stage = 'idle' | 'opening' | 'recording' | 'reading' | 'loading' | 'running'
const local = (path: string): string => new URL(path, document.baseURI).href

export function TinyLab(): JSX.Element {
  const heading = useAutofocusHeading()
  const micId = useApp((s) => s.settings?.microphoneId)
  const [language, setLanguage] = useState<Language>('sv')
  const [raw, setRaw] = useState('')
  const [score, setScore] = useState(1.3)
  const [reference, setReference] = useState('')
  const [stage, setStage] = useState<Stage>('idle')
  const [clip, setClip] = useState<Clip | null>(null)
  const [level, setLevel] = useState({ seconds: 0, volume: 0 })
  const [error, setError] = useState('')
  const [results, setResults] = useState<Result[]>([])
  const [tested, setTested] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const resultArea = useRef<HTMLDivElement>(null)
  const recorder = useRef<Recorder | null>(null)
  const task = useRef<AbortController | null>(null)
  const phrases = splitPhrases(raw)
  const config = JSON.stringify([language, phrases, phrases.length ? score : 0])
  const busy = stage !== 'idle'
  const running = stage === 'loading' || stage === 'running'
  const valid = phrases.length <= 32 && phrases.every((p) => p.length <= 80)
  useEffect(() => () => task.current?.abort(), [])

  useEffect(() => {
    if (stage === 'idle' && results.length && !error) {
      resultArea.current?.scrollIntoView({ block: 'start' })
    }
  }, [stage, results.length, error])

  function begin(next: Stage): AbortSignal {
    task.current?.abort()
    task.current = new AbortController()
    setStage(next)
    setError('')
    return task.current.signal
  }

  function cancel(): void {
    recorder.current = null
    task.current?.abort()
    setStage('idle')
    if (running) setResults([])
  }

  function clear(): void {
    task.current?.abort()
    recorder.current = null
    setReference('')
    setClip(null)
    setResults([])
    setError('')
  }

  function compare(): void {
    if (!clip || busy || !valid) return
    const signal = begin('loading')
    setResults([])
    setTested(config)
    function fail(): void {
      if (signal.aborted) return
      task.current?.abort()
      setStage('idle')
      setError('Jämförelsen avbröts. Prova igen med ett kortare klipp.')
    }
    try {
      const worker = new Worker(new URL('./compare.worker.ts', import.meta.url), { type: 'module' })
      signal.addEventListener('abort', () => worker.terminate(), { once: true })
      worker.onerror = fail
      worker.onmessageerror = fail
      worker.onmessage = ({ data }: MessageEvent<ResponseMessage>) => {
        if (signal.aborted) return
        if (data.type === 'error') fail()
        if (data.type === 'ready') setStage('running')
        if (data.type === 'result') setResults((current) => [...current, data.result])
        if (data.type === 'done') {
          task.current?.abort()
          setStage('idle')
        }
      }
      worker.postMessage({
        wasm: local(wasm),
        model: local(language === 'sv' ? sv : en),
        vad: local(vad),
        language,
        phrases,
        score,
        audio: clip.audio
      } satisfies Request)
    } catch {
      fail()
    }
  }

  async function record(): Promise<void> {
    const signal = begin('opening')
    setLevel({ seconds: 0, volume: 0 })
    function fail(): void {
      if (signal.aborted) return
      setStage('idle')
      setError('Kunde inte spela in. Kontrollera mikrofonen och behörigheterna och försök igen.')
    }
    try {
      const mic = await microphone(
        micId,
        signal,
        (seconds, volume) => setLevel({ seconds, volume }),
        (audio) => {
          if (signal.aborted) return
          recorder.current = null
          setClip({ audio, name: 'Mikrofon' })
          setStage('idle')
        },
        fail
      )
      if (!signal.aborted) {
        recorder.current = mic
        setStage('recording')
      }
    } catch {
      fail()
    }
  }

  async function open(file: File): Promise<void> {
    const signal = begin('reading')
    try {
      const audio = await readClip(file, signal)
      if (!signal.aborted) setClip({ audio, name: file.name })
    } catch {
      if (!signal.aborted)
        setError('Välj en läsbar WAV- eller MP3-fil på högst 60 sekunder och 32 MB.')
    } finally {
      if (!signal.aborted) setStage('idle')
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-6 py-7">
      <div className="flex items-center justify-between gap-5">
        <div>
          <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight">
            TinyASR-labb
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Jämför beam 1 och 4 på samma ljudklipp. Allt körs lokalt.
          </p>
        </div>
        <Select
          aria-label="Talat språk"
          value={language}
          disabled={busy}
          onChange={(e) => setLanguage(e.target.value as Language)}
        >
          <option value="sv">Svenska</option>
          <option value="en">Engelska</option>
        </Select>
      </div>

      <Card className="divide-y">
        <div className="px-5 py-4">
          {clip ? (
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <h2 className="truncate text-sm font-medium">{clip.name}</h2>
                <IconButton label="Ta bort klipp" size="sm" disabled={busy} onClick={clear}>
                  <IconTrash size={16} />
                </IconButton>
              </div>
              <Playback audio={clip.audio} />
            </div>
          ) : stage === 'recording' ? (
            <div className="flex items-center gap-4">
              <Button iconLeft={<IconStop size={16} />} onClick={() => recorder.current?.stop()}>
                Stoppa
              </Button>
              <div
                role="meter"
                aria-label="Mikrofonnivå"
                aria-valuenow={Math.round(level.volume * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 flex-1 rounded-full bg-surface-2"
              >
                <div
                  style={{ width: 100 * level.volume + '%' }}
                  className="h-2 rounded-full bg-rec transition-all"
                />
              </div>
              <span className="text-sm tabular-nums">
                <span className="inline-block h-2 w-2 rounded-full bg-rec mr-2" />
                {formatTimestamp(level.seconds)} / 01:00
              </span>
              <Button variant="ghost" size="sm" onClick={cancel}>
                Avbryt
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                iconLeft={<IconMic size={17} />}
                disabled={busy}
                loading={stage === 'opening'}
                onClick={() => void record()}
              >
                Spela in
              </Button>
              <Button
                iconLeft={<IconImport size={17} />}
                disabled={busy}
                loading={stage === 'reading'}
                onClick={() => input.current?.click()}
              >
                Välj ljudfil
              </Button>
              <input
                ref={input}
                hidden
                type="file"
                accept=".wav,.mp3"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void open(file)
                }}
              />
              <span className="ml-auto text-xs text-fg-muted">
                WAV eller MP3 · Högst {limitSeconds} sekunder
              </span>
            </div>
          )}
        </div>
        <div className="p-5">
          <Textarea
            label="Egna ord och fraser (valfritt)"
            placeholder="Örebro, GitHub, ServiceNow"
            rows={2}
            className="min-h-16!"
            disabled={busy}
            value={raw}
            maxLength={2600}
            onChange={(e) => setRaw(e.target.value)}
            hint="Skriv ett uttryck per rad eller skilj dem åt med kommatecken. Då körs även beam 4 med ordlista."
          />
          {!valid && (
            <p role="alert" className="mt-2 text-sm text-danger">
              Ange högst 32 uttryck med högst 80 tecken vardera.
            </p>
          )}
          {phrases.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <label htmlFor="strength" className="text-sm font-medium">
                Ordlistans styrka
              </label>
              <input
                id="strength"
                type="range"
                className="accent-accent"
                min={0.5}
                max={3}
                step={0.1}
                value={score}
                disabled={busy}
                onChange={(e) => setScore(e.currentTarget.valueAsNumber)}
              />
              <output htmlFor="strength" className="text-sm tabular-nums">
                {score.toFixed(1).replace('.', ',')}
              </output>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || score === 1.3}
                onClick={() => setScore(1.3)}
              >
                Återställ
              </Button>
              <p className="text-xs text-fg-muted">
                Korta ord och långa fraser kan hoppas över. Hög styrka kan ge fler fel.
              </p>
            </div>
          )}
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer font-medium text-accent">
              Facit för att mäta ordfel{reference.trim() ? ' · ifyllt' : ''}
            </summary>
            <div className="pt-3">
              <Textarea
                aria-label="Facit"
                value={reference}
                maxLength={4000}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Skriv vad som faktiskt sades…"
                hint="WER räknar tillagda, borttagna och utbytta ord jämfört med facit. Skiljetecken och versaler ignoreras. Lägre är bättre."
              />
            </div>
          </details>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="text-xs text-fg-muted" role="status">
            {running ? (
              <span className="flex items-center gap-2">
                <Spinner size={16} />
                {stage === 'loading'
                  ? 'Laddar den lokala modellen…'
                  : `Kör test ${Math.min(results.length + 1, phrases.length ? 3 : 2)} av ${phrases.length ? 3 : 2}…`}
              </span>
            ) : !clip ? (
              'Klippet hålls i minnet tills du lämnar labbet.'
            ) : results.length && tested !== config ? (
              'Inställningarna har ändrats. Kör igen för nya resultat.'
            ) : (
              'Samma ljud används i alla körningar.'
            )}
          </div>
          {running ? (
            <Button onClick={cancel}>Avbryt</Button>
          ) : (
            <Button
              disabled={!clip || busy || !valid}
              onClick={compare}
              variant="primary"
              iconLeft={<IconWave size={18} />}
            >
              {results.length ? 'Jämför igen' : 'Jämför'}
            </Button>
          )}
        </div>
      </Card>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {results.length > 0 && (
        <div ref={resultArea} className="scroll-mt-24">
          <Results results={results} reference={reference} />
        </div>
      )}
      <details className="text-sm text-fg-muted">
        <summary className="cursor-pointer font-medium">Hur fungerar jämförelsen?</summary>
        <p className="mt-2 leading-relaxed">
          Beam 1 väljer det mest sannolika alternativet vid varje steg. Beam 4 följer upp till fyra
          alternativ. Ordlistan ger dina uttryck extra vikt under sökningen och fungerar bara med
          beam 4 här. Den ersätter inga ord i efterhand.
        </p>
        <p className="mt-2 leading-relaxed">
          Tiden gäller transkribering av det färdiga klippet, utan modelladdning. Första körningen
          kan ta längre tid. Labbet påverkar varken möten eller din vanliga ordlista.
        </p>
      </details>
    </div>
  )
}
