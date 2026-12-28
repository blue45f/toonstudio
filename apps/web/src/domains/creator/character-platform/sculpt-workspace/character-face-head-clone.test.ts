import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMExpression, VRMExpressionMorphTargetBind, VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { EXPRESSION_PRESETS } from "../../studio-pose-presets";
import { resolveStudioVrmAdaptiveFaceSourceGeometry } from "../../vrm/studio-vrm-adaptive-face-deformer";
import { createStudioVrmAvatarForgeFaceController, deriveStudioVrmAvatarForgeFaceScale } from "../../vrm/studio-vrm-avatar-forge-face-controller";
import { classifyMeshName } from "../../vrm/studio-vrm-costume";
import { applyStudioVrmSemanticFaceMorphs } from "../../vrm/studio-vrm-semantic-face-morph";

import {
  CHARACTER_FACE_CLONE_NO_HEAD,
  CHARACTER_FACE_CLONE_NO_MESH,
  applyCharacterFaceHeadState,
  buildCharacterFaceHeadClone,
  type CharacterFaceHeadClone,
} from "./character-face-head-clone";
import { characterFaceCrop } from "./character-face-thumbnail-crop";
import { applyCharacterIrisTint } from "./character-sculpt-iris-tint";
import { characterFaceCropCamera } from "./character-sculpt-face-thumbnail";

import type { CharacterFaceRenderState } from "./character-face-render-plan";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

async function fixture(name: string): Promise<VRM> {
  const bytes = readFileSync(join(process.cwd(), "apps/web/public/vrm", name));
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, "");
  // 앱 로더(`studio-vrm-asset-runtime.ts`)와 같은 후처리. 테스트마다 독립된 표정 관리자를 쓴다.
  VRMUtils.combineSkeletons(gltf.scene);
  const vrm = gltf.userData.vrm as VRM;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  return vrm;
}

function materialsOf(mesh: THREE.Mesh): THREE.Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function describeUniform(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== "object") return value ?? null;
  const object = value as { isColor?: boolean; isTexture?: boolean; uuid?: string; getHexString?: () => string; toArray?: () => number[] };
  if (object.isTexture) return object.uuid;
  if (object.isColor && object.getHexString) return object.getHexString();
  if (object.toArray) return object.toArray();
  return Array.isArray(value) ? value.length : "object";
}

function positionChecksum(geometry: THREE.BufferGeometry): number {
  const array = geometry.getAttribute("position").array;
  let sum = 0;
  for (let index = 0; index < array.length; index += 7) sum += array[index] * ((index % 13) + 1);
  return sum;
}

/** 라이브 모델의 상태 전체: 노드 TRS · 월드 행렬, 메시의 지오메트리 · 정점 · 모프 영향도, 재질 유니폼 · userData. */
function snapshotLive(vrm: VRM): unknown {
  const nodes: unknown[] = [];
  const meshes: unknown[] = [];
  vrm.scene.traverse((object) => {
    nodes.push([object.uuid, object.position.toArray(), object.quaternion.toArray(), object.scale.toArray(), object.matrixWorld.toArray(), object.visible]);
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes.push([
      mesh.uuid,
      mesh.geometry.uuid,
      mesh.geometry.boundingBox,
      positionChecksum(mesh.geometry),
      positionChecksum(resolveStudioVrmAdaptiveFaceSourceGeometry(mesh.geometry)),
      mesh.morphTargetInfluences?.slice() ?? null,
      materialsOf(mesh).map((material) => {
        const uniforms = (material as THREE.ShaderMaterial).uniforms ?? {};
        return [
          material.uuid,
          material.version,
          JSON.stringify(material.userData),
          Object.keys(uniforms).sort().map((key) => [key, describeUniform(uniforms[key]?.value)]),
        ];
      }),
    ]);
  });
  return { nodes, meshes };
}

