import { Bone, BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioShared3dSceneSession, studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import {
  composeStageCamera, resolveStageCameraSubjects, resolveStageDialogueSequence, type StageCameraHost,
} from "./studio-bg3d-camera-composition";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { createDefaultStudioBg3dSceneDocument, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";

function actor(id: string, x: number, floor: number, height: number) {
  const root = new Group(), joint = new Bone();
  root.position.set(x, floor, 0);
  const body = new Mesh(new BoxGeometry(0.46, height, 0.38));
  body.position.y = height / 2;
  joint.position.y = height - 0.13;
  root.add(body, joint);
  rememberStagePortraitRig(root, { getRawBoneNode: key => key === "head" ? joint : null });
  return { root, eye: joint.getWorldPosition(new Vector3()), model: { id, modelId: id, position: [x, floor, 0] as const } };
}

function setup(aspect = 9 / 16, side = 1) {
  const scene = new Scene(), camera = new PerspectiveCamera(50, 16 / 9);
  const a = actor("a", -1, 0, 1.72), b = actor("b", 1, 0.38, 1.96);
  scene.add(a.root, b.root, camera);
  const models = [a.model, b.model];
  const objects = new Map<string, Object3D>([["a", a.root], ["b", b.root]]);
  const view = { ...createDefaultStudioBg3dSceneDocument().camera, position: [0, 1.6, side * 6] as const };
  const host: StageCameraHost = {
    captureRef: { current: { camera } },
    viewportApiRef: { current: { readFramingState: () => ({ view, viewportAspect: camera.aspect }) } },
    primitiveObjectsRef: { current: objects },
    sceneBaseDocument: { camera: view, output: { exportAspectRatio: aspect } },
    updateCameraLens: vi.fn(),
  };
  const [first, second] = resolveStageCameraSubjects(host, models).pair;
  const selection = [second.key, first.key] as const;
  const subjects = resolveStageCameraSubjects(host, models, selection);
  const sequence = (current: StageCameraHost = host) => {
    const result = resolveStageDialogueSequence(current, resolveStageCameraSubjects(current, models, selection));
    if (!result) throw new Error("대화 세 컷을 만들지 못했어요.");
    return result;
  };
  const baseline = sequence();
  const midpoint = new Vector3(...baseline.cameras[2].position).lerp(a.eye, 0.5);
  return { a, b, scene, objects, host, subjects, selection, baseline, sequence, midpoint };
}

// 보정기와 별도로 실제 투영 행렬, 중앙 출력 프레임과 Three의 표면 교차를 확인한다.
function assertFace(view: StudioBg3dCameraSettings, eye: Vector3, aspect: number, object: Object3D, blocked: boolean) {
  const camera = new PerspectiveCamera(50, 16 / 9);
  expect(applyStudioBg3dViewToThreeCamera(camera, null, view)).toBe(true);
  const screen = eye.clone().project(camera);
  expect(Math.abs(screen.x)).toBeLessThan(Math.min(1, aspect / camera.aspect));
  expect(Math.abs(screen.y)).toBeLessThan(Math.min(1, camera.aspect / aspect));
  expect(Math.abs(screen.z)).toBeLessThan(1);
  object.updateWorldMatrix(true, true);
  const ray = new Raycaster(camera.position, eye.clone().sub(camera.position).normalize(), camera.near, camera.position.distanceTo(eye));
  expect(ray.intersectObject(object, true).length > 0).toBe(blocked);
}

describe("대화 세 컷 얼굴 가림 검사", () => {
  it.each([[9 / 16, 1], [16 / 9, -1]])("높이가 다른 두 사람을 비율 %s, 대화축 방향 %s에서 순서대로 담는다", (aspect, side) => {
    const { a, b, host, subjects, selection, baseline, sequence, objects, midpoint } = setup(aspect, side);
    const prop = new Mesh(new BoxGeometry(0.16, 0.7, 0.16));
    prop.position.copy(midpoint);
    objects.set("prop", prop);
    const result = sequence();
    expect(baseline.visibility).toEqual(["clear", "clear", "clear"]);
    expect(result.visibility).toEqual(["clear", "clear", "adjusted"]);
    expect(result.actorKeys).toEqual(selection);
    expect(result.firstOnLeft).toBe(side < 0);
    expect(result.cameras.slice(0, 2)).toEqual(baseline.cameras.slice(0, 2));
    expect(result.cameras.map(view => view.fovDegrees)).toEqual([40, 30, 30]);
    expect(result.cameras.every(view => view.position[2] * side > 0)).toBe(true);
    expect(result.cameras[2].target).toEqual(baseline.cameras[2].target);
    for (const eye of [a.eye, b.eye]) assertFace(result.cameras[0], eye, aspect, prop, false);
    assertFace(result.cameras[1], b.eye, aspect, prop, false);
    assertFace(baseline.cameras[2], a.eye, aspect, prop, true);
    assertFace(result.cameras[2], a.eye, aspect, prop, false);
    expect(composeStageCamera(host, subjects, "speakerA")).toEqual(baseline.cameras[2]);
    expect(host.updateCameraLens).not.toHaveBeenCalled();
    expect(a.root.position.toArray()).toEqual(a.model.position);
    expect(b.root.position.toArray()).toEqual(b.model.position);
    expect(prop.position).toEqual(midpoint);
  });

  it("투숏에서 머리 관절보다 높은 실제 눈을 가린 소품을 피해 두 얼굴을 함께 담는다", () => {
    const { a, b, objects, baseline, sequence } = setup();
    const head = new Bone(), left = new Bone(), right = new Bone();
    head.position.y = 1.62;
    left.position.set(-0.035, 1.83, 0);
    right.position.set(0.035, 1.83, 0);
    b.root.add(head, left, right);
    rememberStagePortraitRig(b.root, {
      getRawBoneNode: key => key === "leftEye" ? left : key === "rightEye" ? right : key === "head" ? head : null,
    });
    const prop = new Mesh(new BoxGeometry(0.3, 0.1, 0.1));
    prop.position.set(...baseline.cameras[0].position).lerp(b.eye, 0.5);
    objects.set("sign", prop);
    const result = sequence();
    expect(result.visibility[0]).toBe("adjusted");
    assertFace(baseline.cameras[0], b.eye, 9 / 16, prop, true);
    for (const eye of [a.eye, b.eye]) assertFace(result.cameras[0], eye, 9 / 16, prop, false);
  });

  it("두 사람 사이의 세 번째 원고 인물은 등록된 실제 몸체만 검사한다", () => {
    const { a, host, scene, midpoint, sequence, baseline } = setup();
    const body = new Mesh(new BoxGeometry(0.36, 1.7, 0.32));
    body.position.copy(midpoint);
    const [linked] = createStudioShared3dSceneSession([{
      elementId: "third", label: "손님", scene: createStudioVrmSceneDocument(),
      stageTransform: { position: [midpoint.x, midpoint.y, midpoint.z], rotationY: 0 },
    }]).characters;
    if (!linked) throw new Error("원고 인물이 없어요.");
    const container = new Group();
    body.userData.studioShared3dCharacterElementId = linked.elementId;
    container.add(body, new Mesh(new BoxGeometry(40, 40, 40)));
    scene.add(container);
    const cast = { ...host, sharedCharacters: [linked] };
    expect(sequence(cast).cameras).toEqual(baseline.cameras);
    registerStudioSixPassActor(container, linked);
    const result = sequence(cast);
    expect(result.visibility[2]).toBe("adjusted");
    assertFace(result.cameras[2], a.eye, 9 / 16, body, false);
    const movedHash = studioShared3dCharacterStageTransformHash({
      ...linked.stageTransform, position: [midpoint.x + 1, midpoint.y, midpoint.z],
    });
    expect(movedHash).not.toBe(linked.placementHash);
    expect(sequence({ ...cast, sharedCharacters: [{ ...linked, placementHash: movedHash }] }).cameras).toEqual(baseline.cameras);
  });

  it("뒤에 있는 벽, 보조 표시, 숨긴 그룹과 유리창에는 카메라를 옮기지 않는다", () => {
    const { objects, sequence, baseline, midpoint } = setup();
    const wall = new Mesh(new BoxGeometry(8, 6, 0.04));
    wall.position.set(0, 1, -0.7);
    const helper = wall.clone(), hidden = new Group();
    helper.position.copy(midpoint);
    registerStudioBg3dCaptureExcludedObject(helper);
    const glass = new Mesh(wall.geometry, new MeshBasicMaterial({ transparent: true, opacity: 0.35 }));
    glass.position.copy(midpoint);
    hidden.add(wall.clone());
    hidden.position.z = midpoint.z + 0.7;
    hidden.visible = false;
    for (const object of [wall, helper, glass, hidden.children[0]]) objects.set(object.uuid, object);
    expect(sequence()).toEqual(baseline);
  });

  it("모든 대안에서 가리는 벽과 계산 한도를 넘는 장면은 원 구도를 보존한다", () => {
    const { objects, sequence, baseline } = setup();
    const wall = new Mesh(new BoxGeometry(30, 8, 0.04));
    wall.position.set(0, 1, 0.4);
    objects.set("wall", wall);
    const blocked = sequence();
    expect(blocked.visibility).toEqual(["blocked", "blocked", "blocked"]);
    expect(blocked.cameras).toEqual(baseline.cameras);
    for (let i = 0; i < 4200; i++) objects.set(String(i), wall);
    const unverified = sequence();
    expect(unverified.visibility).toEqual(["unknown", "unknown", "unknown"]);
    expect(unverified.cameras).toEqual(baseline.cameras);
  });
});
