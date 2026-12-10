// 2차: 원고 더미 위 네 장면. 좌표계 1000×1000(맨 위 종이의 왼쪽 위 모서리가 원점, 무대에서 −5° 기울어 있다).
// 규칙: 마크업에 적힌 상태 = 끝 프레임. 애니메이션은 시작 상태만 keyframes로 준다.
// 공유 정의(종이결·망점·안내선)는 늘 보이는 책상 SVG(deskSvg)에 두고 장면들이 참조한다.
import { ribbon, balloon, focusLines, intersect, mulberry, fmt as f, P } from "./geometry.mjs";
import { grainDataUri } from "./grain.mjs";

const st = (o) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(";");
const EASE_PEN = "cubic-bezier(.5,.02,.2,1)";
const EASE_FAST = "cubic-bezier(.3,.1,.2,1)";
const EASE_RULER = "cubic-bezier(.45,0,.35,1)";
const EASE_WIPE = "cubic-bezier(.35,0,.15,1)";

class Scene {
  constructor(key, { still = false } = {}) {
    this.key = key; this.still = still; this.defs = []; this.n = 0;
  }
  id(name) { this.n += 1; return `${this.key}-${name}-${this.n}`; }
  /** 마스크로 드러나는 획. still이면 마스크 없이 완성 획만. under>0이면 종이색 테를 깔아 아래 선을 끊는다. */
  stroke(center, { w, at, dur, ease = EASE_PEN, under = 0, opts = {}, nib = false, cls = "ink" }) {
    const shape = ribbon(center, { w, ...opts });
    const knock = under ? `<path class="knock" d="${shape}" stroke-width="${under * 2}"/>` : "";
    if (this.still) return `${knock}<path class="${cls}" d="${shape}"/>`;
    const id = this.id("m");
    this.defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-500" y="-500" width="2500" height="2500"><path class="mk a-draw" pathLength="1" d="${center}" stroke-width="${Math.round(w + under * 2 + 12)}" style="${st({ d: `${at + (nib ? 60 : 0)}ms`, t: `${dur}ms`, e: ease })}"/></mask>`);
    return `<g mask="url(#${id})">${knock}<path class="${cls}" d="${shape}"/></g>${nib ? this.nib(center, at, dur, ease) : ""}`;
  }
  nib(center, at, dur, ease) {
    if (this.still) return "";
    return `<path class="nib a-nib" pathLength="1" d="${center}" style="${st({ d: `${at}ms`, t: `${dur}ms`, e: ease })}"/>`;
  }
  /** 직사각 닦기 마스크로 덩어리(톤·먹칠·해칭 묶음)를 한 번에 드러낸다. 움직이는 것은 사각형 하나의 transform뿐. */
  wipe(inner, { x, y, w, h, at, dur, dir = "x", angle = 0, ease = EASE_WIPE }) {
    if (this.still) return inner;
    const id = this.id("w");
    const cx = x + w / 2, cy = y + h / 2;
    this.defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-500" y="-500" width="2500" height="2500"><g transform="rotate(${angle} ${f(cx)} ${f(cy)})"><rect class="wipe a-wipe${dir}" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" style="${st({ d: `${at}ms`, t: `${dur}ms`, e: ease })}"/></g></mask>`);
    return `<g mask="url(#${id})">${inner}</g>`;
  }
  anim(cls, vars) { return this.still ? "" : ` class="${cls}" style="${st(vars)}"`; }
}

/* ------------------------------------------------------------- 책상(늘 보임) */
export function guides() {
  // 재단선(바깥) · 기본틀(안쪽) · 변 가운데 중심 표시 · 위·왼쪽 여백 눈금. 옅은 회갈색.
  let ticks = "";
  for (let x = 100; x <= 900; x += 50) ticks += `M${x} 30V${x % 100 === 0 ? 44 : 37}`;
  for (let y = 100; y <= 900; y += 50) ticks += `M30 ${y}H${y % 100 === 0 ? 44 : 37}`;
  const centers = "M500 4V52M488 18H512M4 500H52M18 488V512M500 948V996M488 982H512M948 500H996M982 488V512";
  // <use>로 복제되면 바깥 CSS 선택자가 닿지 않는다. 그래서 색은 상속되는 변수를 인라인 style로 건다.
  return `<g style="fill:none;stroke:var(--guide,oklch(0.8 0.022 70));stroke-width:1.4"><rect x="24" y="24" width="952" height="952"/><rect x="60" y="60" width="880" height="880" stroke-width="2"/><path d="${ticks}${centers}"/></g>`;
}
export function paperFace() {
  return `<rect x="0" y="0" width="2400" height="1060" style="fill:var(--paper)"/><rect x="0" y="0" width="2400" height="1060" mask="url(#grain-m)" style="fill:var(--ink)"/>${guides()}`;
}
export function toneDefs() {
  const radii = [3.3, 2.7, 2.1, 1.5, 0.9];
  return radii.map((r, i) => `<pattern id="tone-${i}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="4.5" cy="4.5" r="${r}" class="dot"/></pattern>`).join("")
    + `<pattern id="tone-flat" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="4" cy="4" r="1.8" class="dot"/></pattern>`
    + `<pattern id="tone-shadow" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="3.5" cy="3.5" r="1.9" class="dot"/></pattern>`;
}
export function deskSvg() {
  const grain = grainDataUri();
  return `<svg class="ink-desk" viewBox="0 0 1000 1000" overflow="visible" aria-hidden="true" focusable="false"><defs>`
    + `<pattern id="grain-p" width="64" height="64" patternUnits="userSpaceOnUse"><image href="${grain}" width="64" height="64"/></pattern>`
    + `<mask id="grain-m" maskUnits="userSpaceOnUse" x="-100" y="-100" width="2600" height="2600"><rect x="-100" y="-100" width="2600" height="2600" fill="url(#grain-p)"/></mask>${toneDefs()}<g id="paper-face">${paperFace()}</g></defs>`
    // 원고 더미: 아래 두 장은 어긋난 각도, 맨 위 장의 그림자는 번지지 않는 어긋난 면
    + `<rect class="paper-under2" x="-30" y="40" width="2400" height="1060" transform="rotate(-5)"/>`
    + `<rect class="paper-under" x="-6" y="-30" width="2400" height="1070" transform="rotate(3.2)"/>`
    + `<rect class="paper-cast" x="16" y="22" width="2400" height="1060"/>`
    + `<use href="#paper-face"/></svg>`;
}

const svgOpen = (key) => `<svg class="ink-scene" data-scene="${key}" viewBox="0 0 1000 1000" overflow="visible" focusable="false" aria-hidden="true">`;
const burst = () => `<path class="burst a-burst" d="${focusLines({ cx: 520, cy: 470, count: 56, r0: 320, r1: 1400, seed: 11, wide: 22 })}" style="${st({ d: "0ms", t: "300ms" })}"/>`;
const poly = (pts) => `M${pts.map(P).join("L")}Z`;

/** 칸 안 집중선: 중심을 칸 밖에 둔 비대칭 방사. */
function panelFocus({ cx, cy, r0, count, seed, wide = 20 }) {
  return `<path class="ink" d="${focusLines({ cx, cy, count, r0, r1: 1500, seed, wide })}"/>`;
}
function gradTone(x, y, w, h, flip = false) {
  const band = h / 5;
  return [0, 1, 2, 3, 4].map((i) => `<rect x="${f(x)}" y="${f(y + band * i)}" width="${f(w)}" height="${f(band + 0.6)}" fill="url(#tone-${flip ? 4 - i : i})"/>`).join("");
}

/* ------------------------------------------------------------------ 1. 그리기 */
export const S1 = {
  A: [[66, 72], [936, 64], [942, 392], [70, 426]],
  B: [[70, 458], [452, 446], [430, 934], [66, 930]],
  C: [[486, 444], [944, 424], [936, 936], [464, 934]],
  swoosh: "M118 356 C300 384 560 302 700 192 C786 124 866 92 1020 66",
};
export function sceneDraw({ still = false, key = "s1" } = {}) {
  const s = new Scene(key, { still });
  const { A, B, C } = S1;
  s.defs.push(`<clipPath id="${key}-A"><path d="${poly(A)}"/></clipPath><clipPath id="${key}-B"><path d="${poly(B)}"/></clipPath><clipPath id="${key}-C"><path d="${poly(C)}"/></clipPath>`);
  // 손으로 빠르게 그은 컷 틀: 한 획으로 네 변을 돈다(모서리에서 살짝 넘치고 굵기가 변한다).
  // 자 없이 그은 컷 틀: 네 변을 따로 긋되, 변마다 모서리를 조금 지나쳐 교차한다(펜을 떼며 가늘어짐).
  // 드러내는 마스크는 네 모서리를 도는 한 줄이라 동시에 움직이는 획은 틀 하나당 1개.
  const orng = mulberry(41);
  const sides = (q) => q.map((a, i) => {
    const b = q[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    const ux = dx / L, uy = dy / L, o1 = 4 + orng() * 8, o2 = 9 + orng() * 12;
    return ribbon(`M${P([a[0] - ux * o1, a[1] - uy * o1])} L${P([b[0] + ux * o2, b[1] + uy * o2])}`, { w: 7.5, tin: 0.05, tout: 0.12, wob: 0.15, ph: i * 0.3, min: 2.5, step: 40 });
  }).join("");
  const frame = (q, at, dur) => {
    const shape = sides(q);
    const center = `M${q.map(P).join("L")}L${P(q[0])}`;
    if (s.still) return `<path class="ink" d="${shape}"/>`;
    const id = s.id("m");
    s.defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-500" y="-500" width="2500" height="2500"><path class="mk a-draw" pathLength="1" d="${center}" stroke-width="54" stroke-linejoin="round" style="${st({ d: `${at}ms`, t: `${dur}ms`, e: EASE_FAST })}"/></mask>`);
    return `<g mask="url(#${id})"><path class="ink" d="${shape}"/></g>`;
  };
  const pencil = [A, B, C].map((q) => `<path class="pencil" d="${poly(q)}"/>`).join("") + `<path class="pencil" d="${S1.swoosh}"/>`;
  // A칸: 아래쪽 그라데이션 톤(가장 나중에 깔림)
  const toneA = `<g clip-path="url(#${key}-A)">${s.wipe(gradTone(66, 236, 880, 200, true), { x: 60, y: 230, w: 890, h: 200, at: 3050, dur: 520 })}</g>`;
  // B칸: 왼쪽 위 모서리 먹칠(붓으로 휘어 들어간 경계)
  const betaShape = `M60 450L460 440L452 548C352 566 250 612 170 690C130 730 96 790 60 860Z`;
  const beta = `<g clip-path="url(#${key}-B)">${s.wipe(`<path class="ink" d="${betaShape}"/>`, { x: 40, y: 430, w: 440, h: 460, at: 2150, dur: 380, angle: 35 })}</g>`;
  // B칸: 오른쪽 아래 해칭 묶음
  const rnd = mulberry(8);
  const hatch = Array.from({ length: 8 }, (_, i) => {
    const b = [214 + i * 27 + rnd() * 8, 904 - i * 4 - rnd() * 10];
    const L = 120 + Math.sin((i + 0.5) / 8 * Math.PI) * 110 + rnd() * 20;
    const a = -Math.PI / 3 + (rnd() - 0.5) * 0.08;
    const e = [b[0] + Math.cos(a) * L, b[1] + Math.sin(a) * L];
    return `<path class="ink" d="${ribbon(`M${P(b)} C${P([b[0] + Math.cos(a) * L * 0.4 + 3, b[1] + Math.sin(a) * L * 0.4 + 2])} ${P([b[0] + Math.cos(a) * L * 0.7 + 5, b[1] + Math.sin(a) * L * 0.7 + 3])} ${P(e)}`, { w: 5 + rnd() * 2.5, tin: 0.14, tout: 0.6, wob: 0.05 })}"/>`;
  }).join("");
  const hatchG = `<g clip-path="url(#${key}-B)">${s.wipe(hatch, { x: 200, y: 640, w: 260, h: 300, at: 2580, dur: 420, angle: -30 })}</g>`;
  // C칸: 중심이 칸 오른쪽 아래 밖에 있는 집중선
  const focusC = `<g clip-path="url(#${key}-C)"><g${s.anim("a-rush", { d: "1800ms", t: "300ms" })} style="transform-origin:1010px 990px">${panelFocus({ cx: 1010, cy: 990, r0: 230, count: 46, seed: 31, wide: 26 })}</g></g>`;
  const sw = s.stroke(S1.swoosh, { w: 34, at: 150, dur: 650, ease: EASE_PEN, under: 9, nib: true, opts: { tin: 0.07, tout: 0.4, wob: 0.12, ph: 0.15, skew: 0.18 } });
  // A칸 왼쪽 위: 말풍선 하나와 손글씨 대사 한 줄. 끝 그림이 "웹툰 원고"로 읽히게 한다(획 사이를 비켜 앉는다).
  // 무대에만 둔다. 무대는 화면 언어로 대사를 바꿔 넣지만, 정적 카드(still)는 로그인·소개 화면도 같은 파일을 써서
  // 영어 화면에 한글 대사가 남는다.
  const say = balloon({ cx: 300, cy: 168, rx: 196, ry: 84, tip: [92, 300], spread: 0.22, w: 6.5, heavy: 2.3, ph: 1.1, bend: 0.12, step: 40 });
  const sayLine = `<text class="t-script a-stamp" x="300" y="188" text-anchor="middle" style="font-size:58px;${st({ d: "3600ms", t: "160ms" })}">좋아, 간다!</text>`;
  const sayG = `<g class="a-pop" style="${st({ d: "3320ms", t: "420ms" })};transform-origin:92px 300px"><path class="knock" d="${say.fill}" stroke-width="10"/><path class="ink" fill-rule="evenodd" d="${say.outline}"/>${sayLine}</g>`;
  const body = [
    still ? "" : pencil,
    toneA, beta, hatchG, focusC,
    frame(A, 820, 300), frame(B, 1060, 260), frame(C, 1280, 280),
    sw, still ? "" : sayG, still ? "" : burst(),
  ].join("");
  return { svg: `${svgOpen("draw")}<defs>${s.defs.join("")}</defs>${body}</svg>`, defs: s.defs.join(""), body };
}

/* -------------------------------------------------------------- 2. 컷·말풍선 */
const C1a = [-40, 410], C1b = [1100, 540];
const dir1 = [C1b[0] - C1a[0], C1b[1] - C1a[1]];
const y1 = (x) => C1a[1] + (dir1[1] / dir1[0]) * (x - C1a[0]);
const C2a = [590, y1(590)], C2b = [520, 1000];
const dir2 = [C2b[0] - C2a[0], C2b[1] - C2a[1]];
const x2 = (y) => C2a[0] + (dir2[0] / dir2[1]) * (y - C2a[1]);

export function sceneCut({ still = false, key = "s2" } = {}) {
  const s = new Scene(key, { still });
  const k = 4;
  const topPiece = poly([[0, 0], [2400, 0], [2400, y1(2400)], [0, y1(0)]]);
  const blPiece = poly([[0, y1(0)], C2a, [x2(1060), 1060], [0, 1060]]);
  const brPiece = poly([C2a, [2400, y1(2400)], [2400, 1060], [x2(1060), 1060]]);
  const topB = poly([[60, 60], [940, 60], [940, y1(940) - k], [60, y1(60) - k]]);
  const B = intersect([0, y1(0) + k], dir1, [C2a[0] - k, C2a[1]], dir2);
  const Cc = intersect([C2a[0] - k, C2a[1]], dir2, [0, 940], [1, 0]);
  const blB = poly([[60, y1(60) + k], B, Cc, [60, 940]]);
  const B2 = intersect([0, y1(0) + k], dir1, [C2a[0] + k, C2a[1]], dir2);
  const G = intersect([C2a[0] + k, C2a[1]], dir2, [0, 940], [1, 0]);
  const brB = poly([B2, [940, y1(940) + k], [940, 940], G]);
  s.defs.push(`<clipPath id="${key}-top"><path d="${topPiece}"/></clipPath><clipPath id="${key}-bl"><path d="${blPiece}"/></clipPath><clipPath id="${key}-br"><path d="${brPiece}"/></clipPath>`
    + `<clipPath id="${key}-topin"><path d="${topB}"/></clipPath><clipPath id="${key}-blin"><path d="${blB}"/></clipPath><clipPath id="${key}-brin"><path d="${brB}"/></clipPath>`);
  const piece = (clip) => `<g clip-path="url(#${clip})"><use href="#paper-face"/></g>`;
  const border = (d, at) => (still ? `<path class="rule" d="${d}"/>` : `<path class="rule a-draw" pathLength="1" d="${d}" style="${st({ d: `${at}ms`, t: "420ms", e: EASE_RULER })}"/>`);
  const move = (to, at, dur) => (still ? ` style="transform:${to}"` : ` class="a-from" style="${st({ from: "translate(0px,0px)", to, d: `${at}ms`, t: `${dur}ms`, e: "var(--ease-out-expo)" })};transform:var(--to)"`);
  const cut1 = `M${P(C1a)} L${P(C1b)}`;
  const cut2 = `M${P([x2(y1(590) - 20), y1(590) - 20])} L${P([x2(1040), 1040])}`;
  const cutLine = (d, at, dur, fadeAt) => (still ? "" : `<g class="a-out" style="${st({ d: `${fadeAt}ms`, t: "120ms" })}"><path class="cut a-draw" pathLength="1" d="${d}" style="${st({ d: `${at + 40}ms`, t: `${dur}ms`, e: EASE_RULER })}"/></g>`);

  // 위 칸: 그라데이션 톤(위가 진하다) + 큰 말풍선, 꼬리는 오른쪽 칸 밖(화면 밖 화자)을 가리킨다.
  const tone = s.wipe(gradTone(56, 56, 890, 330), { x: 50, y: 50, w: 900, h: 340, at: 1620, dur: 460, dir: "y" });
  const big = balloon({ cx: 470, cy: 236, rx: 268, ry: 128, tip: [1010, 236], spread: 0.14, w: 9, heavy: 2.5, ph: 0.4, bend: 0.06 });
  const pop = (b, at, ox, oy, inner) => `<g${still ? "" : ` class="a-pop" style="${st({ d: `${at}ms`, t: "420ms" })};transform-origin:${ox}px ${oy}px"`}><path class="knock" d="${b.fill}" stroke-width="10"/><path class="balloon-fill" d="${b.fill}"/><path class="ink" fill-rule="evenodd" d="${b.outline}"/>${inner}</g>`;
  const words = `<text class="t-say${still ? "" : " a-stamp"}" x="452" y="268" text-anchor="middle"${still ? "" : ` style="${st({ d: "2480ms", t: "160ms" })}"`}>여기야!</text>`;
  // 왼쪽 아래 칸: 칸 아래 밖에 중심을 둔 집중선
  const focus = `<g clip-path="url(#${key}-blin)"><g${s.anim("a-rush", { d: "2700ms", t: "300ms" })} style="transform-origin:330px 1090px">${panelFocus({ cx: 330, cy: 1090, r0: 300, count: 52, seed: 17, wide: 24 })}</g></g>`;
  // 오른쪽 아래 칸: 먹칠 바탕 + 흰 말풍선 "…"
  const beta = `<g clip-path="url(#${key}-brin)">${s.wipe(`<rect class="ink" x="480" y="420" width="520" height="560"/>`, { x: 470, y: 400, w: 540, h: 600, at: 3080, dur: 380, angle: -20 })}</g>`;
  const small = balloon({ cx: 772, cy: 712, rx: 122, ry: 74, tip: [660, 830], spread: 0.34, w: 6, heavy: 2.2, ph: 1.7, bend: -0.16 });
  const dots = [732, 772, 812].map((x, i) => `<circle class="ink${still ? "" : " a-in"}" cx="${x}" cy="716" r="9"${still ? "" : ` style="${st({ d: `${3760 + i * 140}ms`, t: "90ms" })}"`}/>`).join("");
  const pencil = still ? "" : `<path class="pencil" d="${big.fill}"/><path class="pencil" d="${cut1}${cut2}"/>`;

  const body = [
    `<rect class="ink" x="0" y="0" width="2400" height="1060"/>`,
    `<g${move("translate(-4px,-15px)", 470, 420)}>`, piece(`${key}-top`), pencil, `<g clip-path="url(#${key}-topin)">${tone}</g>`, border(topB, 1280), pop(big, 2100, 1010, 236, words), `</g>`,
    `<g${move("translate(0px,15px)", 470, 420)}>`,
    `<g${move("translate(-15px,0px)", 1020, 380)}>`, piece(`${key}-bl`), focus, border(blB, 1350), `</g>`,
    `<g${move("translate(13px,0px)", 1020, 380)}>`, piece(`${key}-br`), beta, border(brB, 1420), pop(small, 3480, 660, 830, dots), `</g>`,
    cutLine(cut2, 760, 260, 1030), `</g>`,
    cutLine(cut1, 180, 280, 470),
    s.nib(cut1, 180, 280, EASE_RULER), s.nib(cut2, 760, 260, EASE_RULER),
    still ? "" : burst(),
  ].join("");
  return { svg: `${svgOpen("panel")}<defs>${s.defs.join("")}</defs>${body}</svg>`, defs: s.defs.join(""), body };
}

/* ---------------------------------------------------------------- 3. 이야기 */
export const STORY_LINES = [
  { text: "비 오는 저녁, 우체통 앞.", w: 486, steps: 14 },
  { text: "뒤에서 누가 부른다.", w: 410, steps: 11 },
  { text: "“여기야!”", w: 196, steps: 5 },
];
const BOX = { x: 64, w: 410, h: 252 };
const BOXES = [92, 382, 672];
export const CONTI = { BOX, BOXES };

export function contiParts({ x, w, h, ys }) {
  const [b1, b2, b3] = ys;
  const x0 = x, x1 = x + w, kx = w / 448, ky = h / 226, k = Math.min(kx, ky);
  const hy = b1 + h * 0.64, vp = [x0 + w * 0.64, hy];
  const persp = [[x0, b1 + h], [x0 + w * 0.3, b1 + h], [x1 - w * 0.1, b1 + h], [x1, b1 + h * 0.84]].map((q) => `M${P(vp)}L${P(q)}`).join("");
  const rnd = mulberry(21);
  const rain = Array.from({ length: 10 }, (_, i) => {
    const rx = x0 + w * 0.1 + i * w * 0.088 + rnd() * 8 * kx, ry = b1 + h * 0.08 + rnd() * h * 0.36;
    return `M${P([rx, ry])}L${P([rx - 13 * k, ry + 42 * k])}`;
  }).join("");
  const tx1 = x0 + w / 3, tx2 = x0 + (w * 2) / 3, ty1 = b2 + h / 3, ty2 = b2 + (h * 2) / 3;
  const thirds = `M${f(tx1)} ${b2}V${f(b2 + h)}M${f(tx2)} ${b2}V${f(b2 + h)}M${x0} ${f(ty1)}H${x1}M${x0} ${f(ty2)}H${x1}`;
  const sw = 36 * k, top = ty1 - 44 * k, bot = ty2 + 48 * k;
  const subj = `M${f(tx2 - sw)} ${f(bot)}V${f(top + sw)}Q${f(tx2 - sw)} ${f(top)} ${f(tx2)} ${f(top)}Q${f(tx2 + sw)} ${f(top)} ${f(tx2 + sw)} ${f(top + sw)}V${f(bot)}Z`;
  const slot = `M${f(tx2 - sw * 0.55)} ${f(top + sw * 1.3)}H${f(tx2 + sw * 0.55)}`;
  const ay = b2 + h - 34 * ky;
  const arrow = `M${f(x0 + 40 * kx)} ${f(ay)}H${f(tx2 - 76 * kx)}M${f(tx2 - 98 * kx)} ${f(ay - 16 * k)}L${f(tx2 - 76 * kx)} ${f(ay)}L${f(tx2 - 98 * kx)} ${f(ay + 16 * k)}`;
  const c3 = [x0 + w / 2, b3 + h / 2];
  const zoom = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const o = [c3[0] + sx * 176 * kx, c3[1] + sy * 84 * ky], i = [c3[0] + sx * 88 * kx, c3[1] + sy * 40 * ky];
    return `M${P(o)}L${P(i)}M${P([i[0] + sx * 22 * k, i[1]])}L${P(i)}L${P([i[0], i[1] + sy * 18 * k])}`;
  }).join("");
  const r = 30 * k, t1 = 38 * k, t2 = 50 * k;
  const focus = `M${f(c3[0] + r)} ${f(c3[1])}A${f(r)} ${f(r)} 0 1 1 ${f(c3[0] - r)} ${f(c3[1])}A${f(r)} ${f(r)} 0 1 1 ${f(c3[0] + r)} ${f(c3[1])}M${f(c3[0] - t2)} ${f(c3[1])}H${f(c3[0] - t1)}M${f(c3[0] + t1)} ${f(c3[1])}H${f(c3[0] + t2)}M${f(c3[0])} ${f(c3[1] - t2)}V${f(c3[1] - t1)}M${f(c3[0])} ${f(c3[1] + t1)}V${f(c3[1] + t2)}`;
  return { hy, horizon: `M${x0} ${f(hy)}H${x1}`, persp, rain, thirds, subj, slot, arrow, zoom, focus };
}

