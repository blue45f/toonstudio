/**
 * 눈 하이라이트(G10)를 번들 VRM 실물과 생성 아바타에서 확인한다: 눈 흰자 · 홍채 찾기, 캐릭터 기준 좌우, 기준 본,
 * 오버레이가 원본 눈 면(지오메트리 · 스켈레톤 · 모프)을 그대로 따르는지, 장면 변경을 모두 되돌리는지.
 */
import { readFileSync } from "node:fs";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { DEFAULT_CHARACTER_EYE_HIGHLIGHT, type CharacterEyeHighlightLookV3 } from "../../contracts/character-document/character-eye-highlight";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "../../vrm/studio-vrm-generate-recipe";

import {
  CHARACTER_EYE_HIGHLIGHT_ROLE_KEY,
  collectCharacterEyeHighlightOverlays,
  CharacterEyeHighlightRuntime,
  hideCharacterEyeHighlightOverlays,
} from "./character-eye-highlight-runtime";
import { analyzeCharacterEyeHighlightRig, measureCharacterEyeFrame } from "./character-eye-highlight-surfaces";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

async function parse(buffer: ArrayBuffer): Promise<VRM> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(buffer, "");
  const vrm = gltf.userData.vrm as VRM;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  vrm.scene.updateMatrixWorld(true);
  return vrm;
}

const cache = new Map<string, Promise<VRM>>();
function load(name: string): Promise<VRM> {
  const existing = cache.get(name);
  if (existing) return existing;
  const pending = name === "generated"
    ? parse(exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: null })).slice().buffer as ArrayBuffer)
    : parse(Uint8Array.from(readFileSync(`apps/web/public/vrm/${name}`)).buffer);
  cache.set(name, pending);
  return pending;
}

const MODELS = [
  { name: "sample.vrm", label: "루미(VRM1)", eyeBone: /FaceEye/u, modelHighlights: 1 },
  { name: "Victoria_Rubin.vrm", label: "루빈(VRM0)", eyeBone: /FaceEye/u, modelHighlights: 1 },
  { name: "AliciaSolid.vrm", label: "알리시아", eyeBone: /eye_/u, modelHighlights: 0 },
  { name: "generated", label: "생성 아바타", eyeBone: null, modelHighlights: 0 },
] as const;

const ON: CharacterEyeHighlightLookV3 = DEFAULT_CHARACTER_EYE_HIGHLIGHT;

