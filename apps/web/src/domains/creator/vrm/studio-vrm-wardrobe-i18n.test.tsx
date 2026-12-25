// @vitest-environment jsdom

import { cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { inspectStudioVrmGarmentFit } from "./studio-vrm-garment-fit";
import { hangulTexts, setTestLanguage } from "./studio-vrm-language.test-fixture";
import {
  createWardrobeEquip,
  FALLBACK_WARDROBE_METRICS,
  type WardrobeEquip,
  type WardrobeMetrics,
  type WardrobeState,
} from "./studio-vrm-wardrobe";
import { useWardrobeText, wardrobeFitText } from "./studio-vrm-wardrobe-i18n";
import { useWardrobeNames } from "./studio-vrm-wardrobe-names-i18n";
import { StudioVrmPoserPanelBodyB } from "./StudioVrmPoserPanelBodyB";

import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

import { useI18n } from "@/shared/lib/i18n";

// 다른 구역이 맡는 화면은 뺀다.
vi.mock("./StudioVrmJointFineTuneSection", () => ({ StudioVrmJointFineTuneSection: () => null }));
vi.mock("./StudioVrmWebtoonPoseSection", () => ({ StudioVrmWebtoonPoseSection: () => null }));

const originalLang = useI18n.getState().lang;
const measured: WardrobeMetrics = { ...FALLBACK_WARDROBE_METRICS, source: "raw-rig" };
const equip = (itemId: string, patch: Partial<WardrobeEquip>): WardrobeEquip => ({ ...createWardrobeEquip(itemId)!, ...patch });
const raisedArm = { bones: {
  rightShoulder: { rotation: [0.2, 0.1, -0.85] as const },
  rightUpperArm: { direction: { sideX: 0.3, y: 0.94, z: 0.16 } },
  rightLowerArm: { direction: { sideX: 0.12, y: 0.92, z: 0.38 } },
} };
const layered: WardrobeState = {
  outer: equip("coat", { fit: 0.8, fitMode: "manual" }),
  top: equip("shirt", { fit: 1.4, fitMode: "manual" }),
};
const reports = [
  inspectStudioVrmGarmentFit({ top: equip("shirt", {}) }, null),
  inspectStudioVrmGarmentFit({ top: equip("shirt", {}) }, FALLBACK_WARDROBE_METRICS),
  inspectStudioVrmGarmentFit({ top: equip("shirt", {}) }, { ...measured, source: "partial-rig" }),
  ...(["auto", "manual"] as const).flatMap((fitMode) => [undefined, raisedArm].flatMap((pose) => [
    inspectStudioVrmGarmentFit({ top: equip("shirt", { fit: 0.8, fitMode }) }, measured, pose),
    inspectStudioVrmGarmentFit({ bottom: equip("jeans", { fit: 0.8, fitMode }) }, measured, pose),
  ])),
  inspectStudioVrmGarmentFit(layered, measured),
  inspectStudioVrmGarmentFit(layered, measured, raisedArm),
];

function host(overrides: Record<string, unknown> = {}): StudioVrmPoserHost {
  const pose = (id: string, author: { name: string } | null) => ({ id, name: `[3D_POSE] Pose ${id}`, author, downloads: 1, isOwner: true });
  return {
    vrm: {}, vrmRef: { current: null }, customColors: {}, bodyScale: { height: 1.1, width: 0.9 },
    sharedPoses: [pose("a", { name: "Rumi" }), ...Array.from({ length: 24 }, (_, index) => pose(String(index), null))],
    sharedPosesStatus: "ready", sharedPoseHasMore: true, sharedPoseNextOffset: 25,
    wardrobeState: layered, wardrobeSurfaceReceipts: {}, wardrobeFitReport: reports.at(-1),
    hideOnTab: () => false, hideOnCharacterSection: () => false,
    ...overrides,
  } as unknown as StudioVrmPoserHost;
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("ko");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
});

describe("워드로브 구역의 문구", () => {
  it("맞춤 점검의 모든 알림을 한국어 정본 그대로 다시 짓고, 영어로도 짓는다", () => {
    const { result } = renderHook(() => ({ text: useWardrobeText(), names: useWardrobeNames() }));
    const each = (lang: string) => {
      setTestLanguage(lang);
      return reports.flatMap((report) => report.issues.map((issue) => ({
        issue,
        shown: wardrobeFitText({ ...report, issues: [issue] }, result.current.text, result.current.names),
      })));
    };
    const korean = each("ko");
    expect([...new Set(korean.map(({ issue }) => issue.code))].sort()).toEqual([
      "auto-adjusted", "body-clearance", "layer-clearance", "metric-fallback", "pose-auto-adjusted", "pose-clearance",
    ]);
    expect(new Set(korean.filter(({ issue }) => issue.code === "layer-clearance").map(({ shown }) => shown.includes("현재 포즈"))).size).toBe(2);
    for (const { issue, shown } of korean) expect(shown).toBe(issue.message);
    for (const { shown } of each("en")) expect(shown).not.toMatch(/[가-힣{}]/u);
  });

  it("영어를 고르면 옷 · 색 · 공유 포즈 구역에 한국어가 남지 않는다", () => {
    const { container, rerender } = render(<StudioVrmPoserPanelBodyB h={host()} />);
    expect(hangulTexts(container)).toEqual(expect.arrayContaining(["몸 맞춤 3D 워드로브", "겉옷 색상", "교복 세트 코디 미리보기", "더 보기 (1개)"]));
    setTestLanguage("en");
    for (const overrides of [
      {},
      { isSharingPose: true, mannequinMode: true, wardrobeAutoHide: true, sharedPosesStatus: "loading" },
      { sharedPoses: [], sharedPosesStatus: "error", wardrobeState: {} },
    ]) {
      rerender(<StudioVrmPoserPanelBodyB h={host(overrides)} />);
      expect(hangulTexts(container)).toEqual([]);
    }
  });
});
