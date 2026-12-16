// The owner's internal quote pack (migration 0119). Pure.
//
// Opus picks store parts by sku; the prices and totals here come from the
// store catalogue, never from the model's own sums. Only the owner sees this
// (dashboard and his email); the client page never reads it.

export type CatalogueItem = { sku: string; name: string; category: string; unit_price: number; stock_status: string };

export type QuotePack = {
  summary: string;
  store_parts: { sku: string; name: string; qty: number; unit_qar: number; line_qar: number; why: string; stock: string }[];
  unknown_skus: string[];
  buy_elsewhere: { name: string; qty: number; est_unit_qar: number; why: string }[];
  made_parts: { name: string; method: string; est_grams: number; est_print_hours: number }[];
  hours: { design: number; build: number; assembly_test: number; software: number; total: number };
  risks: string[];
  ask_on_whatsapp: string[];
  quote_notes: string;
  totals: { store_qar: number; elsewhere_qar: number; parts_qar: number };
};

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, max = 100000) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.round(n * 100) / 100, max) : 0;
};
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object").slice(0, 40) : []);
const strs = (v: unknown, n: number) => (Array.isArray(v) ? v.map((x) => str(x, 240)).filter(Boolean).slice(0, n) : []);
const qar = (n: number) => Math.round(n * 100) / 100;

/** The catalogue as the prompt sees it: one line per part. */
export function catalogueText(items: CatalogueItem[]): string {
  return items.map((p) => `${p.sku} | ${p.name.replace(/[|\n]/g, " ").slice(0, 90)} | ${p.category} | ${p.unit_price} | ${p.stock_status}`).join("\n");
}

/** Claude's raw pack → the stored pack, priced from the catalogue. */
export function buildPack(raw: Record<string, unknown>, catalogue: CatalogueItem[]): QuotePack {
  const bySku = new Map(catalogue.map((p) => [p.sku.toLowerCase(), p]));
  const unknown: string[] = [];
  const store_parts: QuotePack["store_parts"] = [];
  for (const r of arr(raw.store_parts)) {
    const sku = str(r.sku, 80);
    const p = bySku.get(sku.toLowerCase());
    if (!p) {
      if (sku) unknown.push(sku);
      continue;
    }
    const qty = Math.max(1, Math.round(num(r.qty, 10000)));
    store_parts.push({ sku: p.sku, name: p.name, qty, unit_qar: p.unit_price, line_qar: qar(p.unit_price * qty), why: str(r.why, 160), stock: p.stock_status });
  }
  const buy_elsewhere = arr(raw.buy_elsewhere).map((r) => ({ name: str(r.name, 120), qty: Math.max(1, Math.round(num(r.qty, 10000))), est_unit_qar: num(r.est_unit_qar), why: str(r.why, 160) })).filter((r) => r.name);
  const made_parts = arr(raw.made_parts).map((r) => ({ name: str(r.name, 120), method: str(r.method, 80), est_grams: num(r.est_grams), est_print_hours: num(r.est_print_hours, 1000) })).filter((r) => r.name);
  const h = (raw.hours && typeof raw.hours === "object" ? raw.hours : {}) as Record<string, unknown>;
  const hours = { design: num(h.design, 1000), build: num(h.build, 1000), assembly_test: num(h.assembly_test, 1000), software: num(h.software, 1000), total: 0 };
  hours.total = qar(hours.design + hours.build + hours.assembly_test + hours.software);
  const store_qar = qar(store_parts.reduce((s, p) => s + p.line_qar, 0));
  const elsewhere_qar = qar(buy_elsewhere.reduce((s, p) => s + p.est_unit_qar * p.qty, 0));
  return {
    summary: str(raw.summary, 500),
    store_parts,
    unknown_skus: unknown.slice(0, 20),
    buy_elsewhere,
    made_parts,
    hours,
    risks: strs(raw.risks, 8),
    ask_on_whatsapp: strs(raw.ask_on_whatsapp, 5),
    quote_notes: str(raw.quote_notes, 600),
    totals: { store_qar, elsewhere_qar, parts_qar: qar(store_qar + elsewhere_qar) },
  };
}

/** Short lines for the owner's email. */
export function packLines(p: QuotePack): string[] {
  return [
    p.summary,
    `Parts: ${p.totals.parts_qar} QAR (store ${p.totals.store_qar} QAR for ${p.store_parts.length} lines, elsewhere about ${p.totals.elsewhere_qar} QAR).`,
    `Hours: ${p.hours.total} (design ${p.hours.design}, build ${p.hours.build}, assembly and test ${p.hours.assembly_test}, software ${p.hours.software}).`,
    p.made_parts.length ? `Made in house: ${p.made_parts.map((m) => `${m.name} (${m.method}${m.est_grams ? `, ~${m.est_grams} g` : ""})`).join("; ")}.` : "",
    p.ask_on_whatsapp.length ? `Ask on WhatsApp: ${p.ask_on_whatsapp.join(" / ")}` : "",
    p.risks.length ? `Risks: ${p.risks.join("; ")}` : "",
    p.quote_notes,
  ].filter(Boolean);
}
