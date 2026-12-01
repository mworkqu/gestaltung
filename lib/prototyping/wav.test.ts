import { describe, expect, it } from "vitest";

import { encodeWav, isWav } from "./wav";

describe("a voice note as WAV", () => {
  it("writes a 16 kHz, one-channel, 16-bit file", () => {
    const wav = new DataView(encodeWav(new Float32Array([0, 1, -1, 0.5])));
    expect(wav.byteLength).toBe(44 + 8);
    expect(wav.getUint16(22, true)).toBe(1);
    expect(wav.getUint32(24, true)).toBe(16_000);
    expect(wav.getUint16(34, true)).toBe(16);
    expect([wav.getInt16(44, true), wav.getInt16(46, true), wav.getInt16(48, true)]).toEqual([0, 32767, -32768]);
  });

  it("clips samples outside the range instead of wrapping", () => {
    const wav = new DataView(encodeWav(new Float32Array([4, -4])));
    expect([wav.getInt16(44, true), wav.getInt16(46, true)]).toEqual([32767, -32768]);
  });

  it("knows a WAV file by its first bytes", () => {
    expect(isWav(new Uint8Array(encodeWav(new Float32Array(8))))).toBe(true);
    expect(isWav(new Uint8Array(64))).toBe(false);
    expect(isWav(new TextEncoder().encode("RIFF"))).toBe(false);
  });
});
