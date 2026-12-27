import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { decodePng } from "image-js";
import { Box3, Mesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  ARCHIVE_WINDOW, CERAMIC_MARKET, PHOTO_STOREFRONT, HANOK_TEAHOUSE, OBSERVATORY_KEY, PETAL_CUP, FOLDING_CAMERA,
  MAGNOLIA_VASE, LEATHER_SATCHEL, WORKSHOP_STOOL, findAttributedStageModel,
} from "../contracts/studio-bg3d-attributed-props";
import { evaluateStudioBg3dAssetReview } from "./studio-bg3d-asset-review";
import { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS } from "./studio-bg3d-asset-review-receipts";
import { getStudioBg3dEnvironmentAssetByHash, resolveStudioBg3dCc0CounterpartEnvironment } from "./studio-bg3d-environment-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { STAGE_BACKDROPS, STAGE_SCENERY_ASSETS } from "./studio-stage-scenery";
import { STAGE_TABLE_PROPS } from "./studio-stage-table-props";
import { WORKSHOP_BACKDROP, WORKSHOP_SEAT } from "./studio-stage-workshop";

const read = (url: string) => readFile(new URL("../../../../public" + url, import.meta.url));
const hash = (bytes: Uint8Array) => "sha256:" + createHash("sha256").update(bytes).digest("hex");
const originals = [
  { model: ARCHIVE_WINDOW, triangles: 31872, thumbnail: "sha256:a63011498045d92ba064e2982ad11f21759b6f83edc8a58aa608edf5eb8807e8" },
  { model: CERAMIC_MARKET, triangles: 30682, thumbnail: "sha256:783c96be66288e7e652ac503aabca0fb42c4041d97c74a6320658f92664cb05f" },
  { model: PHOTO_STOREFRONT, triangles: 21696, thumbnail: "sha256:adec1967433db26c783f40d1b94f13b72483fc8da3d8e000b1f1afee24829aa2" },
  { model: HANOK_TEAHOUSE, triangles: 31406, thumbnail: "sha256:c25f90669d34475a41c73fb25497b52d2671983eb77c26e8c77aedc6dfa21f4f" },
];

const ornaments = [
  { model: OBSERVATORY_KEY, triangles: 24804, thumbnail: "sha256:72cd321af5323bc8c025e54b36bb4aa61c287110ee632f618dc538d85a5a168b" },
  { model: PETAL_CUP, triangles: 24056, thumbnail: "sha256:e30b0ec3daf7d76a349d326d9eddfc1f7f4c197f6cb9c4e83181a57e6d22b266" },
  { model: FOLDING_CAMERA, triangles: 27760, thumbnail: "sha256:15bf8d59d716813828fed6e0fdd0d64eb825db60cf3f6bac4e7c5860ff1dd2b5" },
  { model: MAGNOLIA_VASE, triangles: 30256, thumbnail: "sha256:609bd4745df98d09e1e6af1843ae60bf8a1b48845cffbf6fc4451edc7a426a86" },
  { model: LEATHER_SATCHEL, triangles: 27840, thumbnail: "sha256:35e14ebcb13115442701d8652b696af2c58fdadb0cfaf23951608c2da0626555" },
];
const furniture = [
  { model: WORKSHOP_STOOL, triangles: 26840, thumbnail: "sha256:d008cac87f141ab862932e23a02a4b7d254279abb1382255aeeb4809f98c9136" },
];

