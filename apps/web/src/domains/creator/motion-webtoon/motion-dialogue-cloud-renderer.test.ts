import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PromoCloudVoiceRenderRequest } from "../promo/promo-cloud-voice";
import { creatorIntelligenceClient } from "../creator-intelligence/studio-creator-intelligence-client";
import { renderMotionCloudDialogue } from "./motion-dialogue-cloud-renderer";

vi.mock("../creator-intelligence/studio-creator-intelligence-client", () => ({ creatorIntelligenceClient: { voiceSynthesize: vi.fn(), customVoiceSynthesize: vi.fn() } }));

function audioBuffer(duration: number): AudioBuffer {
  const samples = new Float32Array(Math.round(duration * 24_000));
  if (samples.length > 1) samples[1] = 0.5;
  return {
    duration, sampleRate: 24_000, length: samples.length, numberOfChannels: 1,
    getChannelData: () => samples,
    copyFromChannel: (target) => { target.set(samples.subarray(0, target.length)); },
    copyToChannel: (source) => { samples.set(source.subarray(0, samples.length)); },
  };
}
const decode = vi.fn<(audio: ArrayBuffer) => Promise<AudioBuffer>>();
const close = vi.fn<() => Promise<void>>();
const mix = vi.fn<(duration: number) => Promise<AudioBuffer>>();
class MockDecoder {
  decodeAudioData = decode;
  close = close;
}
class MockOffline {
  destination = {};
  readonly duration: number;
  constructor(_channels: number, length: number, sampleRate: number) { this.duration = length / sampleRate; }
  createBufferSource() { return { buffer: null, connect: vi.fn(), start: vi.fn() }; }
  createGain() { return { connect: vi.fn(), gain: { setValueAtTime: vi.fn() } }; }
  startRendering() { return mix(this.duration); }
}
const request: PromoCloudVoiceRenderRequest = { provider: "gemini", durationSec: 2, clips: [
  { id: "cut:first", text: "첫 대사", voice: "Charon", startSec: 0, durationSec: 1 },
  { id: "cut:second", text: "둘째 대사", voice: "Puck", startSec: 1, durationSec: 1 },
] };
const ready = { status: "ready", provider: "gemini", audioBase64: "AA==", mimeType: "audio/wav" } as const;
const options = () => ({ signal: new AbortController().signal, isCurrent: () => true, onProgress: vi.fn() });
beforeEach(() => {
  vi.resetAllMocks();
  decode.mockImplementation(async () => audioBuffer(0.5));
  close.mockResolvedValue();
  mix.mockImplementation(async (duration) => audioBuffer(duration));
  vi.stubGlobal("AudioContext", MockDecoder);
  vi.stubGlobal("OfflineAudioContext", MockOffline);
});
afterEach(() => vi.unstubAllGlobals());

