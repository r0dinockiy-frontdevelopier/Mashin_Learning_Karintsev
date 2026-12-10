$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$nodePath = Join-Path $env:ProgramFiles 'nodejs\node.exe'
$devScript = Join-Path $root 'scripts\dev.mjs'
$logDir = Join-Path $root '.roma-local\launcher'
$launchId = (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '-' + $PID
$stdoutPath = Join-Path $logDir ('startup-' + $launchId + '.log')
$stderrPath = Join-Path $logDir ('startup-' + $launchId + '-error.log')
$exitCode = 1

try {
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
  @{ stdout = $stdoutPath; stderr = $stderrPath } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $logDir 'latest.json') -Encoding UTF8
  if (-not (Test-Path -LiteralPath $nodePath)) {
    throw "Node.js was not found at $nodePath"
  }
  if (-not (Test-Path -LiteralPath $devScript)) {
    throw "RomaWebUI launcher could not find $devScript"
  }

  # Keep diagnostics even though the desktop shortcut has no console window.
  # Separate streams avoid PowerShell 5 treating normal stderr as fatal errors.
  $launcher = Start-Process -FilePath $nodePath -ArgumentList @('"' + $devScript + '"') `
    -WorkingDirectory $root -WindowStyle Hidden -Wait -PassThru `
    -RedirectStandardOutput $stdoutPath `
    -RedirectStandardError $stderrPath
  $exitCode = $launcher.ExitCode
} catch {
  $message = $_.Exception.Message
  if (Test-Path -LiteralPath $logDir) {
    Add-Content -LiteralPath $stderrPath -Value $message -Encoding UTF8
  }
}

if ($exitCode -ne 0) {
  $launcherShell = New-Object -ComObject WScript.Shell
  [void]$launcherShell.Popup("RomaWebUI could not start. Startup logs: $logDir", 20, 'RomaWebUI', 16)
}
exit $exitCode
