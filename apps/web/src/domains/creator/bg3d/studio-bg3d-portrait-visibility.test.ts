import { readFileSync } from "node:fs";
import { VRMLoaderPlugin, VRM } from "@pixiv/three-vrm";
import {
  BackSide, Box3, BoxGeometry, BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera,
  PlaneGeometry, Raycaster, Scene, Vector3, type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it, vi } from "vitest";

import glasshouse from "../../../../public/assets/3d/environments/glasshouse-v1/manifest.json";
import { buildStudioVrmSpawnPose } from "../vrm/studio-vrm-poser-helpers";
import { applyPoseToVrm } from "../vrm/studio-vrm-poser-utils";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { measureSubject, resolveStageCameraSubjects, type StageCameraHost } from "./studio-bg3d-camera-composition";
import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { stagePortraitVisibility } from "./studio-bg3d-portrait-visibility";
import { createDefaultStudioBg3dSceneDocument, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { createStudioBg3dThreeStaticInstanceBatch } from "./studio-bg3d-three-instancing";
import { measureStudioBg3dVrmSoles } from "./studio-bg3d-vrm-sole";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";
import { registerStudioStageFramingBatch } from "./studio-stage-instanced-framing";

const camera: StudioBg3dCameraSettings = {
  ...createDefaultStudioBg3dSceneDocument().camera,
  position: [0, 1.5, 3], target: [0, 1.5, 0], fovDegrees: 40,
};

function fixture() {
  const root = new Group();
  const body = new Mesh(new BoxGeometry(0.5, 1.7, 0.4));
  body.position.y = 0.85;
  root.add(body);
  const position = [0, 0, 0] as const;
  const actor: StageDialogueActor = {
    id: "lead", key: "lead", label: "주연", model: { id: "lead" }, position, yaw: 0, height: 1.7, locked: false, status: "ready",
  };
  const subject = {
    root, base: position, height: 1.7, bounds: { min: [-0.25, 0, -0.2], max: [0.25, 1.7, 0.2] },
    anchors: { eyes: [0, 1.5, 0], head: [0, 1.42, 0], chest: [0, 1.1, 0], hips: [0, 0.85, 0] },
  } as const;
  const objects = new Map<string, Object3D>([["lead", root]]);
  const host: StageCameraHost = {
    primitiveObjectsRef: { current: objects }, captureRef: { current: { camera: new PerspectiveCamera() } },
    updateCameraLens: vi.fn(),
  };
  const alternative = vi.fn((degrees: number) => {
    const angle = degrees * Math.PI / 180;
    return { ...camera, position: [3 * Math.sin(angle), 1.5, 3 * Math.cos(angle)] as const };
  });
  return { host, subject, actor, objects, alternative };
}

describe("손에 든 소품 쪽으로 고개를 돌린 인물의 구도", () => {
  function heldFixture() {
    const scene = fixture();
    const local = new Box3(new Vector3(0.54, 1.44, 0.7), new Vector3(0.66, 1.56, 0.89));
    const held = {
      eyes: new Vector3(...scene.subject.anchors.eyes).toArray(), front: new Vector3(0.6, 0, 0.8),
      bounds: scene.subject.bounds, yaw: 0,
      props: [{ local, inverse: new Matrix4(), bounds: { min: local.min.toArray(), max: local.max.toArray() } }],
    };
    const read = (view = camera) => stagePortraitVisibility(
      scene.host, scene.actor, scene.subject, view, scene.alternative, "hands", held,
    );
    return { ...scene, local, read, held, front: held.front };
  }

  it("세 기둥이 한 묶음이어도 얼굴과 손을 맞추고 시야에 들어온 기둥만 한 번 펼쳐 검사한다", () => {
    const { host, actor, subject, objects, alternative, held, local, read: alone } = heldFixture();
    const models = [4, 8, 12].map((x, i) => ({
      id: "post-" + i, modelId: "post", position: [x, 1.5, 1.3] as const,
      rotation: [0, 0, 0] as const, scale: [1, 1, 1] as const,
    }));
    const post = new Mesh(new BoxGeometry(0.14, 3, 0.02), new MeshBasicMaterial());
    const batch = createStudioBg3dThreeStaticInstanceBatch(new Group().add(post), models);
    if (!batch.ok) throw new Error(batch.code);
    const parent = new Group().add(batch.root);
    const scene = new Scene().add(parent);
    const primitiveObjectsRef = { current: objects };
    const unregister = registerStudioStageFramingBatch(primitiveObjectsRef, batch, models);
    const ids = [actor.id, ...models.map(model => model.id)];
    const read = (patch: Partial<StageCameraHost> = {}) => stagePortraitVisibility({
      ...host, primitiveObjectsRef, customModels: models, readyCloneIds: new Set(ids), ...patch,
    }, actor, subject, camera, alternative, "hands", held);
    const matrices = vi.spyOn(batch.meshes[0], "getMatrixAt");
    const disposed = vi.spyOn(post.geometry, "dispose");
    try {
      const free = read();
      expect(free).toEqual(alone());
      expect(free.status).toBe("adjusted");
      expect(matrices.mock.calls.map(([index]) => index)).toEqual([0, 1, 2]);

      // 첫 기둥은 정면을, 소품은 오른쪽 대안을 가려야 한다.
      matrices.mockClear();
      parent.position.x = -4;
      local.set(new Vector3(0.1, 1.44, 0.65), new Vector3(0.19, 1.56, 0.75));
      const turn = read();
      expect(turn.status).toBe("adjusted");
      expect(turn.camera.position[0]).toBeLessThan(0);
      expect(matrices.mock.calls.map(([index]) => index)).toEqual([0, 1, 2, 0]);
      parent.position.z = -1.3;
      expect(read()).toEqual({ status: "overlap", camera });
      batch.meshes[0].layers.set(2);
      expect(read()).toEqual(alone());
      batch.meshes[0].layers.set(0);

      const otherIds = new Set(ids.filter(id => id !== models[0].id));
      expect(read({ effectivelyVisibleLayerIds: otherIds, readyCloneIds: otherIds })).toEqual(alone());
      const unknown = { status: "unknown", camera };
      expect(read({ readyCloneIds: otherIds })).toEqual(unknown);
      expect(read({ failedCloneIds: new Set([models[0].id]) })).toEqual(unknown);
      expect(read({ customModels: models.map(model => ({ ...model, modelId: "changed" })) })).toEqual(unknown);
      scene.remove(parent);
      expect(read()).toEqual(unknown);
      expect([...objects.keys()]).toEqual([actor.id]);
      expect(batch.root.children).toEqual(batch.meshes);
      expect(disposed).not.toHaveBeenCalled();
    } finally {
      matrices.mockRestore();
      disposed.mockRestore();
      unregister();
      batch.dispose();
      post.geometry.dispose();
      post.material.dispose();
    }
  });

  it("눈을 덮는 방향은 건너뛰고 휴대폰과 얼굴을 함께 볼 수 있는 각도를 고른다", () => {
    const { read, local } = heldFixture();
    const open = read();
    expect(open.status).toBe("adjusted");
    expect(open.camera.position[0]).toBeGreaterThan(0);
    local.set(new Vector3(0.3, 1.44, 0.52), new Vector3(0.5, 1.56, 0.76));
    const next = read();
    expect(next.status).toBe("adjusted");
    expect(next.camera.position[0]).toBeGreaterThan(0);
    expect(next.camera.position[0]).toBeLessThan(open.camera.position[0]);
  });

  it("정면의 기둥을 피한 첫 각도에서 휴대폰이 눈을 덮으면 반대편으로 담는다", () => {
    const { read, local, objects, alternative } = heldFixture();
    const post = new Mesh(new BoxGeometry(0.14, 3, 0.02));
    post.position.set(0, 1.5, 1.3);
    objects.set("post", post);
    // +12°에서 눈 중앙을 향한 광선은 z=0.7m에서 x=0.149m를 지난다.
    local.set(new Vector3(0.1, 1.44, 0.65), new Vector3(0.19, 1.56, 0.75));
    const shot = read();
    expect(shot.status).toBe("adjusted");
    expect(shot.camera.position[0]).toBeLessThan(0);
    expect(alternative.mock.calls.flat()).toEqual([12, -12]);
  });

  it("시선과 일치하는 정면에 소품이 있으면 조금만 비켜 담고 다시 맞춰도 더 돌리지 않는다", () => {
    const { read, local, front, alternative } = heldFixture();
    front.set(0, 0, 1);
    local.set(new Vector3(-0.04, 1.44, 0.65), new Vector3(0.04, 1.56, 0.75));
    const shot = read();
    expect(shot.status).toBe("adjusted");
    expect(read(shot.camera)).toEqual({ status: "clear", camera: shot.camera });
    expect(alternative.mock.calls.flat()).toEqual([12]);
    front.set(-0.12, 0, 1).normalize();
    expect(read().camera.position[0]).toBeLessThan(0);
  });

  it("눈과 소품을 함께 보여 줄 각도가 없으면 원래 구도에서 가림을 알린다", () => {
    const { read, local, front, objects } = heldFixture();
    front.set(0, 0, 1);
    local.set(new Vector3(-0.3, 1.44, 0.65), new Vector3(0.3, 1.56, 0.75));
    expect(read()).toEqual({ status: "blocked", camera });
    // 오른쪽은 소품, 정면과 왼쪽은 벽에 가린다.
    local.set(new Vector3(0.1, 1.44, 0.65), new Vector3(0.55, 1.56, 0.75));
    const wall = new Mesh(new BoxGeometry(2.2, 3, 0.02));
    wall.position.set(-1, 1.5, 1.3);
    objects.set("wall", wall);
    expect(read()).toEqual({ status: "blocked", camera });
  });

  it("고개를 따라갔을 때만 배경 벽이 가리면 원래 시점을 유지하고 실제 겹침은 그대로 알린다", () => {
    const { read, objects, alternative } = heldFixture();
    const wall = new Mesh(new BoxGeometry(2, 3, 0.02));
    wall.position.set(1.05, 1.5, 1.3);
    objects.set("wall", wall);
    expect(read()).toEqual({ status: "clear", camera });
    expect(alternative).toHaveBeenCalled();
    wall.position.set(0, 1.5, 0);
    expect(read()).toEqual({ status: "overlap", camera });
  });

  it("평행·수직선 고정·기울인 구도 또는 수동 측면에서는 같은 방향으로만 담는다", () => {
    const { read, alternative, objects, local } = heldFixture();
    const views: StudioBg3dCameraSettings[] = [
      { ...camera, projection: "orthographic" }, { ...camera, twoPointLocked: true },
      { ...camera, up: [0.1, Math.sqrt(0.99), 0] }, { ...camera, position: [-3, 1.5, 0] },
    ];
    for (const view of views) expect(read(view)).toEqual({ status: "clear", camera: view });
    local.set(new Vector3(-0.04, 1.44, 0.65), new Vector3(0.04, 1.56, 0.75));
    for (const view of views.slice(0, 3)) expect(read(view)).toEqual({ status: "blocked", camera: view });
    local.translate(new Vector3(0.5, 0, 0));
    const walls = new Mesh(new BoxGeometry(1, 2, 1));
    walls.position.set(0, 1.5, 0);
    objects.set("walls", walls);
    for (const view of views) expect(read(view)).toEqual({ status: "blocked", camera: view });
    expect(alternative).not.toHaveBeenCalled();
  });
});

describe("한 사람을 담을 때 배경 가림과 실제 겹침 구분", () => {
  it("두 눈 가운데만 스치는 가느다란 선과 옷, 의자, 손에 붙인 소품은 원래 구도를 바꾸지 않는다", () => {
    const { actor, subject, objects, host, alternative } = fixture();
    const rail = new Mesh(new BoxGeometry(0.008, 2, 0.01));
    rail.position.set(0, 1, 1.2);
    const seat = new Mesh(new BoxGeometry(0.55, 0.12, 0.6));
    seat.position.y = 0.78;
    const prop = new Mesh(new BoxGeometry(0.4, 0.42, 0.25));
    prop.position.set(0, 1.53, 0.26);
    objects.set("rail", rail);
    objects.set("seat", seat);
    objects.set("book", prop);
    objects.set("coat", subject.root.children[0]);
    const held = { id: "book", handGrip: { side: "left" as const }, parentId: actor.id };
    for (const kind of ["figure", "waistUp", "hands", "headshot"] as const) {
      const result = stagePortraitVisibility({ ...host, customModels: [held] }, actor, subject, camera, alternative, kind);
      expect(result).toEqual({ status: "clear", camera });
    }
    expect(alternative).not.toHaveBeenCalled();
  });

  it("출력에서 제외한 표시, 유리, 숨긴 그룹, 뒷면, 그리지 않는 삼각형을 건너뛴다", () => {
    const { actor, subject, objects, host, alternative } = fixture();
    const helper = new Mesh(new PlaneGeometry(3, 3), new MeshBasicMaterial());
    helper.position.set(0, 1.3, 1);
    const hidden = new Group(), child = helper.clone(), trimmed = helper.clone();
    hidden.visible = false;
    hidden.add(child);
    trimmed.geometry = trimmed.geometry.clone();
    trimmed.geometry.setDrawRange(0, 0);
    registerStudioBg3dCaptureExcludedObject(helper);
    const glass = new Mesh(helper.geometry, new MeshBasicMaterial({ transparent: true, opacity: 0.3 }));
    const back = new Mesh(helper.geometry, new MeshBasicMaterial({ side: BackSide }));
    const grouped = new Mesh(helper.geometry.clone(), [glass.material, helper.material]);
    grouped.geometry.clearGroups();
    grouped.geometry.addGroup(0, 6, 0);
    for (const mesh of [glass, back, grouped]) mesh.position.copy(helper.position);
    for (const mesh of [helper, child, glass, trimmed, back, grouped]) objects.set(mesh.uuid, mesh);
    expect(stagePortraitVisibility(host, actor, subject, camera, alternative, "figure")).toEqual({ status: "clear", camera });
    expect(alternative).not.toHaveBeenCalled();
  });

  it("얼굴 컷 밖의 가슴은 확인하지 않고 전신에서만 앞을 가린 책장을 피한다", () => {
    const { actor, subject, objects, host, alternative } = fixture();
    const shelf = new Mesh(new BoxGeometry(0.22, 0.18, 0.15));
    shelf.position.set(0, 1.3, 1.5);
    objects.set("shelf", shelf);
    expect(stagePortraitVisibility(host, actor, subject, camera, alternative, "headshot").status).toBe("clear");
    const frame = stagePortraitVisibility(host, actor, subject, camera, alternative, "figure");
    expect(frame.status).toBe("adjusted");
    expect(alternative.mock.calls).toEqual([[12]]);
    expect(frame.camera).toBe(alternative.mock.results[0].value);
    expect(host.updateCameraLens).not.toHaveBeenCalled();
    expect(shelf.position.toArray()).toEqual([0, 1.3, 1.5]);
  });

  it("직교 카메라는 위치에서 모이는 광선 대신 평행한 시야를 쓰고 근거리 잘림을 지킨다", () => {
    const { actor, subject, objects, host } = fixture();
    const panel = new Mesh(new PlaneGeometry(0.4, 0.3));
    panel.position.set(0, 1.5, 1.5);
    objects.set("panel", panel);
    const offset = { ...camera, position: [2, 1.5, 3] as const, target: [2, 1.5, 0] as const };
    const ortho = { ...offset, projection: "orthographic" as const };
    const read = (view: StudioBg3dCameraSettings) =>
      stagePortraitVisibility(host, actor, subject, view, () => null, "headshot").status;
    expect(read(offset)).toBe("clear");
    expect(read(ortho)).toBe("blocked");
    panel.position.z = 2.96;
    expect(read({ ...ortho, nearClip: 0.1 })).toBe("clear");
  });

  it("불투명 벽을 피하지 못하면 여섯 방향까지만 시도하고 원래 카메라를 돌려준다", () => {
    const { actor, subject, objects, host, alternative } = fixture();
    const wall = new Mesh(new BoxGeometry(10, 4, 0.2));
    wall.position.set(0, 1.5, 1.3);
    objects.set("wall", wall);
    expect(stagePortraitVisibility(host, actor, subject, camera, alternative, "figure")).toEqual({ status: "blocked", camera });
    expect(alternative.mock.calls.flat()).toEqual([12, -12, 24, -24, 36, -36]);
    wall.position.z = 0.1;
    expect(stagePortraitVisibility(host, actor, subject, camera, alternative, "waistUp")).toEqual({ status: "overlap", camera });
    expect(alternative).toHaveBeenCalledTimes(6);
  });

  it("예산을 넘는 반복 인덱스·잘못된 정점·관절 누락은 가림으로 단정하지 않는다", () => {
    const { actor, subject, objects, host, alternative } = fixture();
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
    geometry.setIndex(new BufferAttribute(new Uint16Array(180_001 * 3), 1));
    objects.set("large", new Mesh(geometry));
    const unknown = { status: "unknown", camera };
    expect(stagePortraitVisibility(host, actor, subject, camera, alternative, "figure")).toEqual(unknown);
    geometry.setIndex([0, 1, 999]);
    expect(stagePortraitVisibility(host, actor, subject, camera, alternative, "figure")).toEqual(unknown);
    objects.delete("large");
    const loading = { ...host, customModels: [{ id: "room" }], readyCloneIds: new Set<string>() };
    expect(stagePortraitVisibility(loading, actor, subject, camera, alternative, "figure")).toEqual(unknown);
    expect(stagePortraitVisibility(host, actor, { ...subject, anchors: {} }, camera, alternative, "figure")).toEqual(unknown);
    expect(alternative).not.toHaveBeenCalled();
  });
});

// 스킨과 눈·가슴의 실제 자세를 쓴다. Node에서 해독하지 않는 VRM 이미지 참조만 뺀다.
async function loadLumi() {
  const bytes = readFileSync(new URL("../../../../public/vrm/sample.vrm", import.meta.url));
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString("utf8", 20, 20 + length)) as { materials: unknown[] };
  json.materials = json.materials.map(() => ({}));
  const encoded = JSON.stringify(json);
  expect(Buffer.byteLength(encoded)).toBeLessThanOrEqual(length);
  bytes.fill(32, 20, 20 + length);
  bytes.write(encoded, 20);
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  const vrm: unknown = gltf.userData.vrm;
  if (!(vrm instanceof VRM)) throw new Error("루미의 골격이 없습니다.");
  const spawn = buildStudioVrmSpawnPose(vrm, "sample-vrm");
  expect(applyPoseToVrm(vrm, spawn.bones, spawn.yOffset)).toBe(true);
  vrm.update(0);
  rememberStagePortraitRig(vrm.scene, vrm.humanoid);
  return vrm;
}

