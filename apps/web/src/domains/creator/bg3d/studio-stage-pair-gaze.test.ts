import { Box3, Group, MathUtils, Object3D, PerspectiveCamera, Quaternion, Raycaster, Scene, SkinnedMesh, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { computeAutoFitScale, createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { resolveStageCameraShot, resolveStageCameraSubjects, type StageCameraHost } from "./studio-bg3d-camera-composition";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dCameraSettings,
  normalizeStudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { loadStageActor, loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { stageBodyRig } from "./studio-stage-body-rig";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import { planStageGuestGaze } from "./studio-stage-guest-gaze";
import { planStageHandProp } from "./studio-stage-hand-prop";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { commitStagePairGaze, type StagePairGazeRequest } from "./studio-stage-pair-gaze";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { findStageWebtoonSkin, measureStageSeatSupport, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { readStageFaceViewDirection } from "./studio-stage-face-view";
import { stageWebtoonEyeOffset } from "./studio-stage-webtoon-eyes";
import { WEBTOON_STAGE_CAST, WEBTOON_STAGE_SCENES, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";
import { WORKSHOP_CAST } from "./studio-stage-workshop";

async function actor(name: Parameters<typeof loadStageActor>[0], profile: "desktop" | "mobile",
  index: number, seated: boolean, weight = 1) {
  const { root, entry } = await loadStageActor(name, profile);
  root.scale.setScalar(1.18);
  const joints = collectStudioBg3dThreeJoints(root);
  const model = createBgCustomModelInstance(entry.id, index, [0.85, 0.85, 0.85]);
  const sign = index ? -1 : 1;
  model.position = [-0.73 * sign, seated ? -0.4 : 0, 0];
  model.rotation[1] = sign * 1.25;
  const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === (seated ? "chair-seated" : "dialogue-explain"));
  if (!preset) throw new Error("배역 포즈를 읽지 못했습니다.");
  const changes = buildStagePoseJointOverrides(joints, preset);
  const pose = normalizeStudioBg3dPoseLayer({
    enabled: true, weight, joints: changes.map(item => ({ jointKey: item.jointKey, rotationOffset: item.rotation })),
  });
  if (!pose) throw new Error("배역 포즈를 적용할 수 없습니다.");
  model.pose = pose;
  const contentHash = `sha256:${entry.sha256}` as const;
  return { root, entry, model, joints, contentHash };
}
type Actor = Awaited<ReturnType<typeof actor>>;

/** 원고의 관절을 실제 Three 복제본에 입히고 바인드 자세에서 얼굴이 향하던 +Z 방향의 변화를 잰다. */
function measure({ root, joints, entry, contentHash }: Actor, model: BgCustomModelInstance,
  inspect?: (group: Group, center: Vector3, forward: Vector3) => void) {
  const rig = stageBodyRig(root, contentHash, model.bodyProportions);
  if (!rig) throw new Error("배역의 체형을 확인할 수 없습니다.");
  const copy = clone(rig);
  const skin = findStageWebtoonSkin(copy);
  if (!skin) throw new Error("웹툰 스킨이 없습니다.");
  const controller = createStudioBg3dThreePoseController(copy);
  const head = joints.find(joint => joint.name.endsWith("Head"));
  if (!head) throw new Error("배역의 머리 관절이 없습니다.");
  const bone = skin.body.skeleton.bones[head.jointIndex];
  // 원본 머리를 기준으로 변형을 재야 조절한 머리 배율이 역행렬에서 상쇄되지 않는다.
  const rest = rig === root ? bone : findStageWebtoonSkin(root)?.body.skeleton.bones[head.jointIndex];
  if (!rest) throw new Error("원본 머리 관절이 없습니다.");
  const inverseRest = rest.matrixWorld.clone().invert().multiply(copy.matrixWorld);
  controller.applyFromRestPose(model.pose);
  const group = new Group();
  group.position.fromArray(model.position);
  group.rotation.set(...model.rotation);
  group.scale.fromArray(model.scale);
  group.add(copy);
  group.updateMatrixWorld(true);
  const deformation = bone.matrixWorld.clone().multiply(inverseRest);
  const center = new Vector3(...head.restPosition);
  // 원본 정면의 두 홍채 중심에서 독립적으로 잰 머리 원점과의 거리(m).
  if (entry.id === "webtoon-taeoh") center.add(new Vector3(0, 0.106, 0.107));
  else if (entry.id === "webtoon-haeri") center.add(new Vector3(-0.009, 0.0547, 0.0974));
  else {
    const offset = stageWebtoonEyeOffset("sha256:" + entry.sha256);
    if (!offset) throw new Error("검사할 눈 중심이 없습니다.");
    center.add(offset);
  }
  const body = skin.body.skeleton.bones.filter(item => !/(?:Neck|Head|Crown)$/u.test(item.name));
  const result = {
    front: readStageFaceViewDirection(skin.body),
    center: center.applyMatrix4(deformation),
    forward: new Vector3(0, 0, 1).transformDirection(deformation),
    unchanged: {
      body: body.map(item => item.matrixWorld.toArray()),
      seat: measureStageSeatSupport(copy), floor: measureStageWebtoonSoleY(skin),
    },
  };
  inspect?.(group, result.center, result.forward);
  skin.body.skeleton.dispose();
  return result;
}

type Subject = Pick<Actor, "model" | "root" | "contentHash" | "joints">;

function setup(a: Subject, b: Subject, extra: BgCustomModelInstance[] = []) {
  const original = { primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, customModels: [a.model, ...extra, b.model] };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(original));
  const physicsRuntimeSourceRef = { current: original };
  const commit = vi.fn<Parameters<typeof commitStagePairGaze>[0]["commitImmediateHistoryTransition"]>(
    (primitives, customModels, document, before, options) => {
      if (!before) throw new Error("이전 장면이 필요합니다.");
      commitStudioBg3dHistoryTransition(refs, {
        before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options?.commandId,
      });
    });
  const cache = new Map([a, b].map(item => [studioBg3dModelCacheKey(item.model.modelId, "webgl"), {
    root: item.root, joints: item.joints, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    record: { id: item.model.modelId, contentHash: item.contentHash },
  }] as const));
  const host = {
    blocked: false, physicsRuntimeSourceRef, modelRootCacheRef: { current: cache }, commitImmediateHistoryTransition: commit,
    replaceCanonicalDocumentState: vi.fn(({ customModels }: { customModels: BgCustomModelInstance[] }) => {
      physicsRuntimeSourceRef.current = { ...original, customModels };
    }),
  };
  const subject = ({ model, contentHash }: Subject) => ({ id: model.id, modelId: model.modelId, contentHash });
  const request = { actors: [subject(a), subject(b)] } satisfies StagePairGazeRequest;
  return { host, request, original, refs, commit, live: physicsRuntimeSourceRef };
}

type Side = "left" | "right";

function instance(model: BgCustomModelInstance) {
  const node = new Group();
  node.position.fromArray(model.position);
  node.rotation.set(...model.rotation);
  node.scale.fromArray(model.scale);
  return node;
}

async function heldScene(name: WebtoonStageActor, profile: "desktop" | "mobile", side: Side, kind: "phone" | "bouquet", scale = 1) {
  const person = await actor(name, profile, 0, false);
  person.model.pose = undefined;
  const extra: BgCustomModelInstance[] = [];
  async function grip(type: "phone" | "bouquet" | "cup", hand: Side) {
    const asset = STAGE_GRIP_CATALOG.find(item => item.kind === type);
    if (!asset) throw new Error("손 소품 원본이 없습니다.");
    const { entry } = asset;
    const { root } = await loadStageMesh(entry.assetUrl);
    const size = new Box3().setFromObject(root, true).getSize(new Vector3());
    // 고정 점을 복사하지 않고 유리 면과 작약 상단을 실제 삼각형에 쏜 광선으로 확인한다.
    const ray = type === "phone"
      ? new Raycaster(new Vector3(0, size.y / 2, 1), new Vector3(0, 0, -1))
      : new Raycaster(new Vector3(0, 1, -0.04), new Vector3(0, -1, 0));
    const point = type === "cup" ? new Vector3() : ray.intersectObject(root, true)[0]?.point;
    if (!point) throw new Error("소품의 시선 목표를 찾지 못했습니다.");
    root.scale.setScalar(computeAutoFitScale(size.toArray()));
    const model = createBgCustomModelInstance(entry.id, extra.length + 1);
    model.scale.fill(1 / root.scale.x);
    const prop = { model, entry, root, joints: [], contentHash: `sha256:${entry.sha256}` as const };
    const { host } = setup(person, prop, extra);
    const command = {
      actorId: person.model.id, actorModelId: person.model.modelId, propId: model.id, propModelId: model.modelId, assetId: entry.id, hand,
    };
    const pair = planStageHandProp(host, command);
    if (!pair) throw new Error(name + " " + type + " 손에 들기 실패");
    person.model = pair[0];
    return { ...prop, model: pair[1], point, command };
  }
  const cup = kind === "phone" ? await grip("cup", side === "left" ? "right" : "left") : undefined;
  if (cup) extra.push(cup.model);
  const held = await grip(kind, side);
  person.model.scale.fill(person.model.scale[0] * scale);
  const state = setup(person, held, extra);
  if (cup) state.host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(cup.model.modelId, "webgl"), {
    root: cup.root, joints: cup.joints, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    record: { id: cup.model.modelId, contentHash: cup.contentHash },
  });
  const readyCloneIds = new Set(state.original.customModels.map(item => item.id));
  const [who, what] = state.request.actors;
  const action = { mode: "held", actors: [who], target: { ...what, side } } satisfies StagePairGazeRequest;
  const parent = instance(person.model), child = instance(held.model);
  parent.add(child);
  const point = child.localToWorld(held.point.clone().multiplyScalar(held.root.scale.x));
  return { ...state, host: { ...state.host, readyCloneIds }, person, held, cup, point, action };
}

/** 시선 검사의 완성된 자세와 메시를 재사용해 같은 시점에서 얼굴과 소품의 잘림·가림을 확인한다. */
function checkHeldShot(
  root: Group, eyes: Vector3, front: Vector3, actor: Actor, model: BgCustomModelInstance,
  props: readonly Subject[], mobile: boolean, detail: string, checkTurn: boolean,
) {
  const objects = new Map<string, Object3D>([[model.id, root]]);
  const items = props.map(prop => {
    const item = instance(prop.model);
    item.add(prop.root.clone());
    root.add(item);
    objects.set(prop.model.id, item);
    return item;
  });
  root.updateMatrixWorld(true);
  const viewportAspect = mobile ? 375 / 812 : 1440 / 900;
  const initial = new Vector3(Math.sin(model.rotation[1]), 0, Math.cos(model.rotation[1]));
  const state: { view: StudioBg3dCameraSettings; viewportAspect: number } = {
    view: { position: initial.toArray(), target: [0, 0, 0], fovDegrees: 40, projection: "perspective" }, viewportAspect,
  };
  const host: StageCameraHost = {
    modelLibrary: [actor, ...props].map(item => ({ id: item.model.modelId, contentHash: item.contentHash })),
    customModels: [model, ...props.map(prop => prop.model)], readyCloneIds: new Set(objects.keys()),
    primitiveObjectsRef: { current: objects }, viewportApiRef: { current: { readFramingState: () => state } },
    sceneBaseDocument: { output: { exportAspectRatio: 4 / 5 } },
  };
  const subjects = resolveStageCameraSubjects(host, [model]);
  const shot = resolveStageCameraShot(host, subjects, "hands");
  if (!shot || shot.usedFullBodyFallback) throw new Error("얼굴과 양손을 찾지 못했습니다. " + detail);
  const view = shot.camera;
  const camera = new PerspectiveCamera(view.fovDegrees, viewportAspect, 0.01, 100);
  camera.position.fromArray(view.position);
  camera.lookAt(...view.target);
  camera.updateMatrixWorld(true);
  const axis = camera.position.clone().sub(new Vector3(...view.target)).normalize();
  const delta = MathUtils.radToDeg(front.angleTo(initial) - front.angleTo(axis));
  const note = JSON.stringify({ detail, delta, visibility: shot.portraitVisibility });
  expect(delta, note).toBeGreaterThanOrEqual(-1e-5);
  expect(MathUtils.radToDeg(axis.angleTo(initial)), note).toBeLessThanOrEqual(24.001);
  if (checkTurn) {
    expect(delta, note).toBeGreaterThan(2);
    state.view = view;
    const again = resolveStageCameraShot(host, subjects, "hands")?.camera;
    if (!again) throw new Error("같은 구도를 다시 담지 못했습니다.");
    expect(new Vector3(...again.position).distanceTo(camera.position), note).toBeLessThan(1e-6);
    expect(again.target).toEqual(view.target);

    // ‘아침 창가에서’의 시안 자리에 서윤을 세우고 왼손 휴대폰을 볼 때의 상대 시점이다.
    const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "window-call");
    const seat = scene?.members.find(member => member.model === "sian");
    if (!scene || !seat) throw new Error("창가 배역의 시점을 찾지 못했습니다.");
    const { position, target, fovDegrees } = scene.withCast;
    const start = new Vector3(...position).sub(new Vector3(...target))
      .applyAxisAngle(new Vector3(0, 1, 0), model.rotation[1] - seat.rotationYRadians).normalize();
    state.view = { position: start.toArray(), target: [0, 0, 0], projection: "perspective", fovDegrees };
    const windowView = resolveStageCameraShot(host, subjects, "hands")?.camera;
    if (!windowView) throw new Error("창가에서 손과 얼굴을 담지 못했습니다.");
    const eyeLine = new Vector3(...windowView.position).sub(eyes);
    expect(MathUtils.radToDeg(front.angleTo(start) - front.angleTo(eyeLine)), note).toBeGreaterThan(8);
    expect(windowView.fovDegrees).toBe(fovDegrees);
    const ray = new Raycaster(eyes, eyeLine.clone().normalize(), 0.01, eyeLine.length());
    expect(ray.intersectObjects(items, true), note).toHaveLength(0);
  }
  // 컷과 뷰포트가 동시에 담는 범위 안에 눈과 소품 끝까지 남아야 한다.
  const check = (p: Vector3) => {
    const clip = p.project(camera);
    expect(Math.abs(clip.x), note).toBeLessThan(Math.min(1, 0.8 / viewportAspect));
    expect(Math.abs(clip.y), note).toBeLessThan(Math.min(1, viewportAspect / 0.8));
    expect(Math.abs(clip.z), note).toBeLessThan(1);
  };
  check(eyes.clone());
  for (const item of items) {
    const { min, max } = new Box3().setFromObject(item, true);
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      check(new Vector3(x, y, z));
    }
  }
  const ray = new Raycaster(camera.position, eyes.clone().sub(camera.position).normalize(), 0.01, camera.position.distanceTo(eyes));
  expect(ray.intersectObjects(items, true), note).toHaveLength(0);
}

