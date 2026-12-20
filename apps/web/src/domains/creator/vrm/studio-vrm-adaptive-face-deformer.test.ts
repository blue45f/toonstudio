import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import {
  applyStudioVrmAdaptiveFaceMorphs,
  inspectStudioVrmAdaptiveFaceLandmarks,
  inspectStudioVrmAdaptiveFaceProfile,
} from "./studio-vrm-adaptive-face-deformer";
import { STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-authored-attachment";
import { harmonizeStudioVrmPropObject } from "./studio-vrm-custom-part-harmonizer";

import type { VRM } from "@pixiv/three-vrm";

function createAdaptiveVrm(options: { iris?: boolean } = {}): {
  vrm: VRM;
  face: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  iris: THREE.Mesh<THREE.BufferGeometry, THREE.Material> | null;
  head: THREE.Group;
  leftHand: THREE.Group;
} {
  const scene = new THREE.Group();
  const head = new THREE.Group();
  head.name = "HeadBone";
  const leftEye = new THREE.Group();
  leftEye.name = "LeftEyeBone";
  leftEye.position.set(-0.1, 0.1, 0.18);
  const rightEye = new THREE.Group();
  rightEye.name = "RightEyeBone";
  rightEye.position.set(0.1, 0.1, 0.18);
  head.add(leftEye, rightEye);
  scene.add(head);
  // T 포즈의 왼손: 머리 옆 바깥, 눈 높이 언저리. 손에 든 소품이 얼굴 스캔에 끼어드는지 볼 때 쓴다.
  const leftHand = new THREE.Group();
  leftHand.name = "LeftHandBone";
  leftHand.position.set(-0.5, 0.06, 0);
  scene.add(leftHand);

  const faceGeometry = new THREE.SphereGeometry(0.3, 20, 14);
  faceGeometry.scale(1, 1.18, 0.82);
  const face = new THREE.Mesh(faceGeometry, new THREE.MeshBasicMaterial());
  face.name = "FaceSkin";
  scene.add(face);

  let iris: THREE.Mesh<THREE.BufferGeometry, THREE.Material> | null = null;
  if (options.iris) {
    iris = new THREE.Mesh(new THREE.CircleGeometry(0.04, 16), new THREE.MeshBasicMaterial());
    iris.name = "LeftIris";
    iris.position.copy(leftEye.position);
    scene.add(iris);
  }

  const bones = new Map<string, THREE.Object3D>([
    ["head", head],
    ["leftEye", leftEye],
    ["rightEye", rightEye],
    ["leftHand", leftHand],
  ]);
  const vrm = {
    scene,
    humanoid: {
      getNormalizedBoneNode: (name: string) => bones.get(name) ?? null,
      getRawBoneNode: (name: string) => bones.get(name) ?? null,
    },
  } as unknown as VRM;
  return { vrm, face, iris, head, leftHand };
}

function copyPositions(geometry: THREE.BufferGeometry): Float32Array {
  const position = geometry.getAttribute("position");
  const values = new Float32Array(position.count * 3);
  for (let index = 0; index < position.count; index += 1) {
    values[index * 3] = position.getX(index);
    values[index * 3 + 1] = position.getY(index);
    values[index * 3 + 2] = position.getZ(index);
  }
  return values;
}

function maximumDelta(left: Float32Array, right: Float32Array): number {
  let maximum = 0;
  for (let index = 0; index < left.length; index += 1) {
    maximum = Math.max(maximum, Math.abs(left[index] - right[index]));
  }
  return maximum;
}

type PropSpec = Readonly<{
  /** 본에 붙인 VRM 소품은 `prop:<소품 ID>`, 장면 소품(SceneProp3D)은 이름 없는 그룹(null)이다. */
  rootName: string | null;
  propId: string;
  geometry: THREE.BufferGeometry;
  /** Tripo·채색 팩 GLB 는 내보내기 이름을 지워 본체가 이름 없이 붙는다. Blender 아틀리에 GLB 는 이름이 남는다. */
  bodyName?: string;
  materialName?: string;
}>;

type MountedProp = Readonly<{ meshes: readonly THREE.Mesh[]; release: () => void }>;

/** 화면과 같은 소품 그래프를 본 아래에 붙인다. MToon 통합이 `<본체 이름 또는 소품 ID>:outline` 외곽선을 단다. */
function mountProp(bone: THREE.Object3D, spec: PropSpec): MountedProp {
  const root = new THREE.Group();
  if (spec.rootName !== null) root.name = spec.rootName;
  const material = new THREE.MeshStandardMaterial({ color: "#9a6b47" });
  material.name = spec.materialName ?? "";
  const body = new THREE.Mesh(spec.geometry, material);
  body.name = spec.bodyName ?? "";
  root.add(body);
  bone.add(root);
  const restore = harmonizeStudioVrmPropObject(root, null, { propId: spec.propId });
  const meshes: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) meshes.push(node);
  });
  return {
    meshes,
    release: () => {
      restore();
      root.removeFromParent();
    },
  };
}

