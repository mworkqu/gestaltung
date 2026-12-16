// The code check every generated idea page must pass before it is stored
// (migration 0118). Pure. Claude writes the page; this decides, not Claude.
//
// What the client can read is checked for the banned words (processes,
// machines, materials, chip and supplier names, prices, "free"); the whole
// file is checked for anything that could reach the network or the site.

export const THREE_VERSION = "0.160.0";
/** The only script origin a page may use: three.js and its controls, pinned. */
export const THREE_BASE = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/`;

export const MIN_BYTES = 20 * 1024;
export const MAX_BYTES = 3 * 1024 * 1024;

/** Sections the page must have, by id (lib/idea/generator.ts tells Claude). */
export const REQUIRED_IDS = ["idea", "model", "inuse", "built", "dimensions", "flow", "parts", "plan", "questions"] as const;

/** Case-insensitive, matched on whole words (English) or anywhere (Arabic). */
const BANNED_WORDS = [
  "3d print",
  "3d-print",
  "3d printed",
  "3d printing",
  "printer",
  "printing",
  "printed",
  "filament",
  "nozzle",
  "slicer",
  "laser",
  "resin",
  "acrylic",
  "aluminium",
  "aluminum",
  "arduino",
  "esp32",
  "esp8266",
  "raspberry pi",
  "creality",
  "bambu",
  "prusa",
  "voltaat",
  "solidworks",
  "fusion 360",
  "onshape",
  "autocad",
  "freecad",
  "tinkercad",
  "for free",
  "free of charge",
  "at no cost",
  "reprint",
  "remake",
  "riyal",
  "credits",
  "coins",
];

/** Short acronyms: case-sensitive, whole word, so code like Math.abs never trips them. */
const BANNED_ACRONYMS = ["PLA", "PETG", "ABS", "TPU", "FDM", "SLA", "CNC", "MDF", "IBAN", "QAR", "USD"];

const BANNED_ARABIC = [
  "طباعة ثلاثية",
  "الطباعة ثلاثية",
  "مطبوع",
  "طابعة",
  "فلامنت",
  "ليزر",
  "راتنج",
  "أكريليك",
  "اكريليك",
  "ألمنيوم",
  "ألومنيوم",
  "المنيوم",
  "أردوينو",
  "اردوينو",
  "ريال",
  "مجان",
];

const ALLOWED_URL_PREFIXES = [
  THREE_BASE,
  "https://fonts.googleapis.com/",
  "https://fonts.gstatic.com/",
  "http://www.w3.org/",
  "https://www.w3.org/",
];

const strip = (html: string, tag: string) => html.replace(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`, "gi"), " ");

/**
 * What a reader can see: the text outside tags (scripts and styles removed),
 * attribute text people read (alt, title, aria-label, placeholder, content),
 * and the string literals inside scripts that look like words (hover labels,
 * the language switch's strings).
 */
