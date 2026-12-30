import { readFileSync } from "node:fs";
import { Box3, PerspectiveCamera, Group, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import { getStudioBg3dBundledAssetKind, STUDIO_BG3D_ENVIRONMENT_ASSETS, STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE } from "./studio-bg3d-environment-catalog";
import type { StudioBg3dEnvironmentCamera } from "./studio-bg3d-environment-definition";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import { WORKSHOP_CAST } from "./studio-stage-workshop";
import { planStageDialogueFrame, stageDialogueFrameRequest } from "./studio-stage-dialogue-frame";
import { STUDIO_STAGE_POSE_MANNEQUIN_CATALOG } from "./studio-stage-actor-catalog";
import { findStageActorSpace, importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { STAGE_ACTOR_MARKS } from "./studio-stage-actor-marks";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { stageBodyRig } from "./studio-stage-body-rig";
import { placeStageCast } from "./studio-stage-cast-placement";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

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

type DialogueActor = Awaited<ReturnType<typeof dialogueActor>>;

async function dialogueSpace(file: string, actors: DialogueActor[]) {
  const { host, frame, asset, world } = await scene(file);
  const room = { ...createBgCustomModelInstance("storage", 2), id: "room" };
  const document = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
  const customModels = [room, ...actors.map(item => item.model)];
  const physicsRuntimeSourceRef = { current: { document, primitives: [], customModels } };
  const modelRootCacheRef = { current: new Map(actors.map(({ model, root, contentHash }) =>
    [studioBg3dModelCacheKey(model.modelId, "webgl"), {
      root, record: { id: model.modelId, contentHash }, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    }] as const)) };
  for (const { model, contentHash } of actors) host.attachmentByStorageModelIdRef.current.set(model.modelId, { hash: contentHash });
  const ctx = {
    ...host, physicsRuntimeSourceRef, modelRootCacheRef,
    failedCloneIds: new Set<string>(), readyCloneIds: new Set(customModels.map(model => model.id)),
  };
  const request = stageDialogueFrameRequest(ctx, customModels);
  if (!request) throw new Error(file + "에 배치할 두 인물을 찾을 수 없습니다.");
  const viewport = { view: frame(asset.camera), viewportAspect: 1.6 };
  return { ctx, request, customModels, viewport, world };
}

describe("두 인물의 대화 구도", () => {
  it("다리와 머리 크기를 바꾸면 이전 요청을 거절하고 실제 발판과 키로 구도를 다시 잡는다", async () => {
    const a = await dialogueActor(webtoonStageModel("hajun", "mobile"), 0);
    const b = await dialogueActor(webtoonStageModel("miryeo", "mobile"), 1);
    const { ctx, request, viewport } = await dialogueSpace("botanical_glasshouse.glb", [a, b]);
    const before = planStageDialogueFrame(ctx, request, viewport, "webgl");
    if (!before) throw new Error("조절 전 대화 구도가 필요합니다.");
    const shape = { ...DEFAULT_STAGE_BODY_PROPORTIONS, legRatio: 1.14, headScale: 1.18 };
    const live = ctx.physicsRuntimeSourceRef.current;
    const models = [live.customModels[0], { ...a.model, bodyProportions: shape }, b.model];
    ctx.physicsRuntimeSourceRef.current = { ...live, customModels: models };
    expect(planStageDialogueFrame(ctx, request, viewport, "webgl")).toBeUndefined();
    const requested = stageDialogueFrameRequest(ctx, models);
    const after = requested && planStageDialogueFrame(ctx, requested, viewport, "webgl");
    const rig = stageBodyRig(a.root, a.contentHash, shape);
    if (!after || !rig) throw new Error("조절한 체형의 대화 구도를 잡지 못했습니다.");
    const sole = (bounds: Box3, model: typeof a.model) => model.position[1] + bounds.min.y * model.scale[1];
    const floor = sole(new Box3().setFromObject(a.root, true), before.models[1]);
    expect(sole(new Box3().setFromObject(rig, true), after.models[1])).toBeCloseTo(floor, 5);
    expect(after.models[1].bodyProportions).toEqual(shape);
    expect(after.models[2]).toEqual(before.models[2]);
    expect(after.view.target[1]).toBeGreaterThan(before.view.target[1]);
  });

  it("온실에서 공방 두 배역 또는 VRM과 기록관의 동작을 유지하며 대화 구도로 옮긴다", async () => {
    for (const [first, second] of [[WORKSHOP_CAST[0], WORKSHOP_CAST[1]], ["romance-female", WORKSHOP_CAST[2]]]) {
      const actors = [await dialogueActor(first, 0), await dialogueActor(second, 1)];
      const { ctx, request, customModels, viewport } = await dialogueSpace("botanical_glasshouse.glb", actors);
      expect(request.actors.map(actor => actor.id)).toEqual(actors.map(actor => actor.model.id));
      const plan = planStageDialogueFrame(ctx, request, viewport, "webgl");
      if (!plan) throw new Error("온실 대화 구도 누락");
      expect(plan.models[0]).toBe(customModels[0]);
      for (const i of [1, 2]) {
        expect(plan.models[i].position).not.toEqual(customModels[i].position);
        expect(plan.models[i].pose).toBeDefined();
        expect(plan.models[i].pose).toEqual(customModels[i].pose);
      }
    }
  });
  it("장소의 이동·회전·크기를 따라 서고 서로 바라보며 가로와 세로 양쪽에 얼굴이 들어온다", async () => {
    const actors = [await dialogueActor("romance-female", 0), await dialogueActor("romance-male", 1)];
    const metrics = actors.map(({ root }) => measureStudioBg3dPlacementAsset(root));
    const venues = [...locations, ...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE];
    // 배경의 세부 컷과 달리 자동 대화는 인물 눈높이에서 시작한다.
    const dialogueEyes = new Map<string, Point>([
      ["coastal_signal_station.glb", [1.2786, 3.34, 0.2763]],
      ["rofan_imperial_palace_hall_balcony.glb", [-6.65, 1.6, 4.8]],
    ]);
    for (const { fileName } of venues) {
      const { ctx, request, customModels, viewport, world } = await dialogueSpace(fileName, actors);
      const eye = dialogueEyes.get(fileName.replace(/-mobile\.glb$/u, ".glb"));
      for (const viewportAspect of [1.6, 375 / 812]) {
        const result = planStageDialogueFrame(ctx, request, { ...viewport, viewportAspect }, "webgl");
        if (!result) throw new Error(fileName + " " + viewportAspect);
        expect(result.models[0]).toBe(customModels[0]);
        const { view } = result;
        if (eye) expect(new Vector3(...view.position).distanceTo(new Vector3(...world(eye))), fileName).toBeLessThan(0.001);
        const camera = new PerspectiveCamera(view.fovDegrees, viewportAspect, view.nearClip, 500);
        camera.position.fromArray(view.position);
        camera.lookAt(...view.target);
        camera.updateMatrixWorld();
        const people = result.models.slice(1);
        const feet = people.map((model, i) => new Vector3(...metrics[i].localInsertionPoint).multiplyScalar(model.scale[0])
          .applyAxisAngle(new Vector3(0, 1, 0), model.rotation[1]).add(new Vector3(...model.position)));
        for (const [i, person] of people.entries()) {
          const forward = new Vector3(Math.sin(person.rotation[1]), 0, Math.cos(person.rotation[1]));
          const toPartner = feet[1 - i].clone().sub(feet[i]).setY(0).normalize();
          expect(forward.dot(toPartner), fileName).toBeCloseTo(1, 4);
          const face = feet[i].clone();
          face.y += metrics[i].size[1] * person.scale[1] * 0.91;
          face.project(camera);
          // 배경 전경이 중심인 세부 구도를 그대로 사용하면 대화 중인 두 얼굴이 너무 작아진다.
          const foot = feet[i].clone().project(camera);
          if (viewportAspect > 1) expect(face.y - foot.y, fileName).toBeGreaterThan(1.26);
          expect(Math.abs(face.z), fileName).toBeLessThan(1);
          expect(Math.abs(face.x), fileName).toBeLessThan(0.94);
          expect(Math.abs(face.y), fileName).toBeLessThan(0.94);
        }
      }
    }
  }, 60_000);

  it("이동하거나 감춘 인물, 다른 장소, 로딩 실패, 추가 소품이 있으면 이전 구도로 덮지 않는다", async () => {
    const actors = [await dialogueActor("romance-female", 0), await dialogueActor("romance-male", 1)];
    const { ctx, request, customModels, viewport } = await dialogueSpace("botanical_glasshouse.glb", actors);
    const [room, a, b] = customModels;
    const plan = () => planStageDialogueFrame(ctx, request, viewport, "webgl");
    const perspective = plan()!.view;
    const orthographic = planStageDialogueFrame(ctx, request, {
      ...viewport, view: { ...viewport.view, projection: "orthographic" },
    }, "webgl")!.view;
    const distance = new Vector3(...perspective.position).distanceTo(new Vector3(...perspective.target));
    expect(orthographic.orthographicHeight).toBeCloseTo(2 * distance * Math.tan(perspective.fovDegrees * Math.PI / 360), 5);
    expect(orthographic.target).toEqual(perspective.target);
    expect(stageDialogueFrameRequest(ctx, [room, a, { ...b, locked: true }])).toBeUndefined();
    expect(stageDialogueFrameRequest(ctx, [room, { ...a, visible: false }, b])).toBeUndefined();
    expect(stageDialogueFrameRequest(ctx, [room, a, b, createBgCustomModelInstance("table", 3)])).toBeUndefined();
    expect(planStageDialogueFrame(ctx, request, { ...viewport, viewportAspect: 0 })).toBeUndefined();
    ctx.failedCloneIds.add(b.id);
    expect(plan()).toBeUndefined();
    ctx.failedCloneIds.clear();
    const live = ctx.physicsRuntimeSourceRef.current;
    ctx.physicsRuntimeSourceRef.current = { ...live, customModels: [room, { ...a, position: [1, 0, 1] }, b] };
    expect(plan()).toBeUndefined();
    ctx.physicsRuntimeSourceRef.current = live;
    ctx.attachmentByStorageModelIdRef.current.set(room.modelId, { hash: locations.find(asset => asset.fileName === "coastal_signal_station.glb")!.sha256 });
    expect(plan()).toBeUndefined();
  });
});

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
    "rofan_imperial_palace_hall_balcony.glb",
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
        const project = (y: number) => new Vector3(point[0], point[1] + y, point[2]).project(camera);
        const feet = project(0.08), head = project(1.85);
        for (const ndc of [feet, head]) {
          expect(Math.abs(ndc.x)).toBeLessThan(1);
          expect(Math.abs(ndc.y)).toBeLessThan(1);
          expect(Math.abs(ndc.z)).toBeLessThan(1);
        }
        // 발코니에서는 두 인물 각각 원고 높이의 절반 이상을 차지해야 한다.
        if (fileName === "rofan_imperial_palace_hall_balcony.glb") expect(head.y - feet.y).toBeGreaterThan(1);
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

  it("인물을 받는 도중 장소를 실행 취소하면 빈 장면에 인물을 뒤늦게 추가하지 않는다", async () => {
    const { host } = await scene("botanical_glasshouse.glb");
    const source = { current: { customModels: host.customModels } };
    let downloaded = 0;
    let inserted = false;
    const result = await importStageActors(
      { ...host, physicsRuntimeSourceRef: source, importMarketplaceModelFiles: async () => { inserted = true; return true; } },
      [{ entry: STUDIO_STAGE_POSE_MANNEQUIN_CATALOG[0] }],
      async input => {
        const file = readFileSync(new URL("../../../../public" + new URL(String(input), "https://toonstudio.test").pathname, import.meta.url));
        downloaded += 1;
        source.current = { customModels: [] };
        return new Response(Uint8Array.from(file));
      },
    );
    expect(downloaded).toBe(1);
    expect(result).toBe(false);
    expect(inserted).toBe(false);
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

    // 수동으로 전경 바깥을 보고 있을 때도 외부 GLB에 같은 넓은 컷 안내를 제공한다.
    const wide = frame(asset.camera), [x, y, z] = wide.position;
    const away = x < frame(asset.detailCamera!).position[0] ? -3 : 3;
    const manual = { ...wide, position: [x + away, y, z] as const };
    host.viewportApiRef.current.readView = () => manual;
    const guest = findStageActorSpace(host, 1.7);
    expect(guest?.revealRoomId).toBe("room");
    expect(guest?.position?.[0]).toBeCloseTo(world(marks.wide.solo)[0]);
    expect(host.viewportApiRef.current.readView()).toBe(manual);
  });
});
