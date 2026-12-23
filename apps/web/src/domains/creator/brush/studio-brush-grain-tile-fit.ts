/**
 * 그림으로 만든 질감 타일을 획 하나에 저장할 수 있는 크기에 맞춘다.
 *
 * 획은 브러시 설정을 통째로 들고 다니고, 획 하나의 메타데이터는 16KiB를 넘을 수 없다(넘으면 그은 획이 저장되지 않는다).
 * 직접 만든 촉도 같은 몫을 쓰므로, 질감이나 촉을 고칠 때마다 남은 자리에 들어가는 가장 큰 타일로 다시 적는다.
 */

import { STUDIO_CRDT_METADATA_MAX_BYTES } from "../live/studio-crdt-document-constants";

import { encodeStudioBrushGrayTile, resolveStudioBrushGrainTileTexels } from "./studio-brush-grain-tile";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";

/** 브러시 설정의 몫. 남긴 2KiB는 획의 색·이름·펜 입력 계약이 쓴다(카탈로그 브러시의 획에서 가장 큰 값이 1.2KB). */
const SETTINGS_BUDGET_BYTES = STUDIO_CRDT_METADATA_MAX_BYTES - 2 * 1_024;

/** 그림으로 만드는 타일의 한 변. 큰 것부터 맞춰 본다. */
export const STUDIO_BRUSH_GRAIN_IMAGE_TILE_SIZES = [96, 80, 64, 48, 32, 16] as const;

/** 줄마다 `next`칸으로 넓이 평균하고 가로세로를 바꿔 적는다. 두 번 부르면 작아진 그림이 제 방향으로 나온다. */
function averageLines(values: ArrayLike<number>, length: number, lines: number, next: number): Float64Array {
  const averaged = new Float64Array(next * lines), ratio = length / next;
  for (let line = 0; line < lines; line += 1) {
    for (let cell = 0; cell < next; cell += 1) {
      const from = cell * ratio, to = Math.min(length, from + ratio);
      let sum = 0;
      for (let index = Math.floor(from); index < to; index += 1) {
        sum += values[line * length + index]! * (Math.min(to, index + 1) - Math.max(from, index));
      }
      averaged[cell * lines + line] = sum / ratio;
    }
  }
  return averaged;
}

/** 정사각 그림을 `next`칸으로 넓이 평균한다. 칸이 가장자리에서 맞아떨어져, 이어지는 무늬는 줄여도 이어진다. */
export function averageStudioGraySquare(values: ArrayLike<number>, size: number, next: number): Float64Array {
  return averageLines(averageLines(values, size, size, next), size, next, next);
}

export function fitStudioBrushGrainTile(settings: NormalizedStudioBrushDynamicsSettings): NormalizedStudioBrushDynamicsSettings {
  const { grain } = settings;
  if (grain.tile?.kind !== "gray4") return settings;
  const { size, data } = grain.tile;
  const spare = SETTINGS_BUDGET_BYTES - (new TextEncoder().encode(JSON.stringify(settings)).byteLength - data.length);
  if (data.length <= spare) return settings;
  const { texels } = resolveStudioBrushGrainTileTexels(grain.tile);
  let tile = grain.tile;
  for (const next of STUDIO_BRUSH_GRAIN_IMAGE_TILE_SIZES) {
    if (next >= size) continue;
    tile = encodeStudioBrushGrayTile(next, averageStudioGraySquare(texels, size, next));
    if (tile.data.length <= spare) break;
  }
  return { ...settings, grain: { ...grain, tile } };
}
