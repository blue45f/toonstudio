// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../../wasm64/core-runtime/studio-opfs-filesystem";
import { createEmptyPlotrDocument, createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { decodeStoryOriginalRaster } from "./story-source-archive";
import { createStoryImageTrashRepository } from "./story-image-trash-storage";
import { restoreStoryImageAsCopy, STORY_IMAGE_TRASH_RETENTION_MS, storyImageChangesBeforeDiscard, storyImageTrashScopeKey } from "./story-image-trash";

const NativeTextEncoder = globalThis.TextEncoder;
beforeEach(() => {
  // jsdom의 Uint8Array와 Node TextEncoder의 반환 realm을 실제 브라우저처럼 맞춘다.
  vi.stubGlobal("TextEncoder", class {
    readonly encoding = "utf-8";
    encode(input = "") { return Uint8Array.from(new NativeTextEncoder().encode(input)); }
    encodeInto(input: string, destination: Uint8Array) { return new NativeTextEncoder().encodeInto(input, destination); }
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9kAAAAASUVORK5CYII=";
const OTHER = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const scope = { ownerId: "owner", projectId: "project" };
const created = "2026-12-09T00:00:00.000Z";
function image(dataUrl = PNG): StoryCutImage { return { dataUrl, width: 1, height: 1, model: "model-original", provider: "provider-original", prompt: "사용자의 원래 생성 프롬프트", inputFingerprint: "original-fingerprint", createdAtIso: created }; }
function document(): PlotrDocumentState {
  const value = createPlotrDocumentFromTemplate(scope.projectId, "rofan"); const cut = value.cuts[0]; const asset = value.assets[0];
  if (!cut || !asset) throw new Error("원본 fixture 누락");
  return { ...value, updatedAtIso: created, assets: [{ ...asset, generatedImage: image(), referenceImageDataUrl: PNG }],
    cuts: [{ ...cut, generatedImage: image(), sourceImages: [image()], referencedAssetIds: [asset.id], blocking3d: { actors: [{ id: "actor-a", labelKo: "원래 배우", x: 1, z: 2 }, { id: "actor-b", labelKo: "원래 배우2", x: 3, z: 4 }], cameraAzimuthDeg: 123, cameraElevationDeg: 40, focalLengthMm: 85 } }] };
}
function empty() { return createEmptyPlotrDocument(scope.projectId); }
function key(selected = scope) { return `current:${storyImageTrashScopeKey(selected)}`; }
function harness() {
  const values = new Map<string, string>();
  const get = vi.fn(async (name: string) => values.get(name) ?? null);
  const set = vi.fn(async (name: string, raw: string) => { values.set(name, raw); });
  const kv = { get, set, delete: async (name: string) => { values.delete(name); } };
  const fs = createStudioOpfsMemoryFileSystem(); const cas = createStudioOpfsAssetStore({ fs }); let clock = Date.parse(created);
  const decode = vi.fn(async () => ({ width: 1, height: 1 }));
  const options = { acquireMetadata: async () => kv, acquireAssets: async () => cas, decode, now: () => clock };
  return { values, get, set, kv, fs, cas, decode, options, repository: createStoryImageTrashRepository(options), setTime: (value: number) => { clock = value; } };
}
async function firstEntry(h: ReturnType<typeof harness>) {
  const saved = await h.repository.archiveBeforeChange(scope, document(), empty()); const entry = saved.entries.find((entry) => entry.kind === "cut" && entry.slot === "generated");
  if (!entry) throw new Error("보관 이미지 누락"); return entry;
}

describe("생성 원본의 30일 CAS 보관", () => {
  it("일반 편집은 대상이 없고 교체·삭제·sourceImages 제거를 정확히 찾는다", () => {
    const before = document(); const cut = before.cuts[0]; if (!cut) throw new Error("컷 누락");
    expect(storyImageChangesBeforeDiscard(before, { ...before, title: "글만 수정", cuts: [{ ...cut, actionSummary: "구도 수정" }] })).toEqual([]);
    const replacement = { ...before, cuts: [{ ...cut, generatedImage: image(OTHER) }] };
    expect(storyImageChangesBeforeDiscard(before, replacement).map((change) => change.slot)).toEqual(["generated"]);
    expect(storyImageChangesBeforeDiscard(before, empty())).toHaveLength(4);
    expect(storyImageChangesBeforeDiscard(before, { ...before, cuts: [{ ...cut, generatedImage: image(OTHER), sourceImages: [] }] })).toHaveLength(2);
  });

  it("원본·sourceImages·소재·화풍의 같은 바이트는 CAS 한 개로 재사용하고 모든 원고 정보를 재접속 복원한다", async () => {
    const h = harness(); const before = { ...document(), artStyle: { ...document().artStyle, referenceImages: [PNG] } };
    const saved = await h.repository.archiveBeforeChange(scope, before, empty()); const entry = saved.entries.find((item) => item.kind === "cut" && item.slot === "generated");
    if (!entry) throw new Error("보관 원본 누락");
    expect(saved.entries).toHaveLength(4);
    expect((await h.cas.list()).filter((item) => item.mime === "image/png")).toHaveLength(1);
    expect([...h.values.values()].join("")).not.toContain("data:image"); expect([...h.values.values()].join("")).not.toContain("base64");
    const jsonAsset = (await h.cas.list()).find((item) => item.mime === "application/json"); if (!jsonAsset) throw new Error("원고 원본 누락");
    const raw = await h.cas.get(jsonAsset.hash, { verify: true }); if (!raw) throw new Error("원고 해독 실패");
    expect(new TextDecoder().decode(raw)).not.toContain("data:image"); expect(new TextDecoder().decode(raw)).toContain("$storyImage");
    await h.cas.sweep({ graceMs: 0 });
    const recovered = await createStoryImageTrashRepository(h.options).recover(scope, entry.id);
    expect(recovered.document).toEqual(before); expect(recovered.image).toEqual(image());
    expect(decodeStoryOriginalRaster(recovered.raster.dataUrl).bytes).toEqual(decodeStoryOriginalRaster(PNG).bytes);
  });

  it("같은 원고의 중복 완료·재시도는 기록을 늘리거나 만료 시각을 연장하지 않는다", async () => {
    const h = harness(); const saved = await h.repository.archiveBeforeChange(scope, document(), empty());
    h.setTime(Date.parse(created) + 1234);
    const retry = await h.repository.archiveBeforeChange(scope, document(), empty());
    expect(retry.entries).toEqual(saved.entries); expect((await h.cas.list()).filter((item) => item.mime === "image/png")).toHaveLength(1);
  });

  it("소유자·프로젝트 튜플을 분리하고 다른 scope의 원장 주입은 덮어쓰지 않는다", async () => {
    const h = harness(); const entry = await firstEntry(h); const other = { ownerId: "other", projectId: scope.projectId };
    expect((await h.repository.list(other)).entries).toEqual([]);
    await expect(h.repository.recover(other, entry.id)).rejects.toThrow();
    expect(storyImageTrashScopeKey({ ownerId: "a:b", projectId: "c" })).not.toBe(storyImageTrashScopeKey({ ownerId: "a", projectId: "b:c" }));
    const raw = h.values.get(key()); if (!raw) throw new Error("원장 누락"); h.values.set(key(other), raw); h.set.mockClear();
    await expect(h.repository.list(other)).rejects.toThrow(/기존 원고/u); expect(h.set).not.toHaveBeenCalled(); expect(h.values.get(key(other))).toBe(raw);
  });

  it("CAS와 SQLite quota 실패에서 기존 포인터·원본을 보존하고 성공한 재시도로만 새 기록을 보관한다", async () => {
    const h = harness(); const entry = await firstEntry(h); const saved = h.values.get(key());
    const before = document(); const cut = before.cuts[0]; if (!cut) throw new Error("컷 누락"); const changed = { ...before, cuts: [{ ...cut, generatedImage: image(OTHER) }] };
    vi.spyOn(h.cas, "put").mockRejectedValueOnce(new DOMException("CAS quota original", "QuotaExceededError"));
    await expect(h.repository.archiveBeforeChange(scope, changed, empty())).rejects.toMatchObject({ message: "CAS quota original" });
    expect(h.values.get(key())).toBe(saved); expect((await h.repository.recover(scope, entry.id)).image).toEqual(image());
    h.set.mockImplementationOnce(async () => { throw new DOMException("SQLite quota original", "QuotaExceededError"); });
    await expect(h.repository.archiveBeforeChange(scope, changed, empty())).rejects.toMatchObject({ message: "SQLite quota original" });
    expect(h.values.get(key())).toBe(saved); expect((await h.repository.recover(scope, entry.id)).image).toEqual(image());
    expect((await h.repository.archiveBeforeChange(scope, changed, empty())).entries.length).toBeGreaterThan(4);
  });

  it("포인터 쓰기 뒤 응답만 실패하면 정확한 재읽기로 이미 보관된 원본을 인정한다", async () => {
    const h = harness(); const normal = h.set.getMockImplementation(); if (!normal) throw new Error("fixture 누락");
    h.set.mockImplementation(async (name, raw) => { await normal(name, raw); if (name.startsWith("current:")) throw new Error("reply lost after commit"); });
    expect((await h.repository.archiveBeforeChange(scope, document(), empty())).entries).toHaveLength(4);
    expect((await h.repository.list(scope)).entries).toHaveLength(4);
  });

  it("손상 원장이나 누락 CAS는 원문을 보존하며 빈 목록·복원 성공으로 바꾸지 않는다", async () => {
    const h = harness(); h.values.set(key(), '{broken'); h.set.mockClear();
    await expect(h.repository.archiveBeforeChange(scope, document(), empty())).rejects.toThrow(); expect(h.values.get(key())).toBe('{broken'); expect(h.set).not.toHaveBeenCalled();
    h.values.delete(key()); const entry = await firstEntry(h); const raw = h.values.get(key()); await h.cas.delete(entry.imageHash);
    await expect(h.repository.recover(scope, entry.id)).rejects.toThrow(/없거나 손상/u); expect(h.values.get(key())).toBe(raw);
  });

  it("CAS 쓰기 중 취소는 원고 변경 허가나 새 포인터를 남기지 않으며 같은 원본으로 재시도할 수 있다", async () => {
    const h = harness(); const controller = new AbortController(); const originalPut = h.cas.put.bind(h.cas);
    vi.spyOn(h.cas, "put").mockImplementationOnce(async (data, options) => { const result = await originalPut(data, options); controller.abort(); return result; });
    await expect(h.repository.archiveBeforeChange(scope, document(), empty(), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(h.values.get(key())).toBeUndefined(); expect((await h.repository.archiveBeforeChange(scope, document(), empty())).entries).toHaveLength(4);
  });

  it("30일 경계부터 복원하지 않고 만료된 소유 참조만 해제하여 다른 원고의 같은 hash를 지킨다", async () => {
    const h = harness(); const entry = await firstEntry(h); await h.cas.setOwnerRefs("another-live-document", [entry.imageHash]);
    h.setTime(Date.parse(created) + STORY_IMAGE_TRASH_RETENTION_MS - 1);
    expect((await h.repository.recover(scope, entry.id)).image).toEqual(image());
    h.setTime(Date.parse(created) + STORY_IMAGE_TRASH_RETENTION_MS);
    await expect(h.repository.recover(scope, entry.id)).rejects.toThrow(/30일/u);
    const listed = await h.repository.list(scope); expect(listed.entries).toEqual([]); expect(listed.expiredCount).toBe(4);
    await h.cas.sweep({ graceMs: 0 }); expect(await h.cas.get(entry.imageHash, { verify: true })).toBeTruthy();
  });

  it("미만료 200개 상한에서는 기존 항목을 조용히 퇴출하지 않는다", async () => {
    const h = harness(); const prior = await firstEntry(h); const raw = h.values.get(key()); const base = document(); const cut = base.cuts[0]; if (!cut) throw new Error("컷 누락");
    const many = { ...base, assets: [], cuts: Array.from({ length: 201 }, (_, index) => ({ ...cut, id: `panel-${index}`, orderIndex: index, sourceImages: undefined })) };
    await expect(h.repository.archiveBeforeChange(scope, many, empty())).rejects.toThrow(/200개/u);
    expect(h.values.get(key())).toBe(raw); expect((await h.repository.recover(scope, prior.id)).image).toEqual(image());
  });

  it("선택 원본의 실제 치수가 다르면 보관을 승인하지 않는다", async () => {
    const h = harness(); h.decode.mockResolvedValue({ width: 2, height: 1 });
    await expect(h.repository.archiveBeforeChange(scope, document(), empty())).rejects.toThrow(); expect(h.values.get(key())).toBeUndefined();
  });

  it("새 컷 복원은 대사·3D·생성 정보를 보존하고 현재 컷·수정된 소재를 덮지 않는다", async () => {
    const h = harness(); const entry = await firstEntry(h); const restored = await h.repository.recover(scope, entry.id); const base = document();
    const originalAsset = base.assets[0]; if (!originalAsset) throw new Error("소재 누락");
    const current = { ...base, title: "현재 원고", assets: [{ ...originalAsset, visualNote: "현재 수정" }] }; let counter = 0;
    const next = restoreStoryImageAsCopy(current, restored, () => `recovered-${++counter}`);
    expect(next.title).toBe(current.title); expect(next.cuts[0]).toEqual(current.cuts[0]); expect(next.assets[0]).toEqual(current.assets[0]);
    const copy = next.cuts.at(-1); expect(copy?.generatedImage).toEqual(restored.image); expect(copy?.dialogues).toEqual(base.cuts[0]?.dialogues); expect(copy?.blocking3d).toEqual(base.cuts[0]?.blocking3d);
    expect(copy?.referencedAssetIds[0]).not.toBe(originalAsset.id); expect(next.assets.at(-1)?.visualNote).toBe(originalAsset.visualNote);
    expect(() => restoreStoryImageAsCopy({ ...current, projectId: "another" }, restored)).toThrow();
  });
  it("직접 첨부 참조와 이전 외형 참조 교체를 잡고 생성 메타데이터를 발명하지 않는다", async () => {
    const h = harness(); const base = document(); const asset = base.assets[0]; if (!asset) throw new Error("소재 누락");
    const oldAsset = { ...asset, generatedImage: undefined, referenceImageDataUrl: PNG, originalVisualSnapshot: { visualNote: "이전 옷 메모", costumeOrMaterial: "이전 의상", referenceImageDataUrl: OTHER, savedAtIso: created } };
    const original = { ...base, cuts: [], assets: [oldAsset] };
    const changed = { ...original, assets: [{ ...oldAsset, referenceImageDataUrl: OTHER, originalVisualSnapshot: undefined }] };
    expect(storyImageChangesBeforeDiscard(original, changed).map((item) => item.slot)).toEqual(["reference", "asset-original"]);
    const saved = await h.repository.archiveBeforeChange(scope, original, changed);
    expect(saved.entries).toHaveLength(2); expect(saved.entries.every((item) => item.model === undefined)).toBe(true);
    const previous = saved.entries.find((item) => item.slot === "asset-original"); if (!previous) throw new Error("이전 참조 누락");
    const recovered = await h.repository.recover(scope, previous.id); expect(recovered.image).toBeNull(); expect(recovered.raster).toEqual({ dataUrl: OTHER, width: 1, height: 1 });
    expect(recovered.document).toEqual(original);
    const restored = restoreStoryImageAsCopy(changed, recovered, () => "restored-raw-reference");
    expect(restored.assets[0]).toEqual(changed.assets[0]); expect(restored.assets.at(-1)?.generatedImage).toBeUndefined();
    expect(restored.assets.at(-1)?.referenceImageDataUrl).toBe(OTHER); expect(restored.assets.at(-1)?.visualNote).toBe("이전 옷 메모");
    expect(restored.assets.at(-1)?.costumeOrMaterial).toBe("이전 의상");
  });

  it("head 쓰기 후 손상 바이트를 따로 보존하고 검증된 이전 head로 되돌린다", async () => {
    const h = harness(); const entry = await firstEntry(h); const previousHead = h.values.get(key());
    const normal = h.set.getMockImplementation(); if (!normal) throw new Error("fixture 누락"); let failHead = true;
    h.set.mockImplementation(async (name, raw) => {
      if (name === key() && failHead) { failHead = false; h.values.set(name, "corrupt-head-original-bytes"); return; }
      await normal(name, raw);
    });
    const before = document(); const cut = before.cuts[0]; if (!cut) throw new Error("컷 누락");
    await expect(h.repository.archiveBeforeChange(scope, { ...before, cuts: [{ ...cut, generatedImage: image(OTHER) }] }, empty())).rejects.toThrow(/이전 저장 지점을 복구/u);
    expect(h.values.get(key())).toBe(previousHead);
    const rejected = [...h.values.entries()].find(([name]) => name.startsWith("rejected-head:"));
    expect(rejected?.[1]).toContain("corrupt-head-original-bytes"); expect(rejected?.[1]).toContain("previousHead");
    expect((await h.repository.recover(scope, entry.id)).image).toEqual(image());
  });

  it("쓰기 중 다른 탭의 유효한 head를 발견하면 이전 값으로 덮어쓰지 않는다", async () => {
    const h = harness(); await firstEntry(h); const previousHead = h.values.get(key());
    const previousLedger = [...h.values.entries()].find(([name]) => name.startsWith("revision:"));
    if (!previousHead || !previousLedger) throw new Error("이전 원장 누락");
    const otherHead = previousHead.replace(/"revision":"[^"]+"/u, '"revision":"other-tab"');
    h.values.set(`revision:${storyImageTrashScopeKey(scope)}:other-tab`, previousLedger[1].replace(/"revision":"[^"]+"/u, '"revision":"other-tab"'));
    const normal = h.set.getMockImplementation(); if (!normal) throw new Error("fixture 누락");
    h.set.mockImplementation(async (name, raw) => { if (name === key()) { h.values.set(name, otherHead); return; } await normal(name, raw); });
    await expect(h.repository.archiveBeforeChange(scope, document(), empty())).rejects.toThrow(/다른 탭의 저장 지점/u);
    expect(h.values.get(key())).toBe(otherHead); expect((await h.repository.list(scope)).entries).toHaveLength(4);
  });

  it("만료 후 참조 정리 실패를 알리고 다음 목록 읽기에서 실제로 재시도한다", async () => {
    const h = harness(); await firstEntry(h); h.setTime(Date.parse(created) + STORY_IMAGE_TRASH_RETENTION_MS);
    const normal = h.cas.setOwnerRefs.bind(h.cas); let failCleanup = true;
    vi.spyOn(h.cas, "setOwnerRefs").mockImplementation(async (owner, hashes) => { if (!hashes.length && failCleanup) { failCleanup = false; throw new Error("cleanup write failed"); } return normal(owner, hashes); });
    const first = await h.repository.list(scope); expect(first.entries).toEqual([]); expect(first.cleanupPending).toBe(true);
    expect((await h.cas.ownerRefs(`studio-story-image-trash:${storyImageTrashScopeKey(scope)}`)).length).toBeGreaterThan(0);
    const retry = await h.repository.list(scope); expect(retry.cleanupPending).toBe(false);
    expect(await h.cas.ownerRefs(`studio-story-image-trash:${storyImageTrashScopeKey(scope)}`)).toEqual([]);
  });

});
