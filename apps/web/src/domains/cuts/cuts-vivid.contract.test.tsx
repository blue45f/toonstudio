// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CutsFeedPage } from "./CutsFeedPage";
import { useCutsStore } from "./cuts-store";

const ROOT = process.cwd();

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

class NoopIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("컷츠 피드 비비드 대비·겹침 해소·리듬 연결 계약", () => {
  it("컷츠가 원시 헥스 0건·cuts.css 795줄 이하·라이트 모드 대비·내부 오버레이 정렬·실제 리듬/모션/더빙 연결을 보장한다", async () => {
    const feedSrc = readRepoFile("apps/web/src/domains/cuts/CutsFeedPage.tsx");
    const cutsCss = readRepoFile("apps/web/src/domains/cuts/cuts.css");
    const rhythmCss = readRepoFile("apps/web/src/domains/cuts/cuts-rhythm-fx.css");

    expect(feedSrc.match(/#[0-9a-fA-F]{3,8}\b/gu)).toBeNull();
    expect(cutsCss.split("\n").length).toBeLessThanOrEqual(795);
    expect(cutsCss).toContain("inset: 0;");
    expect(cutsCss).toContain("--cuts-stage-gold: oklch(0.9 0.1 78);");
    expect(rhythmCss).toContain("top: 0.5rem;\n  inset-inline: 0.75rem;");
    // 소리 단추는 구간 막대 아래에 있고, 멈춤·재생은 오버레이보다 낮은 면 전체다.
    expect(cutsCss).toMatch(/\.cuts-player__mute \{[^}]*top: 3\.5rem;/u);
    expect(rhythmCss).toMatch(/\.cuts-player__play-toggle \{[^}]*inset: 0;[^}]*z-index: 6;/u);
    expect(rhythmCss).not.toContain(
      "background: color-mix(in oklch, var(--color-canvas) 66%, transparent);",
    );
    expect(rhythmCss).not.toContain(
      "background: color-mix(in oklch, var(--color-canvas) 76%, transparent);",
    );

    vi.stubGlobal("indexedDB", new IDBFactory());
    vi.stubGlobal("IntersectionObserver", NoopIntersectionObserver);
    localStorage.clear();
    await useCutsStore.persist.rehydrate();
    useCutsStore.setState({ clips: [] });

    render(
      <MemoryRouter initialEntries={["/cuts"]}>
        <CutsFeedPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(document.querySelectorAll(".cuts-player").length).toBeGreaterThan(0);
    });

    const players = Array.from(document.querySelectorAll<HTMLElement>(".cuts-player"));
    expect(players.every((player) => player.querySelector(".cuts-item__overlay") !== null)).toBe(true);
    const presets = new Set(players.map((player) => player.getAttribute("data-rhythm-preset")));
    expect(presets.size).toBeGreaterThanOrEqual(2);

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "재생·음성 옵션" }));
    fireEvent.click(await screen.findByTestId("cuts-rea-motion-kling-pikaframes"));
    fireEvent.click(screen.getByTestId("cuts-rea-dub-audio2face-rhubarb"));
    expect(players[0]?.getAttribute("data-motion-engine")).toBe("kling-pikaframes");
    expect(players[0]?.getAttribute("data-dubbing-mode")).toBe("audio2face-rhubarb");
  });
});
