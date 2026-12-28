import { Box3, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { studioVrmGarmentPartMatrix } from "./studio-vrm-garment-part-frame";
import { buildStudioVrmGarmentGeometry } from "./studio-vrm-skinned-garment";
import { measuredLimbClearanceM } from "./studio-vrm-garment-clearance";
import {
  buildGarmentParts, createWardrobeEquip, FALLBACK_WARDROBE_METRICS,
  parseWardrobeDocument, serializeWardrobe, type GarmentPart, type WardrobeMetrics,
} from "./studio-vrm-wardrobe";
import { resolveGarmentPartColor } from "./studio-vrm-wardrobe-regions";

const styles = ["sneakers", "boots", "longboots"] as const;

// 실제 VRM의 척추 로컬 위쪽과 발 본 로컬 앞쪽은 기울기와 부호가 서로 다르다.
const rigs = [
  { up: [0, 0.98599, -0.16679], forward: [0, 0.09204, 0.99576], leg: 0.41549, ankle: 0.10065 },
  { up: [0, 0.99569, 0.09279], forward: [0, 0.05672, -0.99839], leg: 0.41531, ankle: 0.10294 },
] as const;

function metrics({ up, forward, leg }: typeof rigs[number]): WardrobeMetrics {
  const lowerLeg = { axis: [0, -1, 0], len: leg } as const;
  const profiles = {
    upperArm: null, lowerArm: null, upperLeg: null,
    lowerLeg: {
      version: 1, source: "measured", sampleCount: 363, measuredRingCount: 4,
      rings: [0.05884, 0.07539, 0.06044, 0.04179].map((radiusM, index) => ({ s: (index + 0.5) / 4, radiusM })),
    },
  } as const;
  return {
    ...FALLBACK_WARDROBE_METRICS, source: "raw-rig", ankleH: leg * 0.2, up,
    footForward: { left: forward, right: forward }, lowerLeg: { left: lowerLeg, right: lowerLeg },
    limbs: { left: profiles, right: profiles },
  };
}

/** 도형의 반경만 보지 않고 실제 렌더용 메시와 부착 행렬로 발목 기준 높이를 잰다. */
function surface(part: GarmentPart) {
  const geometry = buildStudioVrmGarmentGeometry(part.shape);
  try {
    geometry.applyMatrix4(studioVrmGarmentPartMatrix(part));
    const p = geometry.getAttribute("position");
    const vertices = Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i));
    const bounds = new Box3().setFromPoints(vertices);
    const contact = new Box3().setFromPoints(vertices.filter(v => v.y - bounds.min.y < 1e-6));
    return { bounds, contact, triangles: (geometry.index?.count ?? p.count) / 3 };
  } finally {
    geometry.dispose();
  }
}

describe("VRM 신발의 접지와 갑피 연결", () => {
  it.each(styles)("%s 양발의 밑창이 수평이고 품을 바꿔도 앞코와 뒤축이 밑창을 뚫지 않는다", style => {
    for (const rig of rigs) {
      const m = metrics(rig);
      for (const fit of [0.8, 1, 1.4]) {
        const parts = buildGarmentParts(style, m, fit);
        expect(parts).toHaveLength(style === "sneakers" ? 6 : 8);
        for (const bone of ["leftFoot", "rightFoot"]) {
          const pieces = parts.filter(part => part.bone === bone);
          const read = (region: string) => {
            const part = pieces.find(item => item.colorRegion === region);
            if (!part || part.shape.kind !== "lathe") throw new Error("신발 단면 누락 " + region);
            return surface(part);
          };
          const sole = read("sole"), toe = read("toe"), upper = read("body");
          const floor = sole.bounds.min.y;
          expect(Math.abs(rig.ankle + floor)).toBeLessThan(0.003);
          expect(sole.contact.max.z - sole.contact.min.z).toBeGreaterThan(0.2);
          expect(sole.contact.max.x - sole.contact.min.x).toBeGreaterThan(0.08);
          for (const part of [toe, upper]) {
            expect(part.bounds.min.y).toBeGreaterThan(floor);
            expect(part.bounds.min.y).toBeLessThan(sole.bounds.max.y);
            expect(part.bounds.max.y).toBeGreaterThan(sole.bounds.max.y);
          }
          const front = (box: Box3) => rig.forward[2] > 0 ? box.max.z : -box.min.z;
          expect(front(toe.bounds)).toBeGreaterThan(front(upper.bounds));
          expect(front(toe.bounds)).toBeLessThan(front(sole.bounds));
          expect(toe.bounds.intersectsBox(upper.bounds)).toBe(true);
          expect(toe.bounds.max.y).toBeLessThan(0);
          expect(upper.bounds.max.y).toBeGreaterThan(0.01);
          expect(sole.triangles + toe.triangles + upper.triangles).toBeLessThanOrEqual(1_760);
        }
      }
    }
  });

  it.each(["boots", "longboots"])("%s 종아리 실측 여유를 지키고 부츠목 끝단을 갑피 안에 둔다", style => {
    const m = metrics(rigs[0]);
    const parts = buildGarmentParts(style, m);
    const shaft = parts.find(part => part.bone === "leftLowerLeg");
    const body = parts.find(part => part.bone === "leftFoot" && part.colorRegion === "body");
    if (shaft?.shape.kind !== "cylinder" || body?.shape.kind !== "lathe") throw new Error("부츠 단면 누락");
    expect(measuredLimbClearanceM(style, m)).toBeGreaterThan(0);
    expect(shaft.shape.rTop).toBeLessThan(shaft.shape.rBottom);
    const bottom = surface(shaft).bounds.min.y + m.lowerLeg.left.len;
    expect(bottom).toBeCloseTo(0, 5);
    const above = body.shape.profile.filter(ring => ring.y + body.offset[1] > bottom);
    expect(above[0].radius).toBeGreaterThan(shaft.shape.rTop);
    expect(above[above.length - 1].radius).toBeLessThan(shaft.shape.rTop);
  });

  it.each(styles)("%s 원고를 다시 열어도 몸판·앞코·밑창·부츠목을 각각 칠한다", style => {
    const equip = createWardrobeEquip(style);
    if (!equip) throw new Error("신발 카탈로그 누락");
    const regions = {
      body: { color: "#23456a" }, toe: { color: "#3372aa" }, sole: { color: "#eeeeee" },
      ...(style !== "sneakers" && { shaft: { color: "#735031" } }),
    };
    const stored = serializeWardrobe({ shoes: { ...equip, regions } });
    const shoes = parseWardrobeDocument(stored).slots.shoes;
    if (!shoes) throw new Error("저장한 신발 누락");
    const parts = buildGarmentParts(shoes.itemId, FALLBACK_WARDROBE_METRICS);
    for (const [name, paint] of Object.entries(regions)) {
      const pieces = parts.filter(part => part.colorRegion === name);
      expect(pieces).toHaveLength(2);
      for (const part of pieces) expect(resolveGarmentPartColor(shoes, part)).toBe(paint.color);
    }
  });
});
