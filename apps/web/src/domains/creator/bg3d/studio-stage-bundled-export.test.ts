import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ATTRIBUTED_STAGE_MODELS } from "../contracts/studio-bg3d-attributed-props";
import { getStoredBg3dModelByHashV12 } from "./bg3d-model-library";
import { bundledEnvironmentImportMetadata } from "./studio-bg3d-bundled-environment-library";
import { getStudioBg3dEnvironmentAsset, STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import {
  assertStudioBg3dModelExportReceiptCurrent,
  assertStudioBg3dModelFileExportAllowed,
  resolveStudioBg3dModelExportProvenance,
} from "./studio-bg3d-model-export-provenance";

function publishedAsset(id: string) {
  const asset = getStudioBg3dEnvironmentAsset(id);
  if (!asset) throw new Error(`배포 목록에서 모델을 찾을 수 없습니다. ${id}`);
  return asset;
}

describe("3D 장면의 배포 모델을 편집 가능한 원고로 내보내기", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("배포 출처와 원본이 다른 모델에 상업 이용 여부만으로 재배포 권한을 붙이지 않는다", () => {
    const asset = publishedAsset("pottery-mentor");
    for (const candidate of [
      { ...asset, id: "unregistered" },
      { ...asset, byteSize: asset.byteSize + 1 },
      { ...asset, sha256: `sha256:${"0".repeat(64)}` as const },
      { ...asset, provenance: { ...asset.provenance } },
    ]) {
      expect(bundledEnvironmentImportMetadata(candidate).ingress).toBeUndefined();
    }
    const permittedIds = new Set(ATTRIBUTED_STAGE_MODELS.map(model => model.id));
    const others = STUDIO_BG3D_ENVIRONMENT_ASSETS.filter(item => !permittedIds.has(item.id));
    expect(others.length).toBeGreaterThan(0);
    for (const item of others) expect(bundledEnvironmentImportMetadata(item).ingress).toBeUndefined();
  });

  it.each(ATTRIBUTED_STAGE_MODELS)("$id 원본과 출처를 검증하고 저장 직전까지 대조한다", async model => {
    const asset = publishedAsset(model.id);
    const source = await readFile(new URL("../../../../public" + asset.url, import.meta.url));
    vi.stubGlobal("fetch", async (url: string) => {
      expect(new URL(url, "https://example.org").pathname).toBe(asset.url);
      return new Response(Uint8Array.from(source), { headers: { "Content-Type": "model/gltf-binary" } });
    });
    const options = { executionBackend: "direct" } as const;
    const record = await getStoredBg3dModelByHashV12(model.sha256, options);
    if (!record) throw new Error("원고에 연결할 배포 모델이 없어요.");
    expect(record.rights).toMatchObject({
      status: "licensed", licenseName: "CC BY 4.0", attributionRequired: true, attribution: model.provenance.attribution,
    });
    const receipt = await resolveStudioBg3dModelExportProvenance(record, options);
    assertStudioBg3dModelFileExportAllowed(receipt);
    expect(receipt.sourceRestriction.origin).toEqual({ kind: "studio-generated", recordId: model.id, sha256: model.sha256 });
    await assertStudioBg3dModelExportReceiptCurrent(receipt);
  }, 30_000);
});
