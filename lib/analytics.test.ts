import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONSENT_COOKIE, CONSENT_STORAGE_KEY, serializeConsent } from "@/lib/analytics/consent";
import {
  NO_RESERVED_PARAMS,
  PURCHASES_SENT_KEY,
  RESERVED_PARAMS,
  VITALS_MAX_AGE_MS,
  cleanParams,
  flushPending,
  track,
  trackPurchase,
  vitalIsFresh,
} from "@/lib/analytics";

type FakeWindow = {
  localStorage: { getItem: (k: string) => string | null; setItem?: (k: string, v: string) => void };
  gtag?: (...args: unknown[]) => void;
};

let store: Record<string, string>;
let cookie: string;
let win: FakeWindow;

function install(extra: Partial<FakeWindow> = {}) {
  win = {
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => {
        store[k] = v;
      },
    },
    ...extra,
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", {
    get cookie() {
      return cookie;
    },
  });
}

beforeEach(() => {
  store = {};
  cookie = "";
});
afterEach(() => {
  flushPending(); // empty the queue between tests (globals are still stubbed here)
  vi.unstubAllGlobals();
});

const accept = () => {
  store[CONSENT_STORAGE_KEY] = serializeConsent("accepted", Date.now());
};

describe("track", () => {
  it("is a no-op before consent (nothing stored)", () => {
    const gtag = vi.fn();
    install({ gtag });
    track("path_chosen", { path: "shop" });
    expect(gtag).not.toHaveBeenCalled();
  });

  it("is a no-op after Decline", () => {
    const gtag = vi.fn();
    install({ gtag });
    store[CONSENT_STORAGE_KEY] = serializeConsent("declined", Date.now());
    track("path_chosen", { path: "shop" });
    expect(gtag).not.toHaveBeenCalled();
  });

  it("is a no-op when gtag is missing, even after Accept", () => {
    install();
    accept();
    expect(() => track("pricing_viewed")).not.toThrow();
  });

  it("is a no-op on the server (no window)", () => {
    vi.unstubAllGlobals();
    expect(() => track("pricing_viewed")).not.toThrow();
  });

  it("calls gtag after Accept", () => {
    const gtag = vi.fn();
    install({ gtag });
    accept();
    track("add_to_cart", { sku: "ESP32-01", qty: 2 });
    expect(gtag).toHaveBeenCalledWith("event", "add_to_cart", { sku: "ESP32-01", qty: 2 });
  });

  it("sends the kit attach-rate events (P3-06) with their scalar params", () => {
    const gtag = vi.fn();
    install({ gtag });
    accept();
    track("kit_added", { lines: 7, total_qar: 142.5 });
    track("upsell_added", { sku: "VLT-1", where: "bom" });
    expect(gtag).toHaveBeenCalledWith("event", "kit_added", { lines: 7, total_qar: 142.5 });
    expect(gtag).toHaveBeenCalledWith("event", "upsell_added", { sku: "VLT-1", where: "bom" });
  });

  it("notices a later Accept without a reload, and a cookie alone is enough", () => {
    const gtag = vi.fn();
    install({ gtag });
    track("cad_generated");
    expect(gtag).not.toHaveBeenCalled();
    cookie = `other=1; ${CONSENT_COOKIE}=${serializeConsent("accepted", Date.now())}`;
    track("cad_generated");
    expect(gtag).toHaveBeenCalledWith("event", "cad_generated", {});
  });

  it("never throws when gtag throws", () => {
    install({
      gtag: () => {
        throw new Error("boom");
      },
    });
    accept();
    expect(() => track("begin_checkout", { value: 10, currency: "QAR", item_count: 1 })).not.toThrow();
  });

  it("never throws when storage throws", () => {
    install({ gtag: vi.fn() });
    win.localStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => track("pricing_viewed")).not.toThrow();
  });

  it("drops non-scalar params before sending", () => {
    const gtag = vi.fn();
    install({ gtag });
    accept();
    track("pricing_viewed", { plan: "maker", nested: { a: 1 }, list: [1, 2], nothing: null } as never);
    expect(gtag).toHaveBeenCalledWith("event", "pricing_viewed", { plan: "maker" });
  });
});

