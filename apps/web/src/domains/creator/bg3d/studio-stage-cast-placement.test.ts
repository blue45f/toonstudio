import { readFileSync } from "node:fs";
import { Box3, PerspectiveCamera, Group, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { getStudioBg3dBundledAssetKind, STUDIO_BG3D_ENVIRONMENT_ASSETS, STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE } from "./studio-bg3d-environment-catalog";
import type { StudioBg3dEnvironmentCamera } from "./studio-bg3d-environment-definition";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { STUDIO_STAGE_POSE_MANNEQUIN_CATALOG } from "./studio-stage-actor-catalog";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { STAGE_ACTOR_MARKS } from "./studio-stage-actor-marks";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { placeStageCast } from "./studio-stage-cast-placement";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";

const locations = STUDIO_BG3D_ENVIRONMENT_ASSETS.filter(item => getStudioBg3dBundledAssetKind(item.id) === "environment");
type Point = readonly [number, number, number];

async function scene(file: string) {
  const asset = [...locations, ...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE].find(item => item.fileName === file)!;
  const { root } = await loadStageMesh(asset.url);
  const room = new Group();
  room.add(root);
  // 장소를 불러오며 적용한 정규화와 편집기가 적용한 배율·회전을 분리한다.
  root.scale.setScalar(0.25);
  room.scale.setScalar(5);
  room.updateMatrixWorld(true);
  rememberStageModelFootprint(room, new Box3().setFromObject(root, true), root);
  room.position.set(12, 2, -10);
  room.rotation.y = Math.PI / 3;
  room.updateMatrixWorld(true);
  const world = (point: Point) => root.localToWorld(new Vector3(...point)).toArray();
  const frame = (shot: StudioBg3dEnvironmentCamera): StudioBg3dCameraSettings => ({
    projection: "perspective", up: [0, 1, 0], position: world(shot.position), target: world(shot.target),
    fovDegrees: shot.fovDegrees,
  });
  const host = {
    customModels: [{ id: "room", modelId: "storage" }],
    attachmentByStorageModelIdRef: { current: new Map([["storage", { hash: asset.sha256 }]]) },
    primitiveObjectsRef: { current: new Map([["room", room]]) },
    viewportApiRef: { current: { readView: () => frame(asset.camera) } },
  };
  return { room, asset, host, frame, world };
}

describe("장소 안 인물 배치", () => {
  it("편집기 장소마다 배경 좌표계의 한 명·두 명 발 위치를 제공하고 소품은 제외한다", () => {
    expect([...STAGE_ACTOR_MARKS.keys()].sort()).toEqual(locations.map(asset => asset.fileName).sort());
    for (const asset of locations) {
      const marks = STAGE_ACTOR_MARKS.get(asset.fileName)!;
      expect(marks.wide.duo, asset.fileName).toHaveLength(2);
      for (const shot of [marks.wide, marks.detail]) {
        if (!shot) continue;
        const positions = [shot.solo, ...(shot.duo ?? []), ...(shot.extra ?? []), ...(shot.wideOnly ?? [])];
        expect(positions.every(point => point.length === 3 && point.every(Number.isFinite)), asset.fileName).toBe(true);
        if (shot.duo) expect(new Vector3(...shot.duo[0]).distanceTo(new Vector3(...shot.duo[1]))).toBeGreaterThanOrEqual(0.58);
      }
    }
  });

  it.each([
    "fashion_boutique.glb",
    "police_interview_room.glb",
    "webtoon_rooftop_utility_platform.glb",
    "webtoon_street_prop_pack.glb",
    "webtoon_neighborhood_bus_stop.glb",
    "webtoon_rooftop_stairwell_entry.glb",
    "webtoon_alley_food_cart.glb",
    "webtoon_one_room_furniture_cluster.glb",
    "webtoon_apartment_lobby_module.glb",
    "webtoon_hanok_courtyard_gate.glb",
    "webtoon_convenience_store_fixture_cluster.glb",
    "webtoon_neighborhood_police_box.glb",
  ])("%s의 대화 구도는 실제 바닥에서 두 자리와 세로 원고 여백을 지킨다", async fileName => {
    const { asset, host, frame, world } = await scene(fileName);
    const detail = asset.detailCamera!;
    const marks = STAGE_ACTOR_MARKS.get(fileName)!.detail!;
    const camera = new PerspectiveCamera(detail.fovDegrees, 375 / 812, 0.01, 200);
    camera.position.set(...detail.position);
    camera.lookAt(...detail.target);
    camera.updateMatrixWorld(true);
    host.viewportApiRef.current.readView = () => frame(detail);
    for (const duo of [false, true]) {
      const places = placeStageCast(host, [], duo)!;
      const expected = duo ? marks.duo! : [marks.solo];
      expect(places).toHaveLength(expected.length);
      expected.forEach((point, index) => {
        const mark = places[index]!;
        expect(mark.revealRoomId).toBeUndefined();
        expect(new Vector3(...mark.position).distanceTo(new Vector3(...world(point)))).toBeLessThan(0.001);
        for (const y of [0.08, 1.85]) {
          const ndc = new Vector3(point[0], point[1] + y, point[2]).project(camera);
          expect(Math.abs(ndc.x)).toBeLessThan(1);
          expect(Math.abs(ndc.y)).toBeLessThan(1);
          expect(Math.abs(ndc.z)).toBeLessThan(1);
        }
      });
    }
  });

  it.each(STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE)("경량 $fileName에서도 실제 발판 위의 전경·세부 구도 자리에 선다", async mobile => {
    const { host, frame, asset, world } = await scene(mobile.fileName);
    const marks = STAGE_ACTOR_MARKS.get(asset.fileName.replace(/-mobile\.glb$/u, ".glb"))!;
    for (const shot of [asset.camera, asset.detailCamera!]) {
      host.viewportApiRef.current.readView = () => frame(shot);
      const target = shot === asset.camera ? marks.wide : marks.detail!;
      for (const duo of [false, true]) {
        const placed = placeStageCast(host, [], duo);
        const expected = duo ? target.duo! : [target.solo];
        expect(placed).toHaveLength(expected.length);
        expected.forEach((point, index) => {
          const actual = new Vector3(...placed![index].position);
          expect(actual.distanceTo(new Vector3(...world(point))), asset.fileName).toBeLessThan(0.025);
        });
      }
    }
  });

  it("현재 카메라에 가장 가까운 장소와 직접 선택한 장소를 구분하고 가려진 배경은 건너뛴다", async () => {
    const far = await scene("seoul_subway_platform.glb");
    const near = await scene("botanical_glasshouse.glb");
    far.room.position.x -= 80;
    const selected = new Set<string>();
    const visible = new Set(["far", "near"]);
    const host = {
      customModels: [{ id: "far", modelId: far.asset.id }, { id: "near", modelId: near.asset.id }],
      selectedIdsRef: { current: selected },
      effectivelyVisibleLayerIds: visible,
      primitiveObjectsRef: { current: new Map([["far", far.room], ["near", near.room]]) },
      viewportApiRef: near.host.viewportApiRef,
    };
    const x = () => placeStageCast(host, [], false)?.[0].position[0];
    const target = near.world(STAGE_ACTOR_MARKS.get(near.asset.fileName)!.wide.solo);
    expect(x()).toBeCloseTo(target[0]);
    selected.add("far");
    expect(x()).toBeCloseTo(far.world(STAGE_ACTOR_MARKS.get(far.asset.fileName)!.wide.solo)[0]);
    visible.delete("far");
    expect(x()).toBeCloseTo(target[0]);
    visible.clear();
    expect(x()).toBeUndefined();
  });

  it("배경을 바꾼 동안 받아온 인물은 이미 계산했던 위치에 커밋하지 않는다", async () => {
    const { host } = await scene("botanical_glasshouse.glb");
    const entry = STUDIO_STAGE_POSE_MANNEQUIN_CATALOG[0];
    const source = { current: { customModels: host.customModels } };
    let checked = false;
    const importer: NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]> = async (...args) => {
      const [, , , , placements, camera, , stillCurrent] = args;
      expect(placements?.[0].position?.[1]).toBeGreaterThan(2);
      expect(camera).toBeUndefined();
      expect(stillCurrent?.()).toBe(true);
      source.current = { customModels: [] };
      expect(stillCurrent?.()).toBe(false);
      checked = true;
      return false;
    };
    const result = await importStageActors(
      { ...host, physicsRuntimeSourceRef: source, importMarketplaceModelFiles: importer },
      [{ entry }],
      async input => new Response(Uint8Array.from(readFileSync(
        new URL("../../../../public" + new URL(String(input), "https://toonstudio.test").pathname, import.meta.url),
      ))),
    );
    expect(result).toBe(false);
    expect(checked).toBe(true);
  });

  it("방파제의 실제 높이를 보존하고 이미 배우가 선 위치는 건너뛴다", async () => {
    const { host, world, room, asset } = await scene("coastal_signal_station.glb");
    const marks = STAGE_ACTOR_MARKS.get(asset.fileName)!;
    const result = placeStageCast(host, [], false)!;
    expect(result).toHaveLength(1);
    const first = result[0].position;
    const expected = world(marks.wide.solo);
    expect(new Vector3(...first).distanceTo(new Vector3(...expected))).toBeLessThan(0.001);
    expect(first[1]).toBeCloseTo(2 + 1.72 * 1.25);
    const second = placeStageCast(host, [first], false)![0];
    expect(Math.hypot(first[0] - second.position[0], first[2] - second.position[2])).toBeGreaterThanOrEqual(0.58);
    room.visible = false;
    expect(placeStageCast(host, [], false)).toBeUndefined();
  });

  it("승강장 세부 구도에서는 카메라와 발판을 유지하며 두 사람이 마주 본다", async () => {
    const { host, world, frame, asset } = await scene("seoul_subway_platform.glb");
    const view = frame(asset.detailCamera!);
    const original = structuredClone(view);
    host.viewportApiRef.current.readView = () => view;
    const pair = placeStageCast(host, [], true)!;
    expect(pair).toHaveLength(2);
    const [first, other] = pair;
    expect(first.revealRoomId).toBeUndefined();
    expect(Math.cos(first.rotationYRadians - other.rotationYRadians)).toBeCloseTo(-1);
    const preferred = STAGE_ACTOR_MARKS.get(asset.fileName)!.detail!.duo!;
    pair.forEach(({ position }, index) => {
      expect(new Vector3(...position).distanceTo(new Vector3(...world(preferred[index])))).toBeLessThan(0.001);
    });
    expect(view).toEqual(original);
  });

  it("온실의 한 명용 세부 컷에 두 사람을 추가하면 넓은 컷의 위치와 안내를 함께 돌려준다", async () => {
    const { host, asset, frame, world } = await scene("botanical_glasshouse.glb");
    host.viewportApiRef.current.readView = () => frame(asset.detailCamera!);
    const marks = STAGE_ACTOR_MARKS.get(asset.fileName)!;
    const [solo] = placeStageCast(host, [], false)!;
    expect(solo.revealRoomId).toBeUndefined();
    expect(solo.position[0]).toBeCloseTo(world(marks.detail!.solo)[0]);
    const pair = placeStageCast(host, [], true)!;
    expect(pair.map(mark => mark.revealRoomId)).toEqual(["room", "room"]);
    expect(pair[0].position[0]).toBeCloseTo(world(marks.wide.duo![0])[0]);
  });
});
