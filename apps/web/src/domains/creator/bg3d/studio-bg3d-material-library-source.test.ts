import { afterEach, describe, expect, it, vi } from "vitest";
import * as models from "./bg3d-model-library";
import * as authorities from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { createPersonalMaterialFixture } from "./studio-bg3d-material-library.test-fixture";
import { saveStudioBg3dPersonalMaterialSource } from "./studio-bg3d-material-library-source";
import { fingerprintStudioBg3dModelSourceRestriction, inheritStudioBg3dModelSourceRestriction, readStudioBg3dEffectiveModelSourceRestriction,
  type StudioBg3dModelSourceRestrictionV1 } from "./studio-bg3d-model-source-restriction";
import { disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";

const disposals: (() => Promise<void>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const dispose of disposals.splice(0).reverse()) await dispose(); disposeSceneGlbFixtures(); });
async function fixture() {
  const f = await createPersonalMaterialFixture(); disposals.push(f.dispose);
  vi.spyOn(authorities, "getStudioBg3dLibrariesAuthority").mockReturnValue(f.authority);
  const restriction: StudioBg3dModelSourceRestrictionV1 = { version: 1, modelFileExport: "service-only",
    origin: { kind: "bundle-pack", recordId: "bundle-source", sha256: f.record.contentHash }, parent: null };
  const source: models.Bg3dVerifiedStoredRecord = { ...f.record, id: "bundle-source", sourceRestriction: restriction };
  const copied: models.Bg3dVerifiedStoredRecord = { ...f.record, sourceRestriction: inheritStudioBg3dModelSourceRestriction(source) };
  const disposition: models.Bg3dModelAtomicImportDispositionV12 = { ...f.disposition, records: [copied] };
  const snapshot = vi.spyOn(models, "readStudioBg3dModelSourceSnapshotV12").mockResolvedValue({ record: source, sourceKind: "bundle-pack", manifestRevision: null, catalogIdentity: "catalog" });
  const importer = vi.spyOn(models, "importVerifiedBg3dModelsAtomicallyWithDispositionV12").mockResolvedValue(disposition);
  const compensate = vi.spyOn(models, "compensateImportedBg3dModelsIfCreationMatchesV12").mockResolvedValue(true);
  return { ...f, source, copied, restriction, disposition, snapshot, importer, compensate };
}

describe("개인 재질 원본의 기존 sourceReceipt 경로", () => {
  it("이미 모델 보관함에 있는 원본은 재수입하거나 출처를 바꾸지 않고 저장한다", async () => {
    const f = await fixture();
    await saveStudioBg3dPersonalMaterialSource(f.repository, { owner: "user:one", name: "현재 모델 재질", record: f.record, definition: f.definition }, {});
    expect(f.importer).not.toHaveBeenCalled(); expect(f.snapshot).not.toHaveBeenCalled();
    expect((await f.repository.list("user:one"))[0]?.source.restriction).toEqual(f.record.sourceRestriction);
  });
  it("배포 원본은 실제 source ID·hash·제한 fingerprint를 기존 importer에 전달하고 서비스 전용 제한을 보존한다", async () => {
    const f = await fixture(), saved = await f.save();
    const save = vi.spyOn(f.repository, "save").mockResolvedValue(saved);
    await saveStudioBg3dPersonalMaterialSource(f.repository, { owner: "user:one", name: "배포 재질", record: f.source, definition: f.definition }, { profile: "desktop" });
    const input = f.importer.mock.calls[0]?.[0][0];
    expect(input).toMatchObject({ rights: f.source.rights, expectedSha256: f.source.contentHash,
      sourceReceipt: { sourceRecordId: f.source.id, sourceContentHash: f.source.contentHash,
        sourceRestrictionFingerprint: fingerprintStudioBg3dModelSourceRestriction(f.restriction) } });
    expect(input).not.toHaveProperty("ingress");
    expect(save.mock.calls[0]?.[0].record.sourceRestriction).toEqual(inheritStudioBg3dModelSourceRestriction(f.source));
    expect(f.compensate).not.toHaveBeenCalled();
  });
  it("같은 파일이라도 snapshot 권리가 바뀌면 importer 이전에 중단한다", async () => {
    const f = await fixture(); f.snapshot.mockResolvedValue({ record: { ...f.source, rights: { status: "owned", commercialUse: true, attributionRequired: false } },
      sourceKind: "bundle-pack", manifestRevision: null, catalogIdentity: "new" });
    await expect(saveStudioBg3dPersonalMaterialSource(f.repository, { owner: "user:one", name: "바뀐 원본", record: f.source, definition: f.definition }, {})).rejects.toThrow(/현재 출처/);
    expect(f.importer).not.toHaveBeenCalled(); expect(await f.repository.list("user:one")).toEqual([]);
  });
  it("복사 후 제한 검증 또는 개인 재질 저장이 실패해도 다른 장면이 채택할 수 있는 원본은 삭제하지 않는다", async () => {
    const f = await fixture();
    f.importer.mockResolvedValue({ ...f.disposition, records: [{ ...f.copied, sourceRestriction: readStudioBg3dEffectiveModelSourceRestriction(f.record) }] });
    await expect(saveStudioBg3dPersonalMaterialSource(f.repository, { owner: "user:one", name: "상승 거부", record: f.source, definition: f.definition }, {})).rejects.toThrow(/원본은 모델 보관함에 보존/);
    expect(f.compensate).not.toHaveBeenCalled(); expect(await f.repository.list("user:one")).toEqual([]);
    f.importer.mockResolvedValue(f.disposition);
    vi.spyOn(f.repository, "save").mockRejectedValue(Error("쓰기 실패"));
    await expect(saveStudioBg3dPersonalMaterialSource(f.repository, { owner: "user:one", name: "저장 실패", record: f.source, definition: f.definition }, {})).rejects.toThrow(/원본은 모델 보관함에 보존/);
    expect(f.compensate).not.toHaveBeenCalled();
  });
});
