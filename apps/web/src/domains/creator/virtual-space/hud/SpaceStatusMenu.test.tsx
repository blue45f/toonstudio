// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SpaceStatusMenu } from "./SpaceStatusMenu";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("SpaceStatusMenu", () => {
  it("실제 동작하는 6종 상태·자동 해제·긴급도·캐릭터 편집만 제공하고 가짜 경쟁사 토글을 노출하지 않는다", () => {
    const onStatus = vi.fn();
    const onStatusExpiry = vi.fn();
    const onStatusUrgency = vi.fn();
    const onEditCharacter = vi.fn();

    render(
      <SpaceStatusMenu
        status="focused"
        onStatus={onStatus}
        onEditCharacter={onEditCharacter}
        statusExpiryMinutes={null}
        onStatusExpiry={onStatusExpiry}
        onStatusUrgency={onStatusUrgency}
      />,
    );

    const statusGroup = screen.getByRole("radiogroup", { name: "내 상태" });
    expect(within(statusGroup).getAllByRole("radio")).toHaveLength(6);

    fireEvent.click(within(screen.getByRole("radiogroup", { name: "상태 자동 해제" })).getByRole("radio", { name: "30분 뒤 해제" }));
    expect(onStatusExpiry).toHaveBeenCalledExactlyOnceWith(30);

    fireEvent.click(within(screen.getByRole("radiogroup", { name: "상태 긴급도" })).getByRole("radio", { name: /긴급 · 마감/u }));
    expect(onStatusUrgency).toHaveBeenCalledExactlyOnceWith("urgent");

    fireEvent.click(screen.getByRole("button", { name: "캐릭터·이름 바꾸기" }));
    expect(onEditCharacter).toHaveBeenCalledOnce();

    expect(screen.queryByRole("radiogroup", { name: "동행 펫" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "근접 버블 효과음" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "상태 모자" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "실행 중인 창작 툴" })).toBeNull();
    expect(screen.queryByText(/Krisp/iu)).toBeNull();
    expect(screen.queryByText(/Whereby/iu)).toBeNull();
    expect(screen.queryByText(/클립스튜디오|포토샵|블렌더/u)).toBeNull();
  });

  it("팀 공간에서는 근접 음성 범위와 따라가기 요청 거절을 표시하고 개인 공간(personal)에서는 숨긴다", () => {
    const onProximityRange = vi.fn();
    const onProximityPreferences = vi.fn();

    const { rerender } = render(
      <SpaceStatusMenu
        status="available"
        personal={false}
        onStatus={vi.fn()}
        onEditCharacter={vi.fn()}
        proximityRange="standard"
        onProximityRange={onProximityRange}
        onProximityPreferences={onProximityPreferences}
      />,
    );

    const rangeGroup = screen.getByRole("radiogroup", { name: "근접 음성 범위" });
    fireEvent.click(within(rangeGroup).getByRole("radio", { name: /좁게 · 조용히/u }));
    expect(onProximityRange).toHaveBeenCalledWith(expect.objectContaining({ id: "quiet" }), true);

    const refuseBtn = screen.getByRole("button", { name: "따라가기 요청 자동 거절" });
    fireEvent.click(refuseBtn);
    expect(onProximityPreferences).toHaveBeenCalledWith({ ignoreFollowRequests: true });

    rerender(
      <SpaceStatusMenu
        status="available"
        personal
        onStatus={vi.fn()}
        onEditCharacter={vi.fn()}
        proximityRange="standard"
        onProximityRange={onProximityRange}
        onProximityPreferences={onProximityPreferences}
      />,
    );

    expect(screen.queryByRole("radiogroup", { name: "근접 음성 범위" })).toBeNull();
    expect(screen.queryByRole("button", { name: "따라가기 요청 자동 거절" })).toBeNull();
  });
});
