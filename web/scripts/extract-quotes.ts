import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { GENERATED_PERSONAS } from '../src/lib/personas/generated.ts';
import { CURATED_QUOTES, type PersonaQuote } from '../src/lib/personas/quotes.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '..');
const libDir = path.join(webDir, 'library-data');
const outFile = path.join(libDir, 'quotes-pool.json');

const BAD_START_RE =
  /^(He|She|They|Him|Her|Them|His|Hers|Their|It|Its|This|That|These|Those|Such|And|But|For|Or|Nor|Yet|So|Then|Thus|Hence|Therefore|However|Moreover|Furthermore|Nevertheless|Meanwhile|Again|Also|Now|Here|There|Where|When|While|Although|Though|Because|Since|After|Before|Still|Indeed|Perhaps|Surely|Yes|No|Oh|Ah|Well|Wait|Why|What|Who|Which|As|In|At|On|Of|By|From|To|With|Under|Near|Over|Into|Upon|During|Within|Without|My|Our|Your|Chapter|Section|Book|Part|Letter|Volume|Note|See|Compare|Dear|Sir|Madam|Friend|Gentlemen|Ladies|Mr|Mrs|Ms|Dr|St|Lord|King|Queen|Duke|Prince)\b/;

const PAST_NARRATIVE_RE =
  /\b(was|were|had|did|said|went|came|took|brought|gave|fell|sat|stood|walked|looked|replied|answered|asked|cried|shed|left|arrived|returned|wrote|told|heard|saw|felt|knew|thought|found|sent|called|died|killed|married|born|visited|entered|opened|closed|turned|held|carried|placed|met|spoke|began|became|seemed|appeared|remained|continued|passed)\b/i;

const FIRST_PERSON_RE = /\b(I|me|my|mine|myself)\b/;

const META_RE =
  /\b(footnote|translator|translation|edition|copyright|gutenberg|chapter|appendix|preface|ibid|supra|infra|volume|paragraph|illustration|table|figure|index|printed|published|manuscript|page|pages|author|reader|essay|book|letter|treatise|section|above|below|foregoing|following|aforesaid|written|mentioned|quoted|cited|example|instance|etc|fuch|reafons|fufficient|fufpicion|charader|theoiy|dirhem|dirhems|dirham|dirhams|moiety|remainder|subtract|multiplied|divided by|square root)\b/i;

const OCR_NOISE_RE = /[a-z]-\s+[a-z]|\b(?:fuch|fuf[a-z]+|fuffic[a-z]+|reafon[a-z]*|felf|fome|fhall|fhould|fay|feem[a-z]*|ftrong[a-z]*|ftate[a-z]*|fubject[a-z]*)\b/i;

const FORBIDDEN_CHARS_RE = /[\d\[\]{}()<>/_*#@|\\=~^"'“”‘’`•†‡§¶]/;
const ALL_CAPS_WORD_RE = /\b[A-Z]{2,}\b/;

const ALLOWED_PROPER_MID = new Set([
  'Nature', 'Fortune', 'Truth', 'Reason', 'Time', 'History', 'State',
  'War', 'Peace', 'Law', 'Virtue', 'Wisdom', 'Liberty', 'Justice',
  'Providence', 'Fate', 'God', 'Heaven', 'Science', 'Art', 'Power',
]);

const APHORISM_KEYWORDS = [
  'must', 'never', 'always', 'truth', 'power', 'mind', 'wise', 'wisdom',
  'courage', 'fear', 'time', 'life', 'work', 'nature', 'reason', 'virtue',
  'fortune', 'great', 'strength', 'money', 'wealth', 'freedom', 'action',
  'knowledge', 'habit', 'character', 'world', 'trust', 'success', 'failure',
  'think', 'learn', 'judge', 'choose', 'build', 'cannot', 'should', 'better',
  'best', 'greatest', 'nothing', 'everything', 'silence', 'patience', 'honor',
  'honour', 'war', 'peace', 'state', 'law', 'art', 'science', 'idea', 'ideas',
  'human', 'heart', 'soul', 'hope', 'desire', 'value', 'price', 'risk', 'rule',
  'order', 'change', 'focus', 'effort', 'skill', 'error', 'mistake', 'doubt',
  'certain', 'ambition', 'discipline', 'liberty', 'justice', 'prudence',
  'experience', 'destiny', 'opinion', 'speech', 'people', 'men', 'man',
  'friend', 'enemy', 'victory', 'defeat', 'leader', 'capital', 'market',
  'invention', 'imagination', 'memory', 'attention', 'self', 'weak', 'strong',
  'fool', 'fools', 'master', 'serve', 'free', 'duty', 'right', 'wrong',
  'good', 'evil', 'happiness', 'pleasure', 'pain', 'anger', 'pride', 'envy',
  'counsel', 'realm', 'kingdom', 'mercy', 'humility', 'tongue', 'intellect',
  'craft', 'generosity', 'harmony', 'modesty', 'truthfulness', 'observation',
  'measure', 'sword', 'king', 'ruler', 'sovereign', 'empire', 'proverb',
  'heaven', 'earth', 'stars', 'light', 'darkness', 'spirit', 'remedy',
];

const KEYWORD_SET = new Set(APHORISM_KEYWORDS);

function hasDisallowedMidCapital(sentence: string): boolean {
  const words = sentence.split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    const clean = words[i].replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
    if (!clean) continue;
    if (/^[A-Z]/.test(clean) && !ALLOWED_PROPER_MID.has(clean)) {
      return true;
    }
  }
  return false;
}

