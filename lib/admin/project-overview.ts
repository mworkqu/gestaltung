// The admin's one-page view of a client's project (/dashboard/projects/<id>):
// one card per Studio step (idea, parts, wiring, 3D design, print, code, get it
// made). A step the client never reached is `reached: false` and the page greys
// its card out. Pure: the stored project row goes in, plain card data comes out.
//
// The Studio document (projects.studio) is read loosely on purpose, never
// through the strict schema: an old or half-written document must still show
// whatever it holds. A project made in the older workspace keeps its work in
// projects.brief / bom / netlist, so those count as reached too.

import { STEP_IDS, type StepId } from "@/lib/studio/palette";

export type OverviewProject = {
  brief: unknown;
  notes: string | null;
  build_route: string | null;
  studio: unknown;
  bom?: unknown;
  netlist?: unknown;
  firmware?: unknown;
};

export type OverviewInquiry = {
  id: string;
  name: string | null;
  phone: string | null;
  status: string | null;
  final_quote_qar: number | null;
  created_at: string | null;
};

export type OverviewCadRun = { status: string | null; request: string | null; error: string | null; created_at: string | null };

export type ProjectOverview = {
  /** The Studio step the client was last on, when the document recorded it. */
  lastStep: StepId | null;
  /** How many of the seven steps hold something. */
  reachedCount: number;
  idea: {
    reached: boolean;
    written: string | null;
    oneLine: string | null;
    goal: string | null;
    howItWorks: string | null;
    features: string[];
    answers: { key: string; value: string }[];
  };
  parts: { reached: boolean; items: { label: string; reason: string | null; auto: boolean }[]; legacyLines: number };
  wiring: {
    reached: boolean;
    nets: number;
    connections: number;
    ticked: number;
    checks: { id: string; ok: boolean; text: string }[];
    legacy: boolean;
  };
  enclosure: {
    reached: boolean;
    template: string | null;
    versions: number;
    mechParts: number;
    designs: { id: string; archetype: string; status: string; why: string | null; previewPath: string | null; chosen: boolean }[];
    cadRuns: OverviewCadRun[];
  };
  print: {
    reached: boolean;
    rows: { name: string; material: string; count: number; grams: number; printable: boolean }[];
    grams: number;
    plates: number | null;
  };
  code: { reached: boolean; board: string | null; code: string | null };
  make: { reached: boolean; buildRoute: string | null; inquiries: OverviewInquiry[] };
};

function obj(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function str(v: unknown): string | null {
  return typeof v === "string" && v.trim().length > 0 ? v : null;
}
function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** What the client typed, wherever it was stored (the same order the phone dashboard reads it in). */
function writtenIdea(p: OverviewProject, studio: Record<string, unknown>): string | null {
  const direct = str(p.brief);
  if (direct) return direct;
  for (const k of ["text", "idea", "description", "en", "ar"]) {
    const s = str(obj(p.brief)[k]);
    if (s) return s;
  }
  return str(p.notes) ?? str(obj(studio.answers).idea);
}

export function buildProjectOverview(
  p: OverviewProject,
  extra: { inquiries: OverviewInquiry[]; cadRuns: OverviewCadRun[]; locale: "en" | "ar" }
): ProjectOverview {
  const studio = obj(p.studio);
  const spec = obj(studio.spec);
  const understanding = obj(spec.understanding);

  const written = writtenIdea(p, studio);
  const oneLine = str(spec.oneLine);
  const answers = Object.entries(obj(studio.answers))
    .filter(([k]) => k !== "idea")
    .map(([key, value]) => ({ key, value: str(value) ?? "" }))
    .filter((a) => a.value)
    .sort((a, b) => a.key.localeCompare(b.key));
  const idea = {
    reached: Boolean(written || oneLine || answers.length),
    written,
    oneLine,
    goal: str(understanding.goal),
    howItWorks: str(understanding.howItWorks),
    features: arr(spec.features).map(str).filter((s): s is string => !!s),
    answers,
  };

  const items = arr(studio.components).map((raw) => {
    const c = obj(raw);
    return { label: str(c.label) ?? str(c.partId) ?? "?", reason: str(c.reason), auto: c.auto === true };
  });
  const legacyLines = arr(obj(p.bom).lines).length;
  const parts = { reached: items.length > 0 || legacyLines > 0, items, legacyLines };

  const nets = arr(obj(studio.netlist).nets);
  const legacyNetlist = Object.keys(obj(p.netlist)).length > 0;
  const wiring = {
    reached: nets.length > 0 || legacyNetlist,
    nets: nets.length,
    connections: nets.reduce<number>((n, net) => n + arr(obj(net).pins).length, 0),
    ticked: arr(studio.wiringTicks).length,
    checks: arr(studio.checks).map((raw, i) => {
      const c = obj(raw);
      return { id: str(c.id) ?? `check_${i}`, ok: c.ok === true, text: str(c.plain) ?? "" };
    }),
    legacy: nets.length === 0 && legacyNetlist,
  };

  const product = obj(studio.product);
  const chosenId = str(product.chosenId);
  const designs = arr(product.designs).map((raw, i) => {
    const d = obj(raw);
    const id = str(d.id) ?? `design_${i}`;
    return {
      id,
      archetype: str(d.archetype) ?? "",
      status: str(d.status) ?? "",
      why: str(obj(d.why)[extra.locale]) ?? str(obj(d.why).en),
      previewPath: str(d.previewPath),
      chosen: id === chosenId,
    };
  });
  const enclosureSpec = obj(studio.enclosure);
  const mechParts = arr(studio.mech).length;
  const enclosure = {
    reached: Object.keys(enclosureSpec).length > 0 || designs.length > 0 || mechParts > 0 || extra.cadRuns.length > 0,
    template: str(enclosureSpec.template),
    versions: arr(studio.enclosureVersions).length,
    mechParts,
    designs,
    cadRuns: extra.cadRuns,
  };

  const printed = obj(studio.printed);
  const rows = arr(printed.rows).map((raw) => {
    const r = obj(raw);
    const name = obj(r.name);
    return {
      name: str(name[extra.locale]) ?? str(name.en) ?? str(r.key) ?? "?",
      material: str(r.material) ?? "",
      count: num(r.count) || 1,
      grams: num(r.grams),
      printable: r.printable !== false,
    };
  });
  const print = {
    reached: rows.length > 0,
    rows,
    grams: num(printed.grams),
    plates: typeof printed.plates === "number" ? printed.plates : null,
  };

  const fw = Object.keys(obj(studio.firmware)).length ? obj(studio.firmware) : obj(p.firmware);
  const codeText = str(fw.code);
  const code = { reached: Boolean(codeText), board: str(fw.board), code: codeText };

  const make = {
    reached: extra.inquiries.length > 0 || Boolean(p.build_route),
    buildRoute: p.build_route,
    inquiries: extra.inquiries,
  };

  const last = str(studio.lastStep);
  const lastStep = (STEP_IDS as readonly string[]).includes(last ?? "") ? (last as StepId) : null;
  const reachedCount = [idea, parts, wiring, enclosure, print, code, make].filter((c) => c.reached).length;

  return { lastStep, reachedCount, idea, parts, wiring, enclosure, print, code, make };
}
