import { describe, expect, it } from "vitest";

import { isStaffRole, parseCachedRole, serializeRole, trafficKind } from "@/lib/analytics/staff";

const staff = { id: "u-staff" };
const customer = { id: "u-client" };

describe("trafficKind", () => {
  it("is unknown until the session was read, so the tag waits", () => {
    expect(trafficKind({ authReady: false, user: null, role: undefined })).toBe("unknown");
  });

  it("a signed-out visitor is external at once, with no role lookup", () => {
    expect(trafficKind({ authReady: true, user: null, role: undefined })).toBe("external");
  });

  it("a guest (anonymous session) is external, whatever role is passed", () => {
    expect(trafficKind({ authReady: true, user: { id: "g", is_anonymous: true }, role: undefined })).toBe("external");
    expect(trafficKind({ authReady: true, user: { id: "g", is_anonymous: true }, role: "super_admin" })).toBe("external");
  });

  it("a signed-in account waits for its role", () => {
    expect(trafficKind({ authReady: true, user: staff, role: undefined })).toBe("unknown");
  });

  it("staff (super_admin) are internal", () => {
    expect(trafficKind({ authReady: true, user: staff, role: "super_admin" })).toBe("internal");
  });

  it("signed-in customers and workshops are external", () => {
    expect(trafficKind({ authReady: true, user: customer, role: "client" })).toBe("external");
    expect(trafficKind({ authReady: true, user: customer, role: "workshop" })).toBe("external");
  });

  it("a failed or empty role lookup is external, never internal", () => {
    expect(trafficKind({ authReady: true, user: customer, role: null })).toBe("external");
    expect(trafficKind({ authReady: true, user: customer, role: "" })).toBe("external");
  });
});

describe("isStaffRole", () => {
  it("is exactly super_admin", () => {
    expect(isStaffRole("super_admin")).toBe(true);
    for (const r of ["client", "workshop", "SUPER_ADMIN", "admin", "", null, undefined, 1]) expect(isStaffRole(r)).toBe(false);
  });
});

describe("role cache", () => {
  it("round-trips a role for the same account", () => {
    expect(parseCachedRole(serializeRole("u1", "super_admin"), "u1")).toBe("super_admin");
    expect(parseCachedRole(serializeRole("u1", null), "u1")).toBeNull();
  });

  it("ignores another account's cached role (staff signed out, a customer signed in)", () => {
    expect(parseCachedRole(serializeRole("u-staff", "super_admin"), "u-client")).toBeUndefined();
  });

  it("ignores nothing and junk", () => {
    expect(parseCachedRole(null, "u1")).toBeUndefined();
    expect(parseCachedRole("junk", "u1")).toBeUndefined();
    expect(parseCachedRole("u1:client", "")).toBeUndefined();
  });
});
