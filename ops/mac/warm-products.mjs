#!/usr/bin/env node
// Opens the most visited product pages once after a deploy, slowly, so the
// first real visitor does not wait for them to be built.
//
// WHY. A deploy swaps in a new `.next`, and the built product pages live inside
// it (`.next/server/route-cache`), so every deploy starts with none: measured
// 2026-12-02, the build swapped out at 05:53 held 32 pages and the new one 0.
// A first open then takes ~0.7 s on this Mac (plus the network to the visitor)
// against ~5 ms for a built page.
//
// WHY ONLY A FEW. Each first build reads the database, and the database plan's
// download allowance is limited, so this never walks the catalogue. It reads
// the last days of the access log and opens only the product pages people
// opened most (default 60 paths, one every 5 seconds = 5 minutes). Product
// visits are a long tail (443 different products in ten days, the busiest
// opened 7 times), so this helps the popular pages and nothing else.
//
// NOT INSTALLED. Nothing calls this yet. To use it, update-live.command would
// run it in the background after "now live on …":
//   node ops/mac/warm-products.mjs >> logs/warm.log 2>&1 &
//
//   WARM_LIMIT=60  WARM_DELAY_MS=5000  WARM_DAYS=14  WARM_MIN_OPENS=2
//   SITE_ACCESS_LOG_DIR=<folder>  WARM_ORIGIN=http://127.0.0.1:3000
//   --dry-run   print the list and open nothing
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DIR = process.env.SITE_ACCESS_LOG_DIR ?? join(here, "..", "..", "..", "logs", "access");
const ORIGIN = process.env.WARM_ORIGIN ?? "http://127.0.0.1:3000";
const LIMIT = Math.min(200, Number(process.env.WARM_LIMIT ?? 60));
const DELAY = Math.max(1000, Number(process.env.WARM_DELAY_MS ?? 5000));
const DAYS = Number(process.env.WARM_DAYS ?? 14);
const MIN_OPENS = Number(process.env.WARM_MIN_OPENS ?? 2);
const DRY = process.argv.includes("--dry-run");

const PRODUCT = /^\/(en|ar)\/store\/[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;
const NOT_PRODUCT = /\/store\/(cart|checkout|search|collections)$/;

export function topProductPaths(lines, { limit, minOpens }) {
  const opens = new Map();
  for (const line of lines) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    // People only, pages that answered, and never a background load.
    if (!row || row.b === 1 || row.s !== 200 || row.f === 1) continue;
    if (typeof row.p !== "string" || !PRODUCT.test(row.p) || NOT_PRODUCT.test(row.p)) continue;
    opens.set(row.p, (opens.get(row.p) ?? 0) + 1);
  }
  return [...opens.entries()]
    .filter(([, n]) => n >= minOpens)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([path]) => path);
}

function recentLines() {
  let files = [];
  try {
    files = readdirSync(DIR).filter((f) => /^access-\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort().slice(-DAYS);
  } catch {
    return [];
  }
  return files.flatMap((f) => readFileSync(join(DIR, f), "utf8").split("\n").filter(Boolean));
}

async function main() {
  const paths = topProductPaths(recentLines(), { limit: LIMIT, minOpens: MIN_OPENS });
  console.error(`${new Date().toISOString()} warm-up: ${paths.length} product pages, one every ${DELAY} ms`);
  if (DRY) return void paths.forEach((p) => console.error(p));
  let built = 0;
  for (const path of paths) {
    const started = Date.now();
    try {
      // The user agent marks this as a machine, so the visitor numbers ignore it.
      const res = await fetch(ORIGIN + path, { headers: { "user-agent": "gestaltung-warmup-bot" }, redirect: "manual" });
      await res.arrayBuffer();
      if (res.status === 200) built += 1;
      else console.error(`  ${res.status} ${path}`);
    } catch (err) {
      console.error(`  failed ${path}: ${err instanceof Error ? err.message : err}`);
    }
    await new Promise((r) => setTimeout(r, Math.max(0, DELAY - (Date.now() - started))));
  }
  console.error(`${new Date().toISOString()} warm-up done: ${built} of ${paths.length} answered 200`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
