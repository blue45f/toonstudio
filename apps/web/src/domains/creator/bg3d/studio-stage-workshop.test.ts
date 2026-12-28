import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { decodePng } from "image-js";
import { Box3, Group, PerspectiveCamera, SkinnedMesh, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import {
  CERAMIC_SHELVES, GALLERY_CURATOR, POTTERY_MENTOR, STAR_ATLAS_KEEPER, findAttributedStageModel,
} from "../contracts/studio-bg3d-attributed-props";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { evaluateStudioBg3dAssetReview } from "./studio-bg3d-asset-review";
import { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS } from "./studio-bg3d-asset-review-receipts";
import { getStudioBg3dEnvironmentAssetByHash, resolveStudioBg3dCc0CounterpartEnvironment } from "./studio-bg3d-environment-catalog";
import { createStudioBg3dImportedInstances, faceImportedStagePair, planStudioBg3dImportPlacements, snapshotStudioBg3dImportPlacements } from "./studio-bg3d-import-placement";
import { createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import * as library from "./studio-bg3d-model-library-loader";
import { fitStudioStageInitialCamera, type StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { stageWorkshopActorForHash } from "./studio-stage-model-identity";
import { resolveStageHumanoidJointMap } from "./studio-stage-pose-presets";
import { CERAMIC_WORKSHOP, WORKSHOP_ASSETS, WORKSHOP_CAST, WORKSHOP_SCENE } from "./studio-stage-workshop";
import { stageWorkshopEyeOffset } from "./studio-stage-workshop-eyes";

const read = (url: string) => readFile(new URL("../../../../public" + url, import.meta.url));
const hash = (bytes: Uint8Array) => "sha256:" + createHash("sha256").update(bytes).digest("hex");
const originals = [POTTERY_MENTOR, GALLERY_CURATOR, STAR_ATLAS_KEEPER, CERAMIC_SHELVES];

describe("공방의 배포 원본과 검수 기록", () => {
  it.each(originals)("$id 파일, 두 카탈로그와 검수서가 같은 원본과 이용 조건을 가리킨다", async model => {
    const { id, title, sha256, byteSize, provenance } = model;
    const asset = WORKSHOP_ASSETS.find(item => item.id === id);
    const entry = findStudioStageActorCatalogEntry(id);
    const receipt = STUDIO_BG3D_ASSET_REVIEW_RECEIPTS.find(item => item.assetId === id);
    if (!asset || !entry || !receipt) throw new Error(id + " 등록 또는 검수 기록 누락");
    const actor = id !== CERAMIC_SHELVES.id;
    const bytes = await read(asset.url);
    expect(bytes.length).toBe(byteSize);
    expect(hash(bytes)).toBe(sha256);
    expect(findAttributedStageModel(sha256)).toBe(model);
    expect(getStudioBg3dEnvironmentAssetByHash(sha256)).toBe(asset);
    expect(resolveStudioBg3dCc0CounterpartEnvironment(id)).toBeNull();
    expect(asset).toMatchObject({ sha256, byteSize, provenance, normalization: "authored-metres", kind: actor ? "character" : "prop" });
    expect(entry).toMatchObject({
      assetUrl: asset.url, thumbnailUrl: asset.thumbnailUrl, sha256: sha256.slice(7), byteLength: byteSize,
      labelEn: title, attribution: provenance.attribution, rightsLicenseTier: "CC BY 4.0",
      ...(actor ? { kind: "rigged-character", defaultHeightMeters: asset.bounds[1] }
        : { kind: "stage-prop", furnitureHeightMeters: asset.bounds[1], defaultHeightMeters: null }),
    });
    expect(stageWorkshopActorForHash(sha256)).toBe(actor ? entry : undefined);
    expect(provenance).toMatchObject({
      author: "blue45f", provider: "VARCO 3D", license: "CC BY 4.0", attributionRequired: true, commercialUse: true,
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/", externalResources: 0,
    });
    const header = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
    for (const text of [title, provenance.author, provenance.provider, provenance.sourceUrl, provenance.license,
      provenance.licenseUrl, model.changesEn]) expect(header.asset.copyright).toContain(text);

    const reportUrl = asset.url.replace(/\.glb$/u, ".json");
    const report = await read(reportUrl);
    expect(receipt).toMatchObject({ sha256, reportRef: "apps/web/public" + reportUrl, reportSha256: hash(report) });
    expect(evaluateStudioBg3dAssetReview(asset, [receipt]).status).toBe("checks-recorded");
    expect(canSelectStudioStageCatalogEntry(entry)).toBe(true);
    const triangles = header.accessors[header.meshes[0].primitives[0].indices].count / 3;
    expect(triangles).toBe(id === POTTERY_MENTOR.id ? 49_976 : id === GALLERY_CURATOR.id ? 49_960 : 50_000);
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
        Blender: { connectedComponents: 1, hash: entry.sha256, joints: actor ? 53 : 0, groundMeters: 0, bounds: asset.bounds, openEdges: 0, nonManifoldEdges: 0 },
        "glTF Validator": { file: clean, decoded: clean },
        "glbforge mobile-hero": passed, "glbforge desktop-hero": passed,
      },
    });
  });

  it("인물 세 명, 선반, 대화 장면에 서로 다른 800×510 미리보기를 연결한다", async () => {
    // 같은 크기의 카드끼리 파일만 바뀌어도 잘못된 배역을 고를 수 있다.
    const thumbnails = new Map([
      [POTTERY_MENTOR.id, "8a2cbbadf992da19f94a1ee3fa3a865ca22d35bebeeab50b1e527312ef614dcb"],
      [GALLERY_CURATOR.id, "07c26198e5eaf6e1bf07c074f78505a7195d62837eecd2651e74cafc8bac0fcd"],
      [STAR_ATLAS_KEEPER.id, "8848b5da2c3b4db7b74b01656c6a43f8e37030643826b6883ee270b15a1443b3"],
      [CERAMIC_SHELVES.id, "92333ed5b2df480ccda00a36800d7691dc93fc0397a207abab1fd791d3c5f251"],
      ["workshop-greeting", "eb0da7764d4f0cc69d2e26cae954231960cd30ad11e69c754501f3019ab18542"],
    ]);
    const cards = [...WORKSHOP_CAST, CERAMIC_WORKSHOP, WORKSHOP_SCENE];
    expect([...WORKSHOP_CAST, CERAMIC_WORKSHOP].map(item => item.id)).toEqual(originals.map(item => item.id));
    for (const card of cards) {
      const id = "id" in card ? card.id : "workshop-greeting";
      const url = "/assets/3d/toonstudio-props/workshop/" + id + ".png";
      expect(card.thumbnailUrl).toBe(url);
      const bytes = await read(url);
      expect(decodePng(bytes)).toMatchObject({ width: 800, height: 510 });
      expect(hash(bytes), id).toBe("sha256:" + thumbnails.get(id));
    }
  });
});

