// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCreationModeLauncher } from "../StudioCreationModeLauncher";
import { StudioWorkModeBar } from "../StudioWorkModeBar";
import { StudioWorkspaceLibraryEmptyState } from "../workspace/StudioWorkspaceLibraryEmptyState";
import { ProductionLandingPage } from "../production-hub/ProductionLandingPage";
import { CutsFeedPage } from "../../cuts/CutsFeedPage";
import { useCutsStore } from "../../cuts/cuts-store";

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

describe("Worker 5 비비드 워크스페이스·프로덕션·컷츠 계약", () => {
  it("StudioDrawingClarity.css가 1280px 5단계 안료 스위처·5대 안료 매핑·44px 단일 높이·순증가 0건을 보장한다", () => {
    const css = readRepoFile(
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioDrawingClarity.css",
    );

    expect(css.split("\n").length).toBeLessThanOrEqual(1085);
    expect(css).toContain(
      "@media(min-width:1280px){.studio-drawing-workflow-switcher{display:inline-flex}}",
    );
    expect(css).toContain(
      "@media(min-width:1180px) and (max-width:1279px),(min-width:1600px){.studio-drawing-classic-menubar{display:inline-flex}}",
    );
    expect(css).toContain("height:44px;min-height:44px;max-height:44px");
    expect(css).toContain(
      ".studio-drawing-workflow-step[data-studio-workflow-stage=story]{--stage-ink:var(--spectrum-pigment-character,var(--color-accent-2))}",
    );
    expect(css).toContain(
      ".studio-drawing-workflow-step[data-studio-workflow-stage=bg3d]{--stage-ink:var(--spectrum-pigment-3d,var(--color-cool))}",
    );
    expect(css).toContain(
      ".studio-drawing-workflow-step[data-studio-workflow-stage=draw]{--stage-ink:var(--spectrum-pigment-draw,var(--color-accent))}",
    );
    expect(css).toContain(
      ".studio-drawing-workflow-step[data-studio-workflow-stage=lettering]{--stage-ink:var(--spectrum-pigment-market,var(--color-good))}",
    );
    expect(css).toContain(
      ".studio-drawing-workflow-step[data-studio-workflow-stage=export]{--stage-ink:var(--spectrum-pigment-collab,var(--color-warn))}",
    );
    expect(css).toContain("inset 0 -2px 0 var(--stage-ink)");
  });

  it("StudioDrawingAppBar.tsx가 790줄 이하를 유지하고 backdrop-blur-xl마다 -webkit-backdrop-filter를 페어링한다", () => {
    const src = readRepoFile(
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioDrawingAppBar.tsx",
    );

    expect(src.split("\n").length).toBeLessThanOrEqual(790);
    const blurCount = (src.match(/\bbackdrop-blur-xl\b/gu) ?? []).length;
    const webkitCount = (src.match(/\[-webkit-backdrop-filter:blur\(24px\)\]/gu) ?? []).length;
    expect(blurCount).toBeGreaterThanOrEqual(2);
    expect(webkitCount).toBe(blurCount);
  });

  it("StudioWorkModeBar가 7개 탭에 5대 정본 안료와 1.5px 스펙트럼 헤어라인을 매핑한다", () => {
    const { container } = render(
      <StudioWorkModeBar mode="draw" onModeChange={() => undefined} />,
    );

    expect(container.querySelector(".spectrum-editorial-hairline")).not.toBeNull();
    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs).toHaveLength(7);
    const domains = new Set(tabs.map((tab) => tab.getAttribute("data-spectrum-domain")));
    expect(domains).toEqual(new Set(["collab", "character", "draw", "3d", "market"]));
  });

  it("StudioCreationModeLauncher 6개 모드 타일이 도메인 안료 림과 촉각 프레스 피드백을 갖춘다", () => {
    render(<StudioCreationModeLauncher onSelectMode={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /만들기/u }));

    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-studio-creation-mode]"),
    );
    expect(buttons).toHaveLength(6);
    for (const button of buttons) {
      expect(button.getAttribute("data-spectrum-domain")).toMatch(
        /^(?:draw|3d|character|market|collab)$/u,
      );
      expect(button.className).toContain("active:scale-[0.97]");
    }
  });

  it("StudioWorkspaceLibraryEmptyState가 영문 슬롭 없이 5대 안료 상단 헤어라인과 한국어 액션을 제공한다", () => {
    const { container } = render(
      <MemoryRouter>
        <StudioWorkspaceLibraryEmptyState />
      </MemoryRouter>,
    );

    expect(container.textContent).not.toContain("YOUR NEXT STORY STARTS HERE");
    expect(container.querySelector(".workspace-library-empty-hairline")).not.toBeNull();
    expect(screen.getByRole("link", { name: "새 작품 만들기" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "파일 가져오기" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "샘플 제작 흐름 살펴보기" })).toBeTruthy();
  });

  it("creator-workflow-surfaces.css가 원시 보라·헥스 0건을 유지하고 ProductionLandingPage 3개 FlowCard에 안료 배지와 열어 보기 링크를 노출한다", () => {
    const surfacesCss = readRepoFile(
      "apps/web/src/domains/creator/studio-shell/creator-workflow-surfaces.css",
    );
    const frontDoorCss = readRepoFile(
      "apps/web/src/domains/creator/production-hub/production-front-door.css",
    );

    expect(surfacesCss.match(/#[0-9a-fA-F]{3,8}\b/gu)).toBeNull();
    expect(surfacesCss).not.toContain("#b39bff");
    expect(surfacesCss).not.toContain("#070a14");
    expect(surfacesCss).not.toContain("#72ddf4");
    expect(surfacesCss).toContain("--spectrum-pigment-collab");
    expect(frontDoorCss).not.toContain(
      ".production-front-flow ol > li > a > span:last-child > span:last-child { display: none; }",
    );

    const { container } = render(
      <MemoryRouter>
        <ProductionLandingPage />
      </MemoryRouter>,
    );
    const flowLinks = Array.from(
      container.querySelectorAll<HTMLAnchorElement>(".production-front-flow ol > li > a"),
    );
    expect(flowLinks.map((link) => link.getAttribute("data-spectrum-domain"))).toEqual([
      "3d",
      "draw",
      "market",
    ]);
    for (const link of flowLinks) {
      expect(link.textContent).toContain("열어 보기");
    }
  });

  it("컷츠가 원시 헥스 0건·cuts.css 795줄 이하·라이트 모드 대비·내부 오버레이 정렬·실제 리듬/모션/더빙 연결을 보장한다", async () => {
    const feedSrc = readRepoFile("apps/web/src/domains/cuts/CutsFeedPage.tsx");
    const cutsCss = readRepoFile("apps/web/src/domains/cuts/cuts.css");
    const rhythmCss = readRepoFile("apps/web/src/domains/cuts/cuts-rhythm-fx.css");

    expect(feedSrc.match(/#[0-9a-fA-F]{3,8}\b/gu)).toBeNull();
    expect(cutsCss.split("\n").length).toBeLessThanOrEqual(795);
    expect(cutsCss).toContain("inset: 0;");
    expect(rhythmCss).toContain("top: 0.5rem;\n  inset-inline: 0.75rem;");
    expect(rhythmCss).toContain("top: 1.5rem;");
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
    // 오버레이가 9:16 .cuts-player 내부에 배치되어 프레임 밖으로 삐져나오지 않는다.
    expect(players.every((player) => player.querySelector(".cuts-item__overlay") !== null)).toBe(true);
    // 시드 클립 성격에 따라 2종 이상의 감정 리듬 프리셋이 실제 연결된다.
    const presets = new Set(players.map((player) => player.getAttribute("data-rhythm-preset")));
    expect(presets.size).toBeGreaterThanOrEqual(2);

    // 모션/더빙 옵션 변경이 실제 CutsPlayer 속성에 연결된다.
    fireEvent.click(screen.getByTestId("cuts-rea-motion-kling-pikaframes"));
    fireEvent.click(screen.getByTestId("cuts-rea-dub-audio2face-rhubarb"));
    expect(players[0]?.getAttribute("data-motion-engine")).toBe("kling-pikaframes");
    expect(players[0]?.getAttribute("data-dubbing-mode")).toBe("audio2face-rhubarb");
  });
});
