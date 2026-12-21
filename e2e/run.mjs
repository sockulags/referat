// E2E walkthrough of the referat app: onboarding -> recording -> mock pipeline
// -> protocol. Assumes `npm run build` has produced out/ and that a mock
// OpenAI-compatible server is listening on :8000 (see e2e/runner.mjs).
//
// Deterministic and CI-friendly:
//  - fresh, isolated userData under RUNNER_TEMP/os.tmpdir via the
//    REFERAT_USER_DATA test hook, so runs never share first-run state;
//  - fake mic via Chromium flags so recording works headlessly, fed with a
//    generated file of tone bursts and pauses so live windows are cut at a
//    pause the way they are with real speech;
//  - screenshots to e2e/artifacts/;
//  - collects renderer console errors;
//  - exits non-zero on any failed assertion, pipeline error, or console error.
/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..')
const ARTIFACTS = path.join(HERE, 'artifacts')
fs.rmSync(ARTIFACTS, { recursive: true, force: true })
fs.mkdirSync(ARTIFACTS, { recursive: true })

// Fresh isolated userData for a clean first run.
const tmpRoot = process.env.RUNNER_TEMP || os.tmpdir()
const userData = fs.mkdtempSync(path.join(tmpRoot, 'referat-e2e-'))

/**
 * 16-bit mono WAV of 2 s tone, 0.8 s silence, repeated. Chromium's default
 * fake mic never goes quiet, so a live window would only ever end at its
 * maximum length; real speech pauses, and this is what that looks like.
 */
function writeSpeechLikeWav(file, seconds = 60, rate = 16000) {
  const samples = seconds * rate
  const buf = Buffer.alloc(44 + samples * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + samples * 2, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) {
    const t = i / rate
    const on = t % 2.8 < 2
    const v = on ? Math.sin(2 * Math.PI * 440 * t) * 0.3 : 0
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2)
  }
  fs.writeFileSync(file, buf)
}
const fakeAudio = path.join(userData, 'fake-mic.wav')
writeSpeechLikeWav(fakeAudio)
// Never contact a real Outlook profile during the walkthrough.
const calendarFixture = path.join(userData, 'outlook.json')
fs.writeFileSync(calendarFixture, '[]')
const callFixture = path.join(userData, 'calls.txt')
const micRoot = 'HKEY_CURRENT_USER\\Software\\ConsentStore\\microphone'
fs.writeFileSync(callFixture, micRoot)

const electronExe = path.join(
  REPO,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron'
)
const mainEntry = path.join(REPO, 'out', 'main', 'index.js')

const consoleErrors = []
const failures = []
let step = 0

function assert(cond, message) {
  if (cond) {
    console.log(`PASS  ${message}`)
  } else {
    console.log(`FAIL  ${message}`)
    failures.push(message)
  }
}

let app
let page
const shot = async (name) => {
  step++
  const file = path.join(ARTIFACTS, `${String(step).padStart(2, '0')}-${name}.png`)
  try {
    await page.screenshot({ path: file })
  } catch {
    /* window may be gone during teardown */
  }
}

/** True if the given exact text is visible within the timeout. */
async function seen(text, timeout = 15000) {
  try {
    await page.getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout })
    return true
  } catch {
    return false
  }
}