// 양쪽 홍채 중심을 잰 높이(m)다. 키가 다른 배역에 같은 머리 비율을 적용하지 않는다.
const eyeHeight = new Map([[POTTERY_MENTOR.id, 1.579], [GALLERY_CURATOR.id, 1.728], [STAR_ATLAS_KEEPER.id, 1.625]]);

async function loadWorkshopModel(id: string) {
  const asset = WORKSHOP_ASSETS.find(item => item.id === id);
  if (!asset) throw new Error(id + " 공방 원본 누락");
  const { root } = await loadStageMesh(asset.url);
  const joints = collectStudioBg3dThreeJoints(root);
  const bounds = new Box3().setFromObject(root, true);
  const size = bounds.getSize(new Vector3()).toArray();
  for (const [axis, metres] of asset.bounds.entries()) expect(size[axis], id).toBeCloseTo(metres, 3);
  expect(bounds.min.y, id).toBeCloseTo(0, 3);
  const model = findAttributedStageModel(asset.sha256);
  if (!model) throw new Error(id + " 출처 누락");
  const record = {
    ...createStudioBg3dCacheTestRecord(id, asset.sha256), name: model.title, byteSize: model.byteSize,
    blob: new Blob([Uint8Array.from(await read(asset.url))], { type: "model/gltf-binary" }),
    rights: { status: "licensed", commercialUse: true, attributionRequired: true,
      licenseName: model.provenance.license, attribution: model.provenance.attribution },
  } as const;
  const body = root.getObjectByProperty("isSkinnedMesh", true);
  if (asset.kind === "prop") {
    expect(body).toBeUndefined();
    return { root, joints, record };
  }
  expect(joints).toHaveLength(53);
  expect(resolveStageHumanoidJointMap(joints).size).toBe(17);
  const head = joints.find(joint => joint.name === "Head");
  const offset = stageWorkshopEyeOffset(asset.sha256);
  const height = eyeHeight.get(id);
  if (!(body instanceof SkinnedMesh) || !head || !offset || !height) throw new Error(id + " 머리 관절 또는 눈높이 누락");
  const eye = offset.add(new Vector3(...head.restPosition));
  expect(eye.y, id).toBeCloseTo(height, 2);
  return { root, joints, record, body, head, eye };
}

