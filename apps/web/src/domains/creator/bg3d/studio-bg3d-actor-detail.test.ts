import { Box3, BoxGeometry, Group, Mesh, OrthographicCamera, PerspectiveCamera, Scene, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { readStageFaceViewDirection } from "./studio-stage-face-view";
import { resolveStageActorDetail, type StageActorDetailShot } from "./studio-bg3d-actor-detail";
import { createStageActorDetailFit } from "./studio-bg3d-actor-detail-fit";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { findStageWebtoonSkin, measureStageSeatSupport } from "./studio-stage-seat-support";
import { registerStageVrmHeldView } from "./studio-stage-vrm-details";

type Host = Parameters<typeof resolveStageActorDetail>[0];
const shots = ["figure", "sideView", "headshot", "leftHand", "rightHand"] as const;
const view: StudioBg3dCameraSettings = {
  position: [1.5, 2.3, 4.6], target: [0, 1.1, 0], up: [0.1, Math.sqrt(0.99), 0],
  fovDegrees: 46, projection: "perspective", zoom: 1.05, nearClip: 0.1, lensShift: [0.04, -0.035],
};

function framing(camera = view, ratio = 9 / 16, aspect = 16 / 9, height = 5) {
  const state = { view: camera, viewportAspect: aspect, orthographicFrustumAtZoomOne: { width: height * aspect, height } };
  return {
    sceneBaseDocument: { output: { exportAspectRatio: ratio } },
    viewportApiRef: { current: { readFramingState: () => state } },
  };
}

function fit(host: Host, shot: StageActorDetailShot) {
  const result = resolveStageActorDetail(host, shot);
  if (!result.ok) throw new Error(shot + " 구도 실패 " + result.reason);
  return result.camera;
}

async function mountProp(prop: BgCustomModelInstance) {
  const entry = STUDIO_STAGE_VERIFIED_PROP_PACK.find(item => item.id === prop.modelId);
  if (!entry) throw new Error("손 소품을 찾지 못했습니다.");
  const { root } = await loadStageMesh(entry.assetUrl);
  const group = new Group().add(root);
  group.position.set(...prop.position);
  group.rotation.set(...prop.rotation);
  group.scale.set(...prop.scale);
  return group;
}

async function stage(profile: "desktop" | "mobile") {
  const { root, entry } = await loadStageActor(profile === "desktop" ? "hajun" : "sian", profile);
  const initial = createBgCustomModelInstance("selected", 0);
  const phone = createBgCustomModelInstance("meshy-prop-handheld-smartphone", 0);
  const cup = createBgCustomModelInstance("meshy-prop-iced-coffee-cup", 0);
  const a = planStageHandPropPose(root, initial, phone, "phone", "left");
  const b = a && planStageHandPropPose(root, a[0], cup, "cup", "right");
  if (!a || !b) throw new Error("두 손에 소품을 배치할 수 없습니다.");
  const actor = b[0], left = { ...a[1], parentId: actor.id }, right = { ...b[1], parentId: actor.id };
  const other = createBgCustomModelInstance("selected", 1);
  const extra = clone(root);
  extra.position.x = -14;
  const controller = createStudioBg3dThreePoseController(root);
  controller.applyFromRestPose(actor.pose);
  const leftProp = await mountProp(left), rightProp = await mountProp(right);
  const group = new Group().add(new Group().add(root), leftProp, rightProp, extra);
  group.position.set(2.1, 0.1, -1.4);
  group.rotation.y = 0.83;
  group.scale.setScalar(1.07);
  new Group().add(group).rotation.y = -0.36;
  const skin = findStageWebtoonSkin(root);
  if (!skin) throw new Error("인물 메시를 찾지 못했습니다.");
  const objects = new Map<string, Object3D>([[actor.id, group], [other.id, extra], [left.id, leftProp], [right.id, rightProp]]);
  const host = {
    ...framing(), selectedCustomModel: actor, selectedIds: new Set([actor.id]),
    customModels: [other, actor, left, right], primitiveObjectsRef: { current: objects },
    modelLibrary: [{ id: actor.modelId, contentHash: "sha256:" + entry.sha256 }],
    readyCloneIds: new Set(objects.keys()),
  } satisfies Host;
  return { actor, group, host, right, left, leftProp, rightProp, controller, body: skin.body };
}

type Stage = Awaited<ReturnType<typeof stage>>;

/** 실제 렌더 카메라에 원근·평행 설정과 출력 크롭을 적용한다. */
function renderCamera(settings: StudioBg3dCameraSettings, ratio: number, aspect: number, height: number) {
  const width = height * aspect;
  const camera = settings.projection === "orthographic"
    ? new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2)
    : new PerspectiveCamera(settings.fovDegrees, aspect);
  const viewport = { width: aspect * 1000, height: 1000 };
  const frame = resolveStudioBg3dCaptureFrame({
    viewportWidth: viewport.width, viewportHeight: viewport.height, aspectRatio: ratio,
  });
  if (!frame || !applyStudioBg3dViewToThreeCamera(camera, null, settings, viewport)
    || !applyStudioBg3dCaptureFrameViewOffset(camera, frame, viewport)) throw new Error("구도를 적용하지 못했습니다.");
  return camera;
}

