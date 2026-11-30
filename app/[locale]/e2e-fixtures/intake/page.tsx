import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { MessagesScope } from "@/components/i18n/messages-scope";
import { e2eFixturesEnabled } from "@/lib/e2e-fixtures";

import { IntakeFixture } from "./intake-fixture";

// TEST-ONLY (lib/e2e-fixtures.ts): the front door (components/intake/intake-door.tsx)
// with no database behind it — the door reports what it WOULD do. 404 everywhere else.

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function IntakeFixturePage({ params }: { params: Promise<{ locale: string }> }) {
  if (!e2eFixturesEnabled()) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <MessagesScope scope="project">
      <div className="container max-w-xl space-y-6 py-12">
        <IntakeFixture />
      </div>
    </MessagesScope>
  );
}
