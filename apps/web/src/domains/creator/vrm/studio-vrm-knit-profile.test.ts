import { describe, expect, it } from "vitest";

import {
  createStudioVrmGarmentMToonMaterial,
  createStudioVrmGarmentWeaveNormalTexture,
  disposeStudioVrmGarmentOwnedMatcap,
} from "./studio-vrm-custom-part-material";
import { buildGarmentDetail } from "./studio-vrm-garment-detail-geometry";
import { measuredTorsoClearanceM } from "./studio-vrm-garment-clearance";
import { buildGarmentParts, FALLBACK_WARDROBE_METRICS, type WardrobeMetrics } from "./studio-vrm-wardrobe";

// 팔을 제외한 실측 단면을 1mm 단위로 단순화했다. 겨드랑이 한 줄이 유독 넓은 체형이다.
const sections = [
  [139, 106, 163, 125, -13], [131, 102, 157, 122, -6], [117, 96, 147, 120, 3], [121, 105, 141, 123, 7],
  [123, 104, 139, 117, 18], [129, 106, 140, 115, 28], [147, 109, 160, 119, 34], [166, 107, 180, 116, 37],
  [131, 102, 160, 124, 36], [111, 83, 161, 122, 20], [68, 72, 103, 110, 12], [39, 62, 52, 81, 8],
] as const;
const metrics: WardrobeMetrics = {
  ...FALLBACK_WARDROBE_METRICS,
  shoulderW: 0.217, hipsToSpine: 0.094, spineToNeck: 0.256,
  torsoForward: [0, 0, 1],
  torso: {
    source: "measured", version: 1, measuredRingCount: sections.length, sampleCount: 1800,
    rings: sections.map(([w, d, outerW, outerD, centerZ], index) => ({
      t: (index + 0.5) / sections.length,
      halfWidth: w / 1000, halfDepth: d / 1000, centerZ: centerZ / 1000, centerX: 0,
      outerEllipse: [outerW / 1000, outerD / 1000] as const,
    })),
  },
};

