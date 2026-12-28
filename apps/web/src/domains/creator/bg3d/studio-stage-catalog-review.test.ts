import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { ATTRIBUTED_STAGE_MODELS } from "../contracts/studio-bg3d-attributed-props";
import { STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";
import { evaluateStudioBg3dAssetReview, isStudioBg3dAssetReviewReceipt } from "./studio-bg3d-asset-review";
import { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS } from "./studio-bg3d-asset-review-receipts";
import { STUDIO_BG3D_STAGE_VISUAL_REVIEW_RECEIPTS, STUDIO_BG3D_STAGE_VISUAL_OBSERVATIONS as observations } from "./studio-bg3d-stage-visual-review-receipts";
import { normalizeStudioBg3dGlbAttachment, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { importStageActors } from "./studio-stage-actor-spawner";
import { canSelectStudioStageCatalogEntry, STUDIO_STAGE_VISUAL_REVIEW_HOLDS } from "./studio-stage-catalog-review";
import {
  evaluateStudioStageMcpPackBudget,
  resolveGenreStarterBundleSpawnPlan,
  STUDIO_STAGE_GENRE_STARTER_BUNDLES,
  STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES,
  STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK,
  STUDIO_STAGE_TRIPO_SET_PACK,
} from "./studio-stage-mcp-asset-packs";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { STUDIO_STAGE_INSPECTED_SETS, STUDIO_STAGE_SET_REVIEW_RECEIPTS } from "./studio-stage-set-review-receipts";
import { planWebtoonStageScene, WEBTOON_STAGE_PROPS, WEBTOON_STAGE_SCENES, webtoonStageModel } from "./studio-stage-webtoon-scenes";

const blockedIds = ["tripo-stage-vip-hospital-ward", "tripo-stage-supreme-courtroom", "tripo-stage-kpop-dance-studio"];
const heldOrangerie = {
  desktop: {
    ...webtoonStageModel("orangerie", "desktop"), byteLength: 1741756, triangles: 26838,
    sha256: "b02b11fc7070ef7aff63984f1d04e594b8b5d942b31c7d194f6c01b0f2cd66e0",
  },
  mobile: {
    ...webtoonStageModel("orangerie", "mobile"), byteLength: 840564, triangles: 26838,
    sha256: "37c7a68cf98afae0c99375b65091067cc63920a6e729d74b378ac8c982777630",
  },
};
const orangerieEntries = Object.values(heldOrangerie);
const original = (id: string) => {
  const entry = STUDIO_STAGE_TRIPO_SET_PACK.find((item) => item.id === id);
  if (!entry) throw new Error(`복원용 원본 카탈로그가 필요합니다: ${id}`);
  return entry;
};

describe("Stage 배경의 파일별 시각 보류", () => {
  it("동일 SHA의 양쪽 렌더 관찰을 visual 실패만 기록하고 실제 보고서의 해당 모델과 연결한다", () => {
    const reportHash = "sha256:e208076f6523fa6588b2066736b8642d6178c61de8693690f653277147884f6a";
    expect(STUDIO_BG3D_STAGE_VISUAL_REVIEW_RECEIPTS.map((receipt) => receipt.assetId)).toEqual(blockedIds);
    for (const receipt of STUDIO_BG3D_STAGE_VISUAL_REVIEW_RECEIPTS) {
      expect(isStudioBg3dAssetReviewReceipt(receipt)).toBe(true);
      expect(receipt.reportSha256).toBe(reportHash);
      expect(receipt.reportRef).toMatch(/^extended-review\/provider-runtime21-review\.json#\/models\/\d+$/u);
      expect(receipt.checks).toEqual({ visual: "failed" });
      expect(STUDIO_BG3D_ASSET_REVIEW_RECEIPTS).toContain(receipt);
      const observation = observations.models.find((model) => model.assetId === receipt.assetId);
      expect(observation).toMatchObject({
        sha256: original(receipt.assetId).sha256, sourceBytesPreserved: true,
        runtimeTechnicalStatus: "rendered", wholeEditorAdmissionTested: false, artworkApproved: false,
      });
      expect(observation?.observedDefectKo.length).toBeGreaterThan(0);
      expect(observation?.views).toEqual(["front", "three-quarter", "back", "top"]);
    }
    expect(STUDIO_BG3D_ASSET_REVIEW_RECEIPTS.filter((receipt) => receipt.checks.topology === "failed")).toHaveLength(8);
    const passed = STUDIO_BG3D_ASSET_REVIEW_RECEIPTS.filter(receipt =>
      receipt.receiptId.startsWith("technical-") && Object.values(receipt.checks).every(result => result === "passed"));
    const expected = [...STUDIO_BG3D_REVIEWED_PROPS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE, ...ATTRIBUTED_STAGE_MODELS];
    expect(passed.map(({ assetId, sha256 }) => assetId + "/" + sha256).sort())
      .toEqual(expected.map(({ id, sha256 }) => id + "/" + sha256).sort());
  });

  it("보류된 원본의 저장 문서를 실제 parser와 hydration 경로로 복원하며 해시·배치·이름을 바꾸지 않는다", () => {
    const entries = [...blockedIds.map(original), ...orangerieEntries];
    const stored = entries.map((entry, index) => {
      const attachment = normalizeStudioBg3dGlbAttachment({
        id: `attachment-${index}`, name: `${entry.labelKo}.glb`, mime: "model/gltf-binary", byteSize: entry.byteLength,
        hash: `sha256:${entry.sha256}`, source: "local-library",
        rights: { status: "licensed", commercialUse: true, attributionRequired: false, licenseName: entry.rightsLicenseTier },
      });
      if (!attachment) throw new Error("저장 문서 첨부 메타데이터가 필요합니다.");
      return { attachment, storageId: `saved-${index}`, model: {
        id: `instance-${index}`, modelId: `saved-${index}`, name: `내가 바꾼 이름 ${index}`,
        position: [index * 5, 0, 2] as [number, number, number], rotation: [0, 0.5, 0] as [number, number, number],
        scale: [1.5, 1.5, 1.5] as [number, number, number],
      } };
    });
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: [], customModels: stored.map((item) => item.model),
      attachmentByStorageModelId: new Map(stored.map((item) => [item.storageId, item.attachment])),
    });
    const parsed = parseStudioBg3dSceneDocument(saved.serialized);
    if (!parsed) throw new Error("실제 문서 parser가 복원할 수 있어야 합니다.");
    const restored = hydrateStudioBg3dDocumentToRuntime({
      document: parsed, storageModelIdByAttachmentId: new Map(stored.map((item) => [item.attachment.id, item.storageId])),
    });
    expect(entries.every((entry) => !canSelectStudioStageCatalogEntry(entry))).toBe(true);
    expect(restored.ok).toBe(true);
    expect(restored.diagnostics).toEqual([]);
    expect(restored.counts.droppedCustomModels).toBe(0);
    expect(restored.customModels).toHaveLength(entries.length);
    restored.customModels.forEach((model, index) => expect(model).toMatchObject(stored[index].model));
    expect(parsed.attachments.map((attachment) => attachment.hash)).toEqual(entries.map((entry) => `sha256:${entry.sha256}`));
    expect(serializeStudioBg3dSceneDocument(parsed)).toBe(saved.serialized);
  });

  it("새 배경과 해당 장르 묶음만 제외하고 원본 ID·SHA·URL과 저장 모델의 해시 복원은 유지한다", () => {
    const replaced = ["tripo-stage-street-cafe", "tripo-stage-convenience-store"];
    const hidden = [...blockedIds, ...replaced];
    expect(STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK).toEqual(STUDIO_STAGE_TRIPO_SET_PACK.filter(entry => !hidden.includes(entry.id)));
    for (const id of replaced) {
      const entry = original(id);
      expect(canSelectStudioStageCatalogEntry(entry)).toBe(false);
      expect(canSelectStudioStageCatalogEntry({ id, sha256: "a".repeat(64) })).toBe(true);
      const contentHash = "sha256:" + entry.sha256;
      const resolve = createStageModelResolver({ modelLibrary: [{ id: "retained", contentHash }] });
      expect(resolve({ id, modelId: "retained" })).toMatchObject({ kind: "environment", contentHash });
    }
    for (const [index, id] of blockedIds.entries()) {
      const entry = original(id);
      const contentHash = `sha256:${entry.sha256}`;
      const storedId = `saved-${index}`;
      const resolve = createStageModelResolver({ modelLibrary: [{ id: storedId, contentHash }] });
      expect(resolve({ id: `instance-${index}`, modelId: storedId, name: "내가 바꾼 이름" })).toMatchObject({
        kind: "environment", contentHash, registeredProp: false,
      });
      expect(STUDIO_STAGE_TRIPO_SET_PACK.find((item) => item.sha256 === entry.sha256)).toBe(entry);
      expect(entry.assetUrl).toMatch(/^\/models\/tripo3d-mcp\/.*\.glb$/u);
      for (const bundle of STUDIO_STAGE_GENRE_STARTER_BUNDLES.filter((item) => item.assetIds.includes(id))) {
        expect(STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES).not.toContain(bundle);
        expect(resolveGenreStarterBundleSpawnPlan(bundle.id, [])).toEqual([]);
        expect(resolveGenreStarterBundleSpawnPlan(bundle.id, [id])).toEqual([]);
      }
    }
    expect(evaluateStudioStageMcpPackBudget(blockedIds).selectedCount).toBe(3);
    expect(resolveGenreStarterBundleSpawnPlan("hunter-dungeon-raid", []).map((entry) => entry.id)).toContain("tripo-stage-dungeon-boss-altar");
  });

  it("같은 이름의 새 해시나 다른 ID로 보류를 넓히지 않고 미검사로 남긴다", () => {
    const entry = original(blockedIds[0]);
    expect(canSelectStudioStageCatalogEntry(entry)).toBe(false);
    const changed = { ...entry, sha256: "a".repeat(64) };
    expect(canSelectStudioStageCatalogEntry(changed)).toBe(true);
    expect(canSelectStudioStageCatalogEntry({ ...entry, id: "different-source" })).toBe(true);
    expect(evaluateStudioBg3dAssetReview({ id: changed.id, sha256: `sha256:${changed.sha256}` }, STUDIO_BG3D_ASSET_REVIEW_RECEIPTS)).toMatchObject({
      status: "unreviewed", allowNewSelection: true, recordedChecks: [],
    });
  });

  it("배경 검수 기록은 해당 기기의 파일과 보고서 해시에만 연결하고 원고 속 원본을 배경으로 인식한다", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../../..");
    const digest = (bytes: Uint8Array) => "sha256:" + createHash("sha256").update(bytes).digest("hex");
    expect(STUDIO_STAGE_SET_REVIEW_RECEIPTS).toHaveLength(8);
    for (const { model, profile, sourceSha256 } of STUDIO_STAGE_INSPECTED_SETS) {
      const entry = webtoonStageModel(model, profile);
      const sha256 = digest(readFileSync(join(root, "apps/web/public", entry.assetUrl)));
      expect(sha256).toBe("sha256:" + entry.sha256);
      const matching = STUDIO_STAGE_SET_REVIEW_RECEIPTS.filter(item => item.sha256 === sha256 && item.assetId === entry.id);
      expect(matching).toHaveLength(1);
      const receipt = matching[0];
      expect(isStudioBg3dAssetReviewReceipt(receipt)).toBe(true);
      const report = readFileSync(join(root, receipt.reportRef));
      expect(digest(report)).toBe(receipt.reportSha256);
      expect(report.toString()).toContain(entry.sha256);
      expect(evaluateStudioBg3dAssetReview({ id: entry.id, sha256 }, STUDIO_BG3D_ASSET_REVIEW_RECEIPTS))
        .toMatchObject({ allowNewSelection: true, status: "checks-recorded", recordedChecks: ["integrity", "structure", "runtime", "render", "visual"] });
      const contentHash = "sha256:" + sourceSha256;
      expect(sha256).not.toBe(contentHash);
      const resolve = createStageModelResolver({ modelLibrary: [{ id: "library", contentHash }] });
      expect(resolve({ id: "scene", modelId: "library", name: "원고에서 바꾼 이름" })).toMatchObject({ kind: "environment", contentHash });
    }
  });

  it("오랑주리 두 원본은 실제 Three 관찰로 보류하되 새 해시·다른 ID와 원본 조회를 보존한다", () => {
    expect(STUDIO_STAGE_VISUAL_REVIEW_HOLDS).toHaveLength(2);
    expect(WEBTOON_STAGE_PROPS).toContain("orangerie");
    expect(WEBTOON_STAGE_SCENES.find((scene) => scene.id === "rose-hall")?.members.some((member) => member.model === "orangerie")).toBe(true);
    for (const [index, entry] of orangerieEntries.entries()) {
      expect(STUDIO_STAGE_VISUAL_REVIEW_HOLDS[index]).toMatchObject({
        id: entry.id, sha256: entry.sha256, disposition: "hold-new-selection",
        reportRef: `three-runtime-probe/orangerie-runtime-review.json#/records/${index}`,
        reportSha256: "sha256:eeb64eb5a909848e47bef208fb79c5eca6a360ed64452bfeaf8a5df2c02e9a55",
      });
      expect(canSelectStudioStageCatalogEntry(entry)).toBe(false);
      expect(entry.assetUrl).toBe(`/assets/3d/webtoon-scenes/orangerie-${index === 0 ? "desktop" : "mobile"}.glb`);
      const contentHash = `sha256:${entry.sha256}`;
      const resolver = createStageModelResolver({ modelLibrary: [{ id: "saved-orangerie", contentHash }] });
      expect(resolver({ id: "saved-instance", modelId: "saved-orangerie", name: "내가 저장한 창벽" }))
        .toMatchObject({ kind: "environment", contentHash, registeredProp: false });
      const changed = { ...entry, sha256: "a".repeat(64) };
      expect(canSelectStudioStageCatalogEntry(changed)).toBe(true);
      expect(canSelectStudioStageCatalogEntry({ ...entry, id: "different-source" })).toBe(true);
      expect(evaluateStudioBg3dAssetReview({ id: changed.id, sha256: `sha256:${changed.sha256}` }, STUDIO_BG3D_ASSET_REVIEW_RECEIPTS))
        .toMatchObject({ status: "unreviewed", recordedChecks: [] });
    }
    expect(canSelectStudioStageCatalogEntry(webtoonStageModel("station", "desktop"))).toBe(true);
    expect(canSelectStudioStageCatalogEntry(webtoonStageModel("station", "mobile"))).toBe(true);
  });

  it("카드 밖 직접 배치나 혼합 배치도 보류 파일이면 다운로드·가져오기 세션 전에 거부한다", async () => {
    const beginStageImport = vi.fn(() => null);
    const importMarketplaceModelFiles = vi.fn(async () => true);
    const fetchAsset = vi.fn<typeof fetch>();
    for (const entry of [...blockedIds.map(original), ...orangerieEntries]) {
      for (const actors of [[{ entry }], [{ entry: original("tripo-stage-classroom-kit") }, { entry }]]) {
        expect(await importStageActors({ beginStageImport, importMarketplaceModelFiles }, actors, fetchAsset)).toBe(false);
      }
    }
    const scene = WEBTOON_STAGE_SCENES.find((item) => item.id === "rose-hall");
    if (!scene) throw new Error("원본 온실 장면 정의를 보존해야 합니다.");
    for (const profile of ["desktop", "mobile"] as const) {
      for (const includeCast of [false, true]) {
        const current = planWebtoonStageScene(scene, profile, includeCast);
        expect(current.every(({ entry }) => canSelectStudioStageCatalogEntry(entry))).toBe(true);
        const plan = current.map(member => member.entry.id === heldOrangerie[profile].id
          ? { ...member, entry: heldOrangerie[profile] } : member);
        expect(plan.some(({ entry }) => entry.id === "webtoon-orangerie")).toBe(true);
        expect(await importStageActors({ beginStageImport, importMarketplaceModelFiles }, plan, fetchAsset)).toBe(false);
      }
    }
    expect(fetchAsset).not.toHaveBeenCalled();
    expect(beginStageImport).not.toHaveBeenCalled();
    expect(importMarketplaceModelFiles).not.toHaveBeenCalled();
  });
});