async function main() {
  if (!fs.existsSync(mainEntry)) {
    throw new Error(`Missing build output: ${mainEntry} — run \`npm run build\` first`)
  }
  // Electron 43 dropped the postinstall hook that used to fetch this binary, so
  // a missing dist/ is now a plausible state after a plain install. Playwright
  // reports it as a bare "Process failed to launch!", which says nothing about
  // the cause — check it here and name the fix instead.
  if (!fs.existsSync(electronExe)) {
    throw new Error(
      `Missing Electron binary: ${electronExe}\n` +
        'The electron package no longer downloads it on install. Run `npm run postinstall` ' +
        '(or `npx install-electron`) before the E2E run.'
    )
  }

  app = await electron.launch({
    executablePath: electronExe,
    args: [
      mainEntry,
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${fakeAudio}`
    ],
    env: {
      ...process.env,
      REFERAT_USER_DATA: userData,
      REFERAT_CALENDAR_FIXTURE: calendarFixture,
      REFERAT_CALL_FIXTURE: callFixture,
      // A stand-in Codex, so the Codex card can be tested end to end.
      REFERAT_CODEX_PATH: path.join(HERE, 'fixtures', 'codex.cmd')
    }
  })

  page = await app.firstWindow()
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })
  await page.waitForLoadState('domcontentloaded')
  await page.waitForTimeout(1500)

  // --- Onboarding step 1: welcome
  await shot('onboarding-welcome')
  assert(await seen('Kom igång'), 'onboarding welcome screen shows "Kom igång"')
  await page.getByText('Kom igång', { exact: true }).click()
  await page.waitForTimeout(400)

  // --- Step 2: where does the AI run -> company server
  await shot('onboarding-provider')
  await page.getByText('På företagets server').click()
  await page.waitForTimeout(400)
  const addr = page.locator('input[type="text"], input[type="url"], input:not([type])').first()
  await addr.fill('http://localhost:8000/v1')
  await page.getByText('Nästa', { exact: true }).click()
  await page.waitForTimeout(400)

  // --- Step 3: who writes the summary. A Codex on the computer is preselected;
  // this walkthrough keeps the company server for the summary too.
  await shot('onboarding-summary')
  assert(await seen('Vem skriver sammanfattningen?'), 'onboarding asks who writes the summary')
  assert(
    (await page.getByRole('radio', { name: /Codex/ }).getAttribute('aria-checked')) === 'true',
    'a Codex found on the computer is preselected'
  )
  assert(await seen('Hittad på datorn'), 'the found Codex is marked as found')
  await page.getByText('Samma som transkriberingen').click()
  await page.getByText('Nästa', { exact: true }).click()
  await page.waitForTimeout(400)

  // --- Step 4: connection test (mock server delays ~2-3s per endpoint)
  await shot('onboarding-test')
  await page.getByText('Testa anslutningen', { exact: true }).click()
  await page.waitForTimeout(9000)
  await shot('onboarding-test-result')
  const nasta = page.getByText('Nästa', { exact: true })
  if (await nasta.count()) await nasta.first().click()
  else await page.getByText('Fortsätt ändå').click()
  await page.waitForTimeout(400)

  // --- Step 5: mic test
  await shot('onboarding-mic')
  await page.waitForTimeout(2500)
  await shot('onboarding-mic-live')
  await page.getByText('Nästa', { exact: true }).click()
  await page.waitForTimeout(400)

  // --- Step 6: dictation, optional; it cannot be turned on uninstalled
  await shot('onboarding-dictation')
  assert(await seen('Vill du också kunna diktera?'), 'onboarding offers dictation last')
  assert(
    await page.getByRole('switch', { name: 'Diktera med F9' }).isDisabled(),
    'dictation cannot be turned on in onboarding before it is installed'
  )
  assert(await seen('Klar — sätt igång'), 'the dictation step shows the finish button')
  await page.getByText('Klar — sätt igång').click()
  await page.waitForTimeout(1000)

  // --- Home: onboarding complete
  await shot('home-empty')
  assert(await seen('Starta inspelning'), 'onboarding completes -> home shows "Starta inspelning"')

  // The provider selected during onboarding must reach the first preview
  // immediately, even before a settings visit or restart.
  await page.locator('input[type="file"]').setInputFiles(fakeAudio)
  const initialImport = page.getByRole('dialog', { name: 'Importera inspelning' })
  await initialImport.locator('dl').waitFor()
  assert(
    (await initialImport.locator('dd').allTextContents()).filter((t) =>
      t.includes('localhost:8000')
    ).length === 2,
    'first import previews the saved transcription and summary providers'
  )
  await initialImport.getByRole('button', { name: 'Avbryt' }).click()

  // --- Settings: enable speaker identification against the mock server
  await page.getByRole('button', { name: 'Inställningar', exact: true }).click()
  await page.waitForTimeout(1000)
  await shot('settings')
  const settingsTab = async (name) => {
    await page.getByRole('tab', { name, exact: true }).click()
    await page.waitForTimeout(300)
  }
  assert((await page.getByRole('tab').count()) === 6, 'settings are split into six tabs')
  assert(
    (await page
      .getByRole('tab', { name: 'Allmänt', exact: true })
      .getAttribute('aria-selected')) === 'true',
    'settings open on the general tab'
  )

  // In the background: with the setting on, closing the window hides it to
  // the tray instead of quitting, and it can be shown again.
  await page.getByLabel('Ligg kvar i systemfältet när fönstret stängs', { exact: true }).click()
  // With detection disabled, calendar choices must not promise a call prompt.
  await page.getByLabel('Fråga när ett möte börjar', { exact: true }).click()
  await page.waitForTimeout(500)
  const closed = await app.evaluate(
    ({ BrowserWindow }) =>
      new Promise((resolve) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.close()
        setTimeout(
          () =>
            resolve({ windows: BrowserWindow.getAllWindows().length, visible: win.isVisible() }),
          500
        )
      })
  )
  assert(
    closed.windows === 1 && closed.visible === false,
    `closing the window keeps referat running in the tray (got ${JSON.stringify(closed)})`
  )
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show())
  await page.waitForTimeout(500)

  await settingsTab('Möten')
  assert(await seen('Identifiera talare'), 'the meetings tab shows the speaker section')
  const transcriptionCard = page
    .getByRole('heading', { name: 'Transkribering', exact: true })
    .locator('../..')
  await transcriptionCard.getByLabel('Förval').selectOption('built-in')
  assert(
    await seen('Installera taligenkänningen under fliken Taligenkänning först.'),
    'built-in transcription points to the shared speech recognition'
  )
  await transcriptionCard.getByRole('button', { name: 'Taligenkänning och modell' }).click()
  await page.waitForTimeout(300)
  assert(
    await seen('Taligenkänning på den här datorn'),
    'the speech tab offers the speech recognition component'
  )
  assert((await page.getByRole('radio').count()) === 4, 'the speech tab offers four model choices')
  await page.getByLabel(/^Medel/).check()
  await page.waitForTimeout(300)
  assert(
    (await page.evaluate(() => window.api.getSettings())).speechModel === 'medium',
    'the chosen speech model is saved'
  )
  await shot('settings-speech')
  await settingsTab('Möten')
  await transcriptionCard.getByLabel('Förval').selectOption('custom')

  // Codex summary backend: the card hides the HTTP and key fields, tests the
  // app-server (the mock Codex) and shows its version, account and models.
  await settingsTab('AI-tjänst')
  const summaryCard = page
    .getByRole('heading', { name: 'Sammanfattning', exact: true })
    .locator('../..')
  await summaryCard.getByRole('radio', { name: /^Codex/ }).click()
  await page.waitForTimeout(300)
  assert(
    (await summaryCard.getByLabel('API-nyckel').count()) === 0,
    'the Codex card does not ask for an API key'
  )
  await summaryCard.getByRole('button', { name: 'Testa anslutning', exact: true }).click()
  await summaryCard.getByText('test@example.com').waitFor({ timeout: 20000 })
  assert(await seen('Fungerar'), 'the Codex test passes against the app-server')
  assert(await seen('0.166.0'), "the Codex test shows Codex's version")
  const savedCodexSettings = await page.evaluate(() => window.api.getSettings())
  assert(
    savedCodexSettings.summary.backend === 'codex',
    'the Codex card persists the codex backend'
  )
  await shot('settings-codex')

  // Restore the mock HTTP summary provider used by the rest of this walkthrough.
  await summaryCard.getByRole('radio', { name: /^API-nyckel/ }).click()
  await summaryCard.getByLabel('Tjänst').selectOption('custom')
  await summaryCard.getByLabel('Bas-URL').fill('http://localhost:8000/v1')
  await summaryCard.getByRole('button', { name: 'Spara', exact: true }).click()

  await settingsTab('Möten')
  await page.getByLabel('Identifiera talare').click()
  await page.waitForTimeout(300)
  // Voice recognition across meetings (renaming a speaker saves a profile).
  assert(await seen('Känn igen talare mellan möten'), 'settings shows the voice recognition toggle')
  await page.getByLabel('Känn igen talare mellan möten').click()
  await page.waitForTimeout(300)
  await page.getByLabel('Kör talaridentifiering').selectOption('server')
  await page.getByLabel('Serveradress').fill('http://localhost:8000')
  await page
    .getByRole('heading', { name: 'Talare', exact: true })
    .locator('../..')
    .getByRole('button', { name: 'Spara', exact: true })
    .click()
  await page.waitForTimeout(1000)
  await shot('settings-diarization')

  // Dictation: it cannot be switched on before its component is installed,
  // which this walkthrough does not download.
  await settingsTab('Diktering')
  const dictationCard = page
    .getByRole('heading', { name: 'Diktering', exact: true })
    .locator('../..')
  assert(
    await seen('Installera taligenkänningen under fliken Taligenkänning först.'),
    'dictation asks for its component before it can be turned on'
  )
  assert(
    await dictationCard.getByRole('switch', { name: 'Diktera med en tangent' }).isDisabled(),
    'dictation cannot be turned on before it is installed'
  )
  await shot('settings-dictation')
  assert(
    (await page.getByRole('button', { name: 'Diktat', exact: true }).count()) === 0,
    'the dictation history stays out of the menu while dictation is off'
  )
  await page.getByRole('button', { name: 'Hem', exact: true }).click()
  await page.waitForTimeout(1000)
  assert(await seen('Starta inspelning'), 'back home after enabling speaker identification')

  const title = page.getByPlaceholder(/titel/i)
  // The template picker decides what the automatic summary becomes.
  const templatePicker = page.getByLabel('Sammanfattning', { exact: true })
  assert((await templatePicker.count()) > 0, 'home shows the summary template picker')
  const templateNames = await templatePicker.locator('option').allTextContents()
  assert(
    templateNames.includes('Protokoll') && templateNames.includes('Uppföljningsmejl'),
    `template picker lists the built-in templates (got ${JSON.stringify(templateNames)})`
  )

  if (await title.count()) await title.fill('Veckomöte HR')
  await page.getByText('Starta inspelning', { exact: true }).first().click()
  await page.waitForTimeout(3000)

  // --- Recording: timer + stop control visible
  await shot('recording')
  const stopVisible = await seen('Stoppa och spara')
  assert(stopVisible, 'recording view shows the "Stoppa och spara" control')
  assert(
    await seen('Kom ihåg att berätta för deltagarna att mötet spelas in.', 3000),
    'the recording view reminds the user to tell participants'
  )
  const timerText = await page
    .locator('.tabular-nums')
    .first()
    .textContent()
    .catch(() => '')
  assert(/\d{1,2}:\d{2}/.test(timerText || ''), `recording view shows a timer (got "${timerText}")`)
  // The mock transcriber runs on localhost, so live text is on by default.
  assert(await seen('Live-text', 2000), 'recording view shows the live text panel')
  const privateText = 'Dubbelkolla med Ebba privat'
  const capture = page.getByRole('region', { name: 'Privata anteckningar' })
  await page.keyboard.press('Control+b')
  await capture.getByText(/1 totalt/).waitFor()
  await page.getByRole('button', { name: 'Pausa', exact: true }).click()
  await page.keyboard.press('Control+n')
  const noteInput = capture.getByLabel('Privat anteckning', { exact: true })
  await noteInput.fill(privateText)
  await shot('paused-note')
  await page.waitForTimeout(1250)
  await noteInput.press('Enter')
  await capture.getByText(/2 totalt/).waitFor()
  await capture.getByRole('button', { name: /Bokmärke/ }).click()
  await capture.getByText(/3 totalt/).waitFor()
  await page.getByRole('button', { name: 'Återuppta' }).click()
  await page.waitForTimeout(12000)
  // The fake mic's tone gives the first window after ~10s, then the mock
  // answers in ~3s; allow some slack on slow runners.
  const liveText = await page
    .getByTestId('live-transcript')
    .getByText(/rekryteringar/)
    .first()
    .waitFor({ state: 'visible', timeout: 10000 })
    .then(() => true)
    .catch(() => false)
  await shot('recording-12s')
  assert(liveText, 'live text from the transcriber appears while still recording')
  await capture.getByRole('button', { name: /Anteckna/ }).click()
  const draftText = 'Eget utkast vid stopp'
  await noteInput.fill(draftText)
  await page.getByText('Stoppa och spara').click()
  await page.waitForTimeout(1500)

  // --- Pipeline -> protocol (transcription ~3s + summary ~2s + buffer)
  await shot('pipeline')
  const done = await seen('Protokoll', 40000)
  assert(done, 'pipeline reaches done -> protocol tab appears')
  await page.waitForTimeout(1000)
  await shot('meeting-done')
  const actionItem = page.getByLabel('Actionpunkt', { exact: true }).first()
  const extracted = await actionItem
    .waitFor({ state: 'visible', timeout: 20000 })
    .then(async () => (await actionItem.inputValue()) === 'Ta fram en ny annonsmall')
    .catch(() => false)
  assert(extracted, 'the pipeline takes the action items out and the meeting view lists them')
  await actionItem.scrollIntoViewIfNeeded()
  await shot('action-items')

  // Editing: the change saves on its own and is still there after leaving
  // the meeting and coming back.
  await actionItem.fill('Ta fram en ny annonsmall och skicka den till HR')
  await page.getByLabel('Ansvarig', { exact: true }).first().fill('Anna Berg')
  await page.waitForTimeout(1000)
  await page.getByRole('button', { name: 'Hem', exact: true }).click()
  await page.waitForTimeout(600)
  await page
    .getByRole('button', { name: /^Öppna möte: / })
    .first()
    .click()
  await page.waitForTimeout(1000)
  assert(
    (await page.getByLabel('Actionpunkt', { exact: true }).first().inputValue()) ===
      'Ta fram en ny annonsmall och skicka den till HR',
    'an edited action item is saved and still there after leaving the meeting'
  )
  assert(
    (await page.getByLabel('Ansvarig', { exact: true }).first().inputValue()) === 'Anna Berg',
    'an edited owner is saved'
  )
  await page.getByRole('button', { name: 'Kopiera som lista', exact: true }).click()
  await page.waitForTimeout(800)
  const copiedList = await app.evaluate(({ clipboard }) => clipboard.readText())
  assert(
    copiedList === '- Ta fram en ny annonsmall och skicka den till HR — Anna Berg',
    `the action items copy as a list (got ${JSON.stringify(copiedList)})`
  )
  assert(
    (
      await page
        .locator('section[aria-labelledby="action-items-title"] summary')
        .first()
        .innerText()
    ).includes('Redigerad'),
    'an edited action retains its source for comparison'
  )
  // The protocol itself carries the corrected list, not a version of its own.
  await page.getByRole('button', { name: 'Kopiera', exact: true }).click()
  await page.waitForTimeout(800)
  await page.getByRole('button', { name: 'Godkänn och kopiera' }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const copiedProtocol = await app.evaluate(({ clipboard }) => clipboard.readText())
  assert(
    copiedProtocol.includes(
      '## Actionpunkter\n\n- Ta fram en ny annonsmall och skicka den till HR — Anna Berg'
    ),
    'the copied protocol carries the corrected action items'
  )

  // The recorder writes a level envelope alongside the audio, which is what
  // lets main tell the microphone apart from the system audio. The fake mic
  // here produces no system audio, so only the plumbing is checked.
  const meetingDirs = fs
    .readdirSync(path.join(userData, 'meetings'), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
  const firstDir = path.join(userData, 'meetings', meetingDirs[0])
  const storedNotes = JSON.parse(fs.readFileSync(path.join(firstDir, 'private-notes.json'), 'utf8'))
  const durationSec = JSON.parse(
    fs.readFileSync(path.join(firstDir, 'meta.json'), 'utf8')
  ).durationSec
  const durationText = '00:' + String(durationSec).padStart(2, '0')
  assert(
    storedNotes.length === 4 &&
      storedNotes[1].atSec === storedNotes[2].atSec &&
      storedNotes[1].text === privateText,
    'keyboard and mouse marks stay on the same instant throughout a pause'
  )
  assert(
    storedNotes[3].atSec - storedNotes[2].atSec >= 11 && storedNotes[3].text === draftText,
    'the clock resumes and stopping saves the open note'
  )
  const initialPrompt = await fetch('http://localhost:8000/__last-prompt').then((r) => r.text())
  assert(
    initialPrompt.includes('rekryteringar') &&
      ![privateText, draftText].some(
        (t) => copiedProtocol.includes(t) || initialPrompt.includes(t)
      ),
    'private notes stay out of automatic minutes prompts and the clipboard'
  )
  const levelsPath = path.join(userData, 'meetings', meetingDirs[0], 'levels.json')
  const hasLevels = fs.existsSync(levelsPath)
  assert(hasLevels, 'the recorder saves a level envelope for the meeting')
  if (hasLevels) {
    const envelope = JSON.parse(fs.readFileSync(levelsPath, 'utf8'))
    const covered = envelope.mic.length / envelope.rate
    assert(
      covered > 10 && covered < 30,
      `the envelope covers the recorded audio (${covered.toFixed(1)}s of a ~15s recording)`
    )
  }

  // The separate notes view is still there after leaving and reopening.
  const noteTab = page.getByRole('button', { name: /Mina anteckningar/ })
  await noteTab.click()
  const privatePanel = page.getByRole('region', { name: 'Privata anteckningar' })
  assert(
    (await seen(privateText, 3000)) && (await seen(draftText, 3000)),
    'both typed notes reopen privately'
  )
  const playNote = privatePanel.getByRole('button', { name: /Spela från/ }).first()
  await playNote.click()
  await page.getByRole('button', { name: 'Pausa', exact: true }).waitFor()
  const position = await page.getByRole('slider', { name: 'Position i inspelningen' }).inputValue()
  // The range control reports rounded whole seconds and playback has started.
  assert(
    Math.abs(Number(position) - storedNotes[0].atSec) < 1,
    'a bookmark jumps to its saved instant'
  )
  await privatePanel.getByRole('button', { name: 'Lägg till utdrag' }).nth(1).click()
  await privatePanel.getByRole('button', { name: 'Välj utdrag' }).first().click()
  await privatePanel.getByRole('button', { name: 'Byt utdrag' }).waitFor()
  assert(
    (await privatePanel.locator('blockquote').first().innerText()).includes('rekryteringar') &&
      (await seen(privateText, 3000)),
    'adding a nearby transcript excerpt preserves the original note'
  )
  await shot('notes-with-excerpt')
  await page.getByRole('button', { name: 'Protokoll', exact: true }).click()
  // Protocol content from the mock server is rendered.
  const protocolHeading = await seen('Sammanfattning', 10000)
  assert(protocolHeading, 'protocol tab renders the mock protocol ("Sammanfattning" heading)')
  const decision = await seen('Introduktionsdagen flyttas till den 15:e.', 5000)
  assert(decision, 'protocol tab renders a mock decision bullet')
  // A new recording starts with Automatisk; the kind it named shows, its line does not.
  assert(
    await seen('Tolkad som: Möte med beslut', 5000),
    'an Automatisk summary shows what the recording was taken for'
  )
  assert(
    (await page.getByText(/^Typ:/).count()) === 0,
    'the "Typ:" line is not part of the summary text'
  )

  assert(!copiedProtocol.includes('[['), 'copy omits review metadata')
  await page.getByRole('button', { name: 'Granska källor' }).click()
  await page.locator('article summary').filter({ hasText: 'beslut' }).click()
  assert(
    (await page.locator('article details[open] blockquote').innerText()) ===
      'Vi beslutade att flytta introduktionsdagen till den femtonde.',
    'a decision opens its stored excerpt'
  )
  const playEvidence = page.getByRole('button', { name: 'Spela från 00:12' })
  await playEvidence.scrollIntoViewIfNeeded()
  await shot('review-decision')
  await playEvidence.click()
  assert(await seen('00:12 / ' + durationText, 5000), 'the decision plays from the stored segment')
  await page.getByRole('button', { name: 'Dölj källor' }).click()
  assert(
    await seen('Introduktionsdagen flyttas till den 15:e.'),
    'the same protocol is still selected'
  )
  // Edit without overwriting the original, then review a targeted rewrite.
  const editor = page.getByRole('dialog')
  const editMinutes = page.getByRole('button', { name: 'Redigera', exact: true })
  const editorButton = (name) => editor.getByRole('button', { name, exact: true })
  const bodyField = editor.getByLabel('Avsnittets text')
  await editMinutes.click()
  const original = await bodyField.inputValue()
  await editor.getByText('Infoga anteckning', { exact: true }).click()
  await shot('insert-note')
  await editorButton('Infoga utdrag').click()
  assert(
    (await bodyField.inputValue()).includes('> Vi öppnade mötet') &&
      !(await bodyField.inputValue()).includes(privateText),
    'inserting just an excerpt keeps private text out of the draft'
  )
  await editorButton('Ångra').click()
  await editorButton('Infoga text').first().click()
  assert(
    (await bodyField.inputValue()).includes(privateText) &&
      !(await bodyField.inputValue()).includes(draftText),
    'only the explicitly selected note enters the draft'
  )
  await editorButton('Ångra').click()
  await editor.getByText('Infoga anteckning', { exact: true }).click()
  await bodyField.fill('Tillfällig text')
  await editorButton('Ångra').click()
  assert((await bodyField.inputValue()) === original, 'undo restores the section')
  await editor.getByText('Privat kommentar', { exact: true }).click()
  await editor.getByLabel('Privat kommentar').fill('Kontrollera med Lisa')
  await editorButton('Flytta ned').click()
  await editorButton('Lås text').click()
  await shot('minutes-editor')
  await editorButton('Spara').click()
  await editorButton('Klar').click()
  await editMinutes.click()
  await editor.getByText('Granska källor', { exact: true }).click()
  await editor.locator('summary').filter({ hasText: 'beslut' }).click()
  assert(
    (await editor.locator('details[open] blockquote:visible').innerText()).includes('femtonde'),
    'a moved decision keeps its original source inside the editor'
  )
  await editor.getByLabel('Avsnitt', { exact: true }).selectOption('1')
  assert(
    !(await bodyField.isEditable()) &&
      (await editor.getByLabel('Privat kommentar').inputValue()) === 'Kontrollera med Lisa',
    'the moved section reopens locked with its private comment'
  )
  await editor.getByLabel('Avsnitt', { exact: true }).selectOption('2')
  const other = await bodyField.inputValue()
  await bodyField.evaluate((el) =>
    el.setSelectionRange(el.value.indexOf('- '), el.value.trimEnd().length)
  )
  await editorButton('Skriv om med AI').click()
  await editor.getByLabel('Instruktion').fill('Sammanfatta kort.')
  await editorButton('Hämta förslag').click()
  await editorButton('Använd förslaget').waitFor()
  const rewritePrompt = await fetch('http://localhost:8000/__last-prompt').then((r) => r.text())
  assert(
    rewritePrompt.includes('Sammanfatta kort.') &&
      ![privateText, draftText].some((t) => rewritePrompt.includes(t)),
    'the rewrite request omits private notes'
  )
  await shot('minutes-diff')
  assert(
    (await editor.locator('ins').innerText()).includes('introduktionsdagen'),
    'the proposal shows changed text before applying'
  )
  await editorButton('Använd förslaget').click()
  assert(
    (await bodyField.inputValue()).startsWith(other.slice(0, other.indexOf('- ')) + 'Vi planerade'),
    'the rewrite only replaces selected text'
  )
  await editorButton('Spara').click()
  await editorButton('Historik').click()
  await editorButton('Återställ som utkast').click()
  await editorButton('Spara').click()
  await editorButton('Klar').click()
  assert(
    (await page.locator('article').innerText()).includes('Policyn för distansarbete'),
    'history restores the earlier wording'
  )
  await page.getByRole('button', { name: 'Spara som Word' }).click()
  await editorButton('Godkänn och spara').waitFor()
  await shot('minutes-preview')
  assert(
    (await editor.innerText()).includes('Anna Berg') &&
      !(await editor.innerText()).includes('Kontrollera med Lisa'),
    'Word preview contains the corrected owner without private comments'
  )
  await editorButton('Avbryt').click()
  await page.getByRole('button', { name: 'Spara som Markdown' }).click()
  assert(
    !(await editor.locator('pre').innerText()).includes('Kontrollera med Lisa'),
    'Markdown preview excludes comments'
  )
  await editorButton('Avbryt').click()
  // --- A second summary of the same meeting: another template, and a focus
  // that narrows it to one part of the meeting.
  await page.getByText('Ny sammanfattning', { exact: true }).first().click()
  await page.waitForTimeout(500)
  await shot('new-summary-modal')
  assert(
    await seen('Skapa sammanfattning', 3000),
    'the protocol tab offers to generate another summary'
  )
  await page.getByLabel('Mall', { exact: true }).selectOption({ label: 'Uppföljningsmejl' })
  await page.getByLabel('Fokus (valfritt)').fill('bara rekryteringen')
  await page.getByText('Skapa sammanfattning', { exact: true }).click()
  await page.waitForTimeout(1000)

  // The picker only appears once there are two summaries, so a second chip is
  // the signal that the new one landed.
  const secondSummary = await page
    .locator('button[aria-pressed]')
    .nth(1)
    .waitFor({ state: 'visible', timeout: 40000 })
    .then(() => true)
    .catch(() => false)
  assert(secondSummary, 'the second summary appears in the protocol tab')
  assert(
    await seen('Fokus: bara rekryteringen', 5000),
    'the second summary shows what it was asked to focus on'
  )
  // Not clicked: it would open the machine's real mail program.
  assert(
    (await page.getByRole('button', { name: 'Öppna som mejlutkast', exact: true }).count()) === 1,
    'a follow-up email summary offers to open as a mail draft'
  )
  const chips = await page.locator('button[aria-pressed]').allTextContents()
  assert(
    chips.some((c) => c.includes('Automatisk')) &&
      chips.some((c) => c.includes('Uppföljningsmejl')),
    `both summaries are listed side by side (chips: ${JSON.stringify(chips)})`
  )
  await shot('two-summaries')

  // --- Removing a summary leaves the other one alone.
  await page.getByText('Ta bort', { exact: true }).first().click()
  await page.waitForTimeout(400)
  assert(await seen('Ta bort sammanfattningen?', 3000), 'deleting a summary asks for confirmation')
  await shot('delete-summary-modal')
  await page.getByRole('dialog').getByRole('button', { name: 'Ta bort', exact: true }).click()
  await page.waitForTimeout(1200)

  const remaining = await page.locator('button[aria-pressed]').count()
  assert(remaining === 0, `the picker collapses back to a single summary (chips: ${remaining})`)
  assert(
    await seen('Introduktionsdagen flyttas till den 15:e.', 5000),
    'the summary that was kept is still rendered'
  )
  await shot('after-delete')

  // --- Fråga: questions about the recording, answered from the transcript.
  await page.getByRole('button', { name: 'Fråga', exact: true }).first().click()
  assert(
    await seen(
      'Fråga vad du vill om inspelningen. Jämför svaret med utdrag ur transkriptet när det finns källor.',
      3000
    ),
    'the Fråga tab invites a first question'
  )
  const questionField = page.getByLabel('Din fråga')
  await questionField.fill('Vad sa Anna om annonsmallen?')
  await questionField.press('Enter')
  assert(
    await seen('Anna tar fram en ny annonsmall till fredag.', 15000),
    'a question is answered from the transcript, without inline evidence markers'
  )
  const firstQuestionPrompt = await fetch('http://localhost:8000/__last-question').then((r) =>
    r.text()
  )
  assert(
    firstQuestionPrompt.includes('[2] ') &&
      firstQuestionPrompt.endsWith('Fråga: Vad sa Anna om annonsmallen?'),
    'the question reaches the model with the numbered transcript'
  )
  await page.getByTestId('question-answer').getByRole('button', { name: 'Granska källor' }).click()
  await page.getByTestId('question-answer').locator('summary').click()
  assert(
    await page.getByRole('button', { name: 'Spela från 00:06' }).isVisible(),
    'answer shares evidence playback'
  )
  await page.getByRole('button', { name: 'Dölj källor' }).click()
  await questionField.fill('Vad sa de om budgeten?')
  await questionField.press('Enter')
  assert(
    await seen('Det nämndes inte i inspelningen.', 15000),
    'a question about something not discussed is answered as not mentioned'
  )
  const followUpPrompt = await fetch('http://localhost:8000/__last-question').then((r) => r.text())
  assert(
    followUpPrompt.includes('Fråga: Vad sa Anna om annonsmallen?\nSvar: Anna tar fram'),
    'over HTTP, a follow-up carries the earlier question and answer'
  )
  await shot('questions-tab')

  await page.getByRole('button', { name: 'Spara som sammanfattning' }).first().click()
  assert(
    await seen('Svaret är sparat som sammanfattning', 5000),
    'an answer can be saved as a summary'
  )
  await page
    .getByRole('group', { name: 'Ny sammanfattning från mall' })
    .getByRole('button', { name: 'Protokoll', exact: true })
    .click()
  const questionChip = await page
    .locator('button[aria-pressed]', { hasText: 'Vad sa Anna om annonsmallen?' })
    .waitFor({ state: 'visible', timeout: 40000 })
    .then(() => true)
    .catch(() => false)
  assert(questionChip, 'the saved answer is a summary named after its question')
  const protocolChip = await page
    .locator('button[aria-pressed]', { hasText: /^Protokoll$/ })
    .waitFor({ state: 'visible', timeout: 40000 })
    .then(() => true)
    .catch(() => false)
  assert(protocolChip, 'a template chosen under Fråga adds a new summary')
  await shot('summary-from-question')

  // Transcript tab renders the mock transcript.
  const transkript = page.getByText('Transkript', { exact: true })
  if (await transkript.count()) {
    await transkript.first().click()
    await page.waitForTimeout(600)
    await shot('transcript-tab')
    assert(
      await seen('Anna tar fram en ny annonsmall till fredag.', 5000),
      'transcript tab renders mock transcript segments'
    )
    // The AI correction ran before the summary; the word it changed shows what was heard.
    const correctedWord = page.locator('span[title="Hördes som: distansarbete"]')
    assert(
      (await correctedWord.count()) === 1 &&
        (await correctedWord.textContent()) === 'distansarbetet',
      'a word the AI correction changed shows what was heard on hover'
    )

    // Playback: the recording loads through the media protocol, and a
    // transcript timestamp moves the player to that point.
    const audioLoads = await page.evaluate(
      (id) =>
        new Promise((resolve) => {
          const audio = new Audio(`referat-media://meeting/${id}/0`)
          audio.onloadedmetadata = () => resolve(true)
          audio.onerror = () => resolve(false)
          setTimeout(() => resolve(false), 8000)
        }),
      meetingDirs[0]
    )
    assert(audioLoads, 'the recording loads through the referat-media protocol')
    await page.getByRole('button', { name: 'Spela från 00:06' }).first().click()
    assert(
      await seen('00:06 / ' + durationText, 5000),
      'a transcript timestamp moves the player there'
    )
    await shot('audio-player')
    await page
      .getByRole('button', { name: 'Pausa' })
      .click()
      .catch(() => {})

    // Search: a hit opens the meeting's transcript at that moment.
    await page.getByRole('button', { name: 'Sök i möten', exact: true }).click()
    await page.getByLabel('Sök efter', { exact: true }).fill('introduktionsdagen femtonde')
    const searchHit = page.getByRole('button', { name: /00:12/ }).first()
    const found = await searchHit
      .waitFor({ state: 'visible', timeout: 8000 })
      .then(() => true)
      .catch(() => false)
    assert(found, 'search finds the transcript line with every word of the query')
    await shot('search')
    if (found) await searchHit.click()
    assert(
      await seen('00:12 / ' + durationText, 8000),
      'a search hit opens the meeting at that moment'
    )

    // Speaker labels from diarization (mock server: S1/S2 -> Talare 1/Talare 2).
    assert(await seen('Talare 1', 8000), 'transcript tab shows speaker label "Talare 1"')
    assert(await seen('Talare 2', 5000), 'transcript tab shows speaker label "Talare 2"')
    await shot('transcript-speakers')

    // Rename flow: click a "Talare 1" label, type a name, Enter -> renamed everywhere.
    await page.getByText('Talare 1', { exact: true }).first().click()
    await page.waitForTimeout(400)
    const speakerInput = page.getByPlaceholder('Namn, t.ex. Anna')
    await speakerInput.fill('Anna')
    await speakerInput.press('Enter')
    await page.waitForTimeout(1500)
    assert(await seen('Anna', 5000), 'renamed speaker label "Anna" is visible')
    assert(
      (await page.getByText('Talare 1', { exact: true }).count()) === 0,
      'old label "Talare 1" is gone after the rename'
    )
    await shot('transcript-renamed')

    // Glossary: select a misheard word in the transcript, give it the correct
    // spelling, and the transcript is rewritten in place.
    const selected = await page.evaluate(() => {
      const p = Array.from(document.querySelectorAll('p')).find((el) =>
        el.textContent?.includes('annonsmall')
      )
      const node = p?.firstChild
      if (!node || !node.textContent) return false
      const start = node.textContent.indexOf('annonsmall')
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + 'annonsmall'.length)
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      // The transcript view acts on pointerup, once a selection is finished.
      document.dispatchEvent(new Event('pointerup', { bubbles: true }))
      return true
    })
    assert(selected, 'a word in the transcript can be selected')
    await page.waitForTimeout(400)
    assert(
      await seen('Lägg till i ordlistan', 3000),
      'selecting transcript text offers "add to glossary"'
    )
    await page.getByText('Lägg till i ordlistan', { exact: true }).first().click()
    await page.waitForTimeout(400)
    await shot('glossary-modal')

    const heardField = page.getByLabel('Hördes som')
    assert(
      (await heardField.inputValue()) === 'annonsmall',
      'the dialog is prefilled with the selected word'
    )
    await page.getByLabel('Ska vara').fill('Annonsmall CMS')
    await page.getByText('Spara i ordlistan', { exact: true }).click()
    await page.waitForTimeout(1200)

    assert(await seen('Annonsmall CMS', 5000), 'the transcript is corrected from the glossary')
    assert(
      await seen('Transkriptet är rättat från ordlistan. Skapa protokollet igen.', 5000),
      'the glossary change offers to rebuild the protocol'
    )
    await shot('transcript-glossary')
    await page.getByRole('button', { name: 'Protokoll', exact: true }).click()
    assert(
      await page.locator('article').getByText('Underlaget har ändrats').isVisible(),
      'a glossary correction warns about stale support'
    )
    await page.waitForTimeout(300)
    await shot('stale-protocol')
  }

  // --- Back home: list shows the Klar chip
  const back = page.getByRole('button', { name: 'Hem', exact: true })
  if (await back.count()) await back.first().click()
  else await page.getByText('referat', { exact: true }).first().click()
  await page.waitForTimeout(1000)
  await shot('home-list')
  assert(await seen('Klar', 8000), 'meeting list shows the "Klar" status chip')

  // The files here are in this run's isolated userData. An old review
  // must still make sense once its audio has been deleted.
  fs.rmSync(path.join(userData, 'meetings', meetingDirs[0], 'audio.webm'))
  await page
    .getByRole('button', { name: /^Öppna möte: / })
    .first()
    .click()
  await page.getByRole('button', { name: 'Granska källor' }).click()
  await page.locator('article summary').filter({ hasText: 'beslut' }).click()
  const excerpt = page.locator('article details[open]')
  assert(
    (await excerpt.innerText()).includes('Ljudfil saknas') &&
      (await excerpt.locator('blockquote').isVisible()) &&
      (await excerpt.locator('button').count()) === 0,
    'missing audio leaves the excerpt without a playback link'
  )
  await excerpt.scrollIntoViewIfNeeded()
  await shot('review-without-audio')
  await noteTab.click()
  assert(
    (await privatePanel.getByRole('button', { name: /Spela från/ }).count()) === 0 &&
      (await seen(privateText, 3000)),
    'a deleted recording leaves readable notes and no playback'
  )
  assert(
    await seen('Transkriptet har ändrats. Välj utdraget på nytt.', 3000),
    'speaker or glossary changes invalidate a previously selected private excerpt'
  )
  await shot('notes-without-audio')
  await privatePanel.getByRole('button', { name: 'Ta bort markering' }).last().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Ta bort', exact: true }).click()
  await privatePanel.getByText(draftText).waitFor({ state: 'hidden' })
  assert(
    (await seen(privateText, 3000)) &&
      (await privatePanel.getByRole('button', { name: 'Ta bort markering' }).count()) === 3,
    'deleting one note keeps the others'
  )
  await back.first().click()
  await page.waitForTimeout(600)
  // A call in a meeting app: Home offers to record it, and "Inte nu" lets go.
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.send('calls:detected', {
      app: 'teams',
      active: true
    })
  )
  assert(await seen('Ett Teams-möte pågår', 5000), 'Home offers to record a call in Teams')
  await shot('call-banner')
  await page.getByRole('button', { name: 'Kopiera text till chatten', exact: true }).click()
  await page.waitForTimeout(500)
  const consentText = await app.evaluate(({ clipboard }) => clipboard.readText())
  assert(
    consentText.startsWith('Det här mötet spelas in med referat'),
    `the call offer copies the text about the recording (got ${JSON.stringify(consentText)})`
  )
  await page.getByRole('button', { name: 'Inte nu', exact: true }).click()
  await page.waitForTimeout(300)
  assert(
    (await page.getByText('Ett Teams-möte pågår', { exact: true }).count()) === 0,
    'the call offer can be turned down'
  )

  // --- Projects: create one with its own default template, move the first
  // meeting into it, and record the second meeting there.
  await page.getByRole('button', { name: 'Nytt projekt' }).click()
  await page.waitForTimeout(300)
  await page.getByLabel('Namn', { exact: true }).fill('Styrgrupp')
  await page.getByRole('button', { name: 'Skapa projekt' }).click()
  await page.waitForTimeout(800)
  assert(await seen('Spelas in i Styrgrupp', 3000), 'a new project is selected and recorded into')
  assert(
    await seen(
      'Inga möten i projektet ännu. Det du spelar in här hamnar i projektet, och tidigare möten kan du flytta hit från Alla möten.',
      3000
    ),
    'a new project starts empty'
  )

  await page.getByRole('button', { name: 'Projektinställningar' }).click()
  await page.waitForTimeout(300)
  await page.getByLabel('Standardmall').selectOption('beslutslogg')
  await page
    .getByLabel('Bakgrund till sammanfattningen')
    .fill('Styrgrupp för rekryteringen. Anna är HR-ansvarig.')
  await shot('project-settings')
  await page.getByRole('button', { name: 'Spara', exact: true }).click()
  await page.waitForTimeout(800)
  const startTemplate = await page.getByLabel('Sammanfattning', { exact: true }).inputValue()
  assert(
    startTemplate === 'beslutslogg',
    `the project's default template is preselected (got "${startTemplate}")`
  )

  await page.getByRole('button', { name: 'Alla möten' }).click()
  await page.waitForTimeout(400)
  const allTemplate = await page.getByLabel('Sammanfattning', { exact: true }).inputValue()
  assert(
    allTemplate !== 'beslutslogg',
    `outside the project the project default does not apply (got "${allTemplate}")`
  )
  await page.getByRole('button', { name: 'Flytta till projekt' }).first().click()
  await page.waitForTimeout(300)
  await page
    .getByRole('dialog')
    .getByLabel('Projekt', { exact: true })
    .selectOption({ label: 'Styrgrupp' })
  await page.getByRole('button', { name: 'Flytta', exact: true }).click()
  await page.waitForTimeout(800)
  await shot('home-projects')
  assert(
    (await page
      .locator('li')
      .filter({ hasText: 'Veckomöte HR' })
      .filter({ hasText: 'Styrgrupp' })
      .count()) > 0,
    'the moved meeting shows its project in the full list'
  )
  await page.getByRole('button', { name: 'Utan projekt' }).click()
  await page.waitForTimeout(400)
  assert(
    await seen('Alla möten ligger i ett projekt.', 3000),
    'no meetings are left outside a project'
  )
  await page.getByRole('button', { name: 'Styrgrupp', exact: true }).click()
  await page.waitForTimeout(400)
  assert(await seen('Veckomöte HR', 3000), 'the project lists the moved meeting')

  // --- Second meeting: the voice enrolled as "Anna" is recognized again
  const title2 = page.getByPlaceholder(/titel/i)
  if (await title2.count()) await title2.fill('Uppföljning HR')
  await page.getByText('Starta inspelning', { exact: true }).first().click()
  await page.waitForTimeout(3000)
  await page.waitForTimeout(12000)
  await page.getByText('Stoppa och spara').click()
  await page.waitForTimeout(1500)
  assert(await seen('Protokoll', 40000), 'second meeting pipeline reaches done')
  {
    const prompt = await fetch('http://localhost:8000/__last-prompt').then((r) => r.text())
    assert(
      prompt.includes('Bakgrund om projektet "Styrgrupp"') &&
        prompt.includes('Anna är HR-ansvarig.'),
      "the project's background reaches the summary prompt"
    )
    const metas = fs
      .readdirSync(path.join(userData, 'meetings'), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) =>
        JSON.parse(fs.readFileSync(path.join(userData, 'meetings', e.name, 'meta.json'), 'utf8'))
      )
    const second = metas.find((m) => m.title === 'Uppföljning HR')
    const projectsFile = JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))
    assert(
      second?.projectId === projectsFile[0]?.id && second?.templateId === 'beslutslogg',
      `a meeting recorded in a project is filed there with its default template (got ${JSON.stringify({ projectId: second?.projectId, templateId: second?.templateId })})`
    )
  }
  await page.waitForTimeout(1000)

  await page.getByText('Transkript', { exact: true }).first().click()
  await page.waitForTimeout(600)
  assert(await seen('Anna?', 8000), 'second meeting transcript shows the "Anna?" voice suggestion')
  await shot('transcript-suggestion')

  // Confirm the suggestion: click the label, keep the prefilled name, Enter.
  await page.getByText('Anna?', { exact: true }).first().click()
  await page.waitForTimeout(400)
  const suggestionInput = page.getByPlaceholder('Namn, t.ex. Anna')
  assert(
    (await suggestionInput.inputValue()) === 'Anna',
    'rename input is prefilled with the suggested name "Anna"'
  )
  await suggestionInput.blur()
  assert(
    (await page.getByText('Anna?', { exact: true }).count()) > 0 &&
      (await suggestionInput.isVisible()),
    'leaving the voice suggestion field never confirms it'
  )
  await suggestionInput.press('Enter')
  await page.waitForTimeout(1500)
  assert(await seen('Anna', 5000), 'confirmed speaker label "Anna" is visible')
  assert(
    (await page.getByText('Anna?', { exact: true }).count()) === 0,
    'suggestion label "Anna?" is gone after confirming'
  )
  await shot('transcript-suggestion-confirmed')

  // --- Project glossary: in a project's meeting a new term defaults to that
  // project only.
  {
    const word = 'introduktionsdagen'
    const picked = await page.evaluate((w) => {
      const p = Array.from(document.querySelectorAll('p')).find((el) => el.textContent?.includes(w))
      const node = p?.firstChild
      if (!node || !node.textContent) return false
      const start = node.textContent.indexOf(w)
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + w.length)
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      document.dispatchEvent(new Event('pointerup', { bubbles: true }))
      return true
    }, word)
    assert(picked, 'a word in the project meeting transcript can be selected')
    await page.waitForTimeout(400)
    await page.getByText('Lägg till i ordlistan', { exact: true }).first().click()
    await page.waitForTimeout(400)
    const scope = page.getByRole('dialog').getByLabel('Gäller för')
    assert(
      (await scope.locator('option:checked').textContent()) === 'Bara projektet Styrgrupp',
      'in a project meeting a new glossary term defaults to the project'
    )
    await page.getByLabel('Ska vara').fill('Introdagen')
    await shot('glossary-modal-project')
    await page.getByText('Spara i ordlistan', { exact: true }).click()
    await page.waitForTimeout(1200)
    assert(await seen('Introdagen', 5000), 'the project term corrects the project meeting')
  }

  // --- Settings: the saved voice is listed under "Sparade röster"
  await page.getByRole('button', { name: 'Inställningar', exact: true }).click()
  await page.waitForTimeout(1000)
  await page.getByRole('tab', { name: 'Möten', exact: true }).click()
  await page.waitForTimeout(300)
  assert(await seen('Sparade röster', 8000), 'settings shows the saved voices list')
  assert(await seen('Anna', 5000), 'saved voice "Anna" is listed under "Sparade röster"')
  await shot('settings-voices')

  // --- Settings: the glossary term added from the transcript is listed
  await page.getByRole('tab', { name: 'Ordlista', exact: true }).click()
  await page.waitForTimeout(300)
  assert(await seen('Ordlista', 8000), 'settings shows the glossary section')
  assert(
    await seen('Annonsmall CMS', 5000),
    'the term added from the transcript is listed in the glossary'
  )
  assert(await seen('1 variant', 5000), 'the glossary term shows its variant count')
  // Open the term so the artifact shows the editor, not just the collapsed row.
  await page.getByText('Annonsmall CMS', { exact: true }).first().click()
  await page.waitForTimeout(500)
  await page.getByText('Ordlista', { exact: true }).first().scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  assert(await seen('Hördes som', 3000), 'the glossary term opens into an editor')
  await shot('settings-glossary')
  const projectTermRow = page.getByRole('button', { name: /^Introdagen/ })
  assert(
    ((await projectTermRow.textContent()) ?? '').includes('Styrgrupp'),
    'the project term is marked with its project in the glossary list'
  )

  // --- Project overview: one summary across the project's two meetings
  {
    const home = page.getByRole('button', { name: 'Hem', exact: true })
    if (await home.count()) await home.first().click()
    else await page.getByText('referat', { exact: true }).first().click()
    await page.waitForTimeout(1000)
    await page.getByRole('button', { name: 'Styrgrupp', exact: true }).click()
    await page.waitForTimeout(400)
    await page.getByRole('button', { name: 'Projektöversikt' }).click()
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: 'Skapa översikt' }).click()
    const overview = await page
      .getByTestId('project-overview')
      .getByText('Sammanfattning')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 })
      .then(() => true)
      .catch(() => false)
    await shot('project-overview')
    assert(overview, 'a project overview is generated and shown')
    assert(
      (await page.getByText(/bygger på 2 möten/).count()) > 0,
      'the overview says how many meetings it read'
    )
    const prompt = await fetch('http://localhost:8000/__last-prompt').then((r) => r.text())
    assert(
      prompt.includes('### Veckomöte HR') && prompt.includes('### Uppföljning HR'),
      "the overview is built from both of the project's meeting summaries"
    )
  }

  // Local imports. The one-second fixtures are synthetic 440 Hz audio (MP3
  // and AAC) and black video with and without a soundtrack.
  {
    await page.keyboard.press('Escape')
    const originalCount = await page.evaluate(async () => (await window.api.listMeetings()).length)
    const folder = path.join(userData, 'meetings')
    const source = path.join(userData, 'Intervju.wav')
    writeSpeechLikeWav(source, 636)
    const original = fs.readFileSync(source)
    const modified = fs.statSync(source).mtimeMs
    const choose = async (value) => {
      const picker = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Importera inspelning' }).click()
      await (await picker).setFiles(value)
    }
    const modal = page.getByRole('dialog', { name: 'Importera inspelning' })
    const launch = modal.getByRole('button', { name: 'Importera och bearbeta' })
    const cancel = modal.getByRole('button', { name: 'Avbryt' })
    await choose({ name: 'Trasig.wav', mimeType: 'audio/wav', buffer: original.subarray(0, 20480) })
    await modal.getByRole('alert').waitFor()
    assert(!(await launch.count()), 'a corrupt WAV cannot be submitted')
    await cancel.click()
    await choose(path.join(HERE, 'fixtures', 'silent.mp4'))
    await modal.getByRole('alert').waitFor()
    assert(
      (await modal.innerText()).includes('saknar ljudspår') && !(await launch.count()),
      'a video without audio explains why import is unavailable'
    )
    await page.keyboard.press('Escape')
    await choose(source)
    await launch.click()
    await modal.getByRole('progressbar').waitFor()
    await cancel.click()
    await page.waitForFunction(
      async (n) => (await window.api.listMeetings()).length === n,
      originalCount
    )
    assert(
      (await page.evaluate(async () => (await window.api.listMeetings()).length)) === originalCount,
      'cancelling during conversion creates no meeting'
    )
    await choose(source)
    await launch.waitFor()
    const project = modal.getByLabel('Projekt', { exact: true })
    const template = modal.getByLabel('Sammanfattning', { exact: true })
    await project.selectOption('')
    await project.selectOption({ label: 'Styrgrupp' })
    assert(
      (await template.inputValue()) === 'beslutslogg',
      'changing project selects its default template'
    )
    await template.selectOption({ label: 'Protokoll' })
    await modal.getByLabel('Mötets titel').fill('Styrelseintervju')
    await modal.getByLabel('Mötets datum och tid').fill('2026-03-19T13:45')
    const destinations = await modal.locator('dl').innerText()
    assert(
      destinations.includes('localhost:8000') &&
        destinations.includes('Ljud för transkribering') &&
        destinations.includes('Text för rättning') &&
        destinations.includes('Ljud för talare'),
      'the import preview identifies the audio, voice recognition and text destinations'
    )
    assert(
      (await modal.locator('audio').evaluate(async (a) => {
        await a.play()
        a.pause()
        return a.duration
      })) === 636,
      'the source can be previewed locally before submission'
    )
    await shot('import-preview')
    await fetch('http://localhost:8000/__fail-next-transcription', { method: 'POST' })
    await launch.click()
    await modal.getByRole('progressbar').waitFor()
    await shot('import-progress')
    assert(await seen('Något gick fel', 40000), 'a failed import reaches the existing retry UI')
    const failed = await page.evaluate(async () =>
      (await window.api.listMeetings()).find((m) => m.title === 'Styrelseintervju')
    )
    assert(
      failed?.status === 'error' &&
        failed.durationSec === 636 &&
        failed.createdAt === new Date('2026-03-19T13:45').toISOString() &&
        failed.projectId ===
          (await page.evaluate(
            async () => (await window.api.listProjects()).find((p) => p.name === 'Styrgrupp').id
          )) &&
        failed.templateId === 'protokoll',
      'the import keeps the selected time, project, template and full duration'
    )
    assert(
      fs.readFileSync(source).equals(original) && fs.statSync(source).mtimeMs === modified,
      'the selected file was never modified'
    )
    fs.unlinkSync(source)
    await page.getByRole('button', { name: 'Försök igen' }).click()
    await page.getByText('Transkript', { exact: true }).waitFor({ timeout: 40000 })
    const imported = await page.evaluate((id) => window.api.getMeeting(id), failed.id)
    assert(
      imported.status === 'done' &&
        imported.audioSegments === 2 &&
        imported.summaries.length === 1 &&
        (await page.evaluate(async () => (await window.api.listMeetings()).length)) ===
          originalCount + 1,
      'retry uses the local copy, even after removing the original, without duplicating the meeting'
    )
    const split = imported.recordingStartsSec[1]
    assert(
      split >= 600 && split < 601 && imported.transcript.segments[5].startSec === split + 6,
      'the second transcript part is offset by the measured boundary, including trailing silence'
    )
    await page.getByText('Transkript', { exact: true }).click()
    await page.getByRole('button', { name: 'Spela från 10:06' }).click()
    assert(
      await seen('10:06 / 10:36', 5000),
      'jumping into the second part plays on the shared timeline'
    )
    await shot('import-playback')
    assert(
      !fs.readdirSync(folder).some((name) => name.startsWith('.import-')),
      'no staging folders remain'
    )
    for (const ext of ['mp3', 'mp4']) {
      await page.getByRole('button', { name: 'Hem', exact: true }).click()
      await choose(path.join(HERE, 'fixtures', 'tone.' + ext))
      await modal.getByLabel('Mötets titel').fill('Ton ' + ext)
      await launch.click()
      await page.getByText('Importerad', { exact: true }).waitFor({ timeout: 15000 })
      const meeting = await page.evaluate(
        async (title) => (await window.api.listMeetings()).find((m) => m.title === title),
        'Ton ' + ext
      )
      const part = fs.readFileSync(path.join(folder, meeting.id, 'audio.webm'))
      assert(
        part.includes('A_OPUS') &&
          !part.includes('PRIVATE-VIDEO-TAG') &&
          !part.includes('V_MPEG') &&
          meeting.durationSec > 0.95 &&
          meeting.durationSec < 1.2,
        ext + ' becomes Opus audio without video or original tags'
      )
    }
  }

  // Drive the real scheduler with local Outlook and Windows microphone samples.
  {
    const start = Date.now()
    const event = {
      id: 'early',
      subject: 'Tidigt videosamtal',
      recurring: true,
      participants: ['Linnea Öst', 'Linnea Ås', 'Adam', 'Anna'],
      agenda: 'Budget för Österby. <b>Enbart lokalt</b>',
      start: new Date(start + 120000).toISOString(),
      end: new Date(start + 3600000).toISOString(),
      teamsUrl: 'https://teams.microsoft.com/l/meetup-join/test'
    }
    fs.writeFileSync(calendarFixture, JSON.stringify([event]))
    await page.evaluate(() => window.api.refreshCalendar('manual'))
    await page.getByRole('button', { name: 'Kalender', exact: true }).click()
    const choice = page.getByRole('combobox', { name: /Inspelning för serien Tidigt videosamtal/ })
    assert(
      await choice.locator('option[value="call"]').isDisabled(),
      'call timing respects disabled detection'
    )
    await page.getByRole('button', { name: 'Inställningar', exact: true }).click()
    await settingsTab('Allmänt')
    await page.getByLabel('Fråga när ett möte börjar', { exact: true }).click()
    await page.getByRole('button', { name: 'Kalender', exact: true }).click()
    const options = page.getByRole('button', { name: /Serieval för Tidigt videosamtal/ })
    await options.click()
    const rules = page.getByRole('dialog', { name: 'Serieval' })
    const project = rules.getByLabel('Projekt', { exact: true })
    const template = rules.getByLabel('Protokollmall')
    const names = rules.getByRole('switch', { name: 'Namn på inbjudna' })
    const agenda = rules.getByRole('switch', { name: 'Dagordning' })
    assert(
      (await names.getAttribute('aria-checked')) === 'false' &&
        (await agenda.getAttribute('aria-checked')) === 'false',
      'protected invitation fields are off by default'
    )
    await project.selectOption({ label: 'Styrgrupp' })
    const selectedProject = await project.inputValue()
    await template.selectOption('protokoll')
    await names.click()
    await agenda.click()
    const firstSummary = rules.getByRole('switch', { name: 'Använd i första sammanfattningen' })
    assert(
      (await firstSummary.getAttribute('aria-checked')) === 'false',
      'storing the agenda does not approve using it as model input'
    )
    await shot('series-defaults')
    await rules.getByRole('button', { name: 'Spara' }).click()
    await options.click()
    assert(
      (await project.inputValue()) === selectedProject &&
        (await template.inputValue()) === 'protokoll' &&
        (await agenda.getAttribute('aria-checked')) === 'true',
      'saved series choices reopen with the selected project, template and fields'
    )
    await rules.getByRole('button', { name: 'Avbryt' }).click()
    const cached = JSON.stringify(await page.evaluate(() => window.api.getCalendarSnapshot()))
    assert(
      !cached.includes(event.agenda) && !cached.includes(event.participants[0]),
      'agenda and invitees stay out of calendar snapshots'
    )
    await choice.selectOption('call')
    assert(await seen('Väntar på samtal'), 'Calendar waits for an early call instead of the clock')
    const stamp = ((BigInt(start) + 11644473600000n) * 10000n).toString(16)
    fs.writeFileSync(
      callFixture,
      `${micRoot}\\MSTeams_test\n    LastUsedTimeStart    REG_QWORD    0x${stamp}\n    LastUsedTimeStop    REG_QWORD    0x0`
    )
    const confirm = page.getByRole('button', { name: 'Ja, spela in' })
    await confirm.waitFor({ timeout: 18000 })
    const recordings = () =>
      page.evaluate(
        async (title) => (await window.api.listMeetings()).filter((m) => m.title === title),
        event.subject
      )
    assert(
      (await recordings()).length === 0,
      'a matching microphone never records without confirmation'
    )
    await shot('calendar-confirm')
    await confirm.click()
    assert(
      await seen('Inspelningen följer samtalets mikrofonaktivitet.'),
      'confirmation follows the selected call'
    )
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.send('calendar:recording-end', {
        state: 'stop',
        meetingId: 'old'
      })
    )
    await page.waitForTimeout(500)
    assert(await seen('Stoppa och spara', 1000), 'a stale end leaves manual stop available')
    await shot('calendar-recording')
    fs.writeFileSync(callFixture, micRoot)
    await page.getByText('Transkript', { exact: true }).waitFor({ timeout: 45000 })
    assert(
      (await recordings()).length === 1,
      'ending the early call saves exactly one named recording'
    )
    const [saved] = await recordings()
    assert(
      saved.projectId === selectedProject && saved.templateId === 'protokoll',
      'the series template overrides the project template on a confirmed call'
    )
    const invitation = page.getByText('Från inbjudan', { exact: true })
    await invitation.click()
    assert(
      (await seen(event.participants.join(', '))) && (await seen(event.agenda)),
      'the meeting shows invitees and invitation text as plain text'
    )
    const detail = await page.evaluate((id) => window.api.getMeeting(id), saved.id)
    assert(
      !JSON.stringify([saved, detail]).includes('Linnea Öst') &&
        !JSON.stringify([saved, detail]).includes('Österby'),
      'private fields stay outside metadata, transcript and minutes'
    )
    const prompt = await fetch('http://localhost:8000/__last-prompt').then((r) => r.text())
    assert(
      prompt.includes('Bakgrund om projektet "Styrgrupp"') &&
        !prompt.includes('Linnea Öst') &&
        !prompt.includes('Österby'),
      'the model receives the intended project background without invitation fields'
    )
    assert(
      (
        await page.evaluate(() =>
          window.api.searchMeetings('Österby', { projectId: 'all', sinceDays: null })
        )
      ).length === 0,
      'invitation text is not part of meeting search'
    )
    await shot('meeting-invitation')
    const newSummary = page.getByText('Ny sammanfattning', { exact: true }).first()
    await newSummary.click()
    const dialog = page.getByRole('dialog', { name: 'Ny sammanfattning' })
    const once = dialog.getByRole('switch', { name: 'Använd dagordningen den här gången' })
    assert(
      (await once.getAttribute('aria-checked')) === 'false',
      'each extra summary starts without an agenda'
    )
    await dialog.getByLabel('Mall', { exact: true }).selectOption('protokoll')
    await once.click()
    assert(
      (await dialog.innerText()).includes('localhost:8000') &&
        (await dialog.innerText()).includes(event.agenda),
      'the chosen destination and plain agenda text are visible before generation'
    )
    await shot('agenda-preview')
    await dialog.getByText('Skapa sammanfattning', { exact: true }).click()
    const note = page.getByTestId('summary-agenda')
    await note.waitFor({ timeout: 40000 })
    const withAgenda = await fetch('http://localhost:8000/__last-prompt').then((r) => r.text())
    assert(
      withAgenda.includes('Bakgrund om projektet "Styrgrupp"') &&
        withAgenda.includes(event.agenda) &&
        !withAgenda.includes('Linnea Öst'),
      'the opted-in summary gets agenda and project together without the invitee list'
    )
    const version = await page.evaluate(async (id) => {
      const summary = (await window.api.getMeeting(id)).summaries.at(-1)
      return { summary, preview: await window.api.previewProtocol(id, summary.id) }
    }, saved.id)
    const notice = await note.innerText()
    assert(
      version.summary.agendaUsed &&
        !version.summary.markdown.includes(notice) &&
        version.preview.markdown.includes(notice) &&
        !version.preview.markdown.includes('Österby'),
      'the export notes the background separately from the evidence-indexed text'
    )
    await note.scrollIntoViewIfNeeded()
    await shot('agenda-summary')
    await page
      .locator('button[aria-pressed]')
      .filter({ hasText: /^Protokoll$/ })
      .first()
      .click()
    assert(!(await note.isVisible()), 'the original summary remains unmarked')
    await page.getByRole('button', { name: /Protokoll · Dagordning/ }).click()
    await newSummary.click()
    assert(
      (await once.getAttribute('aria-checked')) === 'false',
      'one approval does not carry over'
    )
    await dialog.getByText('Avbryt').click()
    // The calendar is only a list of possible names. Only the enrolled
    // voice from the first meeting can point at a particular speaker.
    await invitation.click()
    await page.getByRole('button', { name: 'Transkript', exact: true }).click()
    const editor = page.getByRole('form', { name: /Namn för Talare/ })
    const speaker = page.getByRole('button', { name: 'Talare 2', exact: true }).first()
    const recognized = page.getByRole('button', { name: 'Anna?', exact: true }).first()
    const input = editor.getByPlaceholder('Namn, t.ex. Anna')
    const pick = (name) => editor.getByRole('button', { name, exact: true })
    const view = () => page.evaluate((id) => window.api.getMeeting(id), saved.id)
    const profiles = () => page.evaluate(() => window.api.listSpeakerProfiles())
    const beforeProfiles = await profiles()
    await recognized.click()
    assert(
      (await input.inputValue()) === 'Anna' &&
        (await pick('Anna').getAttribute('aria-pressed')) === 'true' &&
        (await pick('Adam').getAttribute('aria-pressed')) === 'false' &&
        (await editor.getByRole('group').getByRole('button').first().textContent()) === 'Anna' &&
        !detail.transcript.speakerEmbeddings,
      'a matching local voice is highlighted without exposing voiceprints'
    )
    await shot('invited-voice')
    await input.press('Escape')
    assert(
      (await recognized.evaluate((el) => el === document.activeElement)) && !(await editor.count()),
      'Escape closes the editor and returns keyboard focus to the speaker'
    )
    await speaker.click()
    assert(
      !(await input.inputValue()) && (await pick('Bekräfta namn').isDisabled()),
      'an unidentified speaker has no name preselected from the roster'
    )
    await input.fill('öst')
    assert(
      (await pick('Linnea Ås').count()) === 0,
      'typing filters invitees while preserving Swedish letters'
    )
    await pick('Linnea Öst').click()
    await input.focus()
    await input.blur()
    assert(
      (await input.inputValue()) === 'Linnea Öst' &&
        (await view()).transcriptRevision === detail.transcriptRevision &&
        JSON.stringify(await profiles()) === JSON.stringify(beforeProfiles),
      'choosing a participant and blurring the input affects neither names nor voice profiles'
    )
    await shot('participant-choice')
    await pick('Avbryt').click()
    await speaker.click()
    await pick('Linnea Ås').click()
    await pick('Bekräfta namn').click()
    await editor.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Linnea Ås', exact: true }).first().waitFor()
    const after = await view()
    assert(
      after.transcript.speakers.S2 === 'Linnea Ås' &&
        after.transcript.speakers.S1 === 'Talare 1' &&
        after.transcriptRevision !== detail.transcriptRevision &&
        !JSON.stringify(after).includes('Linnea Öst') &&
        (await profiles()).some((p) => p.name === 'Linnea Ås' && p.sampleCount === 1) &&
        JSON.stringify(after.summaries) ===
          JSON.stringify(detail.summaries.concat(version.summary)),
      'explicit confirmation names one speaker, enrolls once and preserves existing minutes'
    )
    await recognized.click()
    assert(
      !(await pick('Linnea Ås').count()),
      'assigned participants are no longer suggested to another speaker'
    )
    await pick('Linnea Öst').click()
    await invitation.click()
    const forget = 'Ta bort inbjudningsuppgifter'
    await page.getByRole('button', { name: forget }).click()
    await page.getByRole('dialog').getByRole('button', { name: forget }).click()
    await invitation.waitFor({ state: 'hidden' })
    assert(
      !(await pick('Linnea Öst').count()) &&
        (await input.inputValue()) !== 'Linnea Öst' &&
        (await view()).transcript.speakers.S2 === 'Linnea Ås',
      'forgetting the invitation clears the pending participant choice and keeps confirmed names'
    )
    await page.getByRole('button', { name: 'Protokoll', exact: true }).click()
    await page.getByRole('button', { name: /Protokoll · Dagordning/ }).click()
    await newSummary.click()
    assert(
      !(await once.count()) && (await note.isVisible()),
      'forgetting removes the option but preserves the record of use'
    )
    await dialog.getByText('Avbryt').click()
    assert(
      await page.evaluate(
        async (id) =>
          (await window.api.getInvitation(id)) === null &&
          (await window.api.getMeeting(id)).title === 'Tidigt videosamtal',
        saved.id
      ),
      'the invitation can be removed without deleting or renaming the meeting'
    )
  }

  // Calendar fixtures stay far in the future for the real scheduler. Only
  // the renderer clock moves, so an E2E run can never start these meetings.
  {
    const time = (day, hour) => new Date(2099, 3, day, hour).toISOString()
    await page.clock.setFixedTime(new Date(2099, 3, 5, 9))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const today = page.getByRole('region', { name: 'Dagens möten' })
    const series = { id: 's', recurring: true, subject: 'Veckoråd' }
    const first = { ...series, start: time(5, 10), end: time(5, 11) }
    const next = { ...series, start: time(6, 10), end: time(6, 11) }
    const single = { id: 'b', subject: 'Budgetmöte', start: time(5, 14), end: time(5, 15) }
    const earlier = { id: 'a', subject: 'Morgonmöte', start: time(5, 8), end: time(5, 9) }
    const writeEvents = (rows) => fs.writeFileSync(calendarFixture, JSON.stringify(rows))
    const toggle = today.getByRole('switch', { name: /Veckoråd/ })
    writeEvents([next, single, earlier, first])
    await button('Hem').click()
    await button('Läs in igen').click()
    await toggle.waitFor()
    assert(
      (await today.getByRole('switch').count()) === 2 &&
        (await today.getByRole('switch').first().getAttribute('aria-label')).includes('Veckoråd'),
      'Home orders today’s occurrences and leaves out tomorrow'
    )
    await today.getByText('Tidigare idag (1)').click()
    assert(await seen('Morgonmöte'), 'earlier events are readable without a recording switch')
    await toggle.press('Space')
    await today.getByRole('switch', { checked: true }).waitFor()
    assert(await seen('Nästa inspelning'), 'the keyboard toggle updates the next recording')
    await shot('home-calendar')
    await button('Kalender').click()
    await button('Sluta').waitFor()
    await button('Spela in serien').click()
    await button('Hoppa över nästa').waitFor()
    await button('Hem').click()
    await today.getByRole('switch', { checked: true }).waitFor()
    await today.getByRole('button', { name: /Mötesval för Veckoråd/ }).click()
    await page.getByRole('switch', { name: 'Mötesrubrik' }).click()
    await button('Spara').click()
    const hidden = today.getByRole('button', { name: /Mötesval för Möte från kalendern/ })
    await hidden.waitFor()
    const calendar = await page.evaluate(() => window.api.getCalendarSnapshot())
    assert(
      calendar.events.find((e) => e.start === first.start)?.subject === '' &&
        calendar.events.find((e) => e.start === next.start)?.subject === 'Veckoråd',
      'hiding one title keeps the rest of the series visible'
    )
    await hidden.click()
    await button('Följ serien').click()
    await button('Spara').click()
    await toggle.waitFor()
    assert(
      (await toggle.getAttribute('aria-checked')) === 'true',
      'reset restores the title without unticking the meeting'
    )
    await toggle.click()
    await today.getByRole('switch', { checked: true }).waitFor({ state: 'detached' })
    await button('Kalender').click()
    await button('Ångra').waitFor()
    assert(
      (await page.getByText('1 tillfälle hoppas över', { exact: false }).isVisible()) &&
        (await page.evaluate(() => window.api.getNextCalendarRecording())).start === next.start,
      'a Home exception skips only this occurrence and preserves the series'
    )
    await button('Ångra').click()
    await button('Ångra').waitFor({ state: 'detached' })
    await button('Hem').click()
    await today.getByRole('switch', { checked: true, name: /Veckoråd/ }).waitFor()
    // A read started elsewhere must update the visible list without navigation.
    writeEvents([{ ...first, meetingStatus: 7 }, next, single])
    await page.evaluate(() => window.api.refreshCalendar('manual'))
    await toggle.waitFor({ state: 'detached' })
    assert(
      (await today.getByRole('switch').count()) === 1 &&
        (await page.evaluate(() => window.api.getNextCalendarRecording())).start === next.start,
      'canceling a restored occurrence updates Home and the scheduler together'
    )
    fs.writeFileSync(calendarFixture, '{')
    await button('Läs in igen').click()
    await today.getByRole('status').waitFor()
    assert(
      (await today.getByText('Budgetmöte').isVisible()) &&
        (await button('Starta inspelning').isEnabled()),
      'a failed read marks cached events and leaves manual recording available'
    )
    writeEvents([])
    await button('Läs in igen').click()
    assert(
      (await seen('Inga möten i kalendern idag.')) &&
        (await page.evaluate(() => window.api.getNextCalendarRecording())) === null,
      'an empty refresh clears both Home and the scheduled recording'
    )
  }

  console.log('CONSOLE_ERRORS:', JSON.stringify(consoleErrors, null, 2))
  assert(consoleErrors.length === 0, 'no renderer console errors during the run')
}

let exitCode = 0
try {
  await main()
} catch (err) {
  console.error('E2E ERROR:', err?.stack || String(err))
  failures.push(`unhandled error: ${err?.message || err}`)
  if (page) await shot('error')
} finally {
  if (app) {
    try {
      await app.close()
    } catch {
      /* ignore */
    }
  }
  try {
    fs.rmSync(userData, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
}

if (failures.length > 0) {
  console.log(`\nE2E FAILED — ${failures.length} problem(s):`)
  for (const f of failures) console.log(`  - ${f}`)
  exitCode = 1
} else {
  console.log('\nE2E PASSED')
}
console.log('E2E_DONE')
process.exit(exitCode)
