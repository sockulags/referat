# A previous version built from the same commit, only for isolated upgrade tests.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'CI only' }
# electron-builder 26 interprets dotted -c options as configuration paths.
node scripts/windows-release.cjs baseline
if ($LASTEXITCODE -ne 0) { throw 'Could not configure baseline' }
& ./node_modules/.bin/electron-builder.cmd --win nsis --x64 --publish never --config electron-builder.ci.yml
if ($LASTEXITCODE -ne 0) { throw 'Could not package baseline' }
Move-Item dist/referat-setup.exe "$env:RUNNER_TEMP/baseline.exe"