describe("선택한 손의 소품 바라보기", () => {
  const cast = WEBTOON_STAGE_CAST.flatMap(name =>
    (["desktop", "mobile"] as const).flatMap(profile =>
      (["left", "right"] as const).map(side => ({ name, profile, side }))));
  it.each(cast)("$name · $profile · $side 휴대폰을 보고도 반대편 커피와 양손을 유지한다", async ({ name, profile, side }) => {
    const { host, action, person, point, live, original, commit, refs, held, cup } = await heldScene(name, profile, side, "phone");
    const before = measure(person, person.model);
    expect(commitStagePairGaze(host, action)).toBe("applied");
    const placed = live.current.customModels;
    if (!cup) throw new Error("반대 손에 커피가 없습니다.");
    const after = measure(person, placed[0], (root, eyes, front) => {
      checkHeldShot(root, eyes, front, person, placed[0], [held, cup], profile === "mobile",
        [name, profile, side].join(" "), name === "seoyun" && side === "left");
    });
    const error = (face: typeof before) => MathUtils.radToDeg(face.forward.angleTo(point.clone().sub(face.center)));
    const detail = JSON.stringify({ name, profile, side, before: error(before), after: error(after) });
    expect(error(after), detail).toBeLessThan(0.1);
    if (!after.front) throw new Error("얼굴을 마주 볼 각도를 구하지 못했습니다. " + detail);
    expect(MathUtils.radToDeg(after.forward.angleTo(after.front)), detail).toBeLessThan(0.01);
    expect(point.distanceTo(after.center), detail).toBeGreaterThanOrEqual(0.2);
    expect(error(after), detail).toBeLessThan(error(before) / 2);
    expect(Math.abs(MathUtils.radToDeg(Math.asin(after.forward.y))), detail).toBeLessThanOrEqual(38.01);
    expect(after.unchanged).toEqual(before.unchanged);
    expect(placed).toHaveLength(3);
    for (const i of [1, 2]) expect(placed[i]).toBe(original.customModels[i]);
    expect(live.current.document.camera).toBe(original.document.camera);
    expect(commitStagePairGaze(host, action)).toBe("unchanged");
    expect(commit).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(original.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(placed);
    if (cup && name === "taeoh") reopenStageActors(placed, [person.entry, cup.entry, held.entry]);
  });

  it.each([0.25, 3])("인물과 작약을 함께 %s배로 바꿔도 꽃잎을 향하고 손을 옮긴 뒤 이전 요청을 거절한다", async scale => {
    const { host, action, person, held, point, live, commit } = await heldScene("taeoh", "desktop", "left", "bouquet", scale);
    expect(commitStagePairGaze(host, action)).toBe("applied");
    const placed = live.current.customModels[0];
    const after = measure(person, placed, (root, eyes, front) => {
      checkHeldShot(root, eyes, front, person, placed, [held], false, "작약 " + scale, false);
    });
    expect(MathUtils.radToDeg(after.forward.angleTo(point.sub(after.center)))).toBeLessThan(0.1);
    const pair = planStageHandProp(host, { ...held.command, hand: "right" });
    if (!pair) throw new Error("오른손으로 작약을 옮길 수 없습니다.");
    live.current = { ...live.current, customModels: [...pair] };
    expect(commitStagePairGaze(host, action)).toBe("blocked");
    expect(commit).toHaveBeenCalledOnce();
    const right = { ...action.target, side: "right" } as const;
    expect(commitStagePairGaze(host, { ...action, target: right })).toBe("applied");
  });

  it("휴대폰이 15cm보다 가까운 경우와 1m 넘게 떨어져도 38도 한도로 볼 수 없는 경우를 구분한다", async () => {
    const person = await actor("taeoh", "mobile", 0, false);
    person.model.rotation = [0, 0, 0];
    person.model.pose = undefined;
    const { center } = measure(person, person.model);
    const screen = { held: true, screenNormal: new Vector3(0, 0, -1) } as const;
    const target = (y: number, z: number) => center.clone().add(new Vector3(0, y, z));
    expect(planStageGuestGaze(person, target(0, 0.145).toArray(), screen)).toBe("distance");
    expect(planStageGuestGaze(person, target(0, 0.17).toArray(), screen)).toMatchObject({ id: person.model.id });
    expect(planStageGuestGaze(person, target(0, 0.17).toArray(), { held: true })).toBe("distance");
    expect(planStageGuestGaze(person, target(-1, 0.42).toArray(), screen)).toBe("turn");
    const point = target(-0.62, 0.57);
    const model = planStageGuestGaze(person, point.toArray(), screen);
    if (typeof model === "string") throw new Error(model);
    const after = measure(person, model);
    const remaining = MathUtils.radToDeg(after.forward.angleTo(point.sub(after.center)));
    expect(MathUtils.radToDeg(Math.asin(after.forward.y))).toBeCloseTo(-38, 3);
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(12);
  });

  it("화면이 뒤를 향하거나 이전 손·다른 원본·숨긴 소품을 지정하면 정본과 이력을 그대로 둔다", async () => {
    const { host, action, person, held, cup, original, live, commit } = await heldScene("haeri", "mobile", "right", "phone");
    if (!cup) throw new Error("반대 손에 커피가 없습니다.");
    const { target } = action;
    for (const other of [
      { ...target, modelId: "replaced" }, { ...target, contentHash: cup.contentHash }, { ...target, side: "left" },
      { ...target, id: person.model.id }, { id: cup.model.id, modelId: cup.model.modelId, contentHash: cup.contentHash, side: "left" },
    ] as const) expect(commitStagePairGaze(host, { ...action, target: other })).toBe("blocked");
    const onlyActor = new Set([person.model.id]);
    for (const change of [
      { blocked: true }, { failedCloneIds: new Set([held.model.id]) }, { readyCloneIds: onlyActor },
      { readyCloneIds: new Set([held.model.id]) }, { effectivelyVisibleLayerIds: onlyActor },
    ]) expect(commitStagePairGaze({ ...host, ...change }, action)).toBe("blocked");
    const replace = (change: Partial<BgCustomModelInstance>) => {
      live.current = { ...original, customModels: [person.model, cup.model, { ...held.model, ...change }] };
    };
    for (const change of [
      { parentId: cup.model.id }, { handGrip: undefined }, { visible: false }, { locked: true },
      { linkedSourceId: "other" }, { scale: [1, 1, 2] }, { rotation: [0, NaN, 0] },
    ] satisfies Partial<BgCustomModelInstance>[]) {
      replace(change);
      expect(commitStagePairGaze(host, action)).toBe("blocked");
    }
    replace({ rotation: [0, 0, 0] });
    expect(commitStagePairGaze(host, action)).toBe("turn");
    replace({ position: [0, 1, -1] });
    expect(commitStagePairGaze(host, action)).toBe("turn");
    replace({ position: [0, -1, 0.5] });
    expect(commitStagePairGaze(host, action)).toBe("turn");
    expect(commit).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });
});

async function linkedScene() {
  const guest = await dialogueActor("academy-male", 0);
  guest.model.rotation[1] = MathUtils.degToRad(52);
  const other = await dialogueActor("romance-female", 1);
  const { host, request, ...history } = setup(guest, other, [createBgCustomModelInstance("bus-stop", 2)]);
  const [actor] = createStudioShared3dSceneSession([{
    elementId: "lead", label: "루미", scene: createStudioVrmSceneDocument(),
    stageTransform: { position: [0.4, 0.1, 0], rotationY: -1 },
  }]).characters;
  const lead = { ...actor, placementAuthority: "stage-override" as const };
  const scene = new Scene(), camera = new PerspectiveCamera(), root = new Group();
  scene.add(camera, root);
  root.userData.studioShared3dCharacterElementId = lead.elementId;
  root.position.fromArray(lead.stageTransform.position);
  root.rotation.y = lead.stageTransform.rotationY;
  const leftEye = new Object3D(), rightEye = new Object3D();
  leftEye.position.set(-0.035, 1.23, 0.06);
  rightEye.position.set(0.035, 1.23, 0.06);
  root.add(leftEye, rightEye);
  rememberStagePortraitRig(root, { getRawBoneNode: slot => slot === "leftEye" ? leftEye : slot === "rightEye" ? rightEye : null });
  const unregister = registerStudioSixPassActor(root, lead);
  const statuses = { [lead.runtimeKey]: "ready" as const };
  const linkedHost = {
    captureRef: { current: { adapter: null, camera } }, sharedCharacters: [lead], sharedCharacterStatuses: statuses,
    sharedCharacterCaptureStatusFenceRef: { current: statuses }, sharedCharacterCaptureElementIds: [lead.elementId],
  };
  const { elementId, placementHash, sourceHash } = lead;
  const action = { mode: "linked", actors: [request.actors[0]], target: { elementId, placementHash, sourceHash } } satisfies StagePairGazeRequest;
  return {
    ...history, guest, lead, camera, root, unregister, action,
    host: { ...host, linkedHost, readyCloneIds: new Set([guest.model.id]) },
  };
}

describe("원고 인물을 바라보는 객원", () => {
  it("첫 배치에서만 키 차이가 크면 위아래 각도를 제한하고 상대를 향하는 좌우 방향은 보존한다", async () => {
    const guest = await dialogueActor("academy-male", 0);
    guest.model.position = [0, 0, 0];
    guest.model.rotation = [0, 0, 0];
    guest.model.pose = undefined;
    const controller = createStudioBg3dThreePoseController(guest.root);
    const head = guest.root.getObjectByName("mixamorigHead"), left = guest.root.getObjectByName("TS_EyeL");
    const right = guest.root.getObjectByName("TS_EyeR");
    if (!head || !left || !right) throw new Error("머리와 눈 관절이 필요합니다.");
    for (const y of [-3, 5]) {
      const target = new Vector3(0.6, y, 0.95);
      expect(planStageGuestGaze(guest, target.toArray())).toBe("distance");
      const placed = planStageGuestGaze(guest, target.toArray(), { clampPitch: true });
      if (typeof placed === "string") throw new Error(placed);
      controller.applyFromRestPose(placed.pose);
      const eyes = left.getWorldPosition(new Vector3()).lerp(right.getWorldPosition(new Vector3()), 0.5)
        .multiply(new Vector3(...placed.scale));
      const sight = new Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new Quaternion()));
      expect(MathUtils.radToDeg(Math.asin(sight.y))).toBeCloseTo(Math.sign(y) * 38, 3);
      expect(MathUtils.radToDeg(sight.setY(0).angleTo(target.sub(eyes).setY(0)))).toBeLessThan(0.1);
      controller.restoreRestPose();
    }
    expect(planStageGuestGaze(guest, [0.5, 5, -1], { clampPitch: true })).toBe("turn");
  });

  it("고개만 한 번 기록하고 되돌리기·다시 실행에서도 원고와 나머지 배역·장소·카메라를 지킨다", async () => {
    const { host, action, guest, lead, camera, original, refs, live, commit } = await linkedScene();
    const previous = structuredClone(original.customModels), source = structuredClone(lead);
    const cameraMatrix = camera.matrix.clone();
    expect(commitStagePairGaze(host, action)).toBe("applied");
    const placed = live.current.customModels;
    const turns = new Set(guest.joints.filter(j => /(?:Neck|Head)$/u.test(j.name)).map(j => j.key));
    const untouched = (model: BgCustomModelInstance) => model.pose?.joints.filter(j => !turns.has(j.jointKey));
    expect(placed[0].pose).not.toEqual(previous[0].pose);
    expect(untouched(placed[0])).toEqual(untouched(previous[0]));
    expect({ ...placed[0], pose: previous[0].pose }).toEqual(previous[0]);
    expect(placed[1]).toBe(original.customModels[1]);
    expect(placed[2]).toBe(original.customModels[2]);
    expect(commitStagePairGaze(host, action)).toBe("unchanged");
    expect(commit).toHaveBeenCalledOnce();
    expect(commit.mock.calls[0][4]?.commandId).toBe("studio.bg3d.guest.gaze");
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(previous);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(placed);
    expect(original.customModels).toEqual(previous);
    expect(live.current.document).toBe(original.document);
    expect(camera.matrix).toEqual(cameraMatrix);
    expect(lead).toEqual(source);
  });

  it("원본·배치·실제 등록 골격, 로딩 상태와 촬영 여부 중 하나라도 바뀌면 중단한다", async () => {
    const { host, action, lead, root, unregister, commit } = await linkedScene();
    const changed = { [lead.runtimeKey]: "loading" as const };
    type Linked = NonNullable<Parameters<typeof commitStagePairGaze>[0]["linkedHost"]>;
    for (const patch of [
      { sharedCharacters: [] }, { sharedCharacters: [lead, lead] }, { sharedCharacters: [{ ...lead, locked: true }] },
      { sharedCharacters: [{ ...lead, runtimeKey: "stale" }] },
      { sharedCharacters: [{ ...lead, stageTransform: { ...lead.stageTransform, rotationY: 0 } }] },
      { sharedCharacterCaptureElementIds: [] }, { sharedCharacterStatuses: changed },
      { sharedCharacterCaptureStatusFenceRef: { current: changed } },
      { captureRef: { current: { adapter: null, camera: null } } },
    ] satisfies Partial<Linked>[]) {
      expect(commitStagePairGaze({ ...host, linkedHost: { ...host.linkedHost, ...patch } }, action)).toBe("blocked");
    }
    for (const patch of [{ elementId: "switched" }, { placementHash: "stale" }, { sourceHash: "stale" }]) {
      expect(commitStagePairGaze(host, { ...action, target: { ...action.target, ...patch } })).toBe("blocked");
    }
    root.visible = false;
    expect(commitStagePairGaze(host, action)).toBe("blocked");
    root.visible = true;
    unregister?.();
    expect(commitStagePairGaze(host, action)).toBe("blocked");
    registerStudioSixPassActor(root, { ...lead, sourceHash: "sha256:stale" });
    expect(commitStagePairGaze(host, action)).toBe("blocked");
    registerStudioSixPassActor(root, { ...lead, placementHash: "sha256:stale" });
    expect(commitStagePairGaze(host, action)).toBe("blocked");
    expect(commit).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });

  it("잠금·미준비·편집 중이거나 고개를 과하게 꺾어야 할 때는 다른 관절이나 이력을 건드리지 않는다", async () => {
    const { host, action, live, original, guest, root, commit } = await linkedScene();
    expect(commitStagePairGaze({ ...host, blocked: true }, action)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, readyCloneIds: new Set() }, action)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, failedCloneIds: host.readyCloneIds }, action)).toBe("blocked");
    for (const patch of [
      { locked: true }, { visible: false }, { linkedSourceId: "source" }, { modelId: "swapped" },
      { parentId: "bus-stop" }, { animation: DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK }, { scale: [1, 0, 1] }, { billboard: "camera" },
    ] satisfies Partial<BgCustomModelInstance>[]) {
      live.current = { ...original, customModels: [{ ...guest.model, ...patch }] };
      expect(commitStagePairGaze(host, action)).toBe("blocked");
    }
    live.current = { ...original, customModels: [{ ...guest.model, rotation: [0, -1.2, 0] }] };
    expect(commitStagePairGaze(host, action)).toBe("turn");
    live.current = { ...original, customModels: [{ ...guest.model, pose: { enabled: true, weight: 0.02, joints: [] } }] };
    expect(commitStagePairGaze(host, action)).toBe("pose");
    live.current = original;
    root.position.y = 4;
    expect(commitStagePairGaze(host, action)).toBe("distance");
    root.position.y = Number.NaN;
    expect(commitStagePairGaze(host, action)).toBe("blocked");
    expect(commit).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });
});

