// 사람 대신 그리는 물건들 — 옷걸이 재킷·의자·우산·자전거·흔들리는 간판·압정·돋보기·도장·폰 틀·커서.
// 얼굴·실루엣·손·뒷모습은 그리지 않는다. 주인공은 도구·원고·물건이다.
import { capsule, ellipse, n, poly, rectD, rotate, taper } from "./geometry.mjs";
import { INK, PAPER } from "./palette.mjs";

const pt = (x, y, u, ox, oy) => [ox + x * u, oy + y * u];

/**
 * 옷걸이에 걸린 재킷 — 앞·옆·뒤. 바닥(floorY)에서 위로 100u 높이의 행거 기둥.
 * 반환: ink(기둥·옷걸이), jacket(판 채움 면), detail(먹 솔기·단추).
 */
export function jacketOnHanger(view, cx, floorY, u) {
  const p = (x, y) => pt(x, y, u, cx, floorY);
  const ink = [
    capsule(p(0, -2), p(0, -92), 2.2 * u),
    `${ellipse(...p(0, 0), 15 * u, 3.4 * u)}`,
    taper([p(-3, -92), p(-4, -98), p(0, -101), p(4, -98)], { width: 1.8 * u, start: 0.6, end: 0.6, tip: 0.1 }),
  ];
  const side = view === "side";
  const half = side ? 8 : 21;
  const shoulderY = -86;
  ink.push(taper([p(-half - 2, shoulderY + 2), p(0, -93), p(half + 2, shoulderY + 2)], { width: 2 * u, start: 0.6, end: 0.6, tip: 0.1, smooth: false }));
  const body = side
    ? poly([p(-6, shoulderY), p(7, shoulderY), p(9, -60), p(10, -38), p(-9, -38), p(-8, -60)])
    : poly([p(-half, shoulderY), p(-6, shoulderY - 2), p(6, shoulderY - 2), p(half, shoulderY), p(half + 2, -38), p(-half - 2, -38)]);
  const sleeves = side
    ? capsule(p(1, shoulderY + 3), p(5, -44), 6.4 * u, 5.6 * u)
    : `${capsule(p(-half + 1, shoulderY + 3), p(-half - 4, -44), 6 * u, 5.2 * u)}${capsule(p(half - 1, shoulderY + 3), p(half + 4, -44), 6 * u, 5.2 * u)}`;
  const detail = [];
  if (view === "front") {
    detail.push(`M${p(-6, shoulderY - 2).map(n).join(" ")}L${p(0, -66).map(n).join(" ")}L${p(6, shoulderY - 2).map(n).join(" ")}`);
    detail.push(`M${p(0, -66).map(n).join(" ")}V${n(floorY - 38 * u)}`);
    for (const y of [-60, -52, -44]) detail.push(ellipse(...p(-2.6, y), 1.1 * u, 1.1 * u));
    detail.push(`M${p(-15, -50).map(n).join(" ")}h${n(8 * u)}M${p(7, -50).map(n).join(" ")}h${n(8 * u)}`);
  } else if (view === "back") {
    detail.push(`M${p(0, shoulderY - 2).map(n).join(" ")}V${n(floorY - 46 * u)}l${n(-3 * u)} ${n(8 * u)}`);
    detail.push(`M${p(-13, -80).map(n).join(" ")}Q${p(0, -76).map(n).join(" ")} ${p(13, -80).map(n).join(" ")}`);
  } else {
    detail.push(`M${p(-6, shoulderY).map(n).join(" ")}Q${p(-12, -70).map(n).join(" ")} ${p(-8, -60).map(n).join(" ")}`);
    detail.push(ellipse(...p(-7.5, -56), 1.1 * u, 1.1 * u));
  }
  return { ink: ink.join(""), jacket: `${body}${sleeves}`, detail: detail.join("") };
}

