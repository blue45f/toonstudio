// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCrewWalkPicker } from "./StudioCrewWalkPicker";

afterEach(() => {
  cleanup();
});

const pickerCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "studio-crew-walk-picker.css"),
  "utf8",
);

describe("StudioCrewWalkPicker (4방향 보행 미리보기 · 직군 필터)", () => {
  it("선택된 캐릭터 이름, 4방향 전환(data-facing-row), 직군 필터링, 타일 선택 및 스텝 콜백을 지원한다", () => {
    const onSelect = vi.fn();
    const onStep = vi.fn();
    const { container } = render(
      <StudioCrewWalkPicker identity="creator-1" avatarIndex={0} onSelect={onSelect} onStep={onStep} />,
    );

    const grid = container.querySelector(".crew-walk-picker") as HTMLElement;
    expect(grid).not.toBeNull();
    expect(grid.getAttribute("data-facing-row")).toBe("0");

    const allCount = within(grid).getAllByRole("button").length;
    expect(allCount).toBeGreaterThan(8);

    // 4방향 회전 버튼 전환
    fireEvent.click(screen.getByRole("button", { name: "좌측 보행" }));
    expect(grid.getAttribute("data-facing-row")).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "후면 보행" }));
    expect(grid.getAttribute("data-facing-row")).toBe("3");

    // 직군 필터 전환
    const filterGroup = screen.getByRole("group", { name: "직군 필터" });
    fireEvent.click(within(filterGroup).getByRole("button", { name: "작화·채색" }));
    const artTiles = within(grid).getAllByRole("button");
    expect(artTiles.length).toBeGreaterThan(0);
    expect(artTiles.length).toBeLessThan(allCount);

    // 타일 클릭 시 캐릭터 선택 + 한 걸음 피드백
    fireEvent.click(artTiles[0]!);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onStep).toHaveBeenCalledOnce();
  });

  it("44px 이상 터치 타깃과 prefers-reduced-motion / forced-colors 규칙을 포함한다", () => {
    expect(pickerCss).toContain("min-height: 44px");
    expect(pickerCss).toContain("prefers-reduced-motion: no-preference");
    expect(pickerCss).toContain("forced-colors: active");
    expect(pickerCss).toContain('[data-facing-row="1"]');
    expect(pickerCss).toContain('[data-facing-row="2"]');
    expect(pickerCss).toContain('[data-facing-row="3"]');
  });
});
