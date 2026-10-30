$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$nodePath = Join-Path $env:ProgramFiles 'nodejs\node.exe'
$devScript = Join-Path $root 'scripts\dev.mjs'

if (-not (Test-Path -LiteralPath $nodePath)) {
  throw "Node.js was not found at $nodePath"
}

if (-not (Test-Path -LiteralPath $devScript)) {
  throw "RomaWebUI launcher could not find $devScript"
}

Set-Location -LiteralPath $root
& $nodePath $devScript
exit $LASTEXITCODE
