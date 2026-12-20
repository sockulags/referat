# Exercise the exact script bundled into the application without a certificate,
# Windows SDK, signing account, PowerShell modules, or network access.
$ErrorActionPreference = 'Stop'
$publisher = 'CN=Example AB, O=Example AB, C=SE'
$script = "$PSScriptRoot/../src/main/authenticode.ps1"

function Get-AuthenticodeSignature([string] $LiteralPath) {
    if ($LiteralPath -cne "C:\Test's [App].exe") { throw 'Expected a literal path' }
    return $fixture
}

function Assert-Result([string] $Expected) {
    try {
        $result = & $script -File "C:\Test's [App].exe" -Publisher $publisher
    } catch {
        $result = $_.Exception.Message
    }
    if ($result -cnotlike $Expected) { throw "Expected $Expected, received $result" }
}

$fixture = @{
    Status = 'Valid'
    SignatureType = 'Authenticode'
    SignerCertificate = @{ Subject = $publisher }
    TimeStamperCertificate = @{ Subject = 'CN=Time' }
}
Assert-Result 'verified'
$fixture.Status = 'HashMismatch'
Assert-Result 'Invalid Authenticode*'
$fixture.Status = 'NotTrusted'
Assert-Result 'Invalid Authenticode*'
$fixture.Status = 'Valid'
$fixture.SignatureType = 'Catalog'
Assert-Result 'Invalid Authenticode*'
$fixture.SignatureType = 'Authenticode'
$fixture.SignerCertificate.Subject = 'CN=Example AB, O=Another AB, C=SE'
Assert-Result 'Unexpected publisher*'
$fixture.SignerCertificate.Subject = $publisher
$fixture.TimeStamperCertificate = $null
Assert-Result 'Missing timestamp*'
$publisher = ''
Assert-Result 'No expected Windows publisher'
Write-Host 'Authenticode policy checks passed'
