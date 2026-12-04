import { describe, expect, it } from "vitest";

import { claudeInstallLink } from "./install-link";

const OK = { name: "Gestaltung360", mcpUrl: "https://gestaltung360.com/api/mcp" };

describe("claudeInstallLink", () => {
  it("builds the documented add-custom-connector link", () => {
    const link = claudeInstallLink(OK);
    expect(link).not.toBeNull();
    const u = new URL(link!);
    expect(u.origin + u.pathname).toBe("https://claude.ai/customize/connectors");
    expect(u.searchParams.get("modal")).toBe("add-custom-connector");
    expect(u.searchParams.get("connectorName")).toBe("Gestaltung360");
    expect(u.searchParams.get("connectorUrl")).toBe("https://gestaltung360.com/api/mcp");
  });

  it("percent-encodes the address, so the dialog receives it whole", () => {
    const link = claudeInstallLink(OK)!;
    // The raw query must not carry bare slashes or colons from our URL.
    expect(link).toContain("connectorUrl=https%3A%2F%2Fgestaltung360.com%2Fapi%2Fmcp");
  });

  it("uses the org-wide dialog when asked", () => {
    const u = new URL(claudeInstallLink({ ...OK, admin: true })!);
    expect(u.origin + u.pathname).toBe("https://claude.ai/admin-settings/connectors");
    expect(u.searchParams.get("modal")).toBe("add-custom-connector");
  });

  it("refuses a non-https address", () => {
    expect(claudeInstallLink({ ...OK, mcpUrl: "http://gestaltung360.com/api/mcp" })).toBeNull();
  });

  it("refuses a non-standard port, which Claude will not connect to", () => {
    expect(claudeInstallLink({ ...OK, mcpUrl: "https://gestaltung360.com:8443/api/mcp" })).toBeNull();
    // :443 is the default and survives.
    expect(claudeInstallLink({ ...OK, mcpUrl: "https://gestaltung360.com:443/api/mcp" })).not.toBeNull();
  });

  it("refuses nonsense instead of building a broken link", () => {
    expect(claudeInstallLink({ ...OK, mcpUrl: "not a url" })).toBeNull();
    expect(claudeInstallLink({ ...OK, name: "   " })).toBeNull();
  });
});
