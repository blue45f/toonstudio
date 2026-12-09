import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { creatorIntelligenceClient, type VoiceSynthesizeResponse } from "../creator-intelligence/studio-creator-intelligence-client";
import * as promoCloudVoice from "../promo/promo-cloud-voice";
import { buildMotionCloudDialogueRequest, motionDialogueFingerprint, motionDialogueInputKey } from "./motion-dialogue-cloud-model";
import { renderMotionCloudDialogue } from "./motion-dialogue-cloud-renderer";
import type { MotionEpisode } from "./motion-webtoon-model";

// 공급자 API와 브라우저 오디오 장치만 대체하고 검증·보관·타이밍·출처·WAV 연결은 실제 코드를 실행한다.
vi.mock("../creator-intelligence/studio-creator-intelligence-client", () => ({
  creatorIntelligenceClient: { voiceSynthesize: vi.fn(), customVoiceSynthesize: vi.fn() },
}));

function episode(durationSeconds = 4): MotionEpisode {
  return {
    id: "real-render-episode", titleKo: "대사", titleEn: "Dialogue",
    characters: [{ id: "speaker", nameKo: "화자", nameEn: "Speaker", presetId: "narrator" }],
    cuts: [{
      id: "cut", imageUrl: "/original.png", altKo: "그림", altEn: "Image",
      direction: { cameraMove: "zoom-in", durationSeconds, intensity: 0.4 },
      transitionIn: "fade", bgm: { sceneMood: "daily", crossfadeSeconds: 0.2 },
      dialogues: [{ id: "line", characterId: "speaker", text: "원문 대사", startOffsetSeconds: 0 }],
    }],
  };
}

function original(overrides: Partial<VoiceSynthesizeResponse> = {}): VoiceSynthesizeResponse {
  return {
    status: "ready", provider: "gemini", model: "returned-model", voice: "ReturnedVoice",
    generatedAt: "2026-12-09T01:02:03.000Z", audioBase64: "AQIDBA==", mimeType: "audio/wav",
    ...overrides,
  };
}

