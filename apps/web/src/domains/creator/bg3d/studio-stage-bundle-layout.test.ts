import { Box3, DoubleSide, Group, Matrix3, Mesh, PerspectiveCamera, Raycaster, Vector3 } from "three";
import { OBB } from "three/examples/jsm/math/OBB.js";
import { describe, expect, it } from "vitest";

import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { fitStudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { planStageBundleLayout, stageBundleSupportId } from "./studio-stage-bundle-layout";
import { STAGE_BUNDLE_DIMENSIONS } from "./studio-stage-bundle-metrics";
import {
  resolveGenreStarterBundleSpawnPlan, selectableStageLocations, STUDIO_STAGE_GENRE_STARTER_BUNDLES, STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES,
  STAGE_ILLUSTRATED_LOCATIONS, STUDIO_STAGE_TRIPO_SET_PACK, STUDIO_STAGE_VERIFIED_PROP_PACK,
} from "./studio-stage-mcp-asset-packs";
import { WEBTOON_STAGE_SCENES, webtoonStageModel } from "./studio-stage-webtoon-scenes";

const bundles = STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES;
// 소품의 바닥 중앙에서 잰 실제 지지점(m). 램프는 늘어진 전선 대신 금속 받침에서 확인한다.
const contactProbes = new Map<string, Readonly<Record<string, readonly [x: number, z: number]>>>([
  ["rainy-school-commute", {
    "meshy-prop-handheld-smartphone": [0.024, 0],
    "meshy-prop-iced-coffee-cup": [0.025, 0.009],
  }],
  ["academy-hallway-locker-lunch", { "meshy-prop-convenience-bento-tray": [0.07, 0.1] }],
  ["rofan-arcane-archive", {
    "meshy-prop-atelier-desk-lamp": [0.03, 0.14],
    "meshy-prop-fantasy-grimoire": [-0.103, -0.125],
  }],
]);

function body(spec: StageSpawnSpec) {
  const { entry, positionOffset: point, rotationYRadians: yaw, footprintMeters: size } = spec;
  if (!point || yaw === undefined || !size) throw new Error(entry.id);
  const height = entry.furnitureHeightMeters ?? STAGE_BUNDLE_DIMENSIONS[entry.id][1];
  const transform = new Group();
  transform.position.set(...point);
  transform.rotation.y = yaw;
  transform.updateMatrixWorld();
  const half = new Vector3(size[0], height, size[1]).multiplyScalar(0.5);
  const center = transform.position.clone();
  center.y += half.y;
  const box = new OBB(center, half, new Matrix3().setFromMatrix4(transform.matrixWorld));
  const corners = [];
  for (const x of [-half.x, half.x]) for (const y of [0, height]) for (const z of [-half.z, half.z]) {
    corners.push(transform.localToWorld(new Vector3(x, y, z)));
  }
  return { id: entry.id, point, box, transform, corners };
}

function cameraFor(first: StageSpawnSpec, aspect: number, output: number | null = aspect) {
  const view = first.initialCamera && fitStudioStageInitialCamera(first.initialCamera, aspect, output);
  const viewportWidth = aspect * 1_000, viewportHeight = 1_000;
  const frame = resolveStudioBg3dCaptureFrame({ viewportWidth, viewportHeight, aspectRatio: output });
  const camera = new PerspectiveCamera(50, aspect);
  if (!view || !frame || !applyStudioBg3dViewToThreeCamera(camera, null, view)) throw new Error(first.entry.id);
  camera.setViewOffset(viewportWidth, viewportHeight, frame.x, frame.y, frame.width, frame.height);
  return camera;
}

describe("장르 묶음의 한 번 배치", () => {
  it.each(["desktop", "mobile"] as const)("%s에서 따로 넣은 공간과 웹툰 장면의 하늘과 바닥이 일치한다", profile => {
    const places = selectableStageLocations(profile);
    for (const place of places) {
      const [plan] = planStageBundleLayout([place]);
      expect(plan?.initialCamera?.atmosphere, place.id).toBeTruthy();
      expect(plan?.initialCamera?.scenery, place.id).toBeTruthy();
      expect(plan.initialCamera?.scenery).not.toBe("plain");
      const scene = WEBTOON_STAGE_SCENES.find(item => item.members.some(member =>
        webtoonStageModel(member.model, profile).sha256 === place.sha256));
      if (scene) {
        expect(plan.initialCamera, place.id).toMatchObject({ atmosphere: scene.atmosphere, scenery: scene.scenery });
      }
    }
  });

  it.each(["desktop", "mobile"] as const)("%s의 각 장소와 장르 묶음을 가로·세로로 자를 때 시점과 여백을 유지한다", profile => {
    const plans = [
      ...selectableStageLocations(profile).map(place => planStageBundleLayout([place])),
      ...bundles.map(bundle => planStageBundleLayout(resolveGenreStarterBundleSpawnPlan(bundle.id, [], profile))),
    ];
    for (const plan of plans) {
      const { initialCamera, entry } = plan[0];
      if (!initialCamera?.bundleFrame) throw new Error(entry.id);
      const corners = plan.flatMap(item => body(item).corners);
      for (const [viewport, output] of [
        [375 / 812, null], [375 / 812, 16 / 9], [375 / 812, 4], [0.25, 4],
        [16 / 9, 9 / 16], [16 / 9, 0.25], [16 / 9, 4], [16 / 9, 16 / 9],
      ] as const) {
        const label = [entry.id, viewport, output].join(" ");
        const camera = cameraFor(plan[0], viewport, output);
        expect(camera.position.toArray(), label).toEqual(initialCamera.position);
        const depths = corners.map(point => -point.clone().applyMatrix4(camera.matrixWorldInverse).z);
        expect(Math.min(...depths), label).toBeGreaterThan(camera.near);
        expect(Math.max(...depths), label).toBeCloseTo(initialCamera.bundleFrame.farDepth, 6);
        expect(Math.max(...depths), label).toBeLessThan(camera.far);
        const projected = corners.map(point => point.clone().project(camera));
        const extent = Math.max(...projected.map(point => Math.max(Math.abs(point.x), Math.abs(point.y))));
        expect(extent, label).toBeCloseTo(0.88, 6);
      }
    }
  });

  it.each(bundles)("$id에서 이미 놓은 항목을 제외해도 치수·순서·받침·세로 및 가로 구도를 지킨다", ({ id, assetIds }) => {
    for (let mask = 0; mask < 2 ** assetIds.length - 1; mask++) {
      const skipped = assetIds.filter((_, i) => mask & (1 << i));
      const entries = resolveGenreStarterBundleSpawnPlan(id, skipped);
      const plan = planStageBundleLayout(entries);
      expect(plan.map(item => item.entry.id)).toEqual(assetIds.filter(key => !skipped.includes(key)));
      expect(plan.filter(item => item.initialCamera)).toHaveLength(1);
      const addsLocation = !skipped.includes(assetIds[0]);
      expect(Boolean(plan[0].initialCamera?.atmosphere)).toBe(addsLocation);
      expect(Boolean(plan[0].initialCamera?.scenery)).toBe(addsLocation);
      const bodies = plan.map(body);
      for (const current of bodies) {
        const y = current.point[1];
        expect(y).toBeGreaterThanOrEqual(0);
        const peers = bodies.filter(item => item !== current && (item.point[1] === 0) === (y === 0));
        expect(peers.some(other => current.box.intersectsOBB(other.box)), current.id).toBe(false);
        if (y > 0) {
          const foot = new Vector3(...current.point);
          foot.y -= 0.005;
          expect(bodies.some(item => item.point[1] === 0 && item.box.containsPoint(foot)), current.id).toBe(true);
        }
      }
      for (const aspect of [960 / 612, 9 / 16, 375 / 812, 16 / 9]) {
        const camera = cameraFor(plan[0], aspect);
        const corners = bodies.flatMap(item => item.corners.map(point => point.clone().project(camera)));
        const extent = Math.max(...corners.map(point => Math.max(Math.abs(point.x), Math.abs(point.y))));
        expect(extent, id + " " + mask + " " + aspect).toBeLessThan(1);
        if (!mask) expect(extent, id + " " + aspect).toBeGreaterThan(0.65);
        expect(corners.every(point => Math.abs(point.z) < 1)).toBe(true);
      }
    }
  });

  it.each([...contactProbes])("%s의 소품은 장소가 함께 들어올 때만 내장 받침을 쓴다", (id, probes) => {
    const props = Object.keys(probes);
    const entries = resolveGenreStarterBundleSpawnPlan(id, []);
    const room = entries[0].id;
    for (const list of [entries, [...entries].reverse()]) {
      const models = planStageBundleLayout(list).map(body);
      for (const prop of props) {
        expect(stageBundleSupportId(list, prop)).toBe(room);
        expect(models.find(item => item.id === prop)?.point[1]).toBeGreaterThan(0.3);
      }
    }
    const alone = planStageBundleLayout(entries.filter(entry => props.includes(entry.id)));
    expect(alone).toHaveLength(props.length);
    expect(alone.every(item => item.positionOffset?.[1] === 0)).toBe(true);
  });

  it("취조실 인물의 의자와 책상은 실내 바닥 기준 47cm와 76cm이고 세 소품 모두 책상에 놓인다", () => {
    const full = resolveGenreStarterBundleSpawnPlan("thriller-police-interrogation", []);
    const [room, ...objects] = planStageBundleLayout(full);
    expect(room.initialCamera).toMatchObject({ atmosphere: "lilac", scenery: "room" });
    const height = room.entry.furnitureHeightMeters;
    if (!height) throw new Error("취조실 높이가 없어요.");
    const scale = height / STAGE_BUNDLE_DIMENSIONS[room.entry.id][1];
    const floor = 0.26 * scale;
    expect(1.12 * scale).toBeCloseTo(0.47, 2);
    expect(objects).toHaveLength(3);
    for (const part of objects) {
      expect(body(part).point[1] - floor).toBeCloseTo(0.76, 2);
    }
  });

  it("옥상 야식의 랜턴을 탁자 대신 옥탑 바닥에 놓고 탁자만 있는 포차에서도 받침을 찾는다", () => {
    const entries = resolveGenreStarterBundleSpawnPlan("seoul-oktap-starlight", []);
    const lantern = "meshy-prop-fantasy-lantern";
    const roof = "tripo-stage-seoul-rooftop-oktap";
    const table = "meshy-prop-korean-pocha-table";
    for (const bundle of [entries, [...entries].reverse()]) {
      expect(stageBundleSupportId(bundle, lantern)).toBe(roof);
      const layout = planStageBundleLayout(bundle).map(body);
      expect(layout.find(item => item.id === lantern)?.point[1]).toBeCloseTo(0.354, 3);
      expect(layout.find(item => item.id === table)?.point[1]).toBeCloseTo(0.576, 3);
    }
    expect(stageBundleSupportId(entries.filter(item => item.id !== roof), lantern)).toBe(table);
  });

  it("시각 검수에서 보류한 원본을 직접 전달해도 배치하지 않는다", () => {
    const catalog = [...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_VERIFIED_PROP_PACK];
    for (const bundle of STUDIO_STAGE_GENRE_STARTER_BUNDLES.filter(item => !bundles.includes(item))) {
      const entries = catalog.filter(item => bundle.assetIds.includes(item.id));
      expect(entries).toHaveLength(bundle.assetIds.length);
      expect(planStageBundleLayout(entries)).toEqual([]);
    }
  });

  it("궁전의 두 동물 사이에서 젤라토 받침을 놓을 면적과 전경을 확보한다", () => {
    const entries = resolveGenreStarterBundleSpawnPlan("palace-pets", []);
    const [, cat, corgi, cone] = planStageBundleLayout(entries).map(body);
    expect(cone.id).toBe("webtoon-strawberry-gelato");
    expect(cone.box.halfSize.y * 2).toBeCloseTo(0.27);
    expect(Math.min(cone.box.halfSize.x, cone.box.halfSize.z)).toBeGreaterThanOrEqual(0.11);
    expect(cone.point[2]).toBeGreaterThan(Math.max(cat.point[2], corgi.point[2]));
    expect((cat.point[0] - cone.point[0]) * (corgi.point[0] - cone.point[0])).toBeLessThan(0);
  });

  it("요청이 비었거나 중복·외부 모델·변경된 파일·잘못된 높이가 있으면 전체를 거절한다", () => {
    const [room, prop] = resolveGenreStarterBundleSpawnPlan("creator-studio-desk", []);
    const [anotherRoom] = resolveGenreStarterBundleSpawnPlan("palace-pets", []);
    expect(planStageBundleLayout([])).toEqual([]);
    for (const invalid of [
      room, anotherRoom, { ...prop, id: "unknown" }, { ...prop, sha256: "other" },
      { ...prop, assetUrl: room.assetUrl }, { ...prop, furnitureHeightMeters: NaN },
    ]) expect(planStageBundleLayout([room, invalid])).toEqual([]);
  });
});

// 실제 원본에서 수직 접지와 카메라에서 보이는 메시 정점을 확인한다. 재질 이미지나 GPU는 쓰지 않는다.
it("GLB 실측 크기가 발판과 일치하고 모든 묶음의 각 모델이 바닥 또는 상판에 닿아 보인다", async () => {
  const assets = new Map<string, Group>();
  for (const entry of [...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_VERIFIED_PROP_PACK,
    ...STAGE_ILLUSTRATED_LOCATIONS.mobile, ...STAGE_ILLUSTRATED_LOCATIONS.desktop]) {
    const { root } = await loadStageMesh(entry.assetUrl);
    const { size, localInsertionPoint } = measureStudioBg3dPlacementAsset(root);
    size.forEach((length, axis) => expect(length, entry.id).toBeCloseTo(STAGE_BUNDLE_DIMENSIONS[entry.id][axis], 5));
    const base = new Group();
    base.position.set(...localInsertionPoint).negate();
    base.add(root);
    root.traverse(node => {
      if (node instanceof Mesh) {
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.side = DoubleSide;
      }
    });
    assets.set(entry.id, base);
  }
  for (const bundle of bundles) {
    const plan = planStageBundleLayout(resolveGenreStarterBundleSpawnPlan(bundle.id, []));
    const camera = cameraFor(plan[0], 960 / 612);
    const models = plan.map(item => {
      const model = body(item);
      const asset = assets.get(model.id);
      if (!asset) throw new Error(model.id);
      model.transform.add(asset);
      model.transform.scale.setScalar(2 * model.box.halfSize.y / STAGE_BUNDLE_DIMENSIONS[model.id][1]);
      model.transform.updateMatrixWorld(true);
      const bounds = new Box3().setFromObject(model.transform, true);
      expect(bounds.min.y, model.id).toBeCloseTo(model.point[1], 5);
      return model;
    });
    for (const model of models) {
      const neighbors = models.filter(other => other !== model).map(other => other.transform);
      const ray = new Raycaster();
      const probe = contactProbes.get(bundle.id)?.[model.id];
      if (model.point[1] > 0) {
        const start = new Vector3(...model.point);
        start.y += 0.05;
        ray.set(start, new Vector3(0, -1, 0));
        const contact = ray.intersectObjects(neighbors)[0];
        expect(contact?.distance, model.id).toBeGreaterThan(0.044);
        expect(contact?.distance, model.id).toBeLessThan(0.07);
        if (probe) {
          const point = new Vector3(probe[0], 0, probe[1]).applyMatrix3(model.box.rotation).add(model.transform.position);
          const up = new Vector3(0, 1, 0);
          ray.set(point.clone().addScaledVector(up, -0.03), up);
          const foot = ray.intersectObject(model.transform)[0];
          ray.set(point.clone().addScaledVector(up, 0.03), new Vector3(0, -1, 0));
          const support = ray.intersectObjects(neighbors)[0];
          if (!foot || !support) throw new Error(model.id);
          const clearance = foot.point.y - support.point.y;
          expect(clearance, model.id).toBeGreaterThanOrEqual(0);
          expect(clearance, model.id).toBeLessThan(0.002);
        }
      }
      let visible = 0, sampled = 0;
      model.transform.traverse(node => {
        if (!(node instanceof Mesh)) return;
        const vertices = node.geometry.getAttribute("position");
        for (let i = 0; i < vertices.count && (!visible || probe); i += Math.ceil(vertices.count / 12)) {
          const point = node.getVertexPosition(i, new Vector3()).applyMatrix4(node.matrixWorld);
          ray.far = camera.position.distanceTo(point) - 0.001;
          ray.set(camera.position, point.sub(camera.position).normalize());
          sampled++;
          if (!ray.intersectObjects(neighbors).length) visible++;
        }
      });
      // 작은 소품은 사물함·의자·분수 뒤로 대부분 가려져도 한 점만 보이면 통과할 수 있다.
      expect(visible, bundle.id + " " + model.id).toBeGreaterThan(probe ? sampled * 0.75 : 0);
    }
  }
}, 30_000);