it("유리온실의 루미를 전신으로 담을 때 통로, 앞쪽 화분, 몸을 관통한 작업대를 구분한다", async () => {
  const vrm = await loadLumi();
  const bytes = readFileSync(new URL("../../../../public/assets/3d/environments/glasshouse-v1/botanical_glasshouse.glb", import.meta.url));
  const { scene: room } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  const mark = getStageLocationMarks(glasshouse.fileName)?.wide.solo;
  const sole = measureStudioBg3dVrmSoles(vrm, false);
  if (!mark || !sole.left || !sole.right) throw new Error("발 위치가 없습니다.");
  const feet = sole.left.point.clone().lerp(sole.right.point, 0.5).setY(Math.min(sole.left.point.y, sole.right.point.y));
  const scene = new Scene(), view = new PerspectiveCamera(), container = new Group();
  scene.add(view, room, container);
  const picker = new Mesh(new BoxGeometry(0.7, 1.8, 0.6));
  picker.position.y = 0.9;
  container.add(vrm.scene, picker);
  vrm.scene.userData.studioShared3dCharacterElementId = "lumi";
  const objects = new Map<string, Object3D>([["room", room], ["selection", picker]]);
  for (const [x, expected] of [[0, "clear"], [2, "adjusted"], [2.8, "overlap"]] as const) {
    const [linked] = createStudioShared3dSceneSession([{
      elementId: "lumi", scene: createStudioVrmSceneDocument({ source: "bundled", id: "sample-vrm", name: "루미" }),
      stageTransform: { position: [x, 0, 0], rotationY: 0 },
    }]).characters;
    if (!linked) throw new Error("연결 인물이 없습니다.");
    container.position.x = x;
    scene.updateMatrixWorld(true);
    const unregister = registerStudioSixPassActor(container, linked);
    const host: StageCameraHost = {
      captureRef: { current: { camera: view } }, primitiveObjectsRef: { current: objects },
      customModels: [{ id: "room" }], readyCloneIds: new Set(["room"]),
      sharedCharacters: [linked], updateCameraLens: vi.fn(),
    };
    const [actor] = resolveStageCameraSubjects(host).pair;
    const subject = measureSubject(host, actor, true, false, true);
    if (!subject?.anchors?.eyes) throw new Error("눈 위치를 읽지 못했습니다.");
    const fit = (degrees: number) => {
      const angle = degrees * Math.PI / 180;
      return fitStudioBg3dCameraToBounds({
        camera: { ...camera, position: [Math.sin(angle), 0, Math.cos(angle)], target: [0, 0, 0] },
        bounds: subject.bounds, viewportAspect: 4 / 3, padding: 1.12,
      });
    };
    const original = fit(0);
    if (!original) throw new Error("전신을 담지 못했습니다.");
    if (x === 0) {
      const [cx, , cz] = glasshouse.camera.position;
      // 첫 배치 때 검수한 지점을 발에 맞춘 뒤 인물만 오른쪽으로 옮긴다.
      room.rotation.y = Math.atan2(original.position[0] - feet.x, original.position[2] - feet.z)
        - Math.atan2(cx - mark[0], cz - mark[2]);
      room.position.copy(feet).sub(new Vector3(...mark).applyEuler(room.rotation));
    }
    scene.updateMatrixWorld(true);
    const alternative = vi.fn(fit);
    const result = stagePortraitVisibility(host, actor, subject, original, alternative, "figure");
    expect(result.status).toBe(expected);
    if (expected === "adjusted") {
      expect(result.camera).toEqual(fit(-24));
      const eye = new Vector3(...subject.anchors.eyes);
      const occluded = (shot: StudioBg3dCameraSettings) => {
        const start = new Vector3(...shot.position);
        const ray = new Raycaster(start, eye.clone().sub(start).normalize(), 0.01, start.distanceTo(eye));
        return ray.intersectObject(room, true).some(({ object }) => object instanceof Mesh
          && !Array.isArray(object.material) && !object.material.transparent);
      };
      expect(occluded(original)).toBe(true);
      expect(occluded(result.camera)).toBe(false);
    } else {
      expect(result.camera).toBe(original);
      expect(alternative).not.toHaveBeenCalled();
    }
    expect(container.position.toArray()).toEqual([x, 0, 0]);
    unregister?.();
  }
});
