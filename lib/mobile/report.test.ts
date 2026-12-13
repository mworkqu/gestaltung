import { describe, expect, it } from "vitest";

import { daily, delta, lastDays, money, num, pct } from "@/lib/mobile/report";
import { buildCad } from "@/lib/mobile/sections/cad";
import { buildChampions } from "@/lib/mobile/sections/champions";
import { buildOrders, stageTimings } from "@/lib/mobile/sections/orders";
import { buildPeople } from "@/lib/mobile/sections/people";
import { buildSourcing, priceMoves } from "@/lib/mobile/sections/sourcing";
import { buildStore } from "@/lib/mobile/sections/store";
import {
  buildTraffic,
  countedViews,
  isPageView,
  isProbe,
  MEASURED,
  parseAccessLog,
  whereTheyStop,
  newProjectVisits,
  flagGhostVisits,
  flagBurstVisits,
  type AccessEntry,
} from "@/lib/mobile/sections/traffic";

// A fixed "now" so every window is deterministic. Mid-afternoon in Doha, so a
// day bucket cannot straddle midnight by accident.
const NOW = Date.parse("2026-11-23T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

describe("report helpers", () => {
  it("formats money without inventing decimals", () => {
    expect(money(1250)).toBe("1,250");
    expect(money(1250.5)).toBe("1,250.50");
  });

  it("reads Postgres numerics that arrive as strings", () => {
    expect(num("12.50")).toBe(12.5);
    expect(num(null)).toBe(0);
    expect(num("not a number")).toBe(0);
  });

  it("has no delta to show when there is nothing to compare", () => {
    expect(delta(0, 0)).toBeUndefined();
    expect(delta(5, 0)).toBe("+5");
    expect(delta(10, 5)).toBe("+100%");
    expect(delta(5, 10)).toBe("-50%");
  });

  it("gives a percentage only when the whole is real", () => {
    expect(pct(1, 4)).toBe("25%");
    expect(pct(1, 0)).toBe("—");
  });

  it("zero-fills every day in the window", () => {
    const points = daily([{ at: ago(1) }, { at: ago(1) }, { at: ago(3) }], 5, NOW);
    expect(points).toHaveLength(5);
    expect(points.map((p) => p.y)).toEqual([0, 1, 0, 2, 0]);
    expect(points[4].x).toBe(lastDays(1, NOW)[0]);
  });

  it("sums a weight instead of counting when asked", () => {
    const points = daily([{ at: ago(0), weight: 10 }, { at: ago(0), weight: 5 }], 2, NOW);
    expect(points[1].y).toBe(15);
  });

  it("ignores rows outside the window and rows with no date", () => {
    const points = daily([{ at: ago(99) }, { at: null }, { at: "nonsense" }], 3, NOW);
    expect(points.every((p) => p.y === 0)).toBe(true);
  });
});

describe("store section", () => {
  const part = (over: Partial<Parameters<typeof buildStore>[0]["parts"][number]> = {}) => ({
    id: "p1",
    sku: "SKU1",
    name: "Servo",
    category: "motors",
    store_category: null,
    unit_price: 100,
    landed_cost_qar: 60,
    lead_time_class: "stock",
    stock_status: "in_stock",
    is_published: true,
    merged_into: null,
    is_test: null,
    in_own_stock: true,
    created_at: ago(2),
    ...over,
  });

  it("leaves merged duplicates and test products out of every figure", () => {
    const section = buildStore({
      parts: [part(), part({ id: "p2", merged_into: "p1" }), part({ id: "p3", is_test: true })],
      ownStock: [],
      orderItems: [],
      signals: [],
      windowDays: 30,
      now: NOW,
    });
    expect(section.tiles.find((t) => t.label === "Published products")?.value).toBe("1");
  });

  it("warns when own stock is down to the last few", () => {
    const section = buildStore({
      parts: [part()],
      ownStock: [{ part_id: "p1", qty: 2 }],
      orderItems: [],
      signals: [],
      windowDays: 30,
      now: NOW,
    });
    const low = section.tiles.find((t) => t.label === "Low stock");
    expect(low?.value).toBe("1");
    expect(low?.tone).toBe("warn");
    expect(section.notes.some((n) => n.includes("down to"))).toBe(true);
  });

  it("says where a missing delivery class is actually fixed, since no screen sets it", () => {
    const section = buildStore({
      parts: [part({ lead_time_class: null })],
      ownStock: [],
      orderItems: [],
      signals: [],
      windowDays: 30,
      now: NOW,
    });
    const note = section.notes.find((n) => n.includes("no delivery time"));
    expect(note).toContain("no admin screen");
    expect(note).toContain("parts.lead_time_class");
    expect(note).toContain("3_5_days");
  });

  it("ranks best sellers by units and by revenue separately", () => {
    const section = buildStore({
      parts: [part(), part({ id: "p2", name: "Resistor" })],
      ownStock: [],
      orderItems: [
        { order_id: "o1", part_id: "p2", part_sku: "SKU2", part_name: "Resistor", quantity: 100, line_total_qar: 50, created_at: ago(1) },
        { order_id: "o2", part_id: "p1", part_sku: "SKU1", part_name: "Servo", quantity: 2, line_total_qar: 200, created_at: ago(1) },
      ],
      windowDays: 30,
      signals: [],
      now: NOW,
    });
    const units = section.tables.find((t) => t.title === "Best sellers by units");
    const revenue = section.tables.find((t) => t.title === "Best sellers by revenue");
    expect(units?.rows[0][0]).toBe("Resistor");
    expect(revenue?.rows[0][0]).toBe("Servo");
  });

  it("counts a product that has never been in an order", () => {
    const section = buildStore({
      parts: [part(), part({ id: "p2" })],
      ownStock: [],
      orderItems: [{ order_id: "o1", part_id: "p1", part_sku: null, part_name: "Servo", quantity: 1, line_total_qar: 10, created_at: ago(1) }],
      signals: [],
      windowDays: 30,
      now: NOW,
    });
    expect(section.tiles.find((t) => t.label === "Never ordered")?.value).toBe("1");
  });

  it("lists every product by category, drafts included", () => {
    const section = buildStore({
      parts: [
        part({ id: "p1", name: "Servo", category: "motors" }),
        part({ id: "p2", name: "Resistor", category: "passives" }),
        part({ id: "p3", name: "Draft part", category: "motors", is_published: false }),
      ],
      ownStock: [{ part_id: "p1", qty: 4 }],
      orderItems: [],
      signals: [],
      windowDays: 30,
      now: NOW,
    });
    const list = section.tables.find((t) => t.title === "Every product");
    expect(list?.columns).toEqual(["Product", "Category", "Price", "Cost", "Stock", "Status"]);
    // motors before passives, and inside motors "Draft part" before "Servo".
    expect(list?.rows.map((r) => r[0])).toEqual(["Draft part", "Servo", "Resistor"]);
    expect(list?.rows[1]).toEqual(["Servo", "motors", "100", "60", "4", "in stock"]);
    expect(list?.rows[0][5]).toBe("draft");
  });

  it("leaves merged and test products out of the list", () => {
    const section = buildStore({
      parts: [part({ id: "p1" }), part({ id: "p2", merged_into: "p1" }), part({ id: "p3", is_test: true })],
      ownStock: [],
      orderItems: [],
      signals: [],
      windowDays: 30,
      now: NOW,
    });
    expect(section.tables.find((t) => t.title === "Every product")?.rows).toHaveLength(1);
  });

  it("caps the list at a hundred and says how many are not shown", () => {
    const parts = Array.from({ length: 142 }, (_, i) =>
      part({ id: `p${i}`, name: `Part ${String(i).padStart(3, "0")}` }),
    );
    const section = buildStore({ parts, ownStock: [], orderItems: [], signals: [], windowDays: 30, now: NOW });
    expect(section.tables.find((t) => t.title === "Every product")?.rows).toHaveLength(100);
    expect(section.notes.some((n) => n.includes("first 100 of 142"))).toBe(true);
  });

  it("says so rather than showing a zero when a product has no price or stock", () => {
    const section = buildStore({
      parts: [part({ unit_price: null, landed_cost_qar: null, in_own_stock: false, store_category: null, category: null })],
      ownStock: [],
      orderItems: [],
      signals: [],
      windowDays: 30,
      now: NOW,
    });
    const row = section.tables.find((t) => t.title === "Every product")?.rows[0];
    expect(row?.slice(1, 5)).toEqual(["\u2014", "\u2014", "\u2014", "\u2014"]);
  });
});

describe("order stage timings", () => {
  it("gives the median hours between neighbouring steps, in chain order", () => {
    const timings = stageTimings([
      { order_id: "a", status: "confirmed", changed_at: "2026-11-01T00:00:00Z" },
      { order_id: "a", status: "paid", changed_at: "2026-11-01T02:00:00Z" },
      { order_id: "b", status: "confirmed", changed_at: "2026-11-02T00:00:00Z" },
      { order_id: "b", status: "paid", changed_at: "2026-11-02T04:00:00Z" },
      { order_id: "b", status: "delivered", changed_at: "2026-11-03T04:00:00Z" },
    ]);
    const first = timings.find((t) => t.step === "confirmed → paid");
    expect(first?.medianHours).toBe(3);
    expect(first?.count).toBe(2);
    expect(timings[0].step).toBe("confirmed → paid");
  });

  it("maps the pre-0053 status names onto the chain", () => {
    const timings = stageTimings([
      { order_id: "a", status: "pending", changed_at: "2026-11-01T00:00:00Z" },
      { order_id: "a", status: "processing", changed_at: "2026-11-01T01:00:00Z" },
    ]);
    expect(timings[0].step).toBe("confirmed → sourcing");
  });

  it("skips junk: no order, no date, clocks running backwards", () => {
    expect(
      stageTimings([
        { order_id: null, status: "paid", changed_at: "2026-11-01T00:00:00Z" },
        { order_id: "a", status: "paid", changed_at: null },
        { order_id: "b", status: "confirmed", changed_at: "2026-11-02T05:00:00Z" },
      ]),
    ).toEqual([]);
  });
});

describe("orders section", () => {
  const order = (over: Partial<Parameters<typeof buildOrders>[0]["orders"][number]> = {}) => ({
    id: "o1",
    customer_name: "Sara",
    total_qar: 300,
    discount_qar: 0,
    status: "delivered",
    payment_method: "cash",
    delivery_area: "Lusail",
    shipping_tier: null,
    class_id: null,
    created_at: ago(1),
    is_test: null,
    ...over,
  });

  const detail = (section: ReturnType<typeof buildOrders>, key: string) =>
    (section.details ?? []).find((d) => d.key === key);

  it("puts who, when and how much behind the open-orders tile", () => {
    const section = buildOrders({
      orders: [
        order({ id: "o1", customer_name: "Sara", status: "paid", total_qar: 300, created_at: ago(5) }),
        order({ id: "o2", customer_name: "Ali", status: "sourcing", total_qar: 120, created_at: ago(1) }),
        order({ id: "o3", customer_name: "Noor", status: "delivered", created_at: ago(2) }),
      ],
      events: [],
      payments: [],
      carts: [],
      windowDays: 30,
      now: NOW,
    });

    const tile = section.tiles.find((t) => t.label === "Still open");
    expect(tile?.value).toBe("2");
    expect(tile?.detail).toBe("open-orders");

    const list = detail(section, "open-orders");
    expect(list?.columns).toEqual(["Customer", "When", "QAR", "Status"]);
    // Oldest first: a list to work through.
    expect(list?.rows.map((r) => r[0])).toEqual(["Sara", "Ali"]);
    expect(list?.rows[0][2]).toBe("300");
    expect(list?.rows[0][1]).toMatch(/\d+ \w{3}, \d{2}:\d{2}/);
  });

  it("names who left a basket and what is in it", () => {
    const section = buildOrders({
      orders: [order({ customer_name: "Someone else", created_at: ago(10) })],
      events: [],
      payments: [],
      carts: [{ user_id: "u1", part_id: "p1", quantity: 3, updated_at: ago(4) }],
      peopleNames: { u1: "Hana" },
      partNames: { p1: "Servo HS-422" },
      windowDays: 30,
      now: NOW,
    });

    const list = detail(section, "baskets");
    expect(list?.columns).toEqual(["Who", "Item", "Qty", "Last touched"]);
    expect(list?.rows[0][0]).toBe("Hana");
    expect(list?.rows[0][1]).toBe("Servo HS-422");
    expect(list?.rows[0][2]).toBe("3");
  });

  it("says Someone rather than an id when a name is missing", () => {
    const section = buildOrders({
      orders: [order({ created_at: ago(10) })],
      events: [],
      payments: [],
      carts: [{ user_id: "u-unknown", part_id: "p-unknown", quantity: 1, updated_at: ago(4) }],
      windowDays: 30,
      now: NOW,
    });
    const row = detail(section, "baskets")?.rows[0];
    expect(row?.[0]).toBe("Someone");
    expect(row?.[1]).toBe("a product");
    // The id must not reach the screen.
    expect(row?.join(" ")).not.toContain("u-unknown");
  });

  it("stops counting a basket as left behind once its owner orders", () => {
    const carts = [{ user_id: "u1", part_id: "p1", quantity: 2, updated_at: ago(4) }];
    const peopleNames = { u1: "Hana" };

    const stillOpen = buildOrders({
      orders: [order({ customer_name: "Someone else", created_at: ago(10) })],
      events: [],
      payments: [],
      carts,
      peopleNames,
      windowDays: 30,
      now: NOW,
    });
    expect(stillOpen.tiles.find((t) => t.label === "Baskets left behind")?.value).toBe("1");

    // Hana ordered in the last day, so her basket is not abandoned. Before the
    // fix this compared a set of names against a user id and never matched.
    const bought = buildOrders({
      orders: [order({ customer_name: "Hana", created_at: ago(0) })],
      events: [],
      payments: [],
      carts,
      peopleNames,
      windowDays: 30,
      now: NOW,
    });
    expect(bought.tiles.find((t) => t.label === "Baskets left behind")?.value).toBe("0");
    expect(detail(bought, "baskets")?.rows).toEqual([]);
  });

  it("gives every tile that claims a detail a list that exists", () => {
    const section = buildOrders({
      orders: [order({ status: "paid" }), order({ id: "o2", status: "cancelled" })],
      events: [],
      payments: [{ kind: "order", product: "Kit", amount_qar: 50, method: "bank", status: "pending", is_test: null, created_at: ago(1) }],
      carts: [],
      windowDays: 30,
      now: NOW,
    });
    const keys = new Set((section.details ?? []).map((d) => d.key));
    for (const tile of section.tiles) {
      if (tile.detail) expect(keys.has(tile.detail)).toBe(true);
    }
    // And no list is offered that no tile points at.
    const claimed = new Set(section.tiles.map((t) => t.detail).filter(Boolean));
    for (const key of keys) expect(claimed.has(key)).toBe(true);
  });

  it("keeps test orders out of revenue", () => {
    const section = buildOrders({
      orders: [order(), order({ id: "o2", total_qar: 9999, is_test: true })],
      events: [],
      payments: [],
      carts: [],
      windowDays: 30,
      now: NOW,
    });
    expect(section.tiles.find((t) => t.label === "Revenue (QAR)")?.value).toBe("300");
  });

  it("flags an order that has been open too long", () => {
    const section = buildOrders({
      orders: [order({ status: "sourcing", created_at: ago(12) })],
      events: [],
      payments: [],
      carts: [],
      windowDays: 30,
      now: NOW,
    });
    expect(section.tiles.find((t) => t.label === "Still open")?.tone).toBe("warn");
    expect(section.notes.some((n) => n.includes("12 days"))).toBe(true);
  });

  it("leaves cancelled orders out of the average order value", () => {
    const section = buildOrders({
      orders: [order(), order({ id: "o2", status: "cancelled", total_qar: 1000 })],
      events: [],
      payments: [],
      carts: [],
      windowDays: 30,
      now: NOW,
    });
    expect(section.tiles.find((t) => t.label === "Average order (QAR)")?.value).toBe("300");
  });
});

describe("price moves", () => {
  it("flattens the changes each sync run stored", () => {
    const moves = priceMoves([
      {
        supplier_code: "voltaat",
        trigger: "cron",
        status: "ok",
        started_at: ago(1),
        finished_at: ago(1),
        requests: 1,
        checked: 2,
        changed: 2,
        missing: 0,
        error: null,
        changes: [
          { partName: "Servo", oldRetail: 100, newRetail: 120, oldOurPrice: 150, newOurPrice: 180 },
          { partName: "Wire", oldRetail: 20, newRetail: 10 },
        ],
      },
    ]);
    expect(moves).toHaveLength(2);
    expect(moves[0]).toMatchObject({ product: "Servo", oldRetail: 100, newRetail: 120, supplier: "voltaat" });
  });

  it("survives a run with no changes column, junk in it, or no date", () => {
    const base = {
      supplier_code: "v",
      trigger: null,
      status: "ok",
      finished_at: null,
      requests: null,
      checked: null,
      changed: null,
      missing: null,
      error: null,
    };
    expect(priceMoves([{ ...base, started_at: ago(1), changes: null }])).toEqual([]);
    expect(priceMoves([{ ...base, started_at: ago(1), changes: "oops" }])).toEqual([]);
    expect(priceMoves([{ ...base, started_at: null, changes: [{ partName: "x" }] }])).toEqual([]);
  });
});

describe("sourcing findings say what to do", () => {
  const run = (over: Record<string, unknown>) => ({
    supplier_code: "voltaat",
    trigger: "cron",
    status: "blocked",
    started_at: ago(1),
    finished_at: ago(1),
    requests: 3,
    checked: 3,
    changed: 0,
    missing: 0,
    error: null,
    changes: null,
    ...over,
  });
  const build = (runs: ReturnType<typeof run>[]) =>
    buildSourcing({ suppliers: [], offers: [], runs, gaps: [], windowDays: 30, now: Date.now() });

  it("tells a rate limit, which needs nothing, from a refused key, which does not", () => {
    const note = build([run({ error: "mouser_rate_limited" })]).notes.find((n) => n.includes("did not finish cleanly"));
    expect(note).toContain("only rate-limited");
    expect(note).toContain("next hourly batch");
    expect(note).not.toContain("401/403");
  });

  it("names the key as the thing to change when the supplier refused us", () => {
    const note = build([run({ error: "digikey_401" })]).notes.find((n) => n.includes("did not finish cleanly"));
    expect(note).toContain("401/403");
    expect(note).toContain("until the key is replaced");
  });

  it("points at the list that holds the reason, either way", () => {
    const note = build([run({ error: "something else entirely" })]).notes.find((n) => n.includes("did not finish cleanly"));
    expect(note).toContain("Last sync");
  });
});

describe("real page opens", () => {
  // 2026-12-10 08:00 UTC, inside the fixed window below.
  const T = Date.parse("2026-12-10T08:00:00Z");
  const LATER = Date.parse("2026-12-12T12:00:00Z");
  const line = (over: Partial<AccessEntry>): AccessEntry => ({ t: T, p: "/en", s: 200, d: 20, v: "aaa", b: 0, c: "QA", r: "", ...over });
  const build = (entries: AccessEntry[]) => buildTraffic({ entries, windowDays: 30, daysOnFile: 3, now: LATER });
  const tile = (section: ReturnType<typeof build>, label: string) => section.tiles.find((t) => t.label === label);

  it("does not count a background load", () => {
    // Home really opened; the router then fetched four pages nobody clicked.
    const section = build([
      line({ t: T }),
      line({ t: T + 50, o: 1, s: 204, d: 1 }),
      ...["/en/store", "/en/store/cart", "/en/order", "/en/projects/new"].map((p, i) => line({ t: T + 100 + i, p, f: 1 })),
    ]);
    expect(tile(section, "Page views")?.value).toBe("1");
    expect(tile(section, "Left after one page")?.value).toBe("100%");
    expect(section.tables.find((t) => t.title === "Most opened pages")?.rows).toEqual([["/en", "1", "1"]]);
  });

  it("does not count a background load on a day with no real-open reports either", () => {
    const { views } = countedViews([line({}), line({ t: T + 1, p: "/en/store", f: 1 })]);
    expect(views.map((e) => e.p)).toEqual(["/en"]);
  });

  it("counts a real click once, whether or not the click sent a request", () => {
    const section = build([
      // A whole page load: the server's line and the browser's report.
      line({ t: T }),
      line({ t: T + 50, o: 1, s: 204, d: 1 }),
      // A click the router had to fetch: its request, then the report.
      line({ t: T + 5000, p: "/en/store", n: 1 }),
      line({ t: T + 5050, p: "/en/store", o: 1, s: 204, d: 1 }),
      // A click answered from memory: no request at all, only the report.
      line({ t: T + 9000, p: "/en/store/cart", o: 1, s: 204, d: 1 }),
    ]);
    expect(tile(section, "Page views")?.value).toBe("3");
    expect(tile(section, "Visits")?.value).toBe("1");
    expect(tile(section, "Pages a visit")?.value).toBe("3.0");
    expect(section.tables.find((t) => t.title === "Where they arrive")?.rows).toEqual([["/en", "1"]]);
    expect(section.tables.find((t) => t.title === "Where they leave")?.rows).toEqual([["/en/store/cart", "1"]]);
  });

  it("keeps the report out of the server's answers, errors and speed", () => {
    const section = build([line({ d: 40 }), line({ t: T + 50, o: 1, s: 204, d: 1 })]);
    expect(section.tables.find((t) => t.title === "Answers")?.rows).toEqual([["200", "1"]]);
    expect(tile(section, "Median page time")?.value).toBe("40 ms");
  });

  it("does not take a crawler's report for a person", () => {
    expect(countedViews([line({ o: 1, b: 1 })]).views).toHaveLength(0);
  });

  // The walker seen on 2026-12-04: about 20 pages, one second apart, every time.
  const WALK = ["/en/design", "/en/sign-in", "/en/projects/new", "/en/store/cart", "/en", "/en/privacy", "/en/trust", "/en/about", "/en/warranty", "/en/how-it-works", "/en/students", "/en/schools"];

  it("leaves out a visit whose page opens come at a robot's pace", () => {
    const section = build([
      ...WALK.map((p, i) => line({ t: T + i * 1000, p, v: "bot", o: 1, s: 204 })),
      // A person, the same morning: three pages, read for a while each.
      line({ t: T - 50, v: "person" }),
      line({ t: T, v: "person", o: 1, s: 204 }),
      line({ t: T + 40_000, p: "/en/store", v: "person", o: 1, s: 204 }),
      line({ t: T + 95_000, p: "/en/store/VLT-1", v: "person", o: 1, s: 204 }),
    ]);
    expect(tile(section, "Visitors")?.value).toBe("1");
    expect(tile(section, "Page views")?.value).toBe("3");
    expect(section.notes.some((n) => n.includes("1 visit opened 10 or more pages") && n.includes("left out"))).toBe(true);
    expect(section.tables.find((t) => t.title === "Where people stop")?.rows[3]).toEqual(["Cart", "0", "—"]);
  });

  it("keeps a person who opens many pages at a reading pace", () => {
    const { views, automated } = countedViews(WALK.map((p, i) => line({ t: T + i * 20_000, p, o: 1, s: 204 })));
    expect(automated).toBe(0);
    expect(views).toHaveLength(WALK.length);
  });

  it("never judges the pace on a day counted the old way", () => {
    // Old lines: a person's background loads arrive just as fast as a robot's clicks.
    const old = WALK.map((p, i) => line({ t: T + i * 300, p }));
    expect(countedViews(old)).toMatchObject({ automated: 0 });
    expect(countedViews(old).views).toHaveLength(WALK.length);
  });

  it("still reads a line written before the change, and labels its day as an upper limit", () => {
    const old = '{"t":1796108400000,"p":"/en/store","s":200,"d":31,"v":"abc123","b":0,"c":"QA","r":"google.com"}';
    const [entry] = parseAccessLog(old);
    expect(entry).toEqual({ t: 1796108400000, p: "/en/store", s: 200, d: 31, v: "abc123", b: 0, c: "QA", r: "google.com" });
    expect(isPageView(entry)).toBe(true);

    const section = buildTraffic({ entries: [entry], windowDays: 30, daysOnFile: 1, now: entry.t + 3_600_000 });
    expect(tile(section, "Page views")?.value).toBe("1");
    expect(tile(section, "Page views")?.hint).toContain(MEASURED.upper);
    expect(section.tables.find((t) => t.title === "How each day was counted")?.rows[0][3]).toBe(MEASURED.upper);
    expect(section.notes.some((n) => n.includes("upper limits"))).toBe(true);
    expect(section.series[0].title).toContain("includes background loading");
  });

  it("reads the three new marks and ignores anything else in their place", () => {
    const text = [
      '{"t":1,"p":"/en","s":200,"d":5,"v":"a","b":0,"c":"","r":"","f":1}',
      '{"t":2,"p":"/en","s":200,"d":5,"v":"a","b":0,"c":"","r":"","n":1}',
      '{"t":3,"p":"/en","s":204,"d":1,"v":"a","b":0,"c":"","r":"","o":1}',
      '{"t":4,"p":"/en","s":200,"d":5,"v":"a","b":0,"c":"","r":"","o":"yes","f":true}',
    ].join("\n");
    expect(parseAccessLog(text).map((e) => [e.f, e.n, e.o])).toEqual([
      [1, undefined, undefined],
      [undefined, 1, undefined],
      [undefined, undefined, 1],
      [undefined, undefined, undefined],
    ]);
  });

  it("labels each day by how it was counted, and never mixes the two silently", () => {
    const dayBefore = T - 86_400_000;
    const section = build([
      line({ t: dayBefore, v: "old" }),
      line({ t: dayBefore + 10, p: "/en/store", v: "old" }),
      line({ t: T, o: 1, s: 204 }),
    ]);
    const rows = section.tables.find((t) => t.title === "How each day was counted")?.rows ?? [];
    expect(rows).toEqual([
      ["2026-12-10", "1", "1", MEASURED.exact],
      ["2026-12-09", "2", "1", MEASURED.upper],
    ]);
    expect(tile(section, "Page views")?.hint).toContain("days before 2026-12-10 include background loading");
    expect(section.notes.some((n) => n.includes("Real page opens are counted from 2026-12-10"))).toBe(true);
  });

  it("says a day is a lower limit when background loads are marked but nothing reports opens", () => {
    const section = build([line({}), line({ t: T + 1, p: "/en/store", f: 1 })]);
    expect(section.tables.find((t) => t.title === "How each day was counted")?.rows[0][3]).toBe(MEASURED.lower);
  });

  it("builds the steps from real opens only, one visit at a time", () => {
    const open = (p: string, t: number, v = "aaa") => line({ p, t, v, o: 1, s: 204 });
    const table = whereTheyStop([
      open("/en", T),
      open("/en/store", T + 1),
      open("/en/store/VLT-1", T + 2),
      open("/en/store/cart", T + 3),
      open("/en/store/checkout", T + 4),
      open("/en/store/checkout/success", T + 5),
      // A second visitor stops at the cart.
      open("/ar", T, "bbb"),
      open("/ar/store/VLT-1", T + 2, "bbb"),
      open("/ar/store/cart", T + 3, "bbb"),
      // A third plans a project; a fourth only looks at an old one.
      open("/en/projects/new", T, "ccc"),
      open("/en/projects/9f1c/studio", T + 9, "ccc"),
      open("/en/projects/77aa/studio", T, "ddd"),
      open("/en/order", T, "eee"),
    ]);
    expect(table.rows).toEqual([
      ["Home", "2", "—"],
      ["Store", "1", "—"],
      ["Product", "2", "—"],
      ["Cart", "2", "—"],
      ["Checkout", "1", "50%"],
      ["Order placed", "1", "100%"],
      ['"Plan my project"', "1", "—"],
      ["Project started", "1", "—"],
    ]);
  });

  it("marks lone-page and ghost-open visits as crawlers, and leaves people alone", () => {
    const entries = [
      // Lone page: one request, a product page, nothing else all day.
      line({ p: "/en/store/VLT-9", v: "lone", r: "" }),
      // Ghost open: background loads and one product "shown", never sent, never clicked.
      line({ p: "/_next/static/chunks/main.js", v: "ghost", r: "gestaltung360.com" }),
      line({ p: "/en/design", v: "ghost", f: 1, r: "gestaltung360.com" }),
      line({ p: "/en/store/VLT-9", v: "ghost", o: 1, s: 204, r: "" }),
      // A person: the page was sent, assets loaded, then reported shown.
      line({ p: "/en/store/VLT-9", v: "person", r: "www.google.com" }),
      line({ p: "/_next/static/chunks/main.js", v: "person", r: "gestaltung360.com" }),
      line({ p: "/en/store/VLT-9", v: "person", o: 1, s: 204, r: "" }),
      // A person who clicked to the product from a page already loaded.
      line({ p: "/en/store", v: "clicker", o: 1, s: 204, r: "" }),
      line({ p: "/en/store/VLT-9", v: "clicker", n: 1, r: "gestaltung360.com" }),
      line({ p: "/en/store/VLT-9", v: "clicker", o: 1, s: 204, r: "" }),
    ];
    const flagged = flagGhostVisits(entries);
    const bot = (v: string) => flagged.filter((e) => e.v === v).every((e) => e.b === 1);
    expect(bot("lone")).toBe(true);
    expect(bot("ghost")).toBe(true);
    expect(flagged.filter((e) => e.v === "person" || e.v === "clicker").some((e) => e.b === 1)).toBe(false);
  });

  it("counts a project started from a product page by its first-seen id", () => {
    const DAY = 86_400_000;
    const id = (n: string) => `${n}0000000-0000-4000-8000-000000000000`;
    const open = (p: string, t: number, v: string) => line({ p, t, v, o: 1, s: 204 });
    const req = (p: string, t: number, v: string, extra: object = {}) => line({ p, t, v, f: 1, ...extra });
    const opens = [open("/en/store/VLT-1", T + DAY, "new"), open("/en/projects/new", T + DAY, "plan")];
    const requests = [
      // Seen on the first day of the window: maybe an old project, not counted.
      req(`/en/projects/${id("a")}/studio`, T, "owner"),
      req(`/en/projects/${id("a")}/studio`, T + 2 * DAY, "owner2"),
      // "Add to project" on a product page: the new project's link is loaded at once.
      req(`/en/projects/${id("b")}`, T + DAY + 5, "new"),
      // A robot finding a project id is not a person starting one.
      req(`/en/projects/${id("c")}`, T + DAY + 9, "bot", { b: 1 }),
    ];
    const rows = whereTheyStop(opens, requests).rows;
    expect(rows.find((r) => r[0] === "Project started")).toEqual(["Project started", "1", "—"]);
    expect(newProjectVisits(requests).size).toBe(1);
  });

  it("marks bare page requests that fake our own address as the referrer (12 Dec)", () => {
    const entries = [
      line({ p: "/en/store/VLT-1", v: "self", r: "gestaltung360.com" }),
      line({ p: "/ar/store/VLT-2", v: "twice", r: "" }),
      line({ p: "/ar/store/VLT-3", v: "twice", r: "", t: T + 3_600_000 }),
      line({ p: "/robots.txt", v: "polite", r: "" }),
      line({ p: "/en/store/VLT-4", v: "polite", r: "", t: T + 4000 }),
      line({ p: "/_next/static/chunks/main.js", v: "polite", r: "gestaltung360.com", t: T + 5000 }),
      // A bare page that a search engine sent is left alone.
      line({ p: "/en/store/VLT-5", v: "sent", r: "www.google.com" }),
      // The day must be one with shown-page reports.
      line({ p: "/en", v: "person", o: 1, s: 204 }),
      line({ p: "/_next/static/chunks/main.js", v: "person", r: "gestaltung360.com" }),
    ];
    const flagged = flagGhostVisits(entries);
    const bot = (v: string) => flagged.filter((e) => e.v === v).every((e) => e.b === 1);
    expect(bot("self")).toBe(true);
    expect(bot("twice")).toBe(true);
    expect(bot("polite")).toBe(true);
    expect(flagged.filter((e) => e.v === "sent" || e.v === "person").some((e) => e.b === 1)).toBe(false);
  });

  it("marks a burst of one-page visits on different pages as robots (12 Dec 01:10)", () => {
    // Each one is a real browser: page sent, a script loaded, page reported shown.
    const visit = (v: string, p: string, t: number, c = "US") => [
      line({ p, v, t, c }),
      line({ p: "/_next/static/chunks/main.js", v, t: t + 1000, c, r: "gestaltung360.com" }),
      line({ p, v, t: t + 2000, c, o: 1, s: 204 }),
      line({ p: "/en/store", v, t: t + 2500, c, f: 1, r: "gestaltung360.com" }),
    ];
    const burst = [
      ...visit("b1", "/en", T),
      ...visit("b2", "/en/pricing", T + 65_000),
      ...visit("b3", "/en/about", T + 66_000, "RS"),
      ...visit("b4", "/en/terms", T + 69_000),
      ...visit("b5", "/en/case-studies/nori-slider", T + 161_000),
    ];
    // People: one alone later, one who clicks during the burst, and three who
    // follow one shared link to the same page at the same time.
    const people = [
      ...visit("alone", "/en/contact", T + 3_600_000, "QA"),
      ...visit("clicks", "/en/design", T + 30_000, "QA"),
      line({ p: "/en/store", v: "clicks", t: T + 40_000, n: 1, r: "gestaltung360.com" }),
      ...visit("s1", "/ar/schools", T + 7_200_000, "QA"),
      ...visit("s2", "/ar/schools", T + 7_230_000, "QA"),
      ...visit("s3", "/ar/schools", T + 7_260_000, "QA"),
    ];
    const flagged = flagBurstVisits([...burst, ...people]);
    const bots = new Set(flagged.filter((e) => e.b === 1).map((e) => e.v));
    expect([...bots].sort()).toEqual(["b1", "b2", "b3", "b4", "b5"]);
    const section = build([...burst, ...people]);
    expect(section.tiles.find((t) => t.label === "Visitors")?.value).toBe("5");
  });

  it("does not call an old project started when staff load its link (8 Dec)", () => {
    const DAY = 86_400_000;
    const id = (n: string) => `${n}0000000-0000-4000-8000-000000000000`;
    const requests = [
      line({ p: "/en", t: T, v: "early" }),
      // Staff: the dashboard and the project list, whose links load in the background.
      line({ p: "/en/dashboard/projects", t: T + 2 * DAY, v: "staff" }),
      line({ p: `/en/projects/${id("a")}`, t: T + 2 * DAY + 5, v: "staff", f: 1 }),
      line({ p: `/en/projects/${id("b")}`, t: T + 2 * DAY + 6, v: "staff", f: 1 }),
      // A customer who comes back to an old project: the log alone cannot tell.
      line({ p: `/en/projects/${id("c")}`, t: T + 2 * DAY + 7, v: "back", f: 1 }),
      // A real new project.
      line({ p: `/en/projects/${id("d")}`, t: T + 2 * DAY + 8, v: "new", f: 1 }),
    ];
    expect(newProjectVisits(requests).size).toBe(2);
    expect(newProjectVisits(requests, [id("d")]).size).toBe(1);
    expect(newProjectVisits(requests, []).size).toBe(0);
    const opens = [line({ p: "/en", t: T + 2 * DAY, v: "new", o: 1, s: 204 })];
    expect(whereTheyStop(opens, requests, [id("D")]).rows.find((r) => r[0] === "Project started")).toEqual(["Project started", "1", "—"]);
  });

  it("answers \"not measured\" for every step when there are no real opens", () => {
    const section = buildTraffic({
      entries: [{ t: NOW - 1000, p: "/en/store/cart", s: 200, d: 10, v: "a", b: 0, c: "", r: "" }],
      windowDays: 30,
      daysOnFile: 1,
      now: NOW,
    });
    const table = section.tables.find((t) => t.title === "Where people stop");
    expect(table?.rows).toHaveLength(8);
    expect(table?.rows.every((r) => r[1] === "not measured")).toBe(true);
  });
});

describe("access log", () => {
  it("skips a half-written last line instead of throwing", () => {
    const entries = parseAccessLog('{"t":1,"p":"/en","s":200,"d":5,"v":"a","b":0,"c":"QA","r":""}\n{"t":2,"p":"/en/sto');
    expect(entries).toHaveLength(1);
    expect(entries[0].p).toBe("/en");
  });

  it("knows a page a person opened from an asset, an API call and a crawler", () => {
    const entry = (over: Partial<Parameters<typeof isPageView>[0]>) => ({ t: 1, p: "/en", s: 200, d: 1, v: "a", b: 0 as 0 | 1, c: "", r: "", ...over });
    expect(isPageView(entry({ p: "/en/store" }))).toBe(true);
    expect(isPageView(entry({ p: "/_next/static/chunk.js" }))).toBe(false);
    expect(isPageView(entry({ p: "/api/mobile/report" }))).toBe(false);
    expect(isPageView(entry({ p: "/logo.svg" }))).toBe(false);
    expect(isPageView(entry({ b: 1 }))).toBe(false);
  });

  it("counts visits per visitor-day and spots a one-page visit", () => {
    const day = Date.parse("2026-11-23T08:00:00Z");
    const section = buildTraffic({
      entries: [
        { t: day, p: "/en", s: 200, d: 100, v: "aaa", b: 0, c: "QA", r: "google.com" },
        { t: day + 1000, p: "/en/store", s: 200, d: 120, v: "aaa", b: 0, c: "QA", r: "" },
        { t: day + 2000, p: "/en", s: 200, d: 90, v: "bbb", b: 0, c: "DE", r: "" },
      ],
      windowDays: 30,
      daysOnFile: 1,
      now: NOW,
    });
    expect(section.tiles.find((t) => t.label === "Page views")?.value).toBe("3");
    expect(section.tiles.find((t) => t.label === "Visitors")?.value).toBe("2");
    expect(section.tiles.find((t) => t.label === "Visits")?.value).toBe("2");
    expect(section.tiles.find((t) => t.label === "Left after one page")?.value).toBe("50%");
    expect(section.tables.find((t) => t.title === "Who sent them")?.rows[0]).toEqual(["direct", "2"]);
  });

  it("says so plainly when the log is empty", () => {
    const section = buildTraffic({ entries: [], windowDays: 30, daysOnFile: 0, now: NOW });
    expect(section.notes[0]).toContain("empty");
  });

  it("is honest about covering fewer days than the window", () => {
    const section = buildTraffic({
      entries: [{ t: NOW - 1000, p: "/en", s: 200, d: 10, v: "a", b: 0, c: "", r: "" }],
      windowDays: 30,
      daysOnFile: 2,
      now: NOW,
    });
    expect(section.notes.some((n) => n.includes("2 days"))).toBe(true);
  });

  it("counts a server error and a 404 apart from a good answer", () => {
    const section = buildTraffic({
      entries: [
        { t: NOW - 1000, p: "/en", s: 500, d: 10, v: "a", b: 0, c: "", r: "" },
        { t: NOW - 2000, p: "/nope", s: 404, d: 10, v: "a", b: 0, c: "", r: "" },
      ],
      windowDays: 30,
      daysOnFile: 1,
      now: NOW,
    });
    expect(section.tiles.find((t) => t.label === "Server errors")?.value).toBe("1");
    expect(section.tiles.find((t) => t.label === "Not found")?.value).toBe("1");
    expect(section.tables.find((t) => t.title === "Broken links asked for")?.rows[0]).toEqual(["/nope", "1"]);
  });

  it("tells a scanner probe from a page someone could have wanted", () => {
    for (const path of [
      "/.env",
      "/.env.production",
      "/.git/config",
      "/backup/.git/HEAD",
      "/wp-admin/install.php",
      "/.aws/credentials",
      "/terraform.tfstate",
      "/config.yml",
      "/secrets.json",
      "/en/actuator/env",
      "/en/graphql",
      "/api/env",
      "/api/v1/version",
      "/storage/logs/laravel.log",
      "/theme/v2board/assets/umi.css",
      "/_next",
      "/_next/static/chunks/main-app-52be0fcca3b4569c.js.map",
      "/en/health",
      "/www.git/config",
      "/CLAUDE.md",
      "/en/phpinfo",
      "/en/__l2s_debug_probe__",
    ]) {
      expect(isProbe(path), path).toBe(true);
    }
    for (const path of [
      "/en/store/VLT-31522003452006",
      "/en/store/GR-010",
      "/ar/store",
      "/api/mobile/report",
      "/en/old-page",
      "/.well-known/security.txt",
      "/images/missing.png",
      "/en/studio/debugging-a-circuit",
      "/en/store/information-kit",
      "/apple-touch-icon.png",
    ]) {
      expect(isProbe(path), path).toBe(false);
    }
  });

  it("leaves scanner probes out of the missing pages, and says how many", () => {
    const hit = (p: string, i: number) => ({ t: NOW - 1000 * (i + 1), p, s: 404, d: 5, v: "s", b: 0 as const, c: "", r: "" });
    const section = buildTraffic({
      entries: ["/.env", "/.git/config", "/wp-admin/install.php", "/en/store/GR-010"].map(hit),
      windowDays: 30,
      daysOnFile: 1,
      now: NOW,
    });
    const tile = section.tiles.find((t) => t.label === "Not found");
    expect(tile?.value).toBe("1");
    expect(tile?.hint).toBe("3 scanner probes left out");
    expect(section.tables.find((t) => t.title === "Broken links asked for")?.rows).toEqual([["/en/store/GR-010", "1"]]);
    expect(section.notes).toContain("1 request hit a page that does not exist.");
    expect(section.notes.some((n) => n.startsWith("3 more were scanners"))).toBe(true);
  });
});

describe("the wire contract", () => {
  it("never leaves `details` off a section once the server has filled it in", () => {
    // Swift's synthesised Codable throws on a missing key rather than using the
    // property's default, so a section without details must still send [].
    // This mirrors what loadReport() does before answering.
    const section = buildStore({ parts: [], ownStock: [], orderItems: [], signals: [], windowDays: 30, now: NOW });
    const onTheWire = { ...section, details: section.details ?? [] };
    expect(JSON.parse(JSON.stringify(onTheWire))).toHaveProperty("details");
    expect(onTheWire.details).toEqual([]);
  });

  it("gives the orders section its details rather than an empty list", () => {
    const section = buildOrders({
      orders: [
        {
          id: "o1", customer_name: "Sara", total_qar: 10, discount_qar: 0, status: "paid",
          payment_method: "cash", delivery_area: null, shipping_tier: null, class_id: null,
          created_at: ago(1), is_test: null,
        },
      ],
      events: [], payments: [], carts: [], windowDays: 30, now: NOW,
    });
    expect((section.details ?? []).length).toBeGreaterThan(0);
  });
});

describe("every section", () => {
  // The dashboard must read as "nothing to do here", never as a blank screen,
  // on a database with nothing in it.
  const empty = { windowDays: 30, now: NOW };
  const sections = [
    buildStore({ parts: [], ownStock: [], orderItems: [], signals: [], ...empty }),
    buildSourcing({ suppliers: [], offers: [], runs: [], gaps: [], ...empty }),
    buildOrders({ orders: [], events: [], payments: [], carts: [], ...empty }),
    buildPeople({ profiles: [], inquiries: [], reviews: [], deletions: [], buyerKeys: [], ...empty }),
    buildChampions({
      students: [],
      enrollments: [],
      payments: [],
      attempts: [],
      progress: [],
      xp: [],
      plans: [],
      cohorts: [],
      flags: [],
      certificates: [],
      ...empty,
    }),
    buildCad({ cad: [], analyses: [], usage: [], credits: [], ...empty }),
    buildTraffic({ entries: [], daysOnFile: 0, ...empty }),
  ];

  it("says something rather than nothing when there is no data", () => {
    for (const section of sections) expect(section.notes.length).toBeGreaterThan(0);
  });

  it("gives every tile a value and every table an empty line", () => {
    for (const section of sections) {
      expect(section.tiles.length).toBeGreaterThan(0);
      for (const tile of section.tiles) expect(tile.value).not.toBe("");
      for (const table of section.tables) {
        if (!table.rows.length) expect(table.empty ?? "").not.toBe("");
      }
    }
  });

  it("has a unique key and an icon per section", () => {
    const keys = sections.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const section of sections) expect(section.symbol).not.toBe("");
  });

  it("never offers a link, on a tile or a row, that leads to no list", () => {
    // A row that looks tappable and does nothing is worse than a row that does
    // not look tappable, so this holds for the populated sections too.
    const populated = [
      buildStore({
        parts: [
          {
            id: "p1", sku: "S1", name: "Servo", category: "motors", store_category: null,
            unit_price: 100, landed_cost_qar: 60, lead_time_class: "in_stock", stock_status: "in_stock",
            is_published: true, merged_into: null, is_test: null, in_own_stock: true, created_at: ago(2),
          },
        ],
        ownStock: [], orderItems: [], signals: [], ...empty,
      }),
      ...sections,
    ];
    for (const section of populated) {
      const keys = new Set((section.details ?? []).map((d) => d.key));
      for (const tile of section.tiles) {
        if (tile.detail) expect(keys.has(tile.detail)).toBe(true);
      }
      for (const table of section.tables) {
        for (const link of table.links ?? []) {
          if (link) expect(keys.has(link)).toBe(true);
        }
      }
      for (const detail of section.details ?? []) {
        for (const link of detail.links ?? []) {
          if (link) expect(keys.has(link)).toBe(true);
        }
      }
      expect(new Set((section.details ?? []).map((d) => d.key)).size).toBe((section.details ?? []).length);
    }
  });

  it("opens a category from the store breakdown", () => {
    const parts = ["motors", "motors", "sensors"].map((c, i) => ({
      id: `p${i}`, sku: `S${i}`, name: `Part ${i}`, category: c, store_category: null,
      unit_price: 10, landed_cost_qar: 5, lead_time_class: "in_stock", stock_status: "in_stock",
      is_published: true, merged_into: null, is_test: null, in_own_stock: false, created_at: ago(2),
    }));
    const section = buildStore({ parts, ownStock: [], orderItems: [], signals: [], ...empty });
    const table = section.tables.find((t) => t.title === "By category");
    expect(table?.links?.length).toBe(table?.rows.length);
    const motors = section.details?.find((d) => d.key === table?.links?.[table.rows.findIndex((r) => r[0] === "motors")]);
    expect(motors?.rows).toHaveLength(2);
    expect(motors?.title).toBe("motors");
  });

  it("charts every day of the window, even an empty one", () => {
    for (const section of sections) {
      for (const series of section.series) expect(series.points).toHaveLength(30);
    }
  });
});
