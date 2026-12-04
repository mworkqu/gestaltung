// One-click "add our connector" links for the chat hosts that support them.
//
// A website cannot install a connector into somebody's assistant: the assistant
// reaches out to us, never the other way round. What Anthropic does publish is a
// link that opens Claude's own "Add custom connector" dialog with the name and
// address already filled in, so the person confirms instead of typing. Claude
// still shows the dialog and still marks the values as coming from an external
// link — that is deliberate on their side and we must not imply otherwise.
//
// OpenAI publishes no equivalent for ChatGPT, so there is no ChatGPT link here.
// Do not invent one; /connect carries the manual steps for that case.
//
// Format (claude.com/docs/connectors/custom/add-unlisted):
//   https://claude.ai/customize/connectors
//     ?modal=add-custom-connector&connectorName=<name>&connectorUrl=<url>

/** Where Claude's add-connector dialog lives. */
const CLAUDE_CONNECTORS = "https://claude.ai/customize/connectors";

/** The same parameters work on the org-wide dialog, for a Team/Enterprise owner. */
const CLAUDE_ADMIN_CONNECTORS = "https://claude.ai/admin-settings/connectors";

export type InstallLinkOptions = {
  /** The connector name Claude shows in the dialog. */
  name: string;
  /** Our MCP endpoint, absolute and https. */
  mcpUrl: string;
  /** Prefill the organisation-wide dialog instead of the personal one. */
  admin?: boolean;
};

/**
 * A link that opens Claude with our connector prefilled, or null when the
 * address could not be used. Claude refuses a URL on a non-standard port, so
 * one is rejected here rather than sending the person to a dialog that fails.
 */
export function claudeInstallLink({ name, mcpUrl, admin = false }: InstallLinkOptions): string | null {
  let parsed: URL;
  try {
    parsed = new URL(mcpUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  // An explicit port other than 443 is dropped by Claude's own validation.
  if (parsed.port && parsed.port !== "443") return null;
  if (!name.trim()) return null;

  const base = admin ? CLAUDE_ADMIN_CONNECTORS : CLAUDE_CONNECTORS;
  const q = new URLSearchParams({
    modal: "add-custom-connector",
    connectorName: name.trim(),
    connectorUrl: parsed.toString(),
  });
  return `${base}?${q.toString()}`;
}