/** 관절의 자손을 따라 검사할 정점을 찾는다. 순서나 화면상의 좌우를 가정하지 않는다. */
function subjectVertices({ body, leftProp, rightProp }: Stage) {
  const regions: Record<Exclude<StageActorDetailShot, "sideView">, Vector3[]> = { figure: [], headshot: [], leftHand: [], rightHand: [] };
  const bones = body.skeleton.bones;
  const weights = body.geometry.getAttribute("skinWeight"), indices = body.geometry.getAttribute("skinIndex");
  const vertices = regions.figure;
  for (let i = 0; i < weights.count; i++) {
    vertices.push(body.getVertexPosition(i, new Vector3()).applyMatrix4(body.matrixWorld));
  }
  for (const [shot, name] of [["headshot", "Head"], ["leftHand", "LeftHand"], ["rightHand", "RightHand"]] as const) {
    const joint = bones.find(bone => bone.name === "mixamorig" + name);
    if (!joint) throw new Error("관절을 찾지 못했습니다.");
    const members = new Set<Object3D>();
    joint.traverse(bone => members.add(bone));
    for (let i = 0; i < weights.count; i++) {
      let weight = 0;
      for (let j = 0; j < 4; j++) {
        if (members.has(bones[indices.getComponent(i, j)])) weight += weights.getComponent(i, j);
      }
      if (weight >= 0.5) regions[shot].push(vertices[i]);
    }
    expect(regions[shot].length).toBeGreaterThan(200);
    if (shot === "headshot") continue;
    for (const finger of members) if (!finger.children.length) regions[shot].push(new Vector3().setFromMatrixPosition(finger.matrixWorld));
    const prop = shot === "leftHand" ? leftProp : rightProp;
    prop.traverseVisible(mesh => {
      if (!(mesh instanceof Mesh)) return;
      for (let i = 0; i < mesh.geometry.getAttribute("position").count; i++) {
        const p = mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld);
        regions[shot].push(p);
        regions.figure.push(p);
      }
    });
  }
  return regions;
}

const direction = (camera: StudioBg3dCameraSettings) =>
  new Vector3(...camera.position).sub(new Vector3(...camera.target)).normalize();

