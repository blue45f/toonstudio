import { describe, expect, it } from "vitest";
import {
  createDuoInteractionScene,
  DEFAULT_FACE_SURFACE_GUIDES,
  DUO_INTERACTION_LABELS,
  DUO_INTERACTION_PRESET_IDS,
  renderDuo3dSceneWithSurfaceGuideAndCastShadows,
  type MannequinSurfaceMark,
} from "./cut-duo-3d-pose-and-surface-paint-engine";
import {
  computeMannequinWorldJoints,
  createMannequinCamera,
  createMannequinLight,
  MANNEQUIN_JOINT_IDS,
} from "./cut-inline-mannequin-3d-studio-engine";
import type { CutRgbaBuffer } from "./cut-production-types";

function countOpaque(buf: CutRgbaBuffer): number {
  let n = 0;
  for (let i = 3; i < buf.data.length; i += 4) if ((buf.data[i] ?? 0) > 0) n += 1;
  return n;
}

function measureAlphaCentroidX(buf: CutRgbaBuffer): number {
  let [sumX, weight] = [0, 0];
  for (let y = 0; y < buf.height; y += 1) {
    for (let x = 0; x < buf.width; x += 1) {
      const a = buf.data[(y * buf.width + x) * 4 + 3] ?? 0;
      if (a > 0) { sumX += x * a; weight += a; }
    }
  }
  return weight > 0 ? sumX / weight : -1;
}

