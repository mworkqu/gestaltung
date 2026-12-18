import { describe, expect, it } from "vitest";

import { safeNextPath, signInHref } from "@/lib/auth/next-path";
import { PLUGIN_UTM_MEDIUM, pluginUtmSource, withPluginUtm } from "@/lib/plugin/link-utm";

describe("pluginUtmSource", () => {
  it("names the chat when known, else plugin", () => {
    expect(pluginUtmSource("claude")).toBe("claude");
    expect(pluginUtmSource("chatgpt")).toBe("chatgpt");
    expect(pluginUtmSource("other")).toBe("plugin");
    expect(pluginUtmSource(undefined)).toBe("plugin");
    expect(pluginUtmSource("evil&utm_medium=x")).toBe("plugin");
  });
});

describe("withPluginUtm", () => {
  it("uses the medium GA4's AI Assistant channel matches", () => {
    expect(PLUGIN_UTM_MEDIUM).toBe("ai-assistant");
  });

  it("adds source and medium to a plain link", () => {
    expect(withPluginUtm("https://gestaltung360.com/en/store/cart", "claude")).toBe(
      "https://gestaltung360.com/en/store/cart?utm_source=claude&utm_medium=ai-assistant",
    );
  });

  it("never gives a source without a medium", () => {
    for (const chat of ["claude", "chatgpt", "other", null]) {
      const u = new URL(withPluginUtm("https://gestaltung360.com/en/handoff/abc", chat));
      expect(u.searchParams.get("utm_source")).toBeTruthy();
      expect(u.searchParams.get("utm_medium")).toBe("ai-assistant");
    }
  });

  it("keeps the path, the token, other query values and the hash", () => {
    const u = new URL(withPluginUtm("https://gestaltung360.com/ar/projects/p-1/studio?step=enclosure#top", "chatgpt"));
    expect(u.pathname).toBe("/ar/projects/p-1/studio");
    expect(u.searchParams.get("step")).toBe("enclosure");
    expect(u.searchParams.get("utm_source")).toBe("chatgpt");
    expect(u.hash).toBe("#top");
  });

  it("replaces values already there instead of doubling them", () => {
    const once = withPluginUtm("https://gestaltung360.com/en/store/cart", "claude");
    expect(withPluginUtm(once, "claude")).toBe(once);
  });

  it("leaves something that is not an absolute link alone", () => {
    expect(withPluginUtm("/en/store/cart", "claude")).toBe("/en/store/cart");
    expect(withPluginUtm("", "claude")).toBe("");
  });

  it("survives the sign-in return path (a signed-out person opening the project link)", () => {
    const u = new URL(withPluginUtm("https://gestaltung360.com/en/projects/p-1/studio?step=enclosure", "claude"));
    const path = `${u.pathname}${u.search}`;
    expect(safeNextPath(path, "en")).toBe(path);
    const back = new URL(signInHref("en", path), "https://gestaltung360.com").searchParams.get("next");
    expect(back).toBe(path);
  });
});
