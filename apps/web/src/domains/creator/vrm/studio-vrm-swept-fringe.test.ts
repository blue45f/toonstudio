import { describe, expect, it } from "vitest";

import { CHARACTER_ROLE_LOOKS } from "../character-platform/sculpt-workspace/character-role-looks";
import { buildAvatarForgeHairParts } from "./studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { fitStudioVrmGeneratedHairLock } from "./studio-vrm-generated-hair-lock-fit";
import { eulerXyzMatrix } from "./studio-vrm-humanoid-mesh-geometry";

import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";

function head(frontSign: 1 | -1): StudioVrmHeadFit {
  const scale = frontSign === 1 ? 1 : 0.67;
  return {
    frontSign, source: "mesh", center: [0.001, 0.078 * scale, -0.004 * frontSign * scale],
    eyeCenter: [0.001, 0.06 * scale, 0.08 * frontSign * scale], faceFront: 0.089 * scale,
    radiusX: 0.103 * scale, radiusY: 0.117 * scale, radiusZ: 0.114 * scale,
  };
}

for (const { name, hair } of CHARACTER_ROLE_LOOKS) {
  if (hair.frontPart !== "front-side-swept" && hair.frontPart !== "front-asym-bang") continue;
  describe(name.ko + "의 가르마", () => {
    it.each([1, -1] as const)("정면 방향 %i에서 모근은 두피를 따라가고 눈 앞에 걸리는 가닥이 없다", (sign) => {
      const fit = head(sign);
      const locks = buildAvatarForgeHairParts(hair, expandAvatarForgeHairPartsForRender).filter(part => part.role === "bang");
      expect(locks.length).toBeGreaterThan(3);
      for (const { part, spine } of fitAvatarForgeHairParts(locks, fit)) {
        if (!spine) throw new Error("앞머리 중심선이 없습니다.");
        const [root] = spine.points;
        const x = (px: number) => (px - fit.center[0]) / fit.radiusX;
        const radius = Math.hypot(x(root.x), (root.y - fit.center[1]) / fit.radiusY, (root.z - fit.center[2]) / fit.radiusZ);
        expect(Math.abs(radius - 1), part.id).toBeLessThan(0.03);
        for (const point of spine.points) {
          if (Math.abs(x(point.x)) > 0.58) continue;
          expect((point.y - fit.eyeCenter[1]) / fit.radiusY, part.id).toBeGreaterThan(0.06);
        }
      }
    });

    it("길이를 조절해도 뿌리가 이동하지 않고 생성 VRM과 작업실의 곡선이 같다", () => {
      const fit = head(1);
      const line = (fringe: number) => {
        const part = buildAvatarForgeHairParts({ ...hair, fringe }).find(lock => lock.id === "bang-sweep-main");
        if (!part) throw new Error("앞머리 중심 가닥이 없습니다.");
        const placement = { translation: fit.center, scale: part.scale, rotation: eulerXyzMatrix(...part.rotation) };
        const exported = fitStudioVrmGeneratedHairLock(part, placement, fit, true);
        const points = fitAvatarForgeHairParts([part], fit)[0].spine?.points;
        if (!exported || !points) throw new Error("미리보기와 내보내기의 앞머리가 다릅니다.");
        points.forEach((point, i) => expect(exported.spineAt(i / (points.length - 1))).toEqual(point.toArray()));
        return points;
      };
      const short = line(0.4);
      const long = line(1.2);
      expect(short[0]).toEqual(long[0]);
      expect(long[long.length - 1].y).toBeLessThan(short[short.length - 1].y - fit.radiusY * 0.3);
      expect(Math.abs(long[0].x - long[long.length - 1].x)).toBeGreaterThan(fit.radiusX * 0.4);
    });
  });
}
