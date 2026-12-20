// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCreationModeLauncher } from "../workspace/StudioCreationModeLauncher";
import { StudioWorkModeBar } from "../project/StudioWorkModeBar";
import { StudioWorkspaceLibraryEmptyState } from "../workspace/StudioWorkspaceLibraryEmptyState";
import { ProductionLandingPage } from "../production-hub/ProductionLandingPage";

const ROOT = process.cwd();

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("에디터 44px 상단 크롬 및 프로덕션 허브 비비드 계약", () => {
  it("StudioDrawingClarity.css가 1280px 5단계 안료 스위처·5대 안료 매핑·44px 단일 높이·순증가 0건을 보장한다", () => {
    const css = readRepoFile(
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioDrawingClarity.css",
    );

    expect(css.split("\n").length).toBeLessThanOrEqual(1085);
    expect(css).toContain(
      "@media(min-width:1280px){.studio-drawing-workflow-switcher{display:inline-flex}}",
    );
    const inlineMenuWidths = "(min-width:1240px) and (max-width:1279px),(min-width:2000px)";
    expect(css).toContain(`@media${inlineMenuWidths}{.studio-drawing-classic-menubar{display:inline-flex}}`);
    expect(css).toContain(
      `@media ${inlineMenuWidths}{.studio-drawing-clarity-header [data-studio-menu-narrow-only="true"]{display:none}}`,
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
      ".studio-drawing-workflow-step[data-studio-workflow-stage=review]{--stage-ink:var(--spectrum-pigment-collab,var(--color-warn))}",
    );
    expect(css).toContain(
      ".studio-drawing-workflow-step[data-studio-workflow-stage=export]{--stage-ink:var(--spectrum-pigment-market,var(--color-good))}",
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
});
