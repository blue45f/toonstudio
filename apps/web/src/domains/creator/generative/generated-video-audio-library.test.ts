import { webcrypto } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGeneratedVideoVoiceCache, GENERATED_VIDEO_CC0_SOUNDS, loadGeneratedVideoLibraryAudio } from "./generated-video-audio-library";
import type { GeneratedVideoAudioTrack } from "./generated-video-audio";
import type { VoiceSynthesizeResponse } from "../creator-intelligence/studio-creator-intelligence-client";
import { studioMediaBlobSha256 } from "../media-provenance/studio-media-provenance";

const scope = { ownerId: "creator-a", projectId: "episode-a" };
const request = { kind: "voice" as const, voice: "Charon" as const, text: "안녕하세요", startSec: 2 };
function decoded(): GeneratedVideoAudioTrack {
  return { id: "decoded", name: "voice.wav", blob: new Blob(["actual decoded fixture"]), sampleRate: 48000, channels: [new Float32Array(48000)], durationSec: 1, timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: 1, volume: 1 };
}
const response: VoiceSynthesizeResponse = { status: "ready", provider: "gemini", mimeType: "audio/wav", audioBase64: "UklGRg==" };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("영상 편집기의 실제 효과음·음성 파일 연결", () => {
  it("같은 프로젝트의 완료 응답은 재사용하고 원본 대사의 전체 길이를 배치한다", async () => {
    const synthesize = vi.fn(async () => response); const decode = vi.fn(async (_file: File, _signal?: AbortSignal) => decoded()); const cache = createGeneratedVideoVoiceCache();
    const track = await loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, { synthesize, decode }, cache);
    expect(track).toMatchObject({ timelineStartSec: 2, sourceStartSec: 0, sourceEndSec: 1 });
    const originalFile = decode.mock.calls[0]?.[0];
    expect(originalFile).toBeInstanceOf(File); expect(originalFile?.type).toBe("audio/wav");
    await loadGeneratedVideoLibraryAudio({ ...request, startSec: 4 }, scope, new AbortController().signal, { synthesize, decode }, cache);
    expect(synthesize).toHaveBeenCalledTimes(1); expect(synthesize).toHaveBeenCalledWith({ provider: "gemini", text: request.text, voice: "Charon", language: "ko" }, expect.any(AbortSignal));
  });
  it("계정·프로젝트·대사 변경은 이전 유료 응답을 공유하지 않는다", async () => {
    const synthesize = vi.fn(async () => response); const decode = vi.fn(async () => decoded()); const cache = createGeneratedVideoVoiceCache();
    const dependencies = { synthesize, decode }; const signal = new AbortController().signal;
    await loadGeneratedVideoLibraryAudio(request, scope, signal, dependencies, cache);
    await loadGeneratedVideoLibraryAudio(request, { ...scope, ownerId: "creator-b" }, signal, dependencies, cache);
    await loadGeneratedVideoLibraryAudio(request, { ...scope, projectId: "episode-b" }, signal, dependencies, cache);
    await loadGeneratedVideoLibraryAudio({ ...request, text: "Changed text" }, scope, signal, dependencies, cache);
    expect(synthesize).toHaveBeenCalledTimes(4);
  });
  it("완료 응답의 생성 이력을 실제 원본 해시에 결합하며 캐시 재사용에서도 보존한다", async () => {
    const generatedAt = "2026-12-09T00:00:00.000Z";
    const synthesize = vi.fn(async () => ({ ...response, model: "gemini-2.5-flash-preview-tts", generatedAt }));
    const decode = vi.fn(async (file: File) => ({ ...decoded(), blob: file }));
    const dependencies = { synthesize, decode }; const cache = createGeneratedVideoVoiceCache();
    const first = await loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, dependencies, cache);
    expect(first.provenance).toEqual({ schemaVersion: 1, origin: "ai-generated", provider: "gemini", model: "gemini-2.5-flash-preview-tts", generatedAtIso: generatedAt, sourceSha256: await studioMediaBlobSha256(first.blob) });
    const second = await loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, dependencies, cache);
    expect(second.provenance).toEqual(first.provenance); expect(synthesize).toHaveBeenCalledOnce();
  });
  it("취소 뒤 늦게 온 완료 파일은 적용하지 않고 같은 범위의 수동 재시도에 보존한다", async () => {
    const controller = new AbortController(); const cache = createGeneratedVideoVoiceCache();
    const synthesize = vi.fn(async () => { controller.abort(); return response; }); const decode = vi.fn(async () => decoded());
    await expect(loadGeneratedVideoLibraryAudio(request, scope, controller.signal, { synthesize, decode }, cache)).rejects.toMatchObject({ name: "AbortError" });
    expect(decode).not.toHaveBeenCalled();
    await loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, { synthesize, decode }, cache);
    expect(synthesize).toHaveBeenCalledTimes(1); expect(decode).toHaveBeenCalledTimes(1);
  });
  it("미설정·손상된 응답은 빈 음성으로 바꾸거나 재사용 캐시에 넣지 않는다", async () => {
    const cache = createGeneratedVideoVoiceCache(); const decode = vi.fn(async () => decoded());
    const synthesize = vi.fn(async (): Promise<VoiceSynthesizeResponse> => ({ status: "not_configured", provider: "gemini" }));
    await expect(loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, { synthesize, decode }, cache)).rejects.toThrow("준비");
    synthesize.mockResolvedValue({ ...response, audioBase64: "not-base64" });
    await expect(loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, { synthesize, decode }, cache)).rejects.toThrow("형식");
    synthesize.mockResolvedValue(response);
    await loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, { synthesize, decode }, cache);
    expect(synthesize).toHaveBeenCalledTimes(3); expect(decode).toHaveBeenCalledTimes(1);
  });
  it("렌더 전 계정·프로젝트 변경은 유료 접수와 늦은 파일 해독을 막는다", async () => {
    let current = false; const decode = vi.fn(async () => decoded()); const cache = createGeneratedVideoVoiceCache();
    const synthesize = vi.fn(async () => { current = false; return response; }); const dependencies = { synthesize, decode, isCurrent: () => current };
    await expect(loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, dependencies, cache)).rejects.toMatchObject({ name: "AbortError" }); expect(synthesize).not.toHaveBeenCalled();
    current = true; await expect(loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, dependencies, cache)).rejects.toMatchObject({ name: "AbortError" });
    expect(synthesize).toHaveBeenCalledOnce(); expect(decode).not.toHaveBeenCalled();
    current = true; await loadGeneratedVideoLibraryAudio(request, scope, new AbortController().signal, dependencies, cache);
    expect(synthesize).toHaveBeenCalledOnce(); expect(decode).toHaveBeenCalledOnce();
  });
  it("유료 호출 전에 비어 있는 대사·잘못된 시작과 1,500자 제한을 확인한다", async () => {
    const synthesize = vi.fn(async () => response); const decode = vi.fn(async () => decoded());
    for (const invalid of [{ ...request, startSec: -1 }, { ...request, text: " " }, { ...request, text: "a".repeat(1501) }]) {
      await expect(loadGeneratedVideoLibraryAudio(invalid, scope, new AbortController().signal, { synthesize, decode })).rejects.toThrow();
    }
    expect(synthesize).not.toHaveBeenCalled(); expect(decode).not.toHaveBeenCalled();
  });
  it("효과음은 고정 출처 경로·정확한 바이트 수와 SHA-256을 확인하고 변조 파일을 거절한다", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const sound = GENERATED_VIDEO_CC0_SOUNDS[0]; const decode = vi.fn(async () => decoded());
    const fetcher = vi.fn(async () => new Response(new Uint8Array(sound.bytes), { headers: { "content-length": String(sound.bytes) } }));
    await expect(loadGeneratedVideoLibraryAudio({ kind: "cc0", id: sound.id, startSec: 0, sourceStartSec: 0, durationSec: 1 }, scope, new AbortController().signal, { fetch: fetcher, decode })).rejects.toThrow("출처");
    expect(fetcher).toHaveBeenCalledWith(`/assets/virtual-studio/ambient-audio/${sound.file}`, expect.objectContaining({ credentials: "same-origin" }));
    expect(decode).not.toHaveBeenCalled();
  });
  it("카탈로그 밖 주소나 원본 밖 구간은 네트워크 요청 전에 거절한다", async () => {
    const fetcher = vi.fn(async () => new Response());
    for (const invalid of [{ id: "https://invalid.test/private", sourceStartSec: 0, durationSec: 1 }, { id: "window-rain", sourceStartSec: 26, durationSec: 2 }]) {
      await expect(loadGeneratedVideoLibraryAudio({ kind: "cc0", ...invalid, startSec: 0 }, scope, new AbortController().signal, { fetch: fetcher })).rejects.toThrow("효과음");
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("재시도 캐시는 용량을 넘으면 오래된 완료 응답만 비운다", () => {
    const cache = createGeneratedVideoVoiceCache(10); cache.put("first", response); cache.put("second", response);
    expect(cache.get("first")).toBeUndefined(); expect(cache.get("second")).toBe(response);
    cache.put("invalid", { status: "disabled", provider: "gemini" }); expect(cache.get("second")).toBe(response);
  });
});
