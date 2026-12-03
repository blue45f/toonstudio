// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { StudioVirtualSpaceIllustratedStageHud } from "./StudioVirtualSpaceIllustratedStageHud";
import { readStudioSpaceTheme, writeStudioSpaceTheme } from "./studio-virtual-space-theme";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

describe("StudioVirtualSpaceIllustratedStageHud", () => {
  it("캐스트·보행·감정 변경은 사무실 테마를 보존하고 테마를 직접 고를 때만 공간에 적용한다", () => {
    const events: string[] = [];
    function onTheme(event: Event) {
      events.push((event as CustomEvent<string>).detail);
    }
    writeStudioSpaceTheme("neon-night");
    window.addEventListener("toonspectrum:space-theme-change", onTheme);
    try {
      // 입장 로비의 일러스트 쇼케이스는 로비에서 그림을 걷으며 지웠다. 무대 HUD에서 같은 계약(테마만 공간에 적용)을 지킨다.
      render(<StudioVirtualSpaceIllustratedStageHud />);
      for (const action of ["main-stage-cycle-persona-btn", "main-stage-cycle-walk-btn", "main-stage-cycle-emote-btn"]) {
        fireEvent.click(screen.getByTestId(action));
        expect(readStudioSpaceTheme()).toBe("neon-night");
      }
      expect(events).toEqual([]);
      fireEvent.click(screen.getByTestId("main-stage-cycle-theme-btn"));
      expect(events).toHaveLength(1);
      expect(readStudioSpaceTheme()).toBe(events[0]);
    } finally {
      window.removeEventListener("toonspectrum:space-theme-change", onTheme);
    }
  });

  it("메인 스테이지 HUD에서 테마·보행 방향을 순환하고 원클릭으로 스마트 AI 2.5D 스튜디오 & 실무 워크벤치 오버레이를 연다", () => {
    const { container } = render(<StudioVirtualSpaceIllustratedStageHud />);

    expect(screen.getByTestId("main-stage-illustrated-hud")).toBeTruthy();
    expect(container.textContent).not.toMatch(/나노\s*바나나|Nano\s*Banana/iu);

    fireEvent.click(screen.getByTestId("main-stage-cycle-theme-btn"));
    fireEvent.click(screen.getByTestId("main-stage-cycle-walk-btn"));

    fireEvent.click(
      screen.getByTestId("main-stage-open-illustrated-workbench-btn"),
    );
    expect(
      screen.getByTestId("main-stage-illustrated-workbench-drawer"),
    ).toBeTruthy();
    expect(
      screen.getByTestId("virtual-office-nextgen-engine-panel"),
    ).toBeTruthy();
    expect(
      screen.getByTestId("studio-virtual-office-spatial-canvas-hud"),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByTestId("main-stage-close-illustrated-workbench-btn"),
    );
    expect(
      screen.queryByTestId("main-stage-illustrated-workbench-drawer"),
    ).toBeNull();
  });
});
