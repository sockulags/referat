# Configuration

All settings live under **Settings** in the app. There are six groups: **Audio**,
**Transcription**, **Summarization**, **Ordlista** (glossary), **Speakers** and
**Appearance**. This page explains every field, and [projects](#projects), which are managed
from the home screen.

referat uses two independent providers: **transcription** (speech → text) and
**summarization** (text → minutes). You configure them separately, so you can mix modes —
for example transcribe locally and summarize in the cloud.

> **API keys never leave your machine in plaintext.** Keys are encrypted with Windows DPAPI
> via Electron `safeStorage` and stored as ciphertext in `%APPDATA%\referat\settings.json`.
> The plaintext key is never sent back to the app's interface, and referat refuses to store
> a key if OS encryption is unavailable rather than writing it in plaintext.

## Calendar recordings

**Hem → Dagens möten** shows meetings from the default classic Outlook calendar
on Windows. referat reads it locally and never changes invitations. Opening Home
checks for an already running Outlook. Opening **Kalender** or clicking **Läs in
igen** can start it. The new Outlook and Outlook on the web do not support this
connection. You can always start a recording manually.

- Use **Spela in automatiskt** for one occurrence, including an exception to a
  series. The first three current or upcoming meetings are shown first. Expand
  the list for more, or open **Tidigare idag** for meetings that have ended.
- Open **Kalender** to schedule a whole series, skip its next meeting or undo
  skips. The sidebar shows the next scheduled recording. A moved start time
  counts as a new occurrence. Check individual choices again after a move.
- Keep referat running. **Vid kalendertid** starts at the scheduled time, even
  if you have not joined a call. This is how existing selections and in-person
  meetings work. You can still select a meeting in the first ten minutes if it
  has not ended. At the end, respond within five minutes to keep recording.
- Both views refresh while visible, normally every ten minutes. Selected meetings
  also refresh in the background. Use **Läs in igen** for a recent cancellation.
  If a read fails, a notice marks the last known schedule, which still applies
  until a successful refresh. Turn off a meeting if you no longer want it recorded.

### Choose defaults and invitation fields

Open **Kalender → Serieval** to choose a project and minutes template. Under
**Gäller**, choose the whole series or a particular date. On Home the gear
next to a meeting opens **Mötesval** for that occurrence. Save the choices
and separately select when to record. Changing these choices leaves existing
recordings intact.

- A saved exception keeps its own project, template and privacy choices.
  Use **Följ serien** and **Spara** to remove the exception. A moved meeting
  has a new start time and inherits the series choices again.
- Automatic filing reuses the known series project or finds or creates one by
  title. Without a title it only reuses an existing link. Select **Utan projekt**
  to opt out. A deleted explicit project also leaves the meeting unfiled.
- The selected template wins over the project default. A missing template
  falls back to the project's default or the usual recording template.
- **Mötesrubrik** is initially on. Turning it off hides the title and uses
  “Möte från kalendern” for future recordings. The calendar initially reads
  titles so you can identify the meeting before making this choice.
- **Namn på inbjudna** and **Dagordning** are off by default. When enabled,
  referat queries the selected occurrence after audio capture begins. Outlook
  may ask permission. Recording continues if a field is unavailable. The
  agenda is the invitation body as plain text, including links and potentially
  sensitive content. Limits are 200 invitees and 20,000 characters.

Open **Från inbjudan** in a saved meeting to inspect or remove these local
fields. The invitee list stays local and does not prove attendance. Removing
the invitation leaves existing summaries intact and cannot recall sent text.
The meeting title and project description follow their usual processing rules.

**Choose a speaker name**

With **Namn på inbjudna** saved, open **Transkript** and select an unnamed
speaker to see the available names. Voice recognition is optional. Only
**Bekräfta namn** or Enter in the name field saves the choice. Confirmed
names become part of the transcript and can reach your configured provider.
See [Renaming speakers](Speaker-Diarization#renaming-speakers).

**Use an agenda for structure**

Saving the agenda alone keeps it local. Enable **Använd i första
sammanfattningen** to use it for the first summary of each selected recording
with that provider and model. A different destination needs its own approval.
For a one-time choice, open **Ny sammanfattning** and turn on **Använd
dagordningen den här gången** to review the text and recipient before creating
the summary. This also works for an older saved invitation.

Up to 4,000 characters are sent to the configured summary provider. Common
links, email addresses and join codes are filtered, but the body can still
include sensitive data. The agenda helps order topics discussed in the
recording. Check claims against the transcript. A note in the minutes and
their exports identifies versions generated with this background. A regular
refresh preserves those versions and updates a separate copy without the agenda.

### Follow a desktop call

Choose **Bekräfta samtal** for a meeting or **Serie · bekräfta samtal** for
a series. Turn on **Fråga när ett möte börjar** in Settings. referat looks for
a Teams join link in the existing Outlook meeting link or location field, or
a Zoom join link in the location field. Call matching never reads the invitation body.

1. Join in the desktop app from ten minutes before the scheduled start until
   the scheduled end. Windows reports microphone activity by app. It cannot
   tell which meeting you joined.
2. On **Hem** or **Kalender**, check the meeting title and time, tell the
   participants and choose **Ja, spela in**. Recording starts at confirmation.
   If the call never happens, nothing starts. With overlapping candidates,
   browser calls, a missing link or a failed calendar refresh, use manual
   recording on **Hem** if needed. The clock will not start the recording.
3. Watch the recording indicator. The recording continues past the scheduled
   end. Two checks without the microphone session (about 5–10 seconds) or
   a replacement session end the recording. A new call needs confirmation.
   If Windows cannot be read, recording continues with a warning. Choose
   **Ta över manuellt** in the warning to take control of the end time.

Muting can release the microphone, and the same app may keep it open between
calls. Check the indicator when switching meetings. You can always use
**Stoppa och spara**. No microphone activity history is stored.

## Transcription

The service that writes out what was said. Any OpenAI-compatible
`/v1/audio/transcriptions` endpoint works.

**Fields**

- **Preset** — prefills the fields below for a known provider (see the table).
- **Base URL** — the provider's `/v1` root. referat appends `/audio/transcriptions`.
- **Model** — the transcription model name.
- **Language** — an ISO code such as `sv`. Leave empty to let the server auto-detect.
- **API key** — optional; leave empty for local servers.

**Presets**

| Preset               | Base URL                                        | Model (default)          | API key |
| -------------------- | ----------------------------------------------- | ------------------------ | ------- |
| Built-in local model | managed by referat                              | `KBLab/kb-whisper-small` | no      |
| Local server         | `http://localhost:8000/v1`                      | `KBLab/kb-whisper-large` | no      |
| OpenAI               | `https://api.openai.com/v1`                     | `whisper-1`              | yes     |
| Azure OpenAI         | `https://<resource>.openai.azure.com/openai/v1` | `whisper`                | yes     |
| Custom               | _(empty — enter your own)_                      | _(empty)_                | depends |

### Live text while recording

**Show text while recording** sends the audio to the transcriber in short pieces (10–25
seconds, cut at a pause) while the meeting is still going on, and shows the text in the
recording view. It is a preview: the transcript and minutes are still made from the full
recording once you stop, with the same quality as before.

- **Default** — on when the transcriber runs on this computer (the built-in model, or a server
  on `localhost` / `127.0.0.1`), off for anything else. With a cloud or company server the audio
  would otherwise leave the computer during the meeting, not just after it, so that is your call.
  Once you flip the switch, your choice sticks even if you change preset.
- **Never in the way** — if the transcriber is slower than the meeting, pieces are skipped so
  the text keeps up; if it fails repeatedly, live text pauses for a minute and tries again. The
  recording itself is never affected.
- **Silence is not sent** — a piece with no sound above a low threshold is skipped, which also
  keeps Whisper from inventing words in the quiet.
- **Glossary** — your [glossary](#glossary) corrections apply to the live text too.
- **Nothing is stored** — the live text disappears when you stop.

### Import an existing recording

On Home, choose **Importera inspelning** beside the meeting list. Select one WAV,
MP3 or MP4, listen locally and check the title and meeting time. The suggested
time is the file's last modification time. Set the actual meeting date so that
relative deadlines have the right reference. Choose a project and template,
then review where the audio and text will be processed.

**Importera och bearbeta** creates a local copy of the primary audio track.
You can cancel during conversion. If the app closes at this stage, select
the file again. Once the meeting appears, use **Försök igen** on that meeting
after a processing failure, even if the original has moved. Starting a new
import creates another meeting. If processing destinations have changed,
review them again when retrying.

Playback starts at the beginning of the audio track. Video and embedded
tags stay in the original file. Codec support depends on Electron. If an
audio track cannot be read, try exporting it to a PCM WAV. Deleting the
meeting leaves the original intact.

### Private bookmarks and notes

With the recording window active, use **Ctrl+B** to add a bookmark or **Ctrl+N**
to start a private note. The time is captured when the field opens. Press **Enter**
to save or **Esc** to discard. Stopping the recording saves a pending note too.

Under **Mina anteckningar**, click a time to play the audio or **Lägg till utdrag**
to attach a nearby transcript excerpt locally. Your original text stays intact.
Private notes stay out of automatic processing, search and exports. To include a
specific note or excerpt, use **Redigera → Infoga anteckning**. The chosen text
becomes part of the minutes when saved and may then be shared or sent to AI.

## Summarization

The service that turns the transcript into the actual minutes. Settings shows four cards:
**Codex** and **Claude** run the summarization through your own logged-in agent and need no API
key; **Local model** and **API key** are HTTP providers for **OpenAI-compatible** chat
completions and **Anthropic** messages.

**Fields**

- **Preset** — prefills the fields below.
- **API type** — `OpenAI-compatible` or `Anthropic`.
- **Base URL** — the chat endpoint root (`/chat/completions` is appended for the
  OpenAI-compatible flavor).
- **Model** — the model name.
- **API key** — optional for local servers, required for cloud providers.
- **Templates** (advanced) — see below.

**Presets**

| Preset       | API type          | Base URL                                        | Model (default)            | API key |
| ------------ | ----------------- | ----------------------------------------------- | -------------------------- | ------- |
| Local server | OpenAI-compatible | `http://localhost:11434/v1`                     | `llama3.1`                 | no      |
| OpenAI       | OpenAI-compatible | `https://api.openai.com/v1`                     | `gpt-4o-mini`              | yes     |
| Azure OpenAI | OpenAI-compatible | `https://<resource>.openai.azure.com/openai/v1` | `gpt-4o`                   | yes     |
| Anthropic    | Anthropic         | `https://api.anthropic.com`                     | `claude-3-5-sonnet-latest` | yes     |
| Codex        | Codex app-server  | _(uses the installed Codex)_                    | _(Codex default)_          | no      |
| Claude       | Claude Agent SDK  | _(downloaded once by referat)_                  | _(Claude default)_         | no      |
| Custom       | OpenAI-compatible | _(empty — enter your own)_                      | _(empty)_                  | depends |

### Codex and Claude

Both agents get only the text they are to process: no tools, no files, no shell, no web search,
no MCP servers or plugins, and nothing is kept in their history. Each run starts in an empty
temporary folder that is removed afterwards. The agent still sends the prompt and transcript on
under its own login, subject to that account's policies and usage limits. referat stores no key
for either; keys saved for HTTP providers stay encrypted and are never sent to an agent.

**Codex** runs through `codex app-server`, using the Codex installed on the computer and its
login (`codex login`). Each run is an ephemeral thread with a read-only sandbox and every
switchable Codex tool turned off for that thread. Codex still reads your `config.toml`, but the
thread overrides its MCP servers, tools, web search, history, `notify` program and service tier.
Codex also still reads your global instructions in `~/.codex/AGENTS.md`; app-server has no
setting that turns them off, so put nothing there you would not want in a summary prompt. **Testa
anslutning** checks that the installed Codex has every part of the app-server protocol referat
uses (from `codex app-server generate-json-schema`), shows its version, account and models, and
runs one short turn with the chosen model. A Codex that lacks part of the protocol gets
**Uppdatera Codex**: referat runs `npm install -g @openai/codex@<version>` itself for an npm
install and shows the command for any other.

**Claude** runs through the Claude Agent SDK with the Claude Code program built for that SDK
version. The program (about 335 MB) is not part of the installer: the first test offers to
download it from npm, checked against the integrity hash in referat's lockfile, into
`%LOCALAPPDATA%\referat\local-ai`. Claude uses the login of Claude Code on the computer; when
there is none, **Logga in** opens a console with the program, where `/login` signs in.

**If the Codex test reports that Codex was not found** while `codex` works in your terminal, the
app was started with an environment that does not carry the Codex directory on `PATH` — a
shortcut or launcher created before the install, for instance. referat therefore also looks in
the standard install locations (`%LOCALAPPDATA%\Programs\OpenAI\Codex\bin`, `~/.codex/bin`, the
global npm directory, and Homebrew on macOS). The error detail lists every location tried. For
an install outside those, set `REFERAT_CODEX_PATH` to the full path of the executable.

### Azure OpenAI specifics

referat targets Azure's **OpenAI-compatible v1 endpoint**, whose base URL is shaped:

```
https://<resource>.openai.azure.com/openai/v1
```

Replace `<resource>` with your Azure OpenAI resource name. Enter your Azure key in the API
key field. referat sends the key both as an `Authorization: Bearer` header and as an
`api-key` header, so it works whether the endpoint expects the OpenAI or the Azure header
shape. Use your **deployment name** as the model.

### Anthropic flavor

With **API type: Anthropic**, referat posts to `<base>/v1/messages` using the `x-api-key`
header and `anthropic-version: 2023-06-01`. If your base URL already ends in `/v1`, referat
strips it so the path doesn't become `/v1/v1/messages`. Leave the base URL as
`https://api.anthropic.com` unless you use a proxy.

### Templates

A **template** is the prompt that shapes the output, and with it who the summary is written
for. referat ships five, all in Swedish and all editable under _Advanced_:

- **Protokoll** — **Sammanfattning** (summary), **Beslut** (decisions), **Actionpunkter**
  (action items with owner and deadline) and **Öppna frågor** (open questions). This is the
  0.5 template, unchanged.
- **Snabbt sammandrag** — a short narrative for someone who missed the meeting.
- **Actionpunkter** — only the tasks, plus the ones nobody was assigned to.
- **Beslutslogg** — one section per decision with the reasoning behind it, for the archive.
- **Uppföljningsmejl** — a follow-up email to an external recipient, with internal
  discussion left out.

You pick a template on the start screen before recording, and that one produces the summary
the pipeline writes on its own; the choice is remembered for the next meeting. You can add
your own templates and rewrite the built-in ones. Built-in templates cannot be deleted, so a
picker is never empty.

Every template instructs the model to answer in the transcript's language and to use only
information present in the transcript. Edit them freely to change the structure, language or
tone; the defaults work without any changes.

A template can use three placeholders:

- **`{{transcript}}`** — the meeting transcript. Remove it and the transcript is appended to
  the end of your prompt instead.
- **`{{ordlista}}`** — your [glossary](#glossary): the correct spellings, so the model does
  not turn an unfamiliar product name back into a word it recognizes. It resolves to nothing
  when the glossary is empty. If your template does not use it, the block is placed ahead of
  the template instead.
- **`{{fokus}}`** — what this particular summary was asked to be about (see below). It
  resolves to nothing for a summary of the whole meeting, and falls back to the same
  placement rule as `{{ordlista}}`.
- **`{{projekt}}`** — the background of the meeting's [project](#projects). It resolves to
  nothing outside a project or when the project has no background, and a template without
  it gets the block first of all.

### Several summaries of one meeting

The **Protokoll** tab lists every summary of the meeting side by side, and **Ny
sammanfattning** adds another one from any template. Each summary is stored as its own
Markdown file in the meeting folder, named after its template
(`protocol-uppfoljningsmejl.md`), so the folder stays readable from outside the app.

The dialog also has a **focus** box. A long meeting covers several things, and a summary of
all of it is often too thin for any one of them; the focus text narrows the same template to
one part of the meeting ("bara upphandlingen") and leaves the rest out. Leave it empty to
summarize the whole meeting.

Choose **Redigera** to move, split or merge sections, lock wording, or add a private
comment. Save before requesting an AI rewrite. **Skriv om med AI** shows the selection
and destination. **Hämta förslag** sends the instruction, selected text and complete
transcript to the configured summary service. Compare the changes before applying them
to the draft. **Historik** lets you restore up to 20 earlier saved versions.

After a speaker or glossary change, **Uppdatera sammanfattningarna** preserves manually
edited minutes and updates or creates a separate generated copy. Review the corrected
action items before approving a Markdown, Word or clipboard export. Private comments
stay in local version history and are excluded from exports and AI requests.

**Ta bort** removes the selected summary, its file and private history after confirmation.
Removing the last one is allowed: the transcript stays, so you can generate a new summary
from any template afterwards.

> **Tip:** prefer a non-reasoning model. Reasoning-heavy models can return an empty answer,
> which referat surfaces as an error instead of saving empty minutes. See
> [Local AI Setup](Local-AI-Setup).

## Glossary

Speech recognition mangles technical vocabulary, product names and workplace-specific words,
and Swedish models do it more often because many of these terms are not Swedish words at all.
The glossary maps every misheard form back to one correct spelling.

**Filling it.** Open a meeting's **Transkript** tab, select the word that came out wrong, and
choose **Lägg till i ordlistan**. The selection is prefilled as the misheard form; you type
the correct spelling, or pick a term you already have. The transcript is corrected on the
spot, and the banner offers to rebuild the minutes with the corrected text.

**One term, several variants.** The same word comes out differently depending on who is
speaking, so a term holds a list of forms — all of them map to the one correct spelling. Add
variants as you meet them.

**Every meeting, or one project.** A term applies to every meeting, past and future — or
only to the meetings of one [project](#projects), for vocabulary that belongs to a customer
or a group and should not correct anyone else's meetings. When you add a term from a
meeting that is in a project, the dialog's **Gäller för** menu defaults to that project; pick
**Alla möten** to make it global. A project's meetings get the global terms plus their own.
Live text while recording follows the same rule. Deleting a project also deletes the terms
that only applied to it.

**Matching** is literal, not fuzzy: only the forms you entered, case-insensitively, and
tolerant of the word splits the transcriber introduces (`kubber nätes` also catches
`kubber-nätes`). A term never matches inside a longer word. Fuzzy matching is deliberately
absent — a wrong correction in the minutes is worse than a missed one.

**Corrections are reversible.** referat keeps what the provider actually returned and
re-derives the corrected text from it, so every apply starts from the original. Removing a
term un-corrects the transcript on the next run; corrected words carry a dotted underline in
the transcript so a correction is visible rather than silent.

**Editing the list.** **Settings → Ordlista** lists every term; a project's own terms show
the project name. Open one to fix the spelling, add or remove variants (one per line), move it
between a project and every meeting (**Gäller för**), or delete the term. The glossary lives in
`%APPDATA%\referat\glossary.json`.

## Speakers

Optional speaker identification ("who said what") — transcript segments are labelled
**Talare 1**, **Talare 2**, … and the labels can be renamed; the names flow into the minutes
when the protocol is regenerated. Off by default. Install the managed CPU or NVIDIA component
in Settings, or use an external companion server. The managed component carries its model
weights inside the package: no account, no token, and no network access after install. See
[Speaker Diarization](Speaker-Diarization) for the full setup. In the app's Swedish UI the
group is called **Talare**.

**Fields**

- **Your name** (_Ditt namn_) — what to call you in transcripts and minutes. referat knows
  which parts came from your microphone, so this name is applied for you; leave it empty
  and the label is simply _Jag_. It applies whether or not speaker identification is on,
  and with voice recognition on it is also the name your own voice profile is saved under.
- **Identify speakers** (_Identifiera talare_) — the on/off toggle. When off, meetings are
  processed exactly as before.
- **Run speaker identification** — choose the managed component or an external server.
- **Server address** (_Serveradress_) — the external diarization server's address. Default
  `http://localhost:8300`.
- **Test connection** (_Testa anslutning_) — checks the server's `/health` endpoint; a
  network error means the address is wrong or the server isn't running.
- **Recognize speakers across meetings** (_Känn igen talare mellan möten_) — optional
  sub-toggle, off by default; only shown when speaker identification is on. When on,
  renaming a speaker saves a local voiceprint, and in later meetings a matching voice is
  suggested with a question mark ("Anna?") for you to confirm or dismiss. Voiceprints are
  biometric data and everything is stored locally — see
  [Speaker Diarization](Speaker-Diarization) for details, data locations and the GDPR
  notes.
- **Saved voices** (_Sparade röster_) — the list of saved voice profiles, shown when
  recognition is on. Each entry has a **"Glöm rösten"** button that removes that voice;
  **"Glöm alla röster"** removes all of them (with a confirmation — it can't be undone).
  Names already written in transcripts are unaffected.

A diarization failure never blocks the minutes: the meeting gets a warning note and the
protocol is still produced, just without speaker labels.

## Projects

Projects group meetings — a steering group, a customer, a recurring team meeting. They are
managed from the home screen, not under Settings.

- **Picking a project** — the row of chips above the record button: **Alla möten** (every
  meeting), **Utan projekt** (meetings outside any project) and one chip per project. The
  list below shows the meetings of what you picked, and a recording started while a project
  is picked is filed under that project ("Spelas in i …").
- **New project** (_Nytt projekt_) — just a name; the new project is picked right away.
- **Project settings** (the gear next to the chips, when a project is picked) — rename it,
  choose its **default template** (_Standardmall_), write its **background**
  (_Bakgrund till sammanfattningen_), or delete it.
- **Background** — a few sentences on what the project is about and who usually takes part
  in what role ("Styrgrupp för nytt ärendesystem. Anna Berg är projektledare."). It is sent
  to the summary model with every meeting in the project, through the `{{projekt}}`
  placeholder, so names and context come out right. It is background only: the model is told
  to write just what was said in the meeting. Leave it empty and nothing is sent.
- **Moving meetings** — the folder button on a meeting moves it into a project, to another
  one, or out to **Utan projekt**. Nothing is copied or re-processed; only which project it
  belongs to changes.
- **Deleting a project** never deletes meetings: they move to **Utan projekt**. The project's
  own glossary terms and overviews are deleted with it.
- **Project overview** (_Projektöversikt_, next to the gear) — one summary across every
  meeting in the project: where it stands, decisions so far (in date order, with later changes
  taken into account), open action items and open questions. Optionally narrow it with a
  focus, as for a meeting's summaries. It is built from each meeting's first summary — the one
  made automatically when the recording finished — not from the transcripts, so meetings still
  being processed are left out. If the summaries do not all fit the model's input, the oldest
  meetings are left out and the overview says so. Overviews are saved per project: the newest
  is shown, earlier ones stay in the menu, and each can be copied or deleted.

Meetings recorded before projects existed are all under **Utan projekt** until you move them.

### Which template a recording starts with

1. The template you pick in the **Sammanfattning** menu for this recording, if you change it.
2. Otherwise, inside a project, the project's default template.
3. Otherwise the template you used last outside a project (as before projects).

A project's default only changes in its settings — recording one meeting with another
template does not change what the next meeting in the project starts with.

## Audio

- **Microphone** — which input device is recorded.
- **Record system audio** — capture what plays on the computer (for example other people in
  a video call). This is what lets referat work with Teams, Zoom and Meet without a bot. On
  when possible; if system audio can't be captured, referat records the microphone only and
  tells you.

## Appearance

- **Theme** — `Follow the system`, `Light` or `Dark`.

## Re-running onboarding

**Settings** includes an option to run the setup guide again, which re-walks the provider
choice, connection test and microphone test.

## Related pages

- **[Local AI Setup](Local-AI-Setup)** — concrete local values and the Docker command.
- **[Speaker Diarization](Speaker-Diarization)** — the optional speaker server in detail.
- **[Architecture](Architecture)** — how keys and settings are stored.
- **[FAQ](FAQ)** — common questions.