/** 곰 인형(Tripo): 왼손에 앉혀 든다. 팩 GLB 라 본체 이름은 지워지고 외곽선만 `teddyBear:outline` 이다. */
function mountTeddyBear(leftHand: THREE.Object3D): MountedProp {
  return mountProp(leftHand, {
    rootName: "prop:teddyBear",
    propId: "teddyBear",
    geometry: new THREE.BoxGeometry(0.12, 0.12, 0.12),
  });
}

/** 토끼 귀 머리띠(Tripo): 머리 위를 넘어 양옆 귀 높이까지 내려오는 띠. */
function mountBunnyEars(head: THREE.Object3D): MountedProp {
  return mountProp(head, {
    rootName: "prop:bunnyEars",
    propId: "bunnyEars",
    geometry: new THREE.TorusGeometry(0.31, 0.015, 6, 24, Math.PI),
  });
}

type FaceReading = Readonly<{
  landmarks: ReturnType<typeof inspectStudioVrmAdaptiveFaceLandmarks>;
  profile: ReturnType<typeof inspectStudioVrmAdaptiveFaceProfile>;
  /** 귀 크기 조형을 건 동안의 얼굴 정점 위치. */
  earSized: Float32Array;
  /** 귀 크기 조형이 지오메트리를 바꿔 끼우거나 정점을 옮긴 소품 메시. */
  touchedProps: readonly string[];
}>;

function readFace(
  vrm: VRM,
  face: THREE.Mesh<THREE.BufferGeometry, THREE.Material>,
  props: readonly THREE.Mesh[] = [],
): FaceReading {
  const landmarks = inspectStudioVrmAdaptiveFaceLandmarks(vrm);
  const profile = inspectStudioVrmAdaptiveFaceProfile(vrm);
  const before = props.map((mesh) => ({ mesh, geometry: mesh.geometry, positions: copyPositions(mesh.geometry) }));
  const release = applyStudioVrmAdaptiveFaceMorphs(vrm, { earSize: 0.8 });
  try {
    return {
      landmarks,
      profile,
      earSized: copyPositions(face.geometry),
      touchedProps: before
        .filter(({ mesh, geometry, positions }) =>
          mesh.geometry !== geometry || maximumDelta(copyPositions(mesh.geometry), positions) > 0)
        .map(({ mesh }) => mesh.name || "(이름 없는 본체)"),
    };
  } finally {
    release();
  }
}

/** 같은 모델을 소품 없이 한 번, 소품을 붙여 한 번 읽는다. 소품은 끝나면 떼어 낸다. */
function readWithProps(
  mount: (bones: Readonly<{ head: THREE.Group; leftHand: THREE.Group }>) => readonly MountedProp[],
): Readonly<{ original: Float32Array; bare: FaceReading; propped: FaceReading; propMeshes: readonly THREE.Mesh[] }> {
  const { vrm, face, head, leftHand } = createAdaptiveVrm();
  const original = copyPositions(face.geometry);
  const bare = readFace(vrm, face);
  const mounted = mount({ head, leftHand });
  try {
    const propMeshes = mounted.flatMap((prop) => prop.meshes);
    return { original, bare, propped: readFace(vrm, face, propMeshes), propMeshes };
  } finally {
    for (const prop of mounted) prop.release();
  }
}