function frontCamera(vrm: VRM): THREE.PerspectiveCamera {
  const head = vrm.humanoid.getNormalizedBoneNode("head")!.getWorldPosition(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  camera.position.set(head.x, head.y + 0.05, head.z + 1.2);
  camera.lookAt(head.x, head.y + 0.05, head.z);
  camera.updateMatrixWorld(true);
  return camera;
}

function renderer(frame: number): Pick<THREE.WebGLRenderer, "info"> {
  return { info: { render: { frame } } } as unknown as Pick<THREE.WebGLRenderer, "info">;
}

/** 오버레이 재질이 함께 쓰는 유니폼(두 눈의 앵커 · 알파). */
function uniforms(root: THREE.Object3D): { anchors: THREE.Vector3[]; alpha: number[] } {
  const overlay = collectCharacterEyeHighlightOverlays(root)[0] as THREE.Mesh;
  const material = (Array.isArray(overlay.material) ? overlay.material.find((item) => item instanceof THREE.ShaderMaterial) : overlay.material) as THREE.ShaderMaterial;
  const shared = material.uniforms;
  return { anchors: (shared.uEyeAnchor!.value as THREE.Vector3[]).map((value) => value.clone()), alpha: [...shared.uEyeAlpha!.value as number[]] };
}

describe("눈 하이라이트 — 번들 모델 실측", () => {
  for (const model of MODELS) {
    it(`${model.label}: 두 눈을 캐릭터 기준 좌우로 나누고 정면 · 크기 · 기준 본을 잰다`, async () => {
      const vrm = await load(model.name);
      const rig = analyzeCharacterEyeHighlightRig(vrm);
      expect(rig.reason).toBeNull();
      expect(rig.draws.some((draw) => draw.role === "iris")).toBe(true);
      expect(rig.draws.some((draw) => draw.role === "white")).toBe(true);
      const left = measureCharacterEyeFrame(rig.sides!.left);
      const right = measureCharacterEyeFrame(rig.sides!.right);
      // 장면에서 모델은 +Z 를 본다(VRM0 은 로더 뒤 회전). 캐릭터의 왼쪽은 +X 다.
      expect(left.center.x).toBeGreaterThan(right.center.x + 0.03);
      for (const eye of [left, right]) {
        expect(eye.forward.z).toBeGreaterThan(0.8);
        expect(eye.up.y).toBeGreaterThan(0.8);
        expect(eye.radius).toBeGreaterThan(0.004);
        expect(eye.radius).toBeLessThan(0.025);
      }
      if (model.eyeBone) expect(rig.sides!.left.frame.name).toMatch(model.eyeBone);
      expect(rig.modelHighlights).toHaveLength(model.modelHighlights);
    }, 60_000);
  }

  it("눈 본이 돌면 눈에 고정 하이라이트가 따라가고, 화면 기준은 각막 위 같은 자리에 남는다", async () => {
    const vrm = await load("sample.vrm");
    const runtime = new CharacterEyeHighlightRuntime(vrm);
    try {
      const camera = frontCamera(vrm);
      runtime.update({ ...ON, mode: "eye" });
      runtime.prepare(renderer(1), vrm.scene, camera);
      const before = uniforms(vrm.scene).anchors[0]!;
      const eye = vrm.humanoid.getRawBoneNode("leftEye")!;
      const rest = eye.quaternion.clone();
      eye.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.35, 0)));
      vrm.scene.updateMatrixWorld(true);
      runtime.prepare(renderer(2), vrm.scene, camera);
      const after = uniforms(vrm.scene).anchors[0]!;
      expect(after.distanceTo(before)).toBeGreaterThan(0.002);
      eye.quaternion.copy(rest);
      vrm.scene.updateMatrixWorld(true);
      runtime.update({ ...ON, mode: "screen" });
      runtime.prepare(renderer(3), vrm.scene, camera);
      expect(uniforms(vrm.scene).alpha.every((alpha) => alpha > 0.8)).toBe(true);
    } finally {
      runtime.dispose();
    }
  }, 60_000);

  it("생성 아바타(눈 본 없음)는 표정 시선 모프로 홍채가 움직이면 측정 중심도 따라간다", async () => {
    const vrm = await load("generated");
    const rig = analyzeCharacterEyeHighlightRig(vrm);
    const before = measureCharacterEyeFrame(rig.sides!.left).center.clone();
    const manager = vrm.expressionManager!;
    const name = ["lookLeft", "lookRight"].find((candidate) => manager.getExpression(candidate));
    expect(name).toBeDefined();
    manager.setValue(name!, 1);
    manager.update();
    vrm.scene.updateMatrixWorld(true);
    const moved = measureCharacterEyeFrame(rig.sides!.left).center;
    manager.setValue(name!, 0);
    manager.update();
    expect(Math.abs(moved.x - before.x)).toBeGreaterThan(0.0005);
  }, 60_000);
});

