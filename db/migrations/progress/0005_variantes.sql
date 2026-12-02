-- Versões alternativas dos exercícios para reavaliação.
-- A tentativa continua gravada no item base (exercise_id): domínio, trava diária e estatísticas não mudam.
-- variant_id diz qual versão foi mostrada e corrigida (NULL = a versão base).

ALTER TABLE attempt ADD COLUMN variant_id TEXT;