function readSeatedActor(actor: Subject, model: BgCustomModelInstance) {
  const copy = clone(actor.root);
  const group = new Group().add(copy);
  group.position.fromArray(model.position);
  group.rotation.set(...model.rotation);
  group.scale.fromArray(model.scale);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(model.pose);
  group.updateMatrixWorld(true);
  const node = (name: string) => {
    const found = group.getObjectByName(name);
    if (!found) throw new Error(name);
    return found;
  };
  const eye = node("TS_EyeL").getWorldPosition(new Vector3()).lerp(node("TS_EyeR").getWorldPosition(new Vector3()), 0.5);
  const forward = new Vector3(0, 0, 1).applyQuaternion(node("mixamorigHead").getWorldQuaternion(new Quaternion()));
  const body: number[][] = [];
  copy.traverse(item => {
    if (/^mixamorig(?:Hips|Spine|.*(?:Hand|Foot|Arm|Leg))/u.test(item.name)) body.push(item.matrixWorld.toArray());
  });
  return { eye, forward, fixed: { body, seat: measureStageSeatSupport(copy) } };
}

it("마주 앉은 지후와 카시안의 손·발·좌판을 유지하고 시선만 한 번에 되돌린다", async () => {
  const a = await dialogueActor("academy-male", 0, "chair-seated");
  const b = await dialogueActor("rofan-duke", 1, "chair-seated");
  const table = createBgCustomModelInstance("table", 2);
  const { host, request, original, refs, commit, live } = setup(a, b, [table]);
  const before = [readSeatedActor(a, a.model), readSeatedActor(b, b.model)];
  const action = { ...request, mode: "gaze" } as const;
  expect(commitStagePairGaze(host, { ...request, mode: "dialogue" })).toBe("pose");
  expect(commitStagePairGaze(host, action)).toBe("applied");
  const placed = live.current.customModels;
  const after = [readSeatedActor(a, placed[0]), readSeatedActor(b, placed[2])];
  for (const i of [0, 1]) {
    expect(before[i].fixed.seat).not.toBeNull();
    expect(before[i].fixed.body.length).toBeGreaterThan(30);
    expect(after[i].fixed).toEqual(before[i].fixed);
    const aim = after[1 - i].eye.clone().sub(after[i].eye);
    expect(MathUtils.radToDeg(after[i].forward.angleTo(aim))).toBeLessThan(0.1);
  }
  expect(placed[1]).toBe(table);
  expect(commitStagePairGaze(host, action)).toBe("unchanged");
  expect(commit).toHaveBeenCalledOnce();
  expect(commit.mock.calls[0][4]?.commandId).toBe("studio.bg3d.pair.gaze");
  expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(original.customModels);
  expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(placed);
});

