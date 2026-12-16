import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultMusicBrief, MUSIC_TERMS_URL } from "@toonstudio/contracts/studio-music";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import type { LocalMusicTrack } from "../music/studio-music-client";
import type { GeneratedVideoAudioTrack } from "./generated-video-audio";
import { loadGeneratedVideoSavedMusic } from "./generated-video-saved-music";

const id = "00000000-0000-4000-8000-000000000001";
const signal = () => new AbortController().signal;
function original(): LocalMusicTrack {
  const bytes = Uint8Array.from([73,68,51,...Array.from({ length: 20 }, () => 0)]);
  return { ownerId: "owner", audio: new Blob([bytes], { type: "audio/mpeg" }), metadata: { id, provider: "elevenlabs", model: "music_v1", format: "mp3_44100_128", createdAt: "2026-12-09T00:00:00.000Z", termsUrl: MUSIC_TERMS_URL, sha256: sha256HexPortable(bytes), brief: { ...defaultMusicBrief(), title: "저장한 배경음", rightsConfirmed: true } } };
}
function decoded(file: File): GeneratedVideoAudioTrack {
  return { id: "decoded", name: file.name, blob: file, channels: [new Float32Array(48000)], durationSec: 1, sampleRate: 48000, timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: 1, volume: 1 };
}
afterEach(() => vi.restoreAllMocks());
describe("기존 음악 보관함의 실제 파일 인계", () => {
  it("선택한 현재 원본 해시를 확인하고 전체 파일을 해독기에 전달한다", async () => {
    const source = original(); const read = vi.fn(async () => source); const decode = vi.fn(async (file: File) => decoded(file));
    const result = await loadGeneratedVideoSavedMusic("owner", id, 2, signal(), { read, decode });
    expect(read).toHaveBeenCalledExactlyOnceWith("owner", id); expect(decode).toHaveBeenCalledOnce();
    const file = decode.mock.calls[0]?.[0]; expect(await file?.arrayBuffer()).toEqual(await source.audio.arrayBuffer());
    expect(result).toMatchObject({ name: "저장한 배경음.mp3", timelineStartSec: 2, sourceStartSec: 0, sourceEndSec: 1 });
    expect(result.provenance).toEqual({ schemaVersion: 1, origin: "ai-generated", provider: "elevenlabs", model: "music_v1", sourceSha256: source.metadata.sha256 });
  });
  it("외부에서 가져온 음원은 생성 음악으로 추정하지 않는다", async () => {
    const saved = original();
    const read = vi.fn(async (): Promise<LocalMusicTrack> => ({ ...saved, metadata: { ...saved.metadata, source: "imported", provider: "external", model: "external", format: "mp3_external" } }));
    const result = await loadGeneratedVideoSavedMusic("owner", id, 0, signal(), { read, decode: async (file) => decoded(file) });
    expect(result.provenance).toEqual({ schemaVersion: 1, origin: "unknown", sourceSha256: saved.metadata.sha256 });
  });
  it("다른 계정·삭제·변조된 음원을 재사용하지 않고 해독 전에 거부한다", async () => {
    const source = original(); const decode = vi.fn(async (file: File) => decoded(file));
    const read = vi.fn<() => Promise<LocalMusicTrack | null>>().mockResolvedValueOnce(null).mockResolvedValueOnce({ ...source, ownerId: "another-owner" }).mockResolvedValueOnce({ ...source, metadata: { ...source.metadata, sha256: "0".repeat(64) } });
    await expect(loadGeneratedVideoSavedMusic("owner", id, 0, signal(), { read, decode })).rejects.toThrow("보관함");
    await expect(loadGeneratedVideoSavedMusic("owner", id, 0, signal(), { read, decode })).rejects.toThrow("보관함");
    await expect(loadGeneratedVideoSavedMusic("owner", id, 0, signal(), { read, decode })).rejects.toThrow("해시"); expect(decode).not.toHaveBeenCalled();
  });
  it("취소 뒤 늦은 파일과 잘못된 범위는 적용하지 않는다", async () => {
    const controller = new AbortController(); const decode = vi.fn(async (file: File) => decoded(file));
    const read = vi.fn(async () => { controller.abort(); return original(); });
    await expect(loadGeneratedVideoSavedMusic("owner", id, 0, controller.signal, { read, decode })).rejects.toMatchObject({ name: "AbortError" }); expect(decode).not.toHaveBeenCalled();
    const untouched = vi.fn(async () => original());
    await expect(loadGeneratedVideoSavedMusic("owner", "../other-file", 0, signal(), { read: untouched, decode })).rejects.toThrow("현재 계정");
    await expect(loadGeneratedVideoSavedMusic("owner", id, 240, signal(), { read: untouched, decode })).rejects.toThrow("시작"); expect(untouched).not.toHaveBeenCalled();
  });
});
