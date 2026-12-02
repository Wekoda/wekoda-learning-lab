-- Fase 7 (condições do Paulo na ADR-0015): proteção contra respostas e registros duplicados.
-- Cada Server Action que grava recebe uma chave de idempotência gerada no navegador (UUID por envio).
-- A chave é gravada na MESMA transação da gravação; repetir a chave devolve o resultado guardado sem gravar de novo.

CREATE TABLE action_receipt (
  key          TEXT PRIMARY KEY CHECK (length(key) = 36),   -- UUID (crypto.randomUUID ou equivalente)
  action       TEXT NOT NULL,                               -- nome da Server Action (submitAttempt, rateCard...)
  subject      TEXT NOT NULL,                               -- alvo (exercício, cartão, lição, lema): a mesma chave não vale para outro alvo
  created_at   TEXT NOT NULL,
  result_json  TEXT NOT NULL                                -- o que a ação devolveu (JSON)
);
CREATE INDEX action_receipt_created ON action_receipt(created_at);
