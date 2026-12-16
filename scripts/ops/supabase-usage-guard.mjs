#!/usr/bin/env node
// Supabase usage guard: once a day, warn info@ before the free plan's egress
// quota is at risk again.
//
// WHY: from 22 Nov to 1 Dec 2026 the Mac dashboard app re-read nine whole
// tables every 60 s and pulled about 520 MB a day through the database API
// (PostgREST). The free plan allows 5 GB of egress per cycle; the org reached
// 6.05 GB and got a "restricted from 01 Jan 2027" warning. Fixed in b3c6b02
// (2 Dec). Nothing told anyone while it ran for ten days. This script does.
//
// HOW: Supabase's documented Management API gives daily request counts per
// service (usage.api-counts, interval 7day). A leak like the one above is a
// jump in requests. The script keeps one total per day and emails info@ when
// a day is far above the usual level. It cannot see bytes: a few requests
// that each return a lot are not caught, so the monthly usage page stays the
// final word (see the reminder in the email).
//
// TOKEN: a scoped personal access token with only "Usage analytics: Read only"
// (it starts with sbp_), in ~/.config/gestaltung/supabase-usage-token, mode
// 600. Never put it in .env.local or git. No token: the script logs and exits.
//
// Run daily by launchd (com.gestaltung.usage-guard). Reads RESEND_API_KEY and
// RESEND_FROM from the live .env.local to send the email.
//
//   node scripts/ops/supabase-usage-guard.mjs            normal run
//   node scripts/ops/supabase-usage-guard.mjs --dry-run  print, never email
//   node scripts/ops/supabase-usage-guard.mjs --test-file <json>  use a saved reply

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PROJECT = process.env.USAGE_GUARD_PROJECT || "jgwuafubtmpaonsznfyw";
const BASE = process.env.USAGE_GUARD_BASE || join(homedir(), "Projects/gestaltung-company-webpage");
const ENV_FILE = join(BASE, "gestaltung-live/.env.local");
const TOKEN_FILE = process.env.USAGE_GUARD_TOKEN_FILE || join(homedir(), ".config/gestaltung/supabase-usage-token");
const DIR = join(BASE, "logs/usage-guard");
const HISTORY = join(DIR, "history.json");
const TO = "info@gestaltung360.com";

/** Alert when a day has this many times the usual (median) requests... */
export const JUMP = 2.5;
/** ...and at least this many requests (quiet days must not page anyone). */
export const FLOOR = 15000;
/** Days of history kept. */
const KEEP_DAYS = 60;

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const testFile = args.includes("--test-file") ? args[args.indexOf("--test-file") + 1] : null;

function log(line) {
  mkdirSync(DIR, { recursive: true });
  appendFileSync(join(DIR, "guard.log"), `${new Date().toISOString()} ${line}\n`);
  if (DRY || testFile) console.log(line);
}

