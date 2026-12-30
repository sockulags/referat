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
import { splitPhrases, passes, type Result } from './comparison'
import type { Detection, LabLanguage, LabMode, LabReply, LabWord } from '../../../shared/lab'
import { Playback, type Player } from './Playback'
import { Results, Words } from './Results'
import { History } from './History'
import { summarize } from './historyStats'

type Clip = { audio: Float32Array<ArrayBuffer>; name: string; id: string }
type Stage = 'idle' | 'opening' | 'recording' | 'reading' | 'loading' | 'running' | 'finishing'
const names = { sv: 'Svenska', en: 'Engelska' }
const release = (): void => {
  void window.api.tinyLab({ type: 'dispose' }).catch(() => {})
}

export function TinyLab(): JSX.Element {
  const heading = useAutofocusHeading()
  const micId = useApp((s) => s.settings?.microphoneId)
  const [language, setLanguage] = useState<LabMode>('auto')
  const [detection, setDetection] = useState<Detection | null>(null)
  const [live, setLive] = useState<LabWord[]>([])
  const [liveLang, setLiveLang] = useState<LabLanguage>('sv')
  const [threads, setThreads] = useState(0)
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
  const player = useRef<Player>(null)
  const resultArea = useRef<HTMLDivElement>(null)
  const recorder = useRef<Recorder | null>(null)
  const task = useRef<AbortController | null>(null)
  const phrases = splitPhrases(raw)
  const spoken = language === 'auto' ? (detection?.language ?? liveLang) : language
  const config = JSON.stringify([spoken, phrases, phrases.length ? score : 0])
  const busy = stage !== 'idle'
  const running = stage === 'loading' || stage === 'running'
  const valid = phrases.length <= 32 && phrases.every((p) => p.length <= 80 && !/[\r\0]/.test(p))
  useEffect(() => {
    let mounted = true
    void window.api.tinyLab({ type: 'prepare', language: 'auto' }).then(
      (r) => {
        if (mounted) setThreads(r.threads)
      },
      () => {
        if (mounted && !task.current) setError('Kunde inte ladda TinyASR. Försök igen.')
      }
    )
    return () => {
      mounted = false
      task.current?.abort()
      release()
    }
  }, [])

  useEffect(() => {
    if (stage === 'idle' && results.length && !error) {
      resultArea.current?.scrollIntoView({ block: 'start' })
    }
  }, [stage, results.length, error])

  function seek(t: number): void {
    player.current?.seek(t)
  }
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
    if (running) {
      setResults([])
      setThreads(0)
      release()
    } else {
      setLive([])
      setDetection(null)
      void window.api.tinyLab({ type: 'close' }).catch(() => {})
    }
  }

  function clear(): void {
    task.current?.abort()
    recorder.current = null
    setReference('')
    setClip(null)
    setLive([])
    setDetection(null)
    setResults([])
    setError('')
  }

  async function compare(): Promise<void> {
    if (!clip || busy || !valid) return
    const signal = begin('loading')
    setResults([])
    setTested(config)
    try {
      const ready = await window.api.tinyLab({ type: 'prepare', language: spoken })
      if (signal.aborted) return
      setThreads(ready.threads)
      setStage('running')
      const runs = passes(phrases)
      for (const [i, pass] of runs.entries()) {
        const { words, ms } = await window.api.tinyLab({
          type: 'file',
          language: spoken,
          more: i < runs.length - 1,
          ...pass,
          score,
          audio: clip.audio.buffer
        })
        if (signal.aborted) return
        if (!words || ms === undefined) throw new Error('Empty response')
        const text = words.map((w) => w.text).join(' ')
        setResults((current) => [...current, { ...pass, words, text, ms }])
      }
    } catch {
      if (!signal.aborted) {
        setResults([])
        setError('Jämförelsen avbröts. Prova igen med ett kortare klipp.')
      }
    } finally {
      if (!signal.aborted) setStage('idle')
    }
  }

  async function record(): Promise<void> {
    const signal = begin('opening')
    setLevel({ seconds: 0, volume: 0 })
    function fail(): void {
      if (signal.aborted) return
      cancel()
      setError('Kunde inte spela in. Kontrollera mikrofonen och behörigheterna och försök igen.')
    }
    function update(r: LabReply): void {
      if (signal.aborted) return
      if (r.words) setLive(r.words)
      if (r.language) setLiveLang(r.language)
      setDetection(r.detection ?? null)
    }
    try {
      const ready = await window.api.tinyLab({ type: 'start', language, initial: liveLang })
      if (signal.aborted) return
      setThreads(ready.threads)
      if (language !== 'auto') setLiveLang(language)
      const mic = await microphone(
        micId,
        signal,
        (seconds, volume, audio) => {
          setLevel({ seconds, volume })
          void window.api.tinyLab({ type: 'chunk', audio }).then(update, fail)
        },
        (audio) => {
          if (signal.aborted) return
          recorder.current = null
          setStage('finishing')
          void window.api
            .tinyLab({ type: 'finish' })
            .then(update, () => {
              if (!signal.aborted)
                setError('Livetexten kunde inte slutföras. Klippet går att jämföra.')
            })
            .finally(() => {
              if (!signal.aborted) {
                setClip({ audio, name: 'Mikrofon', id: crypto.randomUUID() })
                setStage('idle')
              }
            })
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
      if (signal.aborted) return
      if (language === 'auto') {
        const r = await window.api.tinyLab({ type: 'detect', audio: audio.buffer })
        if (signal.aborted) return
        setThreads(r.threads)
        setDetection(r.detection ?? null)
      }
      setClip({ audio, name: file.name, id: crypto.randomUUID() })
    } catch {
      if (!signal.aborted)
        setError('Välj en läsbar WAV- eller MP3-fil på högst 60 sekunder och 32 MB.')
    } finally {
      if (!signal.aborted) setStage('idle')
    }
  }

  async function select(mode: LabMode): Promise<void> {
    setLanguage(mode)
    if (!clip || mode !== 'auto' || detection) return
    const signal = begin('reading')
    try {
      const r = await window.api.tinyLab({ type: 'detect', audio: clip.audio.buffer })
      if (!signal.aborted) setDetection(r.detection ?? null)
    } catch {
      if (!signal.aborted) setError('Kunde inte identifiera språket. Välj språk manuellt.')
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
            Jämför beam 1 och 4 på samma ljudklipp. Allt körs lokalt
            {threads ? ` · ${threads} ${threads === 1 ? 'tråd' : 'trådar'}` : ''}.
          </p>
        </div>
        <Select
          aria-label="Talat språk"
          value={language}
          disabled={busy}
          onChange={(e) => void select(e.target.value as LabMode)}
        >
          <option value="auto">Automatiskt</option>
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
              <Playback ref={player} audio={clip.audio} />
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
          {(stage === 'recording' || stage === 'finishing' || clip) && language === 'auto' && (
            <p role="status" className="mt-3 text-xs text-fg-muted">
              {detection
                ? `${names[detection.language]} · ${Math.round(detection.confidence * 100)} % säkerhet${detection.confidence < 0.6 ? ' · Kontrollera gärna språkvalet.' : ''}`
                : clip
                  ? `Osäkert språk. Använder ${names[spoken].toLowerCase()} tills du väljer språk.`
                  : `Identifierar språk… Börjar på ${names[liveLang].toLowerCase()}.`}
            </p>
          )}
          {(stage === 'recording' || stage === 'finishing' || live.length > 0) && (
            <div className="mt-4 rounded-lg bg-surface-2 p-4">
              <h2 className="text-xs font-medium text-fg-muted">
                Livetext · {names[liveLang]} · Beam 1{stage === 'finishing' ? ' · Slutför…' : ''}
              </h2>
              <p className="mt-1 text-sm leading-6 [overflow-wrap:anywhere]" aria-label="Livetext">
                {clip ? (
                  <Words seek={seek} words={live} />
                ) : live.length ? (
                  live.map((w) => w.text).join(' ')
                ) : (
                  'Lyssnar…'
                )}
              </p>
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
          <Results seek={seek} results={results} reference={reference} />
        </div>
      )}
      <History
        entry={
          clip && !busy && results.length && tested === config
            ? summarize(clip.id, spoken, clip.audio.length / 16000, results, reference, score)
            : undefined
        }
      />
      <details className="text-sm text-fg-muted">
        <summary className="cursor-pointer font-medium">Hur fungerar jämförelsen?</summary>
        <p className="mt-2 leading-relaxed">
          Beam 1 väljer det mest sannolika alternativet vid varje steg. Beam 4 följer upp till fyra
          alternativ. Ordlistan ger dina uttryck extra vikt under sökningen och fungerar bara med
          beam 4 här. Den ersätter inga ord i efterhand.
        </p>
        <p className="mt-2 leading-relaxed">
          Tiderna visar vad varje steg tar utan modelladdning. Beam 4 kan återanvända ljudanalysen
          från beam 1 i samma jämförelse. Varje sökning körs på nytt. Labbet påverkar varken möten
          eller din vanliga ordlista.
        </p>
      </details>
    </div>
  )
}
