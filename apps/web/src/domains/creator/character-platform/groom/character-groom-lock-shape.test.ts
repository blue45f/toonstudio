import { describe, expect, it } from "vitest";

import type { StudioVrmHeadFit } from "../../vrm/studio-vrm-head-fit";
import { buildCharacterGroomRibbon, createEmptyCharacterGroomDocument, validateCharacterGroomDocument } from "./character-groom-document";
import { addCharacterGroomGroup, addCharacterGroomGuide } from "./character-groom-edit";
import { shapeGroomLock, type GroomLockShape } from "./character-groom-lock-shape";
import { applyHairWheelProfileStep } from "./character-groom-ribbon-physics";

describe("두상 기준 가닥 배치", () => {
  it.each([1, -1] as const)("머리의 전방 %i에서 저장 후에도 좌우 대칭과 눈·정수리·뒤통수의 위치가 유지된다", (frontSign) => {
    const fit: StudioVrmHeadFit = {
      source: "mesh", center: [0.006, 0.11, frontSign * 0.012], eyeCenter: [0.006, 0.045, frontSign * 0.09],
      radiusX: 0.107, radiusY: 0.13, radiusZ: 0.112, faceFront: 0.107, frontSign, earClearance: 0.05, backClearance: 0.11,
    };
    const first = addCharacterGroomGroup(createEmptyCharacterGroomDocument(), "관자놀이", fit);
    const source = addCharacterGroomGuide(first, first.groups[0].groupId, fit);
    const { groupId, guides: [other, chosen], profile } = source.groups[0];
    const original = JSON.stringify(source);
    const style = (shape: GroomLockShape) => {
      const result = shapeGroomLock(source, groupId, chosen.guideId, shape, fit);
      const restored = validateCharacterGroomDocument(JSON.parse(JSON.stringify(result)));
      expect(restored.groups[0].guides[0]).toEqual(other);
      const lock = restored.groups[0].guides[1];
      expect(lock.guideId).toBe(chosen.guideId);
      expect(lock.coordinateSpace).toBe("anatomical-head");
      const root = lock.points[0].position;
      const radius = Math.hypot((root[0] - frontSign * fit.center[0]) / fit.radiusX,
        (root[1] - fit.center[1]) / fit.radiusY, (root[2] - frontSign * fit.center[2]) / fit.radiusZ);
      expect(radius).toBeGreaterThan(0.88);
      expect(radius).toBeLessThan(1);
      const ribbon = buildCharacterGroomRibbon(lock, profile);
      expect([...ribbon.positions, ...ribbon.normals, ...ribbon.uvs].every(Number.isFinite)).toBe(true);
      expect(buildCharacterGroomRibbon(result.groups[0].guides[1], profile).positions).toEqual(ribbon.positions);
      return lock.points;
    };
    const left = style("left"), right = style("right");
    for (const [index, point] of left.entries()) {
      const mirror = right[index];
      expect(point.position[0] + mirror.position[0]).toBeCloseTo(2 * frontSign * fit.center[0], 8);
      expect(point.position.slice(1)).toEqual(mirror.position.slice(1));
      expect(point.twist).toBeCloseTo(-mirror.twist, 8);
      if (point.position[1] <= fit.eyeCenter[1] + 0.02) expect(mirror.position[0] - point.position[0]).toBeGreaterThan(fit.radiusX * 1.4);
    }
    expect(style("fringe").at(-1)?.position[1]).toBeGreaterThan(fit.eyeCenter[1]);
    expect(Math.max(...style("crown").map((point) => point.position[1]))).toBeGreaterThan(fit.center[1] + 1.2 * fit.radiusY);
    expect(style("back").at(-1)?.position[2]).toBeLessThan(frontSign * fit.center[2] - fit.radiusZ);
    expect(JSON.stringify(source)).toBe(original);
    const locked = { ...source, groups: [{ ...source.groups[0], locked: true }] };
    expect(() => shapeGroomLock(locked, groupId, chosen.guideId, "left", fit)).toThrow(/잠긴/);
    expect(() => shapeGroomLock(source, groupId, "missing", "left", fit)).toThrow();
  });

  it("빠른 길이·폭 변경은 수동 조절 범위를 넘어도 반대 방향으로 움직이지 않는다", () => {
    const { profile } = addCharacterGroomGroup(createEmptyCharacterGroomDocument(), "앞머리").groups[0];
    expect(applyHairWheelProfileStep({ ...profile, lengthScale: 3.9 }, "shift-scroll-up").lengthScale).toBe(4);
    expect(applyHairWheelProfileStep({ ...profile, lengthScale: 0.15 }, "shift-scroll-down").lengthScale).toBe(0.1);
    expect(applyHairWheelProfileStep({ ...profile, baseWidth: 0.32 }, "width-inc").baseWidth).toBe(0.32);
    expect(applyHairWheelProfileStep({ ...profile, baseWidth: 0.003 }, "width-dec").baseWidth).toBe(0.003);
  });
});