describe("직접 제작한 실측 배경과 가구, 탁상 소품", () => {
  it("공방을 포함한 배경만 교체 목록에 한 번씩 등록한다", () => {
    expect(STAGE_BACKDROPS.map(item => item.asset)).toEqual([WORKSHOP_BACKDROP.asset, ...STAGE_SCENERY_ASSETS]);
    expect(STAGE_TABLE_PROPS.map(item => item.entry.id).sort()).toEqual(ornaments.map(item => item.model.id).sort());
    expect(STAGE_SCENERY_ASSETS.map(item => item.id).sort()).toEqual(originals.map(item => item.model.id).sort());
  });

  it.each([...originals, ...ornaments, ...furniture])("$model.id의 참조 시안과 직접 제작한 원본, 배포 파일을 구분한다", async ({ model, triangles, thumbnail }) => {
    const { id, title, sha256, byteSize, provenance } = model;
    const asset = STAGE_SCENERY_ASSETS.find(item => item.id === id)
      ?? [WORKSHOP_SEAT, ...STAGE_TABLE_PROPS].find(item => item.entry.id === id)?.asset;
    const entry = findStudioStageActorCatalogEntry(id);
    const receipt = STUDIO_BG3D_ASSET_REVIEW_RECEIPTS.find(item => item.assetId === id);
    if (!asset || !entry || !receipt) throw new Error(id + " 등록 또는 검수 기록 누락");
    const bytes = await read(asset.url);
    expect(bytes.length).toBe(byteSize);
    expect(hash(bytes)).toBe(sha256);
    expect(findAttributedStageModel(sha256)).toBe(model);
    expect(getStudioBg3dEnvironmentAssetByHash(sha256)).toBe(asset);
    expect(resolveStudioBg3dCc0CounterpartEnvironment(id)).toBeNull();
    expect(asset).toMatchObject({ sha256, byteSize, provenance, normalization: "authored-metres", kind: "prop" });
    expect(entry).toMatchObject({
      assetUrl: asset.url, thumbnailUrl: asset.thumbnailUrl, sha256: sha256.slice(7), byteLength: byteSize,
      labelEn: title, attribution: provenance.attribution, rightsLicenseTier: "CC BY 4.0",
      sourceUrl: provenance.sourceUrl, licenseUrl: provenance.licenseUrl,
      kind: "stage-prop", furnitureHeightMeters: asset.bounds[1], defaultHeightMeters: null,
    });
    expect(provenance).toMatchObject({
      origin: "original-procedural-with-cc-by-reference", generator: "toonstudio-procedural",
      author: "blue45f", provider: "VARCO 3D", license: "CC BY 4.0", attributionRequired: true, commercialUse: true,
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/", externalResources: 0,
    });
    const header = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
    for (const text of [title, provenance.author, provenance.provider, provenance.sourceUrl, provenance.license,
      provenance.licenseUrl, model.changesEn]) expect(header.asset.copyright).toContain(text);
    expect(provenance.attribution).toContain("시안 참고");
    expect(provenance.sourceGlbSha256).not.toBe(sha256);
    for (const item of [...header.images, ...header.buffers]) expect(item.uri).toBeUndefined();
    const cover = await read(asset.thumbnailUrl);
    expect(hash(cover)).toBe(thumbnail);
    expect(decodePng(cover)).toMatchObject({ width: 800, height: 510 });

    const reportUrl = asset.url.replace(/\.glb$/u, ".json");
    const report = await read(reportUrl);
    expect(receipt).toMatchObject({ sha256, reportRef: "apps/web/public" + reportUrl, reportSha256: hash(report) });
    expect(evaluateStudioBg3dAssetReview(asset, [receipt]).status).toBe("checks-recorded");
    expect(canSelectStudioStageCatalogEntry(entry)).toBe(true);
    const clean = { errors: 0, warnings: 0 };
    const passed = {
      passed: true, score: 100, fileBytes: byteSize, triangles, drawCalls: 1,
      topology: { boundaryEdges: 0, nonManifoldEdges: 0, degenerateTriangles: 0 },
    };
    expect(JSON.parse(report.toString("utf8"))).toMatchObject({
      title, checkedAt: receipt.checkedAt, creator: provenance.author, platform: provenance.provider,
      assetPage: provenance.sourceUrl, license: provenance.license, licenseUrl: provenance.licenseUrl,
      source: { sha256: provenance.sourceGlbSha256 }, asset: { id, sha256, bytes: byteSize, bounds: asset.bounds },
      checks: {
        Blender: { source: "decoded-meshopt", triangles, hash: entry.sha256, groundMeters: 0, openEdges: 0, nonManifoldEdges: 0, direction: 0, degenerate: 0 },
        "glTF Validator": { file: clean, decoded: clean },
        "glbforge mobile-hero": passed, "glbforge desktop-hero": passed,
      },
    });

    const { root } = await loadStageMesh(asset.url);
    const meshes: Mesh[] = [];
    root.traverse(child => { if (child instanceof Mesh) meshes.push(child); });
    expect(meshes).toHaveLength(1);
    const geometry = meshes[0].geometry;
    expect(geometry.getIndex()?.count).toBe(3 * triangles);
    for (const name of ["normal", "uv", "color"]) {
      expect(geometry.getAttribute(name).count).toBe(geometry.getAttribute("position").count);
    }
    const box = new Box3().setFromObject(root, true);
    expect(box.min.y).toBeCloseTo(0, 5);
    box.getSize(new Vector3()).toArray().forEach((length, i) => expect(length).toBeCloseTo(asset.bounds[i], 5));
  });
});
