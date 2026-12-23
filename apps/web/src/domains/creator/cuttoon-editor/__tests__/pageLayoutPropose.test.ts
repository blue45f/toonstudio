import { describe, expect, it, vi } from "vitest";

import { createEditor } from "../createEditor";
import type { ScenarioPreviewItem } from "../../workspace/scenario-layout";
import type { TgToTdExportPackage } from "../../ai/story-cut-splitter-suite";
import type { StudioAiComicComposerHandoff } from "../../ai/studio-ai-comic-composer-handoff";
import { createTestCommandPorts } from "./commandBus.test";

const SAMPLE_ITEMS: ScenarioPreviewItem[] = [
  {
    frame: { x: 24, y: 24, width: 752, height: 500 },
    bubbles: [
      { type: "bubble", variant: "speech", text: "첫 대사", x: 100, y: 80, width: 220, height: 90, fill: "#ffffff", textFill: "#111111", rotation: 0 },
    ],
    beatType: "setup",
    summary: "옥상 장면",
    imagePrompt: "rooftop sunset",
    dialogue: "하늘: 첫 대사",
    aspect: "landscape",
  },
];

describe("page.layout.propose unified transaction (5 entrypoints)", () => {
  it("applies scenario-preview onto current-page or new-page and honors page lock only on current-page", () => {
    const ports = createTestCommandPorts({
      document: {
        ...createTestCommandPorts().document,
        isPageEditLocked: () => true,
      },
    });
    const editor = createEditor({ commandPorts: ports, enableTestTap: true });

    const lockedResult = editor.commands.dispatch("page.layout.propose", {
      source: "scenario-preview",
      target: "current-page",
      items: SAMPLE_ITEMS,
      nextCanvasH: 1400,
      textAiProvenance: null,
    });
    expect(lockedResult).toMatchObject({ ok: false });
    expect(ports.ui.setScenarioError).toHaveBeenCalled();

    const newPageResult = editor.commands.dispatch("page.layout.propose", {
      source: "scenario-preview",
      target: "new-page",
      items: SAMPLE_ITEMS,
      nextCanvasH: 1400,
      textAiProvenance: null,
    });
    expect(newPageResult).toMatchObject({ ok: true });
    expect(ports.document.commitPages).toHaveBeenCalledTimes(1);
    expect(ports.document.setCurrentPageId).toHaveBeenCalledTimes(1);
    expect(ports.ui.clearScenarioDraft).toHaveBeenCalledTimes(1);
    editor.dispose();
  });

  it("handles scenario-handoff both in preview and immediate commit mode", () => {
    const ports = createTestCommandPorts();
    const editor = createEditor({ commandPorts: ports });
    const handoff: StudioAiComicComposerHandoff = {
      version: 1,
      source: "episode-production-director",
      episodeTitle: "1화",
      storyText: "장면 1",
      characterDescription: "하늘",
      variants: 1,
      modeLabel: "빠른 콘티",
      totalCuts: 1,
      projectedOutputCount: 1,
      generationWorkUnits: 1,
      scenes: [{ sourceSceneNumber: 1, sourceCutNumber: 1, imagePrompt: "classroom morning", dialogue: "안녕!" }],
    };

    const previewRes = editor.commands.dispatch("page.layout.propose", {
      source: "scenario-handoff",
      handoff,
    });
    expect(previewRes).toMatchObject({ ok: true });
    expect(ports.ui.applyScenarioHandoffPreview).toHaveBeenCalledWith(handoff);

    const immediateRes = editor.commands.dispatch("page.layout.propose", {
      source: "scenario-handoff",
      target: "new-page",
      handoff,
      commitImmediately: true,
    });
    expect(immediateRes).toMatchObject({ ok: true });
    expect(ports.document.commitPages).toHaveBeenCalledTimes(1);
    editor.dispose();
  });

  it("handles storyboard-import by appending panels and selecting firstPageId", () => {
    const ports = createTestCommandPorts();
    const editor = createEditor({ commandPorts: ports });
    const story: TgToTdExportPackage = {
      storyId: "story-1",
      storyTitle: "겨울 컷",
      deepLinkUrl: "https://toonstudio.invalid/story/1",
      totalCuts: 1,
      totalCreditCost: 0,
      cuts: [
        {
          cutNumber: 1,
          markerCode: "C01",
          storyboardContent: "주인공이 하늘을 본다.",
          characterNames: ["하늘"],
          recommendedPose: "standing",
          recommendedExpression: "calm",
          cameraShotSize: "BustShot",
          cameraAngle: "EyeLevelAngle",
          cameraPosition: "Front",
          cameraLens: "Standard",
          backgroundPreset: "sky",
          lightingPreset: "Ambient",
          cutPrompt: "anime rooftop",
          creditCost: 0,
        },
      ],
    };

    const result = editor.commands.dispatch("page.layout.propose", {
      source: "storyboard-import",
      story,
      canvasWidth: 800,
    });
    expect(result).toMatchObject({ ok: true });
    expect(ports.document.commitPages).toHaveBeenCalledTimes(1);
    expect(ports.document.setCurrentPageId).toHaveBeenCalledTimes(1);
    editor.dispose();
  });

  it("unifies template-layout, panel-layout, and quick-comic onto atomic commit", () => {
    const ports = createTestCommandPorts();
    const editor = createEditor({ commandPorts: ports });

    const templateRes = editor.commands.dispatch("page.layout.propose", {
      source: "template-layout",
      template: { id: "t-2cut", label: "2컷", hint: "기본 2컷", frames: [], canvasH: 1600 },
      elements: [],
      canvasH: 1600,
    });
    expect(templateRes).toMatchObject({ ok: true });
    expect(ports.document.setCanvasH).toHaveBeenCalledWith(1600);

    const panelRes = editor.commands.dispatch("page.layout.propose", {
      source: "panel-layout",
      layout: { id: "grid-2", label: "2분할", labelEn: "Layout", hint: "세로 2분할", hintEn: "", canvasH: 1500, frames: [] },
      elements: [],
      canvasH: 1500,
    });
    expect(panelRes).toMatchObject({ ok: true });

    const quickComicRes = editor.commands.dispatch("page.layout.propose", {
      source: "quick-comic",
      target: "replace-current",
      mode: "example",
      elements: [],
      canvasH: 1280,
      theme: "soft",
      closeDialog: "quick-start",
    });
    expect(quickComicRes).toMatchObject({ ok: true });
    expect(ports.document.setWebtoonTheme).toHaveBeenCalledWith("soft");
    expect(ports.ui.dismissQuickStart).toHaveBeenCalledTimes(1);
    editor.dispose();
  });

  it("blocks writes cleanly when collaboration lock is active", () => {
    const setError = vi.fn();
    const ports = createTestCommandPorts({
      document: {
        ...createTestCommandPorts().document,
        isCollaborationLocked: () => true,
        getCollaborationLockMessage: () => "읽기 전용 세션이에요.",
      },
      feedback: { setError, announce: vi.fn() },
    });
    const editor = createEditor({ commandPorts: ports });
    const res = editor.commands.dispatch("page.layout.propose", {
      source: "quick-comic",
      target: "replace-current",
      mode: "quick-comic",
      elements: [],
    });
    expect(res).toEqual({ ok: false, reason: "읽기 전용 세션이에요." });
    expect(setError).toHaveBeenCalledWith("읽기 전용 세션이에요.");
    editor.dispose();
  });
});
