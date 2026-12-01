// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getStudioShadingAssistRequestSnapshot,
  isStudioShadingAssistOpenDetail,
  requestStudioShadingAssistOpen,
  resolveStudioShadingAssistOpenRequest,
  STUDIO_SHADING_ASSIST_OPEN_EVENT,
  STUDIO_SHADING_ASSIST_REQUEST_TTL_MS,
  STUDIO_SHADING_ASSIST_ROUTE_COPY,
  STUDIO_SHADING_ASSIST_TARGET_COPY,
  studioShadingAssistRouteNoticeKey,
  subscribeStudioShadingAssistRequest,
  takeStudioShadingAssistRequest,
  type StudioShadingAssistOpenInput,
} from "./studio-shading-assist-open-request";

import type { El } from "../studio-element-model";
import type { StudioInspectorLayout } from "../studio-inspector-layout";

const IMAGE: El = { id: "art", type: "image", src: "data:image/png;base64,A", x: 0, y: 0, width: 10, height: 10, rotation: 0 };
const LAYOUT = { primary: "layers", image: "fill" } as unknown as StudioInspectorLayout;

function input(overrides: Partial<StudioShadingAssistOpenInput> = {}): StudioShadingAssistOpenInput {
  return {
    selected: IMAGE,
    masterEditMode: false,
    groups: [],
    reviewLocked: false,
    collaborationLocked: false,
    filterAvailable: true,
    drawing: false,
    panelOpen: true,
    layout: LAYOUT,
    ...overrides,
  };
}

afterEach(() => {
  takeStudioShadingAssistRequest();
});

describe("자동 명암 열기 요청 판단", () => {
  it("그림이 아니면 no-image, 열 수 있으면 빠른 수정 탭으로 가는 효과와 opened", () => {
    expect(resolveStudioShadingAssistOpenRequest(input({ selected: null }))).toEqual({ outcome: "no-image", effects: {} });
    const text = { id: "t", type: "text", x: 0, y: 0, width: 1, height: 1, rotation: 0 } as unknown as El;
    expect(resolveStudioShadingAssistOpenRequest(input({ selected: text })).outcome).toBe("no-image");
    expect(resolveStudioShadingAssistOpenRequest(input())).toEqual({
      outcome: "opened",
      effects: { layout: { ...LAYOUT, primary: "properties", image: "quick" } },
    });
    expect(resolveStudioShadingAssistOpenRequest(input({ drawing: true, panelOpen: false })).effects).toMatchObject({ selectTool: true, openRightPanel: true });
  });

  it("섹션이 그려지지 않는 그림은 사유 코드와 함께 unsupported다", () => {
    const cases: Array<[Partial<StudioShadingAssistOpenInput>, string]> = [
      [{ masterEditMode: true }, "masterEdit"],
      [{ selected: { ...IMAGE, hidden: true } }, "hidden"],
      [{ reviewLocked: true }, "reviewLocked"],
      [{ collaborationLocked: true }, "collabLocked"],
      [{ selected: { ...IMAGE, adjustmentLayer: {} } as unknown as El }, "adjustment"],
      [{ selected: { ...IMAGE, isAnimatedGif: true } }, "animated"],
      [{ selected: { ...IMAGE, frames: [] } as unknown as El }, "animated"],
      [{ filterAvailable: false }, "filterUnavailable"],
    ];
    for (const [overrides, code] of cases) {
      expect(resolveStudioShadingAssistOpenRequest(input(overrides)), code).toEqual({ outcome: "unsupported", code, effects: {} });
      expect(STUDIO_SHADING_ASSIST_TARGET_COPY[code as keyof typeof STUDIO_SHADING_ASSIST_TARGET_COPY][0]).toBe(`studio.shadingDepth.target.${code}`);
    }
  });

  it("팀 소재 원본·잠긴 레이어·3D 캡처는 막지 않는다(새 레이어를 위에 얹는다)", () => {
    expect(resolveStudioShadingAssistOpenRequest(input({ selected: { ...IMAGE, locked: true } })).outcome).toBe("opened");
    expect(resolveStudioShadingAssistOpenRequest(input({ selected: { ...IMAGE, src: "work-asset://team/abc" } })).outcome).toBe("opened");
    expect(resolveStudioShadingAssistOpenRequest(input({ selected: { ...IMAGE, bg3dScene: {} } as unknown as El })).outcome).toBe("opened");
  });
});