export function visibleText(html: string): string {
  const noStyle = strip(html, "style");
  const scripts = [...noStyle.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1] ?? "");
  const literals = scripts.flatMap((s) =>
    [...s.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)]
      .map((m) => m[2] ?? "")
      .filter((t) => /\s/.test(t.trim()) || /[؀-ۿ]/.test(t))
      .filter((t) => !/^https?:\/\//.test(t)),
  );
  const attrs = [...noStyle.matchAll(/\b(?:alt|title|aria-label|placeholder|content)\s*=\s*(["'])([\s\S]*?)\1/gi)].map(
    (m) => m[2] ?? "",
  );
  const body = strip(noStyle, "script")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
  return [body, ...attrs, ...literals].join("\n").replace(/[ \t]+/g, " ");
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every banned word found in the visible text (each once, as written in the rule list). */
export function bannedWords(html: string): string[] {
  const text = visibleText(html);
  const hits = new Set<string>();
  for (const w of BANNED_WORDS) {
    if (new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(w)}(?=$|[^\\p{L}\\p{N}])`, "iu").test(text)) hits.add(w);
  }
  for (const w of BANNED_ACRONYMS) {
    if (new RegExp(`(^|[^A-Za-z0-9])${w}(?=$|[^A-Za-z0-9])`).test(text)) hits.add(w);
  }
  for (const w of BANNED_ARABIC) if (text.includes(w)) hits.add(w);
  return [...hits];
}

function shapeProblems(html: string): string[] {
  const problems: string[] = [];
  const bytes = new TextEncoder().encode(html).length;
  if (bytes < MIN_BYTES) problems.push(`The file is too small (${Math.round(bytes / 1024)} KB): the page is not complete.`);
  if (bytes > MAX_BYTES) problems.push(`The file is too large (${Math.round(bytes / 1024)} KB, the limit is 3 MB).`);
  if (!/^\s*<!doctype html>/i.test(html)) problems.push("The file must start with <!DOCTYPE html>.");
  if (!/<\/html>\s*$/i.test(html)) problems.push("The file must end with </html> (it looks cut off).");
  if (!/<canvas\b|WebGLRenderer/.test(html)) problems.push("There is no interactive 3D model (no WebGLRenderer).");
  if (!html.includes(THREE_BASE)) problems.push(`three.js must be loaded from ${THREE_BASE} (pinned version).`);
  if (!/[\u0600-\u06FF]/.test(html)) problems.push("There is no Arabic text: the page must be English and Arabic.");
  const orbits = (html.match(/new\s+OrbitControls\b/g) ?? []).length;
  const noZoom = (html.match(/enableZoom\s*=\s*false/g) ?? []).length;
  if ((orbits || /OrbitControls/.test(html)) && noZoom < Math.max(orbits, 1)) problems.push("Set enableZoom = false on every OrbitControls (both viewers) and use + / − buttons: the wheel must scroll the page.");
  if (!/\brtl\b/.test(html)) problems.push("Arabic must switch the page to right-to-left (dir=\"rtl\").");
  for (const id of REQUIRED_IDS) {
    if (!new RegExp(`\\bid\\s*=\\s*["']${id}["']`).test(html)) problems.push(`The section with id="${id}" is missing.`);
  }
  return problems;
}

const NETWORK = ["fetch(", "XMLHttpRequest", "WebSocket", "EventSource", "sendBeacon", "navigator.serviceWorker", "importScripts", "window.open", "document.cookie", "localStorage", "sessionStorage", "indexedDB", "eval(", "new Function"];

function safetyProblems(html: string): string[] {
  const problems: string[] = [];
  if (/<form\b/i.test(html)) problems.push("Remove every <form>: the page must not send anything.");
  if (/<iframe\b|<object\b|<embed\b/i.test(html)) problems.push("Remove <iframe>, <object> and <embed>.");
  if (/<base\b/i.test(html)) problems.push("Remove the <base> tag.");
  if (/<meta[^>]+http-equiv\s*=\s*["']?refresh/i.test(html)) problems.push("Remove the meta refresh.");
  for (const n of NETWORK) if (html.includes(n)) problems.push(`Remove ${n}: the page must make no network calls and keep no data.`);
  if (/\bimport\s*\(/.test(html)) problems.push("Remove dynamic import(): use the import map only.");
  for (const m of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    if (!(m[1] ?? "").startsWith(THREE_BASE)) problems.push(`Script source not allowed: ${(m[1] ?? "").slice(0, 120)}`);
  }
  const urls = new Set([...html.matchAll(/(?:https?:)?\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}[^\s"'<>)\\`]*/g)].map((m) => m[0]));
  for (const u of urls) {
    const full = u.startsWith("//") ? `https:${u}` : u;
    if (!ALLOWED_URL_PREFIXES.some((p) => full.startsWith(p) || `${full}/` === p)) problems.push(`Link or address not allowed: ${u.slice(0, 120)}`);
  }
  if (/\bhref\s*=\s*["']\s*(?:javascript|data|mailto|tel|https?):/i.test(html.replace(/<link\b[^>]*>/gi, ""))) {
    problems.push("Remove links that leave the page: the website adds the reply buttons around it.");
  }
  return problems;
}

/**
 * All problems with a generated page, in plain words Claude can fix. Empty
 * array: the page may be stored. The order is stable (tests and logs).
 */
export function checkIdeaHtml(html: string): string[] {
  const problems = [...shapeProblems(html), ...safetyProblems(html)];
  const banned = bannedWords(html);
  if (banned.length) problems.push(`Banned words in the visible text: ${banned.join(", ")}. Describe what the client sees and gets instead.`);
  if (/\d\s*(?:QAR|ر\.ق)|\$\s*\d/.test(visibleText(html))) problems.push("Remove every price: the quote comes from the team.");
  return problems;
}

/** Pull the HTML document out of a model reply (it may be wrapped in a ``` fence or have words around it). */
export function extractHtml(reply: string): string | null {
  const start = reply.search(/<!doctype html>/i);
  if (start < 0) return null;
  const end = reply.toLowerCase().lastIndexOf("</html>");
  if (end < start) return reply.slice(start).trim();
  return reply.slice(start, end + "</html>".length).trim();
}

/** The first JSON object or array in a model reply, or null. */
export function extractJson(reply: string): unknown {
  const fenced = reply.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const candidates = [fenced, reply].filter((s): s is string => !!s);
  for (const c of candidates) {
    const t = c.trim();
    const i = t.search(/[[{]/);
    if (i < 0) continue;
    const open = t[i];
    const close = open === "{" ? "}" : "]";
    const j = t.lastIndexOf(close);
    if (j <= i) continue;
    try {
      return JSON.parse(t.slice(i, j + 1));
    } catch {
      // try the next candidate
    }
  }
  return null;
}
