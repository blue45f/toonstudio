// 움직임·학습 장면 — 흔들리는 간판의 연속 컷, 밑그림 → 펜 선.
import { ellipse, line, n, poly, rotate, taper } from "./geometry.mjs";
import { catSilhouette } from "./figures.mjs";
import { BALLOON_MAX_CHARS } from "./labels.mjs";
import { hangingSign, signBracket } from "./objects.mjs";
import { INK, PAPER, badge, balloon, brushArrow, frame, halftone, rectD, solid } from "./print.mjs";

const GUTTER = 14;

/** 움직임 — 같은 간판이 세 칸에서 흔들리는 연속 컷 + 잔상선. 별색 초록. */
export function motionScene(card) {
  const { area, wide } = card;
  const panels = [];
  if (wide) {
    const w = (area.w - GUTTER * 2) / 3;
    for (let i = 0; i < 3; i += 1) panels.push({ x: area.x + i * (w + GUTTER), y: area.y, w, h: area.h });
  } else {
    const h = (area.h - GUTTER * 2) / 3;
    for (let i = 0; i < 3; i += 1) panels.push({ x: area.x, y: area.y + i * (h + GUTTER), w: area.w, h });
  }
  const angles = [-11, 0, 11];
  panels.forEach((panel, index) => {
    const clipId = card.clip(rectD(panel));
    const elbow = [panel.x + panel.w * (wide ? 0.5 : 0.56), panel.y + panel.h * (wide ? 0.2 : 0.16)];
    const parts = [];
    parts.push(card.spotLayer(halftone(card, { rect: panel, cell: 13, angle: 45, radius: (u, v) => Math.max(0, Math.min(1, (v * 1.1 - 0.15 + (index === 1 ? 0.35 : 0)))) * 8.4 })));
    const k = Math.min(panel.w / 130, panel.h / 190);
    parts.push(signBracket(elbow[0], elbow[1], panel.x, k));
    if (index > 0) parts.push(hangingSign(elbow[0], elbow[1], angles[index - 1], k, { ghost: true }));
    if (index > 0) {
      const tipRadius = -122 * k;
      const trails = [0, 16, 32].map((d) => {
        const pts = [];
        for (let k = 0; k <= 10; k += 1) {
          const a = angles[index - 1] + (angles[index] - angles[index - 1] - 2) * (k / 10);
          pts.push(rotate([elbow[0] + (52 + d * 0.4) * k, elbow[1] - tipRadius + d * k * 0.3], a, elbow));
        }
        return taper(pts, { width: 4.6 * k, start: 0.8, end: 0.08, tip: 0.05 });
      });
      parts.push(`<path d="${trails.join("")}" class="k"/>`);
    }
    parts.push(hangingSign(elbow[0], elbow[1], angles[index], k, { spotLayer: (part) => card.spotLayer(part) }));
    card.add(`<g clip-path="url(#${clipId})">${parts.join("")}</g>`, frame(panel, 5));
    card.add(badge(panel.x + 22, panel.y + 22, index + 1, 15));
  });
  const last = panels[2];
  const bx = wide ? last.x + last.w * 0.36 : last.x + last.w * 0.22;
  const by = wide ? last.y + last.h * 0.18 : last.y + last.h * 0.42;
  card.add(balloon({ cx: bx, cy: by, rx: Math.min(last.w * 0.3, 74), ry: Math.min(last.h * 0.18, 44), tail: wide ? [bx + 40, by + 86] : [bx + 70, by + 50], stroke: 4 }));
  card.slot("creak", [bx, by], { ko: "끼익", en: "Creak", maxChars: BALLOON_MAX_CHARS, tone: "head" });
  // 칸 사이 차례 표시.
  for (let i = 0; i < 2; i += 1) {
    const a = panels[i];
    const c = wide ? [a.x + a.w + GUTTER / 2, a.y + a.h * 0.5] : [a.x + a.w * 0.5, a.y + a.h + GUTTER / 2];
    const tri = wide ? poly([[c[0] - 10, c[1] - 16], [c[0] + 12, c[1]], [c[0] - 10, c[1] + 16]]) : poly([[c[0] - 16, c[1] - 10], [c[0], c[1] + 12], [c[0] + 16, c[1] - 10]]);
    card.add(`<path d="${tri}" class="k" stroke="${PAPER}" stroke-width="4" paint-order="stroke"/>`);
  }
}

