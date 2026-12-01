---
name: validate-knowledge
description: Confere se o conteúdo do Wekoda está sustentado por fontes com direitos verificados e evidência real no knowledge.db. Use antes de mudar uma lição para in_review ou validated.
---

# validate-knowledge

1. `npm run content:check` (schemas, equações, referências cruzadas).
2. `cd tools/ingest; uv run python -m wekoda_ingest check` (com `WEKODA_DATA_DIR` definido). Ele falha se:
   - lição `in_review`/`validated` cita fonte sem `rightsCheckedAt`;
   - lição `validated` cita fonte que não está `validated`;
   - há citação (`quote`) de fonte link-only, citação com mais de 2 frases, ou citação que não aparece na evidência;
   - um tempo `startS` passa da duração da fonte ou não tem segmento que o cubra.
   Sem o banco: `uv run python -m wekoda_ingest check --no-db` (só o que está no Git).
3. Avisos ("ainda sem evidência", `injection_flag`) não bloqueiam, mas precisam de resposta antes de `validated`.
4. Peça a revisão independente (reviewer-agent) e registre o resultado em `docs/VALIDATION.md`.
5. `validated` só com aprovação do Paulo (CLAUDE.md, regra 7).
