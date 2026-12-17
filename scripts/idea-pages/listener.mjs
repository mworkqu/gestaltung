#!/usr/bin/env node
// The idea-page listener (migration 0118). Runs on the Mac every 60 s from
// launchd (com.gestaltung.idea-listener, scripts/idea-pages/README.md).
//
// It only runs Claude. Each run: ask the site for a job (GET
// /api/cron/idea-pages, Bearer CRON_SECRET), pipe the job's prompt to
// `claude -p` with NO tools, NO MCP servers and NO settings, post the reply
// back (POST), and repeat with the next step the site hands back, until the
// job is done. Two lanes run side by side: questions (checked every 10 s while
// the run lasts, so a new client never waits behind a page being built) and
// IDEA_CONCEPT_SLOTS concept builds at once. A lock directory (kept fresh while
// the run lasts) stops two runs overlapping. The brief's photos are fetched
// once per job, shrunk with macOS `sips` and sent to Claude as images. Prompts, checks, storage and emails all live in the site
// (lib/idea/*). Claude never sees a secret: it runs in an empty folder with a
// minimal environment, and CRON_SECRET is read from .env.local by this script
// only.
//
//   node scripts/idea-pages/listener.mjs            one run
//   IDEA_SITE_URL=http://127.0.0.1:3100 node ...    against a local dev server
//
// Environment (all optional):
//   IDEA_BASE      ~/Projects/gestaltung-company-webpage   (logs, work folders, lock)
//   IDEA_ENV_FILE  $IDEA_BASE/gestaltung-live/.env.local   (CRON_SECRET)
//   IDEA_SITE_URL  http://127.0.0.1:3000
//   IDEA_CLAUDE    claude (path to the CLI)
//   IDEA_CONCEPT_SLOTS  2   (concept pages built at the same time)

import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";

