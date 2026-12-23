# Installation

referat runs on Windows 10 and 11. Installing takes a minute or two.

## 1. Download the installer

Download the latest installer from the
[releases page](https://github.com/sockulags/referat/releases/latest):

`referat-setup.exe`

The direct link is also on the [landing page](https://sockulags.github.io/referat/).

## 2. Check the Windows publisher

Older packages may be unsigned or self-signed. A verified publisher for the first
publicly trusted release has yet to be announced. Check the
[signing policy](https://github.com/sockulags/referat/blob/main/docs/signering.md)
and the release notes for the full expected certificate subject before installing
a release advertised as signed.

1. Right-click `referat-setup.exe` and open **Properties → Digital Signatures**.
   Select the signature and choose **Details**. Check that Windows reports a
   valid signature, the stated publisher and a timestamp.
2. After installation, check `%LOCALAPPDATA%\Programs\referat\referat.exe` in
   the same way. To see the full subject and timestamp authority, run this in
   PowerShell, adjusting the download path as needed.

```powershell
$files = "$HOME\Downloads\referat-setup.exe", "$env:LOCALAPPDATA\Programs\referat\referat.exe"
Get-AuthenticodeSignature -LiteralPath $files |
  Select-Object Path, Status, SignatureType,
    @{Name='Publisher';Expression={$_.SignerCertificate.Subject}},
    @{Name='TimestampAuthority';Expression={$_.TimeStamperCertificate.Subject}}
```

Both files should show `Valid`, `Authenticode`, the full published subject and a
timestamp authority. Stop if anything is missing or differs. Do not install a
root certificate or bypass a Windows warning to make a check pass. SmartScreen
can still warn about a correctly signed app.

For the first switch from an older build, download and check the new installer
manually. Signed builds check the expected publisher again before installing
updates. Unsigned previews require manual upgrades.

## 3. First-run onboarding

The first time you open referat, a short setup guide walks you through four steps. You can
skip it and return to it later from **Settings**.

### Step 1 — Welcome

A brief description of what the app does. No configuration here — just click **Get started**.

### Step 2 — Where should the AI run?

This is the key choice. It decides where your audio and text are sent. You can change it
any time in Settings. Three options:

- **On this computer** — nothing leaves your machine. Install the packaged CPU transcription
  component directly in the setup guide; no Python, Docker or server address is required.
- **On the company server** — your IT department gives you an address (a base URL) and, if
  needed, an API key to paste in.
- **Cloud service** — use OpenAI or Azure OpenAI by entering your API key.

referat configures **transcription** and **summarization** as two independent providers, so
you can, for example, transcribe locally and summarize in the cloud. See
**[Configuration](Configuration)** for the details of each field.

### Step 3 — Connection test

referat starts the installed transcription component and runs a real request against both the transcription and summarization providers and
shows a green check for each, or a plain-language explanation if one fails (for example
"wrong or missing API key" or "the server isn't responding — check the address"). You can
**Continue anyway** if you want to finish setup and fix a provider later.

### Step 4 — Microphone test

Pick your microphone and speak — the level meter should move. This confirms referat can
hear you before your first real recording.

When you finish, you land on the home screen with a big **Start recording** button.

## Where your data lives

Recordings, transcripts and minutes are stored under:

```
%APPDATA%\referat\meetings
```

One folder per meeting. API keys are stored encrypted (Windows DPAPI) in
`%APPDATA%\referat\settings.json`. See **[Configuration](Configuration)** and
**[Architecture](Architecture)** for more.

## Next steps

- Running everything locally? → **[Local AI Setup](Local-AI-Setup)**
- Tuning providers or the minutes template? → **[Configuration](Configuration)**
- Questions? → **[FAQ](FAQ)**
