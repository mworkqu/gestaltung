// How a generated idea page is served (migration 0118). Pure.
//
// The page is Claude's HTML, so it is treated as untrusted: it is served with
// its own enforced CSP whose `sandbox` gives it an opaque origin (no access to
// the site's cookies, storage or login, even when opened directly), and the
// only outside addresses it can reach are three.js (pinned) and Google Fonts.
// The website shows it in <iframe sandbox="allow-scripts">.

import { THREE_BASE } from "./check";

export const IDEA_CSP = [
  "sandbox allow-scripts",
  "default-src 'none'",
  `script-src 'unsafe-inline' ${THREE_BASE}`,
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src data: blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join("; ");

/** Tells the parent page how tall the content is, so the frame shows it whole without a second scrollbar. */
export const HEIGHT_SCRIPT = `<script>(function(){if(parent===window)return;var last=0;document.documentElement.style.overflowY="hidden";function send(force){var h=Math.ceil(document.documentElement.scrollHeight);if(force===true||Math.abs(h-last)>2){last=h;parent.postMessage({ideaHeight:h},"*");}}window.addEventListener("message",function(e){if(e.source===parent&&e.data&&e.data.ideaHeightAsk)send(true);});window.addEventListener("load",function(){send(true);});new ResizeObserver(send).observe(document.documentElement);setInterval(send,1500);})();</script>`;

/** The stored page with the height reporter added just before </body> (or at the end). */
export function withHeightReporter(html: string): string {
  const i = html.toLowerCase().lastIndexOf("</body>");
  return i < 0 ? html + HEIGHT_SCRIPT : html.slice(0, i) + HEIGHT_SCRIPT + html.slice(i);
}

export function rawHeaders(): Record<string, string> {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": IDEA_CSP,
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
  };
}
