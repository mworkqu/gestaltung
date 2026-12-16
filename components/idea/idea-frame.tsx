"use client";

// The generated concept page in a sealed frame: sandbox="allow-scripts" only,
// so it gets an opaque origin and can never read the site's cookies or login.
// The page reports its height (lib/idea/raw.ts) so there is one scrollbar.

import { useEffect, useRef, useState } from "react";

export function IdeaFrame({ src, title }: { src: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.source !== ref.current?.contentWindow) return;
      const h = Number((e.data as { ideaHeight?: unknown } | null)?.ideaHeight);
      if (Number.isFinite(h) && h > 200 && h < 40000) setHeight(Math.ceil(h));
    }
    window.addEventListener("message", onMessage);
    // The frame may have reported before this listener existed: ask again
    // (the frame's own origin is opaque, hence "*"; only a height comes back).
    const ask = () => ref.current?.contentWindow?.postMessage({ ideaHeightAsk: true }, "*");
    ask();
    const frame = ref.current;
    frame?.addEventListener("load", ask);
    return () => {
      window.removeEventListener("message", onMessage);
      frame?.removeEventListener("load", ask);
    };
  }, []);
  return (
    <iframe
      ref={ref}
      src={src}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="block w-full rounded-[14px] border border-line bg-white"
      style={{ height: height ?? "85vh", minHeight: 480 }}
    />
  );
}
