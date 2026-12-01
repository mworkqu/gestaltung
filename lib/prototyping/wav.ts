// A voice note as a small WAV file (16 kHz, one channel, 16-bit), made in the
// browser. The AI on our own machine reads WAV only; a note in this form can be
// turned into text there, so the recording never leaves us.
//
// encodeWav / isWav are pure. toWav uses the browser's decoder and gives null
// when it cannot (no Web Audio, an unreadable file, or a result over `maxBytes`)
// — the caller then sends the recording as it is.

export const WAV_RATE = 16_000;

/** Samples in [-1, 1] → a WAV file. */
export function encodeWav(samples: Float32Array, rate = WAV_RATE): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // one channel
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    v.setInt16(44 + i * 2, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
  }
  return buf;
}

/** True for a RIFF/WAVE file, by its first bytes (not by its name). */
export function isWav(bytes: Uint8Array): boolean {
  const at = (i: number, s: string) => [...s].every((c, k) => bytes[i + k] === c.charCodeAt(0));
  return bytes.length > 44 && at(0, "RIFF") && at(8, "WAVE");
}

export async function toWav(audio: Blob, maxBytes: number): Promise<Blob | null> {
  try {
    const Offline = globalThis.OfflineAudioContext;
    const Ctx = globalThis.AudioContext;
    if (!Offline || !Ctx) return null;
    const ctx = new Ctx();
    let decoded: AudioBuffer;
    try {
      decoded = await ctx.decodeAudioData(await audio.arrayBuffer());
    } finally {
      void ctx.close();
    }
    const frames = Math.ceil(decoded.duration * WAV_RATE);
    if (frames < 1 || 44 + frames * 2 > maxBytes) return null;
    // One channel at 16 kHz: the offline context mixes down and resamples.
    const offline = new Offline(1, frames, WAV_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return new Blob([encodeWav(rendered.getChannelData(0))], { type: "audio/wav" });
  } catch {
    return null;
  }
}
