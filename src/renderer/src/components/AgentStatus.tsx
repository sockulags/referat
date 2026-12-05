import type { JSX } from 'react'
import { useState } from 'react'
import type { AgentAction, ConnectionTestResult } from '../../../shared/types'
import { strings } from '../strings'
import { failedTest } from '../connectionTest'
import { Button } from './ui/Button'
import { IconAlert, IconCheck } from './icons'
import { ErrorDetail } from './ErrorDetail'

const t = strings.settings.summary
/** Codex's own repository, which explains every way to install it. */
const CODEX_INSTALL_URL = 'https://github.com/openai/codex'

/**
 * "Testa anslutning" for an agent backend: the result with the agent's version
 * and account, and what the user can do when it does not work yet — update
 * Codex, download the Claude program, or log in.
 */
export function AgentStatus({
  test,
  onModels
}: {
  /** Saves the settings first, then tests them. */
  test: () => Promise<ConnectionTestResult>
  onModels: (models: string[]) => void
}): JSX.Element {
  const [busy, setBusy] = useState<'test' | 'update' | 'download' | null>(null)
  const [result, setResult] = useState<ConnectionTestResult | null>(null)

  const show = (r: ConnectionTestResult): void => {
    setResult(r)
    if (r.models && r.models.length > 0) onModels(r.models)
  }

  const run = async (
    kind: 'test' | 'update' | 'download',
    job: () => Promise<ConnectionTestResult>
  ): Promise<void> => {
    setBusy(kind)
    try {
      show(await job())
    } catch (e) {
      show(failedTest(e))
    } finally {
      setBusy(null)
    }
  }

  const retest = (): Promise<void> => run('test', test)

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button
          variant="secondary"
          size="sm"
          onClick={retest}
          loading={busy === 'test'}
          disabled={busy !== null && busy !== 'test'}
        >
          {busy === 'test' ? strings.settings.testing : strings.settings.testConnection}
        </Button>
      </div>

      {result?.ok && (
        <div className="animate-fade-in flex flex-col gap-1.5">
          <p className="flex items-start gap-1.5 text-sm font-medium text-success">
            <IconCheck size={17} className="mt-0.5 shrink-0" />
            <span>{result.message}</span>
          </p>
          <Facts result={result} />
        </div>
      )}

      {result && !result.ok && (
        <div className="animate-fade-in flex flex-col gap-2.5">
          <div>
            <p className="flex items-start gap-1.5 text-sm font-medium text-danger">
              <IconAlert size={17} className="mt-0.5 shrink-0" />
              <span>{result.message}</span>
            </p>
            {result.detail && <ErrorDetail detail={result.detail} className="mt-1.5 ml-6" />}
          </div>
          <Facts result={result} />
          {result.action && (
            <ActionRow
              action={result.action}
              busy={busy}
              onUpdate={() => run('update', () => window.api.updateCodex())}
              onDownload={() =>
                run('download', async () => {
                  try {
                    await window.api.installClaudeRuntime()
                  } catch (e) {
                    return {
                      ...failedTest(e),
                      message: t.downloadClaudeFailed,
                      action: result.action
                    }
                  }
                  return test()
                })
              }
            />
          )}
        </div>
      )}
    </div>
  )
}

function Facts({ result }: { result: ConnectionTestResult }): JSX.Element | null {
  if (!result.version && !result.account) return null
  return (
    <dl className="ml-6 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
      {result.version && (
        <>
          <dt className="text-fg-muted">{t.status.version}</dt>
          <dd className="text-fg tabular-nums">{result.version}</dd>
        </>
      )}
      {result.account && (
        <>
          <dt className="text-fg-muted">{t.status.account}</dt>
          <dd className="text-fg break-all">{result.account}</dd>
        </>
      )}
    </dl>
  )
}

function ActionRow({
  action,
  busy,
  onUpdate,
  onDownload
}: {
  action: AgentAction
  busy: 'test' | 'update' | 'download' | null
  onUpdate: () => void
  onDownload: () => void
}): JSX.Element {
  const box = 'ml-6 flex flex-col items-start gap-2 text-sm text-fg-muted leading-relaxed'
  switch (action.kind) {
    case 'update-codex':
      return action.canRun ? (
        <div className={box}>
          <Button variant="primary" size="sm" onClick={onUpdate} loading={busy === 'update'}>
            {busy === 'update' ? t.updatingCodex : t.updateCodex}
          </Button>
        </div>
      ) : (
        <div className={box}>
          <p>{t.updateCodexManual}</p>
          <code className="rounded-md bg-surface-2 px-2 py-1 text-xs text-fg select-all">
            {action.command}
          </code>
        </div>
      )
    case 'install-codex':
      return (
        <div className={box}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void window.api.openExternal(CODEX_INSTALL_URL).catch(() => undefined)}
          >
            {t.installCodex}
          </Button>
        </div>
      )
    case 'codex-login':
      return <p className={box}>{t.codexLogin}</p>
    case 'download-claude':
      return (
        <div className={box}>
          <p>{t.downloadClaudeHint}</p>
          <Button variant="primary" size="sm" onClick={onDownload} loading={busy === 'download'}>
            {busy === 'download' ? t.downloadingClaude : t.downloadClaude}
          </Button>
        </div>
      )
    case 'claude-login':
      return (
        <div className={box}>
          <p>{t.claudeLoginHint}</p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void window.api.openClaudeLogin().catch(() => undefined)}
          >
            {t.claudeLogin}
          </Button>
        </div>
      )
  }
}