/** 거친 밑그림 선 — 같은 윤곽을 두세 번 흔들려 긋는다. */
function sketchy(card, points, passes = 2, jitter = 3) {
  const out = [];
  for (let k = 0; k < passes; k += 1) out.push(line(points.map(([x, y]) => [x + (card.random() - 0.5) * jitter * 2, y + (card.random() - 0.5) * jitter * 2])));
  return out.join("");
}

function ringPoints(cx, cy, rx, ry, count = 24) {
  const pts = [];
  for (let i = 0; i <= count; i += 1) pts.push([cx + Math.cos((i / count) * Math.PI * 2) * rx, cy + Math.sin((i / count) * Math.PI * 2) * ry]);
  return pts;
}

/** 배우기 — 왼쪽 밑그림 컷 → 오른쪽 완성 컷. 별색 파랑(인쇄되지 않는 연필 색). */
export function learnScene(card) {
  const { area, wide } = card;
  const tab = 50;
  const gap = wide ? 74 : 70;
  const A = wide
    ? { x: area.x, y: area.y + tab, w: (area.w - gap) / 2, h: area.h - tab }
    : { x: area.x, y: area.y + tab, w: area.w, h: (area.h - gap - tab * 2) / 2 };
  const B = wide
    ? { x: A.x + A.w + gap, y: A.y, w: A.w, h: A.h }
    : { x: area.x, y: A.y + A.h + gap + tab, w: area.w, h: A.h };
  const u = Math.min(A.w * 0.0058, A.h * 0.0052);
  const wallTop = (rect) => rect.y + rect.h * 0.74;
  const catAt = (rect) => [rect.x + rect.w * 0.44, wallTop(rect)];
  // 왼쪽: 파랑 연필 밑그림 — 구조 원, 중심선, 흔들린 윤곽.
  const [ax, ay] = catAt(A);
  const cat = catSilhouette(ax, ay, u);
  const sketch = [
    sketchy(card, ringPoints(...cat.parts.body[0], cat.parts.body[1], cat.parts.body[2]), 2, 3),
    sketchy(card, ringPoints(...cat.parts.head[0], cat.parts.head[1], cat.parts.head[2]), 2, 2.5),
    sketchy(card, [[ax, ay - 112 * u], [ax, ay + 6]], 1, 1),
    sketchy(card, [[ax - 22 * u, ay - 74 * u], [ax + 22 * u, ay - 74 * u]], 1, 1),
    sketchy(card, [[ax - 16 * u, ay - 78 * u], [ax - 13 * u, ay - 100 * u], [ax - 2 * u, ay - 88 * u]], 2, 2),
    sketchy(card, [[ax + 16 * u, ay - 78 * u], [ax + 13 * u, ay - 100 * u], [ax + 2 * u, ay - 88 * u]], 2, 2),
    sketchy(card, [[ax + 20 * u, ay - 6 * u], [ax + 38 * u, ay - 6 * u], [ax + 47 * u, ay - 22 * u], [ax + 42 * u, ay - 40 * u], [ax + 34 * u, ay - 46 * u]], 2, 2.5),
    sketchy(card, [[A.x + 8, wallTop(A)], [A.x + A.w - 8, wallTop(A)]], 2, 2),
    sketchy(card, [[A.x + 8, wallTop(A) + (A.y + A.h - wallTop(A)) * 0.5], [A.x + A.w - 8, wallTop(A) + (A.y + A.h - wallTop(A)) * 0.5]], 1, 2),
    sketchy(card, [[A.x + A.w * 0.78, A.y + A.h * 0.2], ...ringPoints(A.x + A.w * 0.78, A.y + A.h * 0.24, 24, 24, 14).slice(1)], 1, 2),
  ].join("");
  const sketchBalloon = sketchy(card, ringPoints(A.x + A.w * 0.26, A.y + A.h * 0.2, Math.min(A.w * 0.17, 54), 34, 20), 2, 2.5);
  card.add(`<path d="${sketch}${sketchBalloon}" class="sk" stroke-width="3.2"/>`);
  // 오른쪽: 하늘(파랑 면 + 망점), 달, 담장, 먹 고양이, '냥'.
  const bClip = card.clip(rectD(B));
  const skyBottom = wallTop(B);
  card.add(card.spotLayer(`<g clip-path="url(#${bClip})"><path d="${rectD({ x: B.x, y: B.y, w: B.w, h: (skyBottom - B.y) * 0.68 })}" class="s"/>${halftone(card, { rect: { x: B.x, y: B.y + (skyBottom - B.y) * 0.64, w: B.w, h: (skyBottom - B.y) * 0.36 }, cell: 10, radius: (uu, v) => Math.max(0, 1 - v) * 7.4 })}</g>`));
  const moon = [B.x + B.w * 0.78, B.y + B.h * 0.24];
  card.add(`<path d="${ellipse(moon[0], moon[1], 26, 26)}" class="p" stroke="${INK}" stroke-width="4"/>`);
  const bricks = [];
  for (let r = 0; r < 4; r += 1) {
    const y = skyBottom + r * ((B.y + B.h - skyBottom) / 4);
    bricks.push(`M${n(B.x)} ${n(y)}h${n(B.w)}`);
    for (let c = 0; c < 9; c += 1) bricks.push(`M${n(B.x + (c + (r % 2) * 0.5) * (B.w / 8))} ${n(y)}v${n((B.y + B.h - skyBottom) / 4)}`);
  }
  card.add(card.spotLayer(halftone(card, { rect: { x: B.x, y: skyBottom, w: B.w, h: B.y + B.h - skyBottom }, cell: 9, radius: () => 3 })));
  card.add(`<g clip-path="url(#${bClip})"><path d="${bricks.join("")}" class="o" stroke-width="3"/></g>`);
  const [bx, by] = catAt(B);
  card.add(solid(catSilhouette(bx, by, u).body, 'class="k"'));
  card.add(frame(A, 5), frame(B, 5));
  card.add(balloon({ cx: B.x + B.w * 0.26, cy: B.y + B.h * 0.2, rx: Math.min(B.w * 0.17, 54), ry: 34, tail: [bx - 18 * u, by - 92 * u], stroke: 4 }));
  card.slot("meow", [B.x + B.w * 0.26, B.y + B.h * 0.2], { ko: "냥", en: "Meow", maxChars: BALLOON_MAX_CHARS, tone: "head" });
  // 단계 표지와 화살표.
  card.add(badge(A.x + 18, A.y - tab / 2 - 2, 1, 16), badge(B.x + 18, B.y - tab / 2 - 2, 2, 16));
  card.slot("sketch", [A.x + 44, A.y - tab / 2 - 2], { ko: "밑그림", en: "Sketch", anchor: "start", tone: "head" });
  card.slot("inks", [B.x + 44, B.y - tab / 2 - 2], { ko: "펜 선", en: "Inks", anchor: "start", tone: "head" });
  const arrow = wide
    ? brushArrow([[A.x + A.w + 10, A.y + A.h * 0.5], [B.x - 30, A.y + A.h * 0.5 - 4]], { width: 15, head: 28 })
    : brushArrow([[area.x + area.w * 0.5, A.y + A.h + 8], [area.x + area.w * 0.5 + 2, B.y - tab - 22]], { width: 15, head: 26 });
  card.add(`<path d="${arrow}" class="k"/>`);
}
