import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BoxGeometry, Group, Mesh } from "three";
import { expect, it, vi } from "vitest";

import {
  createStudioBg3dImportedInstances, planStudioBg3dImportPlacements,
  snapshotStudioBg3dImportPlacements, type StudioBg3dImportPlacement,
} from "./studio-bg3d-import-placement";
import { importStageActors, type StageSpawnSpec, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { planWebtoonStageScene, WEBTOON_STAGE_SCENES, type WebtoonStageCast } from "./studio-stage-webtoon-scenes";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
const fetchAsset: typeof fetch = async input =>
  new Response(Uint8Array.from(readFileSync(join(publicDir, new URL(String(input), "https://toonstudio.test").pathname))));

function scene(id: string, cast: WebtoonStageCast | null = null) {
  const item = WEBTOON_STAGE_SCENES.find(entry => entry.id === id);
  if (!item) throw new Error("검증할 장면을 찾지 못했습니다.");
  return planWebtoonStageScene(item, "mobile", Boolean(cast), cast);
}

async function importScene(request: readonly StageSpawnSpec[], overrides: StudioStageSpawnerHostLike = {}) {
  let models: { id: string; modelId: string }[] = [];
  const save = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>(async files => {
    models = files.map((file, i) => ({ id: String(i), modelId: file.name }));
    return true;
  });
  const host = { importMarketplaceModelFiles: save, getCustomModels: () => models, ...overrides };
  expect(await importStageActors(host, request, fetchAsset)).toBe(true);
  expect(save).toHaveBeenCalledOnce();
  const [files, , , , requested] = save.mock.calls[0];
  return planStudioBg3dImportPlacements(files, new Set(),
    files.map(primary => ({ primary, primaryPath: primary.name, format: "glb" as const })), requested);
}

function place(item: StudioBg3dImportPlacement | undefined, hash: string) {
  const root = new Group().add(new Mesh(new BoxGeometry(3, 1.5, 1)));
  root.position.set(0.34, 0.2, -0.11);
  return createStudioBg3dImportedInstances("library-model", 1, [1, 1, 1], {
    root, normalizationScale: 1, joints: [], record: { contentHash: `sha256:${hash}` },
  }, undefined, item);
}

it("배역을 바꾼 카페에서 배경에만 바닥 중심과 회전을 보정한 첫 배치를 기록한다", async () => {
  const request = scene("coffee-break", ["seoyun", "dojin"]);
  const items = await importScene(request);
  expect(items.map(item => item?.stageSceneId)).toEqual(["coffee-break", undefined, undefined]);
  const [model] = place(items[0], request[0].entry.sha256);
  expect(model.position).not.toEqual(items[0]?.position);
  const initial = {
    ownerId: model.id, sceneId: "coffee-break", position: [...model.position], rotation: [...model.rotation], scale: [...model.scale],
  };
  expect(model.stagePlacement).toEqual(initial);
  model.position[0] += 1;
  model.rotation[1] += 0.5;
  model.scale[0] *= 2;
  expect(model.stagePlacement).toEqual(initial);
  expect(place(items[0], request[1].entry.sha256)[0].stagePlacement).toBeUndefined();
});

it("정류장과 자판기는 각각 자기 인스턴스를 소유하고 교실에서 자판기를 재사용해도 새 정류장의 소속을 유지한다", async () => {
  const request = scene("last-bus");
  const items = await importScene(request);
  expect(items).toHaveLength(2);
  const placed = items.map((item, i) => place(item, request[i].entry.sha256)[0]);
  for (const model of placed) {
    expect(model.stagePlacement?.sceneId).toBe("last-bus");
    expect(model.stagePlacement?.ownerId).toBe(model.id);
  }
  expect(placed[0].id).not.toBe(placed[1].id);
  const [first, ...rest] = request;
  const next = await importScene([{ ...first, replaceTemplateInstance: "classroom" }, ...rest], {
    beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: false }),
    captureStageTemplateSwitch: () => ({
      targets: [{ instanceId: "old-wall" }], imports: [first], isCurrent: () => true, templateScene: () => null,
      destination: { hash: "sha256:" + first.entry.sha256, byteSize: first.entry.byteLength },
    }),
  });
  expect(next).toHaveLength(1);
  expect(next[0]?.stageSceneId).toBe("last-bus");
});

it("동일한 소품을 직접 놓거나 장면 일부만 가져온 경우, 일반 GLB와 추가 복제본에는 소속을 남기지 않는다", async () => {
  const [stop, machine] = scene("last-bus");
  for (const request of [[machine], [stop], [stop, { ...machine, rotationYRadians: 0 }]]) {
    expect((await importScene(request)).every(item => !item?.stageSceneId)).toBe(true);
  }
  const placement = { classification: "prop", position: [0, 0, 0], rotationYRadians: 0, heightMeters: 1 } as const;
  const manual = { ...placement, source: "user-file" } as const;
  const multiple = { ...placement, additionalPlacements: [{ position: [1, 0, 0], rotationYRadians: 0, heightMeters: 1 }] } as const;
  expect(place(manual, stop.entry.sha256)[0].stagePlacement).toBeUndefined();
  const models = place(multiple, machine.entry.sha256);
  expect(models).toHaveLength(2);
  expect(models.every(item => !item.stagePlacement)).toBe(true);
  for (const item of [manual, multiple, { ...placement, classification: "character" } as const]) {
    expect(() => snapshotStudioBg3dImportPlacements([{ ...item, stageSceneId: "last-bus" }], ["glb"])).toThrow();
  }
});
