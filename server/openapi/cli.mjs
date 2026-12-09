import { readFile, writeFile } from 'node:fs/promises';
import { generateDocument } from './document.mjs';
import { validateDocument } from './validate.mjs';

const file = new URL('../../docs/api/openapi.json', import.meta.url);
const mode = process.argv[2];
if (!['generate', 'check'].includes(mode)) throw new Error('Use openapi:generate or openapi:check.');
const document = await generateDocument();
const operationCount = validateDocument(document);
const json = `${JSON.stringify(document, null, 2)}\n`;
if (mode === 'generate') await writeFile(file, json);
else {
  const committed = (await readFile(file, 'utf8')).replaceAll('\r\n', '\n');
  validateDocument(JSON.parse(committed));
  if (committed !== json) throw new Error('docs/api/openapi.json is stale. Run npm run openapi:generate.');
}
console.log(`${mode === 'generate' ? 'Generated' : 'Verified'} OpenAPI 3.1 for ${operationCount} mounted operations.`);