/** 조형으로 움직인 정점 수를 정중선(x=0) 양쪽으로 나눠 센다. */
function movedSides(original: Float32Array, changed: Float32Array): Readonly<{ negativeX: number; positiveX: number }> {
  let negativeX = 0;
  let positiveX = 0;
  for (let index = 0; index < original.length; index += 3) {
    const moved = original[index] !== changed[index]
      || original[index + 1] !== changed[index + 1]
      || original[index + 2] !== changed[index + 2];
    if (!moved) continue;
    if (original[index] < 0) negativeX += 1;
    else positiveX += 1;
  }
  return { negativeX, positiveX };
}

describe("studio-vrm-adaptive-face-deformer", () => {
  it("discovers bounded adaptive controls from a face mesh and humanoid landmarks", () => {
    const { vrm } = createAdaptiveVrm({ iris: true });
    const profile = inspectStudioVrmAdaptiveFaceProfile(vrm);

    expect(profile.status).toBe("ready");
    expect(profile.meshCount).toBeGreaterThanOrEqual(2);
    expect(profile.capabilities.map((entry) => entry.id)).toEqual(
      expect.arrayContaining([
        "eyeSize",
        "eyeSpacing",
        "eyeTilt",
        "irisSize",
        "noseHeight",
        "noseWidth",
        "mouthWidth",
        "lipFullness",
        "earSize",
      ]),
    );
  });

  it("replaces geometry reversibly without mutating the source buffer", () => {
    const { vrm, face } = createAdaptiveVrm();
    const originalGeometry = face.geometry;
    const originalPositions = copyPositions(originalGeometry);

    const release = applyStudioVrmAdaptiveFaceMorphs(vrm, {
      eyeSize: 0.7,
      noseWidth: 0.55,
      mouthWidth: -0.35,
      lipFullness: 0.45,
    });

    expect(face.geometry).not.toBe(originalGeometry);
    const changedPositions = copyPositions(face.geometry);
    expect(maximumDelta(originalPositions, changedPositions)).toBeGreaterThan(0.001);
    expect(maximumDelta(originalPositions, changedPositions)).toBeLessThan(0.1);
    expect(copyPositions(originalGeometry)).toEqual(originalPositions);

    release();
    expect(face.geometry).toBe(originalGeometry);
    expect(copyPositions(face.geometry)).toEqual(originalPositions);
  });

  it("lets native semantic channels exclude the matching adaptive correction", () => {
    const { vrm, face } = createAdaptiveVrm();
    const originalGeometry = face.geometry;
    const release = applyStudioVrmAdaptiveFaceMorphs(
      vrm,
      { eyeSize: 1 },
      new Set(["eyeSize"]),
    );

    expect(face.geometry).toBe(originalGeometry);
    release();
    expect(face.geometry).toBe(originalGeometry);
  });

  it("scales a separately named iris mesh while preserving its original geometry", () => {
    const { vrm, iris } = createAdaptiveVrm({ iris: true });
    if (!iris) throw new Error("missing iris");
    const originalGeometry = iris.geometry;
    const before = copyPositions(originalGeometry);
    const release = applyStudioVrmAdaptiveFaceMorphs(vrm, { irisSize: 0.8 });

    expect(iris.geometry).not.toBe(originalGeometry);
    expect(maximumDelta(before, copyPositions(iris.geometry))).toBeGreaterThan(0.002);
    release();
    expect(iris.geometry).toBe(originalGeometry);
  });
});

