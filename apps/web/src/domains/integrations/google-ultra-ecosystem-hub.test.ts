import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildColabNotebookDownload,
  buildDeepResearchComparePrompt,
  buildFlowMusicMoodPrompt,
  buildFlowMusicTwoPassMasteringCommand,
  buildGdpCreditClaimChecklist,
  buildGeminiCliToonstudioMcpConfig,
  buildNotebookLmStoryBiblePack,
  COLAB_NOTEBOOK_RECIPES,
  FLOW_MUSIC_16_MOODS,
  GOOGLE_ULTRA_HUB_POLICY,
  GOOGLE_ULTRA_WALLETS,
} from "./google-ultra-ecosystem-hub";

describe("google-ultra-ecosystem-hub", () => {
  it("enforces strict plan-only policy and separates all 8 Google AI Ultra benefit lanes", () => {
    expect(GOOGLE_ULTRA_HUB_POLICY.executionMode).toBe("plan-only");
    expect(GOOGLE_ULTRA_HUB_POLICY.accountVerified).toBe(false);
    expect(GOOGLE_ULTRA_HUB_POLICY.billingGuardEnforced).toBe(false);
    expect(GOOGLE_ULTRA_HUB_POLICY.checkedOn).toBe("2026-12-21");

    expect(GOOGLE_ULTRA_WALLETS).toHaveLength(8);
    expect(GOOGLE_ULTRA_WALLETS.map((w) => w.id)).toEqual([
      "flow-video",
      "flow-image",
      "flow-music",
      "ai-studio-gemini-api",
      "gdp-cloud-credits",
      "gemini-cli-agy-mcp",
      "colab-compute",
      "ondevice-nano-notebooklm",
    ]);

    const expectedVisualPaths = [
      "/brand/atelier-editorial/ultra-wallet-flow-video.webp",
      "/brand/atelier-editorial/ultra-wallet-flow-image.webp",
      "/brand/atelier-editorial/ultra-wallet-flow-music.webp",
      "/brand/atelier-editorial/ultra-wallet-ai-studio.webp",
      "/brand/atelier-editorial/ultra-wallet-gdp-cloud.webp",
      "/brand/atelier-editorial/ultra-wallet-gemini-cli.webp",
      "/brand/atelier-editorial/ultra-wallet-colab-gpu.webp",
      "/brand/atelier-editorial/ultra-wallet-nano-notebooklm.webp",
    ];
    expect(GOOGLE_ULTRA_WALLETS.map((w) => w.visualPath)).toEqual(expectedVisualPaths);

    for (const wallet of GOOGLE_ULTRA_WALLETS) {
      expect(wallet.officialUrl.startsWith("https://")).toBe(true);
      expect(wallet.docsUrl.startsWith("https://")).toBe(true);
      expect(wallet.visualPath).toMatch(/^\/brand\/atelier-editorial\/ultra-wallet-[a-z-]+\.webp$/u);
      expect(wallet.toonstudioUseKo.length).toBeLessThanOrEqual(38);
      expect(wallet.toonstudioUseEn.length).toBeLessThanOrEqual(55);
      const enText = [wallet.nameEn, wallet.allowanceBadgeEn, wallet.isolationRuleEn, wallet.toonstudioUseEn, wallet.ctaEn, wallet.docsLabelEn].join(" ");
      expect(enText).not.toMatch(/[가-힣]/u);
    }
    const flowImage = GOOGLE_ULTRA_WALLETS.find((w) => w.id === "flow-image")!;
    expect(flowImage.allowanceBadgeKo).toContain("0");
    expect(flowImage.nameEn).toContain("Whisk");
    const flowMusic = GOOGLE_ULTRA_WALLETS.find((w) => w.id === "flow-music")!;
    expect(flowMusic.allowanceBadgeKo).toContain("30,000");
    const gdp = GOOGLE_ULTRA_WALLETS.find((w) => w.id === "gdp-cloud-credits")!;
    expect(gdp.allowanceBadgeEn).toContain("$10/mo");
    expect(gdp.allowanceBadgeEn).toContain("$40/mo");
    expect(gdp.allowanceBadgeEn).toContain("$100/mo");
    const cli = GOOGLE_ULTRA_WALLETS.find((w) => w.id === "gemini-cli-agy-mcp")!;
    expect(cli.allowanceBadgeEn).toContain("useG1Credits: false");
    expect(cli.toonstudioUseEn).toContain("tools/toonstudio-mcp/server.mjs");
    const colab = GOOGLE_ULTRA_WALLETS.find((w) => w.id === "colab-compute")!;
    expect(colab.allowanceBadgeKo).toContain("2,000");
    const nano = GOOGLE_ULTRA_WALLETS.find((w) => w.id === "ondevice-nano-notebooklm")!;
    expect(nano.allowanceBadgeEn).toContain("$0");
  });

  it("generates valid nbformat 4.5 .ipynb notebooks and runnable .py scripts for all 4 Colab recipes with zero hardcoded secrets", () => {
    expect(COLAB_NOTEBOOK_RECIPES).toHaveLength(4);
    for (const recipe of COLAB_NOTEBOOK_RECIPES) {
      expect(recipe.summaryKo.length).toBeLessThanOrEqual(38);
      expect(recipe.summaryEn.length).toBeLessThanOrEqual(55);
      expect(recipe.summaryEn).not.toMatch(/[가-힣]/u);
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
      expect(bundle.jsonText).not.toMatch(/\/Users\//u);
      expect(bundle.pythonScript).toContain("#!/usr/bin/env python3");
    }

    const emb = buildColabNotebookDownload("catalog-embeddings");
    expect(emb.jsonText).toContain("userdata.get('GEMINI_API_KEY')");
    expect(emb.jsonText).toContain("gemini-embedding-001");

    const ocr = buildColabNotebookDownload("ocr-balloon-translator");
    expect(ocr.filename).toBe("toonstudio-webtoon-ocr-balloon-translator.ipynb");
    expect(ocr.jsonText).toContain("userdata.get('GEMINI_API_KEY')");
    expect(ocr.jsonText).toContain("gemini-2.5-flash");
    expect(ocr.jsonText).toContain("375");
  });

  it("matches all cells, metadata, and runnable source code of tools/colab/*.ipynb for every Colab download", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../../../../..");
    for (const recipe of COLAB_NOTEBOOK_RECIPES) {
      const canonical = JSON.parse(readFileSync(path.join(repoRoot, recipe.repoPath), "utf8")) as {
        nbformat: number;
        nbformat_minor: number;
        metadata: Record<string, unknown>;
        cells: Array<{ cell_type: string; id: string; source: string[] }>;
      };
      const generated = JSON.parse(buildColabNotebookDownload(recipe.id).jsonText) as typeof canonical;

      expect(generated.nbformat).toBe(canonical.nbformat);
      expect(generated.nbformat_minor).toBe(canonical.nbformat_minor);
      expect(generated.metadata).toEqual(canonical.metadata);
      expect(generated.cells).toHaveLength(canonical.cells.length);
      expect(generated.cells.length).toBeGreaterThanOrEqual(8);

      for (const [idx, expectedCell] of canonical.cells.entries()) {
        const actualCell = generated.cells[idx]!;
        expect(actualCell.cell_type).toBe(expectedCell.cell_type);
        expect(actualCell.id).toBe(expectedCell.id);
        const actualText = expectedCell.id === "ocr-install"
          ? actualCell.source.join("").replaceAll("userdata.get('GEMINI_API_KEY')", 'userdata.get("GEMINI_API_KEY")')
          : actualCell.source.join("");
        expect(actualText).toBe(expectedCell.source.join(""));
      }
    }
  });

  it("builds Gemini CLI + ToonStudio MCP settings.json and GDP credit claim checklists without personal paths or secrets", () => {
    const koConfig = buildGeminiCliToonstudioMcpConfig("ko");
    const enConfig = buildGeminiCliToonstudioMcpConfig("en");
    expect(koConfig.targetPath).toBe(".gemini/settings.json");
    expect(koConfig.jsonText).toContain("${WORKSPACE_ROOT}/tools/toonstudio-mcp/server.mjs");
    expect(koConfig.jsonText).not.toMatch(/\/Users\/|AIza[0-9A-Za-z_-]{20,}/u);
    const parsedSettings = JSON.parse(koConfig.jsonText) as {
      mcpServers: { toonstudio: { command: string; args: string[] } };
    };
    expect(parsedSettings.mcpServers.toonstudio.command).toBe("node");
    expect(parsedSettings.mcpServers.toonstudio.args[0]).toBe("${WORKSPACE_ROOT}/tools/toonstudio-mcp/server.mjs");
    expect(enConfig.agyVerifyCommand).toContain("useG1Credits: false");
    expect([enConfig.jsonText, enConfig.agyVerifyCommand, enConfig.note].join(" ")).not.toMatch(/[가-힣]/u);

    const koGdp = buildGdpCreditClaimChecklist("ko");
    const enGdp = buildGdpCreditClaimChecklist("en");
    expect(koGdp.tiersSummary).toContain("$10");
    expect(koGdp.tiersSummary).toContain("$40");
    expect(koGdp.tiersSummary).toContain("$100");
    expect(koGdp.steps).toHaveLength(4);
    expect(enGdp.clipboardText).toContain("12-month");
    expect(enGdp.clipboardText).toContain("overage");
    expect(enGdp.clipboardText).not.toMatch(/[가-힣]/u);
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
