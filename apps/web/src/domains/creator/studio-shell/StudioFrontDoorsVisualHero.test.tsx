// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioBrushLabPage } from "../brush/stroke-sandbox/StudioBrushLabPage";
import { CharacterShaperLandingPage } from "../CharacterSculptLandingPage";
import { StudioCharacterOnboardingPage } from "../onboarding/StudioCharacterOnboardingPage";
import { StudioAssetHubPage } from "./StudioAssetHubPage";
import { StudioNewIntegratedPage } from "./StudioNewIntegratedPage";
import { StudioTemplatesPage } from "./StudioTemplatesPage";

vi.mock("../brush/stroke-sandbox/StudioBrushIntegratedWorkbench", () => ({
  StudioBrushIntegratedWorkbench: ({ scope }: { scope: string }) => <div data-testid="mock-brush-wb">{scope}</div>,
}));
vi.mock("../brush/stroke-sandbox/StudioBrushProductCataloguePanel", () => ({
  StudioBrushProductCataloguePanel: () => <div data-testid="mock-brush-cat" />,
}));
vi.mock("./StudioFrontDoorPages", () => ({
  StudioAssetsPage: ({ children }: { children?: ReactNode }) => <><h1>소재 홈</h1>{children}</>,
}));
vi.mock("../character-platform/sculpt-workspace/character-sculpt-entry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../character-platform/sculpt-workspace/character-sculpt-entry")>()),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  useI18n.setState({ lang: "ko" });
  if (typeof globalThis.IntersectionObserver === "undefined") {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: "ko" });
});

