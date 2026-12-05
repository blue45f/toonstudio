// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { createDefaultStudioSaveProfile } from "../save-first/studio-save-profile";
import { studioProjectDefinitionFromSelection, studioProjectFormatFromLegacy, studioProjectFormatProfile } from "../studio-project-format-catalog";
import { createStudioProject } from "../studio-project-library-store";
import { StudioNewIntegratedPage } from "./StudioNewIntegratedPage";
import { StudioProjectLibraryCompactCard } from "./StudioProjectLibraryCompactCard";
import { StudioProjectLibraryResumeCard } from "./StudioProjectLibraryResumeCard";

const ROOT = process.cwd();

function readSource(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

describe("Studio entry vivid pigment & zero-slop contract", () => {
  it("resolves legacy four-cut entry links directly to the cuttoon format", () => {
    expect(studioProjectFormatFromLegacy("four-cut", "four-cut-classic")).toBe("cuttoon");
    expect(studioProjectFormatFromLegacy("four-cut", null)).toBe("cuttoon");
    expect(studioProjectFormatFromLegacy("webtoon", "webtoon-four-cut")).toBe("cuttoon");

    const { container } = render(
      <MemoryRouter initialEntries={["/studio/new?kind=four-cut&template=four-cut-classic"]}>
        <StudioNewIntegratedPage />
      </MemoryRouter>,
    );
    const cuttoonButton = container.querySelector<HTMLButtonElement>('[data-studio-create-format="cuttoon"]');
    expect(cuttoonButton?.getAttribute("aria-pressed")).toBe("true");
  });

  it("exposes data-project-format on ResumeCard and CompactCard and removes dead library CSS selectors", () => {
    const cuttoonProfile = studioProjectFormatProfile("cuttoon");
    const project = createStudioProject(window.localStorage, {
      id: "vivid-cuttoon",
      title: "컷툰 안료 테스트",
      kind: "webtoon",
      definition: studioProjectDefinitionFromSelection(cuttoonProfile, "serial", "storyboard", "solo"),
      createdAt: "2026-12-05T00:00:00.000Z",
    });
    const saveProfile = createDefaultStudioSaveProfile(project.id, { now: "2026-12-05T00:00:00.000Z" });

    const resumeView = render(
      <MemoryRouter>
        <StudioProjectLibraryResumeCard
          project={project}
          profile={saveProfile}
          authUserId={null}
          locale="ko"
          resumeHref="/studio/p/vivid-cuttoon"
          overviewHref="/studio/p/vivid-cuttoon/overview"
          onResume={() => {}}
          resumeSummary="1화 2컷"
        />
      </MemoryRouter>,
    );
    const resumeArticle = screen.getByRole("region", { name: "최근 작업 빠른 이어하기" });
    expect(resumeArticle.getAttribute("data-project-format")).toBe("cuttoon");
    expect(resumeView.container.querySelector('[data-studio-resume-format-chip="true"]')).toBeTruthy();
    resumeView.unmount();

    const compactView = render(
      <MemoryRouter>
        <StudioProjectLibraryCompactCard
          project={project}
          profile={saveProfile}
          authUserId={null}
          locale="ko"
          checked={false}
          temporary={false}
          localFileSaved={false}
          busy={false}
          continueHref="/studio/p/vivid-cuttoon"
          resumeSummary="1화 2컷"
          resumeExact
          overviewHref="/studio/p/vivid-cuttoon/overview"
          storageHref="/studio?view=storage&project=vivid-cuttoon"
          onToggle={() => {}}
          onTouch={() => {}}
          onOpenSave={() => {}}
          onSavePackage={() => {}}
          onDuplicate={() => {}}
          onArchive={() => {}}
          onTrash={() => {}}
        />
      </MemoryRouter>,
    );
    const compactArticle = compactView.container.querySelector("article");
    expect(compactArticle?.getAttribute("data-project-format")).toBe("cuttoon");

    const vividCss = readSource("apps/web/src/domains/creator/studio-shell/studio-project-library-vivid.css");
    expect(vividCss).toContain('[data-project-format="cuttoon"]');
    expect(vividCss).toContain('[data-fast-start-tone="draw"]');
    expect(vividCss).toContain('[data-fast-start-tone="character"]');
    expect(vividCss).toContain('[data-fast-start-tone="3d"]');
    expect(vividCss).toContain('[data-fast-start-tone="market"]');
    expect(vividCss).not.toMatch(/\[data-project-kind="comic"\]|\[data-project-kind="novel"\]/u);
    expect(vividCss).not.toMatch(/\.studio-vivid-start-top|\.studio-vivid-start-thumb/u);

    const mobileCss = readSource("apps/web/src/domains/creator/studio-shell/studio-project-library-mobile-first.css");
    const mobileBaseCss = mobileCss.split("@media (forced-colors: active)")[0] ?? mobileCss;
    expect(mobileBaseCss).not.toMatch(/\.studio-library-resume\s*\{[^}]*!important/su);
    expect(mobileBaseCss).not.toMatch(/\.studio-library-workspace \.studio-library-project-row\s*\{[^}]*!important/su);
  });

  it("removes dead purple CSS imports and maps Korean workspace names in StudioNewIntegratedPage", () => {
    const newPageSource = readSource("apps/web/src/domains/creator/studio-shell/StudioNewIntegratedPage.tsx");
    expect(newPageSource).not.toContain("studio-new-visual-first.css");
    expect(newPageSource).not.toContain("studio-new-visual-gallery.css");
    expect(newPageSource).not.toMatch(/\bfont-black\b/u);
    expect(newPageSource).toContain("웹툰 캔버스");
    expect(newPageSource).toContain("드로잉 캔버스");
  });

  it("keeps StudioModeProjectCreatePage <= 760 lines with zero font-black and two consolidated disclosure badges", () => {
    const createPageSource = readSource("apps/web/src/domains/creator/studio-shell/StudioModeProjectCreatePage.tsx");
    const lineCount = createPageSource.split("\n").length;
    expect(lineCount).toBeLessThanOrEqual(760);
    expect(createPageSource).not.toMatch(/\bfont-black\b/u);
    expect(createPageSource).toContain("StudioCreateQuickLaunchBar");

    const detailsMatches = createPageSource.match(/<details\b/gu) ?? [];
    expect(detailsMatches).toHaveLength(2);
  });

  it("eliminates spinners, raw colors, and typography slop from StudioProjectCardThumbnail and FormatPreview", () => {
    const thumbSource = readSource("apps/web/src/domains/creator/studio-shell/StudioProjectCardThumbnail.tsx");
    expect(thumbSource).not.toMatch(/\bLoaderCircle\b|\banimate-spin\b|\bfont-black\b|bg-black\/65|text-white|text-\[0\.62rem\]/u);
    expect(thumbSource).toContain('data-studio-thumbnail-skeleton="true"');

    const previewSource = readSource("apps/web/src/domains/creator/studio-shell/StudioProjectFormatPreview.tsx");
    expect(previewSource).not.toMatch(/\bfont-black\b|text-\[0\.5rem\]|text-\[0\.65rem\]/u);
    expect(previewSource).toContain("--format-pigment");

    const presetSource = readSource("apps/web/src/domains/creator/studio-shell/StudioCreateQuickPresetStrip.tsx");
    expect(presetSource).not.toMatch(/\bfont-black\b|<details\b/u);
  });

  it("defines all five --manual-* CSS tokens, bans Sparkles/900/10px, and unifies /learn pigments", () => {
    const manualCss = readSource("apps/web/src/domains/creator/manual/studio-manual.css");
    expect(manualCss).toContain("--manual-accent-soft:");
    expect(manualCss).toContain("--manual-ink:");
    expect(manualCss).toContain("--manual-muted:");
    expect(manualCss).toContain("--manual-line-strong:");
    expect(manualCss).toContain("--manual-bg:");
    expect(manualCss).not.toMatch(/font-weight:\s*900\b/u);
    expect(manualCss).not.toMatch(/font-size:\s*10px\b/u);
    expect(manualCss.split("\n").length).toBeLessThanOrEqual(780);

    const workbenchSource = readSource("apps/web/src/domains/creator/manual/ManualInteractiveWorkbench.tsx");
    const rolePlaybookSource = readSource("apps/web/src/domains/creator/manual/ManualRolePlaybookAndXray.tsx");
    expect(workbenchSource).not.toMatch(/\bSparkles\b/u);
    expect(rolePlaybookSource).not.toMatch(/\bSparkles\b/u);

    const manualHomeSource = readSource("apps/web/src/domains/creator/manual/ManualHomeView.tsx");
    expect(manualHomeSource).toContain('data-testid="manual-translator-disclosure"');
    expect(manualHomeSource).toContain("클립 스튜디오 · 포토샵 용어 변환표");

    const learnCss = readSource("apps/web/src/domains/learn/learning-hub.css");
    expect(learnCss.split("\n").length).toBeLessThanOrEqual(780);
    expect(learnCss).toContain("--spectrum-pigment-draw");
    expect(learnCss).toContain("--spectrum-pigment-3d");
    expect(learnCss).toContain("--spectrum-pigment-character");
    expect(learnCss).toContain("--spectrum-pigment-market");
    expect(learnCss).toContain("--spectrum-pigment-collab");
  });
});
