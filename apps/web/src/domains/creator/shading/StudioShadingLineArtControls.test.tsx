// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioShadingLineArtControls } from "./StudioShadingLineArtControls";

import type { StudioShadingLineArtState } from "./useStudioShadingLineArt";

import { useI18n } from "@/shared/lib/i18n";

function state(patch: Partial<StudioShadingLineArtState> = {}): StudioShadingLineArtState {
  return {
    candidates: [
      { id: "line", name: "펜선", above: true, reference: true, lineartRole: false, unavailable: null },
      { id: "bg", name: "배경", above: false, reference: false, lineartRole: false, unavailable: null },
    ],
    selectedId: "line",
    selectedName: "펜선",
    disabled: false,
    gone: false,
    targetBlock: null,
    active: true,
    phase: "ready",
    failure: null,
    partCount: 3,
    walls: null,
    partStrength: 50,
    showWalls: false,
    select: vi.fn(),
    restoreDefault: vi.fn(),
    setPartStrength: vi.fn(),
    setShowWalls: vi.fn(),
    isCurrent: () => true,
    ...patch,
  };
}

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("StudioShadingLineArtControls", () => {
  it("고른 선화·바꾸기 목록·끄기·부위 나누기·선 벽 보기를 그린다", () => {
    const current = state();
    render(<StudioShadingLineArtControls state={current} mode="silhouette" />);
    expect(screen.getByRole("group", { name: "선화 참조" })).toBeTruthy();
    expect(screen.getByText("선화: 펜선")).toBeTruthy();
    const select = screen.getByLabelText("바꾸기") as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual(["선화 없음", "펜선 (위 · 참조)", "배경 (아래)"]);
    fireEvent.change(select, { target: { value: "bg" } });
    expect(current.select).toHaveBeenCalledWith("bg");
    fireEvent.click(screen.getByRole("button", { name: "끄기" }));
    expect(current.select).toHaveBeenCalledWith(null);
    expect(screen.getByRole("status").textContent).toBe("선화로 부위 3곳을 나눴어요.");
    const slider = screen.getByRole("slider", { name: "부위 나누기 세기" });
    expect(slider.getAttribute("aria-valuetext")).toBe("부위 나누기 50%");
    fireEvent.change(slider, { target: { value: "70" } });
    expect(current.setPartStrength).toHaveBeenCalledWith(70);
    const walls = screen.getByRole("button", { name: "선 벽 보기" });
    expect(walls.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(walls);
    expect(current.setShowWalls).toHaveBeenCalledWith(true);
    for (const button of screen.getAllByRole("button")) expect(button.className).toContain("min-h-11");
  });

  it("끈 상태에서 끄기를 다시 누르면 기본 선화로 돌아가고, 참조가 없으면 안내를 보인다", () => {
    const off = state({ selectedId: null, selectedName: null, disabled: true, phase: "off" });
    render(<StudioShadingLineArtControls state={off} mode="ai" />);
    expect(screen.getByText("선화 레이어를 '참조'로 두면 선으로 나뉜 부위를 따로 둥글게 읽어요.")).toBeTruthy();
    expect(screen.getByLabelText("겹치는 레이어에서 고르기")).toBeTruthy();
    const button = screen.getByRole("button", { name: "끄기" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(off.restoreDefault).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("읽는 중은 status, 실패는 alert, 사라진 선화는 status로 알리고 평면이면 쓰지 않는다고 적는다", () => {
    const { rerender } = render(<StudioShadingLineArtControls state={state({ phase: "loading" })} mode="ai" />);
    expect(screen.getByRole("status").textContent).toBe("선화를 읽는 중…");
    rerender(<StudioShadingLineArtControls state={state({ phase: "failed", failure: { code: "notLineArt", percent: 62 } })} mode="ai" />);
    expect(screen.getByRole("alert").textContent).toBe("고른 레이어가 선화가 아닌 것 같아요(칠한 곳의 62%가 선으로 읽혀요). 선화 레이어를 골라 주세요.");
    rerender(<StudioShadingLineArtControls state={state({ gone: true, selectedId: null, selectedName: null, phase: "off" })} mode="ai" />);
    expect(screen.getByRole("status").textContent).toBe("참조한 선화가 사라져 선화 없이 계산해요.");
    rerender(<StudioShadingLineArtControls state={state()} mode="flat" />);
    expect(screen.getByText("평면에서는 선화를 쓰지 않아요.")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("영어 화면에서도 같은 구조로 보인다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioShadingLineArtControls state={state()} mode="silhouette" />);
    expect(screen.getByRole("group", { name: "Line art reference" })).toBeTruthy();
    expect(screen.getByText("Line art: 펜선")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Split into 3 parts by the line art.");
    expect(screen.getByRole("slider", { name: "Part separation" }).getAttribute("aria-valuetext")).toBe("Part separation 50%");
  });

  it("쓸 수 없는 후보는 이유와 함께 고를 수 없게 보이고, 대상 기울임·대상 읽기 실패·필터 한계를 밝힌다", () => {
    const skewed = { id: "skew", name: "기운 선", above: true, reference: false, lineartRole: true, unavailable: "skewed" as const };
    const { rerender } = render(<StudioShadingLineArtControls state={state({ candidates: [...state().candidates, skewed] })} mode="silhouette" />);
    const option = screen.getByRole("option", { name: "기운 선 (위 · 선화 역할 · 기울임 — 쓸 수 없음)" }) as HTMLOptionElement;
    expect(option.disabled).toBe(true);
    expect(screen.getByText("선화 레이어의 필터·효과는 빼고 원래 선으로 읽어요.")).toBeTruthy();
    rerender(<StudioShadingLineArtControls state={state({ phase: "unavailable" })} mode="silhouette" />);
    expect(screen.getByText("그림 픽셀을 읽지 못해 선화 없이 계산해요. 그림 레이어를 다시 선택해 보세요.")).toBeTruthy();
    rerender(<StudioShadingLineArtControls state={state({ targetBlock: "skewed", candidates: [], selectedId: null, selectedName: null, phase: "off" })} mode="silhouette" />);
    expect(screen.getByRole("status").textContent).toBe("기울인 그림에는 선화를 맞춰 읽을 수 없어요. 기울임을 풀면 쓸 수 있어요.");
    rerender(<StudioShadingLineArtControls state={state({ phase: "failed", failure: { code: "read" } })} mode="silhouette" />);
    expect(screen.getByRole("alert").textContent).toBe("선화를 읽지 못했어요. 다시 골라 주세요.");
  });
});
