import { webcrypto } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createPromoCloudVoiceCache,
  decodeBase64Audio,
  encodeMonoPcm16Wave,
  getPromoCloudVoiceOriginal,
  PromoCloudVoiceCacheMissError,
  renderPromoCloudVoiceTimeline,
  type PromoCloudVoiceClipInput,
  type PromoCloudVoiceRenderRequest,
} from "./promo-cloud-voice";
import type { VoiceSynthesizeResponse } from "../creator-intelligence/studio-creator-intelligence-client";

function audioBuffer(duration: number): AudioBuffer {
  const samples = new Float32Array(Math.round(duration * 24_000));
  return {
    duration,
    sampleRate: 24_000,
    length: samples.length,
    numberOfChannels: 1,
    getChannelData: () => samples,
    copyFromChannel: (target) => { target.set(samples.subarray(0, target.length)); },
    copyToChannel: (source) => { samples.set(source.subarray(0, samples.length)); },
  };
}

function original(overrides: Partial<VoiceSynthesizeResponse> = {}): VoiceSynthesizeResponse {
  return {
    status: "ready",
    provider: "gemini",
    model: "returned-model",
    voice: "ReturnedVoice",
    generatedAt: "2026-12-09T01:02:03.000Z",
    audioBase64: "AQIDBA==",
    mimeType: "audio/wav",
    ...overrides,
  };
}

function clip(overrides: Partial<PromoCloudVoiceClipInput> = {}): PromoCloudVoiceClipInput {
  return { id: "line-1", text: "끝까지 읽어 주세요.", startSec: 1, durationSec: 2, ...overrides };
}

function request(clips = [clip()]): PromoCloudVoiceRenderRequest {
  return { provider: "gemini", durationSec: 15, clips };
}

const decode = vi.fn<(audio: ArrayBuffer) => Promise<AudioBuffer>>();
const close = vi.fn<() => Promise<void>>();
const mix = vi.fn<() => Promise<AudioBuffer>>();
const decoderCreated = vi.fn();
const offlineCreated = vi.fn();
const sources: Array<{
  buffer: AudioBuffer | null;
  connect: () => void;
  start: (when?: number, offset?: number, duration?: number) => void;
}> = [];
const gainChanges = vi.fn();

class MockDecoder {
  constructor() { decoderCreated(); }
  decodeAudioData = decode;
  close = close;
}

class MockOffline {
  destination = {};
  constructor(channels: number, length: number, sampleRate: number) { offlineCreated(channels, length, sampleRate); }
  createBufferSource() {
    const source = { buffer: null, connect: vi.fn(), start: vi.fn<(when?: number, offset?: number, duration?: number) => void>() };
    sources.push(source);
    return source;
  }
  createGain() { return { connect: vi.fn(), gain: { setValueAtTime: gainChanges } }; }
  startRendering = mix;
}

beforeEach(() => {
  vi.clearAllMocks();
  decode.mockReset().mockImplementation(async () => audioBuffer(1.5));
  close.mockReset().mockResolvedValue();
  mix.mockReset().mockImplementation(async () => audioBuffer(15));
  sources.length = 0;
  vi.stubGlobal("AudioContext", MockDecoder);
  vi.stubGlobal("OfflineAudioContext", MockOffline);
  vi.stubGlobal("crypto", webcrypto);
});

afterEach(() => vi.unstubAllGlobals());

describe("promo cloud voice audio helpers", () => {
  it("decodes base64 without changing the payload", () => {
    const source = Uint8Array.from([0, 1, 2, 127, 128, 255]);
    const encoded = btoa(String.fromCharCode(...source));
    expect(Array.from(new Uint8Array(decodeBase64Audio(encoded)))).toEqual(Array.from(source));
  });

  it("encodes clamped mono PCM as a RIFF/WAVE file", async () => {
    const blob = encodeMonoPcm16Wave(Float32Array.from([-2, -1, 0, 1, 2]), 24_000);
    expect(blob.type).toBe("audio/wav");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe("RIFF");
    expect(new TextDecoder().decode(bytes.subarray(8, 12))).toBe("WAVE");
    expect(new DataView(bytes.buffer).getUint32(40, true)).toBe(10);
    expect(new DataView(bytes.buffer).getInt16(44, true)).toBe(-32_768);
    expect(new DataView(bytes.buffer).getInt16(50, true)).toBe(32_767);
  });
});

