// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_COLOR,
  STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_TONES,
  STUDIO_OIL_IMPASTO_RELIEF_SHADOW_COLOR,
  STUDIO_OIL_IMPASTO_RELIEF_SHADOW_TONES,
  STUDIO_OIL_IMPASTO_RELIEF_TONE_LEVELS,
} from "./studio-oil-ribbon-impasto-relief";
import { resolveStudioOilReliefPaintStyle } from "./studio-oil-ribbon-paint";
import { StudioDrawNode } from "./StudioDrawNode";

import type { DrawEl } from "../studio-element-model";

interface CapturedKonvaNode {
  kind: string;
  props: Record<string, unknown>;
}

const konvaCapture = vi.hoisted(() => ({
  nodes: [] as CapturedKonvaNode[],
}));

vi.mock("react-konva/lib/ReactKonvaCore", async () => {
  const { Fragment, createElement } = await import("react");
  const capture = (kind: string, renderChildren = false) =>
    (props: Record<string, unknown>) => {
      konvaCapture.nodes.push({ kind, props });
      return renderChildren
        ? createElement(Fragment, null, props.children as import("react").ReactNode)
        : null;
    };
  return {
    Arrow: capture("Arrow"),
    Circle: capture("Circle"),
    Ellipse: capture("Ellipse"),
    Group: capture("Group", true),
    Line: capture("Line"),
    Path: capture("Path"),
    Rect: capture("Rect"),
    Shape: capture("Shape"),
    Star: capture("Star"),
  };
});

interface RecordedStroke {
  alpha: number;
  cap: CanvasLineCap;
  composite: string;
  style: string;
  width: number;
}

/** Records every stroke pass with the compositing state it was painted under. */
class OilSceneContext {
  readonly fills: Array<{ alpha: number; style: string }> = [];
  readonly strokes: RecordedStroke[] = [];
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  globalAlpha = 1;
  globalCompositeOperation = "source-over";
  lineCap: CanvasLineCap = "butt";
  lineJoin: CanvasLineJoin = "miter";
  lineWidth = 1;
  strokeStyle: string | CanvasGradient | CanvasPattern = "";

  save(): void {}
  restore(): void {}
  beginPath(): void {}
  closePath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  fill(): void {
    this.fills.push({ alpha: this.globalAlpha, style: String(this.fillStyle) });
  }
  stroke(): void {
    this.strokes.push({
      alpha: this.globalAlpha,
      cap: this.lineCap,
      composite: this.globalCompositeOperation,
      style: String(this.strokeStyle),
      width: this.lineWidth,
    });
  }
}

function oilEl(brush: string): DrawEl {
  return {
    id: `impasto-node-${brush}`,
    type: "draw",
    kind: "freehand",
    brush,
    points: [8, 60, 120, 64, 260, 52, 420, 66],
    pressures: [0.42, 0.78, 0.6, 0.7],
    stroke: "#8b3f31",
    strokeWidth: 24,
  };
}

function paintOilShape(): OilSceneContext {
  const shapes = konvaCapture.nodes.filter(({ kind }) => kind === "Shape");
  expect(shapes).toHaveLength(1);
  const context = new OilSceneContext();
  (shapes[0]!.props.sceneFunc as (context: OilSceneContext) => void)(context);
  return context;
}

beforeEach(() => {
  konvaCapture.nodes.length = 0;
});

afterEach(() => {
  cleanup();
});

