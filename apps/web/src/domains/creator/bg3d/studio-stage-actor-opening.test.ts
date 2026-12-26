import { readFileSync } from "node:fs";
import { Box3, Group, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { computeAutoFitScale, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import {
  createStudioBg3dImportedInstances, planStudioBg3dImportPlacements, studioBg3dPlacementIngress,
} from "./studio-bg3d-import-placement";
import { fitStudioStageInitialCamera, type StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { STUDIO_STAGE_VRM_CHARACTER_CATALOG } from "./studio-stage-actor-catalog";
import { importStageActors, prepareStageModelFilesWithVrmSupport, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

const fetchAsset: typeof fetch = async input => {
  const path = new URL(String(input), "https://toonstudio.test").pathname;
  return new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + path, import.meta.url))));
};

function stage(allowInitialCamera: boolean) {
  const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
  const host = {
    importMarketplaceModelFiles: importer,
    beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera }),
  };
  return { host, importer };
}

describe("빈 장면에 놓은 첫 배역의 구도", () => {
  const entry = webtoonStageModel("eunha", "mobile");
  it.each([entry, STUDIO_STAGE_VRM_CHARACTER_CATALOG[0]])("$id 파일을 받기 전 허용한 단독 배역만 구도를 요청한다", async actor => {
    for (const allowed of [true, false]) {
      const { host, importer } = stage(allowed);
      expect(await importStageActors(host, [{ entry: actor }], fetchAsset)).toBe(true);
      const [files, rights, , , requests, camera] = importer.mock.calls[0];
      expect(camera).toBeUndefined();
      expect(rights?.licenseName).toBe(actor.rightsLicenseTier);
      const prepared = await prepareStageModelFilesWithVrmSupport(files);
      const primary = prepared.files[0];
      const [placement] = planStudioBg3dImportPlacements(prepared.files, prepared.vrmFiles, [
        { format: "glb", primary, primaryPath: primary.name },
      ], requests);
      expect(placement?.frameFirstActor).toBe(allowed ? true : undefined);
      expect(placement).toMatchObject({ classification: "character", position: [0, 0, 0],
        heightMeters: actor.defaultHeightMeters, relaxedPose: true });
      expect(placement).not.toHaveProperty("source");
      expect(studioBg3dPlacementIngress(placement)).toEqual({ kind: "user-file", modelFileExport: "allowed" });
    }
  });

  it("지정한 카메라, 동반자, 두 배역, 기존 배경과 원고 인물에는 단독 구도를 제안하지 않는다", async () => {
    const { host, importer } = stage(true);
    const initialCamera = { target: [0, 1, 0], position: [0, 2, 6], fovDegrees: 38 } as const;
    expect(await importStageActors(host, [{ entry, initialCamera }], fetchAsset)).toBe(true);
    expect(importer.mock.calls[0][5]).toEqual(initialCamera);
    expect(await importStageActors(host, [{ entry: webtoonStageModel("ribbon-cat", "mobile") }], fetchAsset)).toBe(true);
    expect(await importStageActors(host, [{ entry }, { entry: webtoonStageModel("dojin", "mobile") }], fetchAsset)).toBe(true);
    expect(await importStageActors({ ...host, customModels: [{ id: "room", modelId: "room" }] }, [{ entry }], fetchAsset)).toBe(true);
    expect(await importStageActors({ ...host, sharedCharacterCaptureElementIds: ["lead"] }, [{ entry }], fetchAsset)).toBe(true);
    for (const call of importer.mock.calls) expect(call[4]?.some(item => item.frameFirstActor)).toBe(false);
  });

  it.each([
    ["eunha", "mobile"], ["sian", "desktop"], ["vrm", "desktop"],
  ] as const)("%s %s의 포즈·발 위치를 지키고 세로 컷과 가로 화면에서 전신을 담는다", async (name, profile) => {
    const webtoon = name === "vrm" ? null : webtoonStageModel(name, profile);
    const entry = webtoon ?? STUDIO_STAGE_VRM_CHARACTER_CATALOG[0];
    if (!entry.defaultHeightMeters) throw new Error("배역의 키가 필요합니다.");
    const { root } = await loadStageMesh(entry.assetUrl);
    const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
    root.scale.setScalar(normalizationScale);
    const cache = { root, joints: collectStudioBg3dThreeJoints(root), normalizationScale };
    const request = { classification: "character", heightMeters: entry.defaultHeightMeters, position: [1, 0.2, -2],
      rotationYRadians: Math.PI / 2, relaxedPose: true, ...(webtoon && { poseId: "relaxed-stand" }) } as const;
    const [original] = createStudioBg3dImportedInstances(entry.id, 0, [1, 1, 1], cache, undefined, request);
    const rest = new Box3().setFromObject(root, true);
    const views: StudioStageInitialCamera[] = [];
    const [actor] = createStudioBg3dImportedInstances(entry.id, 0, [1, 1, 1], cache, undefined,
      { ...request, frameFirstActor: true }, view => views.push(view));
    expect(views).toHaveLength(1);
    expect(new Box3().setFromObject(root, true)).toEqual(rest);
    expect(actor).toEqual({ ...original, id: actor.id });
    expect(actor.pose?.enabled).toBe(true);
    expect(actor).not.toHaveProperty("frameFirstActor");
    if (webtoon) reopenStageActors([actor], [webtoon]);
    createStudioBg3dThreePoseController(root).applyFromRestPose(actor.pose);
    const group = new Group().add(root);
    group.position.set(...actor.position);
    group.scale.set(...actor.scale);
    group.rotation.set(...actor.rotation);
    group.updateMatrixWorld(true);
    const box = new Box3().setFromObject(group, true);
    // 1/4 회전이므로 월드 경계의 각 모서리로 가장 가까운 면의 여백도 검사할 수 있다.
    for (const [width, height, aspectRatio] of [[1440, 900, null], [375, 812, null], [1440, 900, 9 / 16]] as const) {
      const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: width, viewportHeight: height, aspectRatio });
      const view = fitStudioStageInitialCamera(views[0], width / height, aspectRatio);
      if (!frame || !view) throw new Error("배역의 첫 구도가 필요합니다.");
      const camera = new PerspectiveCamera(50, width / height);
      expect(applyStudioBg3dViewToThreeCamera(camera, null, view)).toBe(true);
      const edges: number[] = [];
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const projected = new Vector3(x, y, z).project(camera);
        expect(Math.abs(projected.x * frame.scaleX)).toBeLessThan(0.95);
        expect(Math.abs(projected.y * frame.scaleY)).toBeLessThan(0.95);
        edges.push(projected.y * frame.scaleY);
      }
      expect((Math.max(...edges) - Math.min(...edges)) / 2).toBeGreaterThan(0.65);
    }
  });
});
