/**
 * Drawing HUD / status label builders — Concepts / Krita / CSP status bar cues.
 * Pure strings for StudioStatusBar; no React.
 */

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** 상태 줄이 그려질 때의 화면 언어로 고른다. 브러시 이름처럼 받은 글은 바꾸지 않는다. */
const say = (ko: string, en: string, values: Readonly<Record<string, string | number>> = {}): string =>
  formatI18nTemplate(translateBilingualPair("studio.drawHud", ko, en), values);

export type StudioDrawHudTool =
  | { mode: "pen"; brushName: string; widthPx: number; opacity01: number }
  | { mode: "pixel"; widthPx: number }
  | { mode: "eraser"; widthPx: number; brushName?: string; opacity01?: number }
  | { mode: "shape"; shapeLabel: string }
  | { mode: "select"; selectionLabel: string | null }
  | { mode: "other"; label: string };

export function studioDrawHudToolLabel(tool: StudioDrawHudTool): string {
  switch (tool.mode) {
    case "pen":
      return `${tool.brushName} · ${Math.round(tool.widthPx)}px · ${Math.round(tool.opacity01 * 100)}%`;
    case "pixel":
      return say("픽셀 펜 · {width}px", "Pixel pen · {width}px", { width: tool.widthPx });
    case "eraser":
      if (tool.brushName && tool.opacity01 !== undefined) {
        return `${tool.brushName} · ${Math.round(tool.widthPx)}px · ${Math.round(tool.opacity01 * 100)}%`;
      }
      return say("지우개 {width}px", "Eraser {width}px", { width: Math.round(tool.widthPx) });
    case "shape":
      return say("도형 · {shape}", "Shape · {shape}", { shape: tool.shapeLabel });
    case "select":
      return tool.selectionLabel ? say("선택 · {name}", "Select · {name}", { name: tool.selectionLabel }) : say("선택", "Select");
    case "other":
      return tool.label;
  }
}

export type StudioSymmetryHud =
  | "none"
  | "vertical"
  | "horizontal"
  | "radial"
  | "kaleidoscope"
  | "silk"
  | "interval";

export function studioSymmetryHudLabel(type: StudioSymmetryHud): string | null {
  switch (type) {
    case "none":
      return null;
    case "vertical":
      return say("대칭 세로", "Vertical symmetry");
    case "horizontal":
      return say("대칭 가로", "Horizontal symmetry");
    case "radial":
      return say("대칭 방사", "Radial symmetry");
    case "kaleidoscope":
      return say("대칭 만화경", "Kaleidoscope");
    case "silk":
      return say("대칭 실크", "Silk symmetry");
    case "interval":
      return say("간격 복사", "Repeat");
  }
}

export function studioStabilizerHudLabel(
  strength: number,
  mode: "standard" | "adaptive" | "precision" | "weighted" = "adaptive"
): string {
  const modeName =
    mode === "standard"
      ? say("표준", "Steady")
      : mode === "precision"
        ? say("정밀", "Precise")
        : mode === "weighted"
          ? say("무게 추", "Weighted")
          : say("적응", "Adapts to speed");
  // 내부 0..10 값은 0.1 단위로 조절된다. 정수 반올림은 기본 3.4를 시각적으로 3이라고
  // 잘못 읽게 만들어, 실제 입력 지연과 HUD 설명이 서로 다른 설정처럼 보였다.
  const displayedStrength = Math.round(strength * 10) / 10;
  return say("보정 {strength} · {mode}", "Line correction {strength} · {mode}", { strength: displayedStrength, mode: modeName });
}

/** Clamp displayed pressure 0–1 for HUD meter width. */
export function studioPressureHudRatio(pressure: number | null | undefined): number | null {
  if (pressure === null || pressure === undefined) return null;
  if (!Number.isFinite(pressure)) return null;
  return Math.min(1, Math.max(0, pressure));
}

const SHAPES: Readonly<Record<string, readonly [ko: string, en: string]>> = {
  line: ["선", "Line"],
  rect: ["사각형", "Rectangle"],
  ellipse: ["타원", "Ellipse"],
  star: ["별", "Star"],
  arrow: ["화살표", "Arrow"],
  triangle: ["삼각형", "Triangle"],
  polygon: ["다각형", "Polygon"],
};

export function studioShapeKindLabel(kind: string): string {
  const shape = SHAPES[kind];
  return shape ? say(shape[0], shape[1]) : kind;
}

/** Canonical shape kinds for pickers — pure data (keeps heavy glyphs out of StudioPage static graph). */
export const STUDIO_DRAW_SHAPE_PICKER_KINDS = [
  { kind: "line", label: "선" },
  { kind: "rect", label: "사각형" },
  { kind: "ellipse", label: "타원" },
  { kind: "star", label: "별" },
  { kind: "arrow", label: "화살표" },
  { kind: "triangle", label: "삼각형" },
  { kind: "polygon", label: "다각형" },
] as const;

export function studioPressureCurveHudLabel(
  curve: "soft" | "linear" | "firm" | number
): string {
  const soft = say("필압 민감", "Light touch");
  const firm = say("필압 단단", "Firm touch");
  if (curve === "soft" || curve === 0.6 || curve === 0.5) return soft;
  if (curve === "firm" || curve === 1.6 || curve === 1.5) return firm;
  if (typeof curve === "number") {
    if (curve < 0.85) return soft;
    if (curve > 1.25) return firm;
  }
  return say("필압 기본", "Normal pressure");
}

/** Short status chip when shape fill is enabled. */
export function studioShapeFillHudLabel(filled: boolean, kind: string): string | null {
  if (!filled) return null;
  if (kind === "line" || kind === "arrow") return null;
  return say("채우기", "Fill");
}
