import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { collectCharacterEyeHighlightOverlays } from "../character-platform/runtime/character-eye-highlight-runtime";
import { DEFAULT_CHARACTER_EYE_HIGHLIGHT } from "../contracts/character-document/character-eye-highlight";
import { createStudioActorDrawing, studioActorVisibleDrawing } from "./studio-bg3d-actor-drawing";
import {
  hideStudioBg3dCaptureExcludedObjects, hideStudioBg3dDepthExcludedObjects, isStudioBg3dEyeHighlight,
} from "./studio-bg3d-capture-exclusion";
import { assertStudioBg3dThreeSixPassScene, captureStudioBg3dThreeSixPassPlanes } from "./studio-bg3d-three-six-pass-capture";
import { assertStudioBg3dTiledSceneAdmission } from "./studio-bg3d-tiled-scene-admission";

import type { StudioVrmCharacterDrawing } from "../contracts/studio-vrm-character-drawing";

const eyes = { ...DEFAULT_CHARACTER_EYE_HIGHLIGHT, hideModelHighlight: true };
const drawing: StudioVrmCharacterDrawing = {
  version: 1, modelKey: "actor", groom: { version: 1, topologyRevision: "actor:eyes", groups: [] },
  ink: [], materials: [], hairBase: null, originalHair: null, outline: null, eyeHighlight: eyes,
};

function actorEyes(scene: THREE.Scene) {
  const vrm = createAuthoringPoseVrm();
  const head = vrm.humanoid.getRawBoneNode("head");
  if (!head) throw new Error("머리 본이 없어요.");
  const geometry = new THREE.PlaneGeometry(.02, .02);
  const iris = new THREE.MeshBasicMaterial({ name: "EyeIris" });
  const reflection = new THREE.MeshBasicMaterial({ name: "EyeHighlight" });
  const surfaces = [-.032, .032].map(x => {
    const mesh = new THREE.Mesh(geometry, iris);
    mesh.position.set(x, 0, .09);
    head.add(mesh);
    return mesh;
  });
  head.add(new THREE.Mesh(geometry, reflection));
  scene.add(vrm.scene);
  const overlays = () => collectCharacterEyeHighlightOverlays(vrm.scene);
  const first = () => {
    const [mesh] = overlays();
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.ShaderMaterial)) {
      throw new Error("눈 하이라이트를 표시하지 못했어요.");
    }
    return { mesh, material: mesh.material };
  };
  return {
    vrm, surfaces, geometry, reflection, overlays, first,
    dispose() { geometry.dispose(); iris.dispose(); reflection.dispose(); scene.remove(vrm.scene); },
  };
}

async function start(vrm: ReturnType<typeof createAuthoringPoseVrm>) {
  const loaded = Promise.withResolvers<void>();
  const invalidate = vi.fn(() => loaded.resolve());
  const actor = createStudioActorDrawing(vrm, drawing, false, invalidate);
  expect(actor.check()).toBe("loading");
  await loaded.promise;
  return { actor, invalidate };
}

