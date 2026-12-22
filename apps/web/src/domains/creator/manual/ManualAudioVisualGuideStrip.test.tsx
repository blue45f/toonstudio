// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6 } from "@/shared/audio/studio-craft-visual-packs";
import { useI18n } from "@/shared/lib/i18n";

import { ManualAudioVisualGuideStrip } from "./ManualAudioVisualGuideStrip";
import { StudioManualPage } from "./StudioManualPage";

const HANGUL_RE = /[가-힣]/u;

function collectAccessibleCopy(root: HTMLElement): string {
  const attrs = [...root.querySelectorAll("img, button, a, audio, track, section, ul")]
    .flatMap((el) => [
      el.getAttribute("alt"),
      el.getAttribute("aria-label"),
      el.getAttribute("label"),
    ])
    .filter((value): value is string => Boolean(value));
  return `${root.textContent ?? ""} ${attrs.join(" ")}`;
}

function renderManual(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/studio/manual" element={<StudioManualPage />} />
        <Route path="/studio/manual/:articleId" element={<StudioManualPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("ManualAudioVisualGuideStrip", () => {
  it("surfaces all 6 deep audio briefings with click-to-mount preload='none' audio and 0 Hangul in EN", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<ManualAudioVisualGuideStrip />);

    const hero = screen.getByTestId("manual-audiovisual-guide-strip");
    expect(hero.querySelector('img[src="/brand/atelier-page-heroes/hero-studio-manual.webp"]')).toBeTruthy();
    expect(container.querySelectorAll("audio")).toHaveLength(0);

    for (const guide of NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6) {
      expect(screen.getByTestId(`manual-audio-card-${guide.id}`)).toBeTruthy();
    }

    const quickBtn = screen.getByTestId("manual-quick-audio-toggle");
    expect(quickBtn.className).toContain("min-h-11");
    fireEvent.click(quickBtn);
    expect(container.querySelectorAll("audio")).toHaveLength(1);
    expect(container.querySelector("audio")?.getAttribute("preload")).toBe("none");
    expect(container.querySelector("audio")?.getAttribute("src")).toBe(
      "/audio/notebooklm-guides/guide-3d-poser-lift3d.mp3",
    );

    const mcpCardBtn = screen.getByTestId("manual-audio-guide-play-guide-mcp-print-preflight");
    expect(mcpCardBtn.className).toContain("min-h-11");
    fireEvent.click(mcpCardBtn);
    expect(container.querySelectorAll("audio")).toHaveLength(1);
    expect(container.querySelector("audio")?.getAttribute("src")).toBe(
      "/audio/notebooklm-guides/guide-mcp-print-preflight.mp3",
    );
    expect(container.querySelector('audio track[kind="captions"]')).toBeTruthy();
    expect(HANGUL_RE.test(collectAccessibleCopy(container))).toBe(false);

    fireEvent.click(mcpCardBtn);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
  });

  it("mounts only on manual scene home and guide view, never on search, contents, or article routes", () => {
    renderManual("/studio/manual");
    expect(screen.getByTestId("manual-audiovisual-guide-strip")).toBeTruthy();
    cleanup();

    renderManual("/studio/manual?view=guide");
    expect(screen.getByTestId("manual-audiovisual-guide-strip")).toBeTruthy();
    cleanup();

    renderManual("/studio/manual?q=브러시");
    expect(screen.queryByTestId("manual-audiovisual-guide-strip")).toBeNull();
    cleanup();

    renderManual("/studio/manual?view=contents");
    expect(screen.queryByTestId("manual-audiovisual-guide-strip")).toBeNull();
    cleanup();

    renderManual("/studio/manual/music-ost");
    expect(screen.queryByTestId("manual-audiovisual-guide-strip")).toBeNull();
  });
});
