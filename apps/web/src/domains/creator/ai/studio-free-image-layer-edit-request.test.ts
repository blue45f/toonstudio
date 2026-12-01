// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  getStudioFreeLayerEditRequestSnapshot,
  isStudioFreeLayerEditOpenDetail,
  requestStudioFreeLayerEdit,
  resolveStudioFreeLayerEditOpenRequest,
  STUDIO_FREE_LAYER_EDIT_OPEN_EVENT,
  STUDIO_FREE_LAYER_EDIT_REQUEST_TTL_MS,
  studioFreeLayerEditRouteNoticeKey,
  subscribeStudioFreeLayerEditRequest,
  takeStudioFreeLayerEditRequest,
  type StudioFreeLayerEditOpenInput,
} from "./studio-free-image-layer-edit-request";

import type { El } from "../studio-element-model";

type ImageLayer = Extract<El, { type: "image" }>;

const IMAGE: ImageLayer = { id: "art", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 100, height: 80, rotation: 0 };
const LAYOUT: StudioFreeLayerEditOpenInput["layout"] = { primary: "layers", image: "fill", document: "canvas" };
const input = (overrides: Partial<StudioFreeLayerEditOpenInput> = {}): StudioFreeLayerEditOpenInput => ({
  selected: IMAGE,
  masterEditMode: false,
  groups: [],
  reviewLocked: false,
  collaborationLocked: false,
  workAssetReason: null,
  drawing: false,
  panelOpen: true,
  layout: LAYOUT,
  ...overrides,
});

afterEach(() => {
  takeStudioFreeLayerEditRequest();
});