describe("눈 하이라이트 — 오버레이 런타임", () => {
  it("눈 흰자 · 홍채마다 원본 면을 그대로 따르는 오버레이를 붙이고, 모델 하이라이트 숨김까지 모두 되돌린다", async () => {
    const vrm = await load("sample.vrm");
    const rig = analyzeCharacterEyeHighlightRig(vrm);
    const highlight = rig.modelHighlights[0]!;
    const runtime = new CharacterEyeHighlightRuntime(vrm);
    expect(runtime.status).toMatchObject({ supported: true, overlayCount: 0, modelHighlightCount: 1 });
    runtime.update({ ...ON, hideModelHighlight: true });
    const overlays = collectCharacterEyeHighlightOverlays(vrm.scene) as THREE.SkinnedMesh[];
    expect(overlays).toHaveLength(rig.draws.length);
    let lowest = Number.POSITIVE_INFINITY;
    vrm.scene.traverse((object) => {
      if ((object as THREE.Mesh).isMesh && !overlays.includes(object as THREE.SkinnedMesh)) lowest = Math.min(lowest, object.renderOrder);
    });
    for (const overlay of overlays) {
      const source = overlay.parent as THREE.SkinnedMesh;
      expect(rig.draws.some((draw) => draw.mesh === source)).toBe(true);
      expect(overlay.geometry).toBe(source.geometry);
      expect(overlay.morphTargetInfluences).toBe(source.morphTargetInfluences);
      expect(overlay.skeleton).toBe(source.skeleton);
      expect(overlay.renderOrder).toBeLessThan(lowest);
      const hits: THREE.Intersection[] = [];
      overlay.raycast(new THREE.Raycaster(new THREE.Vector3(0, 1.4, 1), new THREE.Vector3(0, 0, -1)), hits);
      expect(hits).toHaveLength(0);
    }
    // 홍채 오버레이가 흰자보다 먼저 그려진다(투명 목록은 renderOrder 오름차순).
    const iris = overlays.find((overlay) => overlay.userData[CHARACTER_EYE_HIGHLIGHT_ROLE_KEY] === "iris")!;
    const white = overlays.find((overlay) => overlay.userData[CHARACTER_EYE_HIGHLIGHT_ROLE_KEY] === "white")!;
    // 이름에 눈 표면 이름이 없어 홍채 틴트 같은 이름 규칙이 오버레이를 눈 재질로 읽지 않는다.
    expect(overlays.every((overlay) => !/iris|white|eye/iu.test(overlay.name))).toBe(true);
    expect(iris.renderOrder).toBeLessThan(white.renderOrder);
    expect(highlight.visible).toBe(false);
    const camera = frontCamera(vrm);
    runtime.prepare(renderer(10), vrm.scene, camera);
    const { anchors, alpha } = uniforms(vrm.scene);
    const frames = [measureCharacterEyeFrame(rig.sides!.left), measureCharacterEyeFrame(rig.sides!.right)];
    anchors.forEach((anchor, index) => expect(anchor.distanceTo(frames[index]!.center)).toBeLessThan(frames[index]!.radius * 1.6));
    expect(alpha.every((value) => value > 0.8)).toBe(true);
    const restore = hideCharacterEyeHighlightOverlays(overlays);
    expect(overlays.every((overlay) => !overlay.visible)).toBe(true);
    restore();
    expect(overlays.every((overlay) => overlay.visible)).toBe(true);
    runtime.update({ ...ON, enabled: false });
    expect(collectCharacterEyeHighlightOverlays(vrm.scene)).toHaveLength(0);
    expect(highlight.visible).toBe(true);
    runtime.update({ ...ON, hideModelHighlight: true });
    runtime.dispose();
    expect(collectCharacterEyeHighlightOverlays(vrm.scene)).toHaveLength(0);
    expect(highlight.visible).toBe(true);
  }, 60_000);

  it("적응형 조형처럼 원본 지오메트리를 바꿔 끼우면 오버레이가 같은 면을 그리고, 다음 그리기에서 눈을 다시 잰다", async () => {
    const vrm = await load("AliciaSolid.vrm");
    let rebuilt = 0;
    const runtime = new CharacterEyeHighlightRuntime(vrm, () => { rebuilt += 1; });
    try {
      runtime.update(ON);
      const overlay = collectCharacterEyeHighlightOverlays(vrm.scene).find((object) => object.userData[CHARACTER_EYE_HIGHLIGHT_ROLE_KEY] === "iris") as THREE.Mesh;
      const source = overlay.parent as THREE.Mesh;
      const original = source.geometry;
      source.geometry = original.clone();
      expect(overlay.geometry).toBe(source.geometry);
      runtime.prepare(renderer(20), vrm.scene, frontCamera(vrm));
      await Promise.resolve();
      expect(rebuilt).toBe(1);
      expect(runtime.status.overlayCount).toBeGreaterThan(0);
      source.geometry.dispose();
      source.geometry = original;
    } finally {
      runtime.dispose();
    }
  }, 60_000);

  it("투명 BLEND 눈 표면 위에서도 깊이 버퍼를 덮어쓰지 않고 원본 눈 뒤에 숨기지 않는다", async () => {
    const vrm = await load("Seed_san.vrm");
    const runtime = new CharacterEyeHighlightRuntime(vrm);
    try {
      runtime.update(ON);
      const overlays = collectCharacterEyeHighlightOverlays(vrm.scene);
      expect(overlays.length).toBeGreaterThan(0);
      for (const overlay of overlays) {
        if (!(overlay instanceof THREE.Mesh)) continue;
        const materials = Array.isArray(overlay.material) ? overlay.material : [overlay.material];
        for (const material of materials) {
          expect(material.depthWrite).toBe(false);
        }
        const source = overlay.parent as THREE.Mesh;
        const sourceMaterials = Array.isArray(source.material) ? source.material : [source.material];
        if (sourceMaterials.some((material) => material.transparent === true)) {
          expect(overlay.renderOrder).toBeGreaterThanOrEqual(source.renderOrder);
        }
      }
    } finally {
      runtime.dispose();
    }
  }, 60_000);
});
