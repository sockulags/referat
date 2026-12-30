import {
  useImperativeHandle,
  type Ref,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX
} from 'react'
import { IconPlay, IconPause } from '../components/icons'
import { IconButton } from '../components/ui/Button'
import { formatTimestamp } from '../format'

export type Player = { seek: (seconds: number) => void }
export function Playback({
  audio,
  ref
}: {
  ref: Ref<Player>
  audio: Float32Array<ArrayBuffer>
}): JSX.Element {
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const position = useRef(0)
  const duration = audio.length / 16000
  const [revision, restart] = useState(0)
  useImperativeHandle(
    ref,
    () => ({
      seek(seconds) {
        position.current = Math.min(duration, Math.max(0, seconds))
        setTime(position.current)
        restart((r) => r + 1)
        setPlaying(true)
      }
    }),
    [duration]
  )
  const peaks = useMemo(() => {
    const bars = 120
    return Array.from({ length: bars }, (_, i) => {
      let peak = 0
      for (let j = Math.floor((i * audio.length) / bars); j < ((i + 1) * audio.length) / bars; j++)
        peak = Math.max(peak, Math.abs(audio[j]))
      return Math.max(2, Math.sqrt(peak) * 40)
    })
  }, [audio])
  useEffect(() => {
    if (!playing) return
    const ctx = new AudioContext()
    const src = ctx.createBufferSource()
    const data = ctx.createBuffer(1, audio.length, 16000)
    data.copyToChannel(audio, 0)
    src.buffer = data
    src.connect(ctx.destination)
    const start = ctx.currentTime - position.current
    src.start(0, position.current)
    const timer = setInterval(() => {
      position.current = Math.min(duration, ctx.currentTime - start)
      setTime(position.current)
    }, 50)
    src.onended = () => {
      clearInterval(timer)
      position.current = 0
      setTime(0)
      setPlaying(false)
    }
    return () => {
      src.onended = null
      clearInterval(timer)
      void ctx.close()
    }
  }, [audio, duration, playing, revision])
  return (
    <div className="flex items-center gap-3">
      <IconButton
        label={playing ? 'Pausa' : 'Lyssna'}
        variant="secondary"
        onClick={() => setPlaying(!playing)}
      >
        {playing ? <IconPause size={17} /> : <IconPlay size={17} />}
      </IconButton>
      <div className="relative flex h-10 flex-1 items-center gap-0.5 rounded-md focus-within:ring-2 focus-within:ring-ring">
        {peaks.map((height, i) => (
          <span
            key={i}
            style={{ height }}
            className={`flex-1 rounded-full ${i / peaks.length < time / duration ? 'bg-accent' : 'bg-accent/40'}`}
          />
        ))}
        <input
          type="range"
          min={0}
          step="any"
          max={duration}
          value={time}
          aria-label="Position i klippet"
          aria-valuetext={formatTimestamp(time)}
          className="absolute inset-0 w-full cursor-pointer opacity-0"
          onChange={(e) => {
            setPlaying(false)
            position.current = e.currentTarget.valueAsNumber
            setTime(position.current)
          }}
        />
      </div>
      <span className="text-xs tabular-nums text-fg-muted">
        {formatTimestamp(time)} / {formatTimestamp(duration)}
      </span>
    </div>
  )
}
