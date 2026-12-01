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

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { applyStudioVrmSemanticFaceMorphs } from "./studio-vrm-semantic-face-morph";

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

    it.runIf(iris !== null)(`홍채 크기 1 은 홍채를 ${VISIBLE_MM}mm 이상 움직인다`, async () => {
      const vrm = await loadVrm(file);
      const samples = sampleMeshes(vrm);
      const moved = withMorph(vrm, { irisSize: 1 }, () => maxMillimeters(samples, iris ?? /$^/u));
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

  it("고유 semantic shape key 가 있는 시드상은 조형 후에도 범위 안에 머물고 원래대로 돌아간다", async () => {
    const vrm = await loadVrm("Seed_san.vrm");
    const samples = sampleMeshes(vrm);
    const moved = withMorph(vrm, { eyeSize: 1, noseHeight: 1, earSize: 1, irisSize: 1 }, () =>
      maxMillimeters(samples, /./u));
    expect(moved).toBeLessThanOrEqual(MAX_MM);
    for (const sample of samples) expect(sample.mesh.geometry).toBe(sample.geometry);
  });
});
