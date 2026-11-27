import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FieldId, Persona } from '../src/lib/personas/schema.ts';
import type { RouterData } from '../src/lib/library/loader.ts';
import { GENERATED_FIELDS, GENERATED_PERSONAS } from '../src/lib/personas/generated.ts';

interface BenchmarkCase {
  question: string;
  expectedFields: FieldId[];
  note: string;
}

export const BENCHMARK_QUESTIONS: BenchmarkCase[] = [
  // Technology & Innovation (3)
  {
    question: 'How does binary information theory measure channel capacity and noise in digital communication?',
    expectedFields: ['technology'],
    note: 'information theory / Shannon',
  },
  {
    question: 'How should engineers design alternating current induction motors and high-voltage power transmission?',
    expectedFields: ['technology'],
    note: 'electrical engineering / Tesla or Faraday',
  },
  {
    question: 'What separates a truly general-purpose programmable analytical engine from a mere calculating machine?',
    expectedFields: ['technology'],
    note: 'computing / Babbage or Lovelace',
  },
  // Startups & Entrepreneurship (3)
  {
    question: 'How should early-stage startup founders talk to users, build an MVP, and avoid running out of runway before a seed round?',
    expectedFields: ['startups'],
    note: 'startup execution / Paul Graham or Sam Altman',
  },
  {
    question: 'How do you scale industrial manufacturing assembly lines while cutting unit cost and raising worker wages?',
    expectedFields: ['startups', 'technology', 'leadership'],
    note: 'industrial entrepreneurship / Henry Ford or Carnegie',
  },
  {
    question: 'How do founders build leveraged wealth through code, media, and specific knowledge without renting out their time?',
    expectedFields: ['startups', 'money'],
    note: 'modern entrepreneurship / Naval or Paul Graham',
  },
  // Money & Investing (3)
  {
    question: 'How do you evaluate an economic moat, margin of safety, and intrinsic value when buying common stocks for the long term?',
    expectedFields: ['money'],
    note: 'value investing / Buffett or Graham',
  },
  {
    question: 'How do credit cycles, investor psychology, and pendulum swings between greed and fear create market risk?',
    expectedFields: ['money', 'psychology'],
    note: 'market cycles / Howard Marks or Morgan Housel',
  },
  {
    question: 'Why does division of labor in free markets allocate capital more efficiently than mercantilist tariffs?',
    expectedFields: ['money', 'politics'],
    note: 'classical economics / Adam Smith or Ricardo',
  },
  // Power (3)
  {
    question: 'Should a new ruler rely on mercenary armies or native troops, and is it safer to be feared than loved?',
    expectedFields: ['power', 'strategy', 'politics'],
    note: 'state power / Machiavelli',
  },
  {
    question: 'How should a minister navigate court intrigue, conceal intentions, and handle rivals in a royal bureaucracy?',
    expectedFields: ['power', 'politics', 'psychology'],
    note: 'court craft / Gracian, Talleyrand, or Kautilya',
  },
  {
    question: 'How does strict legalism, clear rewards, and harsh punishments keep a centralized state strong?',
    expectedFields: ['power', 'politics'],
    note: 'statecraft / Shang Yang or Kautilya',
  },
  // Politics (3)
  {
    question: 'Why must legislative, executive, and judicial powers be separated with checks and balances in a constitutional republic?',
    expectedFields: ['politics'],
    note: 'constitutional design / Madison, Montesquieu, or Hamilton',
  },
  {
    question: 'How do democratic societies guard against the tyranny of the majority while preserving individual liberty?',
    expectedFields: ['politics', 'philosophy'],
    note: 'liberal democracy / Tocqueville or JS Mill',
  },
  {
    question: 'What justifies revolution against a hereditary monarchy, and what are the natural rights of citizens?',
    expectedFields: ['politics', 'philosophy'],
    note: 'natural rights / Locke, Paine, or Jefferson',
  },
  // Psychology & Reading People (3)
  {
    question: 'How do unconscious repression, dream symbolism, and childhood conflicts shape adult neuroses?',
    expectedFields: ['psychology'],
    note: 'psychoanalysis / Freud or Jung',
  },
  {
    question: 'Why do rational individuals lose critical judgment and act impulsively inside an emotional crowd or mass movement?',
    expectedFields: ['psychology', 'power'],
    note: 'crowd psychology / Le Bon or Bernays',
  },
  {
    question: 'How do conditioned reflexes, habit formation, and attention determine everyday human behavior?',
    expectedFields: ['psychology'],
    note: 'experimental psychology / William James or Pavlov',
  },
  // Philosophy & Ethics (3)
  {
    question: 'How can I practice stoic tranquility, accept mortality, and separate what is inside my control from what is outside it?',
    expectedFields: ['philosophy'],
    note: 'Stoicism / Seneca, Aurelius, or Epictetus',
  },
  {
    question: 'How does cultivating moral virtue and practical wisdom lead to eudaimonia and a flourishing life?',
    expectedFields: ['philosophy'],
    note: 'virtue ethics / Aristotle or Plato',
  },
  {
    question: 'What happens to European morality when traditional religious values collapse and master versus slave morality clash?',
    expectedFields: ['philosophy', 'psychology'],
    note: 'genealogy of morals / Nietzsche',
  },
  // Leadership (3)
  {
    question: 'How do you hold a divided cabinet together and preserve national morale during a brutal civil war?',
    expectedFields: ['leadership', 'politics'],
    note: 'wartime leadership / Lincoln or Churchill',
  },
  {
    question: 'How should a commander inspire exhausted citizens to never surrender when facing an existential invasion?',
    expectedFields: ['leadership', 'rhetoric', 'strategy'],
    note: 'crisis command / Churchill or FDR',
  },
  {
    question: 'How do you build durable diplomatic coalitions and maintain balance of power across rival European empires?',
    expectedFields: ['leadership', 'politics', 'power'],
    note: 'diplomatic statesmanship / Bismarck or Metternich',
  },
  // Strategy (3)
  {
    question: 'How does friction, fog of war, and the center of gravity turn simple military plans into chaos on campaign?',
    expectedFields: ['strategy'],
    note: 'military theory / Clausewitz',
  },
  {
    question: 'How can a smaller army win without fighting through deception, speed, terrain, and attacking enemy plans?',
    expectedFields: ['strategy'],
    note: 'indirect strategy / Sun Tzu',
  },
  {
    question: 'Why does sea power, naval chokepoints, and maritime commerce decide global conflicts between empires?',
    expectedFields: ['strategy', 'politics'],
    note: 'maritime strategy / Mahan or Thucydides',
  },
  // Rhetoric (2)
  {
    question: 'How should an orator structure a forensic speech using ethos, pathos, logos, and rhythmic cadence to sway a senate?',
    expectedFields: ['rhetoric'],
    note: 'classical rhetoric / Cicero, Quintilian, or Aristotle',
  },
  {
    question: 'How do you speak persuasively to an audience, win friends without arguing, and overcome stage fright?',
    expectedFields: ['rhetoric', 'psychology'],
    note: 'practical persuasion / Dale Carnegie or Demosthenes',
  },
  // Literature (1)
  {
    question: 'How do tragic flaws, guilt, and psychological torment drive great dramatic characters on stage and in novels?',
    expectedFields: ['literature', 'psychology'],
    note: 'drama & literature / Shakespeare or Dostoevsky',
  },
];

