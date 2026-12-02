# Operação diária (Fase 8)

Como o Wekoda fica no ar sozinho no PC, como é feito o backup e como recuperar. Decisões: ADR-0020 e ADR-0021.

## Início automático

Instalar uma vez (PowerShell comum, sem administrador), depois de `npm ci` e `npm run build`:

```powershell
cd D:\Projetos\wekoda-learning-lab
powershell -ExecutionPolicy Bypass -File scripts\windows\install-tasks.ps1 -DataDir D:\WekodaData
```

Cria duas tarefas no Agendador do usuário:

| Tarefa | Quando | O que faz |
|---|---|---|
| Wekoda - Servidor | 30 s após o logon | `start-wekoda.mjs`: sobe `next start` em 127.0.0.1:3000 sem janela; espera `/api/health`; reinicia até 5 vezes se cair |
| Wekoda - Backup | 12:30 todo dia, ao ligar se perdeu o horário, e 10 min após o logon | `scripts/backup.ts create` (mesmo que `npm run backup`) |

- Conferir: `Get-ScheduledTask -TaskName "Wekoda*"`; `Invoke-WebRequest http://127.0.0.1:3000/api/health`.
- Logs: `D:\WekodaData\logs\server-AAAA-MM-DD.log` (14 dias) e `backup.log`.
- Parar o servidor: `Stop-ScheduledTask "Wekoda - Servidor"` e encerrar o `node` do Next. Remover tudo: `install-tasks.ps1 -Remove`.

## Atualizar o app

1. `npm run backup` (ou confiar no da manhã, se for do mesmo dia).
2. Parar o servidor (acima). `git pull`; `npm ci`; `npm run db:migrate`; `npm run build`.
3. `Start-ScheduledTask "Wekoda - Servidor"` e conferir `/api/health`.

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
4. `Start-ScheduledTask "Wekoda - Servidor"`. As migrações que faltarem são aplicadas na abertura.

Para voltar a uma versão anterior do código, faça `git checkout` do `appCommit` do manifesto **e** restaure aquele backup (migrações só avançam).
