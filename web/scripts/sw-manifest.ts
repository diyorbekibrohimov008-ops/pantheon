import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '..');
const staticDir = path.join(webDir, '.next', 'static');
const swPath = path.join(webDir, 'public', 'sw.js');

function collectAssets(dir: string, relBase = ''): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...collectAssets(full, rel));
    } else if (/\.(js|css|woff2?)$/i.test(entry.name)) {
      results.push(`/_next/static/${rel}`);
    }
  }
  return results;
}

const staticAssets = collectAssets(staticDir).slice(0, 120);
const precache = ['/', '/library', '/settings', '/offline', ...staticAssets];
const buildTag = `pantheon-shell-${Date.now().toString(36)}`;

let sw = fs.readFileSync(swPath, 'utf-8');
sw = sw.replace(
  /const SHELL_CACHE = 'pantheon-shell-[^']+';/,
  `const SHELL_CACHE = '${buildTag}';`,
);
sw = sw.replace(
  /const PRECACHE_URLS = \/\* __PRECACHE_URLS__ \*\/ \[[\s\S]*?\];/,
  `const PRECACHE_URLS = /* __PRECACHE_URLS__ */ ${JSON.stringify(precache)};`,
);
fs.writeFileSync(swPath, sw, 'utf-8');
console.log(`Updated public/sw.js (${buildTag}) with ${precache.length} precache entries.`);
