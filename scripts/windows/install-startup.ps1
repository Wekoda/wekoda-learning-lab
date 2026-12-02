<#
  Início automático do Wekoda pela pasta Inicializar do usuário (shell:startup). Não precisa de administrador.
  Cria o atalho "Wekoda.lnk", que ao fazer logon roda, sem janela:
    conhost.exe --headless node.exe scripts\windows\start-wekoda.mjs --data <DataDir>
  O start-wekoda.mjs sobe o app em 127.0.0.1:3000 e faz o backup do dia (10 min depois e a cada hora, se faltar).
  Substitui as tarefas agendadas (install-tasks.ps1), que um otimizador do PC desativava minutos depois; as tarefas
  antigas "Wekoda - Servidor" e "Wekoda - Backup" são removidas aqui, se existirem.
  Remover: scripts\windows\install-startup.ps1 -Remove
  Ver docs/OPERATIONS.md (ADR-0020 e ADR-0021).
#>
param(
  [string]$Project = (Resolve-Path "$PSScriptRoot\..\..").Path,
  [string]$DataDir = "D:\WekodaData",
  [switch]$Remove
)
$ErrorActionPreference = "Stop"
$lnk = Join-Path ([Environment]::GetFolderPath("Startup")) "Wekoda.lnk"
foreach ($n in "Wekoda - Servidor", "Wekoda - Backup") { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue }
if ($Remove) { Remove-Item $lnk -ErrorAction SilentlyContinue; "Atalho removido: $lnk"; exit 0 }

$node = (Get-Command node -ErrorAction Stop).Source
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = "$env:SystemRoot\System32\conhost.exe"
$s.Arguments = "--headless `"$node`" `"$Project\scripts\windows\start-wekoda.mjs`" --data `"$DataDir`""
$s.WorkingDirectory = $Project
$s.WindowStyle = 7  # minimizado (o conhost --headless já não abre janela)
$s.Description = "Wekoda Learning Lab: servidor local em 127.0.0.1:3000 e backup do dia"
$s.Save()
"Atalho criado: $lnk"
"Para testar agora sem reiniciar: Start-Process `"$lnk`"; depois Invoke-WebRequest http://127.0.0.1:3000/api/health"
