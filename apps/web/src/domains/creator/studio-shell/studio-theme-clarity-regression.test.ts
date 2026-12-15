import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = path.resolve(process.cwd(), "apps/web/src/domains/creator");

function readCreatorFile(relativePath: string): string {
  return readFileSync(path.join(ROOT, relativePath), "utf8");
}

describe("2D/3D Studio theme harmony and copy hygiene contracts", () => {
  it("keeps 2D cuttoon cinematic workspace CSS free of hardcoded dark hex/rgba overrides and glass blur", () => {
    const css = readCreatorFile("studio-cuttoon-editor/studio-cinematic-canvas.css");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
    expect(css).not.toContain("rgba(");
    expect(css).not.toContain("backdrop-filter");
    expect(css).toContain("var(--color-canvas)");
    expect(css).toContain("var(--color-panel)");
    expect(css).toContain("var(--color-card)");
    expect(css).toContain(':root[data-design-theme="contrast"]');
  });

  it("inherits global theme tokens in spatial-reader.css instead of forcing dark color-scheme by default", () => {
    const css = readCreatorFile("spatial/spatial-reader.css");
    const baseRule = css.slice(0, css.indexOf("}"));
    expect(baseRule).toContain("color-scheme: inherit");
    expect(baseRule).toContain("var(--color-canvas");
    expect(baseRule).not.toContain("color-scheme: dark");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
    expect(css).not.toContain("backdrop-filter");
    expect(css).toContain(':root[data-design-theme="contrast"] .spatial-reader');
    expect(css).toContain("@media (forced-colors: active)");
  });

  it("keeps studio-shell visual intro, context coach, empty state, and motion stage free of hardcoded dark hex overrides", () => {
    for (const rel of [
      "studio-shell/studio-asset-visual-intro.css",
      "studio-shell/studio-workspace-context-coach.css",
      "studio-shell/studio-project-library-empty-visual.css",
      "studio-shell/studio-interactive-motion-stage.css",
      "studio-shell/creator-workflow-surfaces.css",
      "studio-shell/quick-episode-allinone.css",
    ]) {
      const css = readCreatorFile(rel);
      expect(css, rel).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
      expect(css, rel).not.toContain("backdrop-filter");
    }
  });

  it("keeps bg3d panels and cards free of hardcoded #141415 / #54e7fa / #338FFF / #4cc38a / #e5484d classes", () => {
    const bg3dFiles = [
      "bg3d/StudioBg3dWebtoonBackgroundPicker.tsx",
      "bg3d/StudioBg3dBlenderFantasyWebtoonPanel.tsx",
      "bg3d/StudioBg3dSharedDatumProofingCard.tsx",
      "bg3d/StudioBg3dAtmosphericBokehDofCard.tsx",
      "bg3d/StudioBg3dEpisodeMacroScenarioBar.tsx",
      "bg3d/StudioBg3dWindDrapeContinuityCard.tsx",
      "bg3d/StudioBg3dSubgenreHeroPropsBar.tsx",
      "bg3d/StudioBg3dVrmWebGpuBinaryGuardCard.tsx",
      "bg3d/StudioBg3dDustLodCliffhangerCard.tsx",
      "bg3d/StudioBg3dArticulatedIkBridgeCard.tsx",
      "bg3d/StudioBg3dAftermathReadabilityCard.tsx",
      "bg3d/StudioBg3dDuoOtsCommandCard.tsx",
      "bg3d/StudioBg3dSlitGodRaySequenceCard.tsx",
    ];
    for (const rel of bg3dFiles) {
      const src = readCreatorFile(rel);
      expect(src, rel).not.toMatch(/#(?:141415|f2f2f3|54e7fa|338FFF|1f83ff|47c5ff|33ccff|4cc38a|e5484d)/iu);
    }
  });

  it("removes competitor trademark spam and REA jargon from promo, pdf-workbench, and bg3d background picker UI copy", () => {
    const promo = readCreatorFile("promo/StudioPromoPage.tsx");
    expect(promo).not.toContain("ArtCraft v0.41.0");
    expect(promo).not.toContain("OPUSCLIP");
    expect(promo).not.toContain("RUNWAY GEN-3");
    expect(promo).not.toContain("도파민");

    const pdf = readCreatorFile("pdf-workbench/PdfWorkbenchPage.tsx");
    expect(pdf).not.toContain("Clip Studio EX");
    expect(pdf).not.toContain("Affinity Publisher");
    expect(pdf).not.toContain("Adobe InDesign");
    expect(pdf).not.toContain("tracking-widest");

    const picker = readCreatorFile("bg3d/StudioBg3dWebtoonBackgroundPicker.tsx");
    expect(picker).not.toContain("REA 유사 서비스 역공학 프리셋");
    expect(picker).not.toContain("backdrop-blur-[15px]");
  });

  it("uses semantic bg-canvas/95 (zero pitch-black oklch) on BG3D startup gate and 3D loading overlays and hides 2D floating chrome behind them", () => {
    const bg3dGate = readCreatorFile("bg3d/StudioBg3dRetainedOwnerHost.tsx");
    expect(bg3dGate).toContain("bg-canvas/95");
    expect(bg3dGate).not.toContain("oklch(0.08_0.01_70");
    expect(bg3dGate).not.toContain("backdrop-blur-md");

    const stack = readCreatorFile("StudioThreeDPreviewPanelStack.tsx");
    expect(stack).not.toContain("oklch(0.08_0.01_70");
    expect(stack).toContain('data-studio-3d-loading-gate="true"');
    expect(stack).toContain("bg-canvas/95");

    const v2Css = readCreatorFile("studio-shell/studio-visual-identity-shell.css");
    expect(v2Css).toContain('[data-studio-3d-loading-gate="true"]:not([hidden])');
    expect(v2Css).toContain('[data-studio-vrm-dialog="true"]:not([hidden])');
    expect(v2Css).toContain('[data-studio-page-sequence-strip="true"]');
    expect(v2Css).toContain("bottom: 6.75rem");
  });

  it("guards /studio/immersive mobile dock clearance, decorative pointer-events-none, and /studio/assets landscape hero image ratio", () => {
    const immersive = readCreatorFile("spatial/StudioImmersiveHubPage.tsx");
    expect(immersive).toContain("pointer-events-none");
    expect(immersive).toContain("pb-[calc(6.5rem+env(safe-area-inset-bottom))]");
    expect(immersive).not.toContain("ToonStudio immersive");

    const visualIntro = readCreatorFile("studio-shell/StudioAssetVisualIntro.tsx");
    expect(visualIntro).toContain("/brand/atelier-editorial/hero-sunlit-atelier.webp");
    expect(visualIntro).not.toContain("character-blue.webp");
  });

  it("keeps /studio/new on canonical bg-canvas with mobile dock clearance, /studio/assets/characters/new focused on hero CTA, and StudioLazyPanelStack fx modal free of raw oklch/blur", () => {
    const createPage = readCreatorFile("studio-shell/StudioModeProjectCreatePage.tsx");
    expect(createPage).toContain("bg-canvas");
    expect(createPage).not.toContain("min-h-[calc(100vh-4rem)] bg-bg");
    expect(createPage).toContain("pb-[calc(6rem+env(safe-area-inset-bottom))]");

    const characterLanding = readCreatorFile("CharacterSculptLandingPage.tsx");
    expect(characterLanding).not.toContain("VibrantPageIdentityBanner");
    expect(characterLanding.indexOf("<CharacterShaperLandingHero")).toBeLessThan(
      characterLanding.indexOf("handleCopyStudioLink()"),
    );

    const lazyStack = readCreatorFile("StudioLazyPanelStack.tsx");
    expect(lazyStack).not.toContain("bg-[oklch(0.08_0.01_70/0.72)]");
    expect(lazyStack).not.toContain("backdrop-blur-sm");
  });
});
