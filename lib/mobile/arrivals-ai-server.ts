// Asking the Mac's own AI about an arrival's photo, and writing its answer into
// the note file beside the photo. What is asked and how a reply is read is
// decided in lib/mobile/arrivals-ai.ts; this file talks to Ollama, searches the
// catalogue and touches the disk.
//
// It is the least urgent thing this Mac does. The model takes several
// gigabytes of memory while it is awake and the same Mac serves the site, so a
// photo waits until nobody has used the site for a while (server.mjs keeps the
// time of the last use), photos are looked at one at a time, and the model is
// put back to sleep as soon as the line is empty or someone turns up.
//
// Nothing here can fail an arrival. If Ollama is not running, the photo and the
// employee's note are already saved; the item only has no suggestion, and the
// next time the list is read it is tried again.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isArrivalBase } from "./arrivals";
import { CANDIDATES_MAX, LOOK_PROMPT, parseLook, parsePick, pickPrompt, type ArrivalAi, type Candidate } from "./arrivals-ai";
import { arrivalsDir } from "./arrivals-server";
import { searchCatalogue } from "./business-server";

const url = () => process.env.OLLAMA_URL?.trim() || "http://127.0.0.1:11434";
const model = () => process.env.ARRIVALS_AI_MODEL?.trim() || "gemma4:12b";
/** ARRIVALS_AI=off turns the whole step off. */
const enabled = () => process.env.ARRIVALS_AI?.trim().toLowerCase() !== "off";

/** How long the site must have been quiet before the model may wake. */
const quietMs = () => (Number(process.env.ARRIVALS_AI_QUIET_MINUTES) || 10) * 60_000;

/** Is anyone using the site? Unknown (a test, a dev server) counts as nobody. */
function siteBusy(): boolean {
  const last = (globalThis as { __gestaltungLastSiteUse?: number }).__gestaltungLastSiteUse;
  return typeof last === "number" && Date.now() - last < quietMs();
}

async function untilQuiet(): Promise<void> {
  while (siteBusy()) await new Promise((r) => setTimeout(r, 60_000));
}

/** Free the model's memory now rather than when Ollama gets round to it. */
async function sleepModel(): Promise<void> {
  try {
    await fetch(`${url()}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: model(), keep_alive: 0 }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Ollama is not there: nothing to put to sleep.
  }
}

/** One question about one photo. Null when the model did not answer. */
async function ask(prompt: string, photo: string): Promise<string | null> {
  try {
    const res = await fetch(`${url()}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: model(),
        stream: false,
        think: false,
        format: "json",
        // A backstop: sleepModel() normally frees it sooner.
        keep_alive: "2m",
        options: { temperature: 0 },
        messages: [{ role: "user", content: prompt, images: [photo] }],
      }),
      // Waking the model takes about fifteen seconds; a reply after that, two.
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { message?: { content?: unknown } };
    return typeof body.message?.content === "string" ? body.message.content : null;
  } catch {
    return null;
  }
}

/** Products the catalogue search finds for these words, each once. */
async function candidatesFor(words: string[]): Promise<Candidate[]> {
  const found = new Map<string, Candidate>();
  for (const word of words) {
    const hits = await searchCatalogue(word, 6);
    if (!hits.ok) continue;
    for (const p of hits.data) {
      const name = p.name ?? p.sku;
      if (name && !found.has(p.id)) found.set(p.id, { id: p.id, name, sku: p.sku });
      if (found.size === CANDIDATES_MAX) return [...found.values()];
    }
  }
  return [...found.values()];
}

/**
 * Look at one photo and say what it is and which product it matches. Null when
 * the model gave no usable answer — nothing is written then, so it is tried
 * again later.
 */
async function lookAt(photo: Uint8Array, employeeName: string | null, now: Date): Promise<ArrivalAi | null> {
  const image = Buffer.from(photo).toString("base64");
  const look = parseLook((await ask(LOOK_PROMPT, image)) ?? "");
  if (!look) return null;

  const answer: ArrivalAi = { what: look.what, match: null, others: [], confidence: look.confidence, at: now.toISOString(), model: model() };

  // What the employee typed is searched too: they held the thing.
  const words = employeeName ? [employeeName, ...look.keywords] : look.keywords;
  const candidates = await candidatesFor(words);
  if (candidates.length === 0) return answer;

  const pick = parsePick((await ask(pickPrompt(candidates), image)) ?? "", candidates);
  // No second answer: keep what it saw, and claim no match.
  if (!pick) return answer;
  const [best, ...rest] = pick.matches.map((c) => ({ partId: c.id, name: c.name, sku: c.sku }));
  if (best) {
    answer.match = best;
    answer.others = rest;
    answer.confidence = pick.confidence;
  }
  return answer;
}

/** Add the AI's answer to one arrival's note file, keeping everything else in it. */
async function describe(base: string, dir: string): Promise<void> {
  const notePath = join(dir, `${base}.json`);
  const before = JSON.parse(await readFile(notePath, "utf8")) as Record<string, unknown>;
  if (before.ai) return;

  const photo = new Uint8Array(await readFile(join(dir, `${base}.jpg`)));
  const ai = await lookAt(photo, typeof before.name === "string" ? before.name : null, new Date());
  if (!ai) return;

  // Read it again: the owner may have approved or skipped it while the model
  // was looking, and that must not be written over.
  const latest = JSON.parse(await readFile(notePath, "utf8")) as Record<string, unknown>;
  await writeFile(notePath, `${JSON.stringify({ ...latest, ai }, null, 2)}\n`);
}

const waiting = new Set<string>();
let line: Promise<void> = Promise.resolve();

/**
 * Put arrivals in line for the AI, by their `photo` names. Returns at once; the
 * work happens one photo at a time behind it. Safe to call with the same name
 * again: one that is already waiting is not added twice.
 */
export function queueLooks(photos: string[], dir: string = arrivalsDir()): void {
  if (!enabled()) return;
  for (const name of photos) {
    const base = name.replace(/\.jpg$/, "");
    if (!isArrivalBase(base) || waiting.has(base)) continue;
    waiting.add(base);
    line = line
      .then(untilQuiet)
      .then(() => describe(base, dir))
      .catch((err: unknown) => {
        console.error("[mobile/arrivals] AI look failed:", err instanceof Error ? err.message : err);
      })
      .finally(async () => {
        waiting.delete(base);
        if (waiting.size === 0 || siteBusy()) await sleepModel();
      });
  }
}

/** For tests: when everything queued so far has been looked at. */
export function looksSettled(): Promise<void> {
  return line;
}
