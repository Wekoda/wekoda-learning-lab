-- knowledge.db, migração 0002: rastreabilidade das execuções, páginas de PDF, cache de transcrições e duplicidade.
-- Ver docs/INGESTION.md ("Rastreabilidade", "PDFs acadêmicos", "Transcrição configurável").

-- 1. ingestion_run reconstruída: falhas sem fonte (ex.: ficha inválida no register-all) também são registradas,
--    com a etapa em que falharam; cada execução guarda a licença e a atribuição da fonte naquele momento e a
--    configuração usada (modelo/device/compute type). Nenhuma outra tabela referencia ingestion_run até aqui.
CREATE TABLE ingestion_run_new (
  id            INTEGER PRIMARY KEY,
  source_id     TEXT REFERENCES source(id) ON DELETE CASCADE,  -- NULL só quando a fonte não chegou a existir
  adapter       TEXT NOT NULL,
  tool_version  TEXT,
  status        TEXT NOT NULL CHECK (status IN ('running','ok','partial','failed','skipped')),
  stage         TEXT,                                -- etapa: register, precheck, download, extract, transcribe, parse, store
  message       TEXT,
  input_ref     TEXT,                                -- arquivo, URL do feed + guid, etc. (sem credenciais)
  content_sha256 TEXT,                               -- sha256 do arquivo de entrada, quando há arquivo
  license       TEXT,                                -- cópia da licença da fonte no momento da execução
  attribution   TEXT,                                -- "Título — Autor (URL)" no momento da execução
  model         TEXT,                                -- só transcrição: ex. 'small', 'large-v3'
  device        TEXT,                                -- ex. 'cpu'
  compute_type  TEXT,                                -- ex. 'int8'
  meta_json     TEXT,                                -- ex. metadados do pdfinfo, páginas sem texto
  started_at    TEXT NOT NULL,
  finished_at   TEXT
);
INSERT INTO ingestion_run_new(id, source_id, adapter, tool_version, status, message, started_at, finished_at)
  SELECT id, source_id, adapter, tool_version, status, message, started_at, finished_at FROM ingestion_run;
DROP TABLE ingestion_run;
ALTER TABLE ingestion_run_new RENAME TO ingestion_run;
CREATE INDEX ingestion_run_source ON ingestion_run(source_id, status);

-- 2. Cada segmento aponta para a execução que o gravou (e, por ela, para licença/atribuição/configuração).
ALTER TABLE segment ADD COLUMN run_id INTEGER REFERENCES ingestion_run(id) ON DELETE SET NULL;

-- 3. Estado de cada página de um PDF ingerido.
--    'needs_ocr': sem camada de texto e com imagem (ou sem como saber); OCR não é feito automaticamente.
--    'blank': sem texto e sem imagem.
CREATE TABLE document_page (
  source_id   TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  provenance  TEXT NOT NULL,
  page        INTEGER NOT NULL CHECK (page >= 1),      -- índice físico no PDF (1 = primeira página do arquivo)
  label       TEXT,                                    -- número impresso, quando conhecido (ex.: 'xii', '37')
  status      TEXT NOT NULL CHECK (status IN ('text','needs_ocr','blank')),
  chars       INTEGER NOT NULL,
  extractor   TEXT NOT NULL,                           -- 'pdftotext' | 'pymupdf'
  PRIMARY KEY (source_id, provenance, page)
);

-- 4. Transcrições geradas (ASR), para não processar de novo o mesmo arquivo com o mesmo modelo.
--    Chave de cache: sha256 do arquivo + modelo + idioma + trecho (início/fim em segundos, '' = inteiro).
--    Transcrição gerada é SEMPRE 'asr', qualquer que seja o modelo (inclusive large-v3): nunca conta como validada.
CREATE TABLE transcription (
  id            INTEGER PRIMARY KEY,
  source_id     TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  provenance    TEXT NOT NULL,                         -- proveniência dos segmentos gravados
  run_id        INTEGER REFERENCES ingestion_run(id) ON DELETE SET NULL,
  media_sha256  TEXT NOT NULL,
  media_bytes   INTEGER,
  model         TEXT NOT NULL,
  language      TEXT NOT NULL,
  clip_start    TEXT NOT NULL DEFAULT '',
  clip_end      TEXT NOT NULL DEFAULT '',
  device        TEXT,
  compute_type  TEXT,
  engine        TEXT NOT NULL,                         -- ex.: 'watch-local:whisperx'
  kind          TEXT NOT NULL DEFAULT 'asr' CHECK (kind = 'asr'),
  segments      INTEGER NOT NULL,
  wall_s        REAL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (media_sha256, model, language, clip_start, clip_end, source_id)
);
CREATE INDEX transcription_media ON transcription(media_sha256, model, language, clip_start, clip_end);

-- 5. Itens já ingeridos (documento, legenda, episódio), por chave estável de conteúdo, para não gravar duas vezes.
--    item_key: 'sha256:<hex>' para arquivos; 'rss:<sha1 do feed>:<sha1 do guid>' para episódios de podcast.
--    variant: o que foi feito com o item (ex.: 'document', 'official-transcript', 'asr:small:de').
CREATE TABLE ingested_item (
  id          INTEGER PRIMARY KEY,
  item_key    TEXT NOT NULL,
  variant     TEXT NOT NULL DEFAULT '',
  source_id   TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  provenance  TEXT NOT NULL,
  adapter     TEXT NOT NULL,
  input_ref   TEXT,
  run_id      INTEGER REFERENCES ingestion_run(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (item_key, variant)
);
