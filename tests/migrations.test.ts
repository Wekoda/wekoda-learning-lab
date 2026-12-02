import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../src/db/migrate";

describe("knowledge.db", () => {
  it("aplica migrações uma única vez", () => {
    const db = new DatabaseSync(":memory:");
    expect(migrate(db, "knowledge")).toEqual([
      "0001_init.sql", "0002_pdf_transcricao.sql", "0003_ingestao_permitida.sql", "0004_perfis_asr.sql",
    ]);
    expect(migrate(db, "knowledge")).toEqual([]);
  });

  it("indexa segmentos para busca (FTS5, sem acento)", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db, "knowledge");
    db.prepare(
      "INSERT INTO source(id,url,title,platform,language,discipline,retrieved_at) VALUES (?,?,?,?,?,?,?)",
    ).run("s1", "https://example.org/v", "Vídeo", "youtube", "de", "german", "2026-11-30");
    db.prepare("INSERT INTO segment(source_id,kind,start_s,end_s,text,provenance) VALUES (?,?,?,?,?,?)")
      .run("s1", "caption", 12.5, 15, "Ich heiße Nico und ich möchte Deutsch lernen.", "youtube-captions:de");
    const hit = db.prepare(
      "SELECT s.start_s FROM segment_fts f JOIN segment s ON s.id=f.rowid WHERE segment_fts MATCH ?",
    ).all("mochte");
    expect(hit).toEqual([{ start_s: 12.5 }]);
  });

  it("rejeita modo de uso inválido", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db, "knowledge");
    expect(() =>
      db.prepare(
        "INSERT INTO source(id,url,title,platform,language,discipline,usage_mode,retrieved_at) VALUES (?,?,?,?,?,?,?,?)",
      ).run("s2", "https://e.org", "t", "youtube", "de", "german", "download", "2026-11-30"),
    ).toThrow();
  });
});

describe("progress.db", () => {
  it("aplica migrações e separa exposição de tentativa", () => {
    const db = new DatabaseSync(":memory:");
    expect(migrate(db, "progress")).toEqual(["0001_init.sql", "0002_cards_mvp.sql", "0003_motor.sql", "0004_idempotencia.sql", "0005_variantes.sql"]);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[])
      .map((t) => t.name);
    expect(tables).toEqual(expect.arrayContaining(["lesson_view", "attempt", "card_state", "review_log", "concept_mastery"]));
  });

  it("rejeita nota FSRS fora de 1..4", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db, "progress");
    expect(() =>
      db.prepare("INSERT INTO review_log(card_id,rating,state_before,elapsed_days,reviewed_at) VALUES (?,?,?,?,?)")
        .run("c1", 5, 0, 0, "2026-11-30"),
    ).toThrow();
  });
});
