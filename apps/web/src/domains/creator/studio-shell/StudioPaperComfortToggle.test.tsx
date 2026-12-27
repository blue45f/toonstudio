// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getStudioPaperComfortTone,
  setStudioPaperComfortTone,
  STUDIO_PAPER_COMFORT_ATTRIBUTE,
} from "./studio-paper-comfort";
import { StudioPaperComfortToggle } from "./StudioPaperComfortToggle";

beforeEach(() => {
  setStudioPaperComfortTone("default");
  document.documentElement.removeAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setStudioPaperComfortTone("default");
});

describe("StudioPaperComfortToggle", () => {
  it("문서 루트 data-studio-paper-comfort 속성을 전환하며 브라우저 저장소 쓰기를 0건으로 유지한다", () => {
    const localSetSpy = vi.spyOn(Storage.prototype, "setItem");
    const onChange = vi.fn();

    render(<StudioPaperComfortToggle onChange={onChange} />);

    expect(document.documentElement.getAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE)).toBe("default");
    const group = screen.getByRole("radiogroup", { name: "캔버스 바깥 여백 눈보호 톤" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((node) => node.textContent?.trim())).toEqual(["기본", "따뜻한 미색", "야간 저반사"]);
    for (const radio of radios) {
      expect(radio.className).toContain("min-h-11");
      expect(radio.className).toContain("motion-reduce:transition-none");
    }

    fireEvent.click(radios[1]!);
    expect(getStudioPaperComfortTone()).toBe("warm-paper");
    expect(document.documentElement.getAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE)).toBe("warm-paper");
    expect(radios[1]!.getAttribute("aria-checked")).toBe("true");
    expect(onChange).toHaveBeenCalledWith("warm-paper");

    fireEvent.keyDown(radios[1]!, { key: "ArrowRight" });
    expect(getStudioPaperComfortTone()).toBe("night-low-glare");
    expect(document.documentElement.getAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE)).toBe("night-low-glare");
    expect(document.activeElement).toBe(radios[2]);

    fireEvent.keyDown(radios[2]!, { key: "Home" });
    expect(getStudioPaperComfortTone()).toBe("default");
    expect(document.documentElement.getAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE)).toBe("default");
    expect(document.activeElement).toBe(radios[0]);

    expect(localSetSpy).not.toHaveBeenCalled();
  });

  it("순수 CSS 톤 규칙이 reduced-motion과 forced-colors를 존중하고 backdrop-blur와 transition-all을 쓰지 않는다", () => {
    const cssPath = resolve(
      process.cwd(),
      "apps/web/src/domains/creator/studio-shell/studio-paper-comfort.css",
    );
    const css = readFileSync(cssPath, "utf8");
    expect(css).toContain(':root[data-studio-paper-comfort="warm-paper"]');
    expect(css).toContain(':root[data-studio-paper-comfort="night-low-glare"]');
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).not.toMatch(/backdrop-blur|backdrop-filter/iu);
    expect(css).not.toMatch(/transition\s*:\s*all/iu);
  });
});
