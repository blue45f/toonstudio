import { Group, MathUtils, Object3D, PerspectiveCamera, Quaternion, Scene, SkinnedMesh, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  normalizeStudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { loadStageActor, loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import { planStageGuestGaze } from "./studio-stage-guest-gaze";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { commitStagePairGaze, type StagePairGazeRequest } from "./studio-stage-pair-gaze";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { findStageWebtoonSkin, measureStageSeatSupport, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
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
function measure({ root, joints, entry }: Actor, model: BgCustomModelInstance) {
  const copy = clone(root);
  const skin = findStageWebtoonSkin(copy);
  if (!skin) throw new Error("웹툰 스킨이 없습니다.");
  const controller = createStudioBg3dThreePoseController(copy);
  const head = joints.find(joint => joint.name.endsWith("Head"));
  if (!head) throw new Error("배역의 머리 관절이 없습니다.");
  const bone = skin.body.skeleton.bones[head.jointIndex];
  const inverseRest = bone.matrixWorld.clone().invert().multiply(copy.matrixWorld);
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
  else throw new Error("검사할 눈 중심이 없습니다.");
  const body = skin.body.skeleton.bones.filter(item => !/(?:Neck|Head|Crown)$/u.test(item.name));
  const result = {
    center: center.applyMatrix4(deformation),
    forward: new Vector3(0, 0, 1).transformDirection(deformation),
    unchanged: {
      body: body.map(item => item.matrixWorld.toArray()),
      seat: measureStageSeatSupport(copy), floor: measureStageWebtoonSoleY(skin),
    },
  };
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
