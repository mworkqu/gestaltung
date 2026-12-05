// Where a visit from the chat plugin is filed in Analytics (review 2026-12-05).
//
// Every link the plugin hands a person carries `utm_source` (which chat) and
// `utm_medium=ai-assistant`. GA4's "AI Assistant" channel is exactly "medium
// is ai-assistant", so plugin visits land beside the ones that arrive from an
// AI chat's own links instead of in "Unassigned". Pure: no request, no env.

export const PLUGIN_UTM_MEDIUM = "ai-assistant";

/** `plugin` when we could not tell which chat called us. */
export function pluginUtmSource(chat: string | null | undefined): "claude" | "chatgpt" | "plugin" {
  return chat === "claude" || chat === "chatgpt" ? chat : "plugin";
}

/**
 * The same link with the two values added (or replaced). Path, other query
 * values and the hash are kept as they are, so a hand-off token, `?step=` and
 * a sign-in return path all survive. Anything that is not an absolute URL is
 * returned untouched.
 */
export function withPluginUtm(link: string, chat: string | null | undefined): string {
  try {
    const u = new URL(link);
    u.searchParams.set("utm_source", pluginUtmSource(chat));
    u.searchParams.set("utm_medium", PLUGIN_UTM_MEDIUM);
    return u.toString();
  } catch {
    return link;
  }
}
