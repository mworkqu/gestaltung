import { describe, expect, it } from "vitest";

import { HEIGHT_SCRIPT, IDEA_CSP, rawHeaders, withHeightReporter } from "./raw";

describe("idea raw", () => {
  it("CSP sandboxes and blocks the network", () => {
    expect(IDEA_CSP).toContain("sandbox allow-scripts");
    expect(IDEA_CSP).toContain("connect-src 'none'");
    expect(rawHeaders()["Content-Security-Policy"]).toBe(IDEA_CSP);
  });
  it("withHeightReporter inserts before </body>", () => {
    const out = withHeightReporter("<html><body>x</body></html>");
    expect(out).toBe(`<html><body>x${HEIGHT_SCRIPT}</body></html>`);
  });
  it("appends when there is no </body>", () => {
    expect(withHeightReporter("<p>x</p>")).toBe(`<p>x</p>${HEIGHT_SCRIPT}`);
  });
});
