import { readFileSync, readdirSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { TOONSTUDIO_PRIMARY_NAVIGATION } from "../../../shared/components/site-navigation";

const canvasWelcome = readFileSync(
  new URL("../canvas/StudioCinematicCanvasWelcome.tsx", import.meta.url),
  "utf8",
);
const canvasMethods = readFileSync(
  new URL("../canvas/StudioCanvasStartMethods.tsx", import.meta.url),
  "utf8",
);
const canvasCss = readFileSync(
  new URL("../studio-cuttoon-editor/studio-cinematic-canvas.css", import.meta.url),
  "utf8",
);
const canvasStartDockCss = readFileSync(
  new URL("../canvas/studio-canvas-start-dock.css", import.meta.url),
  "utf8",
);
const workspaceNavigation = readFileSync(
  new URL("../../../shared/components/workspace/WorkspaceNavigation.tsx", import.meta.url),
  "utf8",
);
const workspaceCss = readFileSync(
  new URL("../../../shared/components/workspace/workspace-appearance.css", import.meta.url),
  "utf8",
);
const iconDirectory = new URL(
  "../../../../public/brand/toonstudio-premium-icons/",
  import.meta.url,
);

const PREMIUM_ICON_NAMES = [
  "ai-director.webp",
  "analytics.webp",
  "assets.webp",
  "background.webp",
  "brush.webp",
  "canvas.webp",
  "character.webp",
  "collab.webp",
  "community.webp",
  "convert.webp",
  "create.webp",
  "cuts.webp",
  "discover.webp",
  "guide.webp",
  "home.webp",
  "learn.webp",
  "library.webp",
  "market.webp",
  "materials.webp",
  "mcp.webp",
  "messages.webp",
  "motion.webp",
  "music.webp",
  "notifications.webp",
  "poser.webp",
  "projects.webp",
  "promo.webp",
  "publish.webp",
  "ranking.webp",
  "sculpt.webp",
  "settings.webp",
  "space.webp",
  "spatial.webp",
  "story.webp",
  "team.webp",
  "templates.webp",
  "wallet.webp",
  "workflow.webp",
] as const;

/** 넓은 화면 왼쪽 레일의 다섯 목적지. WorkspaceNavigation의 WORKSPACE_RAIL_ITEMS와 한 쌍이다. */
const WORKSPACE_RAIL_IDS = ["workspace-home", "studio", "production", "explore", "community"] as const;

describe("ToonStudio premium visual flow contract", () => {
  it("ships the complete generated premium icon family", () => {
    expect(readdirSync(iconDirectory).filter((name) => name.endsWith(".webp")).sort()).toEqual(
      [...PREMIUM_ICON_NAMES].sort(),
    );
    for (const name of PREMIUM_ICON_NAMES) {
      expect(readFileSync(new URL(name, iconDirectory)).byteLength).toBeGreaterThan(1_000);
    }
  });

  it("keeps line icons and the ink rail in the global workspace navigation", () => {
    // 내 작업의 그림 위주 로비(생성 일러스트 카드 7종)와 제작 바로가기 묶음은 지웠다. 제작 경로는 선 아이콘 메뉴가 맡는다.
    // 왼쪽 레일은 '전체'를 뺀 주 메뉴 다섯 목적지이고, 모두 일관된 선 아이콘과 수직 잉크 레일을 갖는다.
    expect(TOONSTUDIO_PRIMARY_NAVIGATION.map((item) => item.id)).toEqual([...WORKSPACE_RAIL_IDS, "all-menu"]);
    expect(workspaceNavigation).toContain('TOONSTUDIO_PRIMARY_NAVIGATION.filter((item) => item.id !== "all-menu")');
    expect(workspaceNavigation).not.toMatch(/id:\s*"shortcut-[\w-]+"/u);
    expect(TOONSTUDIO_PRIMARY_NAVIGATION.every((item) => Boolean(item.icon))).toBe(true);
    expect(workspaceNavigation).toContain("workspace-nav-line-icon");
    expect(workspaceNavigation).toContain('className="workspace-nav-ink"');
    expect(workspaceCss).toContain(".workspace-nav-visual>.workspace-nav-line-icon");
    expect(workspaceCss).toContain(".workspace-nav-ink");
  });

  it("turns the blank canvas into a mode and scene-led webtoon start flow", () => {
    // 접힌 입구에서 지연 로딩한 선택지에도 모든 모드·장면이 보존되어야 한다.
    expect(canvasWelcome).toContain('import("./StudioCanvasStartMethods")');
    expect(canvasWelcome).toContain("<StartMethodsBoundary");
    expect(canvasMethods.match(/data-canvas-start-mode/gu)).toHaveLength(1);
    expect(canvasMethods.match(/id: "(romance|sf|action|fantasy|daily|horror)"/gu)).toHaveLength(6);
    expect(canvasStartDockCss).toContain(".studio-cinematic-canvas-welcome__scene-strip");
    expect(canvasStartDockCss).toContain("body:has([data-studio-cinematic-canvas-welcome");
  });

  it("preserves reduced-motion, high-contrast, and mobile-safe presentation", () => {
    expect(canvasCss).toContain("@media(prefers-reduced-motion:reduce)");
    expect(canvasCss).toContain("@media(forced-colors:active)");
    // 강제 색상 모드는 그림을 숨기므로 레일 만들기 버튼은 이름 글자를 다시 보여 줘야 빈 칸이 되지 않는다.
    expect(canvasCss).toMatch(/@media\(forced-colors:active\)\{\s*\.studio-creation-mode-trigger__copy\{display:grid/u);
    expect(canvasStartDockCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(canvasStartDockCss).toContain("@media (forced-colors: active)");
    // 시작 도크는 화면 고정 오버레이가 아니라 캔버스 뷰포트 안에 머물러 모바일 크롬과 안전 영역을 가리지 않는다.
    expect(canvasStartDockCss).toMatch(/\.studio-canvas-start \{\n {2}--start-line[^}]*position: absolute;/u);
    expect(canvasStartDockCss).not.toContain("position: fixed");
    expect(canvasStartDockCss).toContain("@media (max-width: 63.999rem)");
  });
});