describe("cleanParams", () => {
  it("keeps strings, finite numbers and booleans", () => {
    expect(cleanParams({ a: "x", b: 2, c: true })).toEqual({ a: "x", b: 2, c: true });
  });

  it("drops objects, arrays, functions, null, undefined, NaN and Infinity", () => {
    expect(
      cleanParams({ o: {}, l: [], f: () => 1, n: null, u: undefined, nan: Number.NaN, inf: Infinity, ok: 1 })
    ).toEqual({ ok: 1 });
  });

  it("cuts long strings to 100 characters", () => {
    expect((cleanParams({ s: "a".repeat(500) }).s as string).length).toBe(100);
  });

  it("limits the number of params and tolerates junk input", () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i]));
    expect(Object.keys(cleanParams(many)).length).toBe(10);
    expect(cleanParams(undefined)).toEqual({});
    expect(cleanParams("text")).toEqual({});
    expect(cleanParams([1, 2])).toEqual({});
  });
});

describe("shop events use Google's names and parameters", () => {
  it("begin_checkout and add_to_cart carry value and currency QAR", () => {
    const gtag = vi.fn();
    install({ gtag });
    accept();
    track("begin_checkout", { value: 142.5, currency: "QAR", item_count: 3 });
    track("add_to_cart", { sku: "ESP32-01", qty: 2, value: 90, currency: "QAR" });
    expect(gtag).toHaveBeenCalledWith("event", "begin_checkout", { value: 142.5, currency: "QAR", item_count: 3 });
    expect(gtag).toHaveBeenCalledWith("event", "add_to_cart", { sku: "ESP32-01", qty: 2, value: 90, currency: "QAR" });
  });

  it("track says whether the event was handed to gtag", () => {
    const gtag = vi.fn();
    install({ gtag });
    expect(track("pricing_viewed")).toBe(false);
    accept();
    expect(track("pricing_viewed")).toBe(true);
  });
});

describe("trackPurchase", () => {
  const order = { orderId: "0b6f6c1e-order", total: 170, paymentMethod: "cod" };

  it("sends GA4's purchase with transaction_id, value and currency QAR", () => {
    const gtag = vi.fn();
    install({ gtag });
    accept();
    expect(trackPurchase(order)).toBe(true);
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith("event", "purchase", {
      transaction_id: "0b6f6c1e-order",
      value: 170,
      currency: "QAR",
      payment_type: "cod",
    });
  });

  it("sends one purchase per order, however often it is called (checkout, then each reload of the confirmation page)", () => {
    const gtag = vi.fn();
    install({ gtag });
    accept();
    trackPurchase(order);
    expect(trackPurchase(order)).toBe(false);
    expect(trackPurchase(order)).toBe(false);
    expect(gtag).toHaveBeenCalledTimes(1);
    // A different order is still counted.
    expect(trackPurchase({ ...order, orderId: "another-order" })).toBe(true);
    expect(gtag).toHaveBeenCalledTimes(2);
  });

  it("sends nothing and remembers nothing before Accept, so a later Accept still counts the order once", () => {
    const gtag = vi.fn();
    install({ gtag });
    expect(trackPurchase(order)).toBe(false);
    expect(gtag).not.toHaveBeenCalled();
    expect(store[PURCHASES_SENT_KEY]).toBeUndefined();
    accept();
    expect(trackPurchase(order)).toBe(true);
    expect(trackPurchase(order)).toBe(false);
    expect(gtag).toHaveBeenCalledTimes(1);
  });

  it("sends nothing after Decline", () => {
    const gtag = vi.fn();
    install({ gtag });
    store[CONSENT_STORAGE_KEY] = serializeConsent("declined", Date.now());
    expect(trackPurchase(order)).toBe(false);
    expect(gtag).not.toHaveBeenCalled();
  });

  it("on a fresh load of the confirmation page (tag not there yet) the purchase waits, then goes out once", () => {
    install();
    accept();
    expect(trackPurchase(order)).toBe(true);
    expect(trackPurchase(order)).toBe(false);
    const gtag = vi.fn();
    win.gtag = gtag;
    flushPending();
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith("event", "purchase", expect.objectContaining({ transaction_id: order.orderId, value: 170, currency: "QAR" }));
    expect(trackPurchase(order)).toBe(false);
    expect(gtag).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when the browser cannot remember the order (no double count)", () => {
    const gtag = vi.fn();
    install({ gtag });
    accept();
    win.localStorage.setItem = () => {
      throw new Error("blocked");
    };
    expect(trackPurchase(order)).toBe(false);
    expect(gtag).not.toHaveBeenCalled();
  });

  it("ignores an order with no id or a broken total", () => {
    const gtag = vi.fn();
    install({ gtag });
    accept();
    expect(trackPurchase({ orderId: "", total: 10 })).toBe(false);
    expect(trackPurchase({ orderId: "x", total: Number.NaN })).toBe(false);
    expect(gtag).not.toHaveBeenCalled();
  });
});

