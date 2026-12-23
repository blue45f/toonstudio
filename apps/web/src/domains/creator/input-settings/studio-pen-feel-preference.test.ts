// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readStudioPenFeel, studioPenFeelStorageKey, writeStudioPenFeel } from "./studio-pen-feel-preference";

/** 새로고침한 것처럼 모듈을 다시 읽는다. */
async function openEditor() {
  vi.resetModules();
  const pen = await import("../studio-cuttoon-editor/studio-live-stroke-foley-bridge");
  const nib = await import("../studio-cuttoon-editor/studio-live-nib-vfx-bridge");
  const relief = await import("../brush/studio-tactile-physical-relief-runtime");
  return { pen, nib, relief };
}

beforeEach(() => window.localStorage.clear());

describe("고른 펜 느낌을 이 브라우저에 기억한다", () => {
  it("필압, 펜촉 효과, 실물 질감이 새로고침한 뒤에도 그대로다", async () => {
    const first = await openEditor();
    first.pen.setStudioPressureCurvePreset("firm");
    first.nib.setLiveNibVfxMode("off");
    first.relief.setStudioTactileReliefMode("off");

    const next = await openEditor();
    expect(next.pen.getStudioPressureCurvePreset()).toBe("firm");
    expect(next.pen.getStudioPressureCurveGamma()).toBe(next.pen.STUDIO_PRESSURE_CURVE_GAMMA.firm);
    expect(next.nib.getLiveNibVfxMode()).toBe("off");
    expect(next.relief.hydrateInteractiveStudioTactileReliefMode()).toBe("off");
  });

  it("고른 적이 없으면 처음 값으로 열고, 그것을 고른 것으로 적지 않는다", async () => {
    const { pen, nib, relief } = await openEditor();
    expect(pen.getStudioPressureCurvePreset()).toBe("standard");
    expect(nib.getLiveNibVfxMode()).toBe("subtle");
    expect(relief.hydrateInteractiveStudioTactileReliefMode()).toBe("sculpted");
    expect(Object.keys(window.localStorage).filter((key) => key.includes("pen-feel"))).toEqual([]);
  });

  it("화면 없이 그리는 렌더러는 기억한 실물 질감을 읽지 않는다", async () => {
    writeStudioPenFeel("tactile", "vivid");
    const { relief } = await openEditor();
    expect(relief.getStudioTactileReliefMode()).toBe("off");
  });

  it("없어진 선택은 처음 값으로 열고, 저장이 막혀도 멈추지 않는다", () => {
    window.localStorage.setItem(studioPenFeelStorageKey("pressure"), "expressive-brush");
    expect(readStudioPenFeel("pressure", ["standard", "soft", "firm"])).toBeNull();

    const blocked = () => { throw new DOMException("막힘", "SecurityError"); };
    expect(readStudioPenFeel("nib", ["off"], blocked)).toBeNull();
    expect(() => writeStudioPenFeel("nib", "off", blocked)).not.toThrow();
  });
});
