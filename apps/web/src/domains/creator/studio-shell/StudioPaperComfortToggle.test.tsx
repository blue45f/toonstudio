// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  getStudioPaperComfortTone,
  restoreStudioPaperComfortTone,
  setStudioPaperComfortTone,
  STUDIO_PAPER_COMFORT_ATTRIBUTE,
  STUDIO_PAPER_COMFORT_STORAGE_KEY,
} from "./studio-paper-comfort";
import { StudioPaperComfortToggle } from "./StudioPaperComfortToggle";

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioPaperComfortTone("default");
  document.documentElement.removeAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioPaperComfortTone("default");
});

describe("StudioPaperComfortToggle", () => {
  it("문서 루트 data-studio-paper-comfort 속성을 전환하고 localStorage에 영속 저장한다", () => {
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
    expect(window.localStorage.getItem(STUDIO_PAPER_COMFORT_STORAGE_KEY)).toBe("warm-paper");
    expect(document.documentElement.getAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE)).toBe("warm-paper");
    expect(radios[1]!.getAttribute("aria-checked")).toBe("true");
    expect(onChange).toHaveBeenCalledWith("warm-paper");

    fireEvent.keyDown(radios[1]!, { key: "ArrowRight" });
    expect(getStudioPaperComfortTone()).toBe("night-low-glare");
    expect(window.localStorage.getItem(STUDIO_PAPER_COMFORT_STORAGE_KEY)).toBe("night-low-glare");
    expect(document.documentElement.getAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE)).toBe("night-low-glare");
    expect(document.activeElement).toBe(radios[2]);

    fireEvent.keyDown(radios[2]!, { key: "Home" });
    expect(getStudioPaperComfortTone()).toBe("default");
    expect(window.localStorage.getItem(STUDIO_PAPER_COMFORT_STORAGE_KEY)).toBe("default");
    expect(document.documentElement.getAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE)).toBe("default");
    expect(document.activeElement).toBe(radios[0]);
  });

  it("저장된 눈보호 톤을 복원하고 잘못된 값이나 저장소 차단에서도 기본값으로 안전하게 동작한다", () => {
    window.localStorage.setItem(STUDIO_PAPER_COMFORT_STORAGE_KEY, "night-low-glare");
    document.documentElement.removeAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE);
    expect(restoreStudioPaperComfortTone()).toBe("night-low-glare");
    expect(getStudioPaperComfortTone()).toBe("night-low-glare");
    expect(document.documentElement.getAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE)).toBe("night-low-glare");

    window.localStorage.setItem(STUDIO_PAPER_COMFORT_STORAGE_KEY, "invalid-tone");
    expect(restoreStudioPaperComfortTone()).toBe("default");
    expect(document.documentElement.getAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE)).toBe("default");

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(restoreStudioPaperComfortTone()).toBe("default");
    expect(() => setStudioPaperComfortTone("warm-paper")).not.toThrow();
    expect(getStudioPaperComfortTone()).toBe("warm-paper");
  });

  it("영어 화면에서는 제목·옵션·설명·상태 배지·접근성 라벨에 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioPaperComfortToggle />);
    const section = screen.getByTestId("studio-paper-comfort-toggle");
    const group = screen.getByRole("radiogroup", { name: "Canvas surround eye-comfort tone" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((node) => node.textContent?.trim())).toEqual(["Default", "Warm paper", "Night low-glare"]);
    expect(section.textContent).toContain("Current: Default");
    expect(section.textContent).not.toMatch(/[가-힣]/u);
    expect(section.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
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
