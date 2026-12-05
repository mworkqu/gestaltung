// A speed limit for visitors that open pages faster than any person can.
// Imported by server.mjs; plain JavaScript because that file is run by node
// directly, with no build step.
//
// WHY. On 2026-12-05 one visitor opened 886 pages in four minutes (570 product
// pages), cancelled many of them half way and filled the tunnel log with
// errors. Nothing stopped it, and the access log counted it as a person.
//
// THE RULE. More than MAX_PAGES page requests from one address inside
// WINDOW_MS, and that address gets "429 Too Many Requests" for BLOCK_MS. Only
// pages count: files, /_next/, /api/ and the router's background loads do not,
// so a person on a page that preloads twenty links is nowhere near the limit.
// A request with no visitor address is the Mac itself (health check, warm-up
// after an update): never limited.
//
// Memory only, on purpose: a restart forgets everyone, which is the safe
// direction, and nothing about a visitor is written anywhere.

export const MAX_PAGES = 60;
export const WINDOW_MS = 60_000;
export const BLOCK_MS = 5 * 60_000;
/** Forget an address this long after its last page. */
const IDLE_MS = 10 * 60_000;
/** Never track more than this many addresses at once. */
const MAX_TRACKED = 20_000;

/** A page's path, not a file, an asset or an API call. Same test as lib/mobile/sections/traffic.ts. */
export function isPagePath(path) {
  if (path.startsWith("/_next/") || path.startsWith("/api/")) return false;
  return !/\.(?:png|jpe?g|webp|avif|svg|ico|css|js|map|woff2?|ttf|txt|xml|json|pdf)$/i.test(path);
}

export function createRateLimit(options = {}) {
  const max = options.max ?? MAX_PAGES;
  const windowMs = options.windowMs ?? WINDOW_MS;
  const blockMs = options.blockMs ?? BLOCK_MS;
  /** address -> { times: number[], blockedUntil: number, robotDay: string } */
  const seen = new Map();
  let lastSweep = 0;

  function sweep(now) {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [key, v] of seen) {
      const last = v.times.length ? v.times[v.times.length - 1] : 0;
      if (now - last > IDLE_MS && now > v.blockedUntil) seen.delete(key);
    }
  }

  /**
   * Call once when a request arrives.
   * Returns { limited, robot, retryAfter }: `limited` means answer 429 and do
   * not serve; `robot` means this address has gone over the limit recently, so
   * the access log should mark the line as a robot's.
   */
  function check({ address, path, background = false, now = Date.now() }) {
    if (!address) return { limited: false, robot: false, retryAfter: 0 };
    sweep(now);
    let v = seen.get(address);
    if (!v) {
      if (seen.size >= MAX_TRACKED) return { limited: false, robot: false, retryAfter: 0 };
      v = { times: [], blockedUntil: 0 };
      seen.set(address, v);
    }
    const counts = !background && isPagePath(path);
    if (now < v.blockedUntil) {
      return { limited: counts, robot: true, retryAfter: Math.ceil((v.blockedUntil - now) / 1000) };
    }
    if (!counts) return { limited: false, robot: v.blockedUntil > 0, retryAfter: 0 };

    while (v.times.length && now - v.times[0] >= windowMs) v.times.shift();
    v.times.push(now);
    if (v.times.length > max) {
      v.blockedUntil = now + blockMs;
      v.times = [now];
      return { limited: true, robot: true, retryAfter: Math.ceil(blockMs / 1000) };
    }
    return { limited: false, robot: v.blockedUntil > 0, retryAfter: 0 };
  }

  return { check, get size() { return seen.size; } };
}