describe("대화 역할을 함께 바꾸는 명령", () => {
  it("인물 두 명의 팔·손끝·시선을 한 번에 기록하고 배역을 바꿔도 배경과 발 위치를 지킨다", async () => {
    const a = await dialogueActor("romance-female", 0), b = await dialogueActor("romance-male", 1);
    const room = createBgCustomModelInstance("room", 2);
    const { host, request, original, refs, commit, live } = setup(a, b, [room]);
    const scene = structuredClone(original.customModels);
    const speak: StagePairGazeRequest = { ...request, mode: "dialogue" };
    const reply: StagePairGazeRequest = { mode: "dialogue", actors: [request.actors[1], request.actors[0]] };
    expect(commitStagePairGaze(host, request)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, failedCloneIds: new Set([a.model.id]) }, speak)).toBe("blocked");
    expect(commitStagePairGaze(host, { ...speak, actors: [request.actors[0], { ...request.actors[1], contentHash: a.contentHash }] })).toBe("blocked");
    expect(commit).not.toHaveBeenCalled();
    expect(commitStagePairGaze(host, speak)).toBe("applied");
    const first = live.current.customModels;
    expect(commitStagePairGaze(host, speak)).toBe("unchanged");
    expect(commitStagePairGaze(host, reply)).toBe("applied");
    const second = live.current.customModels;
    expect(commitStagePairGaze(host, reply)).toBe("unchanged");
    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit.mock.calls[1][4]?.commandId).toBe("studio.bg3d.pair.dialogue");
    expect(first[1]).toBe(room);
    expect(second[1]).toBe(room);
    for (const i of [0, 2]) {
      expect(first[i].pose).not.toEqual(scene[i].pose);
      expect(second[i].pose).not.toEqual(first[i].pose);
      expect({ ...second[i], pose: scene[i].pose }).toEqual(scene[i]);
    }
    expect(original.customModels).toEqual(scene);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(first);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(scene);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(first);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(second);
  });
});

