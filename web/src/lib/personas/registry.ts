import { GENERATED_FIELDS, GENERATED_PERSONAS, type FieldDef } from './generated';
import type { FieldId, Persona } from './schema';

export type { FieldDef };

export const fields: FieldDef[] = GENERATED_FIELDS;
export const personas: Persona[] = GENERATED_PERSONAS;

const personaMap = new Map<string, Persona>(personas.map((p) => [p.id, p]));

export function getPersona(id: string): Persona | undefined {
  return personaMap.get(id);
}

export function getFieldLabel(fieldId: FieldId): string {
  return fields.find((f) => f.id === fieldId)?.label ?? fieldId;
}

export function visiblePersonas(
  availableLibraryIds?: ReadonlySet<string>,
  includeByo = false,
): Persona[] {
  if (includeByo) return personas;
  return personas.filter((p) => !p.byo || (availableLibraryIds?.has(p.id) ?? false));
}

export function personasByField(
  availableLibraryIds?: ReadonlySet<string>,
  includeByo = false,
): Record<FieldId, Persona[]> {
  const grouped = {} as Record<FieldId, Persona[]>;
  for (const f of fields) {
    grouped[f.id] = [];
  }
  for (const p of visiblePersonas(availableLibraryIds, includeByo)) {
    for (const f of p.fields) {
      grouped[f].push(p);
    }
  }
  return grouped;
}
