import { describe, expect, it } from "vitest";

import type { DialoguePageLike } from "./studio-dialogue-batch";
import {
  reconcileScriptWithCanvasEdits,
  seedPanelsFromScript,
} from "./studio-script-to-panels-seed";
import {
  autoStyleSfxElementsInPages,
  buildKonvaCurvedSfxElement,
  buildSfxElementSvgPathData,
  inferCameraShotFromDirection,
  isSfxTextElement,
  recommendCutSfxCurvePreset,
} from "./studio-sfx-shot-curve-seed";

describe("studio-sfx-shot-curve-seed — camera-shot & emotion curved Konva SFX engine", () => {
  it("infers canonical shot codes from explicit codes and Korean storyboard direction notes", () => {
    expect(inferCameraShotFromDirection("컷 3 · 역전 선언 · LOW")).toBe("LOW");
    expect(inferCameraShotFromDirection("정면 익스트림 클로즈업 눈동자 반사")).toBe("ECU");
    expect(inferCameraShotFromDirection("하이앵글 부감 와이드")).toBe("HIGH");
    expect(inferCameraShotFromDirection("어깨 너머 시선 교차")).toBe("OTS");
    expect(inferCameraShotFromDirection("익스트림 와이드 전경")).toBe("EWS");
    expect(inferCameraShotFromDirection("")).toBe("MS");
  });

  it("recommends distinct curved TextPath shapes and SFX_LIBRARY presets matched to shot & emotion keywords", () => {
    const lowImpact = recommendCutSfxCurvePreset({
      cameraShotCode: "LOW",
      dialogueKind: "shout",
      dialogueText: "봉인문이 박살 났어!",
    });
    expect(lowImpact.resolvedShotCode).toBe("LOW");
    expect(lowImpact.primaryPreset.id).toBe("sfx-kwakwang");
    expect(lowImpact.textPath.shape).toBe("arcUp");
    expect(lowImpact.textPath.curve).toBeGreaterThanOrEqual(80);
    expect(lowImpact.candidates).toHaveLength(3);

    const ecuLantern = recommendCutSfxCurvePreset({
      cameraShotCode: "CU",
      dialogueKind: "speech",
      dialogueText: "봉인된 등불이 푸른빛으로 깨어났어!",
    });
    expect(ecuLantern.primaryPreset.id).toBe("sfx-banjjak");
    expect(ecuLantern.textPath.shape).toBe("circleUp");

    const ecuHeartbeat = recommendCutSfxCurvePreset({
      cameraShotCode: "ECU",
      dialogueKind: "thought",
      dialogueText: "심장이 미친 듯이 두근거린다.",
    });
    expect(ecuHeartbeat.primaryPreset.id).toBe("sfx-dugun");
    expect(ecuHeartbeat.textPath.shape).toBe("wave");
  });

  it("places curved Konva SFX elements without overlapping occupied speech balloons and generates valid SVG path data", () => {
    const frame = { x: 48, y: 120, width: 624, height: 560 };
    const occupied = [
      { x: 320, y: 440, width: 320, height: 120 }, // occupies bottom-right
      { x: 320, y: 140, width: 320, height: 120 }, // occupies top-right
    ];
    const sfxEl = buildKonvaCurvedSfxElement({
      elementId: "sfx-1",
      frameElementId: "frame-1",
      frame,
      occupiedBoxes: occupied,
      recommendationInput: {
        cameraShotCode: "LOW",
        dialogueText: "우르릉 땅이 울린다",
      },
    });

    expect(isSfxTextElement(sfxEl)).toBe(true);
    expect(sfxEl.sfxPresetId).toBeTruthy();
    expect(sfxEl.strokeWidth).toBeGreaterThanOrEqual(4);
    expect(sfxEl.textPath?.shape).not.toBe("none");
    // Should choose bottom-left / left side to avoid right-side bubbles
    expect(sfxEl.x!).toBeLessThan(200);

    const svgPath = buildSfxElementSvgPathData(sfxEl);
    expect(svgPath.startsWith("M 0 ")).toBe(true);
    expect(svgPath.includes("NaN")).toBe(false);
  });

  it("seeds explicit script SFX lines & per-cut sfxPresetByCut as Konva curved TextPath elements and preserves manual curve edits on reconcile", () => {
    const script = [
      "[컷 1 - 로우 앵글 역전 컷]",
      "효과음: 콰광!",
      "민수: 저기 봉인문이 열렸어!",
      "",
      "[컷 2 - 익스트림 클로즈업]",
      "서연(생각): 심장이 멈출 것 같아.",
    ].join("\n");

    const seeded = seedPanelsFromScript(script, {
      canvasWidth: 720,
      sfxPresetByCut: { 2: "sfx-dugun" },
      sfxShapeByCut: { 2: "wave" },
    });

    const cut1Sfx = seeded.pages[0]!.elements.find((el) => el.id.includes("dlg-1-1"))!;
    expect(isSfxTextElement(cut1Sfx)).toBe(true);
    expect(cut1Sfx.sfxPresetId).toBe("sfx-kwakwang");
    expect(cut1Sfx.textPath?.shape).toBe("arcUp");

    const cut2InjectedSfx = seeded.pages[0]!.elements.find((el) => el.id.includes("-sfx-2"))!;
    expect(isSfxTextElement(cut2InjectedSfx)).toBe(true);
    expect(cut2InjectedSfx.sfxPresetId).toBe("sfx-dugun");
    expect(cut2InjectedSfx.textPath?.shape).toBe("wave");

    // Artist changes Cut 1 SFX curve shape to 'circleUp' on canvas -> preserved across reconcile
    const editedPages: readonly DialoguePageLike[] = seeded.pages.map((p) => ({
      ...p,
      elements: p.elements.map((el) =>
        el.id === cut1Sfx.id ? { ...el, textPath: { shape: "circleUp", curve: 72 } } : el,
      ),
    }));

    const reconciled = reconcileScriptWithCanvasEdits(
      seeded,
      `${script}\n\n[컷 3 - 와이드]\n민수: 어서 가자!`,
      editedPages,
      { canvasWidth: 720, sfxPresetByCut: { 2: "sfx-dugun" }, sfxShapeByCut: { 2: "wave" } },
    );
    const preservedCut1Sfx = reconciled.pages[0]!.elements.find((el) => el.id === cut1Sfx.id)!;
    expect(preservedCut1Sfx.textPath?.shape).toBe("circleUp");
    expect(preservedCut1Sfx.textPath?.curve).toBe(72);
  });

  it("upgrades plain text SFX and injects missing cut SFX via autoStyleSfxElementsInPages while respecting locked layers", () => {
    const pages: readonly DialoguePageLike[] = [
      {
        id: "p-sfx",
        groups: [{ id: "g-lock", name: "잠금", locked: true }],
        elements: [
          { id: "f-1", type: "frame", name: "컷 1 · LOW", order: 1, x: 48, y: 120, width: 624, height: 520 },
          { id: "t-sfx-plain", type: "text", name: "효과음 1-1", frameId: "f-1", x: 90, y: 160, width: 220, height: 60, text: "쾅!" },
          { id: "t-sfx-locked", type: "text", name: "효과음 잠금", groupId: "g-lock", frameId: "f-1", x: 90, y: 260, width: 220, height: 60, text: "잠김" },
          { id: "f-2", type: "frame", name: "컷 2 · ECU", order: 2, x: 48, y: 760, width: 624, height: 520 },
          { id: "f-3", type: "frame", name: "컷 3 · CU", locked: true, order: 3, x: 48, y: 1400, width: 624, height: 520 },
          { id: "b-2", type: "bubble", variant: "thought", name: "서연 대사", frameId: "f-2", x: 100, y: 810, width: 300, height: 96, text: "등불이 빛나고 있어!" },
        ],
      },
    ];

    const result = autoStyleSfxElementsInPages(pages, {
      canvasWidth: 720,
      injectMissingPerCut: true,
    });
    expect(result.styledCount).toBe(1);
    expect(result.injectedCount).toBe(1);
    expect(result.lockedSkipped).toBe(2);

    const upgraded = result.pages[0]!.elements.find((el) => el.id === "t-sfx-plain")!;
    expect(upgraded.sfxPresetId).toBe("sfx-kwang");
    expect(upgraded.textPath?.shape).toBe("arcUp");

    expect(result.pages[0]!.elements.some((el) => el.id === "p-sfx-auto-sfx-3")).toBe(false);
    const injected = result.pages[0]!.elements.find((el) => el.id === "p-sfx-auto-sfx-2")!;
    expect(injected.sfxPresetId).toBe("sfx-banjjak");
    expect(injected.textPath?.shape).toBe("circleUp");
  });
});
