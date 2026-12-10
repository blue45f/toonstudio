import { ellipsePath, rotatePoint, taperPath } from "./print-geometry";
import type { SfxId } from "./print-types";
import { SFX_LETTER_STROKES, SFX_WORDS } from "./sfx-glyph-paths";

/** 낱자 한 칸의 크기(표 좌표계). */
export const SFX_CELL = 100;
/** 낱자 사이 간격 비율. */
export const SFX_GAP = 0.92;
/** 붓 획 굵기와 먹 테두리 두께(표 좌표계). */
export const SFX_BRUSH = 16;
export const SFX_OUTLINE = 8;

export interface SfxLettering {
  /** 판(또는 종이) 채움과 먹 테두리가 함께 쓰는 획 path. */
  readonly d: string;
  /** 먹 테두리까지 들어가는 viewBox. */
  readonly viewBox: readonly [number, number, number, number];
}

/**
 * 효과음 id → 붓 획 path. 기울기는 글자 줄 전체에 준다(음수 = 왼쪽으로 기움).
 * 같은 입력이면 언제나 같은 문자열이다(시험이 확인한다).
 */
export function sfxLettering(id: SfxId, tilt = -4): SfxLettering {
  const word = [...SFX_WORDS[id]];
  const strokes: string[] = [];
  word.forEach((letter, index) => {
    const glyph = SFX_LETTER_STROKES[letter];
    if (!glyph) throw new Error(`효과음 낱자가 표에 없습니다: ${letter}`);
    const ox = index * SFX_CELL * SFX_GAP;
    for (const stroke of glyph) {
      const points = stroke.map(([gx, gy]) => rotatePoint([ox + gx, gy], tilt, [0, 0]));
      const [first, second] = points;
      const isDot = points.length === 2 && first && second && Math.hypot(second[0] - first[0], second[1] - first[1]) < 4;
      strokes.push(isDot
        ? ellipsePath(first[0], first[1], SFX_BRUSH * 0.62, SFX_BRUSH * 0.62)
        : taperPath(points, { width: SFX_BRUSH, start: 0.18, end: 0.22, tip: 0.35, samples: 6 }));
    }
  });
  const pad = SFX_OUTLINE + SFX_BRUSH;
  const width = (word.length - 1) * SFX_CELL * SFX_GAP + SFX_CELL;
  const lean = Math.abs(Math.sin((tilt * Math.PI) / 180)) * width;
  return {
    d: strokes.join(""),
    viewBox: [-pad, -pad - (tilt < 0 ? lean : 0), width + pad * 2, SFX_CELL + pad * 2 + lean],
  };
}
