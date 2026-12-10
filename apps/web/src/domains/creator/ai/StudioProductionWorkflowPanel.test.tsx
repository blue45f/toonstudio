// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isStudioShadingAssistOpenDetail, STUDIO_SHADING_ASSIST_OPEN_EVENT, takeStudioShadingAssistRequest } from "../shading/studio-shading-assist-open-request";

import { isStudioImageFillToolOpenDetail, STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, takeStudioImageFillToolRequest } from "./studio-image-fill-tools-open-request";
import { takeStudioFreeLayerEditRequest } from "./studio-free-image-layer-edit-request";
import { StudioProductionWorkflowPanel, type StudioProductionWorkflowPanelProps } from "./StudioProductionWorkflowPanel";

function props(overrides: Partial<StudioProductionWorkflowPanelProps> = {}): StudioProductionWorkflowPanelProps {
  return {
    planningDisabled: false, hasSelectedImage: true,
    onOpenScenario: vi.fn(), onOpenComposition: vi.fn(), onOpenPose: vi.fn(),
    onOpenLayerEdit: vi.fn(), onOpenShadingDepth: vi.fn(), onOpenImageInspector: vi.fn(), onLeavePopover: vi.fn(), onAnnounce: vi.fn(),
    ...overrides,
  };
}

function step(name: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(name + "$") }));
}

afterEach(() => {
  cleanup();
  takeStudioImageFillToolRequest("line-cleanup");
  takeStudioImageFillToolRequest("auto-color");
  takeStudioImageFillToolRequest("reference-palette");
  takeStudioShadingAssistRequest();
  takeStudioFreeLayerEditRequest();
});

