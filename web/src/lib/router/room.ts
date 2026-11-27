import type { RouterData } from '../library/loader';
import { getFieldLabel } from '../personas/registry';
import type { Persona } from '../personas/schema';
import { scorePersonas } from './route';

export interface RoomPanelOptions {
  minSeats?: number;
  maxAutoSeats?: number;
}

export interface RoomPanelResult {
  personaIds: string[];
  reasons: Record<string, string>;
  fieldLabel?: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectCandidateAliases(pool: Persona[]): { persona: Persona; alias: string }[] {
  const pairs: { persona: Persona; alias: string }[] = [];
  for (const p of pool) {
    const names = new Set([p.name, p.shortName, p.id, ...p.aliases]);
    for (const a of names) {
      const trimmed = a.trim();
      if (trimmed.length >= 2) {
        pairs.push({ persona: p, alias: trimmed });
      }
    }
  }
  pairs.sort((a, b) => b.alias.length - a.alias.length);
  return pairs;
}

/**
 * Selects a dynamic panel of the best minds for a Discussion Room question
 * without an artificial 3-person ceiling.
 */
export function selectRoomPanel(
  q: Float32Array,
  text: string,
  router: RouterData,
  available: Persona[],
  opts?: RoomPanelOptions,
): RoomPanelResult {
  if (available.length === 0) {
    throw new Error('No personas available for discussion room');
  }

  const minSeats = Math.min(opts?.minSeats ?? 3, available.length);
  const maxAutoSeats = Math.min(opts?.maxAutoSeats ?? 8, available.length);

  const selectedIds: string[] = [];
  const seen = new Set<string>();
  const reasons: Record<string, string> = {};

  // 1. Anchor any explicitly named thinkers first (preserving text mention order)
  const aliasPairs = collectCandidateAliases(available);
  const namedHits: { idx: number; persona: Persona }[] = [];
  const seenNamed = new Set<string>();
  for (const { persona, alias } of aliasPairs) {
    if (seenNamed.has(persona.id)) continue;
    const re = new RegExp(`\\b${escapeRegExp(alias)}\\b`, 'i');
    const match = re.exec(text);
    if (match) {
      seenNamed.add(persona.id);
      namedHits.push({ idx: match.index, persona });
    }
  }
  namedHits.sort((a, b) => a.idx - b.idx);
  for (const { persona } of namedHits) {
    if (selectedIds.length >= maxAutoSeats) break;
    selectedIds.push(persona.id);
    seen.add(persona.id);
    reasons[persona.id] = `Named directly in prompt`;
  }

  // 2. Score all available personas via the exact unbiased semantic/lexical scorer
  const { scored, hasVec } = scorePersonas(q, text, router, available);
  const bestScore = scored[0]?.score ?? 0;
  const topField = scored[0]?.persona.fields[0];

  // 3. Dynamically gather every thinker clearing the "best in the field" relevance bar
  for (const { persona, score } of scored) {
    if (selectedIds.length >= maxAutoSeats) break;
    if (seen.has(persona.id)) continue;

    let qualifies = false;
    if (hasVec) {
      const sameTopField = Boolean(topField && persona.fields.includes(topField));
      const tightBand = score >= bestScore - 0.065 && score >= 0.42;
      const fieldBand = sameTopField && score >= bestScore - 0.085 && score >= 0.40;
      qualifies = tightBand || fieldBand;
    } else {
      qualifies = bestScore > 0 && score >= Math.max(0.25, bestScore * 0.65);
    }

    if (qualifies) {
      selectedIds.push(persona.id);
      seen.add(persona.id);
      reasons[persona.id] = `Top match · ${getFieldLabel(persona.fields[0])}`;
    }
  }

  // 4. Guarantee at least minSeats so even broad/ambiguous prompts form a real roundtable
  for (const { persona } of scored) {
    if (selectedIds.length >= minSeats) break;
    if (seen.has(persona.id)) continue;
    selectedIds.push(persona.id);
    seen.add(persona.id);
    reasons[persona.id] = `Selected for table · ${getFieldLabel(persona.fields[0])}`;
  }

  return {
    personaIds: selectedIds,
    reasons,
    fieldLabel: topField ? getFieldLabel(topField) : undefined,
  };
}

/**
 * Parses explicit `@Name` / `@ShortName` / `@id` mentions in a room message.
 * Seated thinkers match first; unseated matches are returned in `newlyInvited`
 * so the room automatically seats them and lets them reply right away.
 */
export function parseAddressedParticipants(
  text: string,
  seated: Persona[],
  allAvailable: Persona[],
): { addressed: Persona[]; newlyInvited: Persona[] } {
  if (!text.includes('@')) {
    return { addressed: [], newlyInvited: [] };
  }

  const seatedIds = new Set(seated.map((p) => p.id));
  const combinedMap = new Map<string, Persona>();
  for (const p of seated) combinedMap.set(p.id, p);
  for (const p of allAvailable) {
    if (!combinedMap.has(p.id)) combinedMap.set(p.id, p);
  }
  const combined = Array.from(combinedMap.values());
  const aliasPairs = collectCandidateAliases(combined);

  // Prioritize seated aliases on ties of identical length
  aliasPairs.sort((a, b) => {
    const lenDiff = b.alias.length - a.alias.length;
    if (lenDiff !== 0) return lenDiff;
    return Number(seatedIds.has(b.persona.id)) - Number(seatedIds.has(a.persona.id));
  });

  const hits: { idx: number; persona: Persona }[] = [];
  const matchedRanges: [number, number][] = [];
  const seen = new Set<string>();

  for (const { persona, alias } of aliasPairs) {
    const re = new RegExp(`@${escapeRegExp(alias)}(?=$|[\\s,.;:!?)'"’”])`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      const overlaps = matchedRanges.some(([s, e]) => start < e && end > s);
      if (overlaps) continue;
      matchedRanges.push([start, end]);
      if (!seen.has(persona.id)) {
        seen.add(persona.id);
        hits.push({ idx: start, persona });
      }
    }
  }

  hits.sort((a, b) => a.idx - b.idx);
  const addressed = hits.map((h) => h.persona);
  const newlyInvited = addressed.filter((p) => !seatedIds.has(p.id));
  return { addressed, newlyInvited };
}
