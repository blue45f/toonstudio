/** 견본의 이름으로 캔버스의 크기를 정한다. */

import { STUDIO_WEBTOON_CANVAS_PRESETS } from "../studio-webtoon-canvas-presets";
import { presetCanvasSize, type MagicResizePreset } from "../workspace/magic-resize";

/** 플랫폼 규격은 표시된 실제 픽셀 크기, 종횡비 프리셋은 현재 폭을 사용한다. */
export function resolveStudioCanvasPresetSize(preset: MagicResizePreset, width: number) {
  const platform = STUDIO_WEBTOON_CANVAS_PRESETS.find((candidate) => candidate.id === preset.id);
  return platform ? { width: platform.width, height: platform.height } : presetCanvasSize(preset, width);
}
