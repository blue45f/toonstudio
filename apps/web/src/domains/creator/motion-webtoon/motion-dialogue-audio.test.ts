import { describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { encodeMonoPcm16Wave } from "../promo/promo-cloud-voice";
import { buildMotionCloudDialogueRequest, motionDialogueFingerprint, motionDialogueInputKey } from "./motion-dialogue-cloud-model";
import { createMotionDialogueDeviceRepository } from "./motion-dialogue-device-store";
import { decodeMotionDialogueWave, sampleMotionDialogueAudio } from "./motion-dialogue-wave";
import { synthesizeMotionEpisodeAudio } from "./motion-webtoon-audio-bounce";
import type { MotionEpisode } from "./motion-webtoon-model";

function episode(): MotionEpisode {
  return { id: "voice-episode", titleKo: "목소리", titleEn: "Voices", characters: [
    { id: "a", nameKo: "해설", nameEn: "Narrator", presetId: "narrator" },
    { id: "b", nameKo: "친구", nameEn: "Friend", presetId: "friendly" },
  ], cuts: [{ id: "cut", imageUrl: "/image.png", altKo: "그림", altEn: "Image", direction: { cameraMove: "zoom-in", durationSeconds: 4, intensity: 0.5 },
    transitionIn: "fade", bgm: { sceneMood: "daily", crossfadeSeconds: 0.2 }, dialogues: [
      { id: "d1", text: "첫 번째 대사", characterId: "a", startOffsetSeconds: 0 },
      { id: "d2", text: "Second line", characterId: "b", startOffsetSeconds: 2 },
    ] }] };
}

describe("실제 클라우드 대사 요청과 PCM 혼합", () => {
  it("실제 컷 타이밍과 화자별 선택 음색을 전달하고 이미지·제목 변경은 fingerprint를 바꾸지 않는다", async () => {
    const source = episode();
    const request = buildMotionCloudDialogueRequest(source, { b: "Puck" });
    expect(request.clips).toMatchObject([
      { voice: "Charon", language: "ko", startSec: 0, durationSec: 2 },
      { voice: "Puck", language: "en", startSec: 2, durationSec: 2 },
    ]);
    const original = await motionDialogueFingerprint(motionDialogueInputKey(source.id, request));
    const renamed = { ...source, titleKo: "새 제목", cuts: source.cuts.map((cut) => ({ ...cut, imageUrl: "/another.png" })) };
    expect(await motionDialogueFingerprint(motionDialogueInputKey(renamed.id, buildMotionCloudDialogueRequest(renamed, { b: "Puck" })))).toBe(original);
    expect(await motionDialogueFingerprint(motionDialogueInputKey(source.id, buildMotionCloudDialogueRequest(source, { b: "Kore" })))).not.toBe(original);
  });

  it("60초·48대사·1500자 한도와 누락 화자·범위 밖 타이밍을 유료 호출 전에 거절한다", () => {
    const source = episode();
    const cut = source.cuts[0];
    if (!cut) throw new Error("Missing fixture");
    expect(() => buildMotionCloudDialogueRequest({ ...source, cuts: [1, 2, 3].map((n) => ({ ...cut, id: String(n), direction: { ...cut.direction, durationSeconds: 30 } })) }, {})).toThrow("duration");
    expect(() => buildMotionCloudDialogueRequest({ ...source, cuts: [{ ...cut, dialogues: Array.from({ length: 49 }, (_, n) => ({ id: String(n), text: "대사", characterId: "a", startOffsetSeconds: n / 20 })) }] }, {})).toThrow("clips");
    for (const [line, code] of [
      [{ id: "x", text: "가".repeat(1501), characterId: "a", startOffsetSeconds: 0 }, "text"],
      [{ id: "x", text: "대사", characterId: "missing", startOffsetSeconds: 0 }, "character"],
      [{ id: "x", text: "대사", characterId: "a", startOffsetSeconds: 5 }, "no-dialogue"],
    ] as const) expect(() => buildMotionCloudDialogueRequest({ ...source, cuts: [{ ...cut, dialogues: [line] }] }, {})).toThrow(code);
  });

  it("24kHz 음성을 실제 22.05kHz PCM·WAV·mux 패킷 모두에 혼합한다", async () => {
    const blob = encodeMonoPcm16Wave(new Float32Array(96_000).fill(0.25), 24_000);
    const pcm = decodeMotionDialogueWave(new Uint8Array(await blob.arrayBuffer()));
    const plain = synthesizeMotionEpisodeAudio(episode());
    const spoken = synthesizeMotionEpisodeAudio(episode(), { dialogueAudio: pcm });
    expect(new DataView(plain.pcmS16Le.buffer).getInt16(0, true)).toBe(0);
    expect(new DataView(spoken.pcmS16Le.buffer).getInt16(0, true)).toBeGreaterThan(5000);
    expect(spoken.wavBytes.subarray(44)).toEqual(spoken.pcmS16Le);
    expect(spoken.packets[0]?.data).toEqual(spoken.pcmS16Le.subarray(0, spoken.packets[0]?.data.length));
    expect(sampleMotionDialogueAudio({ sampleRate: 24000, samples: Float32Array.of(0, 1, 0) }, 1, 48000)).toBe(0.5);
    expect(() => synthesizeMotionEpisodeAudio(episode(), { dialogueAudio: { sampleRate: 24000, samples: Float32Array.of(NaN) } })).toThrow("Invalid");
    const corrupt = new Uint8Array(await blob.arrayBuffer()); corrupt[24] = 0;
    expect(() => decodeMotionDialogueWave(corrupt)).toThrow("Invalid");
  });
});

describe("과금된 음성 WAV의 SQLite·OPFS 복원", () => {
  function harness() {
    const values = new Map<string, string>();
    const set = vi.fn(async (key: string, value: string) => { values.set(key, value); });
    const kv = { get: async (key: string) => values.get(key) ?? null, set, delete: async (key: string) => { values.delete(key); } };
    const fs = createStudioOpfsMemoryFileSystem();
    const cas = createStudioOpfsAssetStore({ fs });
    const options = { acquireMetadata: async () => kv, acquireAssets: async () => cas };
    return { values, set, fs, cas, options, repository: createMotionDialogueDeviceRepository(options) };
  }
  async function result() {
    const blob = encodeMonoPcm16Wave(Float32Array.from([0, 0.5, -0.5, 0]), 24000);
    return { fingerprint: await motionDialogueFingerprint("fixture"), blob, pcm: decodeMotionDialogueWave(new Uint8Array(await blob.arrayBuffer())), generatedClipCount: 2, overrunClipIds: ["cut:d2"] };
  }
  const scope = { ownerId: "account-a", episodeId: "episode-a" };

  it("새 저장소에서도 화자 설정·WAV 원본·잘림 정보를 복원하고 다른 계정에는 노출하지 않는다", async () => {
    const h = harness(); const audio = await result();
    await h.repository.saveSettings(scope, { a: "Kore", b: "Puck" });
    await h.repository.save(scope, audio);
    const reopened = createMotionDialogueDeviceRepository(h.options);
    expect(await reopened.loadSettings(scope)).toEqual({ a: "Kore", b: "Puck" });
    const restored = await reopened.load(scope, audio.fingerprint);
    expect(await restored?.blob.arrayBuffer()).toEqual(await audio.blob.arrayBuffer());
    expect(restored?.overrunClipIds).toEqual(["cut:d2"]);
    expect(await reopened.load({ ...scope, ownerId: "account-b" }, audio.fingerprint)).toBeNull();
    expect(await h.cas.list()).toHaveLength(1);
    await h.cas.sweep({ graceMs: 0 });
    expect(await reopened.load(scope, audio.fingerprint)).not.toBeNull();
  });

  it("저장 실패를 전파하고 성공 응답만 유실된 쓰기는 실제 바이트로 확인한다", async () => {
    const h = harness(); const audio = await result();
    h.set.mockRejectedValueOnce(new Error("disk full"));
    await expect(h.repository.save(scope, audio)).rejects.toThrow("disk full");
    h.set.mockImplementationOnce(async (key, value) => { h.values.set(key, value); throw new Error("response lost"); });
    await expect(h.repository.save(scope, audio)).resolves.toBeUndefined();
    expect(await h.repository.load(scope, audio.fingerprint)).not.toBeNull();
  });

  it("누락·손상된 음성을 무음 성공으로 바꾸지 않는다", async () => {
    const h = harness(); const audio = await result();
    await h.repository.save(scope, audio);
    const [asset] = await h.cas.list();
    if (!asset) throw new Error("Missing asset");
    await h.fs.remove(asset.path);
    await expect(h.repository.load(scope, audio.fingerprint)).rejects.toThrow();
  });
});