async function workshopActor(index: number, side: -1 | 1) {
  const entry = WORKSHOP_CAST[index];
  const { root } = await loadStageMesh(entry.assetUrl);
  root.scale.setScalar(1.25);
  const joints = collectStudioBg3dThreeJoints(root);
  expect(joints).toHaveLength(53);
  const base = joints.find(item => item.name === "Root");
  const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === (side < 0 ? "dialogue-explain" : "relaxed-stand"));
  if (!base || !preset) throw new Error("공방 인물의 기준 관절과 자세가 필요합니다.");
  const model = createBgCustomModelInstance(entry.id, index, [0.8, 0.8, 0.8]);
  model.position = [side * 0.61, 0, 0];
  model.rotation[1] = -side * 1.05;
  const changes = buildStagePoseJointOverrides(joints, preset);
  const pose = normalizeStudioBg3dPoseLayer({
    enabled: true, weight: 0.8, joints: [
      ...changes.map(item => ({ jointKey: item.jointKey, rotationOffset: item.rotation })),
      { jointKey: base.key, rotationOffset: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.07).toArray() },
    ],
  });
  if (!pose) throw new Error("공방 인물의 자세를 적용할 수 없습니다.");
  model.pose = pose;
  return { entry, root, joints, model, contentHash: `sha256:${entry.sha256}` as const };
}

