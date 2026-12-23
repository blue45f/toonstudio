/**
 * 그림으로 만든 질감 타일을 획 하나에 저장할 수 있는 크기에 맞춘다.
 *
 * 획은 브러시 설정을 통째로 들고 다니고, 획 하나의 메타데이터는 16KiB를 넘을 수 없다(넘으면 그은 획이 저장되지 않는다).
 * 직접 만든 촉도 같은 몫을 쓰므로, 질감이나 촉을 고쳐 자리가 모자라면 그만큼 칸 수를 줄여 다시 적는다.
 */

import { STUDIO_CRDT_METADATA_MAX_BYTES } from "../live/studio-crdt-document-constants";

import { resolveStudioBrushGrainTileTexels, type StudioBrushGrainPictureTile } from "./studio-brush-grain-tile";
import { encodeStudioBrushPicture } from "./studio-brush-picture-encoder";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";

/** 브러시 설정의 몫. 남긴 2KiB는 획의 색·이름·펜 입력 계약이 쓴다(카탈로그 브러시의 획에서 가장 큰 값이 1.2KB). */
const SETTINGS_BUDGET_BYTES = STUDIO_CRDT_METADATA_MAX_BYTES - 2 * 1_024;
/** 그림 한 장의 몫. base64로 6,144자라 직접 만든 64칸 촉(5.4KB) 하나와 함께 써도 설정의 몫 안에 든다. */
const PICTURE_BYTES = 4_608;

/** 줄마다 `next`칸으로 넓이 평균하고 가로세로를 바꿔 적는다. 두 번 부르면 작아진 그림이 제 방향으로 나온다. */
function averageLines(values: ArrayLike<number>, length: number, lines: number, next: number, copies: number): Float64Array {
  const averaged = new Float64Array(next * lines), ratio = length * copies / next;
  for (let line = 0; line < lines; line += 1) {
    for (let cell = 0; cell < next; cell += 1) {
      const from = cell * ratio, to = Math.min(length * copies, from + ratio);
      let sum = 0;
      for (let index = Math.floor(from); index < to; index += 1) {
        sum += values[line * length + index % length]! * (Math.min(to, index + 1) - Math.max(from, index));
      }
      averaged[cell * lines + line] = sum / ratio;
    }
  }
  return averaged;
}

/**
 * 그림을 `columns`×`rows`칸으로 넓이 평균한다. 칸이 가장자리에서 맞아떨어져, 이어지는 무늬는 줄여도 이어진다. `across`·`down`은
 * 그림을 몇 장 이어 펼지다. 작은 무늬를 여러 장 펴면 한 장의 폭이 칸으로 나누어떨어지지 않아도 이음매가 맞는다.
 */
export function averageStudioGray(
  values: ArrayLike<number>, width: number, height: number, columns: number, rows: number, across = 1, down = 1,
): Float64Array {
  return averageLines(averageLines(values, width, height, columns, across), height, columns, rows, down);
}

/** 0(검정)..255(흰색) 그림을 질감 타일로 적는다. */
export function encodeStudioBrushGrainPicture(
  width: number, height: number, gray: ArrayLike<number>, bytes = PICTURE_BYTES,
): StudioBrushGrainPictureTile {
  return { kind: "picture", ...encodeStudioBrushPicture(width, height, gray, bytes) };
}

export function fitStudioBrushGrainTile(settings: NormalizedStudioBrushDynamicsSettings): NormalizedStudioBrushDynamicsSettings {
  const { grain } = settings;
  if (grain.tile?.kind !== "picture") return settings;
  const { width, height, data } = grain.tile;
  const spare = SETTINGS_BUDGET_BYTES - (new TextEncoder().encode(JSON.stringify(settings)).byteLength - data.length);
  if (data.length <= spare) return settings;
  // 이미 반올림한 세기를 같은 칸에서 더 성기게 적으면 작은 세기가 한꺼번에 사라져 자리가 크게 남는다. 칸부터 줄이면 고르게 준다.
  const bytes = Math.max(1, Math.floor(spare / 4) * 3), ratio = Math.sqrt(bytes / (data.length / 4 * 3));
  const columns = Math.ceil(width * ratio), rows = Math.ceil(height * ratio);
  const smaller = averageStudioGray(resolveStudioBrushGrainTileTexels(grain.tile).texels, width, height, columns, rows);
  return { ...settings, grain: { ...grain, tile: encodeStudioBrushGrainPicture(columns, rows, smaller, bytes) } };
}
