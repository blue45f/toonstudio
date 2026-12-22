// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PdfPrintBleedVisualStrip } from "./PdfPrintBleedVisualStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("PdfPrintBleedVisualStrip (router-less safe)", () => {
  it("MemoryRouter 없이 단독 렌더되고 클릭 시 preload='none' 인쇄 프리플라이트 오디오를 마운트한다", () => {
    render(
      <PdfPrintBleedVisualStrip
        trimLabel="B5 만화 원고 3mm 도련"
        inkLabel="CMYK Japan Color 총잉크 300%"
        pageCount={12}
      />,
    );

    expect(screen.getByTestId("hero-pdf-workbench")).toBeTruthy();
    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(screen.queryByRole("status")).toBeNull();

    const toggle = screen.getByTestId("pdf-print-audio-briefing-toggle");
    expect(toggle.className).toContain("min-h-11");
    fireEvent.click(toggle);

    const audio = screen.getByTestId("pdf-print-audio-briefing-player") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-mcp-print-preflight.mp3");
    expect(audio.querySelector("track")?.getAttribute("src")).toBe(
      "/audio/notebooklm-guides/guide-mcp-print-preflight.vtt",
    );
  });

  it("EN 모드에서는 초기 렌더와 오디오 마운트 후 모두 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <PdfPrintBleedVisualStrip
        trimLabel="B5 Manga 3mm Bleed"
        inkLabel="CMYK Japan Color TAC 300%"
        pageCount={4}
      />,
    );

    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    for (const img of container.querySelectorAll("img")) {
      expect(HANGUL.test(img.getAttribute("alt") ?? "")).toBe(false);
    }

    act(() => {
      fireEvent.click(screen.getByTestId("pdf-print-audio-briefing-toggle"));
    });
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
  });
});