/** 바인드 자세에서 잰 양쪽 홍채 중앙(m)을 화면 복제본의 실제 스킨 행렬로 옮긴다. */
function measureWorkshopGaze(actor: Awaited<ReturnType<typeof workshopActor>>, model: BgCustomModelInstance) {
  const centers = new Map([
    ["pottery-mentor", new Vector3(-0.002391, 1.579047, 0.075486)],
    ["gallery-runner", new Vector3(0.000637, 1.727816, 0.044185)],
    ["heroine-scribe", new Vector3(0.001246, 1.624746, 0.087025)],
  ]);
  const center = centers.get(actor.entry.id);
  const copy = clone(actor.root);
  const body = copy.getObjectByProperty("isSkinnedMesh", true);
  if (!center || !(body instanceof SkinnedMesh)) throw new Error("공방 인물의 얼굴 메시를 찾지 못했습니다.");
  const group = new Group().add(copy);
  group.position.fromArray(model.position);
  group.rotation.set(...model.rotation);
  group.scale.fromArray(model.scale);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(model.pose);
  group.updateMatrixWorld(true);
  const { bones, boneInverses } = body.skeleton;
  const head = bones.findIndex(bone => bone.name === "Head");
  const deformation = bones[head].matrixWorld.clone().multiply(boneInverses[head]);
  body.skeleton.dispose();
  return { center: center.applyMatrix4(deformation), forward: new Vector3(0, 0, 1).transformDirection(deformation) };
}