function scoreSentence(s: string): number {
  const words = s.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length < 7 || words.length > 22) return -1;

  let score = 0;
  for (const w of words) {
    if (KEYWORD_SET.has(w)) score += 2;
  }
  if (s.length >= 50 && s.length <= 108) score += 3;
  if (s.endsWith('.')) score += 1;
  const commas = (s.match(/,/g) ?? []).length;
  if (commas > 2) score -= commas * 2;
  if (/\b(thee|thou|thy|thine|hath|doth|whilst|wherefore|heretofore|unto)\b/i.test(s)) {
    score -= 3;
  }
  // Reward timeless present/universal verbs
  if (/\b(is|are|makes|brings|requires|depends|reveals|grows|lasts|destroys|creates|builds|teaches|cannot|never|always|must)\b/i.test(s)) {
    score += 2;
  }
  return score;
}

function cleanSentence(raw: string): string {
  return raw
    .replace(/--+/g, '—')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

function extractFromChunks(chunks: { t?: string }[], maxPerPersona: number): string[] {
  const scored: { text: string; score: number }[] = [];
  const seenNorm = new Set<string>();

  for (const ch of chunks) {
    const body = ch.t;
    if (!body || typeof body !== 'string') continue;

    const paras = body.split(/\n{2,}/);
    for (const para of paras) {
      const flat = para.replace(/\s+/g, ' ').trim();
      if (flat.length < 48) continue;

      const parts = flat.split(/(?<=[.!?])\s+(?=[A-Z])/);
      for (const part of parts) {
        const s = cleanSentence(part);
        if (s.length < 44 || s.length > 122) continue;
        if (!/^[A-Z][a-z]/.test(s)) continue;
        if (!/[.!?]$/.test(s)) continue;
        if (FORBIDDEN_CHARS_RE.test(s)) continue;
        if (ALL_CAPS_WORD_RE.test(s)) continue;
        if (BAD_START_RE.test(s)) continue;
        if (PAST_NARRATIVE_RE.test(s)) continue;
        if (FIRST_PERSON_RE.test(s)) continue;
        if (META_RE.test(s)) continue;
        if (OCR_NOISE_RE.test(s)) continue;
        if (hasDisallowedMidCapital(s)) continue;
        if (/\b(Mr|Mrs|Dr|St|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec)\./.test(s)) continue;

        const norm = s.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
        if (seenNorm.has(norm)) continue;

        const sc = scoreSentence(s);
        if (sc < 6) continue;

        seenNorm.add(norm);
        scored.push({ text: s, score: sc });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const picked: string[] = [];
  const prefixCounts = new Map<string, number>();

  for (const item of scored) {
    const prefix = item.text.split(' ').slice(0, 2).join(' ').toLowerCase();
    const count = prefixCounts.get(prefix) ?? 0;
    if (count >= 2) continue;
    prefixCounts.set(prefix, count + 1);
    picked.push(item.text);
    if (picked.length >= maxPerPersona) break;
  }

  return picked;
}

const personaById = new Map(GENERATED_PERSONAS.map((p) => [p.id, p]));
const pool: PersonaQuote[] = [];
const dedupe = new Set<string>();

function addQuote(q: PersonaQuote) {
  const key = `${q.personaId}::${q.text.toLowerCase().replace(/[^a-z]+/g, ' ').trim()}`;
  if (dedupe.has(key)) return;
  dedupe.add(key);
  pool.push(q);
}

for (const q of CURATED_QUOTES) {
  addQuote(q);
}

let corporaCount = 0;
let extractedTotal = 0;

for (const persona of GENERATED_PERSONAS) {
  const chunkPath = path.join(libDir, persona.id, 'chunks.json.gz');
  if (!fs.existsSync(chunkPath)) continue;
  corporaCount++;
  try {
    const raw = zlib.gunzipSync(fs.readFileSync(chunkPath));
    const chunks = JSON.parse(raw.toString('utf8')) as { t?: string }[];
    const lines = extractFromChunks(chunks, 36);
    for (const line of lines) {
      addQuote({
        personaId: persona.id,
        author: persona.name,
        text: line,
      });
      extractedTotal++;
    }
  } catch (err) {
    console.warn(`Skipped ${persona.id}:`, err instanceof Error ? err.message : String(err));
  }
}

fs.writeFileSync(outFile, JSON.stringify(pool), 'utf8');
const coveredPersonas = new Set(pool.map((q) => q.personaId)).size;
console.log(
  `Built ${outFile}: ${pool.length} total quotes across ${coveredPersonas}/${personaById.size} personas (${corporaCount} corpora scanned, ${extractedTotal} extracted primary-source lines, ${(fs.statSync(outFile).size / 1024).toFixed(1)} KB).`,
);

console.log('\n--- Random Sample (25) ---');
for (let i = 0; i < 25; i++) {
  const sample = pool[Math.floor(Math.random() * pool.length)];
  console.log(`"${sample.text}" — ${sample.author}`);
}
