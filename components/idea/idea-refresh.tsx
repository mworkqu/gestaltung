"use client";

// Re-reads the server page every few seconds while the client waits for their
// questions or their concept page (/idea/<token>).

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function IdeaRefresh({ everyS }: { everyS: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, everyS * 1000);
    return () => window.clearInterval(id);
  }, [router, everyS]);
  return null;
}