describe("본·손에 붙인 소품은 얼굴 스캔 대상이 아니다", () => {
  it("왼손 prop:teddyBear·머리 prop:bunnyEars 의 외곽선은 얼굴 기준점과 조형 프로필을 바꾸지 않는다", () => {
    const { bare, propped, propMeshes } = readWithProps(({ head, leftHand }) => [
      mountTeddyBear(leftHand),
      mountBunnyEars(head),
    ]);
    // 화면과 같은 그래프인지 먼저 본다: 이름 없는 본체 + MToon 통합이 단 `<소품 ID>:outline`(외곽선 키).
    expect(propMeshes.map((mesh) => mesh.name)).toEqual(["", "teddyBear:outline", "", "bunnyEars:outline"]);
    expect(propMeshes.filter((mesh) => mesh.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] === true)).toHaveLength(2);
    expect(propped.landmarks).toEqual(bare.landmarks);
    expect(propped.profile).toEqual(bare.profile);
  });

  it("소품이 붙어도 귀 크기는 맨 모델과 같은 얼굴 정점을 양쪽에서 똑같이 움직이고 소품 지오메트리는 건드리지 않는다", () => {
    const { original, bare, propped } = readWithProps(({ head, leftHand }) => [
      mountTeddyBear(leftHand),
      mountBunnyEars(head),
    ]);
    const bareSides = movedSides(original, bare.earSized);
    // 전제: 맨 모델은 머리 양옆 두 귀를 잡는다.
    expect(bareSides.negativeX).toBeGreaterThan(0);
    expect(bareSides.positiveX).toBeGreaterThan(0);
    expect(movedSides(original, propped.earSized)).toEqual(bareSides);
    expect(propped.earSized).toEqual(bare.earSized);
    expect(propped.touchedProps).toEqual([]);
  });

  it("내보내기 이름이 남는 GLB 소품(prop:headphones 의 headphones:… 본체)도 머리 피부로 읽히지 않는다", () => {
    const { bare, propped, propMeshes } = readWithProps(({ head }) => [mountProp(head, {
      rootName: "prop:headphones",
      propId: "headphones",
      geometry: new THREE.TorusGeometry(0.33, 0.03, 6, 24, Math.PI),
      bodyName: "headphones:HeadphonesV5_LeatherCushion",
      materialName: "HeadphonesV5_LeatherCushion",
    })]);
    expect(propMeshes.map((mesh) => mesh.name)).toEqual([
      "headphones:HeadphonesV5_LeatherCushion",
      "headphones:HeadphonesV5_LeatherCushion:outline",
    ]);
    expect(propped.landmarks).toEqual(bare.landmarks);
    expect(propped.profile).toEqual(bare.profile);
    expect(propped.earSized).toEqual(bare.earSized);
    expect(propped.touchedProps).toEqual([]);
  });

  it("장면 소품(SceneProp3D)처럼 이름 없는 그룹에 붙은 bear:outline 도 귀 역할을 가로채지 않는다", () => {
    const { bare, propped, propMeshes } = readWithProps(({ leftHand }) => [mountProp(leftHand, {
      rootName: null,
      propId: "bear",
      geometry: new THREE.BoxGeometry(0.12, 0.12, 0.12),
    })]);
    expect(propMeshes.map((mesh) => mesh.name)).toEqual(["", "bear:outline"]);
    expect(propped.landmarks).toEqual(bare.landmarks);
    expect(propped.profile).toEqual(bare.profile);
    expect(propped.earSized).toEqual(bare.earSized);
    expect(propped.touchedProps).toEqual([]);
  });

  it("실제 귀 메시·셰이퍼 정식 파츠·포지 얼굴 장식은 예전처럼 조형 대상으로 찾는다", () => {
    const { vrm } = createAdaptiveVrm();
    const earMesh = (name: string, side: -1 | 1) => {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.05), new THREE.MeshBasicMaterial());
      ear.name = name;
      ear.position.set(side * 0.31, 0.05, 0);
      return ear;
    };
    const avatarEar = earMesh("Ear_L", -1);
    // 셰이퍼 정식 파츠(CanonicalPart:)와 아바타 생성기(포지) 장식은 isStudioVrmCustomPart 로는 「추가 파츠」지만
    // 얼굴의 일부라 계속 조형 대상이어야 한다.
    const canonicalEar = earMesh("CanonicalPart:Ear_R", 1);
    canonicalEar.userData.characterCanonicalPart = true;
    const forge = new THREE.Group();
    forge.name = "ToonStudioAvatarForge";
    forge.userData.toonSpectrumAvatarForge = true;
    const accent = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), new THREE.MeshBasicMaterial());
    accent.name = "ToonStudioAvatarForgeFaceAccent_blush";
    accent.position.set(0.12, 0.02, 0.23);
    forge.add(accent);
    vrm.scene.add(avatarEar, canonicalEar, forge);

    const profile = inspectStudioVrmAdaptiveFaceProfile(vrm);
    expect(profile.meshCount).toBe(4);
    expect(profile.capabilities.find((entry) => entry.id === "earSize")).toEqual({
      id: "earSize",
      meshCount: 4,
      roles: ["skin", "ear"],
    });
    const earGeometries = [avatarEar.geometry, canonicalEar.geometry];
    const release = applyStudioVrmAdaptiveFaceMorphs(vrm, { earSize: 0.8 });
    expect(avatarEar.geometry).not.toBe(earGeometries[0]);
    expect(canonicalEar.geometry).not.toBe(earGeometries[1]);
    release();
    expect(avatarEar.geometry).toBe(earGeometries[0]);
    expect(canonicalEar.geometry).toBe(earGeometries[1]);
  });

  it("외곽선 키가 달린 셸은 역할을 갖지 않아도 같은 자리를 공유하는 얼굴 메시를 따라 똑같이 움직인다", () => {
    const { vrm, face } = createAdaptiveVrm();
    const outlineMaterial = new THREE.MeshBasicMaterial();
    outlineMaterial.name = "FaceSkin:outline";
    const shell = new THREE.Mesh(face.geometry, outlineMaterial);
    shell.name = "FaceSkin:outline";
    shell.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] = true;
    face.add(shell);
    const originalGeometry = shell.geometry;

    const release = applyStudioVrmAdaptiveFaceMorphs(vrm, { eyeSize: 0.7, earSize: 0.8 });
    expect(shell.geometry).not.toBe(originalGeometry);
    expect(copyPositions(shell.geometry)).toEqual(copyPositions(face.geometry));
    release();
    expect(shell.geometry).toBe(originalGeometry);
    // 셸은 얼굴 메시로 세지 않는다. 이름에 face 가 들어 있어도 역할(기준점·프로필)은 원본 메시 몫이다.
    expect(inspectStudioVrmAdaptiveFaceProfile(vrm).meshCount).toBe(1);
  });
});

