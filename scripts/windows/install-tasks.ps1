<#
  Registra (ou atualiza) as tarefas agendadas do Wekoda para o usuário atual. Não precisa de administrador.
    - "Wekoda - Servidor": ao fazer logon (30 s depois), sobe o app em 127.0.0.1:3000 sem janela.
    - "Wekoda - Backup": todo dia às 12:30 e, se o PC estava desligado, assim que ligar; também 10 min após o logon.
  Remover: scripts\windows\install-tasks.ps1 -Remove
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
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$common = @{ AllowStartIfOnBatteries = $true; DontStopIfGoingOnBatteries = $true; StartWhenAvailable = $true; MultipleInstances = "IgnoreNew" }

$a1 = New-ScheduledTaskAction -Execute $ps -WorkingDirectory $Project `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Project\scripts\windows\start-wekoda.ps1`" -DataDir `"$DataDir`""
$t1 = New-ScheduledTaskTrigger -AtLogOn -User $user; $t1.Delay = "PT30S"
$s1 = New-ScheduledTaskSettingsSet @common -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $names[0] -Action $a1 -Trigger $t1 -Principal $principal -Settings $s1 -Force `
  -Description "Wekoda Learning Lab: servidor local em 127.0.0.1:3000 (scripts\windows\start-wekoda.ps1)" | Out-Null

$a2 = New-ScheduledTaskAction -Execute $ps -WorkingDirectory $Project `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Project\scripts\windows\backup-wekoda.ps1`" -DataDir `"$DataDir`""
$t2a = New-ScheduledTaskTrigger -Daily -At "12:30"
$t2b = New-ScheduledTaskTrigger -AtLogOn -User $user; $t2b.Delay = "PT10M"
$s2 = New-ScheduledTaskSettingsSet @common -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName $names[1] -Action $a2 -Trigger @($t2a, $t2b) -Principal $principal -Settings $s2 -Force `
  -Description "Wekoda Learning Lab: backup versionado com teste de restauração (scripts\windows\backup-wekoda.ps1)" | Out-Null

Get-ScheduledTask -TaskName $names | Select-Object TaskName, State | Format-Table -AutoSize
