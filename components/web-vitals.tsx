"use client";

// Core Web Vitals from real visitors (not a lab test), sent to GA4 through the
// same consent-gated `track()` every other event uses. Before an Accept this
// does nothing at all, exactly like the funnel events.
//
// WHY THIS EXISTS
// Cloudflare Web Analytics already reports vitals for 100% of visitors without
// cookies, and that stays the headline number. This adds the same metrics
// *inside* GA4 so a slow page can be read next to what people did on it — e.g.
// "/en/store was slow for this visit, and the visit had no add_to_cart".
//
// WHAT IS SENT
// Only the metric name, a rounded number and Google's own good/poor rating.
// No URL, no identifier, nothing free-text. CLS is a ratio, so it is sent
// multiplied by 1000 (GA4 charts integers far better); divide by 1000 to read
// it. Every other metric is whole milliseconds.

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";

import { track, vitalIsFresh, type WebVitalMetric } from "@/lib/analytics";

const REPORTED: readonly string[] = ["LCP", "INP", "CLS", "FCP", "TTFB"];

function rating(value: unknown): "good" | "needs-improvement" | "poor" {
  return value === "good" || value === "needs-improvement" || value === "poor"
    ? value
    : "good";
}

export function WebVitals() {
  // When the page now on screen was shown: its load, or the last in-app move
  // (each of which Analytics counts as a page view).
  const pathname = usePathname();
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
  }, [pathname]);

  useReportWebVitals((metric) => {
    if (!REPORTED.includes(metric.name)) return;
    // A tab hidden long after its last page view would open an empty visit
    // (lib/analytics.ts vitalIsFresh explains).
    if (!vitalIsFresh(performance.now() - shownAt.current)) return;
    const raw = typeof metric.value === "number" ? metric.value : 0;
    if (!Number.isFinite(raw)) return;
    track("web_vitals", {
      metric: metric.name as WebVitalMetric,
      value: Math.round(metric.name === "CLS" ? raw * 1000 : raw),
      rating: rating((metric as { rating?: unknown }).rating),
    });
  });
  return null;
}
