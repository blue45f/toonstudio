// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StudioPhotoshopFeatureSuitePanel } from "./StudioRasterFeatureSuitePanel";

describe("StudioPhotoshopFeatureSuitePanel", () => {
  it("5개 포토샵 내재화 기능 탭을 전환하며 웹 필터·퀵 액션·레이어 스타일·유동화·BatchPlay를 조작한다", () => {
    const onApplyFilterPreset = vi.fn();

    render(<StudioPhotoshopFeatureSuitePanel onApplyFilterPreset={onApplyFilterPreset} />);

    // 1. 기본 탭: 웹 필터 & 슈퍼프리셋 — 프리셋은 예시 픽셀 미리보기만 바꾸고 레이어에는 쓰지 않는다고 밝힌다.
    expect(
      screen.getByRole("tabpanel", { name: "웹 필터 & 슈퍼프리셋 패널" }),
    ).toBeDefined();
    expect(screen.getByText("웹 필터 프리셋은 아래 예시 4픽셀로만 계산해 보여 줘요. 레이어에는 쓰지 않아요.")).toBeDefined();

    const longShift = screen.getByRole("button", { name: "롱 시프트 (Long Shift)" });
    fireEvent.click(longShift);
    expect(onApplyFilterPreset).toHaveBeenCalledWith("longShift", "glitch");
    expect(longShift.getAttribute("aria-pressed")).toBe("true");

    // 2. 퀵 액션 & 조정 V2 탭 전환 — 선택 레이어가 없으면 실제 퀵 액션은 이유와 함께 꺼져 있고, 가짜 세션 기록은 없다.
    fireEvent.click(screen.getByRole("tab", { name: "퀵 액션 & 조정 V2" }));
    expect(
      screen.getByRole("tabpanel", { name: "퀵 액션 & 조정 V2 패널" }),
    ).toBeDefined();
    expect(screen.getByRole("region", { name: "레이어 퀵 액션" })).toBeDefined();
    expect(screen.getByText("그림 레이어를 하나 고르면 퀵 액션을 쓸 수 있어요.")).toBeDefined();
    expect(screen.getByRole("button", { name: /^배경 흐림/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.queryByTestId("quick-action-session-summary")).toBeNull();
    expect(screen.queryByRole("button", { name: "마지막 퀵 액션 되돌리기" })).toBeNull();
    expect(screen.getByTestId("adjustment-sample-readout").textContent).toContain("레이어에는 쓰지 않아요");

    // 3. 레이어 스타일 & 클리핑 탭 전환
    fireEvent.click(screen.getByRole("tab", { name: "레이어 스타일 & 클리핑" }));
    expect(
      screen.getByTestId("layer-style-summary").textContent,
    ).toContain("layerPaletteClipThumbsToLayer");
    expect(
      screen.getByTestId("layer-style-summary").textContent,
    ).toContain("래스터화 필요: 예");

    // 4. 유동화 & 하모나이즈 탭 전환
    fireEvent.click(screen.getByRole("tab", { name: "유동화 & 하모나이즈" }));
    expect(
      screen.getByTestId("liquify-harmonize-summary").textContent,
    ).toContain("주인공 컷 (Harmonized)");

    // 5. 액션 디스크립터 & 25 블렌드 탭 전환
    fireEvent.click(
      screen.getByRole("tab", { name: "액션 디스크립터 & 25 블렌드" }),
    );
    expect(screen.getByTestId("batchplay-summary").textContent).toContain(
      "vLit",
    );
  });
});
