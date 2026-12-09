import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PromoCloudVoiceRenderRequest, PromoCloudVoiceRenderResult } from "../promo/promo-cloud-voice";
import { creatorIntelligenceClient } from "../creator-intelligence/studio-creator-intelligence-client";
import { renderMotionCloudDialogue } from "./motion-dialogue-cloud-renderer";

const renderFixture = vi.hoisted(() => ({ needsTiming: false }));
vi.mock("../creator-intelligence/studio-creator-intelligence-client", () => ({ creatorIntelligenceClient: { voiceSynthesize: vi.fn(), customVoiceSynthesize: vi.fn() } }));
vi.mock("../promo/promo-cloud-voice", async (original) => {
  const actual = await original<typeof import("../promo/promo-cloud-voice")>();
  return { ...actual, renderPromoCloudVoiceTimeline: async (request: PromoCloudVoiceRenderRequest, options: Parameters<typeof actual.renderPromoCloudVoiceTimeline>[1]): Promise<PromoCloudVoiceRenderResult> => {
    if (!options.synthesize) throw new Error("Missing synthesis fixture");
    expect(options.cache).toBeInstanceOf(Map);
    for (const clip of request.clips) {
      expect(clip.id).toMatch(/^[A-Za-z0-9_-]{1,80}$/u);
      const response = await options.synthesize({ provider: request.provider, text: clip.text, voice: clip.voice, language: clip.language, style: clip.style }, options.signal);
      if (response.status !== "ready") throw new Error("Fixture provider failed");
    }
    if (renderFixture.needsTiming) return {
      status: "needs_timing", provider: request.provider, generatedClipCount: request.clips.length,
      overruns: request.clips.map((clip) => ({ clipId: clip.id, durationSec: clip.durationSec + 1, availableSec: clip.durationSec, overrunSec: 1 })),
    };
    return { status: "ready", blob: actual.encodeMonoPcm16Wave(Float32Array.of(0, 0.5, 0), 24000), provider: request.provider, generatedClipCount: request.clips.length,
      generation: { version: 1, clips: request.clips.map((clip) => ({ clipId: clip.id, provider: request.provider, durationSec: clip.durationSec, startSec: clip.startSec })) } };
  } };
});
const request: PromoCloudVoiceRenderRequest = { provider: "gemini", durationSec: 2, clips: [
  { id: "cut:first", text: "첫 대사", voice: "Charon", startSec: 0, durationSec: 1 },
  { id: "cut:second", text: "둘째 대사", voice: "Puck", startSec: 1, durationSec: 1 },
] };
const ready = { status: "ready", provider: "gemini", audioBase64: "AA==", mimeType: "audio/wav" } as const;
const options = () => ({ signal: new AbortController().signal, isCurrent: () => true, onProgress: vi.fn() });
beforeEach(() => { vi.resetAllMocks(); renderFixture.needsTiming = false; });

describe("과금된 대사 클립의 제한된 재시도 캐시", () => {
  it("길이가 넘친 음성을 완료 처리하지 않고 명시적 시간 조정에서 유료 응답을 재사용한다", async () => {
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockResolvedValue(ready);
    renderFixture.needsTiming = true;
    const scope = { ownerId: "timing-owner", episodeId: "timing-episode" };
    await expect(renderMotionCloudDialogue(scope, "short-timing", request, options())).rejects.toMatchObject({ name: "MotionDialogueError", issue: "generated-timing" });
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(2);
    renderFixture.needsTiming = false;
    const adjusted = { ...request, durationSec: 4, clips: request.clips.map((clip, index) => ({ ...clip, startSec: index * 2, durationSec: 2 })) };
    const result = await renderMotionCloudDialogue(scope, "adjusted-timing", adjusted, options());
    expect(result.overrunClipIds).toEqual([]);
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(2);
  });
  it("등록 음성은 소유권 검증 API로 보내고 기본 음색은 Gemini 요청을 유지한다", async () => {
    vi.mocked(creatorIntelligenceClient.voiceSynthesize).mockResolvedValue(ready);
    vi.mocked(creatorIntelligenceClient.customVoiceSynthesize).mockResolvedValue({ ...ready, provider: "elevenlabs" });
    const id = "bf5800ad-d15b-4dc1-b17a-cccd74931321";
    const mixed = { ...request, clips: request.clips.map((clip, index) => index === 0 ? { ...clip, voice: `custom:${id}` } : clip) };
    await renderMotionCloudDialogue({ ownerId: "custom-render-owner", episodeId: "custom-render" }, "mixed-input", mixed, options());
    expect(creatorIntelligenceClient.customVoiceSynthesize).toHaveBeenCalledWith(id, "첫 대사", expect.any(AbortSignal));
    expect(creatorIntelligenceClient.voiceSynthesize).toHaveBeenCalledTimes(1);
    expect(vi.mocked(creatorIntelligenceClient.voiceSynthesize).mock.calls[0]?.[0].voice).toBe("Puck");
  });
  it("부분 실패의 성공 클립을 재사용하고 계정·음색이 다르면 다시 요청한다", async () => {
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
});
