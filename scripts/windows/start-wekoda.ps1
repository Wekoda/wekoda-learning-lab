<#
  Inicia o servidor do Wekoda (build de produção) em 127.0.0.1:3000, sem janela, com log diário.
  Chamado pela tarefa agendada "Wekoda - Servidor" (ao fazer logon). Ver docs/OPERATIONS.md e ADR-0020.
  Seguro para rodar de novo: se o app já responde em /api/health, sai sem fazer nada.
  Se o processo cair, tenta subir de novo até 5 vezes (espera crescente).
#>
param(
  [string]$Project = (Resolve-Path "$PSScriptRoot\..\..").Path,
  [string]$DataDir = $(if ($env:WEKODA_DATA_DIR) { $env:WEKODA_DATA_DIR } else { "D:\WekodaData" }),
  [int]$Port = 3000
)
$ErrorActionPreference = "Stop"
$logDir = Join-Path $DataDir "logs"
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("server-{0}.log" -f (Get-Date -Format yyyy-MM-dd))
function Log($m) { Add-Content -Path $log -Value ("{0} [start] {1}" -f (Get-Date -Format o), $m) -Encoding utf8 }
function Healthy { try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:$Port/api/health").StatusCode -eq 200 } catch { $false } }

# logs com mais de 14 dias saem
Get-ChildItem $logDir -Filter "server-*.log" | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-14) } | Remove-Item -Force

if (Healthy) { Log "já está no ar; nada a fazer"; exit 0 }
$node = (Get-Command node -ErrorAction Stop).Source
$next = Join-Path $Project "node_modules\next\dist\bin\next"
if (-not (Test-Path (Join-Path $Project ".next\BUILD_ID"))) { Log "ERRO: falta o build (.next). Rode 'npm run build' no projeto."; exit 1 }

$env:WEKODA_DATA_DIR = $DataDir
$env:NODE_ENV = "production"
for ($try = 1; $try -le 5; $try++) {
  Log "subindo (tentativa $try): $node next start em 127.0.0.1:$Port, dados em $DataDir"
  $p = Start-Process -FilePath $node -ArgumentList @("`"$next`"", "start", "--hostname", "127.0.0.1", "--port", "$Port") `
        -WorkingDirectory $Project -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
  $null = $p.Handle  # no PowerShell 5.1, sem ler o Handle o ExitCode volta vazio
  # espera ficar saudável (até 60 s)
  for ($i = 0; $i -lt 30 -and -not $p.HasExited; $i++) { if (Healthy) { break }; Start-Sleep 2 }
  if (Healthy) { Log "no ar (PID $($p.Id))"; $p.WaitForExit(); Log "processo $($p.Id) terminou com código $($p.ExitCode)" }
  else { Log "não respondeu em 60 s"; if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force } }
  Get-Content "$log.out", "$log.err" -ErrorAction SilentlyContinue | Add-Content -Path $log -Encoding utf8
  Remove-Item "$log.out", "$log.err" -ErrorAction SilentlyContinue
  Start-Sleep ([Math]::Min(60, 5 * $try))
}
Log "ERRO: desisti depois de 5 tentativas"
exit 1
