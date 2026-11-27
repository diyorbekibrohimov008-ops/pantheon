import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePersona } from '../src/lib/personas/schema.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const personasDir = path.resolve(__dirname, '../personas');
const files = fs
  .readdirSync(personasDir)
  .filter((f) => f.endsWith('.json') && f !== 'fields.json')
  .sort();

let count = 0;
for (const file of files) {
  const fullPath = path.join(personasDir, file);
  const raw = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
  const p = parsePersona(raw);
  const expectedId = path.basename(file, '.json');
  if (p.id !== expectedId) {
    throw new Error(`${file}: persona.id '${p.id}' does not match filename '${expectedId}'`);
  }
  count++;
}

console.log(`${count} valid`);
