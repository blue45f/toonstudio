// @vitest-environment jsdom
import { VRMUtils } from "@pixiv/three-vrm";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { buildBodySilhouette, type BodySilhouetteSample } from "./studio-vrm-body-silhouette";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { measureKnitUnderlay, selectKnitMetrics } from "./studio-vrm-knit-underlay";
import { measuredTorsoClearanceM } from "./studio-vrm-garment-clearance";
import {
  applyWardrobeItemSelection, applyWardrobeSet, buildGarmentParts, FALLBACK_WARDROBE_METRICS,
  selectableWardrobeSetById, type WardrobeState,
} from "./studio-vrm-wardrobe";
import { measureStudioVrmWardrobeMetrics } from "./StudioVrmWardrobePropsProjection";
import { useStudioVrmWardrobeFit } from "./useStudioVrmWardrobeFit";

function samples(halfWidth: number, halfDepth: number, offset = 0) {
  const result: BodySilhouetteSample[] = [];
  for (let ring = 0; ring < 12; ring++) {
    for (let i = 0; i < 64; i++) {
      const angle = i * Math.PI / 32;
      result.push({
        x: offset + Math.sin(angle) * halfWidth, z: Math.cos(angle) * halfDepth,
        t: (ring + 0.5) / 12,
      });
    }
  }
  return result;
}

