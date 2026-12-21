# referat

<p align="center">
  <strong>Private meeting capture. Useful minutes. Your choice of AI.</strong>
</p>

<p align="center">
  <a href="https://github.com/sockulags/referat/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/sockulags/referat?style=flat-square&color=2f7659"></a>
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-2f7659?style=flat-square&logo=windows">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f7659?style=flat-square"></a>
  <img alt="No telemetry" src="https://img.shields.io/badge/telemetry-none-2f7659?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/sockulags/referat/releases/latest"><strong>Download for Windows</strong></a>
  ·
  <a href="https://sockulags.github.io/referat/">Product site</a>
  ·
  <a href="https://github.com/sockulags/referat/wiki">Documentation</a>
</p>

referat is a Windows desktop app that records system audio and microphone input,
transcribes the conversation, and turns it into a structured summary with decisions and
action items. It works with Teams, Zoom, Meet, or an in-person conversation—without adding
a meeting bot.

You decide where each AI step runs: on your computer, on an internal company server, or
through a cloud provider. Recordings, transcripts, and minutes stay local unless you
explicitly configure an external endpoint.

<p align="center">
  <img src="docs/screenshots/minutes.png" alt="referat showing generated meeting minutes with a summary, decisions, and action items" width="900">
</p>

## From conversation to decisions

| 1. Record                                                    | 2. Process                                                                  | 3. Use the result                                                |
| ------------------------------------------------------------ | --------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Capture microphone and Windows system audio with one button. | Transcribe, optionally identify speakers, then generate structured minutes. | Review the transcript and export the result as Markdown or Word. |

<p align="center">
  <img src="docs/screenshots/home.png" alt="referat home screen with recording action and previous meetings" width="48%">
  <img src="docs/screenshots/recording.png" alt="referat recording screen with microphone and system-audio levels" width="48%">
</p>

## Why referat

- **No meeting bot.** System-audio capture works across meeting tools and for in-person
  conversations.
- **Deployment is a product choice.** Install managed local components, use OpenAI-compatible services, internal
  endpoints, OpenAI, Azure OpenAI, Anthropic, or your own Codex or Claude login for minutes generation.
- **Local-first data handling.** Meeting files live under the user's Windows app-data
  directory. API keys are encrypted with Windows DPAPI through Electron `safeStorage`.
- **Useful output, not just a transcript.** The default flow produces a summary, decisions,
  and action items, with the original transcript available for review.
- **Resilient processing.** Long recordings are segmented, pipeline progress is persisted,
  and interrupted work can resume after restart.
- **No telemetry.** Network traffic is limited to the AI endpoints configured by the user
  and the optional update check.

## Deployment options

```mermaid
flowchart LR
    A[Microphone + system audio] --> B[Local recording]
    B --> C[Transcription]
    C --> D{Speaker labels:\nmic vs system, or\noptional diarization}
    D --> E[Minutes generation]
    E --> F[Markdown / Word / clipboard]

    subgraph Choice[You choose where AI runs]
      L[Local machine]
      I[Internal server]
      P[Cloud provider]
      K[Codex or Claude login]
    end

    Choice -. OpenAI-compatible APIs .-> C
    Choice -. OpenAI-compatible or Anthropic .-> E
    K -. Ephemeral text-only run .-> E
```

| Boundary                | Behaviour                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------- |
| Audio and meeting files | Stored locally by default; uploaded only to the transcription endpoint you configure. |
| API credentials         | Encrypted with Windows DPAPI; plaintext keys are never sent back to the renderer.     |
| Codex and Claude        | Text only: no tools, files, shell, web search, MCP servers or stored history.         |
| Renderer access         | Sandboxed Electron renderer with context isolation and a typed preload boundary.      |
| Provider redirects      | Authentication-bearing requests reject redirects instead of forwarding credentials.   |
| Telemetry               | None.                                                                                 |

