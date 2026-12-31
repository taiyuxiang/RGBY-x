# Registration checks only. This helper never launches a process or modifies any setting.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][ValidateSet('Codex','Claude','Sogou')][string]$Client)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
if ($Client -eq 'Sogou') {
    $root=Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'SogouInput'
    $versions=Get-ChildItem -LiteralPath $root -Directory | Where-Object {
        $_.Name -match '^\d+\.\d+\.\d+\.\d+$' -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
    } | Sort-Object {[Version]$_.Name} -Descending
    $file=$versions | ForEach-Object {Join-Path $_.FullName 'SGMyInput.exe'} |
        Where-Object {Test-Path -LiteralPath $_ -PathType Leaf} | Select-Object -First 1
    if (!$file) {throw 'Sogou settings not found.'}
    $signature=Get-AuthenticodeSignature -LiteralPath $file
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Sogou') {throw 'Unverified Sogou image.'}
    [pscustomobject]@{client=$Client;image=$file;entry=$file} | ConvertTo-Json -Compress
    return
}
$codex=$Client -eq 'Codex'
$name=if ($codex) {'OpenAI.Codex'} else {'Claude'}
$family=if ($codex) {'OpenAI.Codex_2p2nqsd0c76g0'} else {'Claude_pzs8sxrjxfjjc'}
$appId=if ($codex) {'App'} else {'Claude'}
$expected=if ($codex) {'ChatGPT.exe'} else {'Claude.exe'}
$packages=@(Get-AppxPackage -Name $name | Where-Object {$_.PackageFamilyName -eq $family -and $_.Status -eq 'Ok'})
if ($packages.Count -ne 1) {throw "Expected one healthy $name package."}
$package=$packages[0]
$manifest=Get-AppxPackageManifest -Package $package.PackageFullName
$entries=@($manifest.Package.Applications.Application | Where-Object {$_.Id -eq $appId})
if ($entries.Count -ne 1) {throw 'Application entry unavailable.'}
$exe=Join-Path $package.InstallLocation $entries[0].Executable
if (!(Test-Path -LiteralPath $exe -PathType Leaf) -or [IO.Path]::GetFileName($exe) -ne $expected) {throw 'Unexpected registered executable.'}
$signer=Get-AuthenticodeSignature -LiteralPath $exe
$publisher=if ($codex) {'OpenAI'} else {'Anthropic'}
if ($signer.Status -ne 'Valid' -or $signer.SignerCertificate.Subject -notmatch $publisher) {throw "Cannot verify $publisher signature."}
$entry=$exe
if ($codex) {
    . (Join-Path $PSScriptRoot 'store-entry.ps1')
    $entry=Resolve-RgbyDesktopEntry $exe
}
$running=@(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($exe)) -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $exe})
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$elevated=([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
[pscustomobject]@{client=$Client;image=$exe;entry=$entry;registered="$family!$appId";running=($running.Count -gt 0);elevated=$elevated} | ConvertTo-Json -Compress
