import { describe, expect, it, vi } from "vitest";

import type { GeminiResult } from "./gemini-client";
import { toJsonSchema } from "./json-schema";
import { callModel, providerOrder } from "./model-router";
import { callOllama } from "./ollama-client";
import { ProviderError } from "./types";

const answer = (model: string): GeminiResult => ({ raw: { ok: true }, rawText: '{"ok":true}', model, latencyMs: 1 });
const opts = { system: "s", prompt: "p", schema: { type: "OBJECT", properties: { ok: { type: "BOOLEAN" } } }, model: "gemini-strong" };

describe("providerOrder", () => {
  it("is Gemini alone unless the owner says otherwise", () => {
    expect(providerOrder({ GEMINI_API_KEY: "k" })).toEqual(["gemini"]);
    expect(providerOrder({})).toEqual([]);
  });

  it("follows AI_PROVIDERS in order, once each, known names only", () => {
    expect(providerOrder({ AI_PROVIDERS: " Ollama, gemini ,ollama, gpt ", GEMINI_API_KEY: "k" })).toEqual(["ollama", "gemini"]);
    expect(providerOrder({ AI_PROVIDERS: "ollama" })).toEqual(["ollama"]);
  });

  it("never reaches the paid provider by accident: it must be named AND have a key", () => {
    expect(providerOrder({ GEMINI_API_KEY: "k", ANTHROPIC_API_KEY: "a" })).toEqual(["gemini"]);
    expect(providerOrder({ AI_PROVIDERS: "gemini,claude", GEMINI_API_KEY: "k" })).toEqual(["gemini"]);
    expect(providerOrder({ AI_PROVIDERS: "gemini,claude", GEMINI_API_KEY: "k", ANTHROPIC_API_KEY: "a" })).toEqual(["gemini", "claude"]);
  });
});

describe("callModel", () => {
  it("asks the first provider and says who answered", async () => {
    const ollama = vi.fn((o: object) => Promise.resolve(o && answer("gemma")));
    const gemini = vi.fn((o: object) => Promise.resolve(o && answer("flash")));
    const r = await callModel(opts, { order: ["ollama", "gemini"], callers: { ollama, gemini } });
    expect(r).toMatchObject({ provider: "ollama", model: "gemma" });
    expect(gemini).not.toHaveBeenCalled();
    // The Gemini model name is not handed to another provider.
    expect(ollama.mock.calls[0]![0]).not.toHaveProperty("model");
  });

  it("moves on when a provider is busy, down or rate-limited", async () => {
    for (const reason of ["unavailable", "rate_limited", "missing_key"] as const) {
      const ollama = vi.fn(async () => {
        throw new ProviderError(reason, "busy");
      });
      const gemini = vi.fn((o: object) => Promise.resolve(o && answer("flash")));
      const r = await callModel(opts, { order: ["ollama", "gemini"], callers: { ollama, gemini } });
      expect(r.provider).toBe("gemini");
      expect(gemini.mock.calls[0]![0]).toHaveProperty("model", "gemini-strong");
    }
  });

  it("does not pass a non-JSON answer to another provider; the caller's retry does", async () => {
    const ollama = vi.fn(async () => {
      throw new ProviderError("malformed", "not JSON");
    });
    const gemini = vi.fn(async () => answer("flash"));
    await expect(callModel(opts, { order: ["ollama", "gemini"], callers: { ollama, gemini } })).rejects.toMatchObject({ reason: "malformed", provider: "ollama" });
    expect(gemini).not.toHaveBeenCalled();
  });

  it("throws the last failure when nobody answers, and skips what it is told to skip", async () => {
    const down = async () => {
      throw new ProviderError("unavailable", "down");
    };
    await expect(callModel(opts, { order: ["ollama", "gemini"], callers: { ollama: down, gemini: down } })).rejects.toMatchObject({ provider: "gemini" });
    const gemini = vi.fn(async () => answer("flash"));
    await expect(callModel(opts, { order: ["gemini"], skip: ["gemini"], callers: { gemini } })).rejects.toMatchObject({ reason: "missing_key" });
    expect(gemini).not.toHaveBeenCalled();
  });
});

describe("toJsonSchema", () => {
  it("turns our Gemini-style schema into standard JSON Schema with closed objects", () => {
    const out = toJsonSchema({
      type: "OBJECT",
      propertyOrdering: ["name"],
      required: ["name"],
      properties: {
        name: { type: "STRING", description: "the name", nullable: true },
        parts: { type: "ARRAY", items: { type: "OBJECT", properties: { n: { type: "INTEGER" }, kind: { type: "STRING", enum: ["a", "b"] } } } },
      },
    });
    expect(out).toEqual({
      type: "object",
      required: ["name"],
      additionalProperties: false,
      properties: {
        name: { type: ["string", "null"], description: "the name" },
        parts: { type: "array", items: { type: "object", additionalProperties: false, properties: { n: { type: "integer" }, kind: { type: "string", enum: ["a", "b"] } } } },
      },
    });
    expect(toJsonSchema(null)).toEqual({});
  });
});

// A real call to the model on this machine. Off unless asked for:
//   RUN_OLLAMA=1 npx vitest run lib/prototyping/providers/model-router.test.ts
describe.skipIf(process.env.RUN_OLLAMA !== "1")("the local model, for real", () => {
  it("answers in the JSON shape we asked for", async () => {
    const r = await callOllama({
      system: "You classify hardware ideas. Answer with JSON only.",
      prompt: "Idea: a device that waters one plant when the soil is dry. How many sensors does it need?",
      schema: { type: "OBJECT", required: ["sensors", "reason"], properties: { sensors: { type: "INTEGER" }, reason: { type: "STRING" } } },
      timeoutMs: 120_000,
    });
    expect(typeof (r.raw as { sensors: unknown }).sensors).toBe("number");
    expect(typeof (r.raw as { reason: unknown }).reason).toBe("string");
    console.info(`[ollama] ${r.model} answered in ${r.latencyMs} ms:`, r.raw);
  }, 130_000);
});
