# Operação diária (Fase 8)

Como o Wekoda fica no ar sozinho no PC, como é feito o backup e como recuperar. Decisões: ADR-0020 e ADR-0021.

## Início automático

Instalar uma vez (PowerShell comum, sem administrador), depois de `npm ci` e `npm run build`:

```powershell
cd D:\Projetos\wekoda-learning-lab
powershell -ExecutionPolicy Bypass -File scripts\windows\install-startup.ps1 -DataDir D:\WekodaData
```

Cria o atalho `Wekoda.lnk` na pasta **Inicializar** do usuário (`shell:startup`). Ao fazer logon ele roda, sem janela, `conhost.exe --headless node.exe scripts\windows\start-wekoda.mjs`, que:

- sobe `next start` em 127.0.0.1:3000, espera `/api/health` e reinicia até 5 vezes se cair;
- faz o **backup do dia**: 10 min depois de subir e depois a cada hora, se ainda não houver um `auto-<hoje>` (mesmo que `npm run backup`).

Por que não Tarefas Agendadas: no PC do Paulo um otimizador desativa toda tarefa de terceiros minutos depois de criada (ADR-0020). O instalador remove as tarefas antigas "Wekoda - Servidor" e "Wekoda - Backup", se existirem.

- Testar sem reiniciar: `Start-Process "$([Environment]::GetFolderPath('Startup'))\Wekoda.lnk"`; depois `Invoke-WebRequest http://127.0.0.1:3000/api/health`.
- Conferir se o Windows mantém o atalho ligado: Gerenciador de Tarefas > Aplicativos de inicialização > "Wekoda" **Habilitado**.
- Logs: `D:\WekodaData\logs\server-AAAA-MM-DD.log` (14 dias; inclui as linhas "backup do dia") e `backup.log`.
- Parar o servidor (o iniciador e o `next`):
  ```powershell
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object CommandLine -match 'wekoda-learning-lab' | ForEach-Object { Stop-Process -Id $_.ProcessId }
  ```
- Remover o início automático: `install-startup.ps1 -Remove`.

## Atualizar o app

1. `npm run backup` (ou confiar no do dia).
2. Parar o servidor (acima). `git pull`; `npm ci`; `npm run db:migrate`; `npm run build`.
3. Abrir o atalho de novo (`Start-Process ...\Wekoda.lnk`, acima) e conferir `/api/health`.

## Backups

`npm run backup` grava `D:\WekodaData\backups\auto-AAAA-MM-DD-HHmmss\` (bancos, `config/` com os `.env*` locais, `content/`, `MANIFEST.json`) e **restaura cada backup numa pasta temporária** para conferir sha256, integridade e contagens. Retenção: 7 diários, 4 semanais, 6 mensais; pastas manuais (`pre-*`) ficam para sempre.

- Listar: `npm run backup -- list`
- Repetir o teste de um backup: `npm run backup -- test D:\WekodaData\backups\auto-…`
- Cópia em outro disco: defina `WEKODA_BACKUP_MIRROR` (ex.: `C:\Users\ASUS\WekodaBackups`; os bancos têm poucos MB).

## Recuperar

1. Parar o servidor.
2. `npm run backup -- restore D:\WekodaData\backups\auto-… --confirm`
   Recusa se o servidor estiver respondendo ou se o backup não passar no teste. Antes de trocar, faz um backup de segurança do estado atual e move os bancos atuais para `D:\WekodaData\substituido-…` (nada é apagado).
3. Se precisar, copie `config\.env*` do backup para a pasta do projeto. O `content/` do backup serve para recuperar edições não commitadas; o oficial está no Git.
4. Abrir o atalho `Wekoda.lnk` (ou reiniciar). As migrações que faltarem são aplicadas na abertura.

Para voltar a uma versão anterior do código, faça `git checkout` do `appCommit` do manifesto **e** restaure aquele backup (migrações só avançam).