/** 빈 의자 — 다리 넷·등받이·종이색 앉는 판. (x, y) = 바닥 가운데. */
export function chair(x, y, s) {
  const p = (dx, dy) => [x + dx * s, y + dy * s];
  const legs = [capsule(p(-26, 0), p(-24, -40), 3.4 * s), capsule(p(26, 0), p(24, -40), 3.4 * s), capsule(p(-16, -4), p(-15, -38), 2.6 * s), capsule(p(18, -4), p(17, -38), 2.6 * s)];
  const back = [capsule(p(-24, -40), p(-22, -96), 3.6 * s), capsule(p(24, -40), p(22, -96), 3.6 * s)];
  const rails = `${rectD({ x: x - 22 * s, y: y - 96 * s, w: 44 * s, h: 12 * s })}${rectD({ x: x - 22 * s, y: y - 76 * s, w: 44 * s, h: 7 * s })}`;
  const seat = poly([p(-30, -44), p(30, -44), p(26, -36), p(-26, -36)]);
  return `<path d="${legs.join("")}${back.join("")}${rails}" class="k"/><path d="${seat}" class="p" stroke="${INK}" stroke-width="${n(3 * s)}" stroke-linejoin="round"/>`;
}

/** 펼친 우산 — 지붕(판 채움 면) + 먹 살·손잡이. (cx, cy) = 꼭지, r = 반지름, deg = 기울기. */
export function umbrella(cx, cy, r, deg = 0) {
  const R = (x, y) => rotate([cx + x * r, cy + y * r], deg, [cx, cy]);
  const top = [];
  for (let i = 0; i <= 12; i += 1) {
    const a = Math.PI + (i / 12) * Math.PI;
    top.push(R(Math.cos(a), 0.9 + Math.sin(a) * 0.9));
  }
  let dome = `M${top.map((q) => q.map(n).join(" ")).join("L")}`;
  for (let i = 6; i > 0; i -= 1) {
    const mid = R(-1 + (i - 0.5) / 3, 0.76);
    const end = R(-1 + (i - 1) / 3, 0.9);
    dome += `Q${n(mid[0])} ${n(mid[1])} ${n(end[0])} ${n(end[1])}`;
  }
  const ribs = [];
  for (let i = 1; i < 6; i += 1) ribs.push(`M${R(0, 0.02).map(n).join(" ")}L${R(-1 + i / 3, 0.9).map(n).join(" ")}`);
  const shaft = taper([R(0, 0.1), R(0, 1.7), R(0.06, 1.92), R(0.22, 1.94), R(0.26, 1.8)], { width: r * 0.07, start: 0.9, end: 0.9, tip: 0.2 });
  const tip = capsule(R(0, -0.2), R(0, 0.05), r * 0.05);
  return { canopy: `${dome}Z`, ink: `${shaft}${tip}`, ribs: ribs.join("") };
}

/** 자전거 옆모습 — 먹 바퀴 테 둘 + 차대 + 안장 + 핸들. (cx, groundY), s = 배율. */
export function bicycle(cx, groundY, s) {
  const r = 26 * s;
  const back = [cx - 38 * s, groundY - r];
  const front = [cx + 38 * s, groundY - r];
  const crank = [cx - 4 * s, groundY - r];
  const seat = [cx - 16 * s, groundY - r - 40 * s];
  const head = [cx + 26 * s, groundY - r - 38 * s];
  const ring = (c) => `${ellipse(c[0], c[1], r, r)}${ellipse(c[0], c[1], r - 3.4 * s, r - 3.4 * s)}`;
  const tube = (a, b) => capsule(a, b, 2.6 * s);
  const frame = [tube(back, crank), tube(crank, seat), tube(seat, back), tube(seat, head), tube(crank, head), tube(head, front)];
  const saddle = capsule([seat[0] - 9 * s, seat[1] - 4 * s], [seat[0] + 6 * s, seat[1] - 4 * s], 4 * s);
  const bars = capsule([head[0] - 4 * s, head[1] - 6 * s], [head[0] + 10 * s, head[1] - 10 * s], 3 * s);
  return { wheels: `${ring(back)}${ring(front)}`, ink: `${frame.join("")}${saddle}${bars}${ellipse(crank[0], crank[1], 5 * s, 5 * s)}` };
}