describe("StudioDrawNode — impastoRelief Canvas 릴리프 오버레이", () => {
  // oil--impasto-ribbon 은 2026-08-15 에 이 프로그램에 합류했다. 이름만 임파스토였던 레인으로,
  // 릴리프가 없으면 선언 필드가 oil--filbert-ribbon 과 완전히 동일했고 렌더 픽셀 거리도
  // oil--flat-ribbon 0.163 / acrylic--stiff-ribbon 0.168 로 코퍼스 중앙값(1.04)의 6분의 1이었다.
  it.each([
    "brush--impasto-relief",
    "oil--impasto-ribbon",
    // 2026-08-20 에 세 프로그램을 모두 켜고 매트릭스에 들어온 기본 유화 — Canvas 가 매트릭스가
    // 아니라 옛 두-레인 목록을 보면 여기서 글린트가 빠진다.
    "oil",
    "acrylic",
  ])(
    "임파스토 릴리프 프로그램이 켜진 id(%s)는 source-over 글린트와 round-cap 코어 섀도우를 페인트한다",
    (brush) => {
    render(<StudioDrawNode el={oilEl(brush)} />);
    const context = paintOilShape();

    // 유화 바디는 그대로 한 번 채운다.
    expect(context.fills.length).toBeGreaterThan(0);
    // 강모·릴리프 모두 source-over 안료 보존 합성으로 교차 흑화를 막는다.
    const highlightPalette = new Set<string>([
      STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_COLOR,
      ...STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_TONES,
    ].map((tone) => resolveStudioOilReliefPaintStyle("#8b3f31", "highlight", tone).color));
    const shadowPalette = new Set<string>([
      STUDIO_OIL_IMPASTO_RELIEF_SHADOW_COLOR,
      ...STUDIO_OIL_IMPASTO_RELIEF_SHADOW_TONES,
    ].map((tone) => resolveStudioOilReliefPaintStyle("#8b3f31", "shadow", tone).color));
    expect(context.strokes.every(({ composite }) => composite === "source-over")).toBe(true);
    const bandStrokes = context.strokes.filter(
      ({ composite, style }) => composite === "source-over" && style === "#8b3f31",
    );
    const glints = context.strokes.filter(
      ({ composite, style }) => composite === "source-over" && highlightPalette.has(style),
    );
    const coreShadows = context.strokes.filter(
      ({ cap, composite, style }) =>
        cap === "round" && composite === "source-over" && shadowPalette.has(style),
    );
    expect(bandStrokes.length).toBeGreaterThan(0);
    expect(glints.length).toBeGreaterThan(3);
    expect(coreShadows.length).toBeGreaterThan(3);
    // (kind × 8단계 톤 버킷) 부드러운 다단계 릴리프: 글린트는 최대 8 패스, 평면 흑백(#ffffff/#404040) 금지.
    expect(glints.length).toBeLessThanOrEqual(STUDIO_OIL_IMPASTO_RELIEF_TONE_LEVELS);
    expect(coreShadows.length).toBeLessThanOrEqual(STUDIO_OIL_IMPASTO_RELIEF_TONE_LEVELS);
    expect(glints.every(({ style }) => style !== "#ffffff")).toBe(true);
    expect(coreShadows.every(({ style }) => style !== "#404040")).toBe(true);
    for (const glint of glints) {
      expect(glint.cap).toBe("round");
      expect(glint.alpha).toBeGreaterThan(0);
      expect(glint.alpha).toBeLessThanOrEqual(0.44);
    }
    // 페인트 순서 계약: 글린트는 모든 코어 섀도우 패스 뒤에 온다(릴리프 하이라이트가 마지막 층이다).
    const firstGlint = context.strokes.findIndex(({ style }) => highlightPalette.has(style));
    const lastShadow = context.strokes
      .map(({ style }) => shadowPalette.has(style))
      .lastIndexOf(true);
    expect(firstGlint).toBeGreaterThan(lastShadow);
  },
  );

  it.each(["brush--oil-lanes", "brush--bristle-depletion"])(
    "프로그램에 핀되지 않은 유화 형제 레인(%s)은 릴리프 패스를 전혀 페인트하지 않는다",
    (brush) => {
      render(<StudioDrawNode el={oilEl(brush)} />);
      const context = paintOilShape();
      const highlightPalette = new Set<string>([
        STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_COLOR,
        ...STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_TONES,
      ].map((tone) => resolveStudioOilReliefPaintStyle("#8b3f31", "highlight", tone).color));

      expect(context.strokes.length).toBeGreaterThan(0);
      expect(context.strokes.every(({ composite }) => composite === "source-over")).toBe(true);
      expect(context.strokes.every(({ style }) => style === "#8b3f31")).toBe(true);
      expect(context.strokes.some(({ style }) => highlightPalette.has(style))).toBe(false);
    },
  );
});
