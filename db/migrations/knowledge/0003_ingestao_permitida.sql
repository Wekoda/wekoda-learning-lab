-- knowledge.db, migração 0003: ingestão permitida é decisão explícita da ficha, separada do modo de uso no conteúdo.
-- Ver docs/INGESTION.md ("Quem pode gravar evidência").

-- 1. `usage_mode` diz o que o CONTEÚDO publicado faz com a fonte (embed/quote/link-only). `ingest` diz se o texto
--    ou o áudio da fonte pode ser gravado no knowledge.db para curadoria local. Padrão seguro: 'forbidden'.
--    Ex.: Coffee Break German é link-only no conteúdo, mas o áudio do feed oficial pode ser transcrito localmente
--    ('allowed'); o OpenStax é 'forbidden' (o livro pede que o texto não alimente IA).
--    Fichas já registradas ficam 'forbidden' até rodar `register-all` de novo.
ALTER TABLE source ADD COLUMN ingest TEXT NOT NULL DEFAULT 'forbidden' CHECK (ingest IN ('allowed','forbidden'));

-- 2. Transcrição publicada no feed (podcast:transcript): só conta como legenda do autor ('caption') se a ficha
--    declarar 'official'. NULL ou 'unverified' = origem não verificada, gravada como 'asr'.
ALTER TABLE source ADD COLUMN feed_transcript TEXT CHECK (feed_transcript IS NULL OR feed_transcript IN ('official','unverified'));
