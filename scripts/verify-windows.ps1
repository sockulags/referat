# The release runner must have the Windows SDK installed.
param(
    [Parameter(Mandatory)] [string[]] $Files,
    [Parameter(Mandatory)] [string] $Publisher
)
$ErrorActionPreference = 'Stop'
$tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (!$tool) { throw 'Windows SDK SignTool is required' }
foreach ($file in $Files) {
    $result = & "$PSScriptRoot/../src/main/authenticode.ps1" -File $file -Publisher $Publisher
    if ($result -cne 'verified') { throw "Could not verify $file" }
    # /pa selects the Authenticode policy. /tw makes absent timestamps a
    # warning. Treat warnings (exit 2) as failures too, for every signature.
    & $tool.FullName verify /pa /all /tw /v $file
    if ($LASTEXITCODE -ne 0) { throw "SignTool verification failed for $file" }
}