function frameFor(camera: StudioStageInitialCamera, aspect: number) {
  const view = fitStudioStageInitialCamera(camera, aspect);
  if (!view) throw new Error("공방 대화 구도 누락");
  const lens = new PerspectiveCamera(view.fovDegrees, aspect, 0.01, 100);
  lens.position.fromArray(view.position);
  lens.lookAt(...view.target);
  lens.zoom = view.zoom ?? 1;
  lens.updateProjectionMatrix();
  lens.updateMatrixWorld(true);
  return lens;
}

describe("공방의 실제 미터 배치와 첫 구도", () => {
  it("대화 장면에 나오지 않는 기록관도 53관절과 고유 눈높이를 갖는다", async () => {
    await loadWorkshopModel(STAR_ATLAS_KEEPER.id);
  });

  it("선반 앞 두 인물의 발을 바닥에 놓고 가로·세로 화면에 전신을 담는다", async () => {
    const { models } = WORKSHOP_SCENE;
    expect(models.map(item => item.entry)).toEqual([CERAMIC_WORKSHOP, WORKSHOP_CAST[0], WORKSHOP_CAST[1]]);
    const cached = await Promise.all(models.map(({ entry }) => loadWorkshopModel(entry.id)));
    const add = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const request = vi.fn<typeof fetch>();
    const storage = vi.spyOn(library, "getStoredBg3dModelV12")
      .mockImplementation(async id => cached.find(item => item.record.id === id)?.record ?? null);
    try {
      expect(await importStageActors({ importMarketplaceModelFiles: add }, models, request)).toBe(true);
      expect(await importStageActors({
        importMarketplaceModelFiles: add,
        beginStageImport: () => ({ allowInitialCamera: false, signal: new AbortController().signal, isCurrent: () => true }),
      }, models, request)).toBe(true);
      expect(await importStageActors({ importMarketplaceModelFiles: add }, [models[0]], request)).toBe(true);
    } finally {
      storage.mockRestore();
    }
    expect(request).not.toHaveBeenCalled();
    expect(add).toHaveBeenCalledTimes(3);
    const [, , , mount, initial, camera] = add.mock.calls[0];
    const [files, , , , locked, preserved] = add.mock.calls[1];
    expect(preserved).toBeUndefined();
    expect(locked).toEqual(initial);
    if (!locked || !camera) throw new Error("공방 인물의 배치 또는 첫 구도 누락");
    const placements = planStudioBg3dImportPlacements(files, new Set<File>(),
      files.map(primary => ({ primary, primaryPath: primary.name, format: "glb" })), locked);
    expect(placements.map(item => item?.stageSceneId)).toEqual([WORKSHOP_SCENE.id, undefined, undefined]);
    const reversed = planStudioBg3dImportPlacements(files, new Set<File>(),
      [...files].reverse().map(primary => ({ primary, primaryPath: primary.name, format: "glb" })), locked);
    expect(reversed.map(item => item?.stageSceneId)).toEqual([undefined, undefined, WORKSHOP_SCENE.id]);
    expect(() => snapshotStudioBg3dImportPlacements([placements[0]], ["glb"])).toThrow();
    const shelfOnly = add.mock.calls[2][4]?.[0];
    expect(shelfOnly).toMatchObject({ classification: "prop" });
    expect(shelfOnly?.stageSceneId).toBeUndefined();
    expect(placements.map(item => item?.mutualGaze)).toEqual([undefined, true, true]);
    expect(() => snapshotStudioBg3dImportPlacements(placements.slice(0, 2), ["glb", "glb"])).toThrow();
    expect(() => snapshotStudioBg3dImportPlacements([
      { ...placements[0], mutualGaze: true }, placements[2],
    ], ["glb", "glb"])).toThrow();
    expect(placements.map(item => item?.classification)).toEqual(["prop", "character", "character"]);
    expect(placements.slice(1).map(item => item?.poseId)).toEqual(["dialogue-explain", "relaxed-stand"]);
    const placed = cached.map((item, index) =>
      createStudioBg3dImportedInstances(item.record.id, index, [1, 1, 1], item, mount, placements[index])[0]);
    expect(placed[0].stagePlacement).toEqual({
      sceneId: WORKSHOP_SCENE.id, ownerId: placed[0].id,
      position: placed[0].position, rotation: placed[0].rotation, scale: placed[0].scale,
    });
    expect(createStudioBg3dImportedInstances(cached[0].record.id, 3, [1, 1, 1], cached[0], mount, shelfOnly)[0].stagePlacement)
      .toBeUndefined();
    const scene = faceImportedStagePair(placed, new Map([[placed[1].id, cached[1]], [placed[2].id, cached[2]]]));
    expect(scene[0]).toBe(placed[0]);
    for (const i of [1, 2]) {
      expect(scene[i].pose).not.toEqual(placed[i].pose);
      expect(scene[i].position).toEqual(placed[i].position);
    }
    const lenses = [800 / 510, 9 / 16, 375 / 812].map(aspect => frameFor(camera, aspect));
    const boxes = scene.map((model, index) => {
      const { root, body, eye, head, record } = cached[index];
      const group = new Group().add(root);
      group.position.fromArray(model.position);
      group.rotation.set(...model.rotation);
      group.scale.fromArray(model.scale);
      createStudioBg3dThreePoseController(root).applyFromRestPose(model.pose);
      group.updateMatrixWorld(true);
      if (!body || !eye || !head) return new Box3().setFromObject(group, true);
      const { bones, boneInverses } = body.skeleton;
      const center = eye.applyMatrix4(bones[head.jointIndex].matrixWorld.clone().multiply(boneInverses[head.jointIndex]));
      const projected = lenses.map(() => new Box3());
      const bounds = new Box3(), vertex = new Vector3(), screen = new Vector3();
      const indices = body.geometry.getAttribute("skinIndex"), weights = body.geometry.getAttribute("skinWeight");
      const foot = bones.map(bone => /^(Left|Right)(Foot|ToeBase)$/u.exec(bone.name)?.[1]);
      let leftSole = Infinity, rightSole = Infinity;
      // 실제 스킨 정점을 한 번만 읽어 구도별로 투영한다. 회전한 경계 상자의 빈 모서리는 제외한다.
      for (let i = 0; i < indices.count; i++) {
        body.getVertexPosition(i, vertex).applyMatrix4(body.matrixWorld);
        bounds.expandByPoint(vertex);
        for (let k = 0; k < lenses.length; k++) projected[k].expandByPoint(screen.copy(vertex).project(lenses[k]));
        if (vertex.y > 0.1) continue;
        for (let slot = 0; slot < 4; slot++) {
          if (weights.getComponent(i, slot) < 0.5) continue;
          const side = foot[indices.getComponent(i, slot)];
          if (side === "Left") leftSole = Math.min(leftSole, vertex.y);
          if (side === "Right") rightSole = Math.min(rightSole, vertex.y);
        }
      }
      expect(Math.max(Math.abs(leftSole), Math.abs(rightSole)), record.id).toBeLessThan(0.015);
      for (const [k, lens] of lenses.entries()) {
        const { min, max } = projected[k];
        expect(Math.max(-min.x, -min.y, max.x, max.y), record.id + " " + lens.aspect).toBeLessThan(0.95);
        expect(min.z).toBeGreaterThan(-1);
        expect(max.z).toBeLessThan(1);
        const eyes = center.clone().project(lens);
        expect(eyes.y).toBeGreaterThan(0);
        expect(eyes.x * (index === 1 ? -1 : 1)).toBeGreaterThan(0.1);
      }
      return bounds;
    });
    const [shelves, left, right] = boxes;
    expect(shelves.min.y).toBeCloseTo(0, 3);
    for (const actor of [left, right]) {
      expect(Math.abs(actor.min.y)).toBeLessThan(0.01);
      expect(actor.min.z).toBeGreaterThan(shelves.max.z);
    }
    expect(left.max.x).toBeLessThan(right.min.x);
  });
});
