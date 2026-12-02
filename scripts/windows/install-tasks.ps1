<#
  Registra (ou atualiza) as tarefas agendadas do Wekoda para o usuário atual. Não precisa de administrador.
    - "Wekoda - Servidor": ao fazer logon (30 s depois), sobe o app em 127.0.0.1:3000 (scripts\windows\start-wekoda.mjs).
    - "Wekoda - Backup": todo dia às 12:30 e, se o PC estava desligado, assim que ligar; também 10 min após o logon.
  As tarefas chamam o node.exe diretamente, dentro de "conhost.exe --headless" (sem janela), sem PowerShell oculto
  nem -ExecutionPolicy Bypass: esse formato era desativado pelo Windows/antivírus minutos depois do registro.
  Remover: scripts\windows\install-tasks.ps1 -Remove
  Conferir depois de 2 minutos: Get-ScheduledTask "Wekoda*" | Select TaskName, State
  Ver docs/OPERATIONS.md (ADR-0020 e ADR-0021).
#>
param(
  [string]$Project = (Resolve-Path "$PSScriptRoot\..\..").Path,
  [string]$DataDir = "D:\WekodaData",
  [switch]$Remove
)
$ErrorActionPreference = "Stop"
$names = "Wekoda - Servidor", "Wekoda - Backup"
if ($Remove) {
  foreach ($n in $names) { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue }
  "Tarefas removidas."; exit 0
}
$user = "$env:USERDOMAIN\$env:USERNAME"
$node = (Get-Command node -ErrorAction Stop).Source
$conhost = "$env:SystemRoot\System32\conhost.exe"
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$common = @{ AllowStartIfOnBatteries = $true; DontStopIfGoingOnBatteries = $true; StartWhenAvailable = $true; MultipleInstances = "IgnoreNew" }

$a1 = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $Project `
  -Argument "--headless `"$node`" `"$Project\scripts\windows\start-wekoda.mjs`" --data `"$DataDir`""
$t1 = New-ScheduledTaskTrigger -AtLogOn -User $user; $t1.Delay = "PT30S"
$s1 = New-ScheduledTaskSettingsSet @common -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $names[0] -Action $a1 -Trigger $t1 -Principal $principal -Settings $s1 -Force `
  -Description "Wekoda Learning Lab: servidor local em 127.0.0.1:3000 (scripts\windows\start-wekoda.mjs)" | Out-Null

$a2 = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $Project `
  -Argument "--headless `"$node`" `"$Project\node_modules\tsx\dist\cli.mjs`" `"$Project\scripts\backup.ts`" create --data `"$DataDir`""
$t2a = New-ScheduledTaskTrigger -Daily -At "12:30"
$t2b = New-ScheduledTaskTrigger -AtLogOn -User $user; $t2b.Delay = "PT10M"
$s2 = New-ScheduledTaskSettingsSet @common -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName $names[1] -Action $a2 -Trigger @($t2a, $t2b) -Principal $principal -Settings $s2 -Force `
  -Description "Wekoda Learning Lab: backup versionado com teste de restauração (scripts\backup.ts)" | Out-Null

Get-ScheduledTask -TaskName $names | Select-Object TaskName, State | Format-Table -AutoSize
