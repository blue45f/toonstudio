// 동물 실루엣 — 사람은 그리지 않는다(얼굴·실루엣·손·뒷모습 금지). 고양이는 학습 그림의 주인공 물건이다.
import { ellipse, n, poly, taper } from "./geometry.mjs";

const T = (x, y, u, ox, oy) => [ox + x * u, oy + y * u];

/** 앉은 고양이 실루엣(뒤꼬리 포함). 바닥 가운데가 (0,0), 키 100. */
export function catSilhouette(ox, oy, u) {
  const p = (x, y) => T(x, y, u, ox, oy);
  const at = (x, y) => p(x, y).map(n).join(" ");
  const body = `M${at(0, 0)}C${at(-32, 0)} ${at(-34, -40)} ${at(-17, -58)}C${at(-10, -65)} ${at(10, -65)} ${at(17, -58)}C${at(34, -40)} ${at(30, 0)} ${at(0, 0)}Z`;
  const head = ellipse(...p(0, -74), 17 * u, 15.5 * u);
  const ears = poly([p(-16, -78), p(-13, -100), p(-2, -88)]) + poly([p(16, -78), p(13, -100), p(2, -88)]);
  const tail = taper([p(20, -6), p(38, -6), p(47, -22), p(42, -40), p(34, -46)], { width: 7.5 * u, start: 0.05, end: 0.3, tip: 0.5 });
  return { body: `${body}${head}${ears}${tail}`, parts: { body: [p(0, -30), 31 * u, 31 * u], head: [p(0, -74), 17 * u, 15.5 * u] } };
}
