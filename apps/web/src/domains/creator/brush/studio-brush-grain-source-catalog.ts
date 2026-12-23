/**
 * 브러시 편집기에서 고르는 내장 질감 — 종이 여섯 장과 무늬 네 가지.
 *
 * 항목은 타일의 이름만 담는다. 그림은 그 질감으로 처음 그릴 때 굽는다(`resolveStudioBrushGrainTileTexels`).
 */

import { STUDIO_BRUSH_PATTERN_STYLE_IDS_V1, type StudioBrushPatternStyleIdV1 } from "./studio-brush-grain-tile-fields";
import { STUDIO_PAPER_PRESET_IDS_V1, getStudioPaperPresetV1 } from "./studio-paper-media-profile";

import type { StudioBrushBuiltinGrainTileId, StudioBrushGrainTile } from "./studio-brush-grain-tile";

export interface StudioBrushGrainSourceEntry {
  readonly id: StudioBrushBuiltinGrainTileId;
  readonly label: string;
  readonly description: string;
  /** 그레인 설정의 `tile`에 그대로 넣는 값. */
  readonly tile: StudioBrushGrainTile;
}

const PATTERN_LABELS: Readonly<Record<StudioBrushPatternStyleIdV1, Readonly<{ label: string; description: string }>>> = {
  noise: { label: "패턴 · 거친 노이즈", description: "종이와 무관한 거친 알갱이 질감" },
  "paper-fibre": { label: "패턴 · 종이 섬유", description: "가로로 긴 섬유 결이 드러나는 질감" },
  "canvas-weave": { label: "패턴 · 캔버스 직조", description: "씨실·날실이 교차하는 직조 질감" },
  "halftone-dots": { label: "패턴 · 망점 도트", description: "규칙적인 망점 패턴 질감" },
};

function entry(id: StudioBrushBuiltinGrainTileId, label: string, description: string): StudioBrushGrainSourceEntry {
  return Object.freeze({ id, label, description, tile: Object.freeze({ kind: "builtin", id }) });
}

export const STUDIO_BRUSH_GRAIN_SOURCES: readonly StudioBrushGrainSourceEntry[] = Object.freeze([
  ...STUDIO_PAPER_PRESET_IDS_V1.map((id) => {
    const { nameKo, descriptionKo } = getStudioPaperPresetV1(id);
    return entry(`paper:${id}`, nameKo, descriptionKo);
  }),
  ...STUDIO_BRUSH_PATTERN_STYLE_IDS_V1.map((id) => (
    entry(`pattern:${id}`, PATTERN_LABELS[id].label, PATTERN_LABELS[id].description)
  )),
]);
