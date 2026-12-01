import { describe, expect, it } from "vitest";

import type { ArrivalRecord } from "./arrivals";
import {
  buildEmployees,
  employeeLine,
  nameFromEmail,
  normalEmail,
  uploadResult,
  uploadsBy,
  type StaffIdentityInput,
  type StaffProfileInput,
} from "./employees";

// Invented people and example.com addresses throughout. Real staff names and
// addresses must never be committed as fixtures — this is a private detail of
// the owner's business, not test data.
const OWNER = "11111111-1111-4111-8111-111111111111";
const HR = "22222222-2222-4222-8222-222222222222";
const WORKER = "33333333-3333-4333-8333-333333333333";

const profiles: StaffProfileInput[] = [
  { id: OWNER, full_name: "The Owner", role: "super_admin", created_at: "2026-06-05T00:00:00Z" },
  { id: HR, full_name: null, role: "super_admin", created_at: "2026-12-01T00:00:00Z" },
  { id: WORKER, full_name: "Workshop Hand", role: "workshop", created_at: "2026-06-10T00:00:00Z" },
  { id: "44444444-4444-4444-8444-444444444444", full_name: "A customer", role: "client", created_at: "2026-07-01T00:00:00Z" },
];

const identities: StaffIdentityInput[] = [
  { id: OWNER, email: "owner@example.com", lastSignInAt: "2026-12-02T06:00:00Z" },
  { id: HR, email: "NewHand.1204@example.com", lastSignInAt: "2026-12-01T10:00:00Z" },
  { id: WORKER, email: "worker@example.com", lastSignInAt: null },
];

const arrival = (over: Partial<ArrivalRecord> = {}): ArrivalRecord => ({
  version: 1,
  photo: "2026-12-01-1432-7f3a.jpg",
  name: null,
  condition: "new",
  qty: 1,
  comment: null,
  by: "newhand.1204@example.com",
  at: "2026-12-01T14:32:00Z",
  ...over,
});

const seen = (record: ArrivalRecord, photoPresent = true) => ({ record, photoPresent });