// Uses the exact same scoring algorithm as web/src/lib/router/route.ts
const FIELD_KEYWORDS: Record<FieldId, RegExp> = {
  technology: /\b(technology|invention|machine|electricity|engine|software|computer|patent|engineer|science)\b/i,
  startups: /\b(startup|startups|founder|yc|seed round|venture|runway|product[- ]market|mvp|co-founder|entrepreneur)\b/i,
  money: /\b(invest|investing|stock|moat|dividend|compound|valuation|portfolio|capital|wealth|inflation|market|money)\b/i,
  power: /\b(power|throne|tyrant|coup|leverage|dominance|prince|rival|usurp|faction|authority)\b/i,
  politics: /\b(politics|republic|democracy|constitution|senate|liberty|revolution|treaty|statecraft|parliament|election)\b/i,
  psychology: /\b(psychology|unconscious|dream|crowd|propaganda|persuasion|habit|emotion|anxiety|ego|bias|manipulat)\b/i,
  philosophy: /\b(philosophy|stoic|ethics|virtue|tranquility|mortality|meaning|soul|morality|eudaimonia)\b/i,
  leadership: /\b(leadership|leader|command|morale|general|cabinet|coalition|team|crisis|delegat)\b/i,
  strategy: /\b(strategy|warfare|battle|friction|flank|deception|campaign|military|tactics|art of war)\b/i,
  rhetoric: /\b(rhetoric|speech|oratory|debate|argument|eloquence|persuade|audience|forensic)\b/i,
  literature: /\b(literature|novel|poem|tragedy|drama|theatre|character|narrative|playwright|sonnet)\b/i,
};

