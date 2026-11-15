# requires -Version 5
# tools/runner-probe.ps1 -- one-shot diagnosis for "DSH commands never start" on Windows.
# Run this OUTSIDE DeepSeek Harness (plain PowerShell). It changes nothing.
# Paste the whole output back.

$ErrorActionPreference = 'Continue'
$InstallDir = 'D:\Code\Dsh'
$Exe = Join-Path $InstallDir 'DeepSeek Harness.exe'
$Asar = Join-Path $InstallDir 'resources\app.asar'
$Tmp = Join-Path $env:TEMP ('dsh-probe-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $Tmp -Force | Out-Null

function Line($t) { Write-Host ''; Write-Host "=== $t ===" }

Line '1. install'
if (Test-Path $Exe) {
    $vi = (Get-Item $Exe).VersionInfo
    Write-Host "exe        : $Exe"
    Write-Host "version    : $($vi.ProductVersion)  file=$($vi.FileVersion)"
    Write-Host "size       : $((Get-Item $Exe).Length) bytes"
    Write-Host "modified   : $((Get-Item $Exe).LastWriteTime)"
} else {
    Write-Host "MISSING    : $Exe"
}
if (Test-Path $Asar) {
    $a = Get-Item $Asar
    Write-Host "asar       : $Asar"
    Write-Host "asar size  : $($a.Length) bytes, modified $($a.LastWriteTime)"
} else {
    Write-Host "MISSING    : $Asar"
}

Line '2. can the exe run a script as Node?  (ELECTRON_RUN_AS_NODE)'
# This is the decisive test. DSH spawns its command runner as:
#   spawn(process.execPath, [runner.js], { env: { ELECTRON_RUN_AS_NODE: '1', ... } })
# If this prints RUNASNODE-OK, the mechanism works and the failure is elsewhere.
# If it prints nothing (or opens a window), the packaged Electron ignores
# ELECTRON_RUN_AS_NODE and DSH can never start its runner.
$out = Join-Path $Tmp 'out.txt'
$err = Join-Path $Tmp 'err.txt'
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $Exe
$psi.Arguments = '-e "console.log(''RUNASNODE-OK'')"'
$psi.UseShellExecute = $false
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.CreateNoWindow = $true
$psi.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
try {
    $p = [System.Diagnostics.Process]::Start($psi)
    $so = $p.StandardOutput.ReadToEnd()
    $se = $p.StandardError.ReadToEnd()
    if (-not $p.WaitForExit(20000)) { try { $p.Kill() } catch {} ; $so += "`n<TIMEOUT 20s - killed>" }
    Write-Host "exit code  : $($p.ExitCode)"
    Write-Host "stdout     : $($so.Trim())"
    if ($se.Trim()) { Write-Host "stderr     : $($se.Trim())" }
    if ($so -match 'RUNASNODE-OK') { Write-Host "VERDICT    : run-as-node WORKS" }
    else { Write-Host "VERDICT    : run-as-node DOES NOT WORK" }
} catch {
    Write-Host "failed to start: $($_.Exception.Message)"
}

Line '3. is the fix still present in app.asar?'
# The fix rewrites SYSTEMD_LOG_TARGET to ELECTRON_RUN_AS_NODE in the runner env.
# Only the harmless "delete environment.SYSTEMD_LOG_TARGET" lines should remain.
if (Test-Path $Asar) {
    $fs = [System.IO.File]::OpenRead($Asar)
    try {
        $buf = New-Object byte[] (4 * 1024 * 1024)
        $tail = ''
        $counts = @{ 'SYSTEMD_LOG_TARGET' = 0; 'ELECTRON_RUN_AS_NODE' = 0; 'DSH_SUBPROCESS_RUNNER' = 0 }
        while (($n = $fs.Read($buf, 0, $buf.Length)) -gt 0) {
            $text = [System.Text.Encoding]::UTF8.GetString($buf, 0, $n)
            $chunk = $tail + $text
            foreach ($k in @($counts.Keys)) {
                $i = 0
                while (($i = $chunk.IndexOf($k, $i)) -ge 0) { $counts[$k]++; $i += $k.Length }
            }
            $tail = if ($chunk.Length -gt 64) { $chunk.Substring($chunk.Length - 64) } else { $chunk }
        }
        foreach ($k in @($counts.Keys | Sort-Object)) { Write-Host ("{0,-24} {1}" -f $k, $counts[$k]) }
    } finally { $fs.Dispose() }
}

Line '4. DSH logs'
foreach ($d in @("$env:USERPROFILE\.dsh\logs", "$env:APPDATA\DeepSeek Harness\logs", "$env:LOCALAPPDATA\DeepSeek Harness\logs")) {
    if (Test-Path $d) {
        Write-Host "found: $d"
        Get-ChildItem $d -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending |
            Select-Object -First 3 | ForEach-Object { Write-Host ("  {0}  {1}  {2} bytes" -f $_.LastWriteTime, $_.Name, $_.Length) }
    }
}

Line 'done'
Write-Host "scratch dir: $Tmp"