describe("공방 53관절 인물의 시선", () => {
  it.each([[0, 1], [1, 2], [2, 0]] as const)("두 사람의 목·머리만 돌려 눈을 맞추고 한 번에 되돌린다 · %i, %i", async (left, right) => {
    const a = await workshopActor(left, -1), b = await workshopActor(right, 1);
    const { host, request, live, original, commit, refs } = setup(a, b);
    const gaze = { ...request, mode: "gaze" } as const;
    expect(commitStagePairGaze(host, request)).toBe("blocked");
    expect(commitStagePairGaze(host, { ...request, mode: "dialogue" })).toBe("blocked");
    expect(commitStagePairGaze(host, gaze)).toBe("applied");
    const placed = live.current.customModels;
    const rendered = [measureWorkshopGaze(a, placed[0]), measureWorkshopGaze(b, placed[1])];
    for (const [i, subject] of [a, b].entries()) {
      const aim = rendered[1 - i].center.clone().sub(rendered[i].center);
      expect(MathUtils.radToDeg(rendered[i].forward.angleTo(aim))).toBeLessThan(0.1);
      const turns = new Set(subject.joints.filter(j => j.name === "Neck" || j.name === "Head").map(j => j.key));
      const fixed = (model: BgCustomModelInstance) => model.pose?.joints.filter(j => !turns.has(j.jointKey));
      expect(fixed(placed[i])).toEqual(fixed(subject.model));
      expect({ ...placed[i], pose: subject.model.pose }).toEqual(subject.model);
    }
    expect(commitStagePairGaze(host, gaze)).toBe("unchanged");
    expect(commit).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(original.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(placed);
    reopenStageActors(placed, [a.entry, b.entry]);
  });

  it("목표점은 바라보되 미등록 해시나 끊어진 골격은 거부한다", async () => {
    const guest = await workshopActor(0, -1);
    const point: [number, number, number] = [0.65, 1.8, 0.1];
    const turned = planStageGuestGaze(guest, point);
    if (typeof turned === "string") throw new Error(turned);
    const { center, forward } = measureWorkshopGaze(guest, turned);
    expect(MathUtils.radToDeg(forward.angleTo(new Vector3(...point).sub(center)))).toBeLessThan(0.1);
    expect(planStageGuestGaze({ ...guest, contentHash: "sha256:" + "0".repeat(64) }, point)).toBe("blocked");
    expect(planStageGuestGaze({ ...guest, joints: guest.joints.slice(1) }, point)).toBe("blocked");
    const joints = guest.joints.map(j => j.name === "Hips" ? { ...j, parentKey: null } : j);
    expect(planStageGuestGaze({ ...guest, joints }, point)).toBe("blocked");
  });
});

describe("웹툰 두 배역의 고개 맞추기", () => {
  it("몸통 길이와 머리 크기가 달라도 다시 연 두 배역의 실제 홍채 중심을 서로 바라본다", async () => {
    const a = await actor("taeoh", "mobile", 0, false), b = await actor("haeri", "mobile", 1, false);
    a.model.bodyProportions = { ...DEFAULT_STAGE_BODY_PROPORTIONS, torsoRatio: 1.08, headScale: 1.24 };
    b.model.bodyProportions = { ...DEFAULT_STAGE_BODY_PROPORTIONS, torsoRatio: 0.94, headScale: 0.86 };
    const { host, request, commit, live } = setup(a, b);
    expect(commitStagePairGaze(host, request)).toBe("applied");
    const placed = reopenStageActors(live.current.customModels, [a.entry, b.entry]);
    const eyes = [measure(a, placed[0]), measure(b, placed[1])];
    for (const [i, subject] of [a, b].entries()) {
      const delta = eyes[1 - i].center.clone().sub(eyes[i].center);
      expect(MathUtils.radToDeg(eyes[i].forward.angleTo(delta))).toBeLessThan(0.1);
      expect(placed[i].bodyProportions).toEqual(subject.model.bodyProportions);
      expect(collectStudioBg3dThreeJoints(subject.root)).toEqual(subject.joints);
    }
    expect(commitStagePairGaze(host, request)).toBe("unchanged");
    expect(commit).toHaveBeenCalledOnce();
  });

  it.each(["desktop", "mobile"] as const)("키가 다르고 한쪽만 앉은 두 사람의 얼굴을 맞추고 다른 관절과 소품을 보존한다 · %s", async profile => {
    const a = await actor("taeoh", profile, 0, true);
    const b = await actor("haeri", profile, 1, false, 0.6);
    const cup = createBgCustomModelInstance("cup", 2);
    const grip = planStageHandPropPose(a.root, a.model, cup, "cup", "right");
    if (!grip) throw new Error("오른손에 컵을 쥘 수 없습니다.");
    a.model = grip[0];
    const prop = { ...grip[1], parentId: a.model.id };
    const other = createBgCustomModelInstance(b.model.modelId, 3);
    const chair = createBgCustomModelInstance("chair", 4);
    b.model.scale = [0.81, 0.87, 0.83];
    const { host, request, original, refs, commit, live } = setup(a, b, [chair, prop, other]);
    const before = [measure(a, a.model), measure(b, b.model)];
    expect(before[0].unchanged.seat).not.toBeNull();
    expect(commitStagePairGaze(host, request)).toBe("applied");
    const placed = live.current.customModels;
    const after = [measure(a, placed[0]), measure(b, placed[4])];
    for (const i of [0, 1]) {
      const delta = after[1 - i].center.clone().sub(after[i].center);
      expect(MathUtils.radToDeg(after[i].forward.angleTo(delta))).toBeLessThan(0.1);
      expect(after[i].unchanged).toEqual(before[i].unchanged);
      expect(after[i].unchanged.body).toHaveLength(62);
      const index = i === 0 ? 0 : 4;
      expect({ ...placed[index], pose: original.customModels[index].pose }).toEqual(original.customModels[index]);
      expect(placed[index].pose?.weight).toBe(original.customModels[index].pose?.weight);
    }
    for (const i of [1, 2, 3]) expect(placed[i]).toBe(original.customModels[i]);
    for (let i = 0; i < 10; i++) expect(commitStagePairGaze(host, request)).toBe("unchanged");
    expect(commit).toHaveBeenCalledOnce();
    expect(host.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
    expect(live.current.document.camera).toBe(original.document.camera);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(original.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(placed);
    reopenStageActors([placed[0], placed[4]], [a.entry, b.entry]);
  });

  it("한 명이라도 잠김·교체·미지원·불가능한 각도면 두 사람과 이력을 모두 보존한다", async () => {
    const a = await actor("seoyun", "mobile", 0, true);
    const b = await actor("hyeon", "mobile", 1, false);
    const { host, request, original, commit, live } = setup(a, b);
    expect(commitStagePairGaze({ ...host, blocked: true }, request)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, backend: "webgpu" }, request)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, readyCloneIds: new Set([a.model.id]) }, request)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, failedCloneIds: new Set([b.model.id]) }, request)).toBe("blocked");
    const [left, right] = request.actors;
    expect(commitStagePairGaze(host, { actors: [left, left] })).toBe("blocked");
    expect(commitStagePairGaze(host, { actors: [left, { ...right, contentHash: left.contentHash }] })).toBe("blocked");
    expect(commitStagePairGaze(host, { actors: [left, { ...right, contentHash: "sha256:" + "a".repeat(64) }] })).toBe("blocked");
    for (const change of [
      { locked: true }, { linkedSourceId: "origin" }, { parentId: a.model.id }, { visible: false }, { modelId: "changed" },
      { animation: DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK }, { scale: [1, 0, 1] },
      { bodyProportions: { ...DEFAULT_STAGE_BODY_PROPORTIONS, headScale: 2 } },
    ] satisfies Partial<BgCustomModelInstance>[]) {
      live.current = { ...original, customModels: [a.model, { ...b.model, ...change }] };
      expect(commitStagePairGaze(host, request)).toBe("blocked");
    }
    live.current = { ...original, customModels: [a.model, { ...b.model, rotation: [0, 0, 0] }] };
    expect(commitStagePairGaze(host, request)).toBe("turn");
    live.current = { ...original, customModels: [a.model, { ...b.model, position: [0.73, 2, 0] }] };
    expect(commitStagePairGaze(host, request)).toBe("distance");
    live.current = { ...original, customModels: [a.model, { ...b.model, pose: { enabled: false, weight: 1, joints: [] } }] };
    expect(commitStagePairGaze(host, request)).toBe("pose");
    expect(commit).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });
});
