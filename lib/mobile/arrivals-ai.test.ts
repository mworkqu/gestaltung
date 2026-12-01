import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { parseAi, parseLook, parsePick, pickPrompt, type Candidate } from "./arrivals-ai";

vi.mock("./business-server", () => ({
  searchCatalogue: vi.fn(async (q: string) => ({
    ok: true,
    data: q.toLowerCase().includes("servo") ? [{ id: "p1", name: "SG90 Micro Servo", sku: "SRV-090" }] : [],
  })),
}));

const { looksSettled, queueLooks } = await import("./arrivals-ai-server");
const { saveArrival } = await import("./arrivals-server");

const servo: Candidate = { id: "p1", name: "SG90 Micro Servo", sku: "SRV-090" };
const board: Candidate = { id: "p2", name: "ESP32 board", sku: null };

describe("the first look", () => {
  it("reads what it is and the words to search with", () => {
    expect(parseLook('{"what":" Blue  servo motor ","keywords":["servo","SG90","servo","x",7],"confidence":"high"}')).toEqual({
      what: "Blue servo motor",
      keywords: ["servo", "SG90"],
      confidence: "high",
    });
  });

  it("an unsure or odd reply is low confidence, and a reply that is not JSON is no answer", () => {
    expect(parseLook('{"what":null,"keywords":[],"confidence":"certain"}')).toEqual({ what: null, keywords: [], confidence: "low" });
    expect(parseLook("I think it is a servo")).toBeNull();
    expect(parseLook("[1,2]")).toBeNull();
  });
});

describe("the choice among the store's products", () => {
  it("lists the products by number", () => {
    expect(pickPrompt([servo, board])).toContain("1. SG90 Micro Servo (SRV-090)\n2. ESP32 board");
  });

  it("takes the numbered products best first, and drops a number not on the list", () => {
    expect(parsePick('{"choices":[2,1],"confidence":"medium"}', [servo, board])).toEqual({ matches: [board, servo], confidence: "medium" });
    expect(parsePick('{"choices":["1",1,9,0],"confidence":"high"}', [servo, board])?.matches).toEqual([servo]);
    expect(parsePick('{"choices":[],"confidence":"high"}', [servo, board])?.matches).toEqual([]);
    expect(parsePick('{"choice":1}', [servo, board])).toEqual({ matches: [], confidence: "low" });
    expect(parsePick("none", [servo])).toBeNull();
  });
});

describe("the answer kept in the note", () => {
  it("reads it back, and refuses what is not one", () => {
    const ai = { what: "Servo", match: { partId: "p1", name: "SG90 Micro Servo", sku: "SRV-090" }, others: [{ partId: "p2", name: "ESP32 board", sku: null }], confidence: "high", at: "2026-12-02T00:00:00.000Z", model: "m" };
    expect(parseAi(ai)).toEqual(ai);
    expect(parseAi({ ...ai, match: { partId: 4 }, others: "x", confidence: "sure" })).toMatchObject({ match: null, others: [], confidence: "low" });
    expect(parseAi({ what: "Servo" })).toBeNull();
    expect(parseAi(null)).toBeNull();
  });
});

describe("looking at a saved arrival", () => {
  let dir = "";
  afterEach(async () => {
    vi.unstubAllGlobals();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  const jpeg = () => {
    const bytes = new Uint8Array(200);
    bytes.set([0xff, 0xd8, 0xff, 0xe0]);
    return bytes;
  };

  const model = (...replies: string[]) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ message: { content: replies.shift() ?? "" } })),
    );

  const save = async () => {
    dir = await mkdtemp(join(tmpdir(), "arrivals-ai-"));
    const saved = await saveArrival(jpeg(), { name: null, condition: "new", qty: 2, comment: null }, "a@example.com", new Date(), dir);
    if (!saved.ok) throw new Error("not saved");
    return saved.data.photo;
  };

  const note = async (photo: string) => JSON.parse(await readFile(join(dir, photo.replace(".jpg", ".json")), "utf8")) as Record<string, unknown>;

  it("writes the match into the note and keeps what was already there", async () => {
    const photo = await save();
    const path = join(dir, photo.replace(".jpg", ".json"));
    await writeFile(path, JSON.stringify({ ...(await note(photo)), inbox: "inbox/x.jpg" }));
    model('{"what":"Servo motor","keywords":["servo"],"confidence":"medium"}', '{"choices":[1],"confidence":"high"}');

    queueLooks([photo], dir);
    await looksSettled();

    const after = await note(photo);
    expect(after.inbox).toBe("inbox/x.jpg");
    expect(after.qty).toBe(2);
    expect(after.ai).toMatchObject({ what: "Servo motor", confidence: "high", match: { partId: "p1", name: "SG90 Micro Servo", sku: "SRV-090" } });
  });

  it("says what it saw and claims no match when the store has nothing like it", async () => {
    const photo = await save();
    model('{"what":"Garden hose","keywords":["hose"],"confidence":"high"}');

    queueLooks([photo], dir);
    await looksSettled();

    expect((await note(photo)).ai).toMatchObject({ what: "Garden hose", match: null, others: [], confidence: "high" });
  });

  it("writes nothing when the model is not there, so it is tried again later", async () => {
    const photo = await save();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("connection refused"))));

    queueLooks([photo, "../list.csv"], dir);
    await looksSettled();

    expect((await note(photo)).ai).toBeUndefined();
  });
});
