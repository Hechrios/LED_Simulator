# requires -Version 5
# tools/runner-probe2.ps1 -- second-stage diagnosis: run the actual DSH subprocess runner by hand.
# Run OUTSIDE DeepSeek Harness. It changes nothing; it only launches the runner and captures output.

$ErrorActionPreference = 'Continue'
$Exe = 'D:\Code\Dsh\DeepSeek Harness.exe'
$Runner = 'D:\Code\Dsh\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-subprocess-local\lib\runner.js'

function Line($t) { Write-Host ''; Write-Host "=== $t ===" }

function Run-Case([string]$Title, [hashtable]$EnvVars, [string]$Arguments) {
    Line $Title
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $Exe
    $psi.Arguments = $Arguments
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.RedirectStandardInput = $true
    $psi.CreateNoWindow = $true
    foreach ($k in $EnvVars.Keys) { $psi.EnvironmentVariables[$k] = $EnvVars[$k] }
    try {
        $p = [System.Diagnostics.Process]::Start($psi)
        $p.StandardInput.Close()
        $so = $p.StandardOutput.ReadToEnd()
        $se = $p.StandardError.ReadToEnd()
        if (-not $p.WaitForExit(15000)) { try { $p.Kill() } catch {} ; $so += "`n<TIMEOUT 15s - killed>" }
        Write-Host "exit   : $($p.ExitCode)"
        Write-Host "stdout : $($so.Trim())"
        Write-Host "stderr : $($se.Trim())"
    } catch {
        Write-Host "start failed: $($_.Exception.Message)"
    }
}

Line '0. environment facts'
Write-Host "exe exists     : $(Test-Path $Exe)"
Write-Host "runner exists  : $(Test-Path $Runner)"
$bash = Get-Command bash -ErrorAction SilentlyContinue
if ($bash) { Write-Host "bash           : $($bash.Source)" } else { Write-Host "bash           : NOT ON PATH" }
$gitBash = Get-Command 'C:\Program Files\Git\bin\bash.exe' -ErrorAction SilentlyContinue
Write-Host "git bash       : $(if ($gitBash) { $gitBash.Source } else { 'not found' })"
Write-Host "sh.exe         : $(if (Get-Command sh -ErrorAction SilentlyContinue) { 'on PATH' } else { 'not on PATH' })"

Run-Case '1. baseline: exe -e, WITH run-as-node' @{ ELECTRON_RUN_AS_NODE = '1' } '-e "console.log(''NODE-OK pid='' + process.pid)"'

Run-Case '2. the real runner, WITH run-as-node and the private selector' `
    @{ ELECTRON_RUN_AS_NODE = '1'; DSH_SUBPROCESS_RUNNER = 'windows' } `
    ('"' + $Runner + '" -- echo ok')

Run-Case '3. same runner, WITHOUT run-as-node (control group)' `
    @{ DSH_SUBPROCESS_RUNNER = 'windows' } `
    ('"' + $Runner + '" -- echo ok')

Run-Case '4. runner with NO selector at all' @{ ELECTRON_RUN_AS_NODE = '1' } ('"' + $Runner + '" -- echo ok')

Line 'done'
Write-Host 'Paste everything above back.'