Read the full [architecture and security model](https://github.com/sockulags/referat/wiki/Architecture).

## Features

- Microphone and Windows WASAPI loopback recording
- **Dagens möten** on Home lists today's classic Outlook meetings. Schedule
  recording by time or choose **Bekräfta samtal** for supported Teams and Zoom
  desktop calls. Choose per meeting on Home or per series in
  [Calendar](wiki-content/Configuration.md#calendar-recordings).
- **Serieval** sets the project, minutes template and invitation fields for a
  series. Override a single occurrence with **Mötesval**. Invitee lists stay
  local. Separately opt in to using the agenda to structure the first summary
  or preview it for one **Ny sammanfattning**. The minutes and exports note
  when the selected provider received this background.
- **Importera inspelning** on Home previews WAV, MP3 and MP4 files, the meeting date,
  project, template and processing destinations. Playback and retries use a local audio
  copy. The original stays untouched.
- Swedish and multilingual transcription through configurable providers
- Live text while recording, as a preview of the transcript
- Private bookmarks (Ctrl+B) and short notes (Ctrl+N) in the recording window. Jump
  back to the audio, attach a nearby transcript excerpt locally and choose which text
  to include in a minutes draft.
- Projects that group meetings, with their own default template, glossary terms, background
  for the summary model and an overview across all their meetings
- Automatic "me and everyone else" labels whenever system audio is recorded
- Optional local speaker diarization for individual voices. Choose a saved invitee
  in **Transkript** or type a name. Only **Bekräfta namn** or Enter confirms it.
- Glossary for terms the transcriber mishears, filled by selecting a word in the transcript
- Customizable prompt/template for meeting minutes
- **Granska källor** in new minutes and single-meeting answers. Compare decisions, figures
  and action items with transcript excerpts and play them when reliable timing and audio
  are available. An excerpt can still contradict the AI's interpretation.
- Optional minutes generation through Codex (app-server) or Claude (Agent SDK) with your own login
- Edit minutes by section, lock approved wording, keep private comments and restore
  earlier versions locally. Compare an optional AI rewrite of selected text before saving.
- Preview and approve Markdown, Word and clipboard exports with corrected action items.
  [Editing and review guide in Swedish](docs/kallor.md)
- Provider connection tests in the app
- Crash recovery and per-step retry
- Automatic update support
- Light and dark themes

> The current application interface is Swedish because Sweden is the initial target market.
> Transcription follows the spoken language. An English interface is on the
> [roadmap](https://github.com/sockulags/referat/wiki/Roadmap).

## Download

Download the Windows installer from the [latest release](https://github.com/sockulags/referat/releases/latest).

Windows 10 and 11 are supported. Older packages may be unsigned or self-signed.
Check the [installation guide](wiki-content/Installation.md) for publisher and
timestamp verification. SmartScreen can warn even when a signature is valid.

<p align="center">
  <img src="docs/screenshots/onboarding.png" alt="referat onboarding explaining local and configurable AI processing" width="720">
</p>

## Run the AI locally

Choose **Built-in local model** under **Settings → Transcription** and click **Install**.
referat downloads a packaged CPU runtime plus KB-Whisper Small, verifies the package checksum,
and starts it only when a meeting needs processing. Python, Docker and administrator access are
not required. With an NVIDIA GPU, also install the GPU transcription component next to it: referat
then uses CUDA and falls back to the CPU runtime if the GPU cannot be used.

When system audio is recorded, referat separates you from everyone else on its own — the
microphone and the system audio are measured separately while recording, and each
transcript segment is labelled from whichever side was loud. No setup, no server.

Splitting the other side into individual voices is a separate optional component under
**Settings → Speakers**. Choose CPU or NVIDIA GPU and install — the pyannote weights ship
inside the component, so there is no account to create and no token to paste, and the
component runs offline. Pyannote telemetry is disabled.

Advanced deployments can still use standard `/v1` APIs. For example, use Speaches for
transcription and Ollama for minutes generation:

```bash
# Transcription server
docker run --rm -p 8000:8000 ghcr.io/speaches-ai/speaches:latest

# Minutes model
ollama pull llama3.1
ollama serve
```

Configure the external transcription server as `http://localhost:8000/v1` and minutes generation as
`http://localhost:11434/v1`. No API key is required for either local service. For model
selection and troubleshooting, use the complete
[local AI guide](https://github.com/sockulags/referat/wiki/Local-AI-Setup).

## Documentation

- [Installation](https://github.com/sockulags/referat/wiki/Installation) — installer,
  SmartScreen, and first-run setup
- [Configuration](https://github.com/sockulags/referat/wiki/Configuration) — providers,
  models, endpoints, and minutes templates
- [Local AI setup](https://github.com/sockulags/referat/wiki/Local-AI-Setup) — private local
  transcription and summarization
- [Speaker diarization](https://github.com/sockulags/referat/wiki/Speaker-Diarization) —
  optional local "who said what" labels
- [Architecture](https://github.com/sockulags/referat/wiki/Architecture) — process model,
  persistence, recovery, and security boundaries
- [FAQ](https://github.com/sockulags/referat/wiki/FAQ) and
  [roadmap](https://github.com/sockulags/referat/wiki/Roadmap)

## Development

```bash
git clone https://github.com/sockulags/referat.git
cd referat
npm install
npm run dev
```

Validation and packaging:

```bash
npm run lint
npm run typecheck
npm test
npm run build:win
```

The Swedish [evidence and evaluation guide](docs/kallor.md) covers offline tests and
the separate, opt-in `npm run eval:sv` provider evaluation.

Built with Electron, React 19, TypeScript, Tailwind CSS, Zustand, and Vitest.

## Project status

referat is released software under active development. The core recording,
transcription, minutes, export, and update flows are available today. Known limitations and
planned work are kept in the public [roadmap](https://github.com/sockulags/referat/wiki/Roadmap).

## License

[MIT](LICENSE) © Lucas Skog

File import uses [Mediabunny 1.66.8](https://www.npmjs.com/package/mediabunny/v/1.66.8)
under [MPL 2.0](https://mozilla.org/MPL/2.0/). The [published package](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz)
includes its unmodified source.