/**
 * 매달린 간판 — 벽 받침대에서 사슬 둘로 내려온 판. pivot 을 축으로 deg 만큼 흔들린다.
 * ghost 면 먹 점선 윤곽만(앞 칸의 자리).
 */
export function hangingSign(px, py, deg, s, { ghost = false, spotLayer = (part) => part } = {}) {
  const board = { x: -46 * s, y: 52 * s, w: 92 * s, h: 58 * s };
  const g = (content) => `<g transform="translate(${n(px)} ${n(py)}) rotate(${deg})">${content}</g>`;
  const chains = `M${n(-34 * s)} ${n(board.y)}L${n(-4 * s)} 0M${n(34 * s)} ${n(board.y)}L${n(4 * s)} 0`;
  if (ghost) {
    const attrs = `class="o" stroke-width="${n(2.6 * s)}" stroke-dasharray="${n(6 * s)} ${n(6 * s)}" stroke-opacity=".7"`;
    return g(`<path d="${rectD(board)}${chains}" ${attrs}/>`);
  }
  const inner = { x: board.x + 9 * s, y: board.y + 9 * s, w: board.w - 18 * s, h: board.h - 18 * s };
  return g(`<path d="${chains}" class="o" stroke-width="${n(3 * s)}" stroke-dasharray="${n(5 * s)} ${n(3 * s)}"/>`
    + `<path d="${rectD(board)}" class="p" stroke="${INK}" stroke-width="${n(5 * s)}"/>`)
    + g(spotLayer(`<path d="${rectD(inner)}" class="s"/>`))
    + g(`<path d="${rectD(inner)}" class="o" stroke-width="${n(2.4 * s)}"/><path d="${ellipse(0, board.y + board.h / 2, 11 * s, 11 * s)}" class="k"/>`);
}

/** 벽 받침대 — 간판이 매달린 쇠 팔. (px, py) = 고리 자리, wallX = 벽. */
export function signBracket(px, py, wallX, s) {
  return `<path d="${capsule([wallX, py - 6 * s], [px + 8 * s, py - 6 * s], 5 * s)}${rectD({ x: wallX - 6 * s, y: py - 22 * s, w: 10 * s, h: 34 * s })}${ellipse(px, py, 4.4 * s, 4.4 * s)}" class="k"/>`;
}

/** 압정 — 판 채움 머리 + 먹 테·바늘. */
export function pushpin(x, y, r, spotLayer = (part) => part) {
  const head = ellipse(x, y, r, r);
  return `${spotLayer(`<path d="${head}" class="s"/>`)}<path d="${head}" class="o" stroke-width="${n(Math.max(2, r * 0.22))}"/>`
    + `<path d="${ellipse(x - r * 0.3, y - r * 0.32, r * 0.26, r * 0.22)}" class="p"/><path d="${capsule([x, y + r * 0.9], [x + r * 0.3, y + r * 1.7], r * 0.2, r * 0.08)}" class="k"/>`;
}

/** 돋보기 — 종이 렌즈 + 굵은 먹 테 + 손잡이. */
export function magnifier(cx, cy, r, deg = 45) {
  const ring = taper([...Array.from({ length: 19 }, (_, i) => {
    const a = ((-110 + (372 * i) / 18) * Math.PI) / 180;
    return [cx + Math.cos(a) * r * 1.1, cy + Math.sin(a) * r * 1.1];
  })], { width: r * 0.3, start: 0.08, end: 0.1, tip: 0.5 });
  const a = (deg * Math.PI) / 180;
  const from = [cx + Math.cos(a) * r * 1.18, cy + Math.sin(a) * r * 1.18];
  const to = [cx + Math.cos(a) * r * 2.3, cy + Math.sin(a) * r * 2.3];
  return `<path d="${ellipse(cx, cy, r, r)}" class="p"/><path d="${ring}${taper([from, to], { width: r * 0.46, start: 0.05, end: 0.25, tip: 0.6, smooth: false })}" class="k"/>`
    + `<path d="M${n(cx - r * 0.5)} ${n(cy - r * 0.2)}Q${n(cx - r * 0.45)} ${n(cy - r * 0.55)} ${n(cx - r * 0.1)} ${n(cy - r * 0.6)}" class="o" stroke-width="${n(r * 0.08)}" stroke-opacity=".5"/>`;
}

