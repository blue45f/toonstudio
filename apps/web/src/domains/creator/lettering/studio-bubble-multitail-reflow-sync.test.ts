import { describe, expect, it } from "vitest";

import type { El } from "../studio-element-model";
import { applyBubbleAnchors } from "../project/page-shell-runtime";
import { computeBubbleShapeGeometry } from "./studio-bubble-custom-shape";
import {
  autoSnapMultiSpeakerPageBubbles,
  computeMultiSpeakerBubbleTails,
  parseMultiSpeakerNames,
  reflowAndSnapLocalizedBubble,
  reflowAndSnapPagesForLocale,
} from "./studio-bubble-multitail-reflow-sync";
import { bubblePathDataMulti } from "./studio-bubble-path";
import type { DialoguePageLike } from "./studio-dialogue-batch";
import {
  reconcileScriptWithCanvasEdits,
  seedPanelsFromScript,
} from "./studio-script-to-panels-seed";

describe("studio-bubble-multitail-reflow-sync — 합창 다중 꼬리 & 다국어 리플로우·꼬리 연동", () => {
  it("parses simultaneous multi-speaker cues (·, &, 쉼표, 합창) up to BUBBLE_MAX_TAILS = 3 while ignoring narration/SFX", () => {
    expect(parseMultiSpeakerNames("민수·서연")).toEqual(["민수", "서연"]);
    expect(parseMultiSpeakerNames("민수 & 서연 대사")).toEqual(["민수", "서연"]);
    expect(parseMultiSpeakerNames("민수, 서연, 지훈, 현우")).toEqual(["민수", "서연", "지훈"]);
    expect(parseMultiSpeakerNames("합창")).toEqual(["화자 1", "화자 2"]);
    expect(parseMultiSpeakerNames("민수")).toEqual(["민수"]);
    expect(parseMultiSpeakerNames("나레이션")).toEqual([]);
    expect(parseMultiSpeakerNames("SFX")).toEqual([]);
  });

  it("computes non-overlapping 2-to-3 branch tails inside panel safe margins and renders clean bubblePathDataMulti notches", () => {
    const panel = { x: 48, y: 120, width: 624, height: 520 };
    const patch = computeMultiSpeakerBubbleTails({
      bubble: { x: 190, y: 156, width: 340, height: 96, rotation: 0 },
      speakerTargets: [
        { id: "char-left", point: { x: 210, y: 440 } },
        { id: "char-mid", point: { x: 360, y: 460 } },
        { id: "char-right", point: { x: 510, y: 440 } },
      ],
      panel,
      canvasWidth: 720,
    });

    expect(patch).not.toBeNull();
    expect(patch!.totalTailCount).toBe(3);
    expect(patch!.tailDirection).toBe("bottom");
    expect(patch!.extraTails).toHaveLength(2);
    expect(patch!.tailAnchorId).toBe("char-left");
    expect(patch!.extraTailAnchorIds).toEqual(["char-mid", "char-right"]);

    // 동일 하단 변 위의 3개 꼬리 비율이 최소 간격을 유지해 planNotches 누락 없이 3갈래 모두 벡터 path에 생성되는지 검증
    const geom = computeBubbleShapeGeometry({
      width: 340,
      height: 96,
      theme: "classic",
      tail: patch!.tail,
      tailDirection: patch!.tailDirection,
      tailXRatio: patch!.tailXRatio,
      tailHeight: patch!.tailHeight,
      extraTails: patch!.extraTails,
    });
    const pathD = bubblePathDataMulti(340, 96, geom.radius, [
      ...(geom.tailSpec ? [geom.tailSpec] : []),
      ...geom.extraTails,
    ]);
    // 각 꼬리는 Q 커브 2개로 그려지므로 3갈래 꼬리 = 6개의 Q 베지어 명령
    const qCurveCount = (pathD.match(/\bQ\s/gu) ?? []).length;
    expect(qCurveCount).toBe(6);
  });

  it("seeds chorus multi-tail bubbles from [컷 N] script, tracks movement in applyBubbleAnchors, and preserves extraTails on reconcile", () => {
    const script = [
      "[컷 1 - WS 정문 앞]",
      "민수·서연: 지금 같이 뛰자!",
      "지훈: 뒤는 내가 맡을게!",
    ].join("\n");

    const seeded = seedPanelsFromScript(script, { canvasWidth: 720 });
    const chorusBubble = seeded.pages[0]!.elements.find((el) => el.name === "민수·서연 대사")!;
    expect(chorusBubble.type).toBe("bubble");
    expect(chorusBubble.extraTails).toHaveLength(1);
    expect(chorusBubble.extraTailAnchorPoints).toHaveLength(1);
    expect(seeded.bindings[0]!.dialogueBindings[0]!.seededExtraTailCount).toBe(1);

    // Konva 캔버스 커밋 시 applyBubbleAnchors가 말풍선 이동에 맞춰 주 꼬리와 보조 extraTails를 함께 갱신하는지 검증
    const elementsForCommit: El[] = seeded.pages[0]!.elements.map((raw): El => {
      if (raw.type === "frame") {
        return {
          id: raw.id,
          type: "frame",
          x: raw.x ?? 48,
          y: raw.y ?? 120,
          width: raw.width ?? 624,
          height: raw.height ?? 520,
        };
      }
      return {
        id: raw.id,
        type: "bubble",
        variant: "speech",
        text: raw.text ?? "",
        x: raw.id === chorusBubble.id ? 92 : (raw.x ?? 100),
        y: raw.y ?? 152,
        width: raw.width ?? 340,
        height: raw.height ?? 96,
        fill: "#ffffff",
        textFill: "#1f1a16",
        rotation: 0,
        tail: raw.tail ?? "left",
        tailDirection: raw.tailDirection ?? "bottom",
        tailXRatio: raw.tailXRatio ?? 0.35,
        tailHeight: raw.tailHeight ?? 30,
        extraTails: raw.extraTails,
        tailAnchorPoint: raw.tailAnchorPoint,
        extraTailAnchorPoints: raw.extraTailAnchorPoints ? [...raw.extraTailAnchorPoints] : undefined,
      };
    });

    const anchored = applyBubbleAnchors(elementsForCommit, 720);
    const updatedChorus = anchored.find((el) => el.id === chorusBubble.id);
    expect(updatedChorus && updatedChorus.type === "bubble").toBe(true);
    if (updatedChorus?.type === "bubble") {
      expect(updatedChorus.extraTails).toHaveLength(1);
      expect(updatedChorus.extraTails![0]!.ratio).toBeGreaterThan(updatedChorus.tailXRatio ?? 0);
    }

    // 수동 편집된 다중 꼬리 비율이 대본 재시드(reconcile) 후에도 덮어써지지 않고 유지되는지 검증
    const customPages: readonly DialoguePageLike[] = [
      {
        ...seeded.pages[0]!,
        elements: seeded.pages[0]!.elements.map((el) =>
          el.id === chorusBubble.id
            ? {
                ...el,
                extraTails: [
                  { direction: "bottom" as const, ratio: 0.78, length: 34, base: 18, side: "right" as const },
                  { direction: "bottom" as const, ratio: 0.52, length: 30, base: 18, side: "center" as const },
                ],
              }
            : el,
        ),
      },
    ];
    const reconciled = reconcileScriptWithCanvasEdits(
      seeded,
      `${script}\n나레이션: 문이 서서히 닫혔다.`,
      customPages,
      { canvasWidth: 720 },
    );
    const preserved = reconciled.pages[0]!.elements.find((el) => el.id === chorusBubble.id)!;
    expect(preserved.extraTails).toHaveLength(2);
    expect(reconciled.preservedCanvasEditIds).toContain(chorusBubble.id);
  });

  it("expands localized Spanish/English bubbles within panel bounds, protects lower speaker mouths, swaps Japanese Tategaki aspect, and re-snaps all tails", () => {
    const panel = { x: 48, y: 120, width: 624, height: 500 };
    const speakerTargets = [
      { id: "sp-1", point: { x: 220, y: 390 } },
      { id: "sp-2", point: { x: 490, y: 395 } },
    ];

    // 1) 스페인어(1.42x) 장문 리플로우: 박스 확장 + 화자 입(y=390) 침범 보호 + 합창 2갈래 꼬리 재스냅
    const esPatch = reflowAndSnapLocalizedBubble({
      cutId: "cut-1",
      bubbleId: "b-1",
      locale: "es",
      text: "¡Si no cruzamos la puerta principal del palacio antes de medianoche, todo nuestro contrato quedará completamente anulado!",
      bubble: {
        x: 220,
        y: 230,
        width: 240,
        height: 92,
        fontSize: 22,
        tail: "left",
        tailDirection: "bottom",
        tailXRatio: 0.35,
        tailHeight: 28,
      },
      panel,
      speakerTargets,
      canvasWidth: 720,
    });

    expect(esPatch.resized).toBe(true);
    expect(esPatch.width).toBeGreaterThan(240);
    expect(esPatch.height).toBeGreaterThan(92);
    expect(esPatch.y + esPatch.height).toBeLessThanOrEqual(390 - 18);
    expect(esPatch.speakerMouthProtected).toBe(true);
    expect(esPatch.totalTailCount).toBe(2);
    expect(esPatch.extraTails).toHaveLength(1);
    expect(esPatch.vertical).toBe(false);

    // 2) 일본어 세로쓰기(vertical-rl Tategaki) 리플로우: 가로형(300x96) -> 세로형(height > width) 종횡비 전환 + 꼬리 재스냅
    const jaPatch = reflowAndSnapLocalizedBubble({
      cutId: "cut-1",
      bubbleId: "b-1",
      locale: "ja",
      jaTategaki: true,
      text: "「待って…本当に今すぐ行っちゃうの——！？」",
      bubble: {
        x: 210,
        y: 148,
        width: 300,
        height: 96,
        fontSize: 22,
        tail: "left",
      },
      panel,
      speakerTargets,
      canvasWidth: 720,
    });

    expect(jaPatch.vertical).toBe(true);
    expect(jaPatch.height).toBeGreaterThan(jaPatch.width);
    expect(jaPatch.reflow.writingMode).toBe("vertical-rl");
    expect(jaPatch.reflow.tategaki?.transform.substitutedGlyphCount).toBeGreaterThan(0);
    expect(jaPatch.totalTailCount).toBe(2);
  });

  it("batch-snaps multi-speaker pages and skips locked bubbles on locale reflow-snap", () => {
    const pages: readonly DialoguePageLike[] = [
      {
        id: "p-1",
        elements: [
          { id: "f-1", type: "frame", x: 48, y: 100, width: 624, height: 520 },
          {
            id: "b-chorus",
            type: "bubble",
            variant: "round",
            name: "민수 & 서연 대사",
            frameId: "f-1",
            x: 190,
            y: 140,
            width: 300,
            height: 96,
            text: "같이 가자!",
          },
          {
            id: "b-locked",
            type: "bubble",
            variant: "round",
            name: "지훈 대사",
            frameId: "f-1",
            x: 100,
            y: 280,
            width: 260,
            height: 90,
            text: "잠긴 말풍선",
            locked: true,
          },
        ],
      },
    ];

    const snapped = autoSnapMultiSpeakerPageBubbles(pages);
    expect(snapped.multiTailBubbleCount).toBe(1);
    expect(snapped.lockedSkipped).toBe(1);
    expect(snapped.pages[0]!.elements[2]).toBe(pages[0]!.elements[2]);

    const localized = reflowAndSnapPagesForLocale(snapped.pages, {
      locale: "ja",
      jaTategaki: true,
      simulateExpansionWhenUntranslated: true,
    });
    expect(localized.updatedBubbleCount).toBe(1);
    expect(localized.multiTailResnappedCount).toBe(1);
    expect(localized.lockedSkipped).toBe(1);
    expect(localized.pages[0]!.elements[1]!.vertical).toBe(true);
    expect(localized.pages[0]!.elements[1]!.extraTails).toHaveLength(1);
    expect(localized.pages[0]!.elements[2]).toBe(pages[0]!.elements[2]);
  });
});
