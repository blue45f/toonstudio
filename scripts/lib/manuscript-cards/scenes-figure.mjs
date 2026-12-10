// 인물 대신 물건으로 그린 장면 — 재킷 턴어라운드 시트, 소실점 거리(자전거·우산). 움직임·학습 장면은 scenes-motion.mjs.
import { at, capsule, ellipse, inset, line, n, poly } from "./geometry.mjs";
import { bicycle, jacketOnHanger, umbrella } from "./objects.mjs";
import { INK, PAPER, brushArrow, frame, halftone, rectD, solid } from "./print.mjs";

const GUTTER = 14;

/** 캐릭터 — 같은 실루엣의 앞·옆·뒤와 눈금선. 별색 앰버. */
export function characterScene(card) {
  const { area, wide } = card;
  const views = [["front", { ko: "앞", en: "Front", tone: "head" }], ["side", { ko: "옆", en: "Side", tone: "head" }], ["back", { ko: "뒤", en: "Back", tone: "head" }]];
  let stage;
  let columns;
  if (wide) {
    const w = (area.w - GUTTER * 2) / 3;
    columns = views.map((_, i) => ({ x: area.x + i * (w + GUTTER), y: area.y, w, h: area.h }));
    stage = area;
  } else {
    stage = { x: area.x, y: area.y, w: area.w, h: Math.round(area.h * 0.64) };
    const w = stage.w / 3;
    columns = views.map((_, i) => ({ x: stage.x + i * w, y: stage.y, w, h: stage.h }));
  }
  const u = Math.min(stage.h * 0.66 / 100, columns[0].w * 0.82 / 44);
  const feetY = stage.y + stage.h * 0.84;
  // 별색: 바닥 띠 + 위로 옅어지는 망점, 웃옷.
  const floorTop = feetY - 6;
  for (const column of wide ? columns : [stage]) {
    card.add(card.spotLayer(`<path d="${rectD({ x: column.x, y: floorTop, w: column.w, h: column.y + column.h - floorTop })}" class="s"/>`
      + halftone(card, { rect: { x: column.x, y: column.y, w: column.w, h: floorTop - column.y }, cell: 11, radius: (uu, v) => Math.max(0, v - 0.28) * 7.6 })));
  }
  // 눈금선 — 머리끝·턱·어깨·허리·무릎·발.
  const marks = [-100, -77, -73, -42, -22, 0];
  const guide = marks.map((m) => `M${n(stage.x)} ${n(feetY + m * u)}h${n(stage.w)}`).join("");
  card.add(`<path d="${guide}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-dasharray="7 6" opacity=".55"/>`);
  for (const [index, [view, word]] of views.entries()) {
    const column = columns[index];
    const cx = column.x + column.w / 2;
    const coat = jacketOnHanger(view, cx, feetY, u);
    card.add(solid(coat.ink, 'class="k"'));
    card.add(card.spotLayer(solid(coat.jacket, 'class="s"')));
    card.add(solid(coat.jacket, `class="o" stroke-width="${n(0.9 * u)}"`), `<path d="${coat.detail}" fill="none" stroke="${INK}" stroke-width="${n(1.1 * u)}" stroke-linecap="round"/>`);
    card.slot(view, [cx, column.y + column.h - (wide ? 30 : 26)], word);
  }
  if (wide) for (const column of columns) card.add(frame(column, 5));
  else {
    card.add(`<path d="M${n(stage.x + stage.w / 3)} ${stage.y}v${stage.h}M${n(stage.x + (stage.w * 2) / 3)} ${stage.y}v${stage.h}" fill="none" stroke="${INK}" stroke-width="2" stroke-dasharray="4 6"/>`);
    card.add(frame(stage, 5));
    characterTallExtras(card, { x: area.x, y: stage.y + stage.h + GUTTER, w: area.w, h: area.y + area.h - (stage.y + stage.h + GUTTER) }, u);
  }
  // 머리 수 눈금(왼쪽).
  const scaleX = stage.x + 14;
  const ticks = [];
  for (let k = 0; k <= 7; k += 1) ticks.push(`M${n(scaleX)} ${n(feetY - k * (100 / 7) * u)}h12`);
  card.add(`<path d="M${n(scaleX)} ${n(feetY)}V${n(feetY - 100 * u)}${ticks.join("")}" class="o" stroke-width="2.4"/>`);
}

