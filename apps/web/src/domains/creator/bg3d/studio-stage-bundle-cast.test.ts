import { readFileSync } from "node:fs";
import { Box3, Group, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { createStudioBg3dImportedInstances } from "./studio-bg3d-import-placement";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { potteryWheel } from "./studio-bg3d-pottery-wheel";
import { STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";
import { fitStudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { STUDIO_STAGE_POSE_MANNEQUIN_CATALOG } from "./studio-stage-actor-catalog";
import { importStageActors, type StageSpawnSpec, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { planStageBundleLayout } from "./studio-stage-bundle-layout";
import { placeBundleCast } from "./studio-stage-cast-placement";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import {
  resolveGenreStarterBundleSpawnPlan, selectableStageLocations, STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES,
} from "./studio-stage-mcp-asset-packs";

async function placed(plan: readonly StageSpawnSpec[], cache = new Map<string, Group>(), aspect = 960 / 612) {
  const roots = new Map<string, Group>();
  const attachments = new Map<string, { hash: string }>();
  for (const { entry, positionOffset, rotationYRadians } of plan) {
    if (!positionOffset || rotationYRadians === undefined) throw new Error(entry.id);
    let base = cache.get(entry.sha256);
    if (!base) {
      const { root } = await loadStageMesh(entry.assetUrl);
      const { size, localInsertionPoint } = measureStudioBg3dPlacementAsset(root);
      const center = new Group();
      center.position.set(...localInsertionPoint).negate();
      center.add(root);
      base = new Group();
      base.scale.setScalar((entry.furnitureHeightMeters ?? size[1]) / size[1]);
      base.add(center);
      cache.set(entry.sha256, base);
    }
    const item = base.clone();
    item.position.set(...positionOffset);
    item.rotation.y = rotationYRadians;
    item.updateMatrixWorld();
    roots.set(entry.id, item);
    attachments.set("reopened-" + entry.id, { hash: "sha256:" + entry.sha256 });
  }
  const first = plan[0].initialCamera;
  const view = first && fitStudioStageInitialCamera(first, aspect);
  if (!view) throw new Error(plan[0].entry.id);
  const host = {
    customModels: plan.map(({ entry }) => ({ id: entry.id, modelId: "reopened-" + entry.id })),
    primitiveObjectsRef: { current: roots },
    attachmentByStorageModelIdRef: { current: attachments },
    viewportApiRef: { current: { readFramingState: () => ({ view, viewportAspect: aspect }) } },
  };
  return { host, roots, view };
}

function spacePlans(profile: "desktop" | "mobile") {
  return [
    ...selectableStageLocations(profile).map(entry => [entry.id, planStageBundleLayout([entry])] as const),
    ...STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES.map(({ id }) =>
      [id, planStageBundleLayout(resolveGenreStarterBundleSpawnPlan(id, [], profile))] as const),
  ];
}

async function importCast(host: StudioStageSpawnerHostLike, actors: readonly StageSpawnSpec[]) {
  const requests: Parameters<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>[] = [];
  const ok = await importStageActors({
    ...host, importMarketplaceModelFiles: async (...request) => {
      requests.push(request);
      return true;
    },
  }, actors, async url => {
    const path = String(url).split("?", 1)[0];
    return new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + path, import.meta.url))));
  });
  expect(ok).toBe(true);
  expect(requests).toHaveLength(1);
  expect(requests[0][5]).toBeUndefined();
  return requests[0][4] ?? [];
}

