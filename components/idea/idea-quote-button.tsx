"use client";

// "Ask for a quote" under the concept page: emails the owner once (0118).

import { useState, useTransition } from "react";

import { IDEA_COPY } from "./idea-copy";

export function IdeaQuoteButton({
  token,
  locale,
  done: initiallyDone,
  action,
}: {
  token: string;
  locale: "en" | "ar";
  done: boolean;
  action: (token: string) => Promise<boolean>;
}) {
  const c = IDEA_COPY[locale];
  const [done, setDone] = useState(initiallyDone);
  const [pending, start] = useTransition();
  if (done) {
    return (
      <p role="status" className="font-medium text-navy">
        {c.quoteDone}
      </p>
    );
  }
  return (
    <button
      type="button"
      className="g-btn-primary"
      disabled={pending}
      onClick={() => start(async () => setDone(await action(token).catch(() => false)))}
    >
      {c.quote}
    </button>
  );
}
