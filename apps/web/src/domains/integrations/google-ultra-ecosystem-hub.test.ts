import { describe, expect, it } from "vitest";

import {
  buildColabNotebookDownload,
  buildDeepResearchComparePrompt,
  buildFlowMusicMoodPrompt,
  buildFlowMusicTwoPassMasteringCommand,
  buildNotebookLmStoryBiblePack,
  COLAB_NOTEBOOK_RECIPES,
  FLOW_MUSIC_16_MOODS,
  GOOGLE_ULTRA_HUB_POLICY,
  GOOGLE_ULTRA_WALLETS,
} from "./google-ultra-ecosystem-hub";

describe("google-ultra-ecosystem-hub", () => {
  it("enforces strict plan-only policy and separates all 6 Google AI Ultra wallets", () => {
    expect(GOOGLE_ULTRA_HUB_POLICY.executionMode).toBe("plan-only");
    expect(GOOGLE_ULTRA_HUB_POLICY.accountVerified).toBe(false);
    expect(GOOGLE_ULTRA_HUB_POLICY.billingGuardEnforced).toBe(false);

    expect(GOOGLE_ULTRA_WALLETS).toHaveLength(6);
    expect(GOOGLE_ULTRA_WALLETS.map((w) => w.id)).toEqual([
      "flow-video",
      "flow-image",
      "flow-music",
      "ai-studio-gemini-api",
      "colab-compute",
      "notebooklm-deep-research",
    ]);

    for (const wallet of GOOGLE_ULTRA_WALLETS) {
      expect(wallet.officialUrl.startsWith("https://")).toBe(true);
      expect(wallet.docsUrl.startsWith("https://")).toBe(true);
    }
    const flowImage = GOOGLE_ULTRA_WALLETS.find((w) => w.id === "flow-image")!;
    expect(flowImage.allowanceBadgeKo).toContain("0");
    const flowMusic = GOOGLE_ULTRA_WALLETS.find((w) => w.id === "flow-music")!;
    expect(flowMusic.allowanceBadgeKo).toContain("30,000");
    const colab = GOOGLE_ULTRA_WALLETS.find((w) => w.id === "colab-compute")!;
    expect(colab.allowanceBadgeKo).toContain("2,000");
  });

  it("generates valid nbformat 4.5 .ipynb notebooks and runnable .py scripts with zero hardcoded secrets", () => {
    expect(COLAB_NOTEBOOK_RECIPES).toHaveLength(3);
    for (const recipe of COLAB_NOTEBOOK_RECIPES) {
      const bundle = buildColabNotebookDownload(recipe.id);
      expect(bundle.filename).toMatch(/\.ipynb$/u);
      expect(bundle.pythonFilename).toMatch(/\.py$/u);

      const parsed = JSON.parse(bundle.jsonText) as {
        nbformat: number;
        nbformat_minor: number;
        cells: Array<{ cell_type: string; source: string[] }>;
      };
      expect(parsed.nbformat).toBe(4);
      expect(parsed.nbformat_minor).toBe(5);
      expect(parsed.cells.length).toBeGreaterThanOrEqual(2);
      expect(parsed.cells.some((c) => c.cell_type === "markdown")).toBe(true);
      expect(parsed.cells.some((c) => c.cell_type === "code")).toBe(true);
      expect(bundle.jsonText).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/u);
      expect(bundle.pythonScript).toContain("#!/usr/bin/env python3");
    }

    const emb = buildColabNotebookDownload("catalog-embeddings");
    expect(emb.jsonText).toContain("userdata.get('GEMINI_API_KEY')");
    expect(emb.jsonText).toContain("gemini-embedding-001");
  });

  it("builds NotebookLM Story Bible markdown pack and Deep Research /compare/studio audit prompt", () => {
    const bible = buildNotebookLmStoryBiblePack({
      projectTitle: "별빛 아틀리에",
      genre: "로맨스판타지",
      episodeCount: 24,
    });
    expect(bible.filename).toContain("notebooklm-story-bible.md");
    expect(bible.markdown).toContain("# 별빛 아틀리에");
    expect(bible.markdown).toContain("24화");
    expect(bible.audioOverviewPromptKo).toContain("Audio Overview");

    const enBible = buildNotebookLmStoryBiblePack({
      projectTitle: "Starlight Atelier",
      genre: "Fantasy Romance",
      episodeCount: 24,
    });
    expect(enBible.audioOverviewPromptEn).not.toMatch(/[가-힣]/u);

    const research = buildDeepResearchComparePrompt("2026-12-20");
    expect(research.targetRoute).toBe("/compare/studio");
    for (const tool of ["Clip Studio Paint", "Krita", "ibisPaint", "Photoshop", "Procreate"]) {
      expect(research.promptKo).toContain(tool);
      expect(research.promptEn).toContain(tool);
    }
    expect(research.promptEn).not.toMatch(/[가-힣]/u);
  });

  it("provides all 16 Flow Music (Lyria 4) moods and -14 LUFS 2-pass FFmpeg mastering commands", () => {
    expect(FLOW_MUSIC_16_MOODS).toHaveLength(16);
    const uniqueIds = new Set(FLOW_MUSIC_16_MOODS.map((m) => m.id));
    expect(uniqueIds.size).toBe(16);

    const koResult = buildFlowMusicMoodPrompt("murim-duel", { durationSeconds: 60, voiceoverHeadroom: true, lang: "ko" });
    expect(koResult.promptEn).toContain("Lyria 4");
    expect(koResult.promptEn).toContain("60s");
    expect(koResult.promptEn).toContain("300Hz-2.5kHz");
    expect(koResult.ffmpegTwoPassCommand).toContain("loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json");
    expect(koResult.ffmpegTwoPassCommand).toContain("linear=true");

    const enCmd = buildFlowMusicTwoPassMasteringCommand("in.wav", "out.mp3", "en");
    expect(enCmd).not.toMatch(/[가-힣]/u);
    expect(enCmd).toContain("loudnorm=I=-14");
  });
});
