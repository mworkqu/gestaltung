// Our model schemas are written in Gemini's dialect (type names in capitals:
// "OBJECT", "STRING" …, plus `nullable` and `propertyOrdering`). The other
// providers take standard JSON Schema, so this converts one into the other.
// Pure.

const TYPES: Record<string, string> = { OBJECT: "object", ARRAY: "array", STRING: "string", NUMBER: "number", INTEGER: "integer", BOOLEAN: "boolean", NULL: "null" };

/** Keywords carried over as they are (everything else is dropped). */
const KEEP = ["description", "enum", "required", "minItems", "maxItems", "minimum", "maximum", "format"] as const;

export function toJsonSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return {};
  const s = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const raw = typeof s.type === "string" ? s.type : null;
  const type = raw ? (TYPES[raw.toUpperCase()] ?? raw.toLowerCase()) : null;
  if (type) out.type = s.nullable === true ? [type, "null"] : type;
  for (const k of KEEP) if (s[k] !== undefined) out[k] = s[k];
  if (s.properties && typeof s.properties === "object") {
    out.properties = Object.fromEntries(Object.entries(s.properties as Record<string, unknown>).map(([k, v]) => [k, toJsonSchema(v)]));
    // Strict structured outputs need closed objects.
    out.additionalProperties = false;
  }
  if (s.items) out.items = toJsonSchema(s.items);
  if (Array.isArray(s.anyOf)) out.anyOf = s.anyOf.map(toJsonSchema);
  return out;
}
