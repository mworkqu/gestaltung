import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { ProjectView } from "@/components/admin/project-view";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { buildProjectOverview } from "@/lib/admin/project-overview";
import type { ProjectOverviewPage } from "@/lib/admin/project-overview-server";
import { e2eFixturesEnabled } from "@/lib/e2e-fixtures";
import { asLocale } from "@/lib/locale";

// TEST-ONLY (lib/e2e-fixtures.ts): the admin's one-page project view with a
// STATIC sample project (no Supabase, no session), so the cards can be looked
// at and tested: four steps reached, three greyed out. 404 everywhere else.
// Nothing here is real data.

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

const ID = "00000000-0000-4000-8000-000000000001";

export default async function ProjectViewFixturePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  if (!e2eFixturesEnabled()) notFound();
  const { locale } = await params;
  setRequestLocale(locale);

  const overview = buildProjectOverview(
    {
      brief:
        "I want a small device that waters my plant when the soil is dry and shows the level on a screen.",
      notes: null,
      build_route: null,
      studio: {
        spec: {
          oneLine: "A plant waterer with a soil sensor and a small screen",
          features: ["Soil sensor", "Water pump", "Small screen"],
          understanding: {
            goal: "Keep one pot watered without daily attention.",
            howItWorks:
              "Reads the soil, runs the pump for a few seconds when it is dry.",
          },
        },
        answers: {
          idea: "plant waterer",
          power: "USB adapter",
          size: "fits on a shelf",
        },
        components: [
          {
            partId: "esp32",
            instanceId: "a",
            label: "ESP32 board",
            reason: "The controller that reads the sensor",
          },
          {
            partId: "soil",
            instanceId: "b",
            label: "Soil moisture sensor",
            reason: "Tells when the pot is dry",
          },
          {
            partId: "pump",
            instanceId: "c",
            label: "Mini water pump",
            reason: "Moves the water",
          },
          {
            partId: "res",
            instanceId: "d",
            label: "Resistor 1 kΩ",
            auto: true,
          },
        ],
        netlist: {
          nets: [
            { name: "GND", pins: ["a.GND", "b.GND", "c.GND"] },
            { name: "3V3", pins: ["a.3V3", "b.VCC"] },
          ],
        },
        wiringTicks: ["a.GND-b.GND"],
        checks: [
          { id: "power", ok: true, plain: "The board can power the sensor." },
          {
            id: "pump",
            ok: false,
            plain: "The pump needs a driver between it and the board.",
          },
        ],
        product: {
          chosenId: "d1",
          designs: [
            {
              id: "d1",
              archetype: "box",
              status: "ready",
              why: { en: "Simple and easy to print", ar: "بسيط وسهل الطباعة" },
              previewPath: null,
            },
          ],
        },
        lastStep: "enclosure",
      },
    },
    { inquiries: [], cadRuns: [], locale: asLocale(locale) },
  );

  const page: ProjectOverviewPage = {
    project: {
      id: ID,
      name: "Plant waterer",
      isTest: true,
      createdAt: "2026-11-20T08:00:00Z",
      updatedAt: "2026-11-21T10:30:00Z",
      lastActivity: "2026-11-21T10:30:00Z",
    },
    owner: {
      id: ID,
      name: "Sample Client",
      email: "client@example.com",
      phone: "+97433001122",
      anonymous: false,
      lastSignInAt: null,
      otherProjects: 2,
    },
    overview,
    pictures: new Map(),
    attachments: [{ name: "sketch.pdf", kind: "file", url: null, at: "2026-11-20T08:00:00Z" }],
    clientNotes: ["Front view of the box"],
    chatTurns: 4,
    events: [
      { type: "design_chosen", at: "2026-11-21T10:30:00Z" },
      { type: "wiring_opened", at: "2026-11-21T10:10:00Z" },
      { type: "brief_edited", at: "2026-11-20T08:05:00Z" },
    ],
    aiRuns: [
      {
        feature: "product",
        outcome: "error",
        error: "timeout",
        at: "2026-11-21T10:20:00Z",
      },
    ],
  };

  return (
    <MessagesScope scope="all">
      <div className="container py-6">
        <ProjectView page={page} locale={locale} />
      </div>
    </MessagesScope>
  );
}
