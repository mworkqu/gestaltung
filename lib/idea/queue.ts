// The idea-page queue rules (migration 0119). Pure.
//
// Fast lane: with the payment switch on (store_settings 'idea_payment'), a free
// concept page waits FREE_WAIT_HOURS after the client's answers; a page whose
// 10 QAR Fawran payment the owner approved (paid_at) goes first, at once.
// Switch off (an event): every answered page is built at once, oldest first.
// A page put back after a failed step (retry_at) waits until then.

export const PAYMENT_KEY = "idea_payment";
export const FAST_PRICE_QAR = 10;
export const FREE_WAIT_HOURS = 24;
const HOUR = 3600 * 1000;

export type QueueRow = { id: string; attempts: number; answered_at: string | null; paid_at?: string | null; retry_at?: string | null };

/** The switch's stored value → on/off. No row, or anything unreadable = off (everyone at once). */
export function paymentOn(value: unknown): boolean {
  return !!value && typeof value === "object" && (value as { enabled?: unknown }).enabled === true;
}

/** When a free page may start: FREE_WAIT_HOURS after the answers. */
export function freeReadyAt(answeredAt: string | null): Date | null {
  if (!answeredAt) return null;
  const t = Date.parse(answeredAt);
  return Number.isFinite(t) ? new Date(t + FREE_WAIT_HOURS * HOUR) : null;
}

/** May this answered page be built now? */
export function buildable(row: QueueRow, payment: boolean, now: number): boolean {
  if (row.retry_at && Date.parse(row.retry_at) > now) return false;
  if (!payment || row.paid_at) return true;
  const free = freeReadyAt(row.answered_at);
  return !!free && free.getTime() <= now;
}

/** The next page to build: paid ones first (oldest payment first), then oldest answers. */
export function pickNext(rows: QueueRow[], payment: boolean, now: number): QueueRow | null {
  const ok = rows.filter((r) => buildable(r, payment, now));
  const paid = ok.filter((r) => r.paid_at).sort((a, b) => Date.parse(a.paid_at ?? "") - Date.parse(b.paid_at ?? ""));
  const rest = ok.filter((r) => !r.paid_at).sort((a, b) => Date.parse(a.answered_at ?? "") - Date.parse(b.answered_at ?? ""));
  return paid[0] ?? rest[0] ?? null;
}

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|heif)$/i;

/**
 * The brief's image attachments: the lead message lists them as
 * "- quote-uploads/<uuid>/<name>" (lib/leads/save.ts composeProject). Paths
 * inside the bucket, at most five; other files (PDF, CAD) are left out.
 */
export function imagePaths(message: string): string[] {
  const head = message.split("Notes:")[0] ?? "";
  const out: string[] = [];
  for (const m of head.matchAll(/^- quote-uploads\/([0-9a-f-]{36}\/[^\s/][^\n]*)$/gim)) {
    const path = m[1].trim();
    if (IMAGE_EXT.test(path) && !path.includes("..")) out.push(path);
  }
  return out.slice(0, 5);
}
