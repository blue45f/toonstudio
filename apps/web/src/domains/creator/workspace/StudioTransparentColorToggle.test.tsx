// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  isStudioTransparentColorActive,
  setStudioTransparentColorActive,
} from "../brush/studio-transparent-color-store";
import { STUDIO_TRANSPARENT_COLOR_I18N_EN, STUDIO_TRANSPARENT_COLOR_I18N_KO } from "./studio-transparent-color-i18n";
import { StudioTransparentColorChipMark, StudioTransparentColorToggle } from "./StudioTransparentColorToggle";

afterEach(() => {
  cleanup();
  setStudioTransparentColorActive(false);
});

const toggle = () => screen.getByRole("button", { name: "투명색으로 칠하기" });

describe("투명색으로 칠하기 단추", () => {
  it("누르면 켜지고 다시 누르면 꺼진다", () => {
    render(<StudioTransparentColorToggle />);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle());
    expect(isStudioTransparentColorActive()).toBe(true);
    expect(toggle().getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(toggle());
    expect(isStudioTransparentColorActive()).toBe(false);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
  });

  it("다른 곳에서 켜고 꺼도 눌린 모양이 따라간다", () => {
    render(<StudioTransparentColorToggle />);
    act(() => setStudioTransparentColorActive(true));
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    act(() => setStudioTransparentColorActive(false));
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
  });

  it("색 칸의 표시는 켜져 있을 때만 보인다", () => {
    const { container } = render(<StudioTransparentColorChipMark className="absolute" />);
    expect(container.childElementCount).toBe(0);
    act(() => setStudioTransparentColorActive(true));
    expect(container.querySelector("[data-studio-transparent-color-chip]")).not.toBeNull();
  });

  it("두 언어의 문구 목록이 같다", () => {
    expect(Object.keys(STUDIO_TRANSPARENT_COLOR_I18N_EN)).toEqual(Object.keys(STUDIO_TRANSPARENT_COLOR_I18N_KO));
  });
});