describe("배경 속 배우의 눈 하이라이트", () => {
  it("눈 설정만으로 준비를 기다리고, 꺼 둔 경우와 취소·재배치·해제 때 다른 배우나 원본을 건드리지 않는다", async () => {
    expect(studioActorVisibleDrawing(drawing)).toBe(drawing);
    expect(studioActorVisibleDrawing({ ...drawing, eyeHighlight: { ...eyes, enabled: false } })).toBeUndefined();
    const scene = new THREE.Scene(), a = actorEyes(scene), b = actorEyes(scene);
    const dropped = vi.fn();
    const cancelled = createStudioActorDrawing(a.vrm, drawing, false, dropped);
    cancelled.check();
    cancelled.dispose();
    const [{ actor }, other] = await Promise.all([start(a.vrm), start(b.vrm)]);
    expect(actor.check()).toBe("ready");
    expect(other.actor.check()).toBe("ready");
    expect(dropped).not.toHaveBeenCalled();
    expect(a.overlays()).toHaveLength(2);
    expect(a.reflection.visible).toBe(false);
    const { mesh, material } = a.first();
    expect(mesh.geometry).toBe(a.geometry);
    const disposeGeometry = vi.spyOn(a.geometry, "dispose");
    const disposeMaterial = vi.spyOn(material, "dispose");
    const texture = material.uniforms.uEyeShapeLeft.value;
    if (!(texture instanceof THREE.DataTexture)) throw new Error("모양 텍스처가 없어요.");
    const disposeTexture = vi.spyOn(texture, "dispose");
    actor.dispose();
    actor.dispose();
    expect(disposeGeometry).not.toHaveBeenCalled();
    expect(disposeMaterial).toHaveBeenCalledTimes(1);
    expect(disposeTexture).toHaveBeenCalledTimes(1);
    expect(isStudioBg3dEyeHighlight(mesh, material)).toBe(false);
    expect(a.overlays()).toHaveLength(0);
    expect(a.reflection.visible).toBe(true);
    expect(b.overlays()).toHaveLength(2);
    expect(b.reflection.visible).toBe(false);
    const retry = await start(a.vrm);
    expect(retry.actor.check()).toBe("ready");
    expect(a.first().material).not.toBe(material);
    retry.actor.dispose();
    other.actor.dispose();
    a.dispose();
    b.dispose();
  });

  it("투명 컷·큰 출력·밑색에만 빛을 살리고 깊이·그림자·배우 마스크에는 원래 눈 표면을 쓴다", async () => {
    const scene = new THREE.Scene(), a = actorEyes(scene);
    const { actor } = await start(a.vrm);
    const { mesh, material } = a.first();
    const restoreColor = hideStudioBg3dCaptureExcludedObjects(scene);
    expect(mesh.visible).toBe(true);
    restoreColor();
    const restoreDepth = hideStudioBg3dDepthExcludedObjects(scene);
    expect(mesh.visible).toBe(false);
    expect(a.surfaces.every(iris => iris.visible)).toBe(true);
    restoreDepth();
    expect(mesh.visible).toBe(true);
    expect(() => assertStudioBg3dTiledSceneAdmission(scene)).not.toThrow();
    const passes: boolean[][] = [];
    const renderer = { toneMapping: THREE.NoToneMapping, toneMappingExposure: 1, outputColorSpace: THREE.SRGBColorSpace,
      shadowMap: { autoUpdate: false, needsUpdate: false } } as THREE.WebGLRenderer;
    await captureStudioBg3dThreeSixPassPlanes({ renderer, scene, camera: new THREE.PerspectiveCamera(),
      request: { width: 1, height: 1, includeDepth: true, includeSixPass: true, measureFrozenCast: true, background: { color: "#000000", alpha: 0 } },
      captureColor: async () => {
        passes.push([mesh.material === material, mesh.material.visible]);
        return new Uint8ClampedArray(4);
      },
    });
    expect(passes).toEqual([[true, true], [false, false], [false, false]]);
    expect(mesh.material).toBe(material);
    const untrusted = new THREE.ShaderMaterial();
    mesh.material = untrusted;
    expect(() => assertStudioBg3dTiledSceneAdmission(scene)).toThrow();
    expect(() => assertStudioBg3dThreeSixPassScene(scene)).toThrow();
    mesh.material = material;
    untrusted.dispose();
    actor.dispose();
    a.dispose();
  });

  it("눈 표면 교체 후 새 재질을 등록하고 눈을 찾을 수 없을 때는 준비 완료로 알리지 않는다", async () => {
    const scene = new THREE.Scene(), a = actorEyes(scene);
    const { actor, invalidate } = await start(a.vrm);
    const { mesh, material } = a.first();
    const replacement = a.geometry.clone();
    a.surfaces.forEach(surface => { surface.geometry = replacement; });
    const renderer = { info: { render: { frame: 1 } } } as THREE.WebGLRenderer;
    mesh.onBeforeRender(renderer, scene, new THREE.PerspectiveCamera(), mesh.geometry, material, new THREE.Group());
    await Promise.resolve();
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(isStudioBg3dEyeHighlight(mesh, material)).toBe(false);
    const refreshed = a.first();
    expect(refreshed.mesh.geometry).toBe(replacement);
    expect(isStudioBg3dEyeHighlight(refreshed.mesh, refreshed.material)).toBe(true);
    a.surfaces.forEach(surface => { surface.geometry = a.geometry; surface.removeFromParent(); });
    refreshed.mesh.onBeforeRender(renderer, scene, new THREE.PerspectiveCamera(), replacement, refreshed.material, new THREE.Group());
    await Promise.resolve();
    expect(actor.check()).toBe("unavailable");
    expect(a.reflection.visible).toBe(true);
    expect(isStudioBg3dEyeHighlight(refreshed.mesh, refreshed.material)).toBe(false);
    actor.dispose();
    const missing = await start(a.vrm);
    expect(missing.actor.check()).toBe("unavailable");
    expect(a.reflection.visible).toBe(true);
    missing.actor.dispose();
    replacement.dispose();
    a.dispose();
  });
});