describe("reserved traffic-source parameter names", () => {
  it("no event in the map declares one (checked by the compiler)", () => {
    // NO_RESERVED_PARAMS only type-checks while no event declares source / medium / campaign / ...
    expect(NO_RESERVED_PARAMS).toBe(true);
    expect(RESERVED_PARAMS).toEqual(expect.arrayContaining(["source", "medium", "campaign"]));
  });

  it("cleanParams drops them even when a caller forces one through", () => {
    expect(cleanParams({ source: "plugin", medium: "x", campaign: "y", term: "t", content: "c", items: 3, chat_source: "plugin" })).toEqual({
      chat_source: "plugin",
    });
  });

  it("handoff_claimed sends chat_source, never source", () => {
    const gtag = vi.fn();
    install({ gtag });
    accept();
    track("handoff_claimed", { chat_source: "plugin" });
    expect(gtag).toHaveBeenCalledWith("event", "handoff_claimed", { chat_source: "plugin" });
    track("handoff_claimed", { source: "plugin" } as never);
    expect(gtag).toHaveBeenLastCalledWith("event", "handoff_claimed", {});
  });
});

describe("vitalIsFresh", () => {
  it("keeps a vital measured soon after the page was shown", () => {
    expect(vitalIsFresh(0)).toBe(true);
    expect(vitalIsFresh(VITALS_MAX_AGE_MS)).toBe(true);
  });

  it("drops one from a tab hidden long after its last page view, and junk", () => {
    expect(vitalIsFresh(VITALS_MAX_AGE_MS + 1)).toBe(false);
    expect(vitalIsFresh(3 * 60 * 60 * 1000)).toBe(false);
    expect(vitalIsFresh(-5)).toBe(false);
    expect(vitalIsFresh(Number.NaN)).toBe(false);
  });

  it("stays under Google's 30-minute visit timeout", () => {
    expect(VITALS_MAX_AGE_MS).toBeLessThan(30 * 60 * 1000);
  });
});

describe("events sent before the tag exists", () => {
  it("wait, and go out in order once the tag is set up", () => {
    install();
    accept();
    expect(track("handoff_opened", {})).toBe(true);
    expect(track("pricing_viewed", { plan: "maker" })).toBe(true);
    const gtag = vi.fn();
    win.gtag = gtag;
    flushPending();
    expect(gtag.mock.calls).toEqual([
      ["event", "handoff_opened", {}],
      ["event", "pricing_viewed", { plan: "maker" }],
    ]);
    flushPending();
    expect(gtag).toHaveBeenCalledTimes(2);
  });

  it("nothing waits without consent, so nothing can go out later", () => {
    install();
    expect(track("pricing_viewed")).toBe(false);
    const gtag = vi.fn();
    win.gtag = gtag;
    accept();
    flushPending();
    expect(gtag).not.toHaveBeenCalled();
  });

  it("a Decline before the tag arrives throws the waiting events away", () => {
    install();
    accept();
    track("pricing_viewed");
    store[CONSENT_STORAGE_KEY] = serializeConsent("declined", Date.now());
    const gtag = vi.fn();
    win.gtag = gtag;
    flushPending();
    expect(gtag).not.toHaveBeenCalled();
    accept();
    flushPending();
    expect(gtag).not.toHaveBeenCalled();
  });

  it("keeps at most 20, so a site with no Analytics ID never grows a list", () => {
    install();
    accept();
    for (let i = 0; i < 20; i++) expect(track("cad_generated")).toBe(true);
    expect(track("cad_generated")).toBe(false);
    const gtag = vi.fn();
    win.gtag = gtag;
    flushPending();
    expect(gtag).toHaveBeenCalledTimes(20);
  });
});