/** 세로형 아래 칸 — 웃옷 색 견본과 한 바퀴 도는 화살표. */
function characterTallExtras(card, rect, u) {
  const half = (rect.w - GUTTER) / 2;
  const left = { x: rect.x, y: rect.y, w: half, h: rect.h };
  const right = { x: rect.x + half + GUTTER, y: rect.y, w: half, h: rect.h };
  const r = Math.min(left.w, left.h) * 0.2;
  const swatch = (fx, cls) => `<path d="${ellipse(...at(left, fx, 0.5), r, r)}" class="${cls}" stroke="${INK}" stroke-width="4"/>`;
  card.add(card.spotLayer(`<path d="${ellipse(...at(left, 0.24, 0.5), r, r)}" class="s"/>`));
  card.add(`<path d="${ellipse(...at(left, 0.24, 0.5), r, r)}" class="o" stroke-width="4"/>${swatch(0.5, "k")}${swatch(0.76, "p")}`);
  const c = at(right, 0.5, 0.52);
  const R = Math.min(right.w, right.h) * 0.3;
  const arc = [];
  for (let i = 0; i <= 16; i += 1) {
    const a = (-150 + i * 17.5) * Math.PI / 180;
    arc.push([c[0] + Math.cos(a) * R, c[1] + Math.sin(a) * R * 0.45]);
  }
  card.add(card.spotLayer(`<path d="${ellipse(c[0], c[1], R * 1.12, R * 0.6)}" class="s"/>`));
  card.add(`<path d="${brushArrow(arc, { width: 10, head: 20 })}" class="k"/>`);
  const mini = jacketOnHanger("front", c[0], c[1] + R * 0.5, u * 0.42);
  card.add(solid(mini.ink, 'class="k"'), solid(mini.jacket, `class="p" stroke="${INK}" stroke-width="${n(1.6 * u * 0.42)}"`));
  card.add(frame(left, 5), frame(right, 5));
}