describe("그림 레이어 AI 편집 열기 요청", () => {
  it("듣는 곳이 없으면 unhandled지만 대기 요청은 남는다", () => {
    expect(requestStudioFreeLayerEdit("fill", 1_000)).toEqual({ outcome: "unhandled" });
    expect(getStudioFreeLayerEditRequestSnapshot()).toEqual({ mode: "fill", at: 1_000 });
  });

  it("듣는 곳이 detail에 적은 결과와 사유를 그 자리에서 돌려주고, unsupported면 대기 요청을 지운다", () => {
    let outcome: "unsupported" | "no-image" = "unsupported";
    const listener = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (!isStudioFreeLayerEditOpenDetail(detail)) return;
      detail.outcome = outcome;
      if (outcome === "unsupported") detail.reason = "팀 소재";
    };
    window.addEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, listener);
    try {
      expect(requestStudioFreeLayerEdit("expand")).toEqual({ outcome: "unsupported", reason: "팀 소재" });
      // 나중에 잠금을 풀어도 묻지 않고 열리지 않게 남기지 않는다.
      expect(getStudioFreeLayerEditRequestSnapshot()).toBeNull();
      outcome = "no-image";
      expect(requestStudioFreeLayerEdit("fill", 5)).toEqual({ outcome: "no-image" });
      expect(getStudioFreeLayerEditRequestSnapshot()).toEqual({ mode: "fill", at: 5 });
    } finally {
      window.removeEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, listener);
    }
    expect(isStudioFreeLayerEditOpenDetail({ mode: "paint" })).toBe(false);
    expect(isStudioFreeLayerEditOpenDetail(null)).toBe(false);
  });

  it("대기 요청은 한 번만 꺼내고, 60초가 지나면 버린다", () => {
    const seen: Array<string | null> = [];
    const unsubscribe = subscribeStudioFreeLayerEditRequest(() => seen.push(getStudioFreeLayerEditRequestSnapshot()?.mode ?? null));
    requestStudioFreeLayerEdit("remove", 0);
    expect(takeStudioFreeLayerEditRequest(STUDIO_FREE_LAYER_EDIT_REQUEST_TTL_MS)).toBe("remove");
    expect(takeStudioFreeLayerEditRequest(STUDIO_FREE_LAYER_EDIT_REQUEST_TTL_MS)).toBeNull();
    requestStudioFreeLayerEdit("fill", 0);
    expect(takeStudioFreeLayerEditRequest(STUDIO_FREE_LAYER_EDIT_REQUEST_TTL_MS + 1)).toBeNull();
    expect(getStudioFreeLayerEditRequestSnapshot()).toBeNull();
    unsubscribe();
    expect(seen).toEqual(["remove", null, "fill", null]);
  });

  it("그림이 아니면 no-image, 실행 버튼이 막히는 그림이면 unsupported(사유 코드)다", () => {
    const text: El = { id: "t", type: "text", text: "대사", x: 0, y: 0, width: 10, fontSize: 12, fill: "#000000", rotation: 0 };
    expect(resolveStudioFreeLayerEditOpenRequest(input({ selected: null }))).toEqual({ outcome: "no-image", effects: {} });
    expect(resolveStudioFreeLayerEditOpenRequest(input({ selected: text }))).toEqual({ outcome: "no-image", effects: {} });
    expect(resolveStudioFreeLayerEditOpenRequest(input({ masterEditMode: true }))).toEqual({ outcome: "unsupported", code: "masterEdit", effects: {} });
    expect(resolveStudioFreeLayerEditOpenRequest(input({ workAssetReason: "팀 소재예요" }))).toMatchObject({ outcome: "unsupported", code: "teamAsset" });
    expect(resolveStudioFreeLayerEditOpenRequest(input({ selected: { ...IMAGE, src: "bg3d-lt-artifact:b/line" } })))
      .toMatchObject({ outcome: "unsupported", code: "linked3d" });
    // 실행 버튼이 거절하는 사유(숨김·잠금·검토/공동 작업 잠금·움직이는 그림·획 기록)에는 "열었어요"라고 답하지 않는다.
    const refused: Array<[Partial<StudioFreeLayerEditOpenInput>, string]> = [
      [{ selected: { ...IMAGE, hidden: true } }, "hidden"],
      [{ selected: { ...IMAGE, locked: true } }, "locked"],
      [{ groups: [{ id: "g", name: "잠금", locked: true }], selected: { ...IMAGE, groupId: "g" } }, "locked"],
      [{ reviewLocked: true }, "reviewLocked"],
      [{ collaborationLocked: true }, "collabLocked"],
      [{ selected: { ...IMAGE, src: "data:image/gif;base64,R0lGODlh" } }, "animated"],
      [{ selected: { ...IMAGE, adjustmentLayer: { version: 1, scope: "composite-below" } } }, "adjustment"],
      [{ selected: { ...IMAGE, livingInkReceipt: { version: 1 } as unknown as ImageLayer["livingInkReceipt"] } }, "livingInk"],
    ];
    for (const [overrides, code] of refused) {
      expect(resolveStudioFreeLayerEditOpenRequest(input(overrides)), code).toEqual({ outcome: "unsupported", code, effects: {} });
    }
  });

  it("열 때는 빠른 수정 탭으로 가고, 그리기 도구면 선택 도구로, 접힌 패널은 펼친다", () => {
    expect(resolveStudioFreeLayerEditOpenRequest(input())).toEqual({
      outcome: "opened",
      effects: { layout: { primary: "properties", image: "quick", document: "canvas" } },
    });
    expect(resolveStudioFreeLayerEditOpenRequest(input({ drawing: true, panelOpen: false })).effects)
      .toMatchObject({ selectTool: true, openRightPanel: true });
    // 백업 때문에만 막히는 클리핑과 넓히기에서만 막히는 마스크는 대화 상자에서 풀 수 있어 연다.
    expect(resolveStudioFreeLayerEditOpenRequest(input({ selected: { ...IMAGE, clipBelow: true } })).outcome).toBe("opened");
    expect(resolveStudioFreeLayerEditOpenRequest(input({ selected: { ...IMAGE, maskSrc: "data:image/png;base64,AAAA" } })).outcome).toBe("opened");
  });

  it("결과마다 알림 문구 키가 있다", () => {
    expect(studioFreeLayerEditRouteNoticeKey("opened")[0]).toBe("studio.freeImageLayerEdit.route.opened");
    expect(studioFreeLayerEditRouteNoticeKey("no-image")[0]).toBe("studio.freeImageLayerEdit.route.noImage");
    expect(studioFreeLayerEditRouteNoticeKey("unsupported")[1]).toContain("{reason}");
    expect(studioFreeLayerEditRouteNoticeKey("unhandled")[0]).toBe("studio.freeImageLayerEdit.route.unhandled");
  });
});
