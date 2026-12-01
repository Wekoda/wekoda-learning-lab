/**
 * Valida todo o conteúdo de content/ (schemas, equações e referências cruzadas).
 * Uso: npm run content:check
 */
import { loadCatalog } from "./load";

const { catalog, errors, files } = loadCatalog();
for (const e of errors) console.error(`✗ ${e}`);
console.log(`${files.length} arquivos: ${catalog.tracks.length} trilhas, ${catalog.lessons.length} lições, ${catalog.sources.length} fontes`);
if (errors.length) process.exit(1);
console.log("conteúdo ok");
