// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CharacterConvertVisualStrip } from "./CharacterConvertVisualStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("CharacterConvertVisualStrip", () => {
  it("라우터 없이 단독 렌더링되며 초기 audio 0건 후 클릭 시 preload='none'으로 마운트한다", () => {
    render(
      <CharacterConvertVisualStrip
        kind="shape"
        engine="triposr"
        qualitySizePx={768}
      />,
    );

    expect(screen.getByTestId("hero-character-convert")).toBeTruthy();
    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(screen.queryByRole("status")).toBeNull();

    const toggle = screen.getByTestId("character-convert-audio-toggle");
    expect(toggle.className).toContain("min-h-11");
    fireEvent.click(toggle);

    const audio = screen.getByTestId("character-convert-audio-player") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-3d-poser-lift3d.mp3");
    expect(audio.querySelector("track")?.getAttribute("src")).toBe(
      "/audio/notebooklm-guides/guide-3d-poser-lift3d.vtt",
    );
  });

  it("EN 모드에서는 shape·image 두 방향 모두 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container, rerender } = render(
      <CharacterConvertVisualStrip
        kind="shape"
        engine="trellis"
        qualitySizePx={1024}
      />,
    );

    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    act(() => {
      fireEvent.click(screen.getByTestId("character-convert-audio-toggle"));
    });
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);

    rerender(
      <CharacterConvertVisualStrip
        kind="image"
        engine="triposr"
        qualitySizePx={1024}
      />,
    );
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    for (const img of container.querySelectorAll("img")) {
      expect(HANGUL.test(img.getAttribute("alt") ?? "")).toBe(false);
    }
  });
});