function readEnv(name) {
  try {
    const m = readFileSync(ENV_FILE, "utf8").match(new RegExp(`^${name}=(.*)$`, "m"));
    return (m?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
  } catch {
    return "";
  }
}

function readToken() {
  if (process.env.SUPABASE_USAGE_TOKEN) return process.env.SUPABASE_USAGE_TOKEN.trim();
  if (!existsSync(TOKEN_FILE)) return "";
  if ((statSync(TOKEN_FILE).mode & 0o077) !== 0) {
    log(`ERROR ${TOKEN_FILE} is readable by others; run: chmod 600 "${TOKEN_FILE}"`);
    return "";
  }
  return readFileSync(TOKEN_FILE, "utf8").trim();
}

/** One total per UTC day from the api-counts reply. */
export function dailyTotals(reply) {
  const out = {};
  for (const r of reply?.result ?? []) {
    const day = String(r.timestamp ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const n = ["total_rest_requests", "total_auth_requests", "total_storage_requests", "total_realtime_requests"]
      .reduce((a, k) => a + (Number(r[k]) || 0), 0);
    const rest = Number(r.total_rest_requests) || 0;
    const prev = out[day] ?? { total: 0, rest: 0 };
    out[day] = { total: prev.total + n, rest: prev.rest + rest };
  }
  return out;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

/** The days to warn about: full days well above the usual level of the days before them. */
export function findJumps(history, today) {
  const days = Object.keys(history).filter((d) => d < today).sort();
  const jumps = [];
  for (let i = 0; i < days.length; i++) {
    const before = days.slice(Math.max(0, i - 14), i).map((d) => history[d].total);
    if (before.length < 3) continue;
    const usual = median(before);
    const n = history[days[i]].total;
    if (n >= FLOOR && n >= usual * JUMP) jumps.push({ day: days[i], total: n, rest: history[days[i]].rest, usual: Math.round(usual) });
  }
  return jumps;
}

async function fetchCounts(token) {
  if (testFile) return JSON.parse(readFileSync(testFile, "utf8"));
  const url = `https://api.supabase.com/v1/projects/${PROJECT}/analytics/endpoints/usage.api-counts?interval=7day`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Supabase API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

async function sendEmail(subject, html) {
  const key = readEnv("RESEND_API_KEY");
  const from = readEnv("RESEND_FROM") || "Gestaltung <onboarding@resend.dev>";
  if (!key) throw new Error("RESEND_API_KEY missing from .env.local");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [TO], subject, html }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

function emailHtml(jumps) {
  const rows = jumps
    .map((j) => `<tr><td>${j.day}</td><td>${j.total.toLocaleString("en")}</td><td>${j.rest.toLocaleString("en")}</td><td>${j.usual.toLocaleString("en")}</td></tr>`)
    .join("");
  return `<p>Supabase traffic jumped. This is how the November leak looked (one app re-reading whole tables every minute), which took the free plan over its 5 GB egress limit.</p>
<table border="1" cellpadding="6" cellspacing="0"><tr><th>Day (UTC)</th><th>Requests</th><th>Of them, database</th><th>Usual day</th></tr>${rows}</table>
<p>What to do: open the Supabase usage page (Organization, Usage, Egress per day) and check the egress for these days. Then look for something new that reads the database on a timer: a dashboard or app left open, a cron, a page that refreshes itself.</p>
<p>Sent by the usage guard on the Mac (scripts/ops/supabase-usage-guard.mjs). It warns once per day it finds.</p>`;
}

async function main() {
  const token = readToken();
  if (!token && !testFile) {
    log(`no token at ${TOKEN_FILE}; nothing checked`);
    return;
  }
  const history = existsSync(HISTORY) ? JSON.parse(readFileSync(HISTORY, "utf8")) : { days: {}, warned: [] };
  const fresh = dailyTotals(await fetchCounts(token));
  Object.assign(history.days, fresh);
  const keep = Object.keys(history.days).sort().slice(-KEEP_DAYS);
  history.days = Object.fromEntries(keep.map((d) => [d, history.days[d]]));

  const today = new Date().toISOString().slice(0, 10);
  const jumps = findJumps(history.days, today).filter((j) => !history.warned.includes(j.day));
  const last = keep.filter((d) => d < today).slice(-1)[0];
  log(`ok days=${keep.length} last=${last ?? "-"} total=${last ? history.days[last].total : "-"} jumps=${jumps.map((j) => j.day).join(",") || "none"}`);

  if (jumps.length) {
    const subject = `Supabase traffic jumped on ${jumps.map((j) => j.day).join(", ")}`;
    if (DRY || testFile) console.log(`[would email ${TO}] ${subject}`);
    else {
      await sendEmail(subject, emailHtml(jumps));
      log(`emailed ${TO}: ${subject}`);
    }
    if (!DRY && !testFile) history.warned = [...history.warned, ...jumps.map((j) => j.day)].slice(-KEEP_DAYS);
  }
  if (!testFile) writeFileSync(HISTORY, JSON.stringify(history, null, 1));
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    log(`ERROR ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  });
}