describe("장르 공간에 배우를 추가할 때의 발 위치", () => {
  it.each(["desktop", "mobile"] as const)("%s의 실제 공간·묶음에서 배우 한 명, 다음 배우, 두 명이 가구와 겹치지 않는다", async profile => {
    const cache = new Map<string, Group>();
    const plans = spacePlans(profile);
    for (const [id, plan] of plans) {
      const aspect = profile === "desktop" ? 960 / 612 : 375 / 812;
      const { host, roots, view } = await placed(plan, cache, aspect);
      const bounds = [...roots.values()].map(model => new Box3().setFromObject(model, true));
      const camera = new PerspectiveCamera(50, aspect);
      expect(applyStudioBg3dViewToThreeCamera(camera, null, view), id).toBe(true);
      const first = placeBundleCast(host, [], [1.8]);
      const duo = placeBundleCast(host, [], [1.8, 1.8]);
      if (!first?.[0] || duo?.length !== 2) throw new Error(id);
      const next = placeBundleCast(host, [first[0].position], [1.8]);
      if (!next?.[0]) throw new Error(id);
      const distance = (a: typeof first[0], b: typeof first[0]) =>
        new Vector3(...a.position).distanceTo(new Vector3(...b.position));
      expect(distance(first[0], next[0]), id).toBeGreaterThanOrEqual(0.58);
      expect(distance(duo[0], duo[1]), id).toBeGreaterThanOrEqual(0.58);
      for (const mark of [...first, ...next, ...duo]) {
        const [x, y, z] = mark.position;
        expect(y, id).toBe(0);
        const body = new Box3(new Vector3(x - 0.25, 0, z - 0.22), new Vector3(x + 0.25, 1.8, z + 0.22));
        expect(bounds.some(box => box.intersectsBox(body)), id).toBe(false);
        for (const height of [0, 1.8]) {
          const edge = new Vector3(x, height, z).project(camera);
          expect(Math.max(Math.abs(edge.x), Math.abs(edge.y), Math.abs(edge.z)), id).toBeLessThan(1);
        }
      }
    }
  }, 30_000);

  it.each(["desktop", "mobile"] as const)("%s의 탐정 사무실에서 서윤이 노트북을 가리지 않는 쪽에 선다", async profile => {
    const entries = resolveGenreStarterBundleSpawnPlan("noir-detective-nightshift", [], profile);
    const aspect = profile === "desktop" ? 949 / 721 : 340 / 280;
    const { host, roots, view } = await placed(planStageBundleLayout(entries), new Map(), aspect);
    const camera = new PerspectiveCamera(50, aspect);
    expect(applyStudioBg3dViewToThreeCamera(camera, null, view)).toBe(true);
    const actor = placeBundleCast(host, [], [1.65])?.[0];
    const laptop = roots.get("meshy-prop-open-laptop");
    if (!actor || !laptop) throw new Error("서윤과 탐정 책상의 노트북이 필요해요.");
    const bounds = new Box3().setFromObject(laptop, true);
    const [x, , z] = actor.position;
    const body = new Box3(new Vector3(x - 0.24, 0, z - 0.18), new Vector3(x + 0.24, 1.65, z + 0.18));
    const span = ({ min, max }: Box3) => {
      const xs = [min.x, max.x].flatMap(a => [min.y, max.y].flatMap(b =>
        [min.z, max.z].map(c => new Vector3(a, b, c).project(camera).x)));
      return [Math.min(...xs), Math.max(...xs)];
    };
    const [left, right] = span(body), [start, end] = span(bounds);
    expect(right < start || end < left).toBe(true);
    expect(placeBundleCast(host, [], [1.65])?.[0]).toEqual(actor);
    const entry = webtoonStageModel("seoyun", profile);
    const [arrival] = await importCast(host, [{ entry }]);
    expect(arrival).toMatchObject({
      position: actor.position, poseId: "contrapposto-idle", heightMeters: 1.65, rotationYRadians: -Math.PI / 9,
    });
    expect(arrival.rotationYRadians).toBeLessThan(actor.rotationYRadians);
    expect(arrival.relaxedHands).toBeUndefined();
  });

  it("지정한 연기·방향·발점과 두 번째 배우, 투샷에는 첫 배역의 연출을 더하지 않는다", async () => {
    const { host } = await placed(planStageBundleLayout(resolveGenreStarterBundleSpawnPlan("noir-detective-nightshift", [])));
    const entry = webtoonStageModel("seoyun", "desktop");
    const other = webtoonStageModel("dojin", "desktop");
    const front = placeBundleCast(host, [], [1.65])?.[0];
    if (!front) throw new Error("탐정 사무실의 첫 발점이 없습니다.");
    expect((await importCast(host, [{ entry, poseId: "walk-forward" }]))[0]).toMatchObject({
      ...front, poseId: "walk-forward",
    });
    expect((await importCast(host, [{ entry, rotationYRadians: 0 }]))[0]).toMatchObject({
      rotationYRadians: 0, poseId: "relaxed-stand",
    });
    const manual = { entry, positionOffset: [0.4, 0.16, 0.7] as const, poseId: "chair-seated", rotationYRadians: 0.6 };
    expect((await importCast(host, [manual]))[0]).toMatchObject({
      rotationYRadians: 0.6, position: manual.positionOffset, poseId: "chair-seated",
    });
    const present = { id: "lead", modelId: other.id, position: [-1, 0, 0.7] as const };
    for (const visible of [true, false]) {
      const added = await importCast({ ...host, customModels: [...host.customModels, { ...present, visible }],
        genericModelClassifications: new Map([[other.id, "character"]]) }, [{ entry }]);
      expect(added[0]).toMatchObject({ ...front, poseId: "relaxed-stand" });
    }
    const duo = await importCast(host, [{ entry }, { entry: other }]);
    expect(duo.map(item => item.poseId)).toEqual(["relaxed-stand", "relaxed-stand"]);
    expect(duo[0].rotationYRadians).toBeGreaterThan(0);
    expect(duo[1].rotationYRadians).toBeLessThan(0);
  });

  it.each(["desktop", "mobile"] as const)("%s의 도구 패널을 뺀 실제 뷰포트와 가로·세로 구도에서 머리와 발끝을 담는다", async profile => {
    const cache = new Map<string, Group>();
    for (const [id, plan] of spacePlans(profile)) {
      // 1440×900과 375×812에서 패널·헤더·도구 모음을 제외한 캔버스를 포함한다.
      for (const aspect of [949 / 721, 340 / 280, 375 / 812, 0.9, 960 / 612, 16 / 9, 2.4, 3.1]) {
        const { host, view } = await placed(plan, cache, aspect);
        const camera = new PerspectiveCamera(50, aspect);
        const label = `${id} · ${aspect}`;
        expect(applyStudioBg3dViewToThreeCamera(camera, null, view), label).toBe(true);
        const first = placeBundleCast(host, [], [1.65])?.[0];
        if (!first) throw new Error(label);
        const next = placeBundleCast(host, [first.position], [1.86])?.[0];
        const pair = placeBundleCast(host, [], [1.86, 1.86]);
        if (!next || pair?.length !== 2) throw new Error(label);
        for (const mark of [first, next, ...pair]) {
          const [x, , z] = mark.position;
          const height = mark === first ? 1.65 : 1.86;
          for (const dx of [-0.2, 0.2]) for (const [y, dz] of [[height, -0.18], [height, 0.18], [0, 0.29]]) {
            const point = new Vector3(x + dx, y, z + dz).project(camera);
            expect(Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)), label).toBeLessThan(1);
          }
        }
      }
    }
  }, 30_000);

  it("다시 연 공간에서 보이는 원본만 사용하고 첨부가 일치하지 않으면 원래 배치를 따른다", async () => {
    const plan = planStageBundleLayout(resolveGenreStarterBundleSpawnPlan("noir-detective-nightshift", []));
    const { host } = await placed(plan);
    const room = host.customModels[0];
    expect(placeBundleCast({ ...host, effectivelyVisibleLayerIds: new Set() }, [], [1.8])).toBeUndefined();
    const conflict = { ...host, modelLibrary: [{ id: room.modelId, contentHash: "sha256:" + "0".repeat(64) }] };
    expect(placeBundleCast(conflict, [], [1.8])).toBeUndefined();
    expect(placeBundleCast({ ...host, primitiveObjectsRef: { current: new Map() } }, [], [1.8])).toEqual([]);
    expect(placeBundleCast(host, [], [1.8])).toHaveLength(1);
  });

  it("탐정 사무실에서 회전한 카메라 쪽을 바라보고 지정 위치로 가져올 때는 해당 좌표를 지킨다", async () => {
    const plan = planStageBundleLayout(resolveGenreStarterBundleSpawnPlan("noir-detective-nightshift", []));
    const { host, view } = await placed(plan);
    const rotated = { ...host, viewportApiRef: { current: {
      readView: () => ({ ...view, position: [5, 2, 0] as const, target: [0, 1, 0] as const }),
    } } };
    const entry = STUDIO_STAGE_POSE_MANNEQUIN_CATALOG[0];
    const fetchModel = async () => new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + entry.assetUrl, import.meta.url))));
    const requests: Parameters<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>[] = [];
    const importer: NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]> = async (...request) => {
      requests.push(request);
      return true;
    };
    const h = { ...rotated, importMarketplaceModelFiles: importer };
    expect(await importStageActors(h, [{ entry }], fetchModel)).toBe(true);
    const actual = requests[0][4]?.[0];
    expect(actual?.position?.[0]).toBeGreaterThan(1);
    expect(actual?.rotationYRadians).toBeCloseTo(Math.PI / 2);
    expect(requests[0][5]).toBeUndefined();
    const manual = { positionOffset: [2, 0.15, -0.5] as const, rotationYRadians: -0.22 };
    expect(await importStageActors(h, [{ entry, ...manual }], fetchModel)).toBe(true);
    expect(requests[1][4]?.[0]).toMatchObject({ position: manual.positionOffset, rotationYRadians: manual.rotationYRadians });
  });
});

