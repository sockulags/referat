# Speaker Diarization

> **You may not need this.** When system audio is recorded, referat already separates
> **you** from **everyone else** on its own, with no server and no setup — see
> [Me and everyone else](#me-and-everyone-else-no-setup) at the end of this page.
> Diarization is what you add when you need the other side split into named
> individuals.

Speaker diarization answers **"who said what"**. When enabled, referat labels each
transcript segment with a speaker — **Talare 1**, **Talare 2**, and so on — after
transcription. Click a label in the transcript tab to rename it (for example to _Anna_);
the name is saved with the meeting, and when the minutes are regenerated the transcript sent
to the summarization model is speaker-attributed (`Anna: …`), so the minutes can reflect who
raised each point.

The feature is **optional and off by default**. The normal setup is installed directly under
**Settings → Speakers**: referat downloads a packaged [pyannote.audio](https://github.com/pyannote/pyannote-audio)
runtime and starts it locally when needed. An externally managed server remains available.

Diarization is deliberately non-blocking: **a diarization failure never stops the minutes**.
If the server is down or errors mid-processing, the meeting gets a plain-language warning
note and the protocol is still produced — just without speaker labels.

## Requirements — read this first

Be honest with your expectations here:

- **A GPU is faster, but CPU is usable.** Measured on an 8-core desktop CPU, diarization
  runs at about 0.22× realtime: roughly 7 minutes for a 30-minute meeting and 13 minutes
  for an hour, on top of transcription. A thin laptop will be two to three times slower.
  With an NVIDIA GPU the same work takes under a minute.
- **Recent GPUs need recent CUDA-enabled PyTorch.** The packaged NVIDIA component contains the
  matching runtime; you don't pick PyTorch versions by hand.
- **Disk space.** The CPU package is a few hundred megabytes; the NVIDIA package is several
  gigabytes. The model weights are inside the package, so nothing else is downloaded.

All of the above applies to **the machine hosting the server only**. The app just needs an
address: if IT runs one server for the office (see
[Hosting for a whole office](#hosting-for-a-whole-office)), end users need no GPU and no
Python.

## Install in referat

Enable speaker identification, choose **On this computer**, and install **CPU** or
**NVIDIA GPU**. Save, then press **Test connection**; the first test warms the model and
can take a minute. Managed Pyannote telemetry is disabled.

There is no account to create and no token to paste. The pyannote weights ship inside the
component, so the whole setup is one button and the component never contacts Hugging Face
— it runs offline from the moment it is installed.

## Advanced: install and start an external server

The server lives in the `diarization-server/` folder of the
[referat repository](https://github.com/sockulags/referat). The quickest path on Windows
is the bundled installer script, which installs [uv](https://docs.astral.sh/uv/) if
needed, creates the environment and walks through the Hugging Face login. Running the server
from source is the one path that still needs an account: it downloads the gated models itself
rather than getting them from referat's package.

```powershell
cd referat\diarization-server
powershell -ExecutionPolicy Bypass -File install.ps1
start-server.bat
```

Or manually — uv also provides the right Python, nothing else to install first:

```powershell
cd referat\diarization-server
uv sync
uv run diarization-server
```

`uv sync` creates the environment (the several-GB download happens here). The server then
answers on **`http://localhost:8300`**. A quick sanity check: open
`http://localhost:8300/health` in a browser — it reports the server status, the loaded
model and whether it is running on GPU or CPU.

### Hosting for a whole office

The app doesn't care where the server runs — one GPU machine on the internal network can
serve everyone:

```powershell
start-server.bat --host 0.0.0.0
```

Users then enter `http://<server-name>:8300` as the server address in referat — no
installation on their machines at all. The endpoint is unauthenticated HTTP and processes
meeting audio, so keep it on the internal network. Audio is handled in memory and never
written to disk on the server. Anything that implements the same small HTTP contract
(`GET /health`, `POST /diarize` — see the README in `diarization-server/`) works as a
backend; the app only sees the address.

## 3. Point referat at the server

In **Settings → Speakers** (the app's Swedish UI calls the group **Talare**):

| Field                                        | Value                   |
| -------------------------------------------- | ----------------------- |
| **Identify speakers** (_Identifiera talare_) | on                      |
| **Server address** (_Serveradress_)          | `http://localhost:8300` |

Press **Test connection** (_Testa anslutning_) — a green check means referat can reach the
server. From then on, every new meeting runs
`transcribe → identify speakers → summarize`, and the transcript tab shows the labels.

## Renaming speakers

The server can't know anyone's name — it only tells voices apart, so labels start as
**Talare 1**, **Talare 2**, … in order of first appearance. In the meeting's transcript tab,
**click a label to rename it**. Use the timestamp to listen to that passage.

If you saved **Namn på inbjudna** with the calendar recording, a list appears for
unnamed speakers. Type to filter or enter a name of your own. The list also works
with voice recognition off. An invitation alone cannot identify a speaker. A voice
suggestion matching one full name in the list appears first. Similar names stay
separate. Already assigned names and ambiguous duplicates are excluded. For two
invitees with identical names, enter a distinguishing name manually.

Select **Bekräfta namn** or press Enter in the field to apply the name to every
turn from that speaker. Use **Avbryt** or Escape to cancel. Moving focus away
does not save. Confirmed names remain if you remove the invitation. They become
part of the transcript sent to the configured provider when you regenerate
minutes or ask a question. Renaming alone leaves existing minutes intact.

## Voice recognition across meetings

By default, speaker labels start over at **Talare 1** in every meeting — the server tells
voices apart within one recording but remembers nothing between recordings. **Voice
recognition across meetings** is an optional sub-feature that changes this: name a person
once, and in later meetings referat suggests that name when the same voice is heard.

It has its own toggle, **"Känn igen talare mellan möten"**, under **Settings → Talare**,
directly below the diarization settings. It is **off by default**, and it only appears as
an option when speaker identification itself is on.

### How it works

1. **Enroll on rename.** With the toggle on, the diarization server also returns a voice
   embedding (a _voiceprint_ — a numeric fingerprint of how a voice sounds) for each
   speaker. When you rename a speaker in the transcript — _Talare 2_ → _Anna_ — referat
   stores that voiceprint together with the name as a local voice profile.
2. **Suggestion at the next meeting.** When a later meeting is diarized, the speakers'
   voiceprints are compared with the saved profiles. A match shows up as a **suggestion**:
   the label reads **"Anna?"** with a question mark.
3. **You confirm or dismiss.** Click the suggestion to review it and confirm or edit
   the name. The × next to the label dismisses the voice suggestion for that speaker.
   You can still choose an invitee manually. The roster itself never trains a profile.

Suggestions only work against **the same diarization server** (or one running the same
model): voiceprints are only comparable when they come from the same model space, so
profiles saved against one model won't match embeddings produced by a different one.
referat handles this defensively — incompatible profiles are simply ignored, so a model
change on the server can't produce wrong suggestions, only none.

### Where the data lives

Everything is stored locally, in two places:

- **Voice profiles** (voiceprint + name) — `%APPDATA%\referat\speaker-profiles.json`.
- **Per-meeting voice embeddings** — in that meeting's `transcript.json`, inside the
  meeting folder under `%APPDATA%\referat\meetings`.

With recognition off, referat does not request new voiceprints, show stored voice
suggestions or enroll profiles on rename. Turning recognition off leaves previously
saved profiles and per-meeting files on disk.

### Deleting voice data

- **Settings → Talare → Sparade röster** lists every saved voice. Each entry has a
  **"Glöm rösten"** (forget this voice) button; **"Glöm alla röster"** removes all
  profiles at once. Names already written in transcripts are unaffected — only the
  voiceprints are removed.
- The per-meeting embeddings disappear when the meeting's folder is deleted (deleting a
  meeting in the app removes its folder).

### Voiceprints and the GDPR

Be aware of what this feature stores: a voiceprint used to recognize a person is
**biometric data**, which the GDPR treats as a special category of personal data
(**article 9**). Plain facts for whoever owns compliance:

- **Storage is local-only.** Profiles and embeddings live in the two files above, on the
  machine running referat. Nothing biometric is sent anywhere except to the diarization
  server you configured yourself — `localhost` in the default setup.
- **Consent is the organization's responsibility.** referat can't know who was in the
  room. The settings text prompts the user to inform meeting participants; obtaining
  whatever legal basis your organization requires (typically explicit consent for
  article 9 data) is up to you.
- **Right to erasure** maps directly to the forget buttons: _Glöm rösten_ removes one
  person's profile, _Glöm alla röster_ removes all, and deleting a meeting removes that
  meeting's embeddings.
- If you roll this out across an organization, consider whether a **DPIA** (data
  protection impact assessment) is warranted — systematic processing of biometric data is
  a common trigger for one.
- The feature is **off by default**, so nothing biometric exists until someone
  deliberately turns it on.

## Troubleshooting

- **Test connection fails.** The server isn't running, or the address/port is wrong. Check
  that `uv run diarization-server` is up and that the address matches
  (`http://localhost:8300` by default).
- **A meeting finished with a warning note.** The diarization server was unreachable or
  failed during processing. This is by design: the minutes are still produced, just without
  speaker labels. Fix the server (start it, check its terminal output) — it will be used
  for subsequent meetings.
- **The server fails on first start with an authorization error.** Only the external
  server, run from source, downloads the models itself. Accept the model conditions on
  [the model page](https://huggingface.co/pyannote/speaker-diarization-community-1) and
  run `hf auth login`. The managed component needs none of this.
- **`/health` says CPU even though you have an NVIDIA GPU.** Check that a current NVIDIA
  driver is installed, then re-run `uv sync` so the CUDA-enabled PyTorch is picked up. CPU
  mode still works — it's just many times slower than realtime.
- **"Talarna kunde inte identifieras" with `fetch failed`.** The app reached nothing at the
  address it used. For a server you host yourself, prefer `http://127.0.0.1:8300` over
  `http://localhost:8300`: the server binds 127.0.0.1, and on Windows `localhost` often
  resolves to the IPv6 address `::1` first, where nothing is listening. The managed component
  is unaffected — it is always addressed as 127.0.0.1.
- **It's slow.** That's CPU mode, and it is expected: budget roughly a quarter of the
  meeting's length. See the requirements section. A GPU turns it into seconds.

## Privacy

The privacy story doesn't change. The diarization server is a **local** service; referat
only ever talks to endpoints you configured yourself. Your meeting audio goes to the
address in the _Server address_ field — `localhost` in the default setup — and nowhere
else. The managed component never talks to the internet on the feature's behalf at all:
its model weights arrive inside the package it downloaded from referat's own releases.

## Credits

Speaker diarization uses
[pyannote/speaker-diarization-community-1](https://huggingface.co/pyannote/speaker-diarization-community-1)
by the pyannote authors, redistributed unmodified inside referat's managed component under the
[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)
license. The same notice ships as `THIRD-PARTY-NOTICES.md` inside the component itself.

## Related pages

- **[Local AI Setup](Local-AI-Setup)** — the fully local transcription and minutes setup.
- **[Configuration](Configuration)** — every settings field, including the Speakers group.
- **[FAQ](FAQ)** — privacy and data-handling questions.

## Me and everyone else (no setup)

Diarization is not the only way to get names into a transcript. While recording, referat
measures the microphone and the system audio separately — that is what drives the two level
meters — and it now keeps that measurement. Afterwards each transcript segment is attributed
to whichever source was actually loud during it: **Jag** for the microphone, **Övriga** for
the system audio. Rename them like any other speaker label; the names flow into the minutes.

This costs nothing at transcription time — no extra model, no extra request — and it works
the same with a local model as with a cloud provider. It is also the only identity in the
pipeline that is known rather than inferred: the microphone is you.

It is deliberately cautious. When the two sides are too close to call — which happens with
open speakers, even with echo cancellation on — the segment is left unlabelled, because a
wrong name in a set of minutes is worse than a missing one. A meeting recorded without system
audio, such as everyone sitting in one room, gets no labels at all: everything would be
"Jag", which says nothing.

## The two together

Diarization splits the room into individual voices, which source attribution cannot do. Source
attribution knows which of those voices is _you_, which diarization cannot do. With both
enabled, referat uses each for what it is good at.

Diarization runs first and produces its clusters. The level envelope then decides which
cluster spoke through the microphone, and that one is named after you — everyone else is
renumbered **Talare 1**, **Talare 2**, and so on. You no longer have to work out which of four
labels is yourself before renaming the rest. A name you typed yourself is never overwritten.

The decision is refused rather than guessed. A cluster has to account for at least five
seconds of attributed speech, be at least 70 % microphone-side, and be clearly ahead of the
runner-up. Two people sharing one laptop microphone therefore produce no identification at
all, and the transcript falls back to plain **Talare N**.

Set **Your name** under **Settings → Speakers** to get your real name instead of _Jag_. With
voice recognition also enabled, that is what lets referat enroll your own voice profile
without you naming a single speaker — it knows which cluster is you. Without a name, no
profile is saved for you: a voiceprint filed under _Jag_ would go on to match strangers.
