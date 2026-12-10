import { afterEach, describe, expect, it, vi } from "vitest";
import { compensateImportedBg3dModelsIfCreationMatchesV12, deleteStoredBg3dModelV12, getStoredBg3dModelV12, parseV12ModelManifest } from "./bg3d-model-library";
import { STUDIO_BG3D_LIBRARIES_SQLITE_NAMESPACE } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { createPersonalMaterialFixture } from "./studio-bg3d-material-library.test-fixture";
import { MATERIAL_TEST_PNG } from "./studio-bg3d-material-editing.test-fixture";
import * as images from "./studio-bg3d-material-images";
import { disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { parseStudioBg3dMaterialLibraryManifest, readStudioBg3dPersonalMaterial, serializeStudioBg3dMaterialLibraryManifest,
  STUDIO_BG3D_MATERIAL_LIBRARY_MAX_BYTES } from "./studio-bg3d-material-library-schema";

const disposals: (() => Promise<void>)[] = [];
async function fixture() { const value = await createPersonalMaterialFixture(); disposals.push(value.dispose); return value; }
afterEach(async () => { vi.restoreAllMocks(); for (const dispose of disposals.splice(0).reverse()) await dispose(); disposeSceneGlbFixtures(); });
const materialsOwner = `${STUDIO_BG3D_LIBRARIES_SQLITE_NAMESPACE}:materials`;
const modelsOwner = `${STUDIO_BG3D_LIBRARIES_SQLITE_NAMESPACE}:models`;

describe("개인 재질의 SQLite 정본과 원본 CAS 보존", () => {
  it("다시 만든 repository에서도 실제 재질·UV·원본 권리를 읽고 현재 계정만 목록과 원본을 볼 수 있다", async () => {
    const f = await fixture(), saved = await f.save();
    expect(await f.createRepository().list("user:one")).toEqual([saved]);
    expect(await f.repository.list("user:two")).toEqual([]);
    await expect(f.repository.withSource("user:two", saved.id, async () => undefined)).rejects.toThrow(/계정/);
    await f.repository.withSource("user:one", saved.id, async ({ entry, record }) => {
      expect(entry.definition).toEqual(f.definition); expect(record.rights).toEqual(f.record.rights);
      expect(record.sourceRestriction).toEqual(f.record.sourceRestriction);
      expect(new Uint8Array(await record.blob.arrayBuffer())).toEqual(new Uint8Array(await f.record.blob.arrayBuffer()));
    });
    expect(await f.assets.ownerRefs(materialsOwner)).toEqual([f.record.contentHash]);
    expect(await f.assets.ownerRefs(modelsOwner)).toEqual([f.record.contentHash]);
  });
  it("모델 삭제와 import compensation을 차단하고, 마지막 개인 재질을 제거해도 다른 owner와 원본 모델을 보존한다", async () => {
    const f = await fixture(), saved = await f.save(), second = await f.save("user:two", "별도 계정 재질");
    const before = await f.authority.readManifest("models");
    await expect(deleteStoredBg3dModelV12(f.record.id, { authority: f.authority })).rejects.toThrow(/개인 재질함에서 먼저 제거/);
    expect(await compensateImportedBg3dModelsIfCreationMatchesV12(f.disposition, { authority: f.authority })).toBe(false);
    expect(await f.authority.readManifest("models")).toBe(before);
    await f.assets.setOwnerRefs("scene:other", [f.record.contentHash]);
    await f.repository.remove("user:one", saved.id);
    expect(await f.assets.ownerRefs(materialsOwner)).toEqual([f.record.contentHash]);
    await f.repository.remove("user:two", second.id);
    expect(await f.assets.ownerRefs(materialsOwner)).toEqual([]);
    expect(await f.assets.ownerRefs(modelsOwner)).toEqual([f.record.contentHash]);
    expect(await f.assets.ownerRefs("scene:other")).toEqual([f.record.contentHash]);
    expect(parseV12ModelManifest(await f.authority.readManifest("models")).records).toHaveLength(1);
    await deleteStoredBg3dModelV12(f.record.id, { authority: f.authority });
    expect(parseV12ModelManifest(await f.authority.readManifest("models")).records).toHaveLength(0);
    expect((await f.assets.list()).map(value => value.hash)).toContain(f.record.contentHash);
  });
  it("서로 다른 계정에서 같은 bytes를 참조해도 이름 변경·제거가 다른 계정의 항목을 바꾸지 않는다", async () => {
    const f = await fixture(), first = await f.save(), second = await f.save("user:two"); f.advance();
    await expect(f.repository.rename("user:two", first.id, "다른 계정")).rejects.toThrow(/계정/);
    await expect(f.repository.remove("user:two", first.id)).rejects.toThrow(/계정/);
    await f.repository.rename("user:one", first.id, "새 재질 이름");
    expect((await f.repository.list("user:one"))[0]).toMatchObject({ name: "새 재질 이름", updatedAt: first.updatedAt + 1 });
    expect(await f.repository.list("user:two")).toEqual([second]);
  });
  it("보호된 원본 읽기 callback이 이미 게시한 장면 명령을 뒤늦은 취소 오류로 뒤집지 않는다", async () => {
    const f = await fixture(), saved = await f.save(), controller = new AbortController();
    const applied = await f.repository.withSource("user:one", saved.id, async () => { controller.abort(); return "게시 완료"; }, { signal: controller.signal });
    expect(applied).toBe("게시 완료");
    await expect(f.repository.withSource("user:one", saved.id, async () => "늦은 적용", { signal: controller.signal })).rejects.toThrow();
  });
  it("원본이 먼저 지워지면 save가 실패하고, 먼저 저장한 재질이 있으면 뒤의 삭제가 실패한다", async () => {
    const f = await fixture();
    await deleteStoredBg3dModelV12(f.record.id, { authority: f.authority });
    const before = await f.authority.readManifest("materials");
    await expect(f.save()).rejects.toThrow(/원본.*먼저 저장/);
    expect(await f.authority.readManifest("materials")).toBe(before);
    expect(await f.assets.ownerRefs(materialsOwner)).toEqual([]);
    const next = await fixture();
    const saving = next.save(), deleting = deleteStoredBg3dModelV12(next.record.id, { authority: next.authority });
    const results = await Promise.allSettled([saving, deleting]);
    expect(results[0]?.status).toBe("fulfilled"); expect(results[1]?.status).toBe("rejected");
    expect(await next.repository.list("user:one")).toHaveLength(1);
  });
  it("캐시의 권리·출처가 달라지거나 작업 소유자가 사라지면 manifest와 CAS owner를 쓰지 않는다", async () => {
    const f = await fixture(), before = await f.authority.readManifest("models");
    await expect(f.repository.save({ owner: "user:one", name: "권리 충돌", definition: f.definition,
      record: { ...f.record, rights: { status: "owned", commercialUse: true, attributionRequired: false } } })).rejects.toThrow(/권리/);
    const controller = new AbortController(); controller.abort();
    await expect(f.repository.save({ owner: "user:one", name: "취소", definition: f.definition, record: f.record }, { signal: controller.signal })).rejects.toThrow();
    let checks = 0;
    await expect(f.repository.save({ owner: "user:one", name: "세션 종료", definition: f.definition, record: f.record },
      { assertCurrent() { if (++checks > 2) throw Error("세션 종료"); } })).rejects.toThrow(/세션 종료/);
    expect(await f.authority.readManifest("models")).toBe(before);
    expect(await f.repository.list("user:one")).toEqual([]); expect(await f.assets.ownerRefs(materialsOwner)).toEqual([]);
  });
  it("SQLite commit 실패는 새 CAS owner를 보상하고 기존 재질과 다른 owner를 보존한다", async () => {
    const f = await fixture(), first = await f.save();
    const before = await f.authority.readManifest("materials");
    vi.spyOn(f.database, "kvSet").mockRejectedValueOnce(Error("쓰기 실패"));
    await expect(f.repository.rename("user:one", first.id, "실패 이름")).rejects.toThrow();
    expect(await f.authority.readManifest("materials")).toBe(before);
    expect(await f.assets.ownerRefs(materialsOwner)).toEqual([f.record.contentHash]);
    expect(await f.assets.ownerRefs(modelsOwner)).toEqual([f.record.contentHash]);
  });
  it("사용자 이미지 해독 실패를 영구 저장 이전에 표시하고 원본과 owner를 그대로 보존한다", async () => {
    const f = await fixture(), before = await f.authority.readManifest("models");
    vi.spyOn(images, "loadStudioBg3dMaterialImages").mockRejectedValueOnce(Error("재질 이미지 해독 실패"));
    await expect(f.repository.save({ owner: "user:one", name: "손상 이미지", record: f.record,
      definition: { ...f.definition, image: MATERIAL_TEST_PNG } })).rejects.toThrow(/해독 실패/);
    expect(await f.authority.readManifest("models")).toBe(before); expect(await f.repository.list("user:one")).toEqual([]);
    expect(await f.assets.ownerRefs(materialsOwner)).toEqual([]); expect(await f.assets.ownerRefs(modelsOwner)).toEqual([f.record.contentHash]);
  });
  it("알 수 없는 키·다른 원본 hash·중복 식별자·초과 크기를 strict codec에서 거부한다", async () => {
    const f = await fixture(), entry = await f.save();
    for (const invalid of [{ ...entry, surprise: true }, { ...entry, owner: " " }, { ...entry, name: "x".repeat(81) },
      { ...entry, definition: { ...entry.definition, source: { ...entry.definition.source, attachmentHash: `sha256:${"f".repeat(64)}` } } },
      { ...entry, source: { ...entry.source, restriction: { version: 1, modelFileExport: "allowed" } } }])
      expect(() => readStudioBg3dPersonalMaterial(invalid)).toThrow();
    expect(() => serializeStudioBg3dMaterialLibraryManifest({ version: 1, revision: 1, entries: [entry, entry] })).toThrow();
    expect(() => parseStudioBg3dMaterialLibraryManifest(" ".repeat(STUDIO_BG3D_MATERIAL_LIBRARY_MAX_BYTES + 1))).toThrow();
    expect(await getStoredBg3dModelV12(f.record.id, { authority: f.authority })).not.toBeNull();
  });
});
