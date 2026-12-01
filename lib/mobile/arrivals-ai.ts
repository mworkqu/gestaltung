// What the Mac's own AI says about an arrival's photo: what the thing is, and
// which product in our store it matches, if any.
//
// The model runs on the Mac that serves the site (Ollama), so no photo leaves
// it and nothing is paid for. It looks twice: first at the photo alone, to say
// what it sees and give words to search the catalogue with; then at the photo
// beside the products that search found, to say which one it is, or none.
//
// What it writes is a suggestion beside the employee's note, never a product:
// the owner still approves an arrival and still presses Add.
//
// Pure: no I/O. lib/mobile/arrivals-ai-server.ts talks to the model.

const CONFIDENCE = ["high", "medium", "low"] as const;
type Confidence = (typeof CONFIDENCE)[number];

export type ArrivalAi = {
  /** A few words for what the photo shows; null when the model could not say. */
  what: string | null;
  /** The product in our catalogue it thinks this is, or null: not in the store. */
  match: AiMatch | null;
  /** Up to two more it could be, best first. The owner chooses. */
  others: AiMatch[];
  confidence: Confidence;
  /** When it looked, and with which model. */
  at: string;
  model: string;
};

export type AiMatch = { partId: string; name: string; sku: string | null };

export type Look = { what: string | null; keywords: string[]; confidence: Confidence };

export type Candidate = { id: string; name: string; sku: string | null };

const WHAT_MAX = 80;
const KEYWORDS_MAX = 5;
export const CANDIDATES_MAX = 12;

function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
}

/** Anything unrecognised reads as "low", so a reply can never look surer than it is. */
function confidence(v: unknown): Confidence {
  return CONFIDENCE.find((c) => c === v) ?? "low";
}

/** The model is asked for JSON; a reply that is not JSON is no answer. */
function json(raw: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const LOOK_PROMPT = [
  "This is a photo of one item that has just arrived at an electronics and 3D-printing workshop.",
  "Reply with JSON only, with these keys:",
  '"what": a short name for the item, at most 8 words;',
  '"keywords": up to 5 short search terms for finding it in a parts catalogue — the part type, and any model number or brand you can read on it;',
  '"confidence": "high", "medium" or "low".',
  "If you cannot tell what it is, use null for what and an empty list for keywords.",
].join(" ");

/** The first look: what it is, and what to search the catalogue for. */
export function parseLook(raw: string): Look | null {
  const r = json(raw);
  if (!r) return null;
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const k of Array.isArray(r.keywords) ? r.keywords : []) {
    const word = text(k, 40);
    // The catalogue search needs at least two characters.
    if (!word || word.length < 2 || seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    keywords.push(word);
    if (keywords.length === KEYWORDS_MAX) break;
  }
  return { what: text(r.what, WHAT_MAX), keywords, confidence: confidence(r.confidence) };
}

/** The second look: the photo beside the products the search found. */
export function pickPrompt(candidates: Candidate[]): string {
  const lines = candidates.map((c, i) => `${i + 1}. ${c.name}${c.sku ? ` (${c.sku})` : ""}`);
  return [
    "This is a photo of one item that has just arrived at a workshop. Below are products from our store's catalogue.",
    "Decide which of them the item in the photo could be. Choose a product only if it is the same kind of item; a similar name is not enough.",
    'Reply with JSON only: "choices" is a list of up to 3 product numbers, the most likely first, or an empty list if none of them is the item; "confidence" is "high", "medium" or "low" for the first one.',
    "",
    ...lines,
  ].join("\n");
}

/** The candidates the model chose, best first; a number that is not on the list is dropped. */
export function parsePick(raw: string, candidates: Candidate[]): { matches: Candidate[]; confidence: Confidence } | null {
  const r = json(raw);
  if (!r) return null;
  const matches: Candidate[] = [];
  for (const v of Array.isArray(r.choices) ? r.choices : []) {
    const n = typeof v === "number" ? v : Number.parseInt(String(v), 10);
    const hit = Number.isInteger(n) && n >= 1 && n <= candidates.length ? candidates[n - 1]! : null;
    if (hit && !matches.includes(hit)) matches.push(hit);
    if (matches.length === 3) break;
  }
  return { matches, confidence: confidence(r.confidence) };
}

function parseMatch(raw: unknown): AiMatch | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const name = text(m.name, 200);
  return typeof m.partId === "string" && name ? { partId: m.partId, name, sku: text(m.sku, 80) } : null;
}

/** The `ai` of a note file read back from the folder; null when it is not one of ours. */
export function parseAi(raw: unknown): ArrivalAi | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.at !== "string") return null;
  return {
    what: text(r.what, WHAT_MAX),
    match: parseMatch(r.match),
    others: (Array.isArray(r.others) ? r.others : []).map(parseMatch).filter((m) => m !== null).slice(0, 2),
    confidence: confidence(r.confidence),
    at: r.at,
    model: text(r.model, 80) ?? "",
  };
}
