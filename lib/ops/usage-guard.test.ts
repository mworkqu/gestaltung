import { describe, expect, it } from "vitest";
// The guard is a plain Node script run by launchd; its rules are tested here.
import { dailyTotals, findJumps, FLOOR, JUMP } from "../../scripts/ops/supabase-usage-guard.mjs";

const day = (d: string, rest: number, auth = 0) => ({
  timestamp: `${d}T00:00:00.000Z`,
  total_rest_requests: rest,
  total_auth_requests: auth,
  total_storage_requests: 0,
  total_realtime_requests: 0,
});

describe("usage guard", () => {
  it("adds the services up per UTC day", () => {
    const t = dailyTotals({ result: [day("2026-12-01", 100, 5), day("2026-12-01", 50), day("2026-12-02", 7)] });
    expect(t).toEqual({ "2026-12-01": { total: 155, rest: 150 }, "2026-12-02": { total: 7, rest: 7 } });
  });

  it("ignores a reply without results or with bad timestamps", () => {
    expect(dailyTotals({})).toEqual({});
    expect(dailyTotals({ result: [{ timestamp: "soon", total_rest_requests: 9 }] })).toEqual({});
  });

  it("flags the November pattern: a steady day, then a leak", () => {
    const h: Record<string, { total: number; rest: number }> = {};
    for (let i = 10; i <= 21; i++) h[`2026-11-${i}`] = { total: 9000, rest: 8000 };
    h["2026-11-22"] = { total: 9000 + 26000, rest: 34000 };
    const jumps = findJumps(h, "2026-11-23");
    expect(jumps.map((j) => j.day)).toEqual(["2026-11-22"]);
    expect(jumps[0].usual).toBe(9000);
  });

  it("stays quiet on normal ups and downs, on small numbers and on today's partial day", () => {
    const h: Record<string, { total: number; rest: number }> = {};
    const n = [8000, 11000, 9500, 12000, 7000, 13000, 10000];
    n.forEach((v, i) => (h[`2026-12-0${i + 1}`] = { total: v, rest: v }));
    expect(findJumps(h, "2026-12-09")).toEqual([]);

    const small: Record<string, { total: number; rest: number }> = {};
    [100, 120, 90, 110].forEach((v, i) => (small[`2026-12-0${i + 1}`] = { total: v, rest: v }));
    small["2026-12-05"] = { total: FLOOR - 1, rest: 0 };
    expect(findJumps(small, "2026-12-06")).toEqual([]);

    h["2026-12-09"] = { total: 10000 * JUMP * 3, rest: 0 };
    expect(findJumps(h, "2026-12-09")).toEqual([]);
  });

  it("needs three earlier days before judging", () => {
    expect(findJumps({ "2026-12-01": { total: 1, rest: 1 }, "2026-12-02": { total: 99999, rest: 1 } }, "2026-12-05")).toEqual([]);
  });
});
