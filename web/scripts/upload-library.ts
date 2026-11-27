import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { put } from '@vercel/blob';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(__dirname, '../../library');
const prefix = process.env.LIBRARY_BLOB_PREFIX || 'pantheon-library';

if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.error('Missing BLOB_READ_WRITE_TOKEN environment variable.');
  process.exit(1);
}

function walkFiles(dir: string, relBase = ''): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, rel));
    } else if (entry.name !== 'REPORT.md') {
      out.push(rel);
    }
  }
  return out;
}

const files = walkFiles(libDir);
console.log(`Uploading ${files.length} library files to Vercel Blob under '${prefix}/'…`);

let sampleUrl = '';
for (let i = 0; i < files.length; i++) {
  const rel = files[i];
  const full = path.join(libDir, rel);
  const body = fs.readFileSync(full);
  const blob = await put(`${prefix}/${rel}`, body, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
  });
  if (!sampleUrl) sampleUrl = blob.url;
  if ((i + 1) % 25 === 0 || i + 1 === files.length) {
    console.log(`  uploaded ${i + 1}/${files.length}`);
  }
}

if (sampleUrl) {
  const baseUrl = sampleUrl.split(`/${prefix}/`)[0];
  console.log(`\nDone. Set LIBRARY_SOURCE=blob, LIBRARY_BLOB_PREFIX=${prefix}, LIBRARY_BLOB_BASE_URL=${baseUrl}`);
}