/** 확인 도장 — 판 채움 고리 + 먹 테두리 + 먹 확인 표. deg 만큼 비뚤게 찍힌다. */
export function approvalStamp(cx, cy, r, deg = -12, spotLayer = (part) => part) {
  const ring = `${ellipse(cx, cy, r, r)}${ellipse(cx, cy, r * 0.74, r * 0.74)}`;
  const check = [rotate([cx - r * 0.38, cy + r * 0.02], deg, [cx, cy]), rotate([cx - r * 0.08, cy + r * 0.32], deg, [cx, cy]), rotate([cx + r * 0.42, cy - r * 0.3], deg, [cx, cy])];
  return `${spotLayer(`<path d="${ring}" class="s" fill-rule="evenodd"/>`)}<path d="${ellipse(cx, cy, r, r)}${ellipse(cx, cy, r * 0.74, r * 0.74)}" class="o" stroke-width="${n(r * 0.06)}"/>`
    + `<path d="${taper(check, { width: r * 0.2, start: 0.4, end: 0.2, tip: 0.2, smooth: false })}" class="k"/>`;
}

/** 폰 틀 — 둥근 먹 테두리 + 종이 화면 자리. 화면 rect 를 돌려준다. */
export function phoneFrame(rect, s) {
  const r = 18 * s;
  const { x, y, w, h } = rect;
  const outer = `M${n(x + r)} ${n(y)}H${n(x + w - r)}Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)}V${n(y + h - r)}Q${n(x + w)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)}H${n(x + r)}Q${n(x)} ${n(y + h)} ${n(x)} ${n(y + h - r)}V${n(y + r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}Z`;
  const screen = { x: x + 9 * s, y: y + 24 * s, w: w - 18 * s, h: h - 44 * s };
  return {
    svg: `<path d="${outer}" class="k"/><path d="${rectD(screen)}" class="p"/><path d="${capsule([x + w / 2 - 12 * s, y + 12 * s], [x + w / 2 + 12 * s, y + 12 * s], 3 * s)}" class="p"/>`,
    screen,
  };
}

/** 화살표 커서 — 끝이 (x, y). fill 은 "k"(먹) 또는 "p"(종이 + 먹 테두리). */
export function cursorArrow(x, y, s, fill = "k", deg = -8) {
  const shape = [[0, 0], [0, 46], [11, 36], [19, 55], [27, 51], [19, 33], [34, 33]].map(([dx, dy]) => rotate([x + dx * s, y + dy * s], deg, [x, y]));
  return `<path d="${poly(shape)}" class="${fill}" stroke="${fill === "k" ? PAPER : INK}" stroke-width="${n(3.4 * s)}" stroke-linejoin="round" paint-order="stroke"/>`;
}

/** 체크 칸 — 먹 네모 + (checked 면) 먹 확인 표. */
export function checkbox(x, y, size, checked) {
  const box = `<path d="${rectD({ x, y, w: size, h: size })}" class="p" stroke="${INK}" stroke-width="${n(size * 0.1)}"/>`;
  if (!checked) return box;
  return `${box}<path d="${taper([[x + size * 0.18, y + size * 0.52], [x + size * 0.42, y + size * 0.78], [x + size * 0.92, y + size * 0.1]], { width: size * 0.2, start: 0.3, end: 0.2, tip: 0.2, smooth: false })}" class="k"/>`;
}
