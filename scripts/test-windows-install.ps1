# Disposable Windows CI hosts only. Exercise the same NSIS flags as the updater.
param(
    [Parameter(Mandatory)] [string] $Directory,
    [Parameter(Mandatory)] [ValidateSet('signed', 'unsigned')] [string] $Mode,
    [string] $Baseline
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or !$IsWindows) { throw 'Requires a fresh Windows CI runner' }
$setup = Join-Path $Directory 'referat-setup.exe'
$app = Join-Path $env:LOCALAPPDATA 'Programs/referat/referat.exe'
$resources = Join-Path (Split-Path $app) 'resources'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if (Test-Path -LiteralPath $app) { throw 'Expected a clean runner' }

function Install-Referat([string] $Path, [string[]] $Flags, [string] $Expected) {
    $proc = Start-Process -FilePath $Path -ArgumentList $Flags -PassThru -Wait
    if ($proc.ExitCode -ne 0) { throw "Installer exited with $($proc.ExitCode)" }
    $actual = (Get-Item -LiteralPath $app).VersionInfo.ProductVersion
    if (([version]$actual).ToString(3) -ne $Expected) { throw "Expected $Expected, installed $actual" }
    Write-Host "Installed referat $actual ($Flags)"
}

if ($Mode -eq 'signed') {
    & "$PSScriptRoot/verify-windows.ps1" -Files $setup -Publisher $env:WINDOWS_PUBLISHER
} else {
    if ($env:WINDOWS_PUBLISHER) { throw 'Unexpected publisher in unsigned test' }
    if ((Get-AuthenticodeSignature -LiteralPath $setup).Status -ne 'NotSigned') {
        throw 'Expected unsigned CI fixture'
    }
    $rejected = $false
    try {
        & "$PSScriptRoot/../src/main/authenticode.ps1" -File $setup -Publisher 'CN=Example, C=SE'
    } catch {
        if ($_.Exception.Message -notlike 'Invalid Authenticode*') { throw }
        $rejected = $true
    }
    if (!$rejected) { throw 'Updater accepted an unsigned installer' }
}

if ($Baseline) {
    Install-Referat $Baseline @('/S') '0.0.1'
    Install-Referat $setup @('--updated', '/S') $version
} else {
    Install-Referat $setup @('/S') $version
}

if ($Mode -eq 'signed') {
    & "$PSScriptRoot/verify-windows.ps1" -Files $app -Publisher $env:WINDOWS_PUBLISHER
} elseif ((Get-FileHash $app).Hash -ne (Get-FileHash "$Directory/win-unpacked/referat.exe").Hash) {
    throw 'Installed app differs from the packaged executable'
}
node scripts/windows-release.cjs verify $Directory $resources
if ($LASTEXITCODE -ne 0) { throw 'Invalid update metadata' }