/** 배경 — 소실점이 보이는 거리 한 컷과 카메라 틀. 별색 파랑. */
export function streetScene(card) {
  const P = card.area;
  const wide = card.wide;
  const vp = at(P, wide ? 0.56 : 0.52, wide ? 0.5 : 0.47);
  const towards = (x0, y0, x) => y0 + (vp[1] - y0) * ((x - x0) / (vp[0] - x0));
  const pClip = card.clip(rectD(P));
  const parts = [];
  // 하늘: 위는 납작한 파랑, 지평선 쪽으로 망점이 옅어진다.
  const skyH = vp[1] - P.y;
  parts.push(card.spotLayer(`<path d="${rectD({ x: P.x, y: P.y, w: P.w, h: skyH * 0.55 })}" class="s"/>${halftone(card, { rect: { x: P.x, y: P.y + skyH * 0.5, w: P.w, h: skyH * 0.5 }, cell: 11, radius: (u, v) => Math.max(0, 1 - v) * 8 })}`));
  // 왼쪽 건물(정면 + 소실점으로 들어가는 옆면).
  const L = { x0: P.x + P.w * (wide ? 0.17 : 0.2), top: P.y + P.h * 0.07, bottom: P.y + P.h * 0.85, x1: P.x + P.w * (wide ? 0.44 : 0.4) };
  const R = { x0: P.x + P.w * (wide ? 0.85 : 0.82), top: P.y + P.h * 0.17, bottom: P.y + P.h * 0.85, x1: P.x + P.w * (wide ? 0.66 : 0.64) };
  const side = (b) => [[b.x0, b.top], [b.x1, towards(b.x0, b.top, b.x1)], [b.x1, towards(b.x0, b.bottom, b.x1)], [b.x0, b.bottom]];
  // 먼 건물들.
  const far = [];
  const farBase = towards(L.x0, L.bottom, L.x1);
  for (let i = 0; i < 5; i += 1) {
    const x = L.x1 + ((R.x1 - L.x1) / 5) * i;
    const top = vp[1] - (18 + card.random() * 46) * (P.h / 500);
    far.push(rectD({ x, y: top, w: (R.x1 - L.x1) / 5 - 2, h: farBase - top }));
  }
  parts.push(`<path d="${far.join("")}" class="p" stroke="${INK}" stroke-width="2.5"/><path d="${far.join("")}" fill="url(#${card.id}hk)" opacity=".45"/>`);
  // 정면(종이) + 창.
  const front = (x, w, top, bottom) => {
    const windows = [];
    const cols = Math.max(2, Math.floor(w / 34));
    for (let c = 0; c < cols; c += 1) for (let r = 0; r < 6; r += 1) {
      const wx = x + 8 + c * ((w - 16) / cols);
      const wy = top + 16 + r * ((bottom - top - 30) / 6);
      windows.push(rectD({ x: wx, y: wy, w: (w - 16) / cols - 10, h: (bottom - top - 30) / 6 - 14 }));
    }
    return `<path d="${rectD({ x, y: top, w, h: bottom - top })}" class="p" stroke="${INK}" stroke-width="4"/><path d="${windows.join("")}" class="k"/>`;
  };
  parts.push(front(P.x - 4, L.x0 - P.x + 4, L.top, L.bottom), front(R.x0, P.x + P.w - R.x0 + 4, R.top, R.bottom));
  // 옆면: 왼쪽은 그늘(파랑 망점), 오른쪽은 종이 + 창 몇 개 파랑.
  const windowsOn = (b, cls) => {
    const quads = [];
    for (let i = 0; i < 5; i += 1) {
      const t0 = 1 - 1 / (1 + 0.5 * i);
      const t1 = 1 - 1 / (1 + 0.5 * (i + 0.62));
      const xa = b.x0 + (b.x1 - b.x0) * t0;
      const xb = b.x0 + (b.x1 - b.x0) * t1;
      for (let r = 0; r < 5; r += 1) {
        const f0 = 0.08 + r * 0.17;
        const f1 = f0 + 0.1;
        const y = (x, f) => towards(b.x0, b.top, x) + (towards(b.x0, b.bottom, x) - towards(b.x0, b.top, x)) * f;
        quads.push(poly([[xa, y(xa, f0)], [xb, y(xb, f0)], [xb, y(xb, f1)], [xa, y(xa, f1)]]));
      }
    }
    return `<path d="${quads.join("")}" class="${cls}"/>`;
  };
  parts.push(`<path d="${poly(side(L))}" class="p"/>`);
  parts.push(card.spotLayer(halftone(card, { rect: { x: L.x0, y: L.top, w: L.x1 - L.x0, h: L.bottom - L.top }, clipD: poly(side(L)), cell: 9, radius: () => 3.4 })));
  parts.push(windowsOn(L, "k"), `<path d="${poly(side(L))}" class="o" stroke-width="4"/>`);
  parts.push(`<path d="${poly(side(R))}" class="p" stroke="${INK}" stroke-width="4"/>`);
  parts.push(card.spotLayer(windowsOn(R, "s")), `<path d="${poly(side(R))}" class="o" stroke-width="4"/>`);
  // 길: 연석, 가운데 점선(원근으로 커진다).
  const ground = (x) => [x, P.y + P.h];
  const curbL = [[L.x1, farBase], ground(P.x + P.w * (wide ? 0.06 : 0.02))];
  const curbR = [[R.x1, towards(R.x0, R.bottom, R.x1)], ground(P.x + P.w * (wide ? 0.97 : 1))];
  parts.push(`<path d="${line(curbL)}${line(curbR)}M${n(P.x)} ${n(L.bottom)}L${n(L.x0)} ${n(L.bottom)}L${n(L.x1)} ${n(farBase)}M${n(R.x0)} ${n(R.bottom)}L${n(P.x + P.w)} ${n(R.bottom)}" class="o" stroke-width="4"/>`);
  const dashes = [];
  const roadEnd = ground(P.x + P.w * 0.5)[0];
  for (let i = 0; i < 6; i += 1) {
    const t0 = 1 - 1 / (1 + 0.45 * i);
    const t1 = 1 - 1 / (1 + 0.45 * (i + 0.5));
    const pt = (t, side) => {
      const x = vp[0] + (roadEnd - vp[0]) * t;
      const y = vp[1] + (P.y + P.h - vp[1]) * t;
      return [x + side * 14 * t, y];
    };
    dashes.push(poly([pt(t0, -1), pt(t1, -1), pt(t1, 1), pt(t0, 1)]));
  }
  parts.push(`<path d="${dashes.join("")}" class="k"/>`);
  // 전봇대와 전선.
  const poleX = P.x + P.w * (wide ? 0.92 : 0.9);
  const farPoleX = R.x1 + 6;
  const farTop = towards(R.x0, R.top, farPoleX) - 22;
  const wire = (dy) => `M${n(poleX)} ${n(P.y + P.h * 0.12 + dy)}Q${n((poleX + farPoleX) / 2)} ${n(P.y + P.h * 0.26 + dy)} ${n(farPoleX)} ${n(farTop + dy * 0.3)}`;
  parts.push(`<path d="${wire(0)}${wire(14)}${wire(-20)}" class="o" stroke-width="2.2"/>`);
  parts.push(`<path d="${capsule([poleX, P.y - 10], [poleX, P.y + P.h + 10], 16)}${capsule([farPoleX, farTop], [farPoleX, farBase + 8], 4)}${capsule([poleX - 34, P.y + P.h * 0.13], [poleX + 34, P.y + P.h * 0.13], 6)}" class="k"/>`);
  // 길 위에는 사람 대신 물건 — 세워 둔 자전거와 바닥에 놓인 펼친 우산.
  const groundY = P.y + P.h * 0.86;
  const bike = bicycle(vp[0] - P.w * 0.16, groundY, P.h * 0.0042);
  parts.push(`<path d="${bike.wheels}" class="k" fill-rule="evenodd"/><path d="${bike.ink}" class="k"/>`);
  const brolly = umbrella(vp[0] + P.w * 0.12, groundY - P.h * 0.14, P.h * 0.11, 24);
  parts.push(card.spotLayer(`<path d="${brolly.canopy}" class="s"/>`), `<path d="${brolly.canopy}" class="o" stroke-width="4"/><path d="${brolly.ribs}" class="o" stroke-width="2.4"/><path d="${brolly.ink}" class="k"/>`);
  // 소실점 안내선.
  const rays = [];
  for (let i = 0; i < 14; i += 1) {
    const a = (i / 14) * Math.PI * 2 + 0.11;
    rays.push(`M${n(vp[0])} ${n(vp[1])}L${n(vp[0] + Math.cos(a) * 900)} ${n(vp[1] + Math.sin(a) * 900)}`);
  }
  parts.push(`<path d="${rays.join("")}" fill="none" stroke="${INK}" stroke-width="1.2" stroke-opacity=".32"/>`);
  parts.push(`<path d="${ellipse(vp[0], vp[1], 6, 6)}" class="o" stroke-width="2.4"/>`);
  card.add(`<g clip-path="url(#${pClip})">${parts.join("")}</g>`, frame(P));
  // 카메라 틀 — 점선 사각 + 굵은 모서리 + 가운데 십자.
  const cam = inset(P, P.w * 0.11, P.h * 0.13);
  const k = Math.min(cam.w, cam.h) * 0.12;
  const corners = [[cam.x, cam.y, 1, 1], [cam.x + cam.w, cam.y, -1, 1], [cam.x, cam.y + cam.h, 1, -1], [cam.x + cam.w, cam.y + cam.h, -1, -1]]
    .map(([x, y, dx, dy]) => `M${n(x + dx * k)} ${n(y)}H${n(x)}V${n(y + dy * k)}`).join("");
  const cc = at(cam, 0.5, 0.5);
  card.add(`<path d="${rectD(cam)}" fill="none" stroke="${PAPER}" stroke-width="7" stroke-dasharray="12 9"/><path d="${rectD(cam)}" fill="none" stroke="${INK}" stroke-width="3" stroke-dasharray="12 9"/>`
    + `<path d="${corners}" fill="none" stroke="${PAPER}" stroke-width="14" stroke-linecap="square"/><path d="${corners}" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="square"/>`
    + `<path d="M${n(cc[0] - 16)} ${n(cc[1])}h32M${n(cc[0])} ${n(cc[1] - 16)}v32" fill="none" stroke="${INK}" stroke-width="3"/>`);
}