describe("paid cloud voice originals and timing", () => {
  it("places the whole buffer and records actual response provenance", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    const onOriginal = vi.fn();
    const result = await renderPromoCloudVoiceTimeline(request(), { cache, synthesize, onOriginal });
    expect(result.status).toBe("ready");
    expect(sources[0]?.start).toHaveBeenCalledExactlyOnceWith(1);
    expect(sources[0]?.buffer?.duration).toBe(1.5);
    expect(gainChanges).toHaveBeenCalledExactlyOnceWith(0.96, 1);
    expect(onOriginal.mock.calls[0]?.[0]).not.toHaveProperty("durationSec");
    expect(getPromoCloudVoiceOriginal(cache, "gemini", clip())?.durationSec).toBe(1.5);
    if (result.status !== "ready") throw new Error("전체 음성이 적용되어야 한다.");
    expect(result.blob.type).toBe("audio/wav");
    expect(result.generation.clips[0]).toMatchObject({
      clipId: "line-1", provider: "gemini", model: "returned-model", voice: "ReturnedVoice",
      generatedAt: "2026-12-09T01:02:03.000Z", durationSec: 1.5, startSec: 1,
    });
    expect(result.generation.clips[0]?.inputHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(result.generation.clips[0]?.outputHash).toBe("9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a");
  });

  it("does not fabricate metadata missing from the provider response", async () => {
    const result = await renderPromoCloudVoiceTimeline(request([clip({ voice: "RequestedVoice" })]), {
      cache: createPromoCloudVoiceCache(),
      synthesize: vi.fn().mockResolvedValue({ status: "ready", provider: "deepgram", audioBase64: "AQIDBA==", mimeType: "audio/mpeg" }),
    });
    if (result.status !== "ready") throw new Error("음성이 적용되어야 한다.");
    expect(result.generation.clips[0]?.provider).toBe("deepgram");
    expect(result.generation.clips[0]).not.toHaveProperty("voice");
    expect(result.generation.clips[0]).not.toHaveProperty("model");
    expect(result.generation.clips[0]).not.toHaveProperty("generatedAt");
  });

  it("keeps actual metadata when the browser cannot compute optional hashes", async () => {
    vi.stubGlobal("crypto", undefined);
    const result = await renderPromoCloudVoiceTimeline(request(), { cache: createPromoCloudVoiceCache(), synthesize: vi.fn().mockResolvedValue(original()) });
    if (result.status !== "ready") throw new Error("음성이 적용되어야 한다.");
    expect(result.generation.clips[0]?.model).toBe("returned-model");
    expect(result.generation.clips[0]).not.toHaveProperty("inputHash");
    expect(result.generation.clips[0]).not.toHaveProperty("outputHash");
  });

  it("retains invalid response metadata but does not apply an unsavable project", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original({ model: "" }));
    await expect(renderPromoCloudVoiceTimeline(request(), { cache, synthesize })).rejects.toThrow("생성 출처");
    expect(cache.size).toBe(1);
    expect(mix).not.toHaveBeenCalled();
    await expect(renderPromoCloudVoiceTimeline(request(), { cache, synthesize, cacheOnly: true })).rejects.toThrow("생성 출처");
    expect(synthesize).toHaveBeenCalledTimes(1);
  });

  it("preserves a 20ms overrun instead of emitting a truncated WAV", async () => {
    decode.mockResolvedValue(audioBuffer(2.02));
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    const result = await renderPromoCloudVoiceTimeline(request(), { cache, synthesize });
    expect(result.status).toBe("needs_timing");
    expect(result).not.toHaveProperty("blob");
    expect(offlineCreated).not.toHaveBeenCalled();
    expect(cache.size).toBe(1);
    if (result.status !== "needs_timing") throw new Error("시간 조정이 필요해야 한다.");
    expect(result.overruns[0]?.clipId).toBe("line-1");
    expect(result.overruns[0]?.overrunSec).toBeCloseTo(0.02);
    const applied = await renderPromoCloudVoiceTimeline(request([clip({ startSec: 3, durationSec: 3 })]), { cache, synthesize, cacheOnly: true });
    expect(applied.status).toBe("ready");
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(sources[0]?.start).toHaveBeenCalledExactlyOnceWith(3);
    expect(sources[0]?.buffer?.duration).toBe(2.02);
  });

  it("allows only one output sample of rounding at the slot boundary", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    decode.mockResolvedValueOnce(audioBuffer(2 + 0.5 / 24_000)).mockResolvedValueOnce(audioBuffer(2 + 2 / 24_000));
    expect((await renderPromoCloudVoiceTimeline(request(), { cache, synthesize })).status).toBe("ready");
    expect((await renderPromoCloudVoiceTimeline(request(), { cache, synthesize, cacheOnly: true })).status).toBe("needs_timing");
    expect(synthesize).toHaveBeenCalledTimes(1);
  });

  it.each(["text", "style", "voice", "language"] as const)("regenerates only the changed clip when %s changes", async (field) => {
    const first = clip({ style: "차분하게", voice: "Kore", language: "ko" });
    const second = clip({ id: "line-2", text: "두 번째 대사", startSec: 6 });
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    await renderPromoCloudVoiceTimeline(request([first, second]), { cache, synthesize });
    await renderPromoCloudVoiceTimeline(request([{ ...first, [field]: "changed" }, second]), { cache, synthesize });
    expect(synthesize).toHaveBeenCalledTimes(3);
    expect(cache.size).toBe(3);
  });

  it("does not reuse another provider's output for a new paid request", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    await renderPromoCloudVoiceTimeline(request(), { cache, synthesize });
    await renderPromoCloudVoiceTimeline({ ...request(), provider: "deepgram" }, { cache, synthesize });
    expect(synthesize).toHaveBeenCalledTimes(2);
  });

  it("reuses identical speech for distinct clips and keeps each placement", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    const result = await renderPromoCloudVoiceTimeline(request([clip(), clip({ id: "line-2", startSec: 5 })]), { cache, synthesize });
    expect(synthesize).toHaveBeenCalledTimes(1);
    if (result.status !== "ready") throw new Error("전체 음성이 적용되어야 한다.");
    expect(result.generation.clips.map(({ clipId, startSec }) => ({ clipId, startSec }))).toEqual([
      { clipId: "line-1", startSec: 1 }, { clipId: "line-2", startSec: 5 },
    ]);
  });

  it("rejects stale cached-only input before decoding or calling the provider", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    await renderPromoCloudVoiceTimeline(request(), { cache, synthesize });
    decode.mockClear();
    await expect(renderPromoCloudVoiceTimeline(request([clip({ text: "바뀐 대사" })]), { cache, synthesize, cacheOnly: true })).rejects.toBeInstanceOf(PromoCloudVoiceCacheMissError);
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(decode).not.toHaveBeenCalled();
  });

  it("keeps earlier paid responses after a later provider failure and retries only the missing clip", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValueOnce(original()).mockRejectedValueOnce(new Error("provider failed")).mockResolvedValueOnce(original());
    const input = request([clip(), clip({ id: "line-2", text: "두 번째 대사", startSec: 6 })]);
    await expect(renderPromoCloudVoiceTimeline(input, { cache, synthesize })).rejects.toThrow("provider failed");
    expect(cache.size).toBe(1);
    expect(mix).not.toHaveBeenCalled();
    await expect(renderPromoCloudVoiceTimeline(input, { cache, synthesize, cacheOnly: true })).rejects.toBeInstanceOf(PromoCloudVoiceCacheMissError);
    expect(synthesize).toHaveBeenCalledTimes(2);
    expect((await renderPromoCloudVoiceTimeline(input, { cache, synthesize })).status).toBe("ready");
    expect(synthesize).toHaveBeenCalledTimes(3);
  });

  it("keeps the raw original when browser decoding fails and reapplies without synthesis", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    decode.mockRejectedValueOnce(new Error("decoder failed"));
    await expect(renderPromoCloudVoiceTimeline(request(), { cache, synthesize })).rejects.toThrow("decoder failed");
    expect([...cache.values()][0]?.audioBase64).toBe("AQIDBA==");
    expect((await renderPromoCloudVoiceTimeline(request(), { cache, synthesize, cacheOnly: true })).status).toBe("ready");
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("retains malformed base64 without silently charging for a replacement", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original({ audioBase64: "%%%" }));
    await expect(renderPromoCloudVoiceTimeline(request(), { cache, synthesize })).rejects.toThrow("오디오 형식");
    expect([...cache.values()][0]?.audioBase64).toBe("%%%");
    await expect(renderPromoCloudVoiceTimeline(request(), { cache, synthesize })).rejects.toThrow("오디오 형식");
    expect(synthesize).toHaveBeenCalledTimes(1);
  });

  it("keeps paid bytes when cancellation arrives with the provider result", async () => {
    const controller = new AbortController();
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockImplementation(async () => { controller.abort(); return original(); });
    const input = request([clip(), clip({ id: "line-2", text: "다음 대사", startSec: 6 })]);
    await expect(renderPromoCloudVoiceTimeline(input, { cache, synthesize, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(cache.size).toBe(1);
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(decode).not.toHaveBeenCalled();
    expect(mix).not.toHaveBeenCalled();
  });

  it("does not begin decoding or a paid request after prior cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    const synthesize = vi.fn().mockResolvedValue(original());
    await expect(renderPromoCloudVoiceTimeline(request(), { cache: createPromoCloudVoiceCache(), synthesize, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(decoderCreated).not.toHaveBeenCalled();
    expect(synthesize).not.toHaveBeenCalled();
  });

  it("does not start a paid request after cancellation between clips", async () => {
    const controller = new AbortController();
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    const input = request([clip(), clip({ id: "line-2", text: "다음 대사", startSec: 6 })]);
    await expect(renderPromoCloudVoiceTimeline(input, {
      cache, synthesize, signal: controller.signal,
      onProgress: () => controller.abort(),
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(cache.size).toBe(1);
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(mix).not.toHaveBeenCalled();
  });

  it("retries local mixing without regenerating retained originals", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    mix.mockRejectedValueOnce(new Error("mix failed"));
    await expect(renderPromoCloudVoiceTimeline(request(), { cache, synthesize })).rejects.toThrow("mix failed");
    expect((await renderPromoCloudVoiceTimeline(request(), { cache, synthesize, cacheOnly: true })).status).toBe("ready");
    expect(synthesize).toHaveBeenCalledTimes(1);
  });

  it.each([
    { clips: [clip(), clip({ id: "line-2", text: "겹침", startSec: 2 })] },
    { clips: [clip({ startSec: 14, durationSec: 2 })] },
    { clips: [clip(), clip({ startSec: 6 })] },
    { clips: [clip({ id: "unsafe/id" })] },
  ])("rejects invalid slots before any paid request", async ({ clips }) => {
    const synthesize = vi.fn().mockResolvedValue(original());
    await expect(renderPromoCloudVoiceTimeline(request(clips), { cache: createPromoCloudVoiceCache(), synthesize })).rejects.toThrow();
    expect(synthesize).not.toHaveBeenCalled();
  });

  it("reuses retained originals at capacity and stops before a new paid request", async () => {
    const cache = createPromoCloudVoiceCache();
    const synthesize = vi.fn().mockResolvedValue(original());
    await renderPromoCloudVoiceTimeline(request(), { cache, synthesize });
    for (let index = 0; index < 95; index += 1) {
      cache.set(String(index), { inputIdentity: String(index), provider: "gemini", audioBase64: "AQIDBA==", mimeType: "audio/wav" });
    }
    expect((await renderPromoCloudVoiceTimeline(request(), { cache, synthesize, cacheOnly: true })).status).toBe("ready");
    await expect(renderPromoCloudVoiceTimeline(request([clip({ text: "새로운 대사" })]), { cache, synthesize })).rejects.toThrow("보관 공간");
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(96);
  });

  it("reserves room for the next response without evicting existing large originals", async () => {
    const cache = createPromoCloudVoiceCache();
    const payload = "A".repeat(4 * 1024 * 1024);
    for (let index = 0; index < 21; index += 1) {
      cache.set(String(index), { inputIdentity: String(index), provider: "gemini", audioBase64: payload, mimeType: "audio/wav" });
    }
    const synthesize = vi.fn().mockResolvedValue(original());
    await expect(renderPromoCloudVoiceTimeline(request(), { cache, synthesize })).rejects.toThrow("보관 공간");
    expect(synthesize).not.toHaveBeenCalled();
    expect(cache.size).toBe(21);
  });
});
