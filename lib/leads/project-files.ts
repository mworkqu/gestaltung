// The attachments of a project brief (/projects/new, source project_brief) and
// of the older "Order a project" request (source project_request). The browser uploads
// each file straight to the private quote-uploads bucket as <uuid>/<safe name>
// (the only shape that bucket's insert policy, migration 0104, accepts) and then
// posts the paths with the lead. Pure: shared by the form and /api/store-lead,
// so both apply the same limits.

import { QUOTE_BUCKET } from "@/lib/design/constants";
import { isAllowedQuoteStoragePath } from "@/lib/design/quote-paths";

export const PROJECT_MAX_FILES = 5;
export const PROJECT_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB each
/**
 * The project brief (/projects/new) takes bigger files: 20 MB each. The
 * quote-uploads bucket itself caps a file at 50 MB (migrations 0012 / 0104).
 */
export const BRIEF_MAX_FILE_BYTES = 20 * 1024 * 1024;

export type ProjectFile = {
  /** Object key inside quote-uploads: `<uuid>/<safe name>`. */
  path: string;
  /** The name the visitor's file had (shown to the owner), capped at 120. */
  name: string;
  /** Bytes as the browser reported them; createLead re-checks against storage. */
  size: number;
};

/** Why a picked file cannot be attached, or null when it can. */
export function projectFileProblem(
  file: { size: number },
  alreadyPicked: number,
  maxBytes: number = PROJECT_MAX_FILE_BYTES,
): "too_many" | "too_large" | "empty" | null {
  if (alreadyPicked >= PROJECT_MAX_FILES) return "too_many";
  if (file.size > maxBytes) return "too_large";
  if (file.size <= 0) return "empty";
  return null;
}

/** The posted `files` value → at most five attachments with an uploader-shaped path and an allowed size; the rest is dropped. */
export function projectFiles(raw: unknown, maxBytes: number = PROJECT_MAX_FILE_BYTES): ProjectFile[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectFile[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (out.length >= PROJECT_MAX_FILES) break;
    if (v === null || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const size = Number(o.size);
    if (!isAllowedQuoteStoragePath(QUOTE_BUCKET, o.path, null)) continue;
    const path = o.path as string;
    if (seen.has(path)) continue;
    if (!Number.isFinite(size) || size <= 0 || size > maxBytes) continue;
    seen.add(path);
    const fallback = path.split("/").pop() ?? "file";
    // One line, no control characters: the name is written into the stored message.
    const name = String(o.name ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 120) || fallback;
    out.push({ path, name, size: Math.trunc(size) });
  }
  return out;
}

/** `quote-uploads/<path>`: how a stored file is named in the lead message (lib/admin/lead-parse.ts reads it back). */
export function projectFileRef(file: ProjectFile): string {
  return `${QUOTE_BUCKET}/${file.path}`;
}
