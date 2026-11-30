/**
 * Valida todo o conteúdo de content/ (schemas + equações). Usado pela skill validate-knowledge.
 * Uso: npm run content:check
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Lesson, Source } from "./schemas";
import { checkEquation } from "./dimensions";

const root = resolve(import.meta.dirname, "../../content");
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

let errors = 0;
for (const file of walk(root).filter((f) => f.endsWith(".json"))) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  const schema = file.includes(`${"sources"}`) ? Source : Lesson;
  const r = schema.safeParse(data);
  if (!r.success) {
    errors++;
    console.error(`✗ ${file}\n  ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  ")}`);
    continue;
  }
  if (schema === Lesson) {
    for (const eq of (r.data as Lesson).equations) {
      const c = checkEquation(eq);
      if (!c.ok) { errors++; console.error(`✗ ${file}\n  ${c.errors.join("\n  ")}`); }
    }
  }
  console.log(`✓ ${file}`);
}
if (errors) process.exit(1);
console.log("conteúdo ok");
