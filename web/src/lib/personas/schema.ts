export type FieldId =
  | 'technology'
  | 'startups'
  | 'money'
  | 'power'
  | 'politics'
  | 'psychology'
  | 'philosophy'
  | 'leadership'
  | 'strategy'
  | 'rhetoric'
  | 'literature';

export const VALID_FIELDS: ReadonlySet<FieldId> = new Set<FieldId>([
  'technology',
  'startups',
  'money',
  'power',
  'politics',
  'psychology',
  'philosophy',
  'leadership',
  'strategy',
  'rhetoric',
  'literature',
]);

export interface PersonaExample {
  user: string;
  reply: string;
}

export interface Persona {
  id: string;
  name: string;
  shortName: string;
  aliases: string[];
  born: string;
  died: string | null;
  fields: FieldId[];
  modern: boolean;
  byo: boolean;
  essence: string;
  bio: string;
  style: string[];
  beliefs: string[];
  eraNote: string;
  libraryNote: string;
  voice: string;
  examples: PersonaExample[];
  portrait?: string;
  displayOrder?: number;
}

export function parseYearToInt(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(-?\d{1,4})\s*(BCE?|CE|AD)?/i);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  if (!Number.isFinite(num)) return null;
  const era = (match[2] ?? '').toUpperCase();
  if (era.startsWith('B') && num > 0) return -num;
  return num;
}

function assertNonEmptyString(val: unknown, fieldPath: string): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new Error(`Invalid persona field '${fieldPath}': expected non-empty string`);
  }
  return val.trim();
}

function assertStringArray(
  val: unknown,
  fieldPath: string,
  minLen: number,
  maxLen: number,
): string[] {
  if (!Array.isArray(val) || val.length < minLen || val.length > maxLen) {
    throw new Error(
      `Invalid persona field '${fieldPath}': expected string array of length ${minLen}..${maxLen}`,
    );
  }
  return val.map((item, idx) =>
    assertNonEmptyString(item, `${fieldPath}[${idx}]`),
  );
}

export function parsePersona(json: unknown): Persona {
  if (!json || typeof json !== 'object') {
    throw new Error('Invalid persona: expected object');
  }
  const obj = json as Record<string, unknown>;

  const id = assertNonEmptyString(obj.id, 'id');
  const name = assertNonEmptyString(obj.name, 'name');
  const shortName = assertNonEmptyString(obj.shortName, 'shortName');
  const aliases = assertStringArray(obj.aliases, 'aliases', 1, 20);
  const born = assertNonEmptyString(obj.born, 'born');
  const died =
    obj.died === null || obj.died === undefined
      ? null
      : assertNonEmptyString(obj.died, 'died');

  if (!Array.isArray(obj.fields) || obj.fields.length === 0) {
    throw new Error("Invalid persona field 'fields': expected non-empty array");
  }
  const fields: FieldId[] = obj.fields.map((f, idx) => {
    const s = assertNonEmptyString(f, `fields[${idx}]`) as FieldId;
    if (!VALID_FIELDS.has(s)) {
      throw new Error(`Invalid persona field 'fields[${idx}]': unknown field '${s}'`);
    }
    return s;
  });

  if (typeof obj.modern !== 'boolean') {
    throw new Error("Invalid persona field 'modern': expected boolean");
  }
  if (typeof obj.byo !== 'boolean') {
    throw new Error("Invalid persona field 'byo': expected boolean");
  }

  const essence = assertNonEmptyString(obj.essence, 'essence');
  const bio = assertNonEmptyString(obj.bio, 'bio');
  if (bio.split(/\s+/).length > 130) {
    throw new Error("Invalid persona field 'bio': exceeds 120-word limit");
  }

  const style = assertStringArray(obj.style, 'style', 5, 10);
  const beliefs = assertStringArray(obj.beliefs, 'beliefs', 5, 12);
  const eraNote = assertNonEmptyString(obj.eraNote, 'eraNote');
  const libraryNote = assertNonEmptyString(obj.libraryNote, 'libraryNote');
  const voice = assertNonEmptyString(obj.voice, 'voice');

  if (
    !Array.isArray(obj.examples) ||
    obj.examples.length < 3 ||
    obj.examples.length > 6
  ) {
    throw new Error(
      "Invalid persona field 'examples': expected 3..5 example exchanges",
    );
  }
  const examples: PersonaExample[] = obj.examples.map((ex, idx) => {
    if (!ex || typeof ex !== 'object') {
      throw new Error(`Invalid persona field 'examples[${idx}]': expected object`);
    }
    const e = ex as Record<string, unknown>;
    return {
      user: assertNonEmptyString(e.user, `examples[${idx}].user`),
      reply: assertNonEmptyString(e.reply, `examples[${idx}].reply`),
    };
  });

  const portrait =
    typeof obj.portrait === 'string' && obj.portrait.trim().length > 0
      ? obj.portrait.trim()
      : undefined;

  let displayOrder: number | undefined;
  if (obj.displayOrder !== undefined && obj.displayOrder !== null) {
    if (
      typeof obj.displayOrder !== 'number' ||
      !Number.isInteger(obj.displayOrder) ||
      obj.displayOrder < 1
    ) {
      throw new Error("Invalid persona field 'displayOrder': expected positive integer");
    }
    displayOrder = obj.displayOrder;
  }

  return {
    id,
    name,
    shortName,
    aliases,
    born,
    died,
    fields,
    modern: obj.modern,
    byo: obj.byo,
    essence,
    bio,
    style,
    beliefs,
    eraNote,
    libraryNote,
    voice,
    examples,
    portrait,
    ...(displayOrder !== undefined ? { displayOrder } : {}),
  };
}
