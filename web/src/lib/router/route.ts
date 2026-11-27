import type { RouterData } from '../library/loader';
import { getFieldLabel } from '../personas/registry';
import type { FieldId, Persona } from '../personas/schema';

export type { RouterData };

export interface RouteResult {
  personaId: string;
  reason: string;
  scores: { id: string; score: number }[];
}

const STICKINESS_MARGIN = 0.03;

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

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function decodeBase64ToInt8(b64: string): Int8Array {
  if (!b64) return new Int8Array(0);
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int8Array(bytes.buffer);
}

function dotFloat(a: Float32Array, b: number[]): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += a[i] * b[i];
  }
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
    for (let d = 0; d < dim; d++) {
      dot += samples[base + d] * q[d];
    }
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
  if (vals.length === 0) return 0;
  return vals.reduce((acc, v) => acc + v, 0) / vals.length;
}

export interface ScoredPersona {
  persona: Persona;
  score: number;
}

export function scorePersonas(
  q: Float32Array,
  text: string,
  router: RouterData,
  available: Persona[],
): { scored: ScoredPersona[]; hasVec: boolean } {
  const dim = router.dim || 384;
  const hasVec = q.some((v) => v !== 0);
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'when', 'where',
    'which', 'about', 'would', 'should', 'could', 'into', 'your', 'have', 'does',
    'how', 'why', 'who', 'are', 'you', 'can', 'not', 'but', 'all', 'one', 'our',
    'before', 'after', 'under', 'over', 'between', 'make', 'made', 'more', 'most',
  ]);
  const queryTerms = hasVec
    ? []
    : Array.from(
        new Set(
          text
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter((t) => t.length >= 3 && !stopWords.has(t)),
        ),
      );
  const queryTermRes = queryTerms.map((t) => new RegExp(`\\b${escapeRegExp(t)}\\b`, 'i'));

  const scored: ScoredPersona[] = [];

  for (const persona of available) {
    const entry = router.personas[persona.id];
    let score = 0;
    if (hasVec && entry) {
      const profileSim = dotFloat(q, entry.profile);
      const samples = decodeBase64ToInt8(entry.samples);
      const sampleSim = top3MeanInt8(q, samples, entry.n, dim);
      score = 0.4 * profileSim + 0.6 * sampleSim;
    } else if (!hasVec && queryTermRes.length > 0) {
      const hay = `${persona.name} ${persona.essence} ${persona.bio} ${persona.beliefs.join(' ')} ${persona.libraryNote} ${persona.fields.join(' ')}`;
      let hits = 0;
      for (const re of queryTermRes) {
        if (re.test(hay)) hits += 1;
      }
      score = hits / queryTermRes.length;
    }
    const primaryHit = FIELD_KEYWORDS[persona.fields[0]]?.test(text) ?? false;
    const secondaryHit = persona.fields.slice(1).some((f) => FIELD_KEYWORDS[f]?.test(text));
    if (hasVec) {
      if (primaryHit || secondaryHit) score += 0.02;
    } else {
      if (primaryHit) score += 0.25;
      else if (secondaryHit) score += 0.08;
    }
    scored.push({ persona, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return { scored, hasVec };
}

export function routeQuery(
  q: Float32Array,
  text: string,
  router: RouterData,
  current: string | null,
  available: Persona[],
): RouteResult {
  if (available.length === 0) {
    throw new Error('No personas available for routing');
  }

  // 1. Explicit name/alias override (longest aliases checked first)
  const aliasPairs: { persona: Persona; alias: string }[] = [];
  for (const p of available) {
    const names = new Set([p.name, p.shortName, ...p.aliases]);
    for (const a of names) {
      if (a.trim().length >= 2) {
        aliasPairs.push({ persona: p, alias: a.trim() });
      }
    }
  }
  aliasPairs.sort((a, b) => b.alias.length - a.alias.length);

  for (const { persona, alias } of aliasPairs) {
    const re = new RegExp(`\\b${escapeRegExp(alias)}\\b`, 'i');
    if (re.test(text)) {
      return {
        personaId: persona.id,
        reason: `Routed to ${persona.shortName}: named directly`,
        scores: [{ id: persona.id, score: 1 }],
      };
    }
  }

  // 2. Semantic + light field-keyword scoring (with zero-AI lexical fallback when q is all zeros)
  const { scored } = scorePersonas(q, text, router, available);
  let winner = scored[0];

  // 3. Stickiness: keep current speaker if within margin
  if (current) {
    const currentItem = scored.find((s) => s.persona.id === current);
    if (currentItem && currentItem.score >= winner.score - STICKINESS_MARGIN) {
      winner = currentItem;
    }
  }

  const topField = getFieldLabel(winner.persona.fields[0]);
  return {
    personaId: winner.persona.id,
    reason: `Routed to ${winner.persona.shortName}: ${topField}`,
    scores: scored.slice(0, 10).map((s) => ({ id: s.persona.id, score: s.score })),
  };
}
