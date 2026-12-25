// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioVirtualSpaceState } from "../studio-virtual-space-model";
import { writeStudioWebtoonWorkStatus } from "../studio-virtual-space-work-status";
import { SpaceSelfCard } from "./SpaceSelfCard";
import { SPACE_STATUS_URGENCY_STORAGE_KEY, writeSpaceStatusUrgency } from "./space-dock-model";

describe("SpaceSelfCard", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    writeStudioWebtoonWorkStatus(null);
    writeSpaceStatusUrgency("normal");
    window.localStorage.clear();
  });

  it("레거시 localStorage에 DCC·펫·상태 모자 키가 남아 있어도 내 상태·긴급도·구역만 표시하고 레거시 배지는 렌더링하지 않는다", () => {
    window.localStorage.setItem("activeDccId", "line-art");
    window.localStorage.setItem("companionId", "cat");
    window.localStorage.setItem("statusHatId", "pair-crown");
    window.localStorage.setItem("toonspectrum:virtual-space-active-dcc:v1", "scene-3d");
    window.localStorage.setItem("toonspectrum:virtual-space-companion:v1", "fox");
    window.localStorage.setItem("toonspectrum:virtual-space-status-hat:v1", "focus-cap");
    window.localStorage.setItem(SPACE_STATUS_URGENCY_STORAGE_KEY, "urgent");
    writeStudioWebtoonWorkStatus("inking");

    const onEditCharacter = vi.fn();
    const selfState = studioVirtualSpaceState({ x: 320, y: 240 }, "down", "focused", false, 0);

    const { container } = render(
      <SpaceSelfCard
        identity="self:atelier"
        name="서하"
        self={selfState}
        roleLabelKo="메인 선화"
        roleLabelEn="Lead Inker"
        zoneLabelKo="선화 아틀리에"
        zoneLabelEn="Inking Atelier"
        onEditCharacter={onEditCharacter}
      />,
    );

    const text = container.textContent ?? "";
    expect(text).toContain("서하 · 나");
    expect(text).toContain("메인 선화");
    expect(text).toContain("집중 작업 중");
    expect(screen.getByTestId("space-self-card-work-status").textContent).toContain("선화 집중");
    expect(text).toContain("🚨 긴급 · 마감");
    expect(text).toContain("선화 아틀리에");

    // 레거시 펫·모자·경쟁 DCC 배지는 표시하지 않는다.
    for (const forbidden of ["동행", "모자", "작업 툴", "WorkAdventure", "oVice", "Teemyco", "Tandem", "🐱", "🦊", "👑"]) {
      expect(text).not.toContain(forbidden);
    }

    const editBtn = screen.getByRole("button", { name: "캐릭터 바꾸기" });
    expect(editBtn.className).toContain("min-h-11");
    fireEvent.click(editBtn);
    expect(onEditCharacter).toHaveBeenCalledTimes(1);
  });
});
