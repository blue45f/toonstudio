import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { POTTERY_WHEEL } from "../contracts/studio-bg3d-attributed-props";
import { buildStudioAssetRightsManifest } from "../assets/asset-rights-manifest";
import { projectStudioAssetRightsUsages } from "../assets/asset-rights-projection";
import { makeStudioBg3dLtLayerElement, resolveVerifiedBg3dCc0Rights, resolveVerifiedBg3dSceneRights } from "../contracts/studio-bg3d-lt-layer-element";
import { evaluateStudioBg3dAssetReview } from "./studio-bg3d-asset-review";
import { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS } from "./studio-bg3d-asset-review-receipts";
import { buildStudioBg3dAssetRightsView } from "./studio-bg3d-asset-rights-view";
import { STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES } from "./studio-bg3d-bundled-environment-library";
import { getStudioBg3dEnvironmentAssetByHash, resolveStudioBg3dCc0CounterpartEnvironment } from "./studio-bg3d-environment-catalog";
import { potteryWheel, stagePotteryWheel } from "./studio-bg3d-pottery-wheel";
import { buildStudioStageMcpRightsBomManifest } from "./studio-stage-continuity";
import { resolveStagePackSelection, STUDIO_STAGE_CATALOG_PROPS } from "./studio-stage-mcp-asset-packs";

const { id, sha256, byteSize, provenance } = POTTERY_WHEEL;
const { attribution, license, sourceUrl, licenseUrl } = provenance;
const rights = { status: "licensed", attributionRequired: true, commercialUse: true, licenseName: license, attribution };
const attachment = { id: "wheel", hash: sha256, byteSize, source: "bundled", rights };
const scene = { attachments: [attachment], nodes: [{ kind: "model", attachmentId: attachment.id }] };

describe("도예 물레의 보정본과 출처", () => {
  it("실제 GLB·검수 보고서와 카탈로그 두 곳이 같은 파일을 가리킨다", async () => {
    const asset = new URL(`../../../../public${potteryWheel.url}`, import.meta.url);
    const bytes = await readFile(asset);
    expect(bytes.byteLength).toBe(byteSize);
    expect("sha256:" + createHash("sha256").update(bytes).digest("hex")).toBe(sha256);
    const header = bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString("utf8");
    for (const text of [provenance.author, license, licenseUrl, sourceUrl]) expect(header).toContain(text);
    const receipt = STUDIO_BG3D_ASSET_REVIEW_RECEIPTS.find(row => row.assetId === id);
    const report = await readFile(new URL("pottery-wheel.json", asset));
    expect(receipt?.reportSha256).toBe("sha256:" + createHash("sha256").update(report).digest("hex"));
    expect(evaluateStudioBg3dAssetReview(potteryWheel, [receipt]).status).toBe("checks-recorded");
    const { checks } = JSON.parse(report.toString("utf8"));
    expect(checks.Blender.sha256).toBe(stagePotteryWheel.sha256);
    for (const profile of ["mobile-hero", "desktop-hero"]) {
      expect(checks["glbforge " + profile]).toMatchObject({
        passed: true, score: 100, fileBytes: byteSize, triangles: stagePotteryWheel.triangles,
        topology: { nonManifoldEdges: 0, boundaryEdges: 0, degenerateTriangles: 0 },
      });
    }
    expect(stagePotteryWheel.triangles).toBeLessThanOrEqual(150_000);
    expect(getStudioBg3dEnvironmentAssetByHash(sha256)).toBe(potteryWheel);
    expect(resolveStudioBg3dCc0CounterpartEnvironment(id)).toBeNull();
    expect(STUDIO_STAGE_CATALOG_PROPS.filter(item => item.id === id)).toEqual([stagePotteryWheel]);
    expect(resolveStagePackSelection(stagePotteryWheel)).toBe(stagePotteryWheel);
    expect(stagePotteryWheel.assetUrl).toBe(potteryWheel.url);
  });

  it("보관함, 스테이지 명세와 원고에 저작자와 라이선스를 유지한다", () => {
    const entry = STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES.find(item => item.id === id);
    if (!entry) throw new Error("물레가 라이브러리에 없습니다.");
    expect(entry.canUse).toBe(true);
    expect(buildStudioBg3dAssetRightsView(entry, { provenanceOf: () => provenance })).toMatchObject({
      author: "blue45f", provider: "VARCO 3D", licenseName: license, attribution: "required", attributionText: attribution,
    });
    expect(buildStudioStageMcpRightsBomManifest([id, stagePotteryWheel]).records).toMatchObject([{
      assetId: id, providerId: "varco-3d", sourceTaskId: provenance.providerTaskId, licenseTier: license,
      attribution, sourceUrl, licenseUrl,
    }]);
    expect(resolveVerifiedBg3dSceneRights(scene)).toMatchObject({
      assetId: id, assetVersion: sha256, licenseId: "cc-by-4.0", licenseUrl,
      attributionRequired: true, attributionText: attribution, commercialUse: "allowed",
    });
    expect(resolveVerifiedBg3dCc0Rights(scene)).toBeNull();
  });

  it("분리한 작화 레이어의 권리 명세에 실제 저작자와 AI 사용을 기록한다", () => {
    const geometry = { x: 0, y: 0, width: 640, height: 360, rotation: 0, flipped: false, flippedY: false, skewX: 0, skewY: 0 };
    const base = { id: "image", type: "image" as const, src: "data:image/png;base64,iVBORw0KGgo=", ...geometry };
    const color = makeStudioBg3dLtLayerElement(base, { role: "color", pngDataUrl: base.src },
      "color", "wheel", "group", "separated", geometry, "main-line", scene, "색상", true);
    expect(color).toMatchObject({ communityAssetCredit: {
      authorName: "blue45f", containsAi: true, licenseId: "cc-by-4.0", licenseUrl, attributionText: attribution,
    } });
    const usages = projectStudioAssetRightsUsages([{ id: "page", elements: [color] }]);
    expect(usages[0]).toMatchObject({ attributionRequired: true, attributionText: attribution, licenseUrl });
    const manifest = buildStudioAssetRightsManifest({ workId: "wheel", usages, attestation: {
      status: "confirmed", reviewedAt: "2026-12-26T00:00:00.000Z", reviewer: "검증용 원고",
    } });
    expect(manifest.diagnostics).toEqual([]);
    expect(manifest.readyForPublishPreflight).toBe(true);
  });

  it("파일이나 표기가 다르거나 CC0으로 바꿔 쓴 원고는 승인하지 않는다", () => {
    for (const changed of [
      { hash: "sha256:" + "1".repeat(64) }, { byteSize: byteSize - 1 }, { source: "upload" },
      { rights: { ...rights, attribution: "" } }, { rights: { ...rights, commercialUse: false } },
      { rights: { ...rights, attributionRequired: false } },
      { source: "local-library", rights: { ...rights, status: "public-domain", licenseName: "CC0", attributionRequired: false } },
    ]) expect(resolveVerifiedBg3dSceneRights({ ...scene, attachments: [{ ...attachment, ...changed }] })).toBeNull();
    expect(resolveVerifiedBg3dSceneRights({ ...scene, marketplaceProvenance: { license: "cc0-1.0" } })).toBeNull();
    expect(resolveVerifiedBg3dSceneRights(scene, { hasVrmScene: true })).toBeNull();
  });
});