describe("선택 인물 구도", () => {
  it.each(["left", "right"] as const)("원고 배우의 %s 손과 전신·옆모습에만 든 원화를 담고 교체 중에는 구도를 유지한다", side => {
    const held = { propNodeId: "panel-prop", hash: `sha256:${"a".repeat(64)}`, side } as const;
    const [source] = createStudioShared3dSceneSession([{
      elementId: "lead", scene: createStudioVrmSceneDocument(), heldArtwork: held,
      stageTransform: { position: [0, 0, 0], rotationY: 0 },
    }]).characters;
    if (!source?.heldArtwork) throw new Error("원고의 손 소품이 누락됐어요.");
    const camera = new PerspectiveCamera(), stage = new Group(), root = new Group();
    const hips = new Group(), left = new Mesh(new BoxGeometry(0.072, 0.092, 0.045));
    const right = left.clone(), head = new Mesh(new BoxGeometry(0.18, 0.2, 0.16));
    const plate = new Mesh(new BoxGeometry(0.075, 0.14, 0.012)), helper = new Mesh(new BoxGeometry(50, 50, 50));
    new Scene().add(stage, camera);
    stage.add(root, plate, helper);
    stage.position.set(0.8, 0.1, -1.1);
    stage.rotation.y = 0.53;
    root.add(hips);
    hips.add(left, right, head);
    left.position.set(0.32, 1.67, 0.2);
    right.position.set(-0.32, 1.67, 0.2);
    head.position.y = 1.57;
    const hand = side === "left" ? left : right;
    plate.position.copy(hand.position);
    plate.position.y += 0.09;
    const joints = new Map<string, Object3D>([["hips", hips], ["leftHand", left], ["rightHand", right], ["head", head]]);
    for (const slot of ["leftUpperArm", "rightUpperArm", "leftUpperLeg", "rightUpperLeg"]) {
      const joint = new Group();
      joint.position.x = slot.startsWith("left") ? 0.12 : -0.12;
      hips.add(joint);
      joints.set(slot, joint);
    }
    rememberStagePortraitRig(root, { getRawBoneNode: key => joints.get(key) ?? null });
    root.userData.studioShared3dCharacterElementId = source.elementId;
    const releaseActor = registerStudioSixPassActor(stage, source);
    const host = {
      ...framing(), captureRef: { current: { camera } }, effectiveSelectedSharedCharacter: source,
      effectiveSelectedSharedCharacterElementId: source.elementId, sharedCharacters: [source],
      sharedCharacterStatuses: { [source.runtimeKey]: "ready" }, sharedCharacterCaptureElementIds: [source.elementId],
    } satisfies Host;
    const shot = side === "left" ? "leftHand" : "rightHand", opposite = side === "left" ? "rightHand" : "leftHand";
    const other = fit(host, opposite), face = fit(host, "headshot");
    const loading = { ok: false, reason: "loading" };
    expect(resolveStageActorDetail(host, shot)).toEqual(loading);
    const previous = registerStageVrmHeldView(root, { ...held, mesh: helper, isCurrent: () => true });
    const release = registerStageVrmHeldView(root, { ...held, mesh: plate, isCurrent: () => true });
    previous();
    try {
      for (const [ratio, aspect] of [[9 / 16, 1440 / 900], [4 / 5, 375 / 812]] as const) {
        for (const detail of [shot, "figure", "sideView"] as const) {
          const applied = fit({ ...host, ...framing(view, ratio, aspect) }, detail);
          if (detail !== "sideView") expect(direction(view).distanceTo(direction(applied))).toBeLessThan(1e-9);
          const lens = renderCamera(applied, ratio, aspect, 5);
          const box = new Box3();
          for (const mesh of [hand, plate]) {
            for (let i = 0; i < mesh.geometry.getAttribute("position").count; i++) {
              box.expandByPoint(mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld).project(lens));
            }
          }
          const { min, max } = box;
          expect(Math.max(Math.abs(min.x), Math.abs(min.y), Math.abs(max.x), Math.abs(max.y))).toBeLessThan(0.91);
          expect(min.z).toBeGreaterThan(-1);
          expect(max.z).toBeLessThan(1);
          if (detail === shot) expect(Math.max(max.x - min.x, max.y - min.y)).toBeGreaterThan(1.1);
        }
      }
      expect(fit(host, opposite)).toEqual(other);
      expect(fit(host, "headshot")).toEqual(face);
      const changed = { ...source, heldArtwork: { ...held, propNodeId: "other" } };
      expect(resolveStageActorDetail({ ...host, sharedCharacters: [changed] }, shot)).toEqual({ ok: false, reason: "selection" });
      expect(resolveStageActorDetail({ ...host, sharedCharacters: [changed], effectiveSelectedSharedCharacter: changed }, shot))
        .toEqual(loading);
      plate.layers.set(2);
      expect(resolveStageActorDetail(host, shot)).toEqual({ ok: false, reason: "hidden" });
      expect(fit(host, opposite)).toEqual(other);
      plate.layers.set(0);
      release();
      expect(resolveStageActorDetail(host, shot)).toEqual(loading);
    } finally {
      release();
      releaseActor?.();
    }
  });

  it("원고 인물은 눈동자가 돌아가도 얼굴을 향하고, 인물 밖의 눈이나 겹친 눈은 거절한다", () => {
    const root = new Group(), head = new Group(), neck = new Group(), leftEye = new Group(), rightEye = new Group();
    root.add(neck);
    neck.add(head);
    head.position.y = 0.1;
    head.rotation.y = 0.9;
    head.add(leftEye, rightEye);
    leftEye.rotation.y = -1.2;
    leftEye.position.set(0.03, 0.08, 0.08);
    rightEye.position.set(-0.03, 0.08, 0.08);
    const bones = new Map([["head", head], ["neck", neck], ["leftEye", leftEye], ["rightEye", rightEye]]);
    rememberStagePortraitRig(root, { getRawBoneNode: key => bones.get(key) ?? null });
    for (const scale of [-1, 1]) {
      root.scale.x = scale;
      root.updateMatrixWorld(true);
      const toward = new Vector3(scale * Math.sin(0.9), 0, Math.cos(0.9));
      expect(readStageFaceViewDirection(root)?.distanceTo(toward)).toBeLessThan(1e-10);
      const towardLeft = new Vector3(scale * Math.cos(0.9), 0, -Math.sin(0.9));
      expect(readStageFaceViewDirection(root, 90)?.distanceTo(towardLeft)).toBeLessThan(1e-10);
      expect(readStageFaceViewDirection(root, -90)?.distanceTo(towardLeft.negate())).toBeLessThan(1e-10);
    }
    rightEye.position.copy(leftEye.position);
    root.updateMatrixWorld(true);
    expect(readStageFaceViewDirection(root)).toBeNull();
    root.add(rightEye);
    rightEye.position.x = -0.03;
    root.updateMatrixWorld(true);
    expect(readStageFaceViewDirection(root)).toBeNull();
  });

  it.each(["desktop", "mobile"] as const)("%s 고개를 돌린 배역의 얼굴을 마주 보고 전신으로 돌아갈 때는 촬영 방향을 복원한다", async profile => {
    const { host, body, group } = await stage(profile);
    const head = body.skeleton.bones.find(bone => bone.name.endsWith("Head"));
    if (!head) throw new Error("머리 관절이 없습니다.");
    head.rotateY(0.85);
    group.parent?.updateMatrixWorld(true);
    const before = head.matrixWorld.clone();
    const viewed = resolveStageActorDetail(host, "headshot", { handView: true, faceView: true });
    if (!viewed.ok) throw new Error(viewed.reason);
    expect(viewed.angleApplied).toBe(true);
    expect(head.matrixWorld.equals(before)).toBe(true);
    const axis = direction(viewed.camera);
    const front = readStageFaceViewDirection(body);
    expect(front?.distanceTo(axis)).toBeLessThan(1e-8);
    const left = readStageFaceViewDirection(body, 90);
    if (!left) throw new Error("왼쪽 축을 찾지 못했어요.");
    let previous = viewed;
    for (const faceYaw of [30, 45, 60, 90, 135, 180, -135, -90, -60, -45, -30, 0]) {
      const turn = resolveStageActorDetail({ ...host, ...framing(previous.camera) }, "headshot", {
        handView: true, faceView: true, faceYaw, previous: { before: view, after: previous.camera },
      });
      if (!turn.ok) throw new Error(turn.reason);
      const next = direction(turn.camera);
      expect(turn.angleApplied).toBe(true);
      expect(next.dot(axis)).toBeCloseTo(Math.cos(faceYaw * Math.PI / 180), 7);
      expect(next.dot(left)).toBeCloseTo(Math.sin(faceYaw * Math.PI / 180), 7);
      expect(head.matrixWorld.equals(before)).toBe(true);
      previous = turn;
    }
    expect(direction(previous.camera).distanceTo(axis)).toBeLessThan(1e-8);
    expect(direction(view).distanceTo(axis)).toBeGreaterThan(0.2);
    for (const shot of ["figure", "headshot"] as const) {
      const normal = resolveStageActorDetail({ ...host, ...framing(viewed.camera) }, shot, {
        handView: false, faceView: false, previous: { before: view, after: viewed.camera },
      });
      if (!normal.ok) throw new Error(normal.reason);
      expect(direction(normal.camera).distanceTo(direction(view))).toBeLessThan(1e-8);
    }
  });
  it("손등 방향을 찾지 못하거나 수평 잠금과 맞지 않으면 이전 각도로 확대하고 회전 여부를 구분한다", () => {
    const locked: StudioBg3dCameraSettings = {
      ...view, position: [0, 1.1, 4], up: [0, 1, 0], twoPointLocked: true,
    };
    const across = new Vector3(1, 0, 0);
    for (const requested of [null, new Vector3(0, 1, 0), across]) {
      const detail = createStageActorDetailFit(framing(locked), 1.2, requested);
      if (!detail) throw new Error("손 구도를 계산하지 못했습니다.");
      detail.include(new Vector3(-0.1, 1, -0.1));
      detail.include(new Vector3(0.1, 1.2, 0.1));
      const camera = detail.camera();
      if (!camera) throw new Error("손을 확대하지 못했습니다.");
      expect(detail.angleApplied).toBe(requested === across);
      expect(direction(camera).distanceTo(requested === across ? across : direction(locked))).toBeLessThan(1e-7);
      expect(camera.twoPointLocked).toBe(true);
    }
  });

  it.each(["orthographic", "perspective"] as const)("%s 확대와 복귀에서 평행 투영의 임시 화각만 원고 값으로 대체한다", projection => {
    const live = { ...view, projection, fovDegrees: 50 };
    const screen = framing(live);
    const fit = createStageActorDetailFit({
      ...screen, sceneBaseDocument: { ...screen.sceneBaseDocument, camera: { projection, fovDegrees: 30 } },
    }, 1.2);
    if (!fit) throw new Error("선택 인물의 구도를 계산하지 못했습니다.");
    fit.include(new Vector3(-0.1, 1.1, -0.1));
    fit.include(new Vector3(0.1, 1.3, 0.1));
    const fovDegrees = projection === "orthographic" ? 30 : 50;
    expect(fit.original).toEqual({ ...live, fovDegrees });
    expect(fit.camera()).toMatchObject({ projection, fovDegrees });
    expect(live.fovDegrees).toBe(50);
  });

  it.each(["desktop", "mobile"] as const)("%s 인물의 머리카락·손끝과 양손의 휴대폰·컵을 실제 출력 프레임 안에 담는다", async profile => {
    const person = await stage(profile);
    const { host, group } = person;
    group.parent?.updateMatrixWorld(true);
    const points = subjectVertices(person);
    const v = new Vector3();
    for (const [ratio, aspect] of [[9 / 16, 16 / 9], [4 / 5, 375 / 812], [16 / 9, 1.5]] as const) {
      for (const projection of ["perspective", "orthographic"] as const) {
        const before = { ...view, projection };
        for (const shot of shots) {
          const applied = fit({ ...host, ...framing(before, ratio, aspect) }, shot);
          expect(applied).toMatchObject({ projection, fovDegrees: view.fovDegrees, lensShift: view.lensShift, nearClip: view.nearClip });
          if (shot === "sideView") expect(direction(applied).y).toBeCloseTo(Math.sin(Math.PI / 15), 7);
          else {
            expect(applied.up).toEqual(view.up);
            expect(direction(before).distanceTo(direction(applied))).toBeLessThan(1e-10);
          }
          const camera = renderCamera(applied, ratio, aspect, 5);
          const box = new Box3();
          for (const point of points[shot === "sideView" ? "figure" : shot]) box.expandByPoint(v.copy(point).project(camera));
          const { min, max } = box;
          expect(Math.max(Math.abs(min.x), Math.abs(min.y), Math.abs(max.x), Math.abs(max.y))).toBeLessThan(0.91);
          expect(Math.max(max.x - min.x, max.y - min.y)).toBeGreaterThan(1.1);
          expect(min.z).toBeGreaterThan(-1);
          expect(max.z).toBeLessThan(1);
        }
      }
    }
  }, 20_000);

  it.each([
    ["dojin", "desktop"], ["dojin", "mobile"], ["seoyun", "desktop"], ["seoyun", "mobile"],
  ] as const)("%s의 %s 착석 옆모습은 좌판 정면에서 약 60도 돌고 부모의 회전을 따른다", async (name, profile) => {
    const { root, entry } = await loadStageActor(name, profile);
    const controller = createStudioBg3dThreePoseController(root);
    const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === "chair-seated");
    if (!preset) throw new Error("의자에 앉는 자세가 없습니다.");
    const joints = buildStagePoseJointOverrides(controller.joints, preset)
      .map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
    controller.applyFromRestPose({ enabled: true, weight: 1, joints });
    const actor = createBgCustomModelInstance(entry.id, 0);
    const group = new Group().add(root), parent = new Group().add(group);
    group.position.set(-1.2, 0.18, 0.5);
    group.rotation.y = 0.6;
    parent.rotation.y = -0.3;
    const host = {
      ...framing(), selectedCustomModel: actor, selectedIds: new Set([actor.id]), customModels: [actor],
      primitiveObjectsRef: { current: new Map<string, Object3D>([[actor.id, group]]) },
      modelLibrary: [{ id: actor.modelId, contentHash: "sha256:" + entry.sha256 }],
      readyCloneIds: new Set([actor.id]),
    } satisfies Host;
    const side = fit(host, "sideView"), axis = direction(side);
    const seat = measureStageSeatSupport(root);
    if (!seat) throw new Error("착석 위치를 찾지 못했습니다.");
    const front = new Vector3(Math.sin(seat.rotationY), 0, Math.cos(seat.rotationY));
    const azimuth = axis.clone().setY(0).angleTo(front) * 180 / Math.PI;
    expect(Math.abs(azimuth - 60)).toBeLessThan(5);
    expect(axis.y).toBeCloseTo(Math.sin(Math.PI / 15), 7);
    expect(direction(fit({ ...host, ...framing(side) }, "sideView")).distanceTo(axis)).toBeLessThan(1e-8);
    const restored = resolveStageActorDetail({ ...host, ...framing(side) }, "figure", {
      handView: true, previous: { before: view, after: side },
    });
    if (!restored.ok) throw new Error(restored.reason);
    expect(direction(restored.camera).distanceTo(direction(view))).toBeLessThan(1e-8);
    parent.rotation.y += 1.7;
    const rotated = fit(host, "sideView");
    expect(direction(rotated).distanceTo(axis.applyAxisAngle(new Vector3(0, 1, 0), 1.7))).toBeLessThan(1e-8);
  }, 10_000);

  it("다른 손의 소품은 제외하고, 같은 손도 현재 자세로 다시 측정한다", async () => {
    const { host, rightProp, leftProp, right, controller } = await stage("mobile");
    const before = fit(host, "leftHand");
    rightProp.position.y += 2;
    expect(fit(host, "leftHand")).toEqual(before);
    const unavailable = { ...host, failedCloneIds: new Set([right.id]) };
    expect(fit(unavailable, "leftHand")).toEqual(before);
    expect(resolveStageActorDetail(unavailable, "rightHand")).toEqual({ ok: false, reason: "unavailable" });
    expect(resolveStageActorDetail(unavailable, "figure")).toEqual({ ok: false, reason: "unavailable" });
    expect(resolveStageActorDetail(unavailable, "sideView")).toEqual({ ok: false, reason: "unavailable" });
    leftProp.position.y += 0.04;
    expect(fit(host, "leftHand").target).not.toEqual(before.target);
    const free = { ...host, customModels: [host.selectedCustomModel] };
    const held = fit(free, "leftHand");
    controller.restoreRestPose();
    expect(new Vector3(...fit(free, "leftHand").target).distanceTo(new Vector3(...held.target))).toBeGreaterThan(0.12);
  }, 10_000);

  it("후면의 수평 잠금과 평행투영을 유지하고 픽셀 절두체에서도 손을 크게 담는다", async () => {
    const { host, body } = await stage("mobile");
    const rear: StudioBg3dCameraSettings = {
      ...view, position: [0, 1.1, -5], up: [0, 1, 0], twoPointLocked: true,
    };
    const locked = fit({ ...host, ...framing(rear) }, "headshot");
    expect(locked.twoPointLocked).toBe(true);
    expect(direction(locked).z).toBeCloseTo(-1);
    expect(locked.position[1]).toBeCloseTo(locked.target[1]);
    const side = fit({ ...host, ...framing(rear) }, "sideView");
    expect(side.twoPointLocked).toBe(true);
    expect(direction(side).y).toBeCloseTo(0, 8);
    expect(direction(side).x).toBeGreaterThan(0.5);
    const ortho = { ...view, projection: "orthographic" as const, zoom: 72 };
    const result = fit({ ...host, ...framing(ortho, 9 / 16, 1.6, 900) }, "rightHand");
    expect(result.zoom).toBeLessThanOrEqual(100);
    expect(result.orthographicHeight).toBeLessThan(100);
    const camera = renderCamera(result, 9 / 16, 1.6, 900);
    const points = body.skeleton.bones.filter(bone => bone.name.includes("RightHand"));
    const box = new Box3().setFromPoints(points.map(point => new Vector3().setFromMatrixPosition(point.matrixWorld).project(camera)));
    expect(Math.max(box.max.x - box.min.x, box.max.y - box.min.y)).toBeGreaterThan(0.45);
    const reframe = fit({ ...host, ...framing(result, 9 / 16, 1.6, result.orthographicHeight) }, "rightHand");
    expect(new Vector3(...result.position).distanceTo(new Vector3(...reframe.position))).toBeLessThan(1e-9);
  }, 10_000);

  it("잘못된 선택, 숨김, 교체 중인 모델, 불분명한 손과 지원하지 않는 구도를 구분한다", async () => {
    const { actor, host, group, body, left, right, leftProp } = await stage("mobile");
    const fail = (patch: Partial<Host>, reason: string) =>
      expect(resolveStageActorDetail({ ...host, ...patch }, "leftHand")).toEqual({ ok: false, reason });
    fail({ selectedCustomModel: null }, "selection");
    fail({ selectedIds: new Set([actor.id, "other"]) }, "selection");
    fail({ modelLibrary: [{ id: actor.modelId, contentHash: "sha256:" + "a".repeat(64) }] }, "selection");
    expect(fit({ ...host, selectedCustomModel: { ...actor, locked: true } }, "headshot").projection).toBe("perspective");
    fail({ selectedCustomModel: { ...actor, visible: false } }, "hidden");
    fail({ effectivelyVisibleLayerIds: new Set() }, "hidden");
    fail({ readyCloneIds: new Set() }, "loading");
    fail({ getCustomModels: () => [{ ...actor, modelId: "recast" }] }, "loading");
    fail({ failedCloneIds: new Set([actor.id]) }, "unavailable");
    fail({ customModels: [actor, left, { ...right, handGrip: left.handGrip }] }, "unavailable");
    group.userData.studioBg3dEntityId = "other";
    fail({}, "loading");
    group.userData.studioBg3dEntityId = actor.id;
    leftProp.visible = false;
    fail({}, "hidden");
    leftProp.visible = true;
    fail({ viewportApiRef: { current: null } }, "framing");
    fail(framing({ ...view, position: view.target }), "framing");
    group.visible = false;
    fail({}, "hidden");
    group.visible = true;
    expect(fit(host, "leftHand").projection).toBe("perspective");
    const wrist = body.skeleton.bones.find(bone => bone.name.endsWith("LeftHand"));
    if (!wrist) throw new Error("손목이 없습니다.");
    wrist.name = "mixamorigRightHand";
    fail({}, "joint");
    expect(resolveStageActorDetail(host, "sideView")).toEqual({ ok: false, reason: "joint" });
    expect(direction(fit(host, "figure")).distanceTo(direction(view))).toBeLessThan(1e-8);
  }, 10_000);
});