function measuredFace() {
  const { vrm, face, head } = createAdaptiveVrm();
  face.geometry = new THREE.BufferGeometry().copy(face.geometry);
  const eyes = [-1, 1].map(side => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.037, 12, 8));
    eye.name = "EyeWhite";
    eye.position.set(0.1 * side, 0.1, 0.19);
    head.add(eye);
    return eye;
  });
  const scarf = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.2, 5, 5));
  scarf.name = "Scarf";
  vrm.scene.add(scarf);
  const target = { scene: vrm.scene, humanoid: vrm.humanoid, meta: { metaVersion: "1" } };
  return { target, head, face, eyes, scarf };
}

describe("얼굴 조형 반복 편집", () => {
  it("같은 두상의 이음매만 재사용하고 위치·인덱스·행렬·방향·역할이 바뀌면 다시 잰다", () => {
    const { target, face, eyes, scarf, head } = measuredFace();
    expect(inspectStudioVrmAdaptiveFaceLandmarks(target)?.source).toBe("mesh");
    const index = scarf.geometry.index;
    if (!index) throw new Error("이음매 검사 대상의 인덱스가 없습니다.");
    const reads = vi.spyOn(index, "getX");
    const apply = (size: number) => {
      const original = face.geometry;
      const release = applyStudioVrmAdaptiveFaceMorphs(target, { eyeSize: size, mouthWidth: 0.5 });
      const points = copyPositions(face.geometry);
      release();
      expect(face.geometry).toBe(original);
      return points;
    };
    const first = apply(0.55);
    expect(reads).toHaveBeenCalled();
    reads.mockClear();
    expect(apply(0.35)).not.toEqual(first);
    expect(apply(0.55)).toEqual(first);
    expect(reads).not.toHaveBeenCalled();

    const eye = eyes[0];
    const position = eye.geometry.getAttribute("position");
    const triangles = face.geometry.index;
    if (!triangles) throw new Error("피부 메시의 인덱스가 없습니다.");
    for (const change of [
      () => { head.rotation.z = 0.04; },
      () => { head.scale.setScalar(1.05); },
      () => { face.scale.x = 1.1; },
      () => { position.setX(0, position.getX(0) + 0.001); },
      () => { position.needsUpdate = true; },
      () => { triangles.setX(0, triangles.getX(4)); },
      () => { triangles.array = triangles.array.slice(); },
      () => { eye.geometry.setAttribute("position", position.clone()); },
      () => { face.geometry = face.geometry.clone(); },
      () => { target.meta.metaVersion = "0"; },
      () => { eyes.forEach(mesh => { mesh.name = "EyeIris"; }); },
    ]) {
      change();
      reads.mockClear();
      apply(0.55);
      expect(reads, String(change)).toHaveBeenCalled();
    }
    reads.mockRestore();
  });

  it("이음매를 공유하던 셸이 움직이거나 교체돼도 현재 연결된 셸만 얼굴을 따른다", () => {
    const { target, face } = measuredFace();
    const shell = new THREE.Mesh(face.geometry.clone());
    shell.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] = true;
    target.scene.add(shell);
    const edit = (joined: boolean) => {
      const original = shell.geometry;
      const release = applyStudioVrmAdaptiveFaceMorphs(target, { eyeSize: 0.6 });
      if (joined) {
        expect(shell.geometry).not.toBe(original);
        expect(copyPositions(shell.geometry)).toEqual(copyPositions(face.geometry));
      } else {
        expect(shell.geometry).toBe(original);
      }
      release();
      expect(shell.geometry).toBe(original);
    };
    edit(true);
    edit(true);
    shell.position.x = 0.001;
    edit(false);
    shell.position.x = 0;
    edit(true);
    const moved = shell.geometry.getAttribute("position").clone();
    for (let i = 0; i < moved.count; i++) moved.setX(i, moved.getX(i) + 0.001);
    shell.geometry.setAttribute("position", moved);
    edit(false);
    shell.geometry = face.geometry.clone();
    edit(true);
  });

  it("눈 본으로 추정한 머리는 포즈가 바뀐 뒤 이전 기준점을 적용하지 않는다", () => {
    const { vrm, face, head } = createAdaptiveVrm();
    const target = { scene: vrm.scene, humanoid: vrm.humanoid, meta: { metaVersion: "1" } };
    expect(inspectStudioVrmAdaptiveFaceLandmarks(target)?.source).toBe("bones");
    const apply = () => {
      const release = applyStudioVrmAdaptiveFaceMorphs(target, { eyeSize: 0.9 });
      const points = copyPositions(face.geometry);
      release();
      return points;
    };
    const initial = apply();
    head.position.y = -0.035;
    expect(apply()).not.toEqual(initial);
    head.position.y = 0;
    expect(apply()).toEqual(initial);
  });

  it("표정 채널을 유지하면서 임시 렌더 버퍼만 해제하고 새 위치의 경계를 정확히 계산한다", () => {
    const { target, face } = measuredFace();
    const source = face.geometry;
    source.addGroup(0, 120, 0);
    source.setDrawRange(0, 120);
    source.morphTargetsRelative = true;
    const expression = new THREE.Float32BufferAttribute(source.getAttribute("position").count * 3, 3);
    expression.setXYZ(0, 0.03, 0.06, -0.03);
    source.morphAttributes.position = [expression];
    face.updateMorphTargets();
    if (!face.morphTargetInfluences) throw new Error("표정 채널이 없습니다.");
    face.morphTargetInfluences[0] = 0.47;
    const other = face.clone();
    const originalDisposed = vi.fn();
    source.addEventListener("dispose", originalDisposed);
    const release = applyStudioVrmAdaptiveFaceMorphs(target, { eyeSize: 0.7 });
    const active = face.geometry;
    const disposed = vi.fn();
    active.addEventListener("dispose", disposed);
    expect(active).not.toBe(source);
    expect(active.index).not.toBe(source.index);
    for (const name of Object.keys(source.attributes)) {
      expect(active.getAttribute(name)).not.toBe(source.getAttribute(name));
    }
    expect(active.groups).toEqual(source.groups);
    expect(active.drawRange).toEqual(source.drawRange);
    expect(active.morphAttributes.position).not.toBe(source.morphAttributes.position);
    expect(active.morphAttributes.position?.[0]).toBe(expression);
    expect(active.morphTargetsRelative).toBe(true);
    const reference = source.clone().setAttribute("position", active.getAttribute("position"));
    reference.computeBoundingBox();
    reference.computeBoundingSphere();
    if (!active.boundingBox) active.computeBoundingBox();
    if (!active.boundingSphere) active.computeBoundingSphere();
    expect(active.boundingBox).toEqual(reference.boundingBox);
    expect(active.boundingSphere).toEqual(reference.boundingSphere);
    release();
    expect(face.geometry).toBe(source);
    expect(other.geometry).toBe(source);
    expect(face.morphTargetInfluences[0]).toBe(0.47);
    expect(disposed).toHaveBeenCalledOnce();
    expect(originalDisposed).not.toHaveBeenCalled();
    reference.dispose();
  });
});
