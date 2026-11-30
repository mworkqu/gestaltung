/**
 * What the front door learned about a project, stored in projects.spec.intake
 * (a jsonb key, so no migration): the path the visitor confirmed, why it was
 * suggested, whether the product will be sold, the files they attached and
 * when they left a contact. Pure reader — anything malformed reads as absent.
 */

import { projectFiles, type ProjectFile } from "@/lib/leads/project-files";

import { isIntakePath, type IntakePath, type IntakeReason } from "./route";

export type Intake = {
  path: IntakePath;
  reason: IntakeReason | "chosen";
  /** The visitor said the product will be sold to others: a Launch project. */
  forSale: boolean;
  files: ProjectFile[];
  /** ISO time the path was confirmed. */
  at: string;
  /** ISO time a WhatsApp number was left for the idea summary; null until then. */
  contactAt: string | null;
};

const REASONS = ["design_file", "make_words", "circuit_words", "parts_words", "idea", "chosen"] as const;

const iso = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

export function readIntake(spec: unknown): Intake | null {
  const raw = spec && typeof spec === "object" ? (spec as Record<string, unknown>).intake : null;
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!isIntakePath(o.path)) return null;
  return {
    path: o.path,
    reason: (REASONS as readonly unknown[]).includes(o.reason) ? (o.reason as Intake["reason"]) : "chosen",
    forSale: o.forSale === true,
    files: projectFiles(o.files),
    at: iso(o.at) ?? new Date(0).toISOString(),
    contactAt: iso(o.contactAt),
  };
}

export function newIntake(input: {
  path: IntakePath;
  reason: Intake["reason"];
  forSale?: boolean;
  files?: ProjectFile[];
  now: Date;
}): Intake {
  return {
    path: input.path,
    reason: input.reason,
    forSale: input.forSale === true,
    files: input.files ?? [],
    at: input.now.toISOString(),
    contactAt: null,
  };
}