function decodeBase64ToInt8(b64: string): Int8Array {
  if (!b64) return new Int8Array(0);
  const buf = Buffer.from(b64, 'base64');
  return new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function dotFloat(a: Float32Array, b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

function top3MeanInt8(q: Float32Array, samples: Int8Array, n: number, dim: number): number {
  if (n <= 0 || samples.length < dim) return 0;
  let m1 = -Infinity;
  let m2 = -Infinity;
  let m3 = -Infinity;
  const count = Math.min(n, Math.floor(samples.length / dim));
  for (let i = 0; i < count; i++) {
    const base = i * dim;
    let dot = 0;
    for (let d = 0; d < dim; d++) dot += samples[base + d] * q[d];
    const sim = dot / 127;
    if (sim > m1) {
      m3 = m2;
      m2 = m1;
      m1 = sim;
    } else if (sim > m2) {
      m3 = m2;
      m2 = sim;
    } else if (sim > m3) {
      m3 = sim;
    }
  }
  const vals = [m1, m2, m3].filter((v) => Number.isFinite(v));
  return vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : 0;
}

function scoreRoute(q: Float32Array, text: string, router: RouterData, available: Persona[]) {
  const dim = router.dim || 384;
  const scored: { persona: Persona; score: number }[] = [];
  for (const persona of available) {
    const entry = router.personas[persona.id];
    if (!entry) continue;
    const profileSim = dotFloat(q, entry.profile);
    const sampleSim = top3MeanInt8(q, decodeBase64ToInt8(entry.samples), entry.n, dim);
    let score = 0.4 * profileSim + 0.6 * sampleSim;
    if (persona.fields.some((f) => FIELD_KEYWORDS[f]?.test(text))) {
      score += 0.02;
    }
    scored.push({ persona, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(__dirname, '../..');
  const routerPath = path.join(repoRoot, 'library', 'router.json');
  if (!fs.existsSync(routerPath)) {
    throw new Error(`Missing ${routerPath}. Run 'python -m pantheon_corpus router' first.`);
  }
  const router = JSON.parse(fs.readFileSync(routerPath, 'utf-8')) as RouterData;
  const available = GENERATED_PERSONAS.filter((p) => Boolean(router.personas[p.id]));

  const questions = BENCHMARK_QUESTIONS.map((b) => b.question);
  const pyCode = [
    'import json, sys',
    'from pantheon_corpus.embed import BgeEmbedder',
    'qs = json.loads(sys.stdin.read())',
    'vecs = BgeEmbedder().encode(qs)',
    'print(json.dumps(vecs.tolist()))',
  ].join('\n');

  const rawOut = execFileSync('python', ['-c', pyCode], {
    input: JSON.stringify(questions),
    encoding: 'utf-8',
    env: { ...process.env, PYTHONPATH: path.join(repoRoot, 'pipeline') },
    maxBuffer: 20 * 1024 * 1024,
  });
  const vecs = JSON.parse(rawOut) as number[][];

  let hits = 0;
  console.log(
    `Evaluating ${BENCHMARK_QUESTIONS.length} questions across ${available.length} routed personas (${GENERATED_FIELDS.length} fields)...\n`,
  );

  for (let i = 0; i < BENCHMARK_QUESTIONS.length; i++) {
    const tc = BENCHMARK_QUESTIONS[i];
    const ranked = scoreRoute(new Float32Array(vecs[i]), tc.question, router, available);
    const top = ranked[0];
    const ok = top.persona.fields.some((f) => tc.expectedFields.includes(f));
    if (ok) hits++;
    const mark = ok ? 'PASS' : 'MISS';
    const runners = ranked
      .slice(0, 3)
      .map((r) => `${r.persona.id}(${r.score.toFixed(3)})`)
      .join(', ');
    console.log(
      `[${mark}] Q${String(i + 1).padStart(2, '0')} (${tc.expectedFields.join('/')}) -> ${top.persona.name} [${top.persona.fields.join(',')}] | top3: ${runners}`,
    );
  }

  console.log(`\nRouting accuracy: ${hits}/${BENCHMARK_QUESTIONS.length}`);
  if (hits < 25) {
    process.exitCode = 1;
  }
}

main();