async function deskScene(profile: "desktop" | "mobile") {
  const items = profile === "desktop" ? STUDIO_BG3D_REVIEWED_PROPS : STUDIO_BG3D_REVIEWED_PROPS_MOBILE;
  const asset = items.find(item => item.fileName.startsWith("study-desk-"));
  if (!asset) throw new Error("검수 책상이 없습니다.");
  const { root } = await loadStageMesh(asset.url);
  const model = { id: "desk", modelId: asset.id, name: "내 작업대" };
  const host = {
    customModels: [model],
    attachmentByStorageModelIdRef: { current: new Map([[model.modelId, { hash: asset.sha256 }]]) },
    primitiveObjectsRef: { current: new Map([[model.id, root]]) },
  };
  return { host, model, root, asset };
}

describe("검수 책상에 배역 한 명 추가", () => {
  it.each(["desktop", "mobile"] as const)("%s의 이동·회전한 책상과 물레를 피하고 양옆 빈자리에 선다", async profile => {
    const { host, root: desk } = await deskScene(profile);
    const { root: wheel } = await loadStageMesh(potteryWheel.url);
    desk.position.set(1.3, 0, -2.7);
    desk.rotation.y = profile === "desktop" ? 0.57 : -1.2;
    desk.scale.set(1.15, 1, 0.86);
    const table = new Box3().setFromObject(desk, true);
    const center = table.getCenter(new Vector3());
    const offset = new Group().add(wheel);
    wheel.position.set(...measureStudioBg3dPlacementAsset(wheel).localInsertionPoint).negate();
    offset.position.copy(center).setY(table.max.y);
    offset.rotation.y = desk.rotation.y;
    host.primitiveObjectsRef.current.set("wheel", offset);
    host.attachmentByStorageModelIdRef.current.set(potteryWheel.id, { hash: potteryWheel.sha256 });
    host.customModels.push({ id: "wheel", modelId: potteryWheel.id, name: potteryWheel.name });
    const view = {
      projection: "perspective", position: [center.x, 1.4, center.z + 5], target: [center.x, 0.83, center.z],
      up: [0, 1, 0], fovDegrees: 43,
    } as const;
    const viewportAspect = profile === "desktop" ? 949 / 721 : 340 / 280;
    const scene = {
      ...host, selectedIds: new Set(["wheel"]),
      viewportApiRef: { current: { readFramingState: () => ({ view, viewportAspect }) } },
      beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: false }),
    };
    const entry = webtoonStageModel("seoyun", profile);
    const [request] = await importCast(scene, [{ entry }]);
    expect(request.frameFirstActor).toBeUndefined();
    expect(request.poseId).toBe("relaxed-stand");
    const first = request.position;
    const second = first && placeBundleCast(scene, [first], [1.8])?.[0].position;
    if (!first || !second) throw new Error("책상 양쪽의 발점이 필요해요.");
    expect((first[0] - center.x) * (second[0] - center.x)).toBeLessThan(0);
    expect(first[1]).toBe(0);
    expect(first[2]).toBeCloseTo(center.z);
    expect(request.rotationYRadians).toBeCloseTo(Math.atan2(center.x - first[0], 5));
    // 배포한 배역에 실제 첫 포즈와 배율을 적용한 뒤 책상·물레의 월드 경계와 비교한다.
    const { root } = await loadStageMesh(entry.assetUrl);
    const [actor] = createStudioBg3dImportedInstances(entry.id, 2, [1, 1, 1],
      { root, joints: collectStudioBg3dThreeJoints(root), normalizationScale: 1 }, undefined, request);
    createStudioBg3dThreePoseController(root).applyFromRestPose(actor.pose);
    const body = new Group().add(root);
    body.position.set(...actor.position);
    body.rotation.set(...actor.rotation);
    body.scale.set(...actor.scale);
    body.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(body, true);
    expect(bounds.intersectsBox(table)).toBe(false);
    expect(bounds.intersectsBox(new Box3().setFromObject(offset, true))).toBe(false);
    const manual = { entry, positionOffset: [0.2, 0.1, 0.4] as const, poseId: "walk-forward", rotationYRadians: -0.4 };
    expect((await importCast(scene, [manual]))[0]).toMatchObject({
      position: manual.positionOffset, rotationYRadians: manual.rotationYRadians, poseId: manual.poseId,
    });
  });

  it("양옆이 좁은 세로 컷에서는 구도를 유지하고 책상 뒤에 서서 얼굴을 담는다", async () => {
    const { host, model, root } = await deskScene("mobile");
    const view = {
      projection: "perspective", position: [0, 0.83, 2.3], target: [0, 0.83, 0],
      up: [0, 1, 0], fovDegrees: 43,
    } as const;
    const viewportAspect = 375 / 812;
    const scene = { ...host, viewportApiRef: { current: { readFramingState: () => ({ view, viewportAspect }) } } };
    const placement = placeBundleCast(scene, [], [1.65])?.[0];
    const camera = new PerspectiveCamera(50, viewportAspect);
    if (!placement || !applyStudioBg3dViewToThreeCamera(camera, null, view)) throw new Error("배역을 놓을 수 없습니다.");
    const [x, , z] = placement.position;
    expect(z).toBeLessThan(new Box3().setFromObject(root, true).min.z - 0.3);
    const head = new Vector3(x, 1.65, z).project(camera);
    expect(Math.max(Math.abs(head.x), Math.abs(head.y), Math.abs(head.z))).toBeLessThan(1);

    // 이미 다른 가구가 있다면 구도를 위해 그 안으로 발을 밀어 넣지 않는다.
    const other = root.clone();
    other.position.z = z;
    host.primitiveObjectsRef.current.set("other", other);
    host.customModels.push({ ...model, id: "other" });
    const blocked = placeBundleCast({ ...scene, selectedIds: new Set([model.id]) }, [], [1.65])?.[0];
    if (!blocked) throw new Error("책상 앞이나 옆의 빈자리가 필요해요.");
    expect(blocked.position[2]).toBeGreaterThan(new Box3().setFromObject(other, true).max.z);
  });

  it("카메라 뒤의 책상이 원점을 차지하면 현재 시선 앞에 서고 숨긴 책상은 무시한다", async () => {
    const { host, model, root } = await deskScene("desktop");
    const view = {
      projection: "perspective", position: [0, 1.4, 1], target: [0, 0.83, 4],
      up: [0, 1, 0], fovDegrees: 43,
    } as const;
    const scene = { ...host, viewportApiRef: { current: { readView: () => view } } };
    const [request] = await importCast(scene, [{ entry: webtoonStageModel("seoyun", "desktop") }]);
    expect(request.position).toEqual([0, 0, 4]);
    expect(Math.abs(request.rotationYRadians ?? 0)).toBeCloseTo(Math.PI);
    expect(request.frameFirstActor).toBeUndefined();
    expect(placeBundleCast(scene, [[0, 0, 4]], [1.7])).toEqual([]);
    expect(placeBundleCast({ ...scene, customModels: [{ ...model, visible: false }] }, [], [1.7])).toBeUndefined();
    root.position.x = 3;
    expect(placeBundleCast(scene, [], [1.7])).toBeUndefined();
  });

  it("분류가 비어도 원본만 확인하고 숨김·연결·두 명·로딩 실패를 구분한다", async () => {
    const { host, model, asset } = await deskScene("mobile");
    const mark = (extra: StudioStageSpawnerHostLike = {}) => placeBundleCast({ ...host, ...extra }, [], [1.7]);
    const first = mark()?.[0];
    if (!first) throw new Error("책상 옆 빈자리가 없습니다.");
    expect(Math.abs(first.position[0])).toBeGreaterThan(asset.bounds[0] / 2 + 0.3);
    expect(mark({ modelLibrary: [{ id: model.modelId, contentHash: asset.sha256 }], attachmentByStorageModelIdRef: undefined }))
      .toEqual([first]);
    expect(mark({ modelLibrary: [{ id: model.modelId, contentHash: "sha256:" + "0".repeat(64) }] })).toBeUndefined();
    for (const extra of [{ visible: false }, { parentId: "group" }, { linkedSourceId: "copy" }, { handGrip: { side: "left" } }] as const) {
      expect(mark({ customModels: [{ ...model, ...extra }] })).toBeUndefined();
    }
    expect(mark({ effectivelyVisibleLayerIds: new Set() })).toBeUndefined();
    expect(placeBundleCast(host, [], [1.7, 1.7])).toBeUndefined();
    expect(mark({ readyCloneIds: new Set() })).toEqual([]);
    expect(mark({ failedCloneIds: new Set([model.id]) })).toEqual([]);
    expect(mark({ primitiveObjectsRef: { current: new Map() } })).toEqual([]);
  });

  it("선택한 독립 책상보다 기존 장르 공간의 발점을 우선한다", async () => {
    const { host } = await placed(planStageBundleLayout(resolveGenreStarterBundleSpawnPlan("noir-detective-nightshift", [])));
    const before = placeBundleCast(host, [], [1.7]);
    const { root, model, asset } = await deskScene("desktop");
    root.position.x = 10;
    host.customModels.push(model);
    host.primitiveObjectsRef.current.set(model.id, root);
    host.attachmentByStorageModelIdRef.current.set(model.modelId, { hash: asset.sha256 });
    expect(placeBundleCast({ ...host, selectedIds: new Set([model.id]) }, [], [1.7])).toEqual(before);
  });
});
