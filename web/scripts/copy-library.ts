import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '../../library');
const dstDir = path.resolve(__dirname, '../library-data');

if (!fs.existsSync(srcDir)) {
  console.error(`Source library directory not found at ${srcDir}`);
  process.exit(1);
}

fs.rmSync(dstDir, { recursive: true, force: true });
fs.cpSync(srcDir, dstDir, { recursive: true });
console.log(`Copied libraries from ${srcDir} to ${dstDir}`);
