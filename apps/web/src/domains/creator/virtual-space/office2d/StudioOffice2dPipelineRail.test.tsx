// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import { StudioOffice2dPipelineRail } from "./StudioOffice2dPipelineRail";
import { toonHqPipelineRooms } from "./hq/toon-hq-blueprint";

afterEach(cleanup);

function renderRail(overrides: Partial<Parameters<typeof StudioOffice2dPipelineRail>[0]> = {}) {
  const requestMove = vi.fn();
  const focusWorld = vi.fn();
  const bridge = { requestMove, focusWorld } as unknown as StudioVirtualSpaceEngineBridge;
  render(<StudioOffice2dPipelineRail currentRoomId={null} bridge={bridge} {...overrides} />);
  return { requestMove, focusWorld };
}

describe("StudioOffice2dPipelineRail", () => {
  it("공정 일곱 단계의 접근성 이름이 가시 텍스트(번호·약칭)와 방 이름 받침에 맞는 조사(으로/로)를 함께 포함한다", () => {
    renderRail();
    fireEvent.click(screen.getByRole("button", { name: "공정 보기" }));
    const expected: Readonly<Record<string, string>> = {
      "1 콘티 · 1단계 시나리오·콘티 · 콘티·시나리오 룸으로 이동": "hq-story-room",
      "2 작화 · 2단계 스케치·선화 · 작화 오픈 데스크로 이동": "hq-ink-bay",
      "3 채색 · 3단계 채색 · 채색 랩으로 이동": "hq-color-lab",
      "4 배경 · 4단계 배경·3D · 배경·3D 랩으로 이동": "hq-bg3d-lab",
      "5 식자 · 5단계 식자 · 식자·편집 데스크로 이동": "hq-lettering-desk",
      "6 검수 · 6단계 PD 검수 · PD 리뷰룸으로 이동": "hq-review-room",
      "7 연재 · 7단계 연재 업로드 · 연재 데스크로 이동": "hq-publish-desk",
    };
    for (const name of Object.keys(expected)) {
      const button = screen.getByRole("button", { name });
      expect(button, name).toBeTruthy();
      expect(name).toContain(button.textContent?.trim() ?? "");
    }
    // 방 목록이 바뀌면 이 표도 함께 갱신해야 하므로 개수를 고정한다.
    expect(toonHqPipelineRooms().map((room) => room.id).sort()).toEqual(Object.values(expected).sort());
    // 예전 오타("룸로", "랩로")가 남지 않는다.
    expect(screen.queryByRole("button", { name: /룸로 이동|랩로 이동/u })).toBeNull();
  });

  it("공정 버튼을 누르면 그 방 시작 지점으로 이동을 요청하고 월드에 초점을 돌려준다", () => {
    const { requestMove, focusWorld } = renderRail({ currentRoomId: "hq-ink-bay" });
    fireEvent.click(screen.getByRole("button", { name: "공정 보기" }));
    fireEvent.click(screen.getByRole("button", { name: "3 채색 · 3단계 채색 · 채색 랩으로 이동" }));
    const room = toonHqPipelineRooms().find((candidate) => candidate.id === "hq-color-lab");
    expect(requestMove).toHaveBeenCalledExactlyOnceWith(room?.spawn);
    expect(focusWorld).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "2 작화 · 2단계 스케치·선화 · 작화 오픈 데스크로 이동" }).getAttribute("aria-current")).toBe("location");
  });

  it("우측 도구 버튼 4종(협업창·내 자리·평면도·공간음)의 접근성 이름이 가시 텍스트를 포함한다", () => {
    renderRail({
      onOpenWorkstation: vi.fn(),
      onMyDeskAction: vi.fn(),
      onToggleSchematic: vi.fn(),
      onToggleSound: vi.fn(),
    });
    fireEvent.click(screen.getByRole("button", { name: "공정 보기" }));
    for (const testId of [
      "office2d-open-workstation-modal-btn",
      "office2d-my-desk-btn",
      "office2d-toggle-schematic-btn",
      "office2d-toggle-sound-btn",
    ]) {
      const button = screen.getByTestId(testId);
      const visible = button.textContent?.trim() ?? "";
      const ariaLabel = button.getAttribute("aria-label") ?? "";
      expect(ariaLabel, testId).toContain(visible);
    }
    expect(screen.queryByTestId("office2d-toggle-pro-hud-btn")).toBeNull();
    expect(screen.queryByText("실무 2D")).toBeNull();
  });

  it("기본은 접힌 상태로 지금 공정과 내 자리만 보이고, 펼치면 일곱 단계가 나온다", () => {
    const { requestMove } = renderRail({ currentRoomId: "hq-color-lab", onMyDeskAction: vi.fn() });
    expect(screen.queryByRole("button", { name: /1 콘티 · 1단계/u })).toBeNull();
    expect(screen.getByRole("button", { name: "공정 보기" })).toBeTruthy();
    expect(screen.getByTestId("office2d-my-desk-btn")).toBeTruthy();
    expect(screen.getByText("지금 3 채색")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "공정 보기" }));
    expect(screen.getByRole("button", { name: "1 콘티 · 1단계 시나리오·콘티 · 콘티·시나리오 룸으로 이동" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "접기" }));
    expect(screen.queryByRole("button", { name: /1 콘티 · 1단계/u })).toBeNull();
    expect(screen.getByRole("button", { name: "공정 보기" })).toBeTruthy();
    expect(requestMove).not.toHaveBeenCalled();
  });
});

describe("StudioOffice2dPipelineRail peer counts and quick studio entry", () => {
  it("shows collapsed active peer badge, triggers 1-click studio modal, and renders per-room peer counts when expanded", () => {
    let opened = 0;
    const onOpenWorkstation = () => {
      opened += 1;
    };
    const bridgeStub = {
      requestMove: () => undefined,
      focusWorld: () => undefined,
    } as unknown as Parameters<typeof StudioOffice2dPipelineRail>[0]["bridge"];
    render(
      <StudioOffice2dPipelineRail
        currentRoomId="hq-ink-bay"
        bridge={bridgeStub}
        roomPeerCounts={{ "hq-ink-bay": 2, "hq-color-lab": 1 }}
        onOpenWorkstation={onOpenWorkstation}
      />,
    );
    expect(screen.getByTestId("pipeline-collapsed-peer-total").textContent).toContain("3");
    fireEvent.click(screen.getByTestId("office2d-open-workstation-modal-btn"));
    expect(opened).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: /공정 보기|Show pipeline/i }));
    expect(screen.getByTestId("pipeline-peer-count-hq-ink-bay").textContent).toBe("2");
    expect(screen.getByTestId("pipeline-peer-count-hq-color-lab").textContent).toBe("1");
  });
});
