import { acceptOpenSignal } from "@/lib/analytics/page-open";
import { emptyStatus } from "@/lib/http";

// The "page opened" signal (lib/analytics/page-open.ts). This route reads no
// cookie, no body and no query, and stores nothing: answering 204 is what tells
// server.mjs's access log to write "this page was shown". Anything else is 400
// and counts nothing.
export async function POST(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const ok = acceptOpenSignal(path, request.headers.get("sec-fetch-site"));
  return emptyStatus(ok ? 204 : 400);
}
