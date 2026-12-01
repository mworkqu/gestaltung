/**
 * Evaluation settings: the owner's prices for the paid project report and the
 * engineer's hour, read from store_settings.evaluation with defaults in code,
 * so the site works before the row exists. Pure — no Supabase, no React.
 *
 * Owner decisions (2026-11-30): four project sizes named for the project, not
 * the person; report QAR 10 / 25 / 50 / 50; a circuit-only report QAR 10; no
 * paid report is ever below QAR 10; engineer QAR 250 per hour; the report
 * price comes off an order placed within 30 days. `expected_qar` is the
 * owner's internal expectation of a whole project per size — it is shown in
 * the owner report only and NEVER to a customer.
 */

export const EVALUATION_SETTINGS_KEY = "evaluation";
/** The owner's expected totals live in their own row, hidden from customers by the read policy (migration 0117). */
export const EVALUATION_INTERNAL_KEY = "evaluation_internal";

/** No paid report may cost less than this, whatever the stored row says. */
export const MIN_REPORT_QAR = 10;

export const SIZE_IDS = ["spark", "build", "lab", "launch"] as const;
export type SizeId = (typeof SIZE_IDS)[number];

export type ExpectedBand = { min: number; max: number | null };

export type EvaluationSettings = {
  report_qar: Record<SizeId, number>;
  circuit_report_qar: number;
  engineer_hour_qar: number;
  order_credit_days: number;
  /** Where a CNC job and a laser job start (owner, 2026-12-02). A starting price, never a quote. */
  cnc_start_qar: number;
  laser_start_qar: number;
  expected_qar: Record<SizeId, ExpectedBand>;
};

export const DEFAULT_EVALUATION_SETTINGS: EvaluationSettings = {
  report_qar: { spark: 10, build: 25, lab: 50, launch: 50 },
  circuit_report_qar: 10,
  engineer_hour_qar: 250,
  order_credit_days: 30,
  cnc_start_qar: 400,
  laser_start_qar: 300,
  expected_qar: {
    spark: { min: 500, max: 1000 },
    build: { min: 1000, max: 5000 },
    lab: { min: 5000, max: 10000 },
    launch: { min: 10000, max: null },
  },
};

const num = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), min), max) : fallback;
};

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function band(v: unknown, fallback: ExpectedBand): ExpectedBand {
  const o = obj(v);
  const min = num(o.min, fallback.min, 0, 10_000_000);
  const max = o.max === null ? null : num(o.max, fallback.max ?? -1, 0, 10_000_000);
  // A band whose top is below its bottom is a typo: keep the default.
  if (max !== null && (max < 0 || max < min)) return fallback.max === null ? { min, max: null } : fallback;
  return { min, max };
}

/**
 * Settings from the stored jsonb: defaults filled in, every price clamped to the
 * QAR 10 floor. `internal` is the hidden row; without it the expected amounts
 * are the defaults (or what an older single row carried).
 */
export function readEvaluationSettings(value: unknown, internal?: unknown): EvaluationSettings {
  const v = obj(value);
  const d = DEFAULT_EVALUATION_SETTINGS;
  const report = obj(v.report_qar);
  const hidden = obj(obj(internal).expected_qar);
  const expected = Object.keys(hidden).length > 0 ? hidden : obj(v.expected_qar);
  const price = (x: unknown, fallback: number) => num(x, fallback, MIN_REPORT_QAR, 100_000);

  return {
    report_qar: {
      spark: price(report.spark, d.report_qar.spark),
      build: price(report.build, d.report_qar.build),
      lab: price(report.lab, d.report_qar.lab),
      launch: price(report.launch, d.report_qar.launch),
    },
    circuit_report_qar: price(v.circuit_report_qar, d.circuit_report_qar),
    engineer_hour_qar: num(v.engineer_hour_qar, d.engineer_hour_qar, 1, 100_000),
    order_credit_days: num(v.order_credit_days, d.order_credit_days, 0, 365),
    cnc_start_qar: num(v.cnc_start_qar, d.cnc_start_qar, 1, 100_000),
    laser_start_qar: num(v.laser_start_qar, d.laser_start_qar, 1, 100_000),
    expected_qar: {
      spark: band(expected.spark, d.expected_qar.spark),
      build: band(expected.build, d.expected_qar.build),
      lab: band(expected.lab, d.expected_qar.lab),
      launch: band(expected.launch, d.expected_qar.launch),
    },
  };
}

// ── The owner's edit form (dashboard) ───────────────────────────────────────

export type EvaluationEdit =
  | { ok: true; prices: Omit<EvaluationSettings, "expected_qar">; expected: Record<SizeId, ExpectedBand> | null }
  | { ok: false; bad: string[] };

/**
 * Check what the owner typed. Field names: report_<size>, circuit_report,
 * engineer_hour, credit_days, cnc_start, laser_start, and (only when `withExpected`) exp_<size>_min /
 * exp_<size>_max, where an empty max means "and above". Nothing is clamped
 * silently: a report price under QAR 10, a negative number, a fraction or a
 * band whose top is below its bottom is named in `bad` and nothing is saved.
 */
export function checkEvaluationEdit(fields: Record<string, string | undefined>, withExpected: boolean): EvaluationEdit {
  const bad: string[] = [];
  const whole = (name: string, min: number, max: number): number => {
    const raw = (fields[name] ?? "").trim();
    const n = Number(raw);
    if (!raw || !Number.isInteger(n) || n < min || n > max) {
      bad.push(name);
      return min;
    }
    return n;
  };
  const report_qar = Object.fromEntries(SIZE_IDS.map((id) => [id, whole(`report_${id}`, MIN_REPORT_QAR, 100_000)])) as Record<SizeId, number>;
  const prices = {
    report_qar,
    circuit_report_qar: whole("circuit_report", MIN_REPORT_QAR, 100_000),
    engineer_hour_qar: whole("engineer_hour", 1, 100_000),
    order_credit_days: whole("credit_days", 0, 365),
    cnc_start_qar: whole("cnc_start", 1, 100_000),
    laser_start_qar: whole("laser_start", 1, 100_000),
  };
  let expected: Record<SizeId, ExpectedBand> | null = null;
  if (withExpected) {
    expected = {} as Record<SizeId, ExpectedBand>;
    for (const id of SIZE_IDS) {
      const min = whole(`exp_${id}_min`, 0, 10_000_000);
      const rawMax = (fields[`exp_${id}_max`] ?? "").trim();
      const max = rawMax === "" ? null : whole(`exp_${id}_max`, 0, 10_000_000);
      if (max !== null && max < min && !bad.includes(`exp_${id}_max`)) bad.push(`exp_${id}_max`);
      expected[id] = { min, max };
    }
  }
  return bad.length ? { ok: false, bad } : { ok: true, prices, expected };
}
