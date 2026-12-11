// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IllustrationToolControls } from "./IllustrationToolControls";
import { DEFAULT_ILLUSTRATION_OPTIONS, getIllustrationTool, type IllustrationToolId, type IllustrationToolOptions } from "./illustration-tool-catalog";

const locale = vi.hoisted(() => ({ english: false }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string, en: string) => locale.english ? en : ko }));

beforeEach(() => { locale.english = false; });
afterEach(cleanup);

function renderControls(toolId: IllustrationToolId, disabled = false, initial: IllustrationToolOptions = DEFAULT_ILLUSTRATION_OPTIONS) {
  const changed = vi.fn<(options: IllustrationToolOptions) => void>();
  function Harness() {
    const [options, setOptions] = useState(initial);
    return <IllustrationToolControls tool={getIllustrationTool(toolId)} options={options} disabled={disabled} onChange={(next) => { changed(next); setOptions(next); }} />;
  }
  return { ...render(<Harness />), changed };
}

describe("작화 옵션 입력", () => {
  it("일곱 스타일과 2000자 설명을 제공하고 빈 시드와 0을 구분한다", () => {
    const { changed } = renderControls("text-image");
    const styles = screen.getByRole("combobox", { name: "그림 스타일" });
    expect(within(styles).getAllByRole("option")).toHaveLength(7);
    expect(screen.getByRole("textbox", { name: /그림 설명/u }).getAttribute("maxlength")).toBe("2000");
    const seed = screen.getByRole("spinbutton", { name: "생성 시드" });
    fireEvent.change(seed, { target: { value: "0" } });
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ seed: 0 }));
    fireEvent.change(seed, { target: { value: "" } });
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ seed: null }));
    fireEvent.change(styles, { target: { value: "watercolor" } });
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ style: "watercolor", seed: null }));
  });

  it("시점 도구에 필요한 숫자와 색 유지 선택만 바꾸고 나머지 입력은 보존한다", () => {
    const { changed } = renderControls("camera-angle", false, { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "원래 인물을 유지해 주세요.", seed: 0 });
    fireEvent.change(screen.getByRole("slider", { name: /수평 각도/u }), { target: { value: "-90" } });
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ horizontalAngle: -90, prompt: "원래 인물을 유지해 주세요.", seed: 0 }));
    fireEvent.click(screen.getByRole("checkbox", { name: "참고 색상 유지" }));
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ preserveColors: false, horizontalAngle: -90 }));
    expect(screen.queryByRole("slider", { name: /빛의 높이/u })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "그림 스타일" })).toBeNull();
  });

  it("로컬 명암과 확대 도구는 생성 프롬프트 없이 해당 선택지를 제공한다", () => {
    const first = renderControls("shading");
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "명암 방식" }), { target: { value: "cel" } });
    expect(first.changed).toHaveBeenLastCalledWith(expect.objectContaining({ shadowStyle: "cel" }));
    first.unmount();
    const second = renderControls("upscale");
    fireEvent.change(screen.getByRole("combobox", { name: "확대 배율" }), { target: { value: "4" } });
    expect(second.changed).toHaveBeenLastCalledWith(expect.objectContaining({ upscaleFactor: 4 }));
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("실행 중에는 설명·숫자·선택 입력을 모두 비활성화한다", () => {
    renderControls("assistant", true);
    for (const role of ["textbox", "combobox", "spinbutton", "slider", "checkbox"] as const) {
      for (const input of screen.getAllByRole(role)) expect(input.hasAttribute("disabled")).toBe(true);
    }
  });

  it("영문 선택에서도 필드 이름과 스타일 이름을 제공한다", () => {
    locale.english = true;
    renderControls("text-image");
    expect(screen.getByRole("spinbutton", { name: "Generation seed" })).toBeDefined();
    expect(screen.getByRole("combobox", { name: "Art style" })).toBeDefined();
    expect(screen.getByRole("option", { name: "Original style" })).toBeDefined();
    expect(screen.getByRole("textbox", { name: /Drawing instructions/u })).toBeDefined();
  });
});