describe("cut-duo-3d-pose-and-surface-paint-engine", () => {
  it("6종 2인 상호작용 프리셋이 양쪽 리그를 바닥 접지(groundY === 0)하고 신장 차이를 클램프 반영한다", () => {
    expect(DUO_INTERACTION_PRESET_IDS).toEqual([
      "sword-clash", "embrace", "back-to-back", "collar-grab", "hand-hold", "confrontation",
    ]);
    expect(DUO_INTERACTION_LABELS).toEqual({
      "sword-clash": "검격 대치",
      embrace: "포옹",
      "back-to-back": "등 맞대기",
      "collar-grab": "멱살 잡기",
      "hand-hold": "손 맞잡기",
      confrontation: "정면 대립",
    });

    for (const presetId of DUO_INTERACTION_PRESET_IDS) {
      const scene = createDuoInteractionScene({
        presetId,
        heightDiffCm: 18,
        paletteA: { primaryOutfit: "#224488" },
        paletteB: { primaryOutfit: "#882244" },
      });
      expect(scene.labelKo).toBe(DUO_INTERACTION_LABELS[presetId]);
      expect(scene.rigA.groundY).toBe(0);
      expect(scene.rigB.groundY).toBe(0);
      expect(scene.rigA.rootOffset.x).toBeLessThan(0);
      expect(scene.rigB.rootOffset.x).toBeGreaterThan(0);
      expect(scene.rigA.proportions.heightCm - scene.rigB.proportions.heightCm).toBeCloseTo(18, 4);
      expect(scene.rigA.palette.primaryOutfit).toBe("#224488");
      expect(scene.rigB.palette.primaryOutfit).toBe("#882244");

      const [wA, wB] = [computeMannequinWorldJoints(scene.rigA), computeMannequinWorldJoints(scene.rigB)];
      expect(Math.min(...MANNEQUIN_JOINT_IDS.map((id) => wA[id].y))).toBe(0);
      expect(Math.min(...MANNEQUIN_JOINT_IDS.map((id) => wB[id].y))).toBe(0);
      for (const id of MANNEQUIN_JOINT_IDS) {
        expect(Number.isFinite(wA[id].x) && Number.isFinite(wA[id].y) && Number.isFinite(wA[id].z)).toBe(true);
        expect(Number.isFinite(wB[id].x) && Number.isFinite(wB[id].y) && Number.isFinite(wB[id].z)).toBe(true);
      }
      expect(scene.recommendedCamera.targetPoint.x).toBeCloseTo((wA.spine.x + wB.spine.x) * 0.5, 3);
      expect(Number.isFinite(scene.contactAnchor.y) && scene.contactAnchor.y > 0.4).toBe(true);
    }

    const clampedHi = createDuoInteractionScene({ presetId: "confrontation", heightDiffCm: 99 });
    const clampedLo = createDuoInteractionScene({ presetId: "confrontation", heightDiffCm: -99 });
    const safeNan = createDuoInteractionScene({ presetId: "confrontation", heightDiffCm: Number.NaN });
    expect(clampedHi.rigA.proportions.heightCm - clampedHi.rigB.proportions.heightCm).toBeCloseTo(35, 4);
    expect(clampedLo.rigA.proportions.heightCm - clampedLo.rigB.proportions.heightCm).toBeCloseTo(-35, 4);
    expect(safeNan.rigA.proportions.heightCm - safeNan.rigB.proportions.heightCm).toBe(0);
  });

  it("공유 깊이 2인 렌더러가 캐릭터 간 상호 차폐 그림자와 바닥(y=0) 투영 그림자를 실제로 계산한다", () => {
    const scene = createDuoInteractionScene({ presetId: "embrace", heightDiffCm: 8 });
    const leftLight = createMannequinLight({ type: "directional", direction: { x: -0.82, y: 0.48, z: 0.22 }, shadowIntensity: 0.85 });
    const rightLight = createMannequinLight({ type: "directional", direction: { x: 0.82, y: 0.48, z: -0.22 }, shadowIntensity: 0.85 });
    const noShadowLight = createMannequinLight({ type: "directional", direction: { x: -0.82, y: 0.48, z: 0.22 }, shadowIntensity: 0 });

    const leftRes = renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, light: leftLight, width: 112, height: 128 });
    const rightRes = renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, light: rightLight, width: 112, height: 128 });
    const zeroRes = renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, light: noShadowLight, width: 112, height: 128 });

    expect(leftRes.shadowPixelCount).toBeGreaterThan(80);
    expect(leftRes.castShadowLayer.role).toBe("cel-shadow");
    expect(leftRes.castShadowLayer.blendMode).toBe("multiply");
    expect(leftRes.castShadowLayer.source).toEqual({ isServerAi: false });
    expect(countOpaque(leftRes.castShadowLayer.rgba)).toBe(leftRes.shadowPixelCount);

    const baseData = leftRes.flatLayers[0]?.rgba.data ?? new Uint8ClampedArray();
    const shData = leftRes.castShadowLayer.rgba.data;
    let [interObjectPx, groundShadowPx] = [0, 0];
    for (let i = 3; i < shData.length; i += 4) {
      if ((shData[i] ?? 0) === 0) continue;
      if ((baseData[i] ?? 0) > 0) interObjectPx += 1;
      else groundShadowPx += 1;
    }
    expect(interObjectPx).toBeGreaterThan(20);
    expect(groundShadowPx).toBeGreaterThan(20);
    expect(measureAlphaCentroidX(leftRes.castShadowLayer.rgba)).toBeGreaterThan(measureAlphaCentroidX(rightRes.castShadowLayer.rgba));
    expect(zeroRes.shadowPixelCount).toBe(0);
    expect(countOpaque(zeroRes.castShadowLayer.rgba)).toBe(0);
  });

  it("3D 표면 페인트 가이드가 카메라 요(yaw) 회전에 따라 화면 좌표를 이동하고 후면 회전 시 차폐된다", () => {
    expect(DEFAULT_FACE_SURFACE_GUIDES.length).toBeGreaterThanOrEqual(6);
    const scene = createDuoInteractionScene({ presetId: "hand-hold" });
    const camLeft = createMannequinCamera({ ...scene.recommendedCamera, yawDeg: -32 });
    const camRight = createMannequinCamera({ ...scene.recommendedCamera, yawDeg: 32 });
    const camBack = createMannequinCamera({ ...scene.recommendedCamera, yawDeg: 180 });
    const singleMark: readonly MannequinSurfaceMark[] = [
      { id: "a-face-eye", target: "A", zone: "head", u0: -0.55, v0: 0.05, u1: 0.55, v1: 0.05, colorHex: "#2E7BE8", widthPx: 2 },
    ];

    const resLeft = renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, camera: camLeft, width: 112, height: 128, surfaceMarks: singleMark });
    const resRight = renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, camera: camRight, width: 112, height: 128, surfaceMarks: singleMark });
    const resBack = renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, camera: camBack, width: 112, height: 128, surfaceMarks: singleMark });

    expect(resLeft.guidePixelCount).toBeGreaterThan(10);
    expect(resRight.guidePixelCount).toBeGreaterThan(10);
    expect(resLeft.surfaceGuideLayer.role).toBe("rough-sketch");
    expect(resLeft.surfaceGuideLayer.source).toEqual({ isServerAi: false });
    expect(Math.abs(measureAlphaCentroidX(resLeft.surfaceGuideLayer.rgba) - measureAlphaCentroidX(resRight.surfaceGuideLayer.rgba))).toBeGreaterThan(6);
    expect(resBack.guidePixelCount).toBe(0);
  });

  it("flatLayers는 로컬 출처와 bottom-to-top z-order(lineart 최상단) 및 결정적 출력을 보장한다", () => {
    const scene = createDuoInteractionScene({ presetId: "sword-clash", heightDiffCm: -10 });
    const withGuides = renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, width: 96, height: 112 });
    const repeat = renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, width: 96, height: 112 });
    const noGuides = renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, width: 96, height: 112, showSurfaceGuides: false });

    expect(withGuides.guidePixelCount).toBeGreaterThan(40);
    expect(withGuides.flatLayers.map((l) => l.role)).toEqual(["base-color", "cel-shadow", "rough-sketch", "lineart"]);
    expect(noGuides.guidePixelCount).toBe(0);
    expect(noGuides.flatLayers.map((l) => l.role)).toEqual(["base-color", "cel-shadow", "lineart"]);
    for (const layer of [...withGuides.flatLayers, ...noGuides.flatLayers]) {
      expect(layer.source).toEqual({ isServerAi: false });
    }
    const topLineart = withGuides.flatLayers[withGuides.flatLayers.length - 1];
    expect(topLineart?.role).toBe("lineart");
    expect(topLineart?.rgba.data[3]).toBe(0);
    expect(countOpaque(topLineart!.rgba)).toBeGreaterThan(60);
    expect(withGuides.compositeRgba.data).toEqual(repeat.compositeRgba.data);
    expect(withGuides.shadowPixelCount).toBe(repeat.shadowPixelCount);
    expect(withGuides.guidePixelCount).toBe(repeat.guidePixelCount);

    for (const presetId of DUO_INTERACTION_PRESET_IDS) {
      const rendered = renderDuo3dSceneWithSurfaceGuideAndCastShadows({
        scene: createDuoInteractionScene({ presetId }),
        width: 80,
        height: 96,
      });
      expect(rendered.shadowPixelCount).toBeGreaterThan(20);
      expect(rendered.guidePixelCount).toBeGreaterThan(15);
    }
    const spotRes = renderDuo3dSceneWithSurfaceGuideAndCastShadows({
      scene,
      light: createMannequinLight({ type: "spot", position: { x: -1.4, y: 2.0, z: 0.6 }, coneAngleDeg: 55, shadowIntensity: 0.8 }),
      width: 80,
      height: 96,
    });
    expect(spotRes.shadowPixelCount).toBeGreaterThan(10);
    expect(() => renderDuo3dSceneWithSurfaceGuideAndCastShadows({ scene, width: 0, height: 64 })).toThrow(RangeError);
  });
});