const CARD_STATE: CharacterFaceRenderState = {
  face: { headWidth: 1.1, headHeight: 0.94, headDepth: 1.04, cheekVolume: 0.8, chinLength: 0.9 },
  semanticMorphs: { eyeSize: 0.7, eyeSpacing: 0.2, noseWidth: 0.5, mouthWidth: 0.4, earSize: 0.95 },
  irisColor: "#b83a3a",
  expressionWeights: { happy: 0.45, aa: 0.15 },
};

function ready(vrm: VRM, controller: ReturnType<typeof createStudioVrmAvatarForgeFaceController> | null): CharacterFaceHeadClone {
  const build = buildCharacterFaceHeadClone(vrm, controller);
  if (build.status !== "ready") throw new Error(build.reason);
  return build.clone;
}

describe("얼굴 파츠 카드 머리 복제본(G11)", () => {
  it("라이브 모델(자세 · 표정 · 조형 · 얼굴형 · 홍채 틴트 적용 중)을 건드리지 않고 카드 상태를 복제본에만 건다", async () => {
    const vrm = await fixture("sample.vrm");
    const humanoid = vrm.humanoid;
    const rawHead = humanoid.getRawBoneNode("head")!;
    const normalizedHead = humanoid.getNormalizedBoneNode("head")!;
    const originalRawScale = rawHead.scale.clone();
    const originalNormalizedScale = normalizedHead.scale.clone();
    // 셰이퍼가 커밋했거나 미리보기 중인 라이브 상태를 흉내 낸다.
    const liveController = createStudioVrmAvatarForgeFaceController();
    liveController.replace({ rawHead, normalizedHead, rigRevision: 0, face: { headWidth: 1.08, headHeight: 1, headDepth: 1, cheekVolume: 0.22, chinLength: 1.06 } });
    humanoid.getNormalizedBoneNode("neck")!.rotation.set(0.2, 0.3, 0);
    normalizedHead.rotation.set(-0.15, 0.4, 0.1);
    humanoid.update();
    vrm.expressionManager!.setValue("happy", 0.4);
    vrm.expressionManager!.update();
    applyCharacterIrisTint(vrm, "#3b6fb6");
    const releaseLive = applyStudioVrmSemanticFaceMorphs(vrm, { eyeSize: 0.5, noseHeight: 0.3 });
    vrm.scene.updateMatrixWorld(true);
    const before = snapshotLive(vrm);

    const clone = ready(vrm, liveController);
    // 헤어는 모든 얼굴 카드에서 뺀다. 얼굴 · 눈 메시는 들어 있다.
    const names = [...clone.meshPairs.values()].flatMap((mesh) => materialsOf(mesh).map((material) => material.name));
    expect(names.some((name) => /EyeIris/u.test(name))).toBe(true);
    expect(names.some((name) => /Face_00_SKIN/u.test(name))).toBe(true);
    for (const [mesh, live] of clone.meshPairs) {
      expect(materialsOf(live).every((material) => classifyMeshName(material.name).protected === "hair")).toBe(false);
      // 라이브 조형이 걸린 지오메트리 대신 조형 전 원본의 정점 배열을 같이 쓴다.
      expect(mesh.geometry).not.toBe(live.geometry);
      expect(mesh.geometry.getAttribute("position").array).toBe(resolveStudioVrmAdaptiveFaceSourceGeometry(live.geometry).getAttribute("position").array);
      expect(materialsOf(mesh).every((material, index) => material !== materialsOf(live)[index])).toBe(true);
      if (live.morphTargetInfluences) expect(mesh.morphTargetInfluences).not.toBe(live.morphTargetInfluences);
    }
    // 라이브 얼굴형 배율은 되돌려 복제본은 배율 1(원래 머리 본 배율)에서 시작한다.
    expect(clone.normalizedHead.scale.x).toBeCloseTo(originalNormalizedScale.x, 6);
    expect(clone.rawHead.scale.toArray().map((value) => Number(value.toFixed(6))))
      .toEqual(originalRawScale.toArray().map((value) => Number(value.toFixed(6))));
    // 쉬는 자세: 정규화 목 · 머리 본은 항등 회전이다.
    expect(clone.normalizedHead.quaternion.equals(new THREE.Quaternion())).toBe(true);
    // 표정에 묶인 모프 칸은 0 에서 시작한다(라이브는 happy 0.4).
    const happy = clone.expressions.get("happy")?.binds.flatMap((bind) => bind instanceof VRMExpressionMorphTargetBind
      ? bind.primitives.map((mesh) => ({ mesh, index: bind.index, weight: bind.weight })) : []) ?? [];
    expect(happy.length).toBeGreaterThan(0);
    for (const bind of happy) expect(bind.mesh.morphTargetInfluences![bind.index]).toBe(0);

    const iris = [...clone.meshPairs.keys()].flatMap(materialsOf).find((material) => /EyeIris/u.test(material.name)) as THREE.Material & { color: THREE.Color };
    const liveIris = [...clone.meshPairs.values()].flatMap(materialsOf).find((material) => /EyeIris/u.test(material.name)) as THREE.Material & { color: THREE.Color };
    const shells = new Map([...clone.meshPairs.keys()].map((mesh) => [mesh, mesh.geometry]));
    const restore = applyCharacterFaceHeadState(clone, CARD_STATE);
    expect([...clone.meshPairs.keys()].some((mesh) => mesh.geometry !== shells.get(mesh))).toBe(true);
    for (const bind of happy) expect(bind.mesh.morphTargetInfluences![bind.index]).toBeCloseTo(bind.weight * 0.45, 6);
    expect(clone.normalizedHead.scale.x).toBeCloseTo(originalNormalizedScale.x * deriveStudioVrmAvatarForgeFaceScale(CARD_STATE.face)[0], 6);
    // 복제본 홍채만 카드 색으로 물든다(라이브는 커밋된 파란 틴트 그대로 — 아래 스냅숏 비교).
    expect(iris.color.getHexString()).not.toBe(liveIris.color.getHexString());
    restore();
    for (const [mesh, shell] of shells) expect(mesh.geometry).toBe(shell);
    expect(clone.normalizedHead.scale.x).toBeCloseTo(originalNormalizedScale.x, 6);

    // 카드 종류별 크롭 카메라는 언제나 얼굴 앞(또는 옆)에 선다.
    const front = new THREE.Vector3(0, 0, clone.landmarks.frontSign).transformDirection(clone.normalizedHead.matrixWorld);
    const headWorld = clone.normalizedHead.getWorldPosition(new THREE.Vector3());
    for (const kind of ["face-shape", "eyes", "irises", "nose", "mouth"] as const) {
      const camera = characterFaceCropCamera(characterFaceCrop(kind, clone.landmarks), clone.normalizedHead.matrixWorld, 0.8);
      expect(camera.position.clone().sub(headWorld).dot(front)).toBeGreaterThan(0);
    }
    expect(clone.landmarks.chinY).toBeLessThan(clone.landmarks.eyeCenter[1]);
    expect(clone.landmarks.crownY).toBeGreaterThan(clone.landmarks.eyeCenter[1]);

    clone.dispose();
    vrm.scene.updateMatrixWorld(true);
    expect(snapshotLive(vrm)).toEqual(before);
    releaseLive();
    liveController.release();
  }, 60_000);

  it("복합 표정과 이진 시선의 모프가 실제 VRM 표정 관리자의 결과와 일치하고 다음 카드로 남지 않는다", async () => {
    const vrm = await fixture("sample.vrm");
    const manager = vrm.expressionManager;
    const bind = manager?.getExpression("ee")?.binds.find((item) => item instanceof VRMExpressionMorphTargetBind);
    if (!manager || !bind) throw new Error("샘플의 ee 모프가 필요합니다.");
    // 샘플은 본으로 시선을 움직인다. 별도 시선 채널에는 기존 모프를 연결해 이진 판정도 비교한다.
    const gaze = new VRMExpression("binaryGaze");
    gaze.isBinary = true;
    gaze.addBind(bind);
    manager.lookAtExpressionNames.push(gaze.expressionName);
    manager.registerExpression(gaze);
    const suppress = new VRMExpression("suppress");
    suppress.overrideLookAt = "blend";
    suppress.overrideBlink = "block";
    manager.registerExpression(suppress);

    const clone = ready(vrm, null);
    expect(clone.expressions.has("suppress")).toBe(false);
    const morphs = (meshes: Iterable<THREE.Mesh>) => Array.from(meshes, (mesh) => mesh.morphTargetInfluences?.slice());
    const neutral = morphs(clone.meshPairs.keys());
    const presets = EXPRESSION_PRESETS.filter(({ id }) => ["xf_joy", "xf_grin", "xf_wink"].includes(id));
    expect(presets).toHaveLength(3);
    const cases: Record<string, number>[] = [
      ...presets.map(({ weights }) => weights),
      { binaryGaze: 0.5 },
      { binaryGaze: 0.51 },
      { binaryGaze: 1, blink: 1, suppress: 0.2 },
    ];
    for (const expressionWeights of cases) {
      manager.resetValues();
      for (const [name, weight] of Object.entries(expressionWeights)) manager.setValue(name, weight);
      manager.update();
      const expected = morphs(clone.meshPairs.values());
      manager.resetValues();
      manager.setValue("angry", 0.4);
      manager.update();
      const live = morphs(clone.meshPairs.values());
      const restore = applyCharacterFaceHeadState(clone, { ...CARD_STATE, semanticMorphs: {}, expressionWeights });
      expect(morphs(clone.meshPairs.keys())).toEqual(expected);
      restore();
      expect(morphs(clone.meshPairs.keys())).toEqual(neutral);
      expect(morphs(clone.meshPairs.values())).toEqual(live);
      expect(manager.getValue("angry")).toBe(0.4);
    }
    clone.dispose();
    expect(clone.expressionManager.expressions).toHaveLength(0);
    expect(clone.expressions.size).toBe(0);
    expect(manager.getExpression("binaryGaze")).toBe(gaze);
  }, 60_000);

  it("얼굴이 −z 인 VRM0 도 얼굴 앞에서 찍는다", async () => {
    const vrm = await fixture("AliciaSolid.vrm");
    const before = snapshotLive(vrm);
    const clone = ready(vrm, null);
    expect(clone.landmarks.frontSign).toBe(-1);
    expect(clone.landmarks.eyeCenter[2]).toBeLessThan(0);
    const front = new THREE.Vector3(0, 0, -1).transformDirection(clone.normalizedHead.matrixWorld);
    const camera = characterFaceCropCamera(characterFaceCrop("eyes", clone.landmarks), clone.normalizedHead.matrixWorld, 0.8);
    expect(camera.position.clone().sub(clone.normalizedHead.getWorldPosition(new THREE.Vector3())).dot(front)).toBeGreaterThan(0);
    const restore = applyCharacterFaceHeadState(clone, CARD_STATE);
    restore();
    clone.dispose();
    expect(snapshotLive(vrm)).toEqual(before);
  }, 60_000);

  it("머리 본 · 얼굴 메시가 없는 모델은 이유와 함께 도해로 폴백한다", () => {
    const scene = new THREE.Group();
    const noHead = { scene, humanoid: { getRawBoneNode: () => null, getNormalizedBoneNode: () => null } } as unknown as VRM;
    expect(buildCharacterFaceHeadClone(noHead, null)).toEqual({ status: "unsupported", reason: CHARACTER_FACE_CLONE_NO_HEAD });
    const head = new THREE.Bone();
    scene.add(head);
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    const noMesh = {
      scene,
      humanoid: { getRawBoneNode: () => head, getNormalizedBoneNode: () => head, rawHumanBones: {}, normalizedHumanBones: {} },
    } as unknown as VRM;
    expect(buildCharacterFaceHeadClone(noMesh, null)).toEqual({ status: "unsupported", reason: CHARACTER_FACE_CLONE_NO_MESH });
  });
});
