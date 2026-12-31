import type { JSX } from 'react'
import { useState } from 'react'
import type { AppSettings, DictationBackend, SpeechModel } from '../../../../shared/types'
import { useApp } from '../../store'
import { strings } from '../../strings'
import { ComponentInstallCard } from '../../components/LocalAiComponents'
import { useLocalAiComponents } from '../../components/useLocalAiComponents'
import { cn } from '../../components/ui/cn'
import { Section } from './Section'

function Choices<T extends string>({
  title,
  name,
  value,
  options,
  labels,
  disabled,
  choose
}: {
  title: string
  name: string
  value: T
  options: T[]
  labels: Record<T, { label: string; hint: string }>
  disabled: boolean
  choose: (next: T) => void
}): JSX.Element {
  return (
    <fieldset disabled={disabled} className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-fg">{title}</legend>
      {options.map((option) => (
        <label
          key={option}
          className={cn(
            'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3',
            value === option ? 'border-accent bg-accent-soft' : 'border-border'
          )}
        >
          <input
            type="radio"
            name={name}
            className="mt-1 accent-accent"
            checked={value === option}
            onChange={() => choose(option)}
          />
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-fg">{labels[option].label}</span>
            <span className="text-xs leading-relaxed text-fg-muted">{labels[option].hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

export function SpeechSection({ settings }: { settings: AppSettings }): JSX.Element {
  const patchSettings = useApp((s) => s.patchSettings)
  const toast = useApp((s) => s.toast)
  const components = useLocalAiComponents()
  const sp = strings.settings.speech
  const [saving, setSaving] = useState(false)
  const [backend, setBackend] = useState<DictationBackend>(settings.dictationBackend)
  const [model, setModel] = useState<SpeechModel>(settings.speechModel)

  const save = async (
    change: Partial<Pick<AppSettings, 'speechModel' | 'dictationBackend'>>
  ): Promise<void> => {
    setSaving(true)
    try {
      await window.api.saveGeneralSettings(change)
      if (change.speechModel) setModel(change.speechModel)
      if (change.dictationBackend) setBackend(change.dictationBackend)
      patchSettings(change)
      toast(strings.common.saved)
    } catch (error) {
      toast(error instanceof Error ? error.message : sp.modelFailed, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Section title={sp.title} description={sp.description}>
      <div className="flex flex-col gap-3">
        <ComponentInstallCard
          component="dictation-cpu"
          title={sp.cpuTitle}
          description={sp.cpuDescription}
          detail={sp.cpuSize}
          manager={components}
        />
        <ComponentInstallCard
          component="dictation-gpu"
          title={sp.gpuTitle}
          description={sp.gpuDescription}
          detail={sp.gpuSize}
          manager={components}
        />
      </div>
      <Choices<DictationBackend>
        title={sp.dictationEngine}
        name="dictation-backend"
        value={backend}
        options={['faster-whisper', 'whisper.cpp']}
        labels={sp.engines}
        disabled={saving}
        choose={(next) => void save({ dictationBackend: next })}
      />
      {backend === 'whisper.cpp' && (
        <p className="text-xs leading-relaxed text-fg-muted">{sp.timedHint}</p>
      )}
      <Choices<SpeechModel>
        title={sp.model}
        name="speech-model"
        value={model}
        options={['auto', 'small', 'medium', 'large']}
        labels={sp.models}
        disabled={saving}
        choose={(next) => void save({ speechModel: next })}
      />
      <p className="text-xs leading-relaxed text-fg-muted">{sp.modelHint}</p>
    </Section>
  )
}
