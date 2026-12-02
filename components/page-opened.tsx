"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import { CONSENT_STORAGE_KEY, readCookie, resolveConsent } from "@/lib/analytics/consent";
import { openSignalMode, openSignalUrl } from "@/lib/analytics/page-open";

const MODE = openSignalMode();

function consented(): boolean {
  try {
    let local: string | null = null;
    try {
      local = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    } catch {
      local = null;
    }
    return resolveConsent({ local, cookie: readCookie(document.cookie) }, Date.now()) === "accepted";
  } catch {
    return false;
  }
}

/**
 * Tells the server a page is really on screen (lib/analytics/page-open.ts says
 * why and what is sent). Once per page: on arrival and on each in-app move.
 * A page loaded in a background tab or pre-rendered by the browser is reported
 * only when it becomes visible, and never if the visitor leaves it first.
 */
export function PageOpened() {
  const pathname = usePathname();

  useEffect(() => {
    if (MODE === "off") return;
    const url = openSignalUrl(pathname);
    if (!url) return;

    let sent = false;
    const send = () => {
      if (sent || document.visibilityState !== "visible") return;
      if (MODE === "consent" && !consented()) return;
      sent = true;
      document.removeEventListener("visibilitychange", send);
      // No cookie, no referrer, no body: the path in the URL is the whole message.
      void fetch(url, {
        method: "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: true,
        cache: "no-store",
      }).catch(() => {});
    };

    document.addEventListener("visibilitychange", send);
    send();
    return () => {
      document.removeEventListener("visibilitychange", send);
    };
  }, [pathname]);

  return null;
}
