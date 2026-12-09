import { Blob as BinaryBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { creatorIntelligenceClient } from "../creator-intelligence/studio-creator-intelligence-client";
import { encodeMonoPcm16Wave } from "../promo/promo-cloud-voice";
import { buildMotionCloudDialogueRequest, motionDialogueInputKey } from "./motion-dialogue-cloud-model";
import { renderMotionCloudDialogue } from "./motion-dialogue-cloud-renderer";
import { decodeMotionDialogueWave } from "./motion-dialogue-wave";
import type { MotionEpisode } from "./motion-webtoon-model";

vi.mock("../creator-intelligence/studio-creator-intelligence-client", () => ({ creatorIntelligenceClient: { voiceSynthesize: vi.fn(), customVoiceSynthesize: vi.fn() } }));

// 공용 Promo 함수·캐시·요청 검증은 실제 구현을 사용한다. WebAudio 장치만 대체한다.
class DecoderFixture {
  async decodeAudioData(bytes: ArrayBuffer) {
    const pcm = decodeMotionDialogueWave(new Uint8Array(bytes));
    return { duration: pcm.samples.length / pcm.sampleRate, length: pcm.samples.length, sampleRate: pcm.sampleRate, getChannelData: () => pcm.samples };
  }
  async close() { return undefined; }
}
class OfflineFixture {
  readonly destination = {};
  constructor(_channels: number, readonly length: number, readonly sampleRate: number) {}
  createBufferSource() { return { buffer: null, connect: () => undefined, start: () => undefined }; }
  createGain() { return { gain: { setValueAtTime: () => undefined }, connect: () => undefined }; }
  async startRendering() { return { sampleRate: this.sampleRate, getChannelData: () => new Float32Array(this.length).fill(0.25) }; }
}
function episode(durationSeconds = 3): MotionEpisode {
  return { id: "contract-episode", titleKo: "계약 원고", titleEn: "Contract", characters: [{ id: "speaker", nameKo: "해설", nameEn: "Narrator", presetId: "narrator" }],
    cuts: [{ id: "한글-컷", imageUrl: "/source.png", altKo: "그림", altEn: "Image", direction: { cameraMove: "zoom-in", durationSeconds, intensity: 0.4 }, transitionIn: "fade", bgm: { sceneMood: "daily", crossfadeSeconds: 0.2 },
      dialogues: [{ id: "대사", text: "이전 계약의 대사 원문", characterId: "speaker", startOffsetSeconds: 0 }] }] };
}
async function voice(seconds: number) {
  const wave = encodeMonoPcm16Wave(new Float32Array(Math.round(24_000 * seconds)).fill(0.25), 24_000);
  return { status: "ready", provider: "gemini", mimeType: "audio/wav", audioBase64: Buffer.from(await wave.arrayBuffer()).toString("base64") } as const;
}
const options = () => ({ signal: new AbortController().signal, isCurrent: () => true, onProgress: vi.fn() });
beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal("Blob", BinaryBlob); vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("AudioContext", DecoderFixture); vi.stubGlobal("OfflineAudioContext", OfflineFixture);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("모션과 최신 공용 음성 렌더러의 실제 계약", () => {
  it("등록한 자기 목소리의 ElevenLabs 응답도 실제 공용 캐시와 WAV 경로에서 보존한다", async () => {
    const voiceId = "11111111-1111-4111-8111-111111111111";
    vi.mocked(creatorIntelligenceClient.customVoiceSynthesize).mockResolvedValue({ ...await voice(0.5), provider: "elevenlabs" });
    const source = episode(); const request = buildMotionCloudDialogueRequest(source, { speaker: `custom:${voiceId}` });
    const scope = { ownerId: "custom-promo-contract-owner", episodeId: source.id };
    const result = await renderMotionCloudDialogue(scope, "custom-input", request, options());
    expect(result.pcm.samples).toHaveLength(72_000); expect(result.blob.type).toBe("audio/wav");
    expect(creatorIntelligenceClient.customVoiceSynthesize).toHaveBeenCalledWith(voiceId, request.clips[0]?.text, expect.any(AbortSignal));
    await renderMotionCloudDialogue(scope, "custom-input", request, options());
    expect(creatorIntelligenceClient.customVoiceSynthesize).toHaveBeenCalledTimes(1);
    expect(creatorIntelligenceClient.voiceSynthesize).not.toHaveBeenCalled();
  });
  it("한국어·콜론 cue는 호출 경계에서만 변환하며 원본 지문과 입력을 보존한다", async () => {
    const source = episode(); const request = buildMotionCloudDialogueRequest(source, {});
    const fingerprint = motionDialogueInputKey(source.id, request); const snapshot = structuredClone(request);
    expect(request.clips[0]?.id).toContain(":");
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockResolvedValue(await voice(0.5));
    const result = await renderMotionCloudDialogue({ ownerId: "promo-contract-owner", episodeId: source.id }, fingerprint, request, options());
    expect(result.fingerprint).toBe(fingerprint); expect(request).toEqual(snapshot);
    expect(result.pcm.samples).toHaveLength(72_000); expect(result.blob.type).toBe("audio/wav");
    expect(result.overrunClipIds).toEqual([]); expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
  });

  it("긴 생성 음성은 성공 WAV가 되지 않고 시간 조정 재시도만 같은 계정·회차 원본을 재사용한다", async () => {
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockResolvedValue(await voice(4.2));
    const scope = { ownerId: "promo-overrun-owner", episodeId: "promo-overrun-episode" };
    const short = buildMotionCloudDialogueRequest(episode(), {});
    await expect(renderMotionCloudDialogue(scope, "short-input", short, options())).rejects.toMatchObject({ issue: "generated-timing" });
    const adjusted = buildMotionCloudDialogueRequest(episode(6), {});
    const result = await renderMotionCloudDialogue(scope, "long-input", adjusted, options());
    expect(result.pcm.samples).toHaveLength(144_000); expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    await renderMotionCloudDialogue({ ...scope, ownerId: "other-promo-owner" }, "long-input", adjusted, options());
    await renderMotionCloudDialogue({ ...scope, episodeId: "other-promo-episode" }, "long-input", adjusted, options());
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(3);
    expect(short.durationSec).toBe(3);
  });
});
