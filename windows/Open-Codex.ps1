# RGBY-x | Optional Microsoft Store entry point. No injection, elevation or settings changes.
# Use -Check for a read-only diagnostic. Only a fresh launch can acquire a missing package identity.
[CmdletBinding()]
param([switch]$Check, [switch]$Skydive)

$ErrorActionPreference = 'Stop'
$family = 'OpenAI.Codex_2p2nqsd0c76g0'
$packages = @(Get-AppxPackage -Name OpenAI.Codex | Where-Object {
    $_.PackageFamilyName -eq $family -and $_.SignatureKind -eq 'Store' -and $_.Status -eq 'Ok'
})
if ($packages.Count -ne 1) { throw 'Expected one healthy Microsoft Store installation of OpenAI.Codex.' }
$package = $packages[0]
$id = if ($Skydive) { 'Skydive' } else { 'App' }
$manifest = Get-AppxPackageManifest -Package $package.PackageFullName
$entry = @($manifest.Package.Applications.Application | Where-Object Id -eq $id)
if ($entry.Count -ne 1) { throw "This version has no registered $id entry." }
$image = Join-Path $package.InstallLocation $entry[0].Executable
if (!(Test-Path -LiteralPath $image -PathType Leaf)) { throw 'Registered executable is missing.' }
$target = "$family!$id"
if ($Check) {
    if (!('Rgby.CheckAppModel' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
namespace Rgby {
    public static class CheckAppModel {
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
        private static extern int GetPackageFullName(IntPtr process, ref int size, StringBuilder output);
        public static string Read(IntPtr process) {
            int size = 512;
            var name = new StringBuilder(size);
            int result = GetPackageFullName(process, ref size, name);
            return result == 0 ? name.ToString() : "Windows error " + result;
        }
    }
}
'@
    }
    $apps = (New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder')
    $resolved = $apps.ParseName($target)
    if (!$resolved -or $resolved.Path -ne $target) { throw 'The Windows application entry is unavailable.' }
    Write-Output "Registered: $target"
    $leaf = [IO.Path]::GetFileName($image)
    $processes = Get-CimInstance Win32_Process -Filter "Name='$leaf'" | Where-Object {
        $_.ExecutablePath -eq $image -and $_.CommandLine -notmatch '--type='
    }
    foreach ($desktop in $processes) {
        $process = Get-Process -Id $desktop.ProcessId
        try { Write-Output ("Desktop host PID {0}: {1}" -f $process.Id, [Rgby.CheckAppModel]::Read($process.Handle)) }
        finally { $process.Dispose() }
    }
    if (!$processes) { Write-Output 'No running desktop instance found.' }
    if ($Skydive) {
        $companion = Join-Path $package.InstallLocation 'app\resources\skydive\Skydive.exe'
        $running = Get-CimInstance Win32_Process -Filter "Name='Skydive.exe'" |
            Where-Object { $_.ExecutablePath -eq $companion }
        foreach ($item in $running) {
            $process = Get-Process -Id $item.ProcessId
            try { Write-Output ("Skydive PID {0}: {1}" -f $process.Id, [Rgby.CheckAppModel]::Read($process.Handle)) }
            finally { $process.Dispose() }
        }
        if (!$running) { Write-Output 'No running Skydive instance found.' }
    }
    return
}
# The registered entry lets Windows choose the right package and launch parameters.
Start-Process -FilePath (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList "shell:AppsFolder\$target" -WindowStyle Hidden