const AI_MATCH = {
  what: "Blue PLA filament spool",
  keywords: ["pla", "filament"],
  match: { partId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Bambu PLA Basic — Blue", sku: "PLA-BLUE" },
  others: [],
  confidence: "high" as const,
  at: "2026-12-01T15:00:00Z",
  model: "local",
};

describe("small pieces", () => {
  it("normalises an e-mail the way the sign-in form does not", () => {
    expect(normalEmail("  NewHand.1204@Example.com ")).toBe("newhand.1204@example.com");
    expect(normalEmail(null)).toBe("");
  });

  it("makes a readable name out of an address", () => {
    expect(nameFromEmail("first.last@example.com")).toBe("First Last");
    expect(nameFromEmail("newhand.1204@example.com")).toBe("Newhand");
    expect(nameFromEmail("")).toBe("Someone");
  });

  it("says what became of one upload", () => {
    expect(uploadResult(arrival(), true)).toBe("waiting");
    expect(uploadResult(arrival({ ai: { ...AI_MATCH, match: null } }), true)).toBe("no_match");
    expect(uploadResult(arrival({ ai: AI_MATCH }), true)).toBe("matched");
    // The folder has gone to the USB drive: the note is still here, the photo is not.
    expect(uploadResult(arrival({ ai: AI_MATCH }), false)).toBe("no_photo");
  });
});

describe("buildEmployees", () => {
  it("lists every staff account, including one that has sent nothing", () => {
    const v = buildEmployees({ profiles, identities, arrivals: [] });
    // Nobody has uploaded, so the tie-break is the name, A to Z.
    expect(v.employees.map((e) => e.name)).toEqual(["Newhand", "The Owner", "Workshop Hand"]);
    expect(v.totals).toMatchObject({ people: 3, idle: 3, uploads: 0 });
    // A customer is not an employee.
    expect(v.employees.some((e) => e.name === "A customer")).toBe(false);
  });

  it("counts uploads, items and how each one turned out, per person", () => {
    const v = buildEmployees({
      profiles,
      identities,
      arrivals: [
        seen(arrival({ photo: "2026-12-01-1432-aaa.jpg", qty: 3, ai: AI_MATCH })),
        seen(arrival({ photo: "2026-12-01-1500-bbb.jpg", qty: 1, condition: "used", ai: { ...AI_MATCH, match: null } })),
        seen(arrival({ photo: "2026-12-01-1600-ccc.jpg", qty: 2 })),
        seen(arrival({ photo: "2026-11-30-0900-ddd.jpg", by: "worker@example.com", qty: 1, condition: "damaged" }), false),
      ],
    });

    const hr = v.employees.find((e) => e.email === "newhand.1204@example.com")!;
    expect(hr.uploads).toBe(3);
    expect(hr.units).toBe(6);
    expect({ matched: hr.matched, noMatch: hr.noMatch, waiting: hr.waiting }).toEqual({ matched: 1, noMatch: 1, waiting: 1 });
    expect(hr.byCondition).toEqual({ new: 2, good: 0, used: 1, damaged: 0 });
    expect(hr.firstAt).toBe("2026-12-01T14:32:00Z");

    const ahmad = v.employees.find((e) => e.name === "Workshop Hand")!;
    expect(ahmad.noPhoto).toBe(1);

    expect(v.totals).toMatchObject({ uploads: 4, units: 7, matched: 1, noMatch: 1, waiting: 1, noPhoto: 1 });
  });

  it("matches the sender whatever case the app sent", () => {
    // The profile's e-mail is stored with capitals; the app sent lower case.
    const v = buildEmployees({ profiles, identities, arrivals: [seen(arrival({ by: "NEWHAND.1204@EXAMPLE.COM" }))] });
    expect(v.employees.find((e) => e.email === "newhand.1204@example.com")!.uploads).toBe(1);
    expect(v.hasUnknownSenders).toBe(false);
  });

  it("an address with no account gets its own row and is flagged", () => {
    const v = buildEmployees({ profiles, identities, arrivals: [seen(arrival({ by: "stranger@example.com" }))] });
    expect(v.hasUnknownSenders).toBe(true);
    const stranger = v.employees.find((e) => e.email === "stranger@example.com")!;
    expect(stranger.id).toBeNull();
    expect(stranger.role).toBe("none");
    expect(stranger.uploads).toBe(1);
  });

  it("busiest first, and the viewer's own row is marked", () => {
    const v = buildEmployees({
      profiles,
      identities,
      viewerId: OWNER,
      arrivals: [seen(arrival({ by: "worker@example.com" })), seen(arrival({ photo: "2026-12-01-1433-x.jpg", by: "worker@example.com" }))],
    });
    expect(v.employees[0].name).toBe("Workshop Hand");
    expect(v.employees.find((e) => e.isYou)?.name).toBe("The Owner");
  });

  it("prefers what the employee typed over the AI's guess, and says which it is", () => {
    const v = buildEmployees({
      profiles,
      identities,
      arrivals: [
        // Distinct times, so "newest first" decides the order and not the
        // order they happened to be read off the disk in.
        seen(arrival({ photo: "2026-12-01-1433-aaa.jpg", at: "2026-12-01T14:33:00Z", name: "Blue filament", ai: AI_MATCH })),
        seen(arrival({ photo: "2026-12-01-1432-bbb.jpg", at: "2026-12-01T14:32:00Z", ai: AI_MATCH })),
      ],
    });
    const [typed, guessed] = v.log;
    expect(typed.what).toBe("Blue filament");
    expect(typed.whatIsGuess).toBe(false);
    expect(guessed.what).toBe("Blue PLA filament spool");
    expect(guessed.whatIsGuess).toBe(true);
    // Either way the AI's match is kept: it is the result, not the name.
    expect(typed.matchName).toBe("Bambu PLA Basic — Blue");
  });

  it("the log is newest first across everyone, and filters by person", () => {
    const v = buildEmployees({
      profiles,
      identities,
      arrivals: [
        seen(arrival({ photo: "2026-11-30-0900-old.jpg", at: "2026-11-30T09:00:00Z" })),
        seen(arrival({ photo: "2026-12-02-1000-new.jpg", at: "2026-12-02T10:00:00Z", by: "worker@example.com" })),
      ],
    });
    expect(v.log.map((u) => u.photo)).toEqual(["2026-12-02-1000-new.jpg", "2026-11-30-0900-old.jpg"]);
    expect(uploadsBy(v, "WORKER@example.com").map((u) => u.photo)).toEqual(["2026-12-02-1000-new.jpg"]);
  });
});

describe("employeeLine", () => {
  const v = (arrivals: Parameters<typeof buildEmployees>[0]["arrivals"]) => buildEmployees({ profiles, identities, arrivals });

  it("counts what the owner has done with each upload, apart from the AI", () => {
    const view = buildEmployees({
      profiles,
      identities,
      arrivals: [
        seen(arrival({ photo: "2026-12-01-1432-a.jpg", at: "2026-12-01T14:32:00Z", inbox: "inbox/2026-12-01-xx.jpg", ai: AI_MATCH })),
        seen(arrival({ photo: "2026-12-01-1433-b.jpg", at: "2026-12-01T14:33:00Z", skipped: true })),
        seen(arrival({ photo: "2026-12-01-1434-c.jpg", at: "2026-12-01T14:34:00Z" })),
      ],
    });
    expect(view.totals).toMatchObject({ approved: 1, skipped: 1, open: 1 });
    const hr = view.employees.find((e) => e.email === "newhand.1204@example.com")!;
    expect({ approved: hr.approved, skipped: hr.skipped }).toEqual({ approved: 1, skipped: 1 });
    expect(view.log.map((u) => u.state)).toEqual(["open", "skipped", "approved"]);
    expect(view.log.find((u) => u.state === "approved")!.inbox).toBe("inbox/2026-12-01-xx.jpg");
    // The AI matched the approved one; that is a different question from
    // whether the owner acted on it, and both survive.
    expect(view.log.find((u) => u.state === "approved")!.result).toBe("matched");
  });

  it("says nothing happened when nothing has", () => {
    expect(employeeLine(v([]).employees[0])).toBe("Nothing sent yet.");
  });

  it("counts items apart from uploads, and flags what is still waiting", () => {
    const view = v([seen(arrival({ qty: 4 })), seen(arrival({ photo: "2026-12-01-1500-b.jpg", qty: 1, ai: AI_MATCH }))]);
    const hr = view.employees.find((e) => e.email === "newhand.1204@example.com")!;
    expect(employeeLine(hr)).toBe("2 uploads, 5 items, 2 still to go through.");
  });
});
