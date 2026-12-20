# Shared by the packaged updater (inlined by Vite) and the release checks.
param(
    [string] $File = $env:REFERAT_INSTALLER,
    [string] $Publisher = $env:REFERAT_PUBLISHER
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($Publisher)) { throw 'No expected Windows publisher' }
$signature = Get-AuthenticodeSignature -LiteralPath $File
if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode') {
    throw "Invalid Authenticode signature on $File ($($signature.Status))"
}
if (![string]::Equals($signature.SignerCertificate.Subject, $Publisher, [StringComparison]::Ordinal)) {
    throw "Unexpected publisher on $File"
}
if (!$signature.TimeStamperCertificate) { throw "Missing timestamp on $File" }
'verified'
