import { describe, expect, it } from "vitest";

import { applyBubbleAnchors } from "../project/page-shell-runtime";
import type { El } from "../studio-element-model";
import { computeBubbleShapeGeometry } from "./studio-bubble-custom-shape";
import {
  autoSnapPageBubbleTails,
  clampPointToPanelOrViewportSafeBox,
  computeKonvaViewportBubbleTailSnap,
  inferPanelSpeakerAnchorPoint,
  resolveElementSpeakerMouthPoint,
} from "./studio-bubble-viewport-tail-snap";

describe("studio-bubble-viewport-tail-snap & applyBubbleAnchors Konva 2D parity", () => {
  it("resolves portrait character images to top-32% mouth anchor and mirrors right-hand bubble tailXRatio for StudioKonvaBubbleNode", () => {
    const mouth = resolveElementSpeakerMouthPoint({ x: 420, y: 200, w: 180, h: 320 }, "image");
    expect(mouth).toEqual({ x: 510, y: 302 });

    const snap = computeKonvaViewportBubbleTailSnap({
      bubble: { x: 360, y: 150, width: 280, height: 96, rotation: 0, tail: "right" },
      targetPoint: { x: 525, y: 315 },
      panel: { x: 48, y: 120, width: 624, height: 600 },
      speakerTargets: [{ id: "char-right", mouthPoint: mouth }],
    });

    expect(snap).not.toBeNull();
    expect(snap!.tailAnchorId).toBe("char-right");
    expect(snap!.tailDirection).toBe("bottom");

    // StudioKonvaBubbleNode renders tailSpec.ratio = 1 - tailXRatio when tail === "right"
    const renderedGeom = computeBubbleShapeGeometry({
      width: 280,
      height: 96,
      theme: "classic",
      tail: snap!.tail,
      tailDirection: snap!.tailDirection,
      tailXRatio: snap!.tailXRatio,
      tailHeight: snap!.tailHeight,
    });
    expect(renderedGeom.tailSpec?.ratio).toBeGreaterThan(0.5);
  });

  it("clamps tail target and tailHeight inside containing FrameEl safe margin so tails never pierce panel borders", () => {
    const panel = { x: 48, y: 120, width: 624, height: 300 };
    const clampedPt = clampPointToPanelOrViewportSafeBox({ x: 900, y: 580 }, { panel });
    expect(clampedPt).toEqual({ x: 660, y: 408, clamped: true });

    // Bubble placed near bottom edge of panel: available bottom room is (120+300-12) - (290+96) = 22px
    const snap = computeKonvaViewportBubbleTailSnap({
      bubble: { x: 80, y: 290, width: 280, height: 96, rotation: 0, tail: "left" },
      targetPoint: { x: 200, y: 560 },
      panel,
    });
    expect(snap).not.toBeNull();
    expect(snap!.clampedToFrame).toBe(true);
    expect(snap!.tailHeight).toBeLessThanOrEqual(22);
    expect(snap!.tailHeight).toBeGreaterThanOrEqual(8);
  });

  it("applies frame boundary clamping, mouth targeting, and right-tail mirroring inside applyBubbleAnchors", () => {
    const elements: El[] = [
      {
        id: "frame-1",
        type: "frame",
        x: 48,
        y: 120,
        width: 624,
        height: 400,
      },
      {
        id: "char-hero",
        type: "image",
        src: "data:image/png;base64,iVBORw0KGgo=",
        x: 440,
        y: 260,
        width: 160,
        height: 240,
        rotation: 0,
      },
      {
        id: "bubble-right",
        type: "bubble",
        variant: "speech",
        text: "오른쪽 화자 대사",
        x: 360,
        y: 150,
        width: 260,
        height: 90,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
        tail: "right",
        tailAnchorId: "char-hero",
      },
    ];

    const resolved = applyBubbleAnchors(elements, 720);
    const updatedBubble = resolved.find((el) => el.id === "bubble-right");
    expect(updatedBubble?.type).toBe("bubble");
    if (updatedBubble?.type === "bubble") {
      expect(updatedBubble.tailDirection).toBe("bottom");
      const geom = computeBubbleShapeGeometry({
        width: updatedBubble.width,
        height: updatedBubble.height,
        theme: "classic",
        tail: updatedBubble.tail,
        tailDirection: updatedBubble.tailDirection,
        tailXRatio: updatedBubble.tailXRatio,
        tailHeight: updatedBubble.tailHeight,
      });
      // Rendered notch on bottom edge points toward right-side character (x=520 > center 490)
      expect(geom.tailSpec?.ratio).toBeGreaterThan(0.5);
    }
  });

  it("auto-snaps unlocked page bubbles across frames while skipping locked bubbles and caption boxes", () => {
    const closeUpAnchor = inferPanelSpeakerAnchorPoint({
      frame: { x: 48, y: 120, width: 624, height: 500 },
      dialogueIndex: 0,
      directionNote: "CU 클로즈업",
      preset: "center-closeup",
    });
    expect(closeUpAnchor.x).toBe(360);

    const pages = [
      {
        id: "p1",
        elements: [
          { id: "f1", type: "frame", name: "컷 1 · WS", x: 48, y: 120, width: 624, height: 520 },
          {
            id: "b-open",
            type: "bubble",
            variant: "round",
            text: "열린 대사",
            frameId: "f1",
            x: 76,
            y: 152,
            width: 300,
            height: 96,
          },
          {
            id: "b-locked",
            type: "bubble",
            variant: "round",
            text: "잠긴 대사",
            frameId: "f1",
            x: 340,
            y: 280,
            width: 300,
            height: 96,
            locked: true,
          },
          {
            id: "b-box",
            type: "bubble",
            variant: "box",
            text: "박스 자막",
            frameId: "f1",
            x: 76,
            y: 410,
            width: 300,
            height: 80,
          },
        ],
      },
    ];

    const snapped = autoSnapPageBubbleTails(pages);
    expect(snapped.snappedCount).toBe(1);
    expect(snapped.lockedSkipped).toBe(1);

    const openBubble = snapped.pages[0]!.elements.find((e) => e.id === "b-open")!;
    expect(openBubble.tailDirection).toBe("bottom");
    expect(openBubble.tailAnchorPoint).toBeDefined();

    // Idempotent second run preserves reference identity
    const secondPass = autoSnapPageBubbleTails(snapped.pages);
    expect(secondPass.snappedCount).toBe(0);
    expect(secondPass.pages).toBe(snapped.pages);
  });
});
