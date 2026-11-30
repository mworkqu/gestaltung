import { z } from "zod";

import { requireUser } from "@/lib/auth/guards";
import { jsonError, jsonOk, parseJsonBody } from "@/lib/http";
import { unlockSummary } from "@/lib/intake/server";
import { asLocale } from "@/lib/locale";
import { UUID_RE } from "@/lib/uuid";

// The free idea summary opens once the visitor leaves a WhatsApp number
// (owner decision 2026-11-30: no idea leaves without a way to reach its owner).
// Guests are allowed — the project already belongs to their anonymous session.
// One lead per project; a second call is a no-op.

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  projectId: z.string().regex(UUID_RE),
  name: z.string().trim().max(120).optional().default(""),
  phone: z.string().trim().max(40).optional().default(""),
  email: z.string().trim().max(160).optional().default(""),
  locale: z.string().optional(),
});

export async function POST(request: Request) {
  const body = await parseJsonBody(request, bodySchema);
  if (!body.ok) return body.response;
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  const { projectId, name, phone, email, locale } = body.data;
  const result = await unlockSummary(auth.supabase, auth.user, new URL(request.url).origin, {
    projectId,
    name,
    phone,
    email,
    locale: asLocale(locale),
  });
  if (!result.ok) {
    return jsonError(result.error, result.error === "not_found" ? 404 : result.error === "invalid_phone" ? 422 : 500);
  }
  return jsonOk({ ok: true, already: result.already });
}