const BASE = process.env.IDEA_BASE || join(homedir(), "Projects/gestaltung-company-webpage");
const ENV_FILE = process.env.IDEA_ENV_FILE || join(BASE, "gestaltung-live/.env.local");
const SITE = (process.env.IDEA_SITE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
const CLAUDE = process.env.IDEA_CLAUDE || "claude";
const CONCEPT_SLOTS = Math.max(1, Math.min(4, Number(process.env.IDEA_CONCEPT_SLOTS || 2)));
const MAX_CONCEPTS_PER_SLOT = 4;
const QUESTION_POLL_MS = 10_000;
const LOG_DIR = join(BASE, "logs/idea-listener");
const WORK_DIR = join(BASE, "idea-pages/work");
const LOCK = join(BASE, "idea-pages/listener.lock");

/** Per-step time limits. A concept's steps together stay well under 30 minutes. */
const STEP_TIMEOUT_MS = { questions: 4, plan: 8, page: 18, fix: 15, review: 8, pack: 8 };
const MAX_STEPS_PER_JOB = 12;

mkdirSync(LOG_DIR, { recursive: true });
mkdirSync(WORK_DIR, { recursive: true });
const logFile = join(LOG_DIR, `${new Date().toISOString().slice(0, 10)}.log`);
let SECRET = "";
function log(...parts) {
  let line = `${new Date().toISOString()} ${parts.join(" ")}`;
  if (SECRET) line = line.split(SECRET).join("[redacted]");
  appendFileSync(logFile, `${line}\n`);
}

function readSecret() {
  const text = readFileSync(ENV_FILE, "utf8");
  const m = text.match(/^CRON_SECRET=(.*)$/m);
  return (m?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
}

function takeLock() {
  try {
    mkdirSync(LOCK);
    return true;
  } catch {
    try {
      // A lock older than 40 minutes belongs to a run that died.
      if (Date.now() - statSync(LOCK).mtimeMs > 40 * 60 * 1000) {
        rmSync(LOCK, { recursive: true, force: true });
        mkdirSync(LOCK);
        return true;
      }
    } catch {
      /* another run holds it */
    }
    return false;
  }
}

async function api(method, body, query = "") {
  const res = await fetch(`${SITE}/api/cron/idea-pages${query}`, {
    method,
    headers: { Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`site ${method} ${res.status}`);
  return res.json();
}

/**
 * The job's images as base64 JPEGs, fetched once per job and kept in its work
 * folder. `sips` (macOS) turns any photo (HEIC too) into a JPEG of at most
 * 1568 px, the size Claude reads best. A file that fails is left out.
 */
async function jobImages(job, dir) {
  const out = [];
  for (let n = 0; n < (job.images || 0); n++) {
    const jpg = join(dir, `img-${n}.jpg`);
    try {
      if (!existsSync(jpg)) {
        const res = await fetch(`${SITE}/api/cron/idea-pages?image=${job.id}&n=${n}`, { headers: { Authorization: `Bearer ${SECRET}` }, signal: AbortSignal.timeout(120_000) });
        if (!res.ok) throw new Error(`image ${n}: ${res.status}`);
        const raw = join(dir, `img-${n}.src`);
        writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
        execFileSync("/usr/bin/sips", ["-s", "format", "jpeg", "-s", "formatOptions", "80", "-Z", "1568", raw, "--out", jpg], { stdio: "ignore", timeout: 60_000 });
        rmSync(raw, { force: true });
      }
      out.push(readFileSync(jpg).toString("base64"));
    } catch (e) {
      log(`job=${job.id} image ${n} skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

/**
 * A stream-json run: the final "result" line, with `result` replaced by ALL the
 * assistant text in order. A long reply (a whole page) arrives as several
 * assistant messages, and the result line alone carries only the last one.
 */
function lastResult(out) {
  let result = null;
  const texts = [];
  for (const l of out.trim().split("\n")) {
    let r;
    try {
      r = JSON.parse(l);
    } catch {
      continue;
    }
    if (r.type === "assistant") for (const c of r.message?.content ?? []) if (c.type === "text" && c.text) texts.push(c.text);
    if (r.type === "result") result = r;
  }
  if (result && texts.length) result = { ...result, result: texts.join("") };
  return result;
}

/** One Claude call with no tools: the prompt (and any images) go in on stdin, the reply text comes back. */
function runClaude(job, images = []) {
  return new Promise((resolve) => {
    const cwd = mkdtempSync(join(tmpdir(), "idea-"));
    const args = [
      "-p",
      "--model", job.model,
      "--tools", "",
      "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
      "--setting-sources", "",
      "--no-session-persistence",
      "--system-prompt", job.system,
      // Images need the streaming input, which needs streaming output.
      ...(images.length ? ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"] : ["--output-format", "json"]),
    ];
    // A minimal environment: nothing from .env.local ever reaches Claude.
    const env = {
      HOME: homedir(),
      PATH: `${join(homedir(), ".local/bin")}:${join(homedir(), ".local/node/bin")}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`,
      // The login is read from the keychain by user name; launchd may not set USER.
      USER: process.env.USER || userInfo().username,
      LANG: "en_US.UTF-8",
      TMPDIR: tmpdir(),
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: "64000",
      DISABLE_AUTOUPDATER: "1",
    };
    const child = spawn(CLAUDE, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), (STEP_TIMEOUT_MS[job.step] ?? 15) * 60 * 1000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ reply: null, error: `spawn: ${e.message}` });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      rmSync(cwd, { recursive: true, force: true });
      if (signal) return resolve({ reply: null, error: `timed out (${signal})` });
      try {
        const r = images.length ? lastResult(out) : JSON.parse(out);
        if (!r) throw new Error("no result line");
        if (r.is_error) return resolve({ reply: null, error: String(r.result || r.subtype || "claude error").slice(0, 400), cost: r.total_cost_usd });
        return resolve({ reply: String(r.result ?? ""), error: null, cost: r.total_cost_usd });
      } catch {
        return resolve({ reply: null, error: `exit ${code}: ${(err || out).slice(0, 400)}` });
      }
    });
    if (!images.length) return child.stdin.end(job.prompt);
    const content = [...images.map((data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })), { type: "text", text: job.prompt }];
    child.stdin.end(`${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`);
  });
}

async function runJob(first) {
  let job = first;
  const dir = join(WORK_DIR, job.id);
  mkdirSync(dir, { recursive: true });
  for (let n = 0; job && n < MAX_STEPS_PER_JOB; n++) {
    const t0 = Date.now();
    const images = job.images ? await jobImages(job, dir) : [];
    const r = await runClaude(job, images);
    const secs = Math.round((Date.now() - t0) / 1000);
    log(`job=${job.id} step=${job.step} model=${job.model}${images.length ? ` images=${images.length}` : ""} ${secs}s ${r.error ? `error="${r.error}"` : `ok chars=${r.reply.length}`}${r.cost ? ` cost=${r.cost}` : ""}`);
    if (r.reply) writeFileSync(join(dir, `${String(n).padStart(2, "0")}-${job.step}.txt`), r.reply);
    const res = await api("POST", { id: job.id, step: job.step, ctx: job.ctx, reply: r.reply, error: r.error });
    log(`job=${job.id} -> ${res.status}${res.next ? ` next=${res.next.step}` : ""}`);
    job = res.next;
  }
  // The client's photos are not kept on the Mac once the job is done.
  for (let n = 0; n < 5; n++) rmSync(join(dir, `img-${n}.jpg`), { force: true });
}

/** Concept lane: build pages one after another until none are waiting (or the slot's cap). */
async function conceptSlot(slot, state) {
  for (let n = 0; n < MAX_CONCEPTS_PER_SLOT; n++) {
    const { job } = await api("GET", null, "?kind=concept");
    if (!job) break;
    log(`job=${job.id} claimed kind=concept slot=${slot}`);
    await runJob(job);
  }
  state.busy -= 1;
}

/** Questions lane: answer new briefs at once, and keep looking while concepts are building. */
async function questionLane(state) {
  for (;;) {
    let job = null;
    try {
      ({ job } = await api("GET", null, "?kind=questions"));
    } catch (e) {
      log("ERROR questions", e instanceof Error ? e.message : String(e));
    }
    if (job) {
      log(`job=${job.id} claimed kind=questions`);
      await runJob(job);
      continue;
    }
    if (state.busy <= 0) return;
    await new Promise((r) => setTimeout(r, QUESTION_POLL_MS));
  }
}

async function main() {
  if (!takeLock()) return;
  // Keep the lock fresh while this run lasts, so a long run is never taken for a dead one.
  const beat = setInterval(() => {
    try {
      utimesSync(LOCK, new Date(), new Date());
    } catch {
      /* lock gone */
    }
  }, 60_000);
  try {
    SECRET = readSecret();
    if (!SECRET) {
      log("ERROR CRON_SECRET missing from", ENV_FILE);
      return;
    }
    const state = { busy: CONCEPT_SLOTS };
    const lanes = [questionLane(state)];
    for (let i = 0; i < CONCEPT_SLOTS; i++) lanes.push(conceptSlot(i + 1, state).catch((e) => {
      state.busy -= 1;
      log("ERROR slot", e instanceof Error ? e.message : String(e));
    }));
    await Promise.all(lanes);
  } catch (e) {
    log("ERROR", e instanceof Error ? e.message : String(e));
  } finally {
    clearInterval(beat);
    rmSync(LOCK, { recursive: true, force: true });
  }
}

await main();
