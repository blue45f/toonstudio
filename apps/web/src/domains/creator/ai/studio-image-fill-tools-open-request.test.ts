// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  getStudioImageFillToolRequestSnapshot,
  isStudioImageFillToolOpenDetail,
  requestStudioImageFillToolOpen,
  resolveStudioImageFillToolOpenRequest,
  STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT,
  STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS,
  STUDIO_IMAGE_FILL_TOOL_TARGET_COPY,
  studioImageFillToolRouteNoticeKey,
  takeStudioImageFillToolRequest,
  type StudioImageFillToolOpenInput,
} from "./studio-image-fill-tools-open-request";

import type { El } from "../studio-element-model";

type ImageLayer = Extract<El, { type: "image" }>;

const IMAGE: ImageLayer = { id: "art", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 100, height: 80, rotation: 0 };
const LAYOUT: StudioImageFillToolOpenInput["layout"] = { primary: "layers", image: "quick", document: "canvas" };
const FILL_LAYOUT = { primary: "properties", image: "fill", document: "canvas" };
const input = (overrides: Partial<StudioImageFillToolOpenInput> = {}): StudioImageFillToolOpenInput => ({
  tool: "line-cleanup",
  selected: IMAGE,
  masterEditMode: false,
  groups: [],
  reviewLocked: false,
  collaborationLocked: false,
  readable: true,
  workAssetReason: null,
  drawing: false,
  panelOpen: true,
  layout: LAYOUT,
  ...overrides,
});

afterEach(() => {
  takeStudioImageFillToolRequest("line-cleanup");
  takeStudioImageFillToolRequest("auto-color");
  takeStudioImageFillToolRequest("reference-palette");
});

describe("채우기·선화 탭 도구 열기 요청", () => {
  it("듣는 곳이 없으면 unhandled지만 대기 요청은 남는다", () => {
    expect(requestStudioImageFillToolOpen("line-cleanup", Date.now())).toEqual({ outcome: "unhandled" });
    expect(getStudioImageFillToolRequestSnapshot()?.tool).toBe("line-cleanup");
  });

  it("듣는 곳이 적은 결과·사유를 돌려주고, unsupported면 대기 요청을 지운다", () => {
    let outcome: "unsupported" | "no-image" = "unsupported";
    const listener = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (!isStudioImageFillToolOpenDetail(detail)) return;
      detail.outcome = outcome;
      if (outcome === "unsupported") detail.reason = "팀 에셋";
    };
    window.addEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listener);
    try {
      expect(requestStudioImageFillToolOpen("line-cleanup")).toEqual({ outcome: "unsupported", reason: "팀 에셋" });
      expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
      outcome = "no-image";
      expect(requestStudioImageFillToolOpen("auto-color")).toEqual({ outcome: "no-image" });
      expect(getStudioImageFillToolRequestSnapshot()?.tool).toBe("auto-color");
    } finally {
      window.removeEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listener);
    }
    expect(isStudioImageFillToolOpenDetail({ tool: "depth" })).toBe(false);
    expect(isStudioImageFillToolOpenDetail(null)).toBe(false);
  });

  it("자기 도구의 요청만 한 번 꺼내고, 60초가 지나면 버린다", () => {
    requestStudioImageFillToolOpen("auto-color", 0);
    expect(takeStudioImageFillToolRequest("line-cleanup", 10)).toBe(false);
    expect(getStudioImageFillToolRequestSnapshot()?.tool).toBe("auto-color");
    expect(takeStudioImageFillToolRequest("auto-color", STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS)).toBe(true);
    expect(takeStudioImageFillToolRequest("auto-color", STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS)).toBe(false);
    requestStudioImageFillToolOpen("line-cleanup", 0);
    expect(takeStudioImageFillToolRequest("line-cleanup", STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS + 1)).toBe(false);
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
  });

  it("그림이 아니면 no-image지만 탭은 채우기·선화로 돌려 두고 접힌 패널을 펼친다", () => {
    const text: El = { id: "t", type: "text", text: "대사", x: 0, y: 0, width: 10, fontSize: 12, fill: "#000000", rotation: 0 };
    expect(resolveStudioImageFillToolOpenRequest(input({ selected: null }))).toEqual({ outcome: "no-image", effects: { layout: FILL_LAYOUT } });
    expect(resolveStudioImageFillToolOpenRequest(input({ selected: text, panelOpen: false }))).toEqual({
      outcome: "no-image",
      effects: { layout: FILL_LAYOUT, openRightPanel: true },
    });
  });

  it("쓸 수 없는 그림이면 unsupported(사유 코드)이고 효과가 없다", () => {
    const refused: Array<[Partial<StudioImageFillToolOpenInput>, string]> = [
      [{ masterEditMode: true }, "masterEdit"],
      [{ selected: { ...IMAGE, hidden: true } }, "hidden"],
      [{ groups: [{ id: "g", name: "숨김", hidden: true }], selected: { ...IMAGE, groupId: "g" } }, "hidden"],
      [{ reviewLocked: true }, "reviewLocked"],
      [{ collaborationLocked: true }, "collabLocked"],
      [{ tool: "auto-color", readable: false }, "unreadable"],
      [{ workAssetReason: "팀 에셋 원본이에요" }, "teamAsset"],
    ];
    for (const [overrides, code] of refused) {
      expect(resolveStudioImageFillToolOpenRequest(input(overrides)), code).toEqual({ outcome: "unsupported", code, effects: {} });
      expect(STUDIO_IMAGE_FILL_TOOL_TARGET_COPY[code as keyof typeof STUDIO_IMAGE_FILL_TOOL_TARGET_COPY], code).toBeTruthy();
    }
  });

  it("패널이 실제로 그려지는 조건을 따른다: 팀 에셋은 선화 정리만, 읽기 원본 없음은 자동 채색 힌트만 막는다", () => {
    expect(resolveStudioImageFillToolOpenRequest(input({ tool: "auto-color", workAssetReason: "팀 에셋 원본이에요" })).outcome).toBe("opened");
    expect(resolveStudioImageFillToolOpenRequest(input({ tool: "line-cleanup", readable: false })).outcome).toBe("opened");
  });

  it("열 때는 채우기·선화 탭으로 가고, 그리기 도구면 선택 도구로, 접힌 패널은 펼친다", () => {
    expect(resolveStudioImageFillToolOpenRequest(input())).toEqual({ outcome: "opened", effects: { layout: FILL_LAYOUT } });
    expect(resolveStudioImageFillToolOpenRequest(input({ tool: "auto-color", drawing: true, panelOpen: false }))).toEqual({
      outcome: "opened",
      effects: { layout: FILL_LAYOUT, selectTool: true, openRightPanel: true },
    });
  });

  it("결과마다 알림 문구 키가 있고 열었어요는 도구마다 다르다", () => {
    expect(studioImageFillToolRouteNoticeKey("line-cleanup", "opened")[0]).toBe("studio.aiQueue.fillTool.opened.lineCleanup");
    expect(studioImageFillToolRouteNoticeKey("auto-color", "opened")[0]).toBe("studio.aiQueue.fillTool.opened.autoColor");
    expect(studioImageFillToolRouteNoticeKey("auto-color", "no-image")[0]).toBe("studio.aiQueue.fillTool.noImage");
    expect(studioImageFillToolRouteNoticeKey("line-cleanup", "unsupported")[1]).toContain("{reason}");
    expect(studioImageFillToolRouteNoticeKey("line-cleanup", "unhandled")[0]).toBe("studio.aiQueue.fillTool.unhandled");
  });
});

