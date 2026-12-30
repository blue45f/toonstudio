// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import type { GeneratedVideoAudioTrack } from "./generated-video-audio";
import { defaultGeneratedVideoEdit, type EditableGeneratedClip } from "./generated-video-edit";
import {
  emptyGeneratedVideoProject, generatedVideoProjectFingerprint, generatedVideoProjectScopeKey, isEmptyGeneratedVideoProject, parseStoredGeneratedVideoProject, snapshotGeneratedVideoProject,
  type GeneratedVideoProject, type GeneratedVideoProjectScope,
} from "./generated-video-project";
import { createGeneratedVideoProjectRepository } from "./generated-video-project-storage";
import { COMPATIBLE_GENERATED_VIDEO_OUTPUT, DEFAULT_GENERATED_VIDEO_OUTPUT, type GeneratedVideoOutputSettings } from "./generated-video-output";

const scope = { ownerId: "account", projectId: "project" };
const source = { durationSec: 4, width: 320, height: 180, mimeType: "video/webm" as const };
function clip(id = "clip", blob = new Blob([Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])], { type: "video/webm" })): EditableGeneratedClip {
  return { id, name: "원본.webm", blob, caption: "원본 자막", source, edit: defaultGeneratedVideoEdit(4) };
}
function audio(blob: Blob = new File(["original wave bytes"], "대사.wav", { type: "audio/wav" })): GeneratedVideoAudioTrack {
  return { id: "voice", name: "대사.wav", blob, channels: [new Float32Array(8000).fill(.25), new Float32Array(8000).fill(-.5)], sampleRate: 8000, durationSec: 1, timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: 1, volume: .5 };
}
function project(): GeneratedVideoProject { return { ...emptyGeneratedVideoProject(), clips: [clip()] }; }
function current(scopeValue: GeneratedVideoProjectScope = scope): string { return `current:${generatedVideoProjectScopeKey(scopeValue)}`; }
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
function harness() {
  const values = new Map<string, string>();
  const get = vi.fn(async (key: string) => values.get(key) ?? null);
  const set = vi.fn(async (key: string, value: string) => { values.set(key, value); });
  const kv = { get, set, delete: async (key: string) => { values.delete(key); } };
  const fs = createStudioOpfsMemoryFileSystem(); const cas = createStudioOpfsAssetStore({ fs });
  const probeVideo = vi.fn(async () => source);
  const decodeAudio = vi.fn(async (file: File) => audio(file));
  const options = { acquireMetadata: async () => kv, acquireAssets: async () => cas, probeVideo, decodeAudio };
  return { values, get, set, kv, fs, cas, probeVideo, decodeAudio, options, repository: createGeneratedVideoProjectRepository(options) };
}
afterEach(() => { vi.restoreAllMocks(); });

