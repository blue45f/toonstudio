/**
 * 번들 VRM 실물로 적응형 얼굴 조형이 **보이는 얼굴**을 실제로 움직이는지 잰다.
 *
 * 배경: 예전 변형기는 눈 본을 기준점·단위로 썼다. VRoid 계열(루미·루빈·시온)의 눈 본은 얼굴 표면보다
 * 3~6cm 뒤에 있고 간격도 실제 눈 간격의 절반이 안 돼서, 눈·코·귀 마스크가 보이는 정점을 하나도
 * 덮지 못했다(이동량 0mm, 알리시아도 0.04~2.6mm). 이 테스트는 그 회귀를 막는다.
 *
 * 문턱 1mm 의 근거: 얼굴(약 22cm)이 뷰포트 높이 600px 정도를 채우는 기본 프레이밍에서 1mm 는 약
 * 2.7px 로 눈으로 구분되는 최소 변화이고, 부동소수 잡음(1e-6m)보다 세 자릿수 이상 크며, 고치기 전
 * 알리시아 눈 크기 이동량(0.04mm)보다 25배 크다. 상한 12mm 는 얼굴 부위가 서로 겹치거나 뚫고
 * 나가지 않는 보수적 한계다.
 */
import { readFileSync } from "node:fs";

import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import {
  applyStudioVrmAdaptiveFaceMorphs,
  inspectStudioVrmAdaptiveFaceLandmarks,
  inspectStudioVrmAdaptiveFaceProfile,
} from "./studio-vrm-adaptive-face-deformer";
import { harmonizeStudioVrmPropObject } from "./studio-vrm-custom-part-harmonizer";
import { applyStudioVrmSemanticFaceMorphs, inspectStudioVrmSemanticFaceMorphProfile } from "./studio-vrm-semantic-face-morph";

import type { AvatarForgeSemanticFaceMorphState } from "./studio-vrm-avatar-forge";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

const VISIBLE_MM = 1;
const MAX_MM = 12;

type MeshSample = Readonly<{
  mesh: THREE.Mesh;
  material: string;
  geometry: THREE.BufferGeometry;
  /** 모델(파일) 좌표로 옮긴 원본 정점 위치. 인덱스가 실제로 쓰는 정점만. */
  used: readonly number[];
  model: Float32Array;
  toModel: THREE.Matrix4;
}>;

const vrmCache = new Map<string, Promise<VRM>>();

