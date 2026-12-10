// 손글씨 효과음 — 낱자를 붓 획으로 그린다(글꼴 파일 없이 path). 100×100 칸 기준 좌표.
// 점은 화면 부품 표(apps/web/src/shared/components/manuscript/core/sfx-glyph-paths.ts)와 같아야 한다(시험이 대조).
// 뜻: 쓱 = 그림, 탁 = 완성, 텅 = 빈 화면, 툭 = 끊김, 착 = 붙음·저장. 한글 그대로 둔다(영어 화면에서도 그림).
import { ellipse, rotate, taper } from "./geometry.mjs";
import { INK } from "./palette.mjs";

/** 타원 둘레 점 — from·to 는 도(°), 시계 방향. */
export function ringPoints(cx, cy, rx, ry, from = -100, to = 275, steps = 14) {
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    points.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return points;
}

export const GLYPHS = {
  "쓱": [
    [[24, 4], [17, 20], [4, 36]], [[17, 18], [30, 34]],
    [[62, 4], [55, 20], [42, 36]], [[55, 18], [70, 34]],
    [[2, 54], [50, 51], [98, 53]],
    [[16, 70], [56, 68], [84, 69], [83, 84], [80, 99]],
  ],
  "탁": [
    [[6, 8], [52, 7]], [[8, 8], [8, 28], [8, 50]], [[8, 29], [46, 28]], [[8, 50], [56, 49]],
    [[74, 2], [74, 30], [73, 60]], [[74, 30], [94, 29]],
    [[12, 70], [52, 69], [82, 70], [81, 85], [78, 100]],
  ],
  "!": [[[50, 2], [50, 40], [50, 68]], [[50, 90], [50, 91]]],
  "텅": [
    [[4, 8], [46, 7]], [[6, 8], [6, 28], [6, 50]], [[6, 29], [40, 28]], [[6, 50], [50, 49]],
    [[56, 30], [80, 29]], [[82, 2], [82, 30], [81, 58]], ringPoints(48, 82, 18, 14),
  ],
  "툭": [
    [[20, 4], [80, 3]], [[22, 4], [22, 17], [22, 30]], [[22, 17], [72, 16]], [[22, 30], [82, 29]],
    [[4, 45], [50, 43], [96, 45]], [[50, 45], [50, 58]],
    [[14, 70], [54, 68], [84, 69], [83, 84], [80, 99]],
  ],
  "착": [
    [[28, 0], [31, 9]], [[8, 14], [52, 13]], [[30, 16], [22, 33], [5, 50]], [[28, 24], [42, 38], [56, 48]],
    [[74, 2], [74, 30], [73, 60]], [[74, 30], [94, 29]],
    [[12, 70], [52, 69], [82, 70], [81, 85], [78, 100]],
  ],
  "?": [[[20, 26], [28, 8], [52, 2], [74, 12], [72, 32], [54, 46], [50, 66]], [[50, 90], [50, 91]]],
  "4": [[[62, 4], [8, 66], [94, 66]], [[66, 10], [66, 60], [65, 98]]],
  "0": [ringPoints(50, 52, 36, 46, -96, 270, 16)],
};

/**
 * 효과음 글자 줄. 먹 테두리를 먼저 굵게, 그 위에 채움(별색 또는 종이)을 얹어 겹친 획의 이음매를 없앤다.
 * 채움만 있으면 밝은 판에서 사라지므로 테두리와 채움은 언제나 함께 그린다.
 */
export function lettering(text, { x, y, size, deg = 0, gap = 0.92, width = 16, outline = 9, fill = "s", wrap = (part) => part }) {
  const strokes = [];
  [...text].forEach((ch, index) => {
    const glyph = GLYPHS[ch];
    if (!glyph) throw new Error(`손글씨 낱자 없음: ${ch}`);
    const ox = x + index * size * gap;
    for (const stroke of glyph) {
      const pts = stroke.map(([gx, gy]) => rotate([ox + (gx / 100) * size, y + (gy / 100) * size], deg, [x, y]));
      strokes.push(pts.length === 2 && Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) < 4
        ? ellipse(pts[0][0], pts[0][1], width * 0.62, width * 0.62)
        : taper(pts, { width: width * (size / 100), start: 0.18, end: 0.22, tip: 0.35, samples: 6 }));
    }
  });
  const d = strokes.join("");
  return `<path d="${d}" class="k" stroke="${INK}" stroke-width="${outline * 2}" stroke-linejoin="round"/>${wrap(`<path d="${d}" class="${fill}"/>`)}`;
}
