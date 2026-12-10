import { describe, expect, it } from "vitest";

import {
  STAFF_COOKIE_NAME,
  areaOfPath,
  hostOfSite,
  hostRoute,
  mainHost,
  originOfSite,
  siteOfHost,
  splitLocale,
  staffCookieDomain,
} from "./site";

describe("siteOfHost", () => {
  it("reads the site from the address", () => {
    expect(siteOfHost("gestaltung360.com")).toBe("main");
    expect(siteOfHost("www.gestaltung360.com")).toBe("main");
    expect(siteOfHost("Dashboard.Gestaltung360.com")).toBe("dashboard");
    expect(siteOfHost("inventory.gestaltung360.com")).toBe("inventory");
    expect(siteOfHost("dashboard.localhost:3100")).toBe("dashboard");
    expect(siteOfHost("localhost:3100")).toBe("main");
    expect(siteOfHost(null)).toBe("main");
    expect(siteOfHost("")).toBe("main");
  });
});

describe("hosts and origins", () => {
  it("moves between the three hosts, keeping the port", () => {
    expect(mainHost("inventory.gestaltung360.com")).toBe("gestaltung360.com");
    expect(hostOfSite("inventory", "dashboard.localhost:3100")).toBe("inventory.localhost:3100");
    expect(hostOfSite("main", "dashboard.localhost:3100")).toBe("localhost:3100");
    expect(hostOfSite("dashboard", "gestaltung360.com")).toBe("dashboard.gestaltung360.com");
  });

  it("uses https everywhere except local development hosts", () => {
    expect(originOfSite("dashboard", "gestaltung360.com")).toBe("https://dashboard.gestaltung360.com");
    expect(originOfSite("main", "inventory.gestaltung360.com")).toBe("https://gestaltung360.com");
    expect(originOfSite("inventory", "localhost:3100")).toBe("http://inventory.localhost:3100");
    expect(originOfSite("main", "127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
  });
});

describe("staffCookieDomain", () => {
  it("is the parent domain, so both staff addresses share one sign-in", () => {
    expect(staffCookieDomain("dashboard.gestaltung360.com")).toBe(".gestaltung360.com");
    expect(staffCookieDomain("inventory.gestaltung360.com")).toBe(".gestaltung360.com");
  });

  it("is left out on local hosts, where browsers refuse it", () => {
    expect(staffCookieDomain("dashboard.localhost:3100")).toBeUndefined();
    expect(staffCookieDomain("127.0.0.1:3000")).toBeUndefined();
    expect(staffCookieDomain(null)).toBeUndefined();
  });

  it("names a cookie the server's session check still recognises", () => {
    expect(STAFF_COOKIE_NAME.startsWith("sb-")).toBe(true);
    expect(STAFF_COOKIE_NAME).toContain("-auth-token");
  });
});

describe("splitLocale / areaOfPath", () => {
  it("splits the locale prefix off", () => {
    expect(splitLocale("/ar/dashboard/leads/")).toEqual({ locale: "ar", bare: "/dashboard/leads" });
    expect(splitLocale("/en")).toEqual({ locale: "en", bare: "/" });
    expect(splitLocale("/store")).toEqual({ locale: null, bare: "/store" });
    expect(splitLocale("/enquiries")).toEqual({ locale: null, bare: "/enquiries" });
  });

  it("sorts paths into areas", () => {
    expect(areaOfPath("/dashboard")).toBe("home");
    expect(areaOfPath("/dashboard/leads/12")).toBe("dashboard");
    expect(areaOfPath("/dashboard/store")).toBe("inventory");
    expect(areaOfPath("/dashboard/store/stock")).toBe("inventory");
    expect(areaOfPath("/dashboard/store/suppliers/voltaat")).toBe("inventory");
    expect(areaOfPath("/dashboard/store/7/edit")).toBe("inventory");
    expect(areaOfPath("/dashboard/store/orders/9")).toBe("dashboard");
    expect(areaOfPath("/dashboard/store/discounts")).toBe("dashboard");
    expect(areaOfPath("/dashboard-old")).toBe("public");
    expect(areaOfPath("/sign-in")).toBe("auth");
    expect(areaOfPath("/reset-password")).toBe("auth");
    expect(areaOfPath("/sign-up")).toBe("public");
    expect(areaOfPath("/store/cart")).toBe("public");
    expect(areaOfPath("/")).toBe("public");
  });
});

describe("hostRoute", () => {
  const pass = { kind: "pass" };

  it("public site: no staff pages, the account page stays", () => {
    expect(hostRoute("main", "/en/dashboard/leads")).toEqual({ kind: "notFound" });
    expect(hostRoute("main", "/ar/dashboard/store/stock")).toEqual({ kind: "notFound" });
    expect(hostRoute("main", "/dashboard/customers")).toEqual({ kind: "notFound" });
    expect(hostRoute("main", "/en/dashboard")).toEqual(pass);
    expect(hostRoute("main", "/en")).toEqual(pass);
    expect(hostRoute("main", "/")).toEqual(pass);
    expect(hostRoute("main", "/ar/store/cart")).toEqual(pass);
    expect(hostRoute("main", "/en/sign-in")).toEqual(pass);
  });

  it("dashboard: its own pages and sign-in; the rest goes where it lives", () => {
    expect(hostRoute("dashboard", "/")).toEqual({ kind: "redirect", site: "dashboard", path: "/dashboard" });
    expect(hostRoute("dashboard", "/ar")).toEqual({ kind: "redirect", site: "dashboard", path: "/ar/dashboard" });
    expect(hostRoute("dashboard", "/en/dashboard")).toEqual(pass);
    expect(hostRoute("dashboard", "/en/dashboard/leads/4")).toEqual(pass);
    expect(hostRoute("dashboard", "/en/dashboard/store/orders")).toEqual(pass);
    expect(hostRoute("dashboard", "/en/sign-in")).toEqual(pass);
    expect(hostRoute("dashboard", "/en/dashboard/store/stock")).toEqual({
      kind: "redirect",
      site: "inventory",
      path: "/en/dashboard/store/stock",
    });
    expect(hostRoute("dashboard", "/en/store")).toEqual({ kind: "redirect", site: "main", path: "/en/store" });
    expect(hostRoute("dashboard", "/cad-champions/admin")).toEqual({
      kind: "redirect",
      site: "main",
      path: "/cad-champions/admin",
    });
  });

  it("inventory: stock pages and sign-in; the rest goes where it lives", () => {
    expect(hostRoute("inventory", "/en")).toEqual({ kind: "redirect", site: "inventory", path: "/en/dashboard/store" });
    expect(hostRoute("inventory", "/en/dashboard/store/restock")).toEqual(pass);
    expect(hostRoute("inventory", "/ar/sign-in")).toEqual(pass);
    expect(hostRoute("inventory", "/en/dashboard")).toEqual({ kind: "redirect", site: "dashboard", path: "/en/dashboard" });
    expect(hostRoute("inventory", "/en/dashboard/store/orders/3")).toEqual({
      kind: "redirect",
      site: "dashboard",
      path: "/en/dashboard/store/orders/3",
    });
    expect(hostRoute("inventory", "/en/pricing")).toEqual({ kind: "redirect", site: "main", path: "/en/pricing" });
  });
});