describe("자동 명암 열기 요청 전달", () => {
  it("듣는 곳이 없으면 unhandled이고 대기 요청은 남는다", () => {
    expect(requestStudioShadingAssistOpen("depth", 1_000)).toEqual({ outcome: "unhandled" });
    expect(getStudioShadingAssistRequestSnapshot()).toEqual({ geometry: "depth", at: 1_000 });
  });

  it("듣는 곳이 적은 결과를 돌려주고, unsupported면 대기 요청을 지운다", () => {
    const listener = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (!isStudioShadingAssistOpenDetail(detail)) return;
      detail.outcome = "unsupported";
      detail.reason = "숨긴 레이어예요.";
    };
    window.addEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, listener);
    try {
      expect(requestStudioShadingAssistOpen("depth")).toEqual({ outcome: "unsupported", reason: "숨긴 레이어예요." });
      expect(getStudioShadingAssistRequestSnapshot()).toBeNull();
    } finally {
      window.removeEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, listener);
    }
  });

  it("대기 요청은 한 번만 꺼내고 60초가 지나면 버리며, 구독자에게 바뀜을 알린다", () => {
    let changes = 0;
    const unsubscribe = subscribeStudioShadingAssistRequest(() => {
      changes += 1;
    });
    requestStudioShadingAssistOpen("depth", 5_000);
    expect(takeStudioShadingAssistRequest(5_000 + STUDIO_SHADING_ASSIST_REQUEST_TTL_MS)).toEqual({ geometry: "depth" });
    expect(takeStudioShadingAssistRequest()).toBeNull();
    requestStudioShadingAssistOpen(null, 5_000);
    expect(takeStudioShadingAssistRequest(5_000 + STUDIO_SHADING_ASSIST_REQUEST_TTL_MS + 1)).toBeNull();
    unsubscribe();
    expect(changes).toBe(4);
  });

  it("아무도 꺼내지 않은 요청은 60초 뒤 스스로 지워져 구독자(보정 패널의 섹션 펼침)에 알린다(검토 반영)", () => {
    vi.useFakeTimers();
    try {
      const seen: Array<unknown> = [];
      const unsubscribe = subscribeStudioShadingAssistRequest(() => seen.push(getStudioShadingAssistRequestSnapshot()));
      requestStudioShadingAssistOpen("depth");
      expect(getStudioShadingAssistRequestSnapshot()).not.toBeNull();
      vi.advanceTimersByTime(STUDIO_SHADING_ASSIST_REQUEST_TTL_MS - 1);
      expect(getStudioShadingAssistRequestSnapshot()).not.toBeNull();
      vi.advanceTimersByTime(1);
      expect(getStudioShadingAssistRequestSnapshot()).toBeNull();
      expect(seen.at(-1)).toBeNull();
      unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it("결과마다 알림 문구 키가 있다", () => {
    for (const outcome of ["opened", "no-image", "unsupported", "unhandled"] as const) {
      expect(studioShadingAssistRouteNoticeKey(outcome)).toBe(STUDIO_SHADING_ASSIST_ROUTE_COPY[outcome]);
    }
    expect(isStudioShadingAssistOpenDetail({ geometry: "depth" })).toBe(true);
    expect(isStudioShadingAssistOpenDetail({ geometry: "flat" })).toBe(false);
    expect(isStudioShadingAssistOpenDetail({ mode: "remove" })).toBe(false);
  });
});