describe("소매와 이어지는 니트 옆선", () => {
  it.each(["sweater", "cardigan"])("%s의 진동에서 한 줄만 튀어나오지 않고 실측 몸통을 감싼다", item => {
    for (const fit of [0.8, 1, 1.4]) {
      const shell = buildGarmentParts(item, metrics, fit)[0];
      if (shell?.shape.kind !== "lathe") throw new Error("니트 몸판 없음");
      const profile = shell.shape.profile;
      const peaks = profile.flatMap((ring, i) => {
        const prev = profile[i - 1], next = profile[i + 1];
        const t = (ring.y + shell.offset[1] + metrics.hipsToSpine) / (metrics.hipsToSpine + metrics.spineToNeck);
        if (!prev || !next || t < 0.52 || t > 0.74) return [];
        const v = (ring.y - prev.y) / (next.y - prev.y);
        return [ring.radius - prev.radius * (1 - v) - next.radius * v];
      });
      expect(peaks.length).toBeGreaterThanOrEqual(2);
      expect(Math.max(...peaks)).toBeLessThan(0.009);
      expect(measuredTorsoClearanceM(item, metrics, fit)).toBeGreaterThan(0.005);
    }
  });

  it.each([0.8, 1, 1.4])("품 %s에서 쇄골 쪽으로 옆선을 좁히고 양쪽 소매 배색을 목 뒤까지 잇는다", fit => {
    const body = { ...metrics, shoulderW: 0.21711, spineToNeck: 0.35646, hipsToSpine: 0.05355 };
    const parts = buildGarmentParts("sweater", body, fit);
    const shell = parts[0];
    if (shell?.shape.kind !== "lathe") throw new Error("스웨터 몸판 없음");
    const { bodyTopY, profile } = shell.shape;
    const atShoulder = profile.findIndex(r => r.y === bodyTopY);
    const shoulder = profile[atShoulder];
    if (!shoulder) throw new Error("어깨선 없음");
    // 가장 넓은 진동의 폭을 쇄골까지 그대로 올리면 팔뿌리에서 직각에 가까운 턱이 남는다.
    expect(shoulder.radius / body.shoulderW).toBeGreaterThan(0.59);
    expect(shoulder.radius / body.shoulderW).toBeLessThan(0.65);
    const curve = profile.slice(atShoulder - 3, atShoulder + 3);
    const slopes = curve.slice(1).map((ring, i) => {
      const prev = curve[i];
      return Math.atan2(prev.radius - ring.radius, ring.y - prev.y) * 180 / Math.PI;
    });
    expect(Math.min(...slopes)).toBeGreaterThan(0);
    for (let i = 1; i < slopes.length; i++) {
      expect(Math.abs(slopes[i] - slopes[i - 1])).toBeLessThan(16);
    }
    expect(measuredTorsoClearanceM("sweater", body, fit)).toBeGreaterThan(0.005);

    const sleeve = parts.find(part => part.shape.kind === "lathe" && part.shape.detail === "knit-hem");
    if (sleeve?.shape.kind !== "lathe") throw new Error("시보리 없음");
    expect(sleeve.colorRegion).toBe("sleeve");
    expect(sleeve.skinJointRange).toEqual(shell.skinJointRange);
    const geometry = buildGarmentDetail(sleeve.shape, "knit-hem");
    try {
      const p = geometry.getAttribute("position");
      const sides: [number, number] = [0, 0];
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) <= shoulder.y) continue;
        expect(Math.abs(p.getX(i))).toBeGreaterThan(0.04);
        sides[p.getX(i) < 0 ? 0 : 1]++;
      }
      expect(sides[0]).toBeGreaterThan(0);
      expect(sides[1]).toBe(sides[0]);
    } finally {
      geometry.dispose();
    }
  });

  it("겉옷을 걸치면 안옷의 소매 배색을 목까지 올리지 않는다", () => {
    const outer = { itemId: "cardigan", effectiveFit: 1.2 };
    const shell = buildGarmentParts("sweater", metrics, 1, outer)[0];
    if (shell.shape.kind !== "lathe") throw new Error("스웨터 몸판 없음");
    expect(shell.shape.shoulderSpan).toBeUndefined();
  });

  it("단독 카디건에서 목둘레를 안감에 이어 뜨고 안옷을 넣으면 함께 숨긴다", () => {
    const single = buildGarmentParts("cardigan", metrics);
    const layered = buildGarmentParts("cardigan", metrics, 1, { itemId: "shirt", effectiveFit: 1 });
    const inset = single.find(p => p.shape.kind === "lathe" && p.shape.detail === "knit-inset");
    expect(layered.some(p => p.shape.kind === "lathe" && p.shape.detail === "knit-inset")).toBe(false);
    if (inset?.shape.kind !== "lathe") throw new Error("카디건 안감 없음");
    const geometry = buildGarmentDetail(inset.shape, "knit-inset");
    try {
      const uv = geometry.getAttribute("uv"), pos = geometry.getAttribute("position");
      const neck: number[] = [];
      for (let i = 0; i < uv.count; i++) if (uv.getY(i) > 0.905) neck.push(pos.getY(i));
      expect(neck.length).toBeGreaterThan(0);
      expect(Math.max(...neck) - Math.min(...neck)).toBeGreaterThan(0.03);
    } finally {
      geometry.dispose();
    }
  });

  it("작은 주머니의 요철만 낮추고 본체와 같은 직물 텍스처를 사용한다", () => {
    const parts = buildGarmentParts("cardigan", metrics);
    const pocket = parts.find(p => p.shape.kind === "lathe" && p.shape.detail === "knit-pockets");
    if (!parts[0] || !pocket) throw new Error("카디건 주머니 없음");
    const weave = createStudioVrmGarmentWeaveNormalTexture("knit");
    const body = createStudioVrmGarmentMToonMaterial(parts[0], "#993948", "knit", weave);
    const trim = createStudioVrmGarmentMToonMaterial(pocket, "#993948", "knit", weave);
    try {
      expect(weave).not.toBeNull();
      expect(trim.normalMap).toBe(weave);
      expect(body.normalMap).toBe(weave);
      expect(trim.normalScale.x).toBeGreaterThan(0);
      expect(trim.normalScale.x).toBeLessThan(body.normalScale.x / 4);
    } finally {
      for (const material of [body, trim]) {
        disposeStudioVrmGarmentOwnedMatcap(material);
        material.dispose();
      }
      weave?.dispose();
    }
  });
});
