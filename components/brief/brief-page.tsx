import { MessagesScope } from "@/components/i18n/messages-scope";
import { turnstileEnabledForPages } from "@/lib/turnstile-server";

import { BriefWizard } from "./brief-wizard";

// Server part of "Start a project" on /projects/new: its own file so the brief
// gets the "brief" message scope while the drawing-request form on the same
// route keeps the "projects" scope. The page calls setRequestLocale first.
export async function BriefPage() {
  const turnstileEnabled = await turnstileEnabledForPages();
  return (
    <MessagesScope scope="brief">
      <BriefWizard turnstileEnabled={turnstileEnabled} />
    </MessagesScope>
  );
}
