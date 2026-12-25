// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioVirtualDecorationPreset } from "./studio-virtual-space-customization";
import { StudioVirtualSpaceTownProgramPanel } from "./StudioVirtualSpaceTownProgramPanel";
import { DEFAULT_STUDIO_WORLD_MANIFEST } from "./studio-virtual-space-world-manifest";
import type { StudioVirtualOperationsSnapshot } from "./use-studio-virtual-space-operations";
import { studioVirtualPlaceWorldManifest } from "./studio-virtual-space-place-world";
import { STUDIO_TOWN_DESK_PODS } from "./studio-virtual-space-town-program";

afterEach(cleanup);

const operations: StudioVirtualOperationsSnapshot = {
  phase: "ready",
  project: null,
  inbox: [],
  calendar: [],
  error: null,
};

function props() {
  return {
    operations,
    manifest: DEFAULT_STUDIO_WORLD_MANIFEST,
    decorations: studioVirtualDecorationPreset("minimal"),
    onDecorations: vi.fn(),
    onMoveToRoom: vi.fn(),
    onOpenPeople: vi.fn(),
    onOpenAnnotation: vi.fn(),
    onOpenSessions: vi.fn(),
  };
}

function clickFirstButton(name: string) {
  const button = screen.getAllByRole("button", { name }).at(0);
  if (!button) throw new Error(`버튼을 찾지 못했습니다: ${name}`);
  fireEvent.click(button);
}

describe("StudioVirtualSpaceTownProgramPanel", () => {
  it("팀 자리 이동 시 방 이름만이 아닌 실제 자리 좌표와 식별자를 전달하고 비업무 미니게임·보상·가짜 방송 탭을 노출하지 않는다", () => {
    const value = { ...props(), onMoveToDesk: vi.fn() };
    render(<StudioVirtualSpaceTownProgramPanel {...value} />);
    expect(screen.queryByRole("tab", { name: "활동" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "보상" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "이벤트" })).toBeNull();
    expect(screen.getByRole("tab", { name: "팀 자리", selected: true })).toBeTruthy();
    expect(screen.getByText("스토리 작가 · 편집 담당 · 프로듀서")).toBeTruthy();
    expect(screen.getByText("작화 작가 · 배경·3D · 채색·보정")).toBeTruthy();
    expect(screen.queryByText("writer · editor · producer")).toBeNull();
    for (const pod of STUDIO_TOWN_DESK_PODS) {
      fireEvent.click(screen.getByRole("button", { name: `${pod.labelKo} 팀 자리로 이동` }));
      expect(value.onMoveToDesk).toHaveBeenLastCalledWith(pod);
    }
    expect(value.onMoveToRoom).not.toHaveBeenCalled();
    expect(value.onOpenSessions).not.toHaveBeenCalled();
  });

  it("개인 공간에서는 팀 자리·모바일 탭을 숨기고 작업 동선과 공간 배치만 깔끔하게 유지한다", () => {
    const value = props();
    render(<StudioVirtualSpaceTownProgramPanel {...value} personal />);
    expect(screen.queryByRole("tab", { name: "팀 자리" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "모바일" })).toBeNull();
    expect(screen.getByRole("tab", { name: "작업 동선", selected: true })).toBeTruthy();
    expect(screen.getByText("제작 지구 탐방")).toBeTruthy();
    expect(screen.getByText("내 공간 꾸미기")).toBeTruthy();
    clickFirstButton("목적지까지 안내");
    expect(value.onMoveToRoom).toHaveBeenCalledWith("live");
    fireEvent.click(screen.getByRole("tab", { name: "공간 배치" }));
    clickFirstButton("공간 배치 적용");
    expect(value.onDecorations).toHaveBeenCalledOnce();
    expect(value.onOpenPeople).not.toHaveBeenCalled();
    expect(value.onOpenAnnotation).not.toHaveBeenCalled();
    expect(value.onOpenSessions).not.toHaveBeenCalled();
  });

  it("프로젝트 팀 자리 탭에서 협업 세션·주석 보드·팀원 목록을 즉시 연다", () => {
    const value = props();
    render(<StudioVirtualSpaceTownProgramPanel {...value} />);
    fireEvent.click(screen.getByRole("button", { name: "세션 열기" }));
    fireEvent.click(screen.getByRole("button", { name: "주석 보드 열기" }));
    fireEvent.click(screen.getByRole("button", { name: "팀원 목록" }));
    expect(value.onOpenSessions).toHaveBeenCalledOnce();
    expect(value.onOpenAnnotation).toHaveBeenCalledOnce();
    expect(value.onOpenPeople).toHaveBeenCalledOnce();
  });

  it("선택 중인 프로젝트 전용 탭이 사라지면 개인 공간의 작업 동선 탭으로 안전하게 돌아간다", () => {
    const value = props();
    const view = render(<StudioVirtualSpaceTownProgramPanel {...value} />);
    fireEvent.click(screen.getByRole("tab", { name: "모바일" }));
    expect(screen.getByText("모바일 연계 안내")).toBeTruthy();
    view.rerender(<StudioVirtualSpaceTownProgramPanel {...value} personal />);
    expect(screen.getByRole("tab", { name: "작업 동선", selected: true })).toBeTruthy();
    expect(screen.getByText("내 공간 꾸미기")).toBeTruthy();
    expect(screen.queryByText("모바일 연계 안내")).toBeNull();
  });

  it("독립 장소의 공간 배치 적용 결과를 알리고 한도 부족 시 기존 배치를 유지한다", () => {
    const value = { ...props(), manifest: studioVirtualPlaceWorldManifest("personal-atelier", true) };
    const view = render(<StudioVirtualSpaceTownProgramPanel {...value} selfPoint={{ x: 480, y: 540 }} />);
    fireEvent.click(screen.getByRole("tab", { name: "공간 배치" }));
    clickFirstButton("공간 배치 적용");
    expect(value.onDecorations).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toContain("가구 4개를 배치했어요");
    value.onDecorations.mockClear();
    const decorations = { ...value.decorations, placements: Array.from({ length: 34 }, (_, index) => ({
      id: `rug-${index}`, type: "rug" as const, x: 100, y: 100, rotation: 0 as const, scale: 1,
    })) };
    view.rerender(<StudioVirtualSpaceTownProgramPanel {...value} decorations={decorations} />);
    clickFirstButton("공간 배치 적용");
    expect(value.onDecorations).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("빈 자리 4개가 필요해요");
  });
});