describe("제작 단계와 실제 도구 연결", () => {
  it("단계 선택만으로 원고를 바꾸거나 생성 요청을 보내지 않는다", () => {
    const handlers = props();
    render(<StudioProductionWorkflowPanel {...handlers} />);
    for (const label of ["기획", "콘티", "선화", "채색", "효과"]) step(label);
    expect(handlers.onOpenScenario).not.toHaveBeenCalled();
    expect(handlers.onOpenComposition).not.toHaveBeenCalled();
    expect(handlers.onOpenShadingDepth).not.toHaveBeenCalled();
    expect(handlers.onAnnounce).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /효과$/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("기획·콘티·포즈는 기존 편집기의 콜백으로 이어진다", () => {
    const handlers = props();
    render(<StudioProductionWorkflowPanel {...handlers} />);
    fireEvent.click(screen.getByRole("button", { name: "스토리·각색 열기" }));
    step("콘티");
    fireEvent.click(screen.getByRole("button", { name: "컷 구성 열기" }));
    fireEvent.click(screen.getByRole("button", { name: "3D 포즈·카메라 열기" }));
    expect(handlers.onOpenScenario).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenComposition).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenPose).toHaveBeenCalledTimes(1);
  });

  it("마스터 편집에서는 기획·콘티 문서 전환을 실행하지 않는다", () => {
    const handlers = props({ planningDisabled: true });
    render(<StudioProductionWorkflowPanel {...handlers} />);
    fireEvent.click(screen.getByRole("button", { name: "스토리·각색 열기" }));
    expect(handlers.onOpenScenario).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("마스터 편집");
    step("콘티");
    expect(screen.getByRole("button", { name: "컷 구성 열기" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "3D 포즈·카메라 열기" }).hasAttribute("disabled")).toBe(true);
  });

  it("선화·힌트 채색·참조 채색은 각 도구 요청을 보내고 열린 경우에만 팝오버를 닫는다", () => {
    const handlers = props();
    const requests: string[] = [];
    const listener = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      if (!isStudioImageFillToolOpenDetail(detail)) return;
      requests.push(detail.tool);
      detail.outcome = "opened";
    };
    window.addEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listener);
    try {
      render(<StudioProductionWorkflowPanel {...handlers} />);
      step("선화");
      fireEvent.click(screen.getByRole("button", { name: "선화 정리 열기" }));
      step("채색");
      fireEvent.click(screen.getByRole("button", { name: "색상 힌트로 채우기" }));
      fireEvent.click(screen.getByRole("button", { name: "참조 팔레트로 채색" }));
      expect(requests).toEqual(["line-cleanup", "auto-color", "reference-palette"]);
      expect(handlers.onLeavePopover).toHaveBeenCalledTimes(3);
      expect(handlers.onAnnounce).toHaveBeenLastCalledWith("선택한 그림 레이어의 참조 색상 채색을 열었어요.");
    } finally {
      window.removeEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listener);
    }
  });

  it("속성 패널이 닫혀 있으면 호스트 진입을 열고 늦게 마운트할 요청을 남긴다", () => {
    const handlers = props();
    render(<StudioProductionWorkflowPanel {...handlers} />);
    step("채색");
    fireEvent.click(screen.getByRole("button", { name: "참조 팔레트로 채색" }));
    expect(handlers.onOpenImageInspector).toHaveBeenCalledWith("quick");
    expect(handlers.onLeavePopover).toHaveBeenCalledTimes(1);
    expect(handlers.onAnnounce).toHaveBeenCalledWith("그림 도구 패널을 여는 중이에요.");
    step("효과");
    fireEvent.click(screen.getByRole("button", { name: "광원·노멀맵 편집" }));
    expect(handlers.onOpenImageInspector).toHaveBeenCalledTimes(2);
    expect(handlers.onLeavePopover).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "AI로 조명 보정" }));
    expect(handlers.onOpenImageInspector).toHaveBeenCalledTimes(3);
    expect(handlers.onOpenImageInspector).toHaveBeenLastCalledWith("quick");
    expect(handlers.onLeavePopover).toHaveBeenCalledTimes(3);
    expect(takeStudioFreeLayerEditRequest()).toBe("relight");
  });

  it("그림이 없으면 지연 패널을 열지 않고 현재 단계 안에 선택 안내를 유지한다", () => {
    const handlers = props({ hasSelectedImage: false });
    render(<StudioProductionWorkflowPanel {...handlers} />);
    step("채색");
    fireEvent.click(screen.getByRole("button", { name: "참조 팔레트로 채색" }));
    expect(screen.getByRole("status").textContent).toContain("캔버스에서 그림 레이어를 먼저 골라 주세요");
    expect(handlers.onOpenImageInspector).not.toHaveBeenCalled();
    expect(handlers.onLeavePopover).not.toHaveBeenCalled();
    step("효과");
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "광원·노멀맵 편집" }));
    expect(screen.getByRole("status").textContent).toContain("그림 레이어");
    fireEvent.click(screen.getByRole("button", { name: "AI로 조명 보정" }));
    expect(screen.getByRole("status").textContent).toContain("그림 레이어");
    expect(handlers.onOpenImageInspector).not.toHaveBeenCalled();
    expect(handlers.onLeavePopover).not.toHaveBeenCalled();
    expect(takeStudioImageFillToolRequest("reference-palette")).toBeFalsy();
    expect(takeStudioShadingAssistRequest()).toBeFalsy();
    expect(takeStudioFreeLayerEditRequest()).toBeFalsy();
  });

  it("읽을 수 없는 참조 채색 대상은 사유를 알리고 현재 메뉴를 유지한다", () => {
    const handlers = props();
    const listener = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      if (!isStudioImageFillToolOpenDetail(detail)) return;
      detail.outcome = "unsupported";
      detail.reason = "그림을 읽는 중이에요.";
    };
    window.addEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listener);
    try {
      render(<StudioProductionWorkflowPanel {...handlers} />);
      step("채색");
      fireEvent.click(screen.getByRole("button", { name: "참조 팔레트로 채색" }));
      expect(handlers.onLeavePopover).not.toHaveBeenCalled();
      expect(handlers.onOpenImageInspector).not.toHaveBeenCalled();
      expect(handlers.onAnnounce).toHaveBeenCalledWith(expect.stringContaining("그림을 읽는 중"));
    } finally {
      window.removeEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listener);
    }
  });

  it("노멀맵 조명과 깊이 명암을 다른 도구로 열며 자동 추론은 하지 않는다", () => {
    const handlers = props();
    const requests: string[] = [];
    const listener = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      if (!isStudioShadingAssistOpenDetail(detail)) return;
      requests.push(detail.geometry ?? "default");
      detail.outcome = "opened";
    };
    window.addEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, listener);
    try {
      render(<StudioProductionWorkflowPanel {...handlers} />);
      step("효과");
      fireEvent.click(screen.getByRole("button", { name: "광원·노멀맵 편집" }));
      fireEvent.click(screen.getByRole("button", { name: "입체 명암 만들기" }));
      fireEvent.click(screen.getByRole("button", { name: "영역 지우기·보완" }));
      expect(requests).toEqual(["normal-map"]);
      expect(handlers.onOpenShadingDepth).toHaveBeenCalledTimes(1);
      expect(handlers.onOpenLayerEdit).toHaveBeenCalledTimes(1);
      expect(handlers.onLeavePopover).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, listener);
    }
  });
});