describe("과금된 대사 클립의 제한된 재시도 캐시", () => {
  it("두 구간의 시간 조정에서도 이미 생성한 음성 두 개를 다시 사용한다", async () => {
    decode.mockResolvedValue(audioBuffer(1.25));
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockResolvedValue(ready);
    const scope = { ownerId: "timing-owner", episodeId: "timing-episode" };
    await expect(renderMotionCloudDialogue(scope, "short-timing", request, options())).rejects.toMatchObject({ name: "MotionDialogueError", issue: "generated-timing" });
    expect(mix).not.toHaveBeenCalled();
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(2);
    const adjusted = { ...request, durationSec: 4, clips: request.clips.map((clip, index) => ({ ...clip, startSec: index * 2, durationSec: 2 })) };
    const result = await renderMotionCloudDialogue(scope, "adjusted-timing", adjusted, options());
    expect(result.overrunClipIds).toEqual([]);
    expect(result.pcm.samples).toHaveLength(96_000);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(2);
  });

  it("등록 음성은 소유권 검증 API로 보내고 기본 음색은 Gemini 요청을 유지한다", async () => {
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockResolvedValue(ready);
    vi.mocked(creatorIntelligenceClient.customVoiceSynthesize).mockResolvedValue({ ...ready, provider: "elevenlabs" });
    const id = "bf5800ad-d15b-4dc1-b17a-cccd74931321";
    const mixed = { ...request, clips: request.clips.map((clip, index) => index === 0 ? { ...clip, voice: `custom:${id}` } : clip) };
    const result = await renderMotionCloudDialogue({ ownerId: "custom-render-owner", episodeId: "custom-render" }, "mixed-input", mixed, options());
    expect(creatorIntelligenceClient.customVoiceSynthesize).toHaveBeenCalledWith(id, "첫 대사", expect.any(AbortSignal));
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    expect(vi.mocked(creatorIntelligenceClient.voiceSynthesize).mock.calls[0]?.[0].voice).toBe("Puck");
    expect(result).toMatchObject({ fingerprint: "mixed-input", generatedClipCount: 2, overrunClipIds: [] });
    expect(result.blob.type).toBe("audio/wav");
    expect(result.pcm.sampleRate).toBe(24_000);
    expect(result.pcm.samples).toHaveLength(48_000);
  });
  it("부분 실패의 성공 클립을 재사용하고 계정·회차·음색이 다르면 다시 요청한다", async () => {
    let fails = true;
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockImplementation(async (input) => {
      if (input.text === "둘째 대사" && fails) { fails = false; throw new Error("Provider interrupted"); }
      return ready;
    });
    const scope = { ownerId: "retry-owner", episodeId: "renderer-retry" };
    await expect(renderMotionCloudDialogue(scope, "first-input", request, options())).rejects.toThrow("Provider interrupted");
    const result = await renderMotionCloudDialogue(scope, "first-input", request, options());
    expect(result.pcm.samples[1]).toBe(0.5);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(3);
    await renderMotionCloudDialogue({ ...scope, ownerId: "other-owner" }, "first-input", request, options());
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(5);
    await renderMotionCloudDialogue(scope, "new-voice", { ...request, clips: request.clips.map((clip, index) => index === 0 ? { ...clip, voice: "Kore" } : clip) }, options());
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(6);
    await renderMotionCloudDialogue({ ...scope, episodeId: "other-episode" }, "first-input", request, options());
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(8);
  });

  it("취소 직후 도착한 유료 응답도 원래 입력 재시도에 남기고 현재 편집에는 적용하지 않는다", async () => {
    const controller = new AbortController();
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockImplementationOnce(async () => { controller.abort(); return ready; });
    const scope = { ownerId: "cancel-owner", episodeId: "renderer-cancel" };
    const single = { ...request, clips: request.clips.slice(0, 1) };
    await expect(renderMotionCloudDialogue(scope, "cancelled-input", single, { ...options(), signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    const restored = await renderMotionCloudDialogue(scope, "cancelled-input", single, options());
    expect(restored.generatedClipCount).toBe(1);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    await expect(renderMotionCloudDialogue(scope, "obsolete-input", single, { ...options(), isCurrent: () => false })).rejects.toMatchObject({ name: "AbortError" });
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
  });

  it("실제 음성이 구간보다 길면 타이밍 오류로 멈추고 시간 조정 후 과금 없이 재사용한다", async () => {
    decode.mockResolvedValue(audioBuffer(1.25));
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockResolvedValue(ready);
    const scope = { ownerId: "timing-owner", episodeId: "renderer-timing" };
    const single = { ...request, durationSec: 1, clips: request.clips.slice(0, 1) };
    await expect(renderMotionCloudDialogue(scope, "short-timing", single, options())).rejects.toMatchObject({ name: "MotionDialogueError", issue: "generated-timing" });
    expect(mix).not.toHaveBeenCalled();
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);

    const adjusted = { ...single, durationSec: 2, clips: single.clips.map((clip) => ({ ...clip, durationSec: 2 })) };
    const result = await renderMotionCloudDialogue(scope, "adjusted-timing", adjusted, options());
    expect(result).toMatchObject({ fingerprint: "adjusted-timing", generatedClipCount: 1, overrunClipIds: [] });
    expect(result.blob.type).toBe("audio/wav");
    expect(result.pcm.samples).toHaveLength(48_000);
    expect(mix).toHaveBeenCalledTimes(1);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
  });

  it("시간 초과 응답도 입력이 바뀌었으면 취소로 처리하고 원래 대사의 재시도 캐시는 보존한다", async () => {
    decode.mockResolvedValue(audioBuffer(1.25));
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockResolvedValue(ready);
    const scope = { ownerId: "stale-timing-owner", episodeId: "renderer-stale-timing" };
    const single = { ...request, durationSec: 1, clips: request.clips.slice(0, 1) };
    let current = true;
    await expect(renderMotionCloudDialogue(scope, "stale-timing", single, {
      ...options(), isCurrent: () => current, onProgress: () => { current = false; },
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(mix).not.toHaveBeenCalled();

    const adjusted = { ...single, durationSec: 2, clips: single.clips.map((clip) => ({ ...clip, durationSec: 2 })) };
    const result = await renderMotionCloudDialogue(scope, "current-timing", adjusted, options());
    expect(result).toMatchObject({ fingerprint: "current-timing", generatedClipCount: 1, overrunClipIds: [] });
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
  });
});
