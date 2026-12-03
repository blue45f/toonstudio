import { Ray, Triangle, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { createStudioVrmGenerateRecipe } from "./studio-vrm-generate-recipe";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";

import type { StudioVrmRigHeadFit } from "./studio-vrm-humanoid-rig";

function depthAt(triangles: readonly Triangle[], head: StudioVrmRigHeadFit, x: number, y: number): number {
  const origin = new Vector3(head.center[0] + x * head.radiusX, head.center[1] + y * head.radiusY, head.center[2] + 2 * head.radiusZ);
  const ray = new Ray(origin, new Vector3(0, 0, -1));
  const hit = new Vector3();
  let front = -Infinity;
  for (const { a, b, c } of triangles) {
    if (ray.intersectTriangle(a, b, c, false, hit)) front = Math.max(front, hit.z - head.center[2]);
  }
  return front;
}

describe("생성 VRM 원고용 두상", () => {
  it("새 캐릭터는 측면 윤곽을 포함한 생성 레시피를 쓴다", () => {
    expect(createStudioVrmGenerateRecipe().version).toBe(2);
  });

  it.each([0.8, 1, 1.25])("턱 길이 %s에서 코끝·입·턱과 표정 패치가 하나의 살갗을 따른다", (chinLength) => {
    const preset = createAvatarForgeState("natural-short");
    const state = { ...preset, face: { ...preset.face, chinLength } };
    const mesh = buildStudioVrmHumanoidMesh(state);
    const body = mesh.parts.find((part) => part.nodeName === "Body")?.primitives[0];
    if (!body?.uvs || !body.indices) throw new Error("생성 모델에 몸통·두상 UV 또는 삼각면이 없습니다.");
    const { indices, positions, uvs } = body;
    const head: Triangle[] = [];
    const torso: Triangle[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      // Body UV 아틀라스에서 두상과 몸통을 골라, 최종 익스포터가 쓰는 삼각면끼리 검사한다.
      const v = uvs[indices[i] * 2 + 1];
      if (v > 0.36 && v < 0.7) continue;
      const target = v >= 0.7 ? head : torso;
      target.push(new Triangle(
        new Vector3().fromArray(positions, 3 * indices[i]),
        new Vector3().fromArray(positions, 3 * indices[i + 1]),
        new Vector3().fromArray(positions, 3 * indices[i + 2]),
      ));
    }
    const h = mesh.rig.head;
    const depth = (x: number, y: number) => depthAt(head, h, x, y);
    const tip = depth(0, -0.365);
    expect(tip - depth(0.24, -0.365)).toBeGreaterThan(0.012);
    expect(depth(0.24, -0.365)).toBeCloseTo(depth(-0.24, -0.365), 3);
    expect(tip - depth(0, -0.55)).toBeGreaterThan(0.006);

    const jawY = -0.86 * chinLength;
    const throat = depthAt(torso, h, 0, jawY);
    expect(Number.isFinite(throat)).toBe(true);
    expect(depth(0, jawY) - throat).toBeGreaterThan(0.008);

    let tightestClearance = Infinity;
    const smallest = (point: Vector3) => {
      const x = (point.x - h.center[0]) / h.radiusX;
      const y = (point.y - h.center[1]) / h.radiusY;
      return point.z - h.center[2] - depth(x, y);
    };
    for (const patch of mesh.parts[mesh.facePartIndex].primitives) {
      // 무표정·눈감기·웃음·아 모양의 모든 눈·입 정점이 실제 두상 삼각면 앞에 남는지 잰다.
      for (let i = 0; i < patch.positions.length; i += 3) {
        const point = new Vector3().fromArray(patch.positions, i);
        tightestClearance = Math.min(tightestClearance, smallest(point));
        for (const name of ["blink", "happy", "aa"]) {
          const target = patch.targets?.[mesh.morphTargetNames.indexOf(name)]?.positions;
          if (target) {
            const posed = point.clone().add(new Vector3().fromArray(target, i));
            tightestClearance = Math.min(tightestClearance, smallest(posed));
          }
        }
      }
    }
    expect(tightestClearance).toBeGreaterThan(0);
  });
});