describe("영상 프로젝트의 실제 SQLite/CAS 경계", () => {
  it("분할 원본은 한 CAS 파일과 같은 Blob으로 복원하고 편집·전환·오디오·자막·무음 선택을 보존한다", async () => {
    const h = harness(); const first = clip(); const voice = audio();
    const value: GeneratedVideoProject = {
      clips: [{ ...first, edit: { ...first.edit, endSec: 2 } }, { ...first, id: "second", edit: { ...first.edit, startSec: 2, reverse: true, speed: 2, fadeInSec: .1, transitionIn: "crossfade", transitionSec: .3 } }],
      audioTracks: [voice, { ...voice, id: "second-voice", timelineStartSec: 10, volume: 0 }],
      captions: [{ id: "caption", startSec: 8, endSec: 9, text: "미완성 전체 배치도 보존" }], includeAudio: false, includeSourceAudio: true, sourceAudioVolumes: { clip: 0, second: 2 },
    };
    const receipt = await h.repository.save(scope, value, { expectedRevision: null });
    expect(await h.cas.list()).toHaveLength(2);
    expect([...h.values.values()].join("")).not.toMatch(/base64|channels|sampleRate|original wave bytes/u);
    await h.cas.sweep({ graceMs: 0 });
    const loaded = await createGeneratedVideoProjectRepository(h.options).load(scope);
    expect(loaded?.revision).toBe(receipt.revision); expect(loaded?.value.includeAudio).toBe(false); expect(loaded?.value.includeSourceAudio).toBe(true);
    expect(loaded?.value.sourceAudioVolumes).toEqual(value.sourceAudioVolumes); expect(loaded?.value.captions).toEqual(value.captions);
    expect(loaded?.value.clips.map((item) => item.edit)).toEqual(value.clips.map((item) => item.edit));
    expect(loaded?.value.clips[0]?.blob).toBe(loaded?.value.clips[1]?.blob);
    const restoredClip = loaded?.value.clips[0]; if (!restoredClip) throw new Error("복원 원본 누락");
    expect(new Uint8Array(await restoredClip.blob.arrayBuffer())).toEqual(new Uint8Array(await first.blob.arrayBuffer()));
    expect(loaded?.value.audioTracks[0]?.channels).toEqual(voice.channels); expect(loaded?.value.audioTracks[0]?.channels[0]).toBe(loaded?.value.audioTracks[1]?.channels[0]);
    expect(loaded?.value.audioTracks[1]?.timelineStartSec).toBe(10); expect(loaded?.value.audioTracks[1]?.volume).toBe(0);
    expect(h.decodeAudio).toHaveBeenCalledTimes(1);
  });

  it("계정·프로젝트 튜플을 분리해 같은 ID와 구분자 포함 ID도 충돌하지 않는다", async () => {
    const h = harness(); const a = { ownerId: "a:b", projectId: "c" }; const b = { ownerId: "a", projectId: "b:c" };
    expect(generatedVideoProjectScopeKey(a)).not.toBe(generatedVideoProjectScopeKey(b));
    await h.repository.save(a, project(), { expectedRevision: null });
    expect(await h.repository.load(b)).toBeNull();
    expect(await h.repository.load({ ...a, ownerId: "another-account" })).toBeNull();
    h.values.set(current(b), h.values.get(current(a)) ?? "");
    await expect(h.repository.load(b)).rejects.toMatchObject({ code: "corrupt" });
  });

  it("CAS 또는 메타데이터 용량 부족 시 이전 저장 지점과 원본을 보존하고 재시도한다", async () => {
    const h = harness(); const first = await h.repository.save(scope, project(), { expectedRevision: null }); const before = h.values.get(current());
    const next = { ...project(), clips: [clip("new", new Blob(["different original"], { type: "video/webm" }))] };
    const put = vi.spyOn(h.cas, "put").mockRejectedValueOnce(new DOMException("저장 공간 부족", "QuotaExceededError"));
    await expect(h.repository.save(scope, next, { expectedRevision: first.revision })).rejects.toThrow("저장 공간 부족");
    expect(h.values.get(current())).toBe(before); put.mockRestore();
    h.set.mockRejectedValueOnce(new DOMException("메타데이터 공간 부족", "QuotaExceededError"));
    await expect(h.repository.save(scope, next, { expectedRevision: first.revision })).rejects.toThrow("메타데이터 공간 부족");
    expect(h.values.get(current())).toBe(before); await h.cas.sweep({ graceMs: 0 });
    expect((await h.repository.load(scope))?.value.clips[0]?.id).toBe("clip");
    const nextReceipt = await h.repository.save(scope, next, { expectedRevision: first.revision });
    expect((await h.repository.load(scope))?.revision).toBe(nextReceipt.revision);
  });

  it("새 문서의 재읽기 불일치가 있으면 현재 포인터를 바꾸지 않는다", async () => {
    const h = harness(); const receipt = await h.repository.save(scope, project(), { expectedRevision: null }); const before = h.values.get(current());
    h.set.mockImplementationOnce(async () => undefined);
    await expect(h.repository.save(scope, project(), { expectedRevision: receipt.revision })).rejects.toMatchObject({ code: "write-unverified" });
    expect(h.values.get(current())).toBe(before);
    expect((await h.repository.load(scope))?.revision).toBe(receipt.revision);
  });

  it("실패한 저장의 미참조 파일이 CAS 정리돼도 같은 원본으로 명시 재시도할 수 있다", async () => {
    const h = harness(); const value = { ...project(), audioTracks: [audio()] }; const put = h.cas.put.bind(h.cas);
    const writer = vi.spyOn(h.cas, "put").mockImplementation(async (bytes, options) => {
      if (options?.mime === "audio/wav") throw new DOMException("오디오 공간 부족", "QuotaExceededError");
      return put(bytes, options);
    });
    await expect(h.repository.save(scope, value, { expectedRevision: null })).rejects.toThrow("오디오 공간 부족");
    expect(h.values.has(current())).toBe(false); writer.mockRestore(); await h.cas.sweep({ graceMs: 0 });
    expect(await h.cas.list()).toHaveLength(0);
    await h.repository.save(scope, value, { expectedRevision: null });
    expect((await h.repository.load(scope))?.value.audioTracks).toHaveLength(1);
  });

  it("응답만 실패한 쓰기는 실제 저장값으로 확인하고 이전 불변 문서도 한 세대 보존한다", async () => {
    const h = harness(); const first = await h.repository.save(scope, project(), { expectedRevision: null });
    const firstKey = `revision:${generatedVideoProjectScopeKey(scope)}:${first.revision}`; const firstRaw = h.values.get(firstKey);
    h.set.mockImplementationOnce(async (key, value) => { h.values.set(key, value); throw new Error("쓰기 응답 유실"); });
    const second = await h.repository.save(scope, project(), { expectedRevision: first.revision });
    expect((await h.repository.load(scope))?.revision).toBe(second.revision); expect(h.values.get(firstKey)).toBe(firstRaw);
    await h.repository.save(scope, project(), { expectedRevision: second.revision });
    expect(h.values.has(firstKey)).toBe(false);
  });

  it("누락·손상 원본과 미지원 문서는 부분 성공이나 자동 덮어쓰기로 바꾸지 않는다", async () => {
    const h = harness(); const receipt = await h.repository.save(scope, project(), { expectedRevision: null }); const before = h.values.get(current());
    const [asset] = await h.cas.list(); if (!asset) throw new Error("fixture 누락");
    await h.fs.remove(asset.path);
    await expect(h.repository.load(scope)).rejects.toMatchObject({ code: "missing-media" });
    await expect(h.repository.save(scope, project(), { expectedRevision: receipt.revision })).rejects.toMatchObject({ code: "missing-media" });
    expect(h.values.get(current())).toBe(before);
    h.values.set(current(), "{invalid"); const setCount = h.set.mock.calls.length;
    await expect(h.repository.save(scope, project(), { expectedRevision: receipt.revision })).rejects.toMatchObject({ code: "corrupt" });
    expect(h.set).toHaveBeenCalledTimes(setCount); expect(h.values.get(current())).toBe("{invalid");
  });

  it("복원한 실제 영상 메타데이터나 오디오 해독 실패를 완료로 표시하지 않는다", async () => {
    const h = harness(); const value = { ...project(), audioTracks: [audio()] };
    await h.repository.save(scope, value, { expectedRevision: null }); const before = h.values.get(current());
    h.probeVideo.mockResolvedValueOnce({ ...source, width: 640 });
    await expect(createGeneratedVideoProjectRepository(h.options).load(scope)).rejects.toMatchObject({ code: "corrupt" });
    h.decodeAudio.mockRejectedValueOnce(new Error("오디오 해독 실패"));
    await expect(createGeneratedVideoProjectRepository(h.options).load(scope)).rejects.toThrow("오디오 해독 실패");
    expect(h.values.get(current())).toBe(before);
  });

  it("동일 revision의 두 탭 저장은 직렬화하고 늦은 탭의 덮어쓰기를 거절한다", async () => {
    const h = harness(); const first = await h.repository.save(scope, project(), { expectedRevision: null });
    const gate = deferred<void>();
    h.set.mockImplementationOnce(async (key, value) => { await gate.promise; h.values.set(key, value); });
    const count = h.set.mock.calls.length;
    const firstWrite = h.repository.save(scope, { ...project(), includeSourceAudio: true }, { expectedRevision: first.revision });
    await vi.waitFor(() => expect(h.set.mock.calls.length).toBe(count + 1));
    const lateWrite = createGeneratedVideoProjectRepository(h.options).save(scope, { ...project(), includeAudio: true }, { expectedRevision: first.revision });
    const rejected = expect(lateWrite).rejects.toMatchObject({ code: "conflict" });
    gate.resolve(); await firstWrite; await rejected;
    expect((await h.repository.load(scope))?.value.includeSourceAudio).toBe(true);
    expect((await h.repository.load(scope))?.value.includeAudio).toBe(false);
  });

  it("저장 대기 전 스냅샷을 만들고 커밋 전 취소에서는 이전 저장을 유지한다", async () => {
    const h = harness(); const first = await h.repository.save(scope, project(), { expectedRevision: null });
    const original = clip(); const edit = { ...original.edit }; const value = { ...project(), clips: [{ ...original, edit }] };
    const gate = deferred<void>(); const metadata = vi.fn(async () => { await gate.promise; return h.kv; });
    const repository = createGeneratedVideoProjectRepository({ ...h.options, acquireMetadata: metadata });
    const saving = repository.save(scope, value, { expectedRevision: first.revision }); edit.endSec = 2; gate.resolve();
    const next = await saving; expect((await h.repository.load(scope))?.value.clips[0]?.edit.endSec).toBe(4);
    const controller = new AbortController(); const before = h.values.get(current());
    h.set.mockImplementationOnce(async (key, serialized) => { h.values.set(key, serialized); controller.abort(); });
    await expect(h.repository.save(scope, project(), { expectedRevision: next.revision, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(h.values.get(current())).toBe(before);
  });

  it("알 수 없는 편집 필드·잘못된 숫자는 조용히 버리지 않고 거부하며 동등한 입력 토큰은 안정적이다", () => {
    const original = clip(); const value = { ...project(), clips: [{ ...original, edit: { ...original.edit, unrecognizedFutureControl: true } }] };
    expect(() => snapshotGeneratedVideoProject(value)).toThrow();
    expect(() => snapshotGeneratedVideoProject({ ...project(), sourceAudioVolumes: { clip: Number.NaN } })).toThrow();
    expect(generatedVideoProjectFingerprint({ ...project(), clips: [original] })).toBe(generatedVideoProjectFingerprint({ clips: [{ name: original.name, caption: original.caption, blob: original.blob, id: original.id, source: original.source, edit: { reverse: false, endSec: 4, startSec: 0, speed: 1, fadeOutSec: 0, fadeInSec: 0 } }], audioTracks: [], captions: [], includeSourceAudio: false, includeAudio: false, outputSettings: DEFAULT_GENERATED_VIDEO_OUTPUT }));
  });
});


describe("최종 영상 크기의 저장 호환성", () => {
  it("새 프로젝트 기본값과 설정만 바뀐 빈 프로젝트도 구분해 보존한다", () => {
    const empty = emptyGeneratedVideoProject();
    expect(empty.outputSettings).toEqual(DEFAULT_GENERATED_VIDEO_OUTPUT); expect(isEmptyGeneratedVideoProject(empty)).toBe(true);
    const portrait: GeneratedVideoProject = { ...empty, outputSettings: { mode: "preset", aspectRatio: "9:16", resolution: "1080p" } };
    expect(isEmptyGeneratedVideoProject(portrait)).toBe(false);
    expect(generatedVideoProjectFingerprint(portrait)).not.toBe(generatedVideoProjectFingerprint(empty));
    const { outputSettings: _output, ...omitted } = empty;
    expect(isEmptyGeneratedVideoProject(omitted)).toBe(true);
    expect(snapshotGeneratedVideoProject(omitted).outputSettings).toEqual(COMPATIBLE_GENERATED_VIDEO_OUTPUT);
    expect(generatedVideoProjectFingerprint(omitted)).toBe(generatedVideoProjectFingerprint({ ...omitted, outputSettings: COMPATIBLE_GENERATED_VIDEO_OUTPUT }));
  });

  it("여섯 출력 크기를 schema 2로 저장·복원해도 실제 원본과 CAS 해시는 한 개로 유지한다", async () => {
    const h = harness(); const original = clip(); const bytes = new Uint8Array(await original.blob.arrayBuffer());
    let revision: string | null = null; let hash: string | null = null;
    const settings: readonly GeneratedVideoOutputSettings[] = [
      { mode: "preset", aspectRatio: "16:9", resolution: "720p" }, { mode: "preset", aspectRatio: "9:16", resolution: "720p" }, { mode: "preset", aspectRatio: "1:1", resolution: "720p" },
      { mode: "preset", aspectRatio: "16:9", resolution: "1080p" }, { mode: "preset", aspectRatio: "9:16", resolution: "1080p" }, { mode: "preset", aspectRatio: "1:1", resolution: "1080p" },
    ];
    for (const outputSettings of settings) {
      const receipt = await h.repository.save(scope, { ...project(), clips: [original], outputSettings }, { expectedRevision: revision }); revision = receipt.revision;
      const raw = h.values.get(`revision:${generatedVideoProjectScopeKey(scope)}:${revision}`); if (!raw) throw new Error("저장 원문 누락");
      const record = parseStoredGeneratedVideoProject(JSON.parse(raw)); expect(record.schemaVersion).toBe(2); expect(record.outputSettings).toEqual(outputSettings);
      const assetHash = record.clips[0]?.asset.hash; if (!assetHash) throw new Error("CAS 해시 누락");
      hash ??= assetHash; expect(assetHash).toBe(hash);
      const restored = await createGeneratedVideoProjectRepository(h.options).load(scope); expect(restored?.value.outputSettings).toEqual(outputSettings);
      const blob = restored?.value.clips[0]?.blob; if (!blob) throw new Error("복원 원본 누락");
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes); expect(await h.cas.list()).toHaveLength(1);
    }
  });

  it("schema 1은 832×480으로 복원하고 읽기만으로 저장 원문을 이관하거나 바꾸지 않는다", async () => {
    const h = harness(); const receipt = await h.repository.save(scope, project(), { expectedRevision: null });
    const key = `revision:${generatedVideoProjectScopeKey(scope)}:${receipt.revision}`;
    const raw = h.values.get(key); if (!raw) throw new Error("저장 fixture 누락");
    const { outputSettings: _output, schemaVersion: _schema, ...fields } = parseStoredGeneratedVideoProject(JSON.parse(raw));
    const legacyRaw = JSON.stringify({ ...fields, schemaVersion: 1 }); h.values.set(key, legacyRaw);
    const before = new Map(h.values); const loaded = await createGeneratedVideoProjectRepository(h.options).load(scope);
    expect(loaded?.value.outputSettings).toEqual(COMPATIBLE_GENERATED_VIDEO_OUTPUT); expect(h.values).toEqual(before);
    if (!loaded) throw new Error("이전 프로젝트 복원 누락");
    const next = await h.repository.save(scope, loaded.value, { expectedRevision: receipt.revision });
    const nextRaw = h.values.get(`revision:${generatedVideoProjectScopeKey(scope)}:${next.revision}`); if (!nextRaw) throw new Error("새 저장 누락");
    expect(parseStoredGeneratedVideoProject(JSON.parse(nextRaw))).toMatchObject({ schemaVersion: 2, outputSettings: { mode: "compatibility" } });
    expect(h.values.get(key)).toBe(legacyRaw);
  });

  it("schema 2의 누락·미지원 출력 값과 미래 버전은 기본 크기로 성공시키지 않는다", async () => {
    const h = harness(); const receipt = await h.repository.save(scope, project(), { expectedRevision: null });
    const key = `revision:${generatedVideoProjectScopeKey(scope)}:${receipt.revision}`; const raw = h.values.get(key); if (!raw) throw new Error("저장 fixture 누락");
    const record = parseStoredGeneratedVideoProject(JSON.parse(raw)); const { outputSettings: _output, ...missing } = record;
    const invalids = [missing, { ...record, outputSettings: { mode: "preset", aspectRatio: "1:1", resolution: "4k" } }, { ...record, schemaVersion: 3 }];
    for (const invalid of invalids) {
      h.values.set(key, JSON.stringify(invalid)); const before = new Map(h.values);
      await expect(createGeneratedVideoProjectRepository(h.options).load(scope)).rejects.toMatchObject({ code: "corrupt" });
      await expect(h.repository.save(scope, project(), { expectedRevision: receipt.revision })).rejects.toMatchObject({ code: "corrupt" });
      expect(h.values).toEqual(before); expect(await h.cas.list()).toHaveLength(1);
    }
  });
});
