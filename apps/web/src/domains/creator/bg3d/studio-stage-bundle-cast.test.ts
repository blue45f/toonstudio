import { readFileSync } from "node:fs";
import { Box3, Group, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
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