function audioBuffer(duration: number): AudioBuffer {
  const samples = new Float32Array(Math.round(duration * 24_000));
  samples[1] = 0.5;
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
const offlineCreated = vi.fn();
const sources: Array<{
  buffer: AudioBuffer | null;
  connect: () => void;
  start: (when?: number, offset?: number, duration?: number) => void;
}> = [];

class MockDecoder {
  decodeAudioData = decode;
  close = close;
}

class MockOffline {
  destination = {};
  private readonly duration: number;
  constructor(channels: number, length: number, sampleRate: number) {
    offlineCreated(channels, length, sampleRate);
    this.duration = length / sampleRate;
  }
  createBufferSource() {
    const source = { buffer: null, connect: vi.fn(), start: vi.fn<(when?: number, offset?: number, duration?: number) => void>() };
    sources.push(source);
    return source;
  }
  createGain() { return { connect: vi.fn(), gain: { setValueAtTime: vi.fn() } }; }
  startRendering() { return mix(this.duration); }
}

function options() {
  return { signal: new AbortController().signal, isCurrent: () => true, onProgress: vi.fn() };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockReset().mockResolvedValue(original());
  vi.mocked(creatorIntelligenceClient.customVoiceSynthesize).mockReset().mockResolvedValue(original({
    provider: "elevenlabs", model: "custom-model", voice: "provider-voice",
  }));
  decode.mockReset().mockImplementation(async () => audioBuffer(1.5));
  close.mockReset().mockResolvedValue();
  mix.mockReset().mockImplementation(async (duration) => audioBuffer(duration));
  sources.length = 0;
  vi.stubGlobal("AudioContext", MockDecoder);
  vi.stubGlobal("OfflineAudioContext", MockOffline);
  vi.stubGlobal("crypto", webcrypto);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("모션 대사와 실제 공유 음성 렌더러의 연결", () => {
  it("자막의 컷:대사 ID를 렌더링하고 원본 요청과 저장 식별자를 보존한다", async () => {
    const input = buildMotionCloudDialogueRequest(episode(), {});
    const scope = { ownerId: "real-colon-owner", episodeId: "real-colon-episode" };
    const inputKey = motionDialogueInputKey(scope.episodeId, input);
    const fingerprint = await motionDialogueFingerprint(inputKey);
    expect(input.clips.map(({ id }) => id)).toEqual(["cut:line"]);

    const result = await renderMotionCloudDialogue(scope, fingerprint, input, options());

    expect(result.fingerprint).toBe(fingerprint);
    expect(result.blob.type).toBe("audio/wav");
    expect(result.pcm.sampleRate).toBe(24_000);
    expect(result.pcm.samples).toHaveLength(4 * 24_000);
    expect(result.pcm.samples[1]).toBe(0.5);
    expect(result.generatedClipCount).toBe(1);
    expect(result.overrunClipIds).toEqual([]);
    expect(motionDialogueInputKey(scope.episodeId, input)).toBe(inputKey);
    expect(input.clips.map(({ id }) => id)).toEqual(["cut:line"]);
    expect(sources[0]?.start).toHaveBeenCalledExactlyOnceWith(0);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    expect(creatorIntelligenceClient.customVoiceSynthesize).not.toHaveBeenCalled();
  });

  it("20ms 초과 음성을 완료 처리하지 않고 구간을 늘리면 이미 과금된 응답으로 다시 렌더링한다", async () => {
    decode.mockResolvedValue(audioBuffer(2.02));
    const scope = { ownerId: "real-timing-owner", episodeId: "real-timing-episode" };
    const short = buildMotionCloudDialogueRequest(episode(2), {});

    await expect(renderMotionCloudDialogue(scope, "short-timing", short, options()))
      .rejects.toMatchObject({ name: "MotionDialogueError", issue: "generated-timing" });
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    expect(offlineCreated).not.toHaveBeenCalled();
    expect(mix).not.toHaveBeenCalled();

    const adjusted = buildMotionCloudDialogueRequest(episode(3), {});
    const result = await renderMotionCloudDialogue(scope, "adjusted-timing", adjusted, options());

    expect(result.fingerprint).toBe("adjusted-timing");
    expect(result.pcm.samples).toHaveLength(3 * 24_000);
    expect(result.overrunClipIds).toEqual([]);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    expect(mix).toHaveBeenCalledTimes(1);
    expect(sources[0]?.buffer?.duration).toBe(2.02);
    expect(sources[0]?.start).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("같은 계정·회차에서는 재사용하고 다른 계정이나 회차의 원본은 공유하지 않는다", async () => {
    const input = buildMotionCloudDialogueRequest(episode(), {});
    const scope = { ownerId: "real-scope-owner", episodeId: "real-scope-episode" };

    await renderMotionCloudDialogue(scope, "scope-input", input, options());
    await renderMotionCloudDialogue(scope, "scope-input", input, options());
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);

    await renderMotionCloudDialogue({ ...scope, ownerId: "real-other-owner" }, "scope-input", input, options());
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(2);

    await renderMotionCloudDialogue({ ...scope, episodeId: "real-other-episode" }, "scope-input", input, options());
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(3);
    expect(creatorIntelligenceClient.customVoiceSynthesize).not.toHaveBeenCalled();
  });

  it("복제 음성은 소유권 확인 API를 거치고 ElevenLabs 응답 출처를 공유 렌더러까지 보존한다", async () => {
    // 실제 렌더러 실행을 유지하면서 반환된 출처와 호출별 보관함을 확인한다.
    const timeline = vi.spyOn(promoCloudVoice, "renderPromoCloudVoiceTimeline");
    const voiceId = "bf5800ad-d15b-4dc1-b17a-cccd74931321";
    const input = buildMotionCloudDialogueRequest(episode(), { speaker: `custom:${voiceId}` });
    const scope = { ownerId: "real-custom-owner", episodeId: "real-custom-episode" };

    const result = await renderMotionCloudDialogue(scope, "custom-input", input, options());

    expect(result.blob.type).toBe("audio/wav");
    expect(input.provider).toBe("gemini");
    expect(input.clips[0]?.id).toBe("cut:line");
    expect(creatorIntelligenceClient.customVoiceSynthesize).toHaveBeenCalledExactlyOnceWith(voiceId, "원문 대사", expect.any(AbortSignal));
    expect(creatorIntelligenceClient.voiceSynthesize).not.toHaveBeenCalled();
    expect(timeline).toHaveBeenCalledTimes(1);
    const invocation = timeline.mock.results[0];
    if (!invocation || invocation.type !== "return") throw new Error("실제 공유 렌더러가 결과를 반환해야 한다.");
    const rendered = await invocation.value;
    if (rendered.status !== "ready") throw new Error("복제 음성이 잘리지 않고 준비되어야 한다.");
    expect(rendered.generation.clips[0]).toMatchObject({
      provider: "elevenlabs", model: "custom-model", voice: "provider-voice", durationSec: 1.5,
    });
    const cache = timeline.mock.calls[0]?.[1].cache;
    if (!cache) throw new Error("호출별 원본 보관함이 전달되어야 한다.");
    expect([...cache.values()][0]).toMatchObject({
      provider: "elevenlabs", model: "custom-model", voice: "provider-voice", audioBase64: "AQIDBA==",
    });
  });
});
