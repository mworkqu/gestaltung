import { getSessionContextCached, isSuperAdminSession } from "@/lib/auth/guards";
import { ideaHtmlByToken, ideaHtmlForOwner } from "@/lib/idea/server";
import { rawHeaders, withHeightReporter } from "@/lib/idea/raw";

// The generated concept page itself (migration 0118), for the frame on
// /<locale>/idea/<token>. Only a page that is ready AND visible to the client
// is served; anything else is a plain 404. With ?preview=1 a signed-in
// super_admin also gets a page that is not visible yet (held, or auto-send off). The page picks its language from
// ?lang=en|ar on its own.
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let html = await ideaHtmlByToken(token);
  if (!html && new URL(request.url).searchParams.get("preview") === "1") {
    const session = await getSessionContextCached().catch(() => null);
    if (isSuperAdminSession(session)) html = await ideaHtmlForOwner(token);
  }
  if (!html) return new Response("Not found", { status: 404, headers: { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" } });
  return new Response(withHeightReporter(html), { status: 200, headers: rawHeaders() });
}
