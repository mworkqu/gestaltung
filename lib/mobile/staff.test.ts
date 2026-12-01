import { describe, expect, it } from "vitest";

import { buildStaff, meetingWindow, parseStartJob, qatarDayStart, type JobInput, type MeetingInput, type StaffInput } from "./staff";

// 23:30 in Doha on 1 December — still the 1st there, already 20:30 UTC.
const NOW = new Date("2026-12-01T20:30:00Z");

const meeting = (over: Partial<MeetingInput> = {}): MeetingInput => ({
  id: "m1",
  starts_at: "2026-12-01T14:00:00Z",
  mode: "studio",
  status: "booked",
  name: "Sara",
  phone: "+97455500000",
  topic: " A plant waterer ",
  meet_link: null,
  is_test: false,
  ...over,
});

const job = (over: Partial<JobInput> = {}): JobInput => ({
  id: "j1",
  project_id: "p1",
  kind: "step_model",
  status: "queued",
  eta_at: "2026-12-02T10:00:00Z",
  note: null,
  is_test: false,
  created_at: "2026-12-01T08:00:00Z",
  ...over,
});

const input = (over: Partial<StaffInput> = {}): StaffInput => ({
  now: NOW,
  includeTest: false,
  meetings: [],
  jobs: [],
  projectNames: new Map([["p1", "Plant waterer"]]),
  shelf: [],
  parts: [],
  ...over,
});

describe("the Qatar day", () => {
  it("starts at 21:00 UTC the evening before", () => {
    expect(new Date(qatarDayStart(NOW)).toISOString()).toBe("2026-11-30T21:00:00.000Z");
    // Half an hour later it is the 2nd in Doha.
    expect(new Date(qatarDayStart(new Date("2026-12-01T21:00:00Z"))).toISOString()).toBe("2026-12-01T21:00:00.000Z");
  });

  it("asks for today and the six days after", () => {
    expect(meetingWindow(NOW)).toEqual({ from: "2026-11-30T21:00:00.000Z", to: "2026-12-07T21:00:00.000Z" });
  });
});

describe("meetings", () => {
  it("keeps today's meeting even after it has started, and marks it today", () => {
    const out = buildStaff(input({ meetings: [meeting()] }));
    expect(out.meetings).toEqual([
      {
        id: "m1",
        startsAt: "2026-12-01T14:00:00.000Z",
        today: true,
        mode: "studio",
        status: "booked",
        name: "Sara",
        phone: "+97455500000",
        topic: "A plant waterer",
        meetLink: null,
      },
    ]);
  });

  it("drops cancelled, missed, test, yesterday's and next week's", () => {
    const out = buildStaff(
      input({
        meetings: [
          meeting({ id: "cancelled", status: "cancelled" }),
          meeting({ id: "missed", status: "no_show" }),
          meeting({ id: "test", is_test: true }),
          meeting({ id: "yesterday", starts_at: "2026-11-30T14:00:00Z" }),
          meeting({ id: "far", starts_at: "2026-12-07T21:00:00Z" }),
          meeting({ id: "tomorrow", starts_at: "2026-12-02T07:00:00Z" }),
          meeting({ id: "today" }),
        ],
      }),
    );
    expect(out.meetings.map((m) => [m.id, m.today])).toEqual([
      ["today", true],
      ["tomorrow", false],
    ]);
  });

  it("shows test meetings when asked", () => {
    expect(buildStaff(input({ includeTest: true, meetings: [meeting({ is_test: true })] })).meetings).toHaveLength(1);
  });
});

describe("jobs", () => {
  it("lists open jobs oldest first with the project name and lateness", () => {
    const out = buildStaff(
      input({
        jobs: [
          job({ id: "new", created_at: "2026-12-01T09:00:00Z", status: "in_progress" }),
          job({ id: "old", created_at: "2026-11-29T09:00:00Z", eta_at: "2026-12-01T10:00:00Z", project_id: "gone" }),
          job({ id: "done", status: "ready" }),
          job({ id: "test", is_test: true }),
        ],
      }),
    );
    expect(out.jobs).toEqual([
      { id: "old", kind: "step_model", status: "queued", project: null, note: null, etaAt: "2026-12-01T10:00:00.000Z", late: true },
      { id: "new", kind: "step_model", status: "in_progress", project: "Plant waterer", note: null, etaAt: "2026-12-02T10:00:00.000Z", late: false },
    ]);
  });

  it("a job with no due time is never late", () => {
    expect(buildStaff(input({ jobs: [job({ eta_at: null })] })).jobs[0]).toMatchObject({ etaAt: null, late: false });
  });
});

describe("the shelf", () => {
  it("lists counted products by name and skips empty, unknown and test ones", () => {
    const out = buildStaff(
      input({
        shelf: [
          { part_id: "b", qty: 3 },
          { part_id: "a", qty: 12 },
          { part_id: "empty", qty: 0 },
          { part_id: "deleted", qty: 5 },
          { part_id: "t", qty: 5 },
          { part_id: "nameless", qty: 1 },
        ],
        parts: [
          { id: "a", sku: "A-1", name: "Arduino Uno", is_test: false },
          { id: "b", sku: "B-1", name: "Breadboard", is_test: false },
          { id: "empty", sku: "E-1", name: "Empty", is_test: false },
          { id: "t", sku: "T-1", name: "Test", is_test: true },
          { id: "nameless", sku: "Z-9", name: " ", is_test: false },
        ],
      }),
    );
    expect(out.stock).toEqual([
      { partId: "a", name: "Arduino Uno", sku: "A-1", qty: 12 },
      { partId: "b", name: "Breadboard", sku: "B-1", qty: 3 },
      { partId: "nameless", name: "Z-9", sku: "Z-9", qty: 1 },
    ]);
  });
});

describe("starting a job", () => {
  it("takes a uuid and nothing else", () => {
    expect(parseStartJob({ job: "3f2b6c1e-9a4d-4c7b-8e21-0d5f6a7b8c9d" })).toBe("3f2b6c1e-9a4d-4c7b-8e21-0d5f6a7b8c9d");
    expect(parseStartJob({ job: "1" })).toBeNull();
    expect(parseStartJob({})).toBeNull();
    expect(parseStartJob(null)).toBeNull();
    expect(parseStartJob("3f2b6c1e-9a4d-4c7b-8e21-0d5f6a7b8c9d")).toBeNull();
  });
});