describe("참조 팔레트 채색 진입", () => {
  it("선택 이미지의 빠른 수정 탭을 열고 그리기 도구를 해제한다", () => {
    expect(resolveStudioImageFillToolOpenRequest(input({ tool: "reference-palette", drawing: true, panelOpen: false }))).toEqual({
      outcome: "opened",
      effects: { layout: { ...LAYOUT, primary: "properties", image: "quick" }, selectTool: true, openRightPanel: true },
    });
    expect(studioImageFillToolRouteNoticeKey("reference-palette", "opened")[0]).toBe("studio.aiQueue.fillTool.opened.referencePalette");
  });

  it("원본을 읽지 못하거나 팀 원본이면 없는 패널을 열었다고 보고하지 않는다", () => {
    expect(resolveStudioImageFillToolOpenRequest(input({ tool: "reference-palette", readable: false }))).toEqual({
      outcome: "unsupported", code: "unreadable", effects: {},
    });
    expect(resolveStudioImageFillToolOpenRequest(input({ tool: "reference-palette", workAssetReason: "팀 원본" }))).toEqual({
      outcome: "unsupported", code: "teamAsset", effects: {},
    });
  });

  it("늦게 마운트된 참조 팔레트만 자기 요청을 소비한다", () => {
    expect(isStudioImageFillToolOpenDetail({ tool: "reference-palette" })).toBe(true);
    requestStudioImageFillToolOpen("reference-palette");
    expect(takeStudioImageFillToolRequest("auto-color")).toBe(false);
    expect(takeStudioImageFillToolRequest("line-cleanup")).toBe(false);
    expect(takeStudioImageFillToolRequest("reference-palette")).toBe(true);
    expect(takeStudioImageFillToolRequest("reference-palette")).toBe(false);
  });

  it("이미지를 고르기 전에도 참조 팔레트가 있는 탭을 미리 준비한다", () => {
    expect(resolveStudioImageFillToolOpenRequest(input({ tool: "reference-palette", selected: null }))).toEqual({
      outcome: "no-image", effects: { layout: { ...LAYOUT, primary: "properties", image: "quick" } },
    });
  });
});
