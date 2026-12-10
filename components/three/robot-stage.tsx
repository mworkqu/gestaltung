"use client";

// The stage for the demo robot (components/three/robot-model.ts): a still
// picture first (server-rendered, the LCP image), then the live 3D model once
// the page has loaded, the browser is idle and the stage is on screen. three.js
// is fetched with a dynamic import() from inside an effect, so it is never in
// first-load JavaScript and never runs on the server. Without WebGL (or with
// Save-Data) the still picture simply stays.
//
// Uses no next-intl messages: every string arrives as a prop, so pages need no
// client message scope for it.

import { useEffect, useRef, useState, type ReactNode } from "react";

import type { RobotApi } from "@/components/three/robot-model";
import { cn } from "@/lib/utils";

export const ROBOT_POSTER = { src: "/redesign/robot.webp", small: "/redesign/robot-480.webp", width: 960, height: 720 } as const;

/** The still picture. Rendered by server components and passed in as `poster`. */
export function RobotPoster({ eager = false, sizes = "(min-width: 1024px) 560px, calc(100vw - 52px)" }: { eager?: boolean; sizes?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static pre-sized WebPs; this project does not use next/image
    <img
      src={ROBOT_POSTER.src}
      srcSet={`${ROBOT_POSTER.small} 480w, ${ROBOT_POSTER.src} 960w`}
      sizes={sizes}
      width={ROBOT_POSTER.width}
      height={ROBOT_POSTER.height}
      alt=""
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      decoding="async"
      className="absolute inset-0 h-full w-full object-cover"
    />
  );
}

function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export function RobotStage({
  lang,
  label,
  hint,
  poster,
  auto = false,
  explode,
  className,
}: {
  lang: "en" | "ar";
  /** Accessible name of the model. */
  label: string;
  /** "Drag to turn · hover a part to see its name". */
  hint: string;
  poster: ReactNode;
  /** Assemble / explode on a loop (Home). Off under reduced motion. */
  auto?: boolean;
  /** Controlled explode value 0..1 (Concept slider). Turns `auto` off once set. */
  explode?: number;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const api = useRef<RobotApi | null>(null);
  const explodeRef = useRef(explode);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const el = box.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saveData || !webglAvailable()) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    let cancelled = false;
    const cleanups: (() => void)[] = [];
    const whenLoaded = () =>
      new Promise<void>((resolve) => {
        if (document.readyState === "complete") return resolve();
        const on = () => resolve();
        window.addEventListener("load", on, { once: true });
        cleanups.push(() => window.removeEventListener("load", on));
      });
    const whenIdle = () =>
      new Promise<void>((resolve) => {
        const ric = window.requestIdleCallback;
        if (ric) {
          const id = ric(() => resolve(), { timeout: 2500 });
          cleanups.push(() => window.cancelIdleCallback?.(id));
        } else {
          const id = window.setTimeout(resolve, 200);
          cleanups.push(() => window.clearTimeout(id));
        }
      });
    const whenVisible = () =>
      new Promise<void>((resolve) => {
        if (!("IntersectionObserver" in window)) return resolve();
        const io = new IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting)) {
              io.disconnect();
              resolve();
            }
          },
          { rootMargin: "200px" },
        );
        io.observe(el);
        cleanups.push(() => io.disconnect());
      });

    void (async () => {
      await whenLoaded();
      await whenIdle();
      await whenVisible();
      if (cancelled) return;
      try {
        const { mountRobot } = await import("@/components/three/robot-model");
        if (cancelled) return;
        api.current = mountRobot(cv, {
          lang,
          auto: auto && !reduce && explodeRef.current === undefined,
          spin: !reduce,
          explode: explodeRef.current ?? 0,
          label: tip.current,
        });
        setLive(true);
      } catch {
        // No WebGL context after all (blocked GPU, lost context): keep the picture.
      }
    })();

    return () => {
      cancelled = true;
      for (const c of cleanups) c();
      api.current?.dispose();
      api.current = null;
    };
  }, [lang, auto]);

  useEffect(() => {
    explodeRef.current = explode;
    if (explode !== undefined) api.current?.setExplode(explode);
  }, [explode]);

  return (
    <div
      ref={box}
      data-testid="robot-stage"
      data-live={live ? "1" : "0"}
      className={cn("relative h-[320px] w-full overflow-hidden rounded-[14px] bg-well sm:h-[440px]", className)}
    >
      <div className={cn("transition-opacity duration-500", live ? "opacity-0" : "opacity-100")} aria-hidden={live}>
        {poster}
      </div>
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        className={cn(
          "absolute inset-0 block h-full w-full cursor-grab touch-pan-y transition-opacity duration-500",
          live ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      {/* Hovered part name; the model positions it in canvas pixels. */}
      <div
        ref={tip}
        dir={lang === "ar" ? "rtl" : "ltr"}
        className="pointer-events-none absolute whitespace-nowrap rounded-md bg-navy px-2.5 py-1 text-[13px] text-white opacity-0 transition-opacity duration-150"
        style={{ left: 0, top: 0 }}
      />
      <span className="pointer-events-none absolute bottom-2.5 start-3.5 text-[13px] text-steel">{hint}</span>
    </div>
  );
}
