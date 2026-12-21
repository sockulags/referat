param(
  [ValidateSet('transcription-cpu', 'transcription-gpu',
    'dictation-cpu', 'dictation-gpu', 'all')]
  [string]$Component = 'all',
  [string]$CertificateSha1 = ''
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$output = Join-Path $root 'dist\local-ai-components'
New-Item -ItemType Directory -Force -Path $output | Out-Null

function Sign-Executable([string]$path) {
  if (-not $CertificateSha1) { return }
  $signtool = Get-ChildItem "$env:LOCALAPPDATA\electron-builder\Cache" -Recurse `
    -Filter signtool.exe -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match '\\windows-10\\x64\\signtool\.exe$' } |
    Select-Object -First 1 -ExpandProperty FullName
  if (-not $signtool) { throw 'signtool.exe not found; run an Electron Windows build first.' }
  & $signtool sign /sha1 $CertificateSha1 /s My /fd SHA256 `
    /tr http://timestamp.digicert.com /td SHA256 $path
  if ($LASTEXITCODE -ne 0) { throw "Signing failed: $path" }
}

function Package-Directory([string]$source, [string]$assetName) {
  $zip = Join-Path $output $assetName
  if (Test-Path $zip) { Remove-Item -LiteralPath $zip -Force }
  Compress-Archive -Path (Join-Path $source '*') -DestinationPath $zip -CompressionLevel Optimal
  $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
  Set-Content -LiteralPath "$zip.sha256" -Value "$hash  $assetName" -Encoding ascii
}

function Build-Transcription([bool]$gpu) {
  $project = Join-Path $root 'transcription-server'
  Push-Location $project
  try {
    # uv sync removes whatever the requested groups do not list, so the CPU
    # build never picks up CUDA libraries left behind by a GPU build.
    $groups = @('--group', 'dev')
    $cudaArgs = @()
    if ($gpu) {
      $groups += @('--group', 'cuda')
      # CTranslate2 finds these through cuda_libraries.py at startup.
      $cudaArgs = @('--collect-binaries', 'nvidia.cublas')
    }
    uv sync @groups
    if ($LASTEXITCODE -ne 0) { throw 'uv sync failed for the transcription component.' }
    uv run pyinstaller --noconfirm --clean --onedir --name referat-transcription `
      --collect-data faster_whisper --collect-all av @cudaArgs `
      'runtime_entry.py'
    if ($LASTEXITCODE -ne 0) { throw 'PyInstaller failed for the transcription component.' }
    $runtime = Join-Path $project 'dist\referat-transcription'
    Sign-Executable (Join-Path $runtime 'referat-transcription.exe')
    $name = if ($gpu) { 'referat-transcription-gpu-win-x64.zip' } else { 'referat-transcription-cpu-win-x64.zip' }
    Package-Directory $runtime $name
    # The app downloads this archive as one asset (no `parts` in
    # localAiComponents.ts). Fail here rather than publish one GitHub refuses.
    if ((Get-Item -LiteralPath (Join-Path $output $name)).Length -gt 1800MB) {
      throw "$name outgrew one release asset; split it and set parts in localAiComponents.ts."
    }
  } finally { Pop-Location }
}

function Build-Dictation([bool]$gpu) {
  $project = Join-Path $root 'dictation-engine'
  Push-Location $project
  try {
    # uv sync removes whatever is not requested, so the CPU build never picks
    # up CUDA libraries left behind by a GPU build.
    $sync = @('sync', '--group', 'dev')
    $buildArgs = @('build.py')
    if ($gpu) {
      $sync += @('--extra', 'gpu')
      $buildArgs += '--gpu'
    }
    uv @sync
    if ($LASTEXITCODE -ne 0) { throw 'uv sync failed for the dictation engine.' }
    uv run python @buildArgs
    if ($LASTEXITCODE -ne 0) { throw 'Building the dictation engine failed.' }
    $runtime = Join-Path $project 'dist\viska-engine'
    Sign-Executable (Join-Path $runtime 'viska-engine.exe')
    $name = if ($gpu) { 'referat-dictation-gpu-win-x64.zip' } else { 'referat-dictation-cpu-win-x64.zip' }
    Package-Directory $runtime $name
    if ((Get-Item -LiteralPath (Join-Path $output $name)).Length -gt 1800MB) {
      throw "$name outgrew one release asset; split it and set parts in localAiComponents.ts."
    }
  } finally { Pop-Location }
}

if ($Component -in @('transcription-cpu', 'all')) { Build-Transcription $false }
if ($Component -in @('transcription-gpu', 'all')) { Build-Transcription $true }
if ($Component -in @('dictation-cpu', 'all')) { Build-Dictation $false }
if ($Component -in @('dictation-gpu', 'all')) { Build-Dictation $true }