describe("원래 상의가 가슴 표면을 대신하는 리그의 니트", () => {
  it("원본을 가린 단독 니트만 몸에 맞추고 원래의 품과 실측은 보존한다", async () => {
    const vrm = await loadBundledCharacter("sample.vrm");
    try {
      const raw = measureStudioVrmWardrobeMetrics(vrm);
      const before = JSON.stringify(raw);
      const fitted = selectKnitMetrics(raw, true, "sweater", undefined);
      expect(fitted.torso).toBeDefined();
      expect(fitted.torso).toBe(raw.knitUnderlay);
      expect(fitted.originalTorso).toBe(raw.torso);
      expect(raw.originalTorso).toBeUndefined();
      const halfWidth = (item: typeof raw) => {
        const shape = buildGarmentParts("sweater", item, 1.4)[0].shape;
        if (shape.kind !== "lathe") throw new Error("몸판 단면이 없습니다.");
        return Math.max(...shape.profile.filter(p => p.y > 0).map(p => p.radius));
      };
      expect(halfWidth(fitted)).toBeLessThan(halfWidth(raw) - 0.02);
      expect(halfWidth(fitted)).toBeGreaterThan(raw.shoulderW / 2);
      for (const fit of [0.8, 1, 1.4]) {
        expect(measuredTorsoClearanceM("sweater", fitted, fit)).toBeGreaterThan(0.005);
      }
      expect(selectKnitMetrics(raw, true, undefined, "cardigan").torso).toBe(fitted.torso);
      expect(selectKnitMetrics(raw, false, "sweater", undefined)).toBe(raw);
      expect(selectKnitMetrics(raw, true, "shirt", undefined)).toBe(raw);
      expect(selectKnitMetrics(raw, true, "sweater", "coat")).toBe(raw);
      expect(selectKnitMetrics(raw, true, "shirt", "cardigan")).toBe(raw);
      expect(JSON.stringify(raw)).toBe(before);
    } finally {
      VRMUtils.deepDispose(vrm.scene);
    }
  });

  it("겨울 니트의 원본 표시와 겹옷을 바꿔도 롱스커트와 부츠는 같은 리그의 실측과 품을 유지한다", () => {
    const winter = selectableWardrobeSetById("winter");
    const torso = buildBodySilhouette(samples(0.2, 0.15));
    const knitUnderlay = buildBodySilhouette(samples(0.12, 0.09));
    if (!winter || !torso || !knitUnderlay) throw new Error("니트 실측과 착장을 준비하지 못했습니다.");
    const measured = { ...FALLBACK_WARDROBE_METRICS, torso, knitUnderlay };
    const sweater = applyWardrobeSet(winter);
    const layered = applyWardrobeItemSelection(sweater, "outer", "cardigan");
    const outerOnly = applyWardrobeItemSelection(layered, "top", null);
    const hook = renderHook(
      ({ state, hide }: { state: WardrobeState; hide: boolean }) => useStudioVrmWardrobeFit(state, hide, {}),
      { initialProps: { state: sweater, hide: false } },
    );
    try {
      expect(hook.result.current.wardrobeSlotMetrics).toBeNull();
      act(() => hook.result.current.setWardrobeMetrics(measured));
      const baseline = hook.result.current.wardrobeFitReport.slots;
      expect(baseline.bottom?.itemId).toBe("longskirt");
      expect(baseline.shoes?.itemId).toBe("boots");
      hook.rerender({ state: sweater, hide: true });
      const knit = hook.result.current.wardrobeSlotMetrics?.top;
      expect(knit?.torso).toBe(knitUnderlay);
      for (const [state, hide, upper] of [
        [sweater, true, knit], [outerOnly, true, knit], [layered, true, measured],
        [sweater, false, measured], [sweater, true, knit],
      ] as const) {
        hook.rerender({ state, hide });
        const { wardrobeSlotMetrics: metrics, wardrobeFitReport: report } = hook.result.current;
        expect(metrics?.top).toBe(upper);
        expect(metrics?.outer).toBe(upper);
        expect(metrics?.bottom).toBe(measured);
        expect(metrics?.shoes).toBe(measured);
        expect(report.slots.bottom).toEqual(baseline.bottom);
        expect(report.slots.shoes).toEqual(baseline.shoes);
      }
      const resized = { ...measured, hipW: measured.hipW * 1.1 };
      act(() => hook.result.current.setWardrobeMetrics(resized));
      expect(hook.result.current.wardrobeSlotMetrics?.bottom).toBe(resized);
      expect(hook.result.current.wardrobeSlotMetrics?.shoes).toBe(resized);
      expect(hook.result.current.wardrobeSlotMetrics?.top).not.toBe(knit);
      act(() => hook.result.current.setWardrobeMetrics(null));
      expect(hook.result.current.wardrobeSlotMetrics).toBeNull();
    } finally {
      hook.unmount();
    }
  });

  it("모델에 몸통이 있고 원본이 얇거나 측정할 표면이 부족하면 기존 단면을 따른다", () => {
    const dressed = buildBodySilhouette(samples(0.17, 0.13))!;
    const visible = samples(0.1, 0.08);
    expect(measureKnitUnderlay(dressed, visible, 0.23)).toBeUndefined();
    expect(measureKnitUnderlay(dressed, visible.filter(p => p.t < 0.5), 0.23)).toBeUndefined();
    const outside = visible.filter(p => p.t <= 0.5 || p.t >= 0.82);
    expect(measureKnitUnderlay(dressed, outside, Number.NaN)).toBeUndefined();
    expect(measureKnitUnderlay(dressed, outside, 0.45)).toBeUndefined();
    expect(selectKnitMetrics(FALLBACK_WARDROBE_METRICS, true, "sweater", undefined)).toBe(FALLBACK_WARDROBE_METRICS);
  });

  it("가슴을 좁혀도 옆으로 치우친 피부·하의의 좌우 끝과 밑단이 사라지지 않는다", () => {
    const dressed = buildBodySilhouette(samples(0.2, 0.15))!;
    const visible = samples(0.135, 0.08, 0.032).filter(p => p.t <= 0.5 || p.t >= 0.82);
    const inner = buildBodySilhouette(visible)!;
    const cut = measureKnitUnderlay(dressed, visible, 0.21)!;
    expect(cut.rings[0]).toBe(dressed.rings[0]);
    expect(cut.rings[6].halfWidth).toBeLessThan(dressed.rings[6].halfWidth);
    cut.rings.forEach((ring, i) => {
      const extent = inner.rings[i].halfWidth + Math.abs(inner.rings[i].centerX - ring.centerX);
      expect((ring.outerEllipse?.[0] ?? ring.halfWidth) + 1e-6).toBeGreaterThanOrEqual(extent);
      expect(ring.centerZ).toBe(dressed.rings[i].centerZ);
    });
  });
});