function loadVrm(file: string): Promise<VRM> {
  const cached = vrmCache.get(file);
  if (cached) return cached;
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const pending = loader
    .parseAsync(Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}`)).buffer, "")
    .then((gltf) => {
      const vrm = gltf.userData.vrm as VRM;
      if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
      vrm.scene.updateMatrixWorld(true);
      return vrm;
    });
  vrmCache.set(file, pending);
  return pending;
}

function materialName(mesh: THREE.Mesh): string {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return materials.map((material) => material.name).join(" ");
}

/** 스킨 메시는 바인드 행렬로, 일반 메시는 장면 기준 행렬로 모델 좌표에 옮긴다(포즈와 무관). */
function modelMatrix(vrm: VRM, mesh: THREE.Mesh): THREE.Matrix4 {
  const skinned = mesh as THREE.SkinnedMesh;
  if (skinned.isSkinnedMesh) return skinned.bindMatrix.clone();
  return new THREE.Matrix4().copy(vrm.scene.matrixWorld).invert().multiply(mesh.matrixWorld);
}

function sampleMeshes(vrm: VRM): MeshSample[] {
  const samples: MeshSample[] = [];
  vrm.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    const position = geometry.getAttribute("position");
    if (!position) return;
    const used = new Set<number>();
    if (geometry.index) {
      for (let item = 0; item < geometry.index.count; item += 1) used.add(geometry.index.getX(item));
    } else {
      for (let vertex = 0; vertex < position.count; vertex += 1) used.add(vertex);
    }
    const toModel = modelMatrix(vrm, mesh);
    const ordered = [...used].sort((a, b) => a - b);
    const model = new Float32Array(ordered.length * 3);
    const point = new THREE.Vector3();
    ordered.forEach((vertex, item) => {
      point.fromBufferAttribute(position, vertex).applyMatrix4(toModel);
      model.set([point.x, point.y, point.z], item * 3);
    });
    samples.push({ mesh, material: materialName(mesh), geometry, used: ordered, model, toModel });
  });
  return samples;
}

/** 현재 메시 지오메트리와 원본의 차이(모델 좌표, m). 정점 순서는 sample.used 와 같다. */
function displacements(sample: MeshSample): Float32Array {
  const position = sample.mesh.geometry.getAttribute("position");
  const out = new Float32Array(sample.used.length * 3);
  const point = new THREE.Vector3();
  sample.used.forEach((vertex, item) => {
    point.fromBufferAttribute(position, vertex).applyMatrix4(sample.toModel);
    out[item * 3] = point.x - sample.model[item * 3];
    out[item * 3 + 1] = point.y - sample.model[item * 3 + 1];
    out[item * 3 + 2] = point.z - sample.model[item * 3 + 2];
  });
  return out;
}

function maxMillimeters(samples: readonly MeshSample[], pattern: RegExp): number {
  let maximum = 0;
  for (const sample of samples) {
    if (!pattern.test(sample.material)) continue;
    const delta = displacements(sample);
    for (let item = 0; item < delta.length; item += 3) {
      maximum = Math.max(maximum, Math.hypot(delta[item], delta[item + 1], delta[item + 2]) * 1000);
    }
  }
  return maximum;
}

function withMorph<T>(
  vrm: VRM,
  state: AvatarForgeSemanticFaceMorphState,
  measure: () => T,
): T {
  const release = applyStudioVrmSemanticFaceMorphs(vrm, state);
  try {
    return measure();
  } finally {
    release();
  }
}

/** 눈 흰자 경계 상자 중심(모델 좌표). 테스트 쪽 독립 기준점이다. */
function eyeWhiteCenter(samples: readonly MeshSample[], pattern: RegExp): THREE.Vector3 {
  const box = new THREE.Box3();
  for (const sample of samples) {
    if (!pattern.test(sample.material)) continue;
    for (let item = 0; item < sample.model.length; item += 3) {
      box.expandByPoint(new THREE.Vector3(sample.model[item], sample.model[item + 1], sample.model[item + 2]));
    }
  }
  return box.getCenter(new THREE.Vector3());
}

type BoneProp = Readonly<{ root: THREE.Group; meshes: readonly THREE.Mesh[]; release: () => void }>;

/**
 * 화면과 같은 소품 그래프(`prop:<ID>` 루트 · 이름 없는 본체 · MToon 통합의 `<ID>:outline`)를 정규화 본에 붙인다.
 * 스마트 리그가 없는 예전(V1) 소품이 쓰는 경로다(정규화 본으로 createPortal). 팩 GLB 는 본체 이름이 지워진다.
 * `modelCenter` 를 주면 소품 중심을 그 모델 좌표에 둔다.
 */
function mountBoneProp(
  vrm: VRM,
  bone: VRMHumanBoneName,
  propId: string,
  geometry: THREE.BufferGeometry,
  place: Readonly<{ local?: THREE.Vector3; modelCenter?: THREE.Vector3 }>,
): BoneProp {
  const node = vrm.humanoid.getNormalizedBoneNode(bone);
  if (!node) throw new Error(`정규화 본 ${bone} 이 없다`);
  vrm.scene.updateMatrixWorld(true);
  const root = new THREE.Group();
  root.name = `prop:${propId}`;
  if (place.modelCenter) {
    root.position.copy(node.worldToLocal(place.modelCenter.clone().applyMatrix4(vrm.scene.matrixWorld)));
  } else if (place.local) {
    root.position.copy(place.local);
  }
  root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: "#9a6b47" })));
  node.add(root);
  const restore = harmonizeStudioVrmPropObject(root, null, { propId });
  vrm.scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) meshes.push(child);
  });
  return {
    root,
    meshes,
    release: () => {
      restore();
      root.removeFromParent();
      vrm.scene.updateMatrixWorld(true);
    },
  };
}

/** 소품 경계 상자(모델 좌표). */
function modelBox(vrm: VRM, object: THREE.Object3D): THREE.Box3 {
  vrm.scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  return box.applyMatrix4(new THREE.Matrix4().copy(vrm.scene.matrixWorld).invert());
}

type FaceSnapshot = Readonly<{
  landmarks: ReturnType<typeof inspectStudioVrmAdaptiveFaceLandmarks>;
  profile: ReturnType<typeof inspectStudioVrmAdaptiveFaceProfile>;
  /** 적응형 귀 크기 1 을 건 동안 아바타 메시마다의 정점 이동량(모델 좌표, m). */
  earSize: readonly Float32Array[];
  /** 귀 크기 조형이 지오메트리를 바꿔 끼운 소품 메시. */
  touchedProps: readonly string[];
}>;

function snapshotFace(vrm: VRM, samples: readonly MeshSample[], props: readonly THREE.Mesh[] = []): FaceSnapshot {
  const landmarks = inspectStudioVrmAdaptiveFaceLandmarks(vrm);
  const profile = inspectStudioVrmAdaptiveFaceProfile(vrm);
  const geometries = props.map((mesh) => mesh.geometry);
  const release = applyStudioVrmAdaptiveFaceMorphs(vrm, { earSize: 1 });
  try {
    return {
      landmarks,
      profile,
      earSize: samples.map((sample) => displacements(sample)),
      touchedProps: props
        .filter((mesh, index) => mesh.geometry !== geometries[index])
        .map((mesh) => mesh.name || "(이름 없는 본체)"),
    };
  } finally {
    release();
  }
}

/** 움직인 정점 수를 얼굴 정중선 양쪽으로 나눠 센다. */
function movedSides(
  samples: readonly MeshSample[],
  moved: readonly Float32Array[],
  midX: number,
): Readonly<{ below: number; above: number }> {
  let below = 0;
  let above = 0;
  samples.forEach((sample, index) => {
    const delta = moved[index];
    for (let item = 0; item < delta.length; item += 3) {
      if (delta[item] === 0 && delta[item + 1] === 0 && delta[item + 2] === 0) continue;
      if (sample.model[item] < midX) below += 1;
      else above += 1;
    }
  });
  return { below, above };
}

type ModelCase = Readonly<{
  label: string;
  file: string;
  eyeWhite: RegExp;
  skin: RegExp;
  iris: RegExp | null;
}>;

const VROID_SKIN = /Face_00_SKIN/u;
const MODELS: readonly ModelCase[] = [
  { label: "루미", file: "sample.vrm", eyeWhite: /EyeWhite/u, skin: VROID_SKIN, iris: /EyeIris/u },
  { label: "루빈", file: "Victoria_Rubin.vrm", eyeWhite: /EyeWhite/u, skin: VROID_SKIN, iris: /EyeIris/u },
  { label: "시온", file: "Sendagaya_Shibu.vrm", eyeWhite: /EyeWhite/u, skin: VROID_SKIN, iris: /EyeIris/u },
  { label: "알리시아", file: "AliciaSolid.vrm", eyeWhite: /Alicia_eye_white/u, skin: /^Alicia_face\b/u, iris: null },
];

describe("적응형 얼굴 조형 — 번들 VRM 실측", () => {
  describe.each(MODELS)("$label($file)", ({ file, eyeWhite, skin, iris }) => {
    it("여러 부위를 혼합한 뒤 공유 장면이 실제로 적용된 얼굴만 받아들인다", async () => {
      const vrm = await loadVrm(file);
      const profile = inspectStudioVrmSemanticFaceMorphProfile(vrm);
      const values = Object.fromEntries(profile.controls.map(({ id, maximum }) => [id, maximum > 0 ? 0.18 : -0.18]));
      const check: { current: (() => boolean) | null } = { current: null };
      const remove = applyStudioVrmSemanticFaceMorphs(vrm, values, check);
      try {
        expect(profile.controls.some(control => control.provider === "adaptive-mesh")).toBe(true);
        expect(check.current?.()).toBe(true);
      } finally {
        remove();
      }
      expect(check.current).toBeNull();
    });

    it(`눈 크기 1 은 눈 흰자와 눈가 피부를 ${VISIBLE_MM}mm 이상 움직인다`, async () => {
      const vrm = await loadVrm(file);
      const samples = sampleMeshes(vrm);
      const [eyes, lids] = withMorph(vrm, { eyeSize: 1 }, () => [
        maxMillimeters(samples, eyeWhite),
        maxMillimeters(samples, skin),
      ]);
      expect(eyes).toBeGreaterThanOrEqual(VISIBLE_MM);
      expect(lids).toBeGreaterThanOrEqual(VISIBLE_MM);
      expect(Math.max(eyes, lids)).toBeLessThanOrEqual(MAX_MM);
    });

    it(`코 높이·귀 크기·입 너비 1 은 얼굴 피부를 ${VISIBLE_MM}mm 이상 움직인다`, async () => {
      const vrm = await loadVrm(file);
      const samples = sampleMeshes(vrm);
      for (const id of ["noseHeight", "earSize", "mouthWidth"] as const) {
        const moved = withMorph(vrm, { [id]: 1 }, () => maxMillimeters(samples, skin));
        expect(moved, id).toBeGreaterThanOrEqual(VISIBLE_MM);
        expect(moved, id).toBeLessThanOrEqual(MAX_MM);
      }
    });

    it(iris ? `홍채 크기를 최대로 늘리면 ${VISIBLE_MM}mm 이상 움직인다` : "별도 홍채가 없으면 크기 조절 및 반영 확인에서 제외한다", async () => {
      const vrm = await loadVrm(file);
      if (!iris) {
        const profile = inspectStudioVrmSemanticFaceMorphProfile(vrm);
        expect(profile.controls.some(control => control.id === "irisSize")).toBe(false);
        const check: { current: (() => boolean) | null } = { current: null };
        const remove = applyStudioVrmSemanticFaceMorphs(vrm, { irisSize: 1, eyeSize: 0.2 }, check);
        try {
          expect(check.current?.()).toBe(false);
        } finally {
          remove();
        }
        return;
      }
      const samples = sampleMeshes(vrm);
      const moved = withMorph(vrm, { irisSize: 1 }, () => maxMillimeters(samples, iris));
      expect(moved).toBeGreaterThanOrEqual(VISIBLE_MM);
      expect(moved).toBeLessThanOrEqual(MAX_MM);
    });

    it("변형은 얼굴 주변에만 머물고, 해제하면 원래 지오메트리 객체와 위치로 돌아간다", async () => {
      const vrm = await loadVrm(file);
      const samples = sampleMeshes(vrm);
      const center = eyeWhiteCenter(samples, eyeWhite);
      const state: AvatarForgeSemanticFaceMorphState = {
        eyeSize: 1, eyeSpacing: -1, eyeTilt: 1, irisSize: -1,
        noseHeight: -1, noseWidth: 1, mouthWidth: 1, lipFullness: 1, earSize: 1,
      };
      let far = 0;
      withMorph(vrm, state, () => {
        for (const sample of samples) {
          const delta = displacements(sample);
          for (let item = 0; item < delta.length; item += 3) {
            const distance = Math.hypot(
              sample.model[item] - center.x,
              sample.model[item + 1] - center.y,
              sample.model[item + 2] - center.z,
            );
            if (distance < 0.16) continue;
            far = Math.max(far, Math.hypot(delta[item], delta[item + 1], delta[item + 2]));
          }
        }
      });
      expect(far).toBe(0);
      for (const sample of samples) {
        expect(sample.mesh.geometry).toBe(sample.geometry);
        expect(displacements(sample).every((value) => value === 0)).toBe(true);
      }
    });

    it("값이 모두 0 이면 지오메트리를 바꾸지 않는다", async () => {
      const vrm = await loadVrm(file);
      const samples = sampleMeshes(vrm);
      const release = applyStudioVrmSemanticFaceMorphs(vrm, { eyeSize: 0, noseHeight: 0, earSize: 0 });
      for (const sample of samples) expect(sample.mesh.geometry).toBe(sample.geometry);
      release();
    });

    it("같은 위치를 공유하는 분할 정점(UV 이음매·메시 경계)은 똑같이 움직인다", async () => {
      const vrm = await loadVrm(file);
      const samples = sampleMeshes(vrm);
      const state: AvatarForgeSemanticFaceMorphState = {
        eyeSize: 1, eyeSpacing: 1, eyeTilt: -1,
        noseHeight: 1, noseWidth: -1, mouthWidth: -1, lipFullness: 1, earSize: -1,
      };
      const groups = new Map<string, number[]>();
      let worst = 0;
      let shared = 0;
      withMorph(vrm, state, () => {
        for (const sample of samples) {
          const delta = displacements(sample);
          for (let item = 0; item < delta.length; item += 3) {
            const key = [0, 1, 2].map((axis) => Math.round(sample.model[item + axis] * 1e6)).join(",");
            const entry = [delta[item], delta[item + 1], delta[item + 2]];
            const previous = groups.get(key);
            if (!previous) {
              groups.set(key, entry);
              continue;
            }
            shared += 1;
            worst = Math.max(
              worst,
              Math.hypot(entry[0] - previous[0], entry[1] - previous[1], entry[2] - previous[2]),
            );
          }
        }
      });
      expect(shared).toBeGreaterThan(0);
      expect(worst).toBeLessThanOrEqual(1e-6);
    });
  });

  it("정규화 본에 붙인 소품(왼손 곰 인형·머리 토끼 귀 머리띠)은 루미의 귀 기준점·귀 크기 조형을 바꾸지 않는다", async () => {
    const vrm = await loadVrm("sample.vrm");
    // 소품을 붙이기 전에 아바타 메시만 표본으로 잡는다.
    const samples = sampleMeshes(vrm);
    const bare = snapshotFace(vrm, samples);
    const landmarks = bare.landmarks;
    if (!landmarks || landmarks.ears.length !== 2) throw new Error("루미의 두 귀를 잡지 못했다");
    const bareSides = movedSides(samples, bare.earSize, landmarks.midX);
    // 전제: 소품이 없을 때 귀 크기는 양쪽 귀를 움직인다.
    expect(bareSides.below).toBeGreaterThan(0);
    expect(bareSides.above).toBeGreaterThan(0);

    const eyeY = (landmarks.eyes[0].center.y + landmarks.eyes[1].center.y) / 2;
    const earReach = Math.max(...landmarks.ears.map((ear) => Math.abs(ear.center.x - landmarks.midX)));
    const props: BoneProp[] = [];
    try {
      // 곰 인형(높이 26cm)을 T 포즈 왼손 위에 앉힌다. 손이 어깨 높이라 인형이 눈높이를 지난다.
      // 실제 인형 메시처럼 옆면에도 정점이 촘촘해야 귀 기준점 띠(눈높이 근처의 좁은 높이·깊이 범위)에 걸린다.
      const teddy = mountBoneProp(
        vrm,
        "leftHand",
        "teddyBear",
        new THREE.BoxGeometry(0.22, 0.26, 0.18, 4, 8, 4),
        { local: new THREE.Vector3(0, 0.13, 0.02) },
      );
      props.push(teddy);
      // 토끼 귀 머리띠: 머리 위를 넘어 두 귀 바로 바깥까지 내려오는 띠.
      const earCenter = landmarks.ears
        .reduce((sum, ear) => sum.add(ear.center), new THREE.Vector3())
        .multiplyScalar(1 / landmarks.ears.length);
      props.push(mountBoneProp(
        vrm,
        "head",
        "bunnyEars",
        new THREE.TorusGeometry(earReach + 0.012, 0.006, 6, 32, Math.PI),
        { modelCenter: new THREE.Vector3(landmarks.midX, earCenter.y, earCenter.z) },
      ));
      const teddyBox = modelBox(vrm, teddy.root);
      // 전제: 인형은 머리 옆 바깥에서 눈높이를 지난다(얼굴 스캔이 소품을 볼 수 있는 자리).
      expect(teddyBox.min.y).toBeLessThan(eyeY);
      expect(teddyBox.max.y).toBeGreaterThan(eyeY);
      expect(Math.min(Math.abs(teddyBox.min.x - landmarks.midX), Math.abs(teddyBox.max.x - landmarks.midX)))
        .toBeGreaterThan(earReach);

      const propMeshes = props.flatMap((prop) => prop.meshes);
      expect(propMeshes.map((mesh) => mesh.name)).toEqual(["", "teddyBear:outline", "", "bunnyEars:outline"]);
      const propped = snapshotFace(vrm, samples, propMeshes);
      expect(propped.landmarks).toEqual(bare.landmarks);
      expect(propped.profile).toEqual(bare.profile);
      expect(movedSides(samples, propped.earSize, landmarks.midX)).toEqual(bareSides);
      expect(propped.earSize).toEqual(bare.earSize);
      expect(propped.touchedProps).toEqual([]);
    } finally {
      // 로드한 VRM 은 파일 안 다른 테스트와 공유한다. 붙인 소품은 반드시 뗀다.
      for (const prop of props) prop.release();
    }
  });

  it("고유 semantic shape key 가 있는 시드상은 조형 후에도 범위 안에 머물고 원래대로 돌아간다", async () => {
    const vrm = await loadVrm("Seed_san.vrm");
    const samples = sampleMeshes(vrm);
    const moved = withMorph(vrm, { eyeSize: 1, noseHeight: 1, earSize: 1, irisSize: 1 }, () =>
      maxMillimeters(samples, /./u));
    expect(moved).toBeLessThanOrEqual(MAX_MM);
    for (const sample of samples) expect(sample.mesh.geometry).toBe(sample.geometry);
  });
});
