/**
 * The owner report that goes with every idea summary: the lead message saved
 * to `inquiries` and e-mailed to the owner. English, plain lines. It carries
 * what the customer never sees — the expected project total for the size and
 * the next action — both picked by rule here, never by a model.
 */

import type { EvaluationSettings, SizeId } from "@/lib/evaluation/settings";
import { formatQar } from "@/lib/format/money";

import type { Intake } from "./intake";
import type { IntakePath } from "./route";
import type { IdeaSummary } from "./summary";

const qar = (n: number) => formatQar(n, "en", { decimals: 0 });

const PATH_LABEL: Record<IntakePath, string> = {
  parts: "Parts only",
  circuit: "A circuit only",
  make: "Make my file",
  product: "A full product",
};

const SIZE_LABEL: Record<SizeId, string> = { spark: "Spark", build: "Build", lab: "Lab", launch: "Launch" };

export type NextAction = "call_launch" | "review_card" | "wait_for_payment";

/** What the owner should do next. Launch always gets a call; a Lab card is worth a look before they pay. */
export function nextAction(size: SizeId): NextAction {
  if (size === "launch") return "call_launch";
  if (size === "lab") return "review_card";
  return "wait_for_payment";
}

const ACTION_TEXT: Record<NextAction, string> = {
  call_launch: "Call them. This is a product to be sold: offer an engineer hour.",
  review_card: "Read the idea card before they pay; it is a large build.",
  wait_for_payment: "Nothing yet. The report offer is on their screen.",
};

export function ownerReportText(input: {
  projectName: string;
  link: string | null;
  brief: string;
  intake: Intake | null;
  summary: IdeaSummary | null;
  settings: EvaluationSettings;
}): string {
  const { projectName, link, brief, intake, summary, settings } = input;
  const lines: (string | null)[] = [
    `Idea summary: ${summary?.name || projectName}${link ? ` — ${link}` : ""}`,
    `Project: ${projectName}${link ? ` — ${link}` : ""}`,
    intake ? `Path: ${PATH_LABEL[intake.path]} (${intake.reason.replace(/_/g, " ")})` : null,
  ];
  if (summary) {
    const band = settings.expected_qar[summary.size];
    const c = summary.counts;
    lines.push(
      `Size: ${SIZE_LABEL[summary.size]}${intake?.forSale ? " (will be sold)" : ""}`,
      `Report price shown: ${qar(summary.reportQar)}`,
      `Expected project total for this size (internal): ${qar(band.min)}${band.max === null ? " and above" : ` to ${qar(band.max)}`}`,
      `Build: ${c.controllers} controller, ${c.sensors} sensors, ${c.movers} moving parts, ${c.outputs} outputs`,
      summary.notes.length ? `Needs a person: ${summary.notes.map((n) => n.replace(/_/g, " ")).join(", ")}` : null,
      `Next: ${ACTION_TEXT[nextAction(summary.size)]}`,
    );
  }
  const files = intake?.files ?? [];
  return [
    lines.filter(Boolean).join("\n"),
    files.length ? `Files:\n${files.map((f) => `- quote-uploads/${f.path}`).join("\n")}` : null,
    brief.trim() ? `Notes:\n${brief.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 8000);
}
