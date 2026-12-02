<#
  Backup diário do Wekoda (chamado pela tarefa "Wekoda - Backup"). Faz backup + teste de restauração + retenção.
  Saída no log <dados>\logs\backup.log. Ver docs/OPERATIONS.md e ADR-0021.
#>
param(
  [string]$Project = (Resolve-Path "$PSScriptRoot\..\..").Path,
  [string]$DataDir = $(if ($env:WEKODA_DATA_DIR) { $env:WEKODA_DATA_DIR } else { "D:\WekodaData" })
)
$env:WEKODA_DATA_DIR = $DataDir
Set-Location $Project
$tsx = Join-Path $Project "node_modules\tsx\dist\cli.mjs"
& node $tsx scripts/backup.ts create
exit $LASTEXITCODE