export function sceneStory() {
  const s = new Scene("s3");
  const { x, w, h } = BOX;
  const parts = contiParts({ x, w, h, ys: BOXES });
  const typeAt = [120, 1880, 3280], typeDur = [560, 460, 280];
  const boxAt = [700, 2360, 3580];
  const TX = 512, FS = 42 / 52;
  const draw = (d, cls, at, t) => `<path class="${cls} a-draw" pathLength="1" d="${d}" style="${st({ d: `${at}ms`, t: `${t}ms`, e: EASE_RULER })}"/>`;
  const lines = STORY_LINES.map((ln, i) => {
    const y = BOXES[i] + 74, lw = Math.round(ln.w * FS);
    const mid = `s3-type-${i}`;
    s.defs.push(`<mask id="${mid}" maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="1000"><rect class="wipe a-wipex" x="${TX - 8}" y="${y - 50}" width="${lw + 20}" height="70" style="${st({ d: `${typeAt[i]}ms`, t: `${typeDur[i]}ms`, e: `steps(${ln.steps},jump-start)` })}"/></mask>`);
    const caret = `<rect class="caret a-caret" x="${TX}" y="${y - 40}" width="5" height="52" style="${st({ d: `${typeAt[i]}ms`, t: `${typeDur[i] + (i === 2 ? 900 : 160)}ms`, tm: `${typeDur[i]}ms`, cx: `${lw + 6}px`, e: `steps(${ln.steps},jump-start)` })}"/>`;
    return `<text class="t-script" x="${TX}" y="${y}" textLength="${lw}" lengthAdjust="spacingAndGlyphs" mask="url(#${mid})">${ln.text}</text>${caret}`;
  }).join("");
  const draft = BOXES.map((y) => `<rect class="pencil" x="${x}" y="${y}" width="${w}" height="${h}"/>`).join("")
    + `<path class="pencil" d="${parts.horizon}${parts.subj}${parts.focus}"/>`;
  const box = (y, at, i) => `${draw(`M${x} ${y}H${x + w}V${y + h}H${x}Z`, "rule-thin", at, 360)}<text class="t-num a-in" x="${x + 14}" y="${y + 36}" style="${st({ d: `${at + 120}ms`, t: "180ms" })}">${i + 1}</text>`;
  const [b1, b2] = BOXES;
  const sky = s.wipe(gradTone(x, b1, w, parts.hy - b1), { x, y: b1, w, h: parts.hy - b1 + 2, at: 1500, dur: 420, dir: "y" });
  const beta = s.wipe(`<path class="ink" d="${parts.subj}"/><path class="slot" d="${parts.slot}"/>`, { x, y: b2, w, h, at: 3020, dur: 260, dir: "y" });
  const body = [
    `<g class="story-place">`,
    draft,
    `<g clip-path="url(#s3-b1)">${sky}</g>`,
    box(b1, boxAt[0], 0), draw(parts.horizon, "comp", 1000, 260), draw(parts.persp, "comp-soft", 1120, 380), draw(parts.rain, "comp", 1300, 300),
    box(b2, boxAt[1], 1), draw(parts.thirds, "comp-faint", 2700, 320), draw(parts.subj, "comp-bold", 2780, 300), beta, draw(parts.arrow, "comp-bold", 3100, 300),
    box(BOXES[2], boxAt[2], 2), draw(parts.zoom, "comp-bold", 3900, 380), draw(parts.focus, "comp", 4140, 320),
    lines, `</g>`, burst(),
  ].join("");
  s.defs.push(`<clipPath id="s3-b1"><rect x="${x}" y="${b1}" width="${w}" height="${h}"/></clipPath>`);
  return { svg: `${svgOpen("story")}<defs>${s.defs.join("")}</defs>${body}</svg>` };
}