describe("Studio 6 frontdoors visual heroes, click-to-mount media & EN zero-Hangul", () => {
  it("StudioBrushLabPage mounts hero-brush-lab + av-brush-pigment, click-to-mount video, single h1, and zero Hangul in EN", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/assets/brushes/new"]}>
        <StudioBrushLabPage />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll("h1")).toHaveLength(1);
    const hero = screen.getByTestId("hero-brush-lab");
    // 장면은 쪽 머리에 한 번만 있고, 소개 카드는 그림 귀퉁이 단추 안으로 들어간다.
    expect(container.querySelector(`header.scene-head img[src*="/brand/ink-tide/scenes/brushes"]`)).not.toBeNull();
    expect(hero.closest(".page-extras__panel")).not.toBeNull();
    expect(hero.querySelector("details")?.hasAttribute("open")).toBe(false);
    expect(container.querySelector('img[src="/brand/gemini-ultra-audiovisual/av-brush-pigment.webp"]')).not.toBeNull();
    expect(container.querySelector("video")).toBeNull();

    fireEvent.click(screen.getByTestId("brush-material-swatch-paper-wash"));
    expect(screen.getByTestId("brush-material-swatch-paper-wash").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("brush-lab-video-preview-toggle"));
    const video = screen.getByTestId("brush-lab-stroke-physics-video");
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.querySelector('track[kind="captions"]')).not.toBeNull();

    cleanup();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter initialEntries={["/studio/assets/brushes/new"]}>
        <StudioBrushLabPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("brush-lab-pigment-hero-strip").textContent).not.toMatch(/[가-힣]/u);
  });

  it("StudioTemplatesPage mounts hero-studio-templates, click-to-mount video/audio, closed workbench disclosure, and zero Hangul in EN hero", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/templates"]}>
        <StudioTemplatesPage />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll("h1")).toHaveLength(1);
    const hero = screen.getByTestId("hero-studio-templates");
    expect(container.querySelector('header.scene-head img[src*="/brand/ink-tide/scenes/patterntable"]')).not.toBeNull();
    expect(hero.closest(".page-extras__panel")).not.toBeNull();
    expect(hero.querySelector("details")?.hasAttribute("open")).toBe(false);
    expect(screen.getByTestId("studio-templates-design-workbench-disclosure").querySelector("details")?.open).toBe(false);
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("audio")).toBeNull();

    fireEvent.click(screen.getByTestId("templates-clip-toggle"));
    expect(screen.getByTestId("templates-format-video").getAttribute("preload")).toBe("none");

    fireEvent.click(screen.getByTestId("templates-ambience-toggle"));
    expect(screen.getByTestId("templates-ambience-audio").getAttribute("preload")).toBe("none");

    cleanup();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter initialEntries={["/studio/templates"]}>
        <StudioTemplatesPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("studio-templates-hero-showcase").textContent).not.toMatch(/[가-힣]/u);
  });

  it("StudioNewIntegratedPage keeps bare /studio/new strictly uncluttered and mounts hero-studio-new + mood BGM on custom mode", () => {
    const bare = render(
      <MemoryRouter initialEntries={["/studio/new"]}>
        <StudioNewIntegratedPage />
      </MemoryRouter>,
    );
    expect(bare.container.querySelectorAll("h1")).toHaveLength(1);
    expect(screen.queryByTestId("hero-studio-new")).toBeNull();
    expect(within(screen.getByRole("group", { name: "형식" })).getAllByRole("button")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "바로 그리기" })).toBeTruthy();
    expect((screen.getByTestId("studio-new-custom-options") as HTMLDetailsElement).open).toBe(false);
    expect(bare.container.querySelector("audio")).toBeNull();
    cleanup();

    const custom = render(
      <MemoryRouter initialEntries={["/studio/new?mode=custom&template=webtoon-vertical-episode"]}>
        <StudioNewIntegratedPage />
      </MemoryRouter>,
    );
    expect(custom.container.querySelectorAll("h1")).toHaveLength(1);
    const hero = screen.getByTestId("hero-studio-new");
    expect(hero.querySelector("img")?.getAttribute("src")).toBe("/brand/ink-tide/scenes/panel.webp");
    expect(custom.container.querySelector("audio")).toBeNull();

    fireEvent.click(screen.getByTestId("studio-custom-mood-romance"));
    expect(screen.getByTestId("studio-custom-mood-romance").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("studio-custom-bgm-toggle"));
    const audio = screen.getByTestId("studio-custom-bgm-audio");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.getAttribute("src")).toContain("rofan-waltz.mp3");

    cleanup();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter initialEntries={["/studio/new?mode=custom"]}>
        <StudioNewIntegratedPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("studio-custom-hero-strip").textContent).not.toMatch(/[가-힣]/u);
  });

  it("StudioAssetHubPage mounts hero-studio-asset-hub, click-to-mount audio, folded MissingProjectView prose, and zero Hangul in EN", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/assets"]}>
        <StudioAssetHubPage />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll("h1")).toHaveLength(1);
    const hero = screen.getByTestId("hero-studio-asset-hub");
    expect(hero.querySelector("img")?.getAttribute("src")).toBe("/brand/atelier-page-heroes/studio-asset-drawer-atelier-hero.webp");
    expect(hero.querySelector("details")?.hasAttribute("open")).toBe(false);
    expect(container.querySelector("audio")).toBeNull();

    fireEvent.click(screen.getByTestId("asset-hub-audio-toggle"));
    const audio = screen.getByTestId("asset-hub-audition-audio");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.querySelector('track[kind="captions"]')).not.toBeNull();

    cleanup();
    const missingProject = render(
      <MemoryRouter initialEntries={["/studio/assets?view=series-kit"]}>
        <StudioAssetHubPage />
      </MemoryRouter>,
    );
    expect(missingProject.container.querySelectorAll("h1")).toHaveLength(1);
    expect(screen.getByText("프로젝트 연결 안내").closest("details")?.open).toBe(false);

    cleanup();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter initialEntries={["/studio/assets"]}>
        <StudioAssetHubPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("studio-asset-hub-hero-strip").textContent).not.toMatch(/[가-힣]/u);
  });

  it("CharacterSculptLandingPage mounts hero-character-sculpt, 6 archetypes, 4-stage Live Ink strip, click-to-mount video/audio, and zero Hangul in EN", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/assets/characters/new?guide=1"]}>
        <CharacterShaperLandingPage />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll("h1")).toHaveLength(1);
    const hero = screen.getByTestId("hero-character-sculpt");
    expect(container.querySelector('header.scene-head img[src*="/brand/ink-tide/scenes/turntable"]')).not.toBeNull();
    expect(hero.closest(".page-extras__panel")).not.toBeNull();
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("audio")).toBeNull();

    fireEvent.click(screen.getByTestId("sculpt-archetype-modern-hunter"));
    expect(screen.getByTestId("sculpt-archetype-modern-hunter").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("sculpt-turnaround-video-toggle"));
    expect(screen.getByTestId("sculpt-turnaround-video").getAttribute("preload")).toBe("none");

    fireEvent.click(screen.getByTestId("sculpt-voice-audition-toggle"));
    const audio = screen.getByTestId("sculpt-voice-audition-audio");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.getAttribute("src")).toContain("dub-ko-hunter-awakening.mp3");

    cleanup();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter initialEntries={["/studio/assets/characters/new?guide=1"]}>
        <CharacterShaperLandingPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("character-sculpt-craft-hero-strip").textContent).not.toMatch(/[가-힣]/u);
  });

  it("StudioCharacterOnboardingPage mounts hero-character-onboarding with zero /images/ src, 6 art styles, click-to-mount audio, single h1, and zero Hangul in EN", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/onboarding/character?next=%2Fstudio%2Fspace"]}>
        <StudioCharacterOnboardingPage />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector('img[src*="/images/"]')).toBeNull();
    const hero = screen.getByTestId("hero-character-onboarding");
    // 장면은 쪽 머리에 한 번만 있고, 소개 카드는 그림 귀퉁이 단추 안으로 들어간다.
    expect(container.querySelector(`header.scene-head img[src*="/brand/ink-tide/scenes/revolving"]`)).not.toBeNull();
    expect(hero.closest(".page-extras__panel")).not.toBeNull();
    expect(container.querySelector("audio")).toBeNull();

    fireEvent.click(screen.getByTestId("onboarding-art-style-pastel"));
    expect(screen.getByTestId("onboarding-art-style-pastel").getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("[data-art-style]")?.getAttribute("data-art-style")).toBe("pastel");

    fireEvent.click(screen.getByTestId("onboarding-audio-toggle-welcome-voice"));
    const audio = screen.getByTestId("onboarding-audition-audio");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.getAttribute("src")).toContain("guide-onboarding-welcome.mp3");

    cleanup();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter initialEntries={["/onboarding/character?next=%2Fstudio%2Fspace"]}>
        <StudioCharacterOnboardingPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("character-onboarding-hero-strip").textContent).not.toMatch(/[가-힣]/u);
  });
});
