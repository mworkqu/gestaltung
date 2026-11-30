// Per-case labelling for the single lead endpoint (/api/store-lead). Every
// contact touchpoint on the site posts a `source`; each one is its own "case"
// with a distinct email subject. Add a new case here and post its `source`
// from the form.

export type LeadSourceDef = {
  label: string;
  subject: (name: string, ctx: { count: number }) => string;
  fallbackMessage: string;
};

export const SOURCES: Record<string, LeadSourceDef> = {
  contact_form: {
    label: "Contact form",
    subject: (n) => `New contact message — ${n}`,
    fallbackMessage: "Contact form submission.",
  },
  store_callback: {
    label: "Store callback",
    subject: (n) => `New store callback request — ${n}`,
    fallbackMessage: "Store landing — requested a callback.",
  },
  bom_quote: {
    label: "BOM quote request",
    subject: (n, { count }) => `Quote request — ${n} · ${count} unstocked item${count === 1 ? "" : "s"}`,
    fallbackMessage: "Bill of materials — quote request.",
  },
  drawing_request: {
    label: "Drawing request",
    subject: (n) => `New drawing request — ${n}`,
    fallbackMessage: "Help me draw it — new drawing project.",
  },
  // Design Studio "Get it made" (P5-13): the design name, the project link and
  // the part names. The visitor may have no name on file: a neutral one is used.
  studio_quote: {
    label: "Design Studio request",
    subject: (n) => `Design Studio — get it made — ${n}`,
    fallbackMessage: "Design Studio — get it made.",
  },
  // Design Studio "Request printing" (P5-14): the printable parts of the design,
  // their material and grams, and the STLs the visitor uploaded to their own
  // folder of the private cad-files bucket. Quantity is always 1.
  print_request: {
    label: "Print request",
    subject: (n, { count }) => `Print request — ${n} · ${count} part${count === 1 ? "" : "s"}`,
    fallbackMessage: "Design Studio — print request.",
  },
  // "Order a project" (/order): the visitor's idea in their own words plus up to
  // five attachments in the private quote-uploads bucket (lib/leads/project-files.ts).
  project_request: {
    label: "Project request",
    subject: (n, { count }) => `New project request — ${n}${count ? ` · ${count} file${count === 1 ? "" : "s"}` : ""}`,
    fallbackMessage: "Project request.",
  },
  // The free idea summary (lib/intake): a visitor left a WhatsApp number to
  // read it. The message is the owner report, composed on the server from the
  // project itself (lib/intake/owner-report.ts), never from the request body.
  idea_summary: {
    label: "Idea summary",
    subject: (n) => `New idea — ${n}`,
    fallbackMessage: "Idea summary requested.",
  },
  // A customer paid for the full report (lib/evaluation/report-server.ts). The
  // server writes this lead itself; the message is the owner report with the
  // cost ladder (lib/intake/owner-report.ts).
  report_paid: {
    label: "Report paid",
    subject: (n) => `Report paid — ${n}`,
    fallbackMessage: "Report paid.",
  },
  // A project sent from the client's own AI chat through the MCP server
  // (lib/plugin/server). The server writes this lead itself; the subject names
  // the chat app, see pluginProjectSubject.
  plugin_project: {
    label: "Chat plugin project",
    subject: (n) => pluginProjectSubject(n, "claude"),
    fallbackMessage: "Plugin project.",
  },
  // A paid engineer meeting booked from the chat plugin or from the website
  // (lib/meetings). The booking code writes this lead itself; the subject
  // carries the time, see meetingBookedSubject in lib/meetings/email.ts.
  meeting: {
    label: "Engineer meeting",
    subject: (n) => `New meeting booked — ${n}`,
    fallbackMessage: "Engineer meeting booked.",
  },
};

/** Which AI chat sent a plugin project (plugin_handoffs.source). */
export type PluginChatSource = "claude" | "chatgpt" | "other";

const PLUGIN_CHAT_NAME: Record<PluginChatSource, string> = {
  claude: "Claude",
  chatgpt: "ChatGPT",
  other: "an AI chat",
};

/** "New project from Claude — <name>" / "from ChatGPT" / "from an AI chat". */
export function pluginProjectSubject(name: string, source: PluginChatSource): string {
  return `New project from ${PLUGIN_CHAT_NAME[source] ?? PLUGIN_CHAT_NAME.other} — ${name}`;
}

/** The source a body names; an unknown or missing one is treated as the homepage callback. */
export function sourceFor(key: unknown): LeadSourceDef {
  return typeof key === "string" && Object.hasOwn(SOURCES, key) ? SOURCES[key] : SOURCES.store_callback;
}

// contact_form only: /contact?kind=school (from /students) or ?kind=institution (from
// /pricing) tags the lead. The message (saved and emailed) starts with the tag and the
// email subject gets the suffix, so no column is needed.
export type ContactKind = { tag: string; subject: string };

export const CONTACT_KINDS: Record<string, ContactKind> = {
  school: { tag: "School / class project", subject: " (school / class project)" },
  institution: { tag: "Institution / team plan", subject: " (institution / team plan)" },
  partner: { tag: "Partnership", subject: " (partnership)" },
  // 3g: a teacher asking for an invoice for their class parts order. Sent by
  // the class page's "Request an invoice" action, never by the public form.
  school_invoice: { tag: "School invoice request", subject: " (school invoice request)" },
};