/* ------------------------------------------------------------------ 4. 완성 */
/**
 * scrollY: 휴대폰 화면 속 원고 줄이 끝에 멈추는 위치. from: 이 칸부터만 싣는다(화면 밖으로 밀려난 칸은 빼도 끝 그림이 같다).
 * 무대는 기본값(2칸 "여기야!"가 위에 보이는 끝 그림), 마무리 밴드 그림은 3·4칸("…")만 보이게 더 내린다.
 */
export function sceneFinish({ scrollY = -470, from = 0 } = {}) {
  const s = new Scene("s4");
  // 뒤에 깔리는 원고는 2장면 SVG를 끝 프레임 상태로 그대로 남겨 쓴다(data-backdrop). 같은 그림을 두 번 싣지 않는다.
  // 휴대폰(지금의 1.6배): 화면 안은 세로 원고 한 줄
  const PX = 330, PY = 58, PW = 640, PH = 1400, R = 86, IN = 20;
  const SX = PX + IN + 26, SW = PW - IN * 2 - 52;
  const panels = [{ y: PY + 50, h: 380 }, { y: PY + 490, h: 360 }, { y: PY + 910, h: 470 }, { y: PY + 1440, h: 330 }];
  panels.forEach((p, i) => s.defs.push(`<clipPath id="s4-p${i}"><rect x="${SX}" y="${p.y}" width="${SW}" height="${p.h}"/></clipPath>`));
  s.defs.push(`<clipPath id="s4-screen"><rect x="${PX + IN}" y="${PY + IN}" width="${PW - IN * 2}" height="${PH - IN * 2}" rx="${R - IN}"/></clipPath>`);
  const [p1, p2, p3, p4] = panels;
  // 1칸: 1장면의 붓 획 축약 + 먹칠 모서리
  const k1 = SW / 880;
  const art1 = `<g transform="translate(${f(SX - 60 * k1)} ${f(p1.y - 40 * k1)}) scale(${f(k1 * 1.02)})"><path class="ink" d="${ribbon(S1.swoosh, { w: 34, tin: 0.07, tout: 0.4, wob: 0.12, ph: 0.15, skew: 0.18 })}"/><path class="ink" d="M60 300L360 300C300 340 200 360 60 440Z"/></g>`
    + gradTone(SX, p1.y + p1.h - 150, SW, 150, true);
  // 2칸: 칸 밖 중심의 집중선 + 말풍선
  const b2 = balloon({ cx: SX + SW * 0.46, cy: p2.y + 160, rx: 190, ry: 92, tip: [SX + SW + 40, p2.y + 160], spread: 0.15, w: 7, heavy: 2.5, ph: 0.4, bend: 0.06 });
  const art2 = panelFocus({ cx: SX + SW * 0.5, cy: p2.y + p2.h + 160, r0: 300, count: 44, seed: 5, wide: 20 })
    + `<path class="knock" d="${b2.fill}" stroke-width="10"/><path class="balloon-fill" d="${b2.fill}"/><path class="ink" fill-rule="evenodd" d="${b2.outline}"/><text class="t-say" x="${f(SX + SW * 0.45)}" y="${p2.y + 184}" text-anchor="middle" style="font-size:64px">여기야!</text>`;
  // 3칸: 콘티의 비 오는 거리 그대로, 하늘 톤은 마지막에 깔린다
  const c = contiParts({ x: SX, w: SW, h: p3.h, ys: [p3.y, p3.y, p3.y] });
  const sky = s.wipe(gradTone(SX, p3.y, SW, c.hy - p3.y), { x: SX, y: p3.y, w: SW, h: c.hy - p3.y + 2, at: 3300, dur: 500, dir: "y" });
  const art3 = `${sky}<path class="comp-ink" d="${c.horizon}${c.rain}"/><path class="comp-ink-soft" d="${c.persp}"/>`;
  // 4칸: 먹칠 바탕 + 흰 말풍선
  const b4 = balloon({ cx: SX + SW / 2, cy: p4.y + 150, rx: 130, ry: 78, tip: [SX + SW / 2 - 70, p4.y + 270], spread: 0.36, w: 6, heavy: 2.2, ph: 1.7, bend: -0.16 });
  const art4 = s.wipe(`<rect class="ink" x="${SX}" y="${p4.y}" width="${SW}" height="${p4.h}"/>`, { x: SX, y: p4.y, w: SW, h: p4.h, at: 3550, dur: 420 })
    + `<path class="balloon-fill" d="${b4.fill}"/>` + [-40, 0, 40].map((dx) => `<circle class="ink" cx="${f(SX + SW / 2 + dx)}" cy="${p4.y + 154}" r="9"/>`).join("");
  const arts = [art1, art2, art3, art4];
  const join = ["translate(30px,-90px)", "translate(-40px,-30px)", "translate(30px,50px)", "translate(-24px,120px)"];
  const strip = panels.map((p, i) => `<g class="a-from" style="${st({ from: join[i], to: "none", d: `${520 + i * 80}ms`, t: "700ms", e: "var(--ease-out-expo)" })}"><rect class="paper" x="${SX}" y="${p.y}" width="${SW}" height="${p.h}"/><g clip-path="url(#s4-p${i})">${arts[i]}</g><rect class="panel-rule" x="${SX}" y="${p.y}" width="${SW}" height="${p.h}"/></g>`).slice(from).join("");
  const body = [
    // 폰 배치(폰 화면에서는 CSS가 위로 올려 아래쪽을 보이게 한다) → 등장 → 기울기
    `<g class="phone-place"><g class="a-rise" style="${st({ from: "translate(0px,140px)", d: "80ms", t: "620ms", e: "var(--ease-out-expo)" })}"><g transform="rotate(4 ${PX + PW / 2} ${PY + PH / 2})">`,
    `<rect x="${PX + 30}" y="${PY + 34}" width="${PW}" height="${PH}" rx="${R}" fill="url(#tone-shadow)"/>`,
    `<rect class="phone" x="${PX}" y="${PY}" width="${PW}" height="${PH}" rx="${R}"/>`,
    `<rect class="paper" x="${PX + IN}" y="${PY + IN}" width="${PW - IN * 2}" height="${PH - IN * 2}" rx="${R - IN}"/>`,
    `<g clip-path="url(#s4-screen)"><g class="a-from" style="${st({ from: "translate(0px,0px)", to: `translate(0px,${scrollY}px)`, d: "1500ms", t: "1700ms", e: "cubic-bezier(.45,0,.2,1)" })};transform:var(--to)">${strip}</g></g>`,
    `</g></g></g>`,
    burst(),
  ].join("");
  return { svg: `${svgOpen("finish")}<defs>${s.defs.join("")}</defs>${body}</svg>` };
}
