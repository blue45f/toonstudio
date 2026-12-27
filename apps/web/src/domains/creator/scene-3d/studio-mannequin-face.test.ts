import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { applyStudioMannequinHeadStyle } from "./studio-3d-feature-pack-2026";
import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import { createStudioMannequinRestPose } from "./studio-mannequin-poses";
import { createStudioMannequinSceneFigure, type StudioMannequinSceneFigure } from "./studio-mannequin-scene-figure";
import {
  createStudioMannequinMaterialPalette, createStudioMannequinToonGradientTexture, disposeStudioMannequinMaterialPalette,
} from "./studio-mannequin-scene-materials";

function readFace(figure: StudioMannequinSceneFigure) {
  const faces = figure.bodyMeshes().filter(m => m.userData.studioMannequinMaterialRole === "eye");
  expect(faces).toHaveLength(1);
  const face = faces[0];
  expect(face.parent).toBe(figure.joints().get("head"));
  const points = face.geometry.getAttribute("position");
  if (!(points instanceof THREE.BufferAttribute)) throw new Error("얼굴 정점이 없습니다.");
  // 한 메시 안에 양쪽 눈과 눈썹 한 쌍씩, 입이 차례로 들어 있다.
  const stride = points.count / 5;
  const part = (index: number) => {
    const vertices = Array.from({ length: stride }, (_, i) =>
      new THREE.Vector3().fromBufferAttribute(points, index * stride + i));
    const left = vertices[0], right = vertices[stride - 1];
    const center = vertices.filter(p => Math.abs(p.x - (left.x + right.x) / 2) < 1e-7);
    const top = Math.max(...center.map(p => p.y)), bottom = Math.min(...center.map(p => p.y));
    return { center, slope: right.y - left.y, opening: top - bottom, corners: (left.y + right.y - top - bottom) / 2 };
  };
  return { face, points, part };
}

function expectEmbedded(figure: StudioMannequinSceneFigure) {
  const { face, part } = readFace(figure);
  const skin = figure.bodyMeshes().find(mesh => mesh.parent === face.parent && mesh.userData.studioMannequinMaterialRole === "body");
  if (!skin) throw new Error("얼굴 앞면이 없습니다.");
  const shell = new THREE.Mesh(skin.geometry, skin.material);
  shell.applyMatrix4(skin.matrix);
  shell.updateMatrixWorld();
  const unit = figure.spec().headUnit;
  const ray = new THREE.Raycaster();
  for (let i = 0; i < 5; i++) {
    const offsets = part(i).center.map(p => {
      ray.set(new THREE.Vector3(p.x, p.y, unit), new THREE.Vector3(0, 0, -1));
      const [hit] = ray.intersectObject(shell, false);
      return (p.z - hit.point.z) / unit;
    });
    expect(Math.min(...offsets)).toBeLessThan(0);
    expect(Math.max(...offsets)).toBeGreaterThan(0.004);
    expect(Math.max(...offsets)).toBeLessThan(0.012);
  }
}

describe("데생 인형 얼굴", () => {
  it("표정만 바꾸면 눈·눈썹·입이 움직이고 몸통과 손, 얼굴의 정점 버퍼는 유지된다", () => {
    const gradient = createStudioMannequinToonGradientTexture();
    const wood = createStudioMannequinMaterialPalette("wood", gradient);
    const toon = createStudioMannequinMaterialPalette("shaded", gradient);
    let palette = wood;
    const pose = createStudioMannequinRestPose();
    const spec = buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
    const handleGeometry = new THREE.SphereGeometry();
    const figure = createStudioMannequinSceneFigure({
      id: "lead", pose, spec,
      materials: { palette: () => palette, selected: wood.joint, handle: wood.joint, handleGeometry,
        outline: wood.landmark, outlineVisible: role => role === "body" },
    });
    try {
      const { face, points, part } = readFace(figure);
      const before = points.array.slice();
      const bodies = figure.bodyMeshes().map(m => m.uuid);
      const neutral = part(0).opening;
      expectEmbedded(figure);
      expect(figure.setEcorcheState({ expression: "smile" }, pose)).toBe(false);
      expect(part(0).opening).toBeLessThan(neutral);
      expect(part(4).corners).toBeGreaterThan(0);
      const smile = points.array.slice();
      const version = points.version;
      figure.setEcorcheState({ expression: "smile" }, pose);
      expect(points.version).toBe(version);
      figure.setEcorcheState({ expression: "angry" }, pose);
      expect(part(1).slope).toBeLessThan(0);
      expect(part(3).slope).toBeGreaterThan(0);
      figure.setEcorcheState({ expression: "sad" }, pose);
      expect(part(1).slope).toBeGreaterThan(0);
      expect(part(3).slope).toBeLessThan(0);
      expect(part(4).corners).toBeLessThan(0);
      figure.setEcorcheState({ expression: "surprise" }, pose);
      expect(part(0).opening).toBeGreaterThan(neutral);
      expect(part(4).opening).toBeGreaterThan(neutral);
      figure.setEcorcheState({ expression: "calm" }, pose);
      expect(points.array).toEqual(before);
      figure.setEcorcheState({ expression: "smile" }, pose);
      expect(points.array).toEqual(smile);
      expect(readFace(figure).points).toBe(points);
      expect(figure.bodyMeshes().map(m => m.uuid)).toEqual(bodies);
      palette = toon;
      figure.refreshMaterials();
      expect(face.material).toBe(toon.eye);
      expectEmbedded(figure);

      for (const surfaceMode of ["planar", "standard"] as const) {
        figure.setEcorcheState({ surfaceMode }, pose);
        figure.rebuild(buildStudioMannequinSpec({
          ...spec.params, faceWidth: surfaceMode === "planar" ? 0.7 : 1.3, eyeScale: 1.3, chinLength: 0.7,
        }), pose);
        expect(readFace(figure).part(4).corners).toBeGreaterThan(0);
        expectEmbedded(figure);
      }
      figure.rebuild(applyStudioMannequinHeadStyle(spec, "featureless"), pose);
      expect(figure.bodyMeshes().some(mesh => mesh.userData.studioMannequinMaterialRole === "eye")).toBe(false);
      figure.rebuild(spec, pose);
      expect(readFace(figure).part(4).corners).toBeGreaterThan(0);
    } finally {
      figure.dispose();
      handleGeometry.dispose();
      disposeStudioMannequinMaterialPalette(wood);
      disposeStudioMannequinMaterialPalette(toon);
      gradient.dispose();
    }
  });
});
