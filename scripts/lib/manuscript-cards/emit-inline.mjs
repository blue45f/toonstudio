// 인라인 모듈 — 정적 SVG 를 React 부품(.generated.tsx)으로 옮긴다.
// 클래스 대신 화면 토큰(var(--print-*))을 속성으로 쓰고, 움직임 동사를 붙인다:
// 별색 판 묶음 = pm-plate(판 맞춤), 컷 테두리 = pm-draw(pathLength 1), 말풍선 = pm-pop.
import { INK, PAPER, PAPER_BACK, SKETCH } from "./palette.mjs";

const CLASS_ATTRS = {
  p: { fill: "var(--print-paper)" },
  k: { fill: "var(--print-ink)" },
  s: { fill: "var(--print-plate)" },
  o: { fill: "none", stroke: "var(--print-ink)", "stroke-linejoin": "round", "stroke-linecap": "round" },
  f: { fill: "none", stroke: "var(--print-ink)", "stroke-width": "6", "stroke-linejoin": "miter" },
  g: { fill: "none", stroke: "var(--print-ink)", "stroke-opacity": ".2", "stroke-width": "1.2" },
  dk: { fill: "none", stroke: "var(--print-ink)", "stroke-linecap": "round" },
  ds: { fill: "var(--print-plate)" },
  t: { "font-family": "inherit", "font-weight": "800", fill: "var(--print-paper)" },
  e: { fill: "none", stroke: "var(--print-ink)", "stroke-opacity": ".55", "stroke-width": "1.6" },
};

const camel = (name) => (name.startsWith("data-") || name === "xmlns" ? name : name.replace(/-([a-z])/g, (_, c) => c.toUpperCase()));

function recolor(value, spotHex) {
  return value
    .replaceAll(INK, "var(--print-ink)")
    .replaceAll(PAPER_BACK, "var(--print-paper-back)")
    .replaceAll(PAPER, "var(--print-paper)")
    .replaceAll(SKETCH, "var(--print-sketch)")
    .replaceAll(spotHex, "var(--print-plate)");
}

/** 판 망점(길이 0 둥근 끝 선)을 채운 원으로 — 인라인 판은 판 색을 면(fill)에만 쓴다(토큰 계약). */
function dotsToCircles(d, width) {
  const r = Number(width) / 2;
  return [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)h0/g)]
    .map(([, x, y]) => `M${Math.round((Number(x) - r) * 10) / 10} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`).join("");
}

function jsxAttrs(tag, raw, spotHex) {
  const attrs = new Map();
  for (const [, name, value] of raw.matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)) attrs.set(name, value);
  if (attrs.get("class") === "sk") throw new Error("인라인 판에는 밑그림 선(sk)을 쓰지 않는다 — 밑그림 패턴 칠로 바꿀 것");
  if (attrs.get("class") === "ds") {
    attrs.set("d", dotsToCircles(attrs.get("d"), attrs.get("stroke-width")));
    attrs.delete("stroke-width");
  }
  const merged = new Map();
  const cls = attrs.get("class");
  if (cls) for (const [k, v] of Object.entries(CLASS_ATTRS[cls] ?? {})) merged.set(k, v);
  for (const [k, v] of attrs) if (k !== "class") merged.set(k, recolor(v, spotHex));
  const extra = [];
  if (tag === "g" && merged.get("transform") === "translate(2.4 -1.8)") extra.push('className="pm-plate"');
  if (tag === "g" && merged.has("data-balloon")) extra.push('className="pm-pop"');
  if (tag === "rect" && cls === "f") extra.push("pathLength={1}", 'className="pm-draw"');
  return [...[...merged].map(([k, v]) => `${camel(k)}="${v}"`), ...extra].join(" ");
}

/** 정적 SVG 문자열 → TSX 본문(루트 svg 안쪽). */
function svgToJsx(svg, spotHex) {
  const inner = svg.replace(/^<svg[^>]*>/u, "").replace(/<\/svg>\s*$/u, "").replace(/<style>[\s\S]*?<\/style>/u, "");
  const out = [];
  for (const match of inner.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    const [, closing, tag, raw, selfClose, text] = match;
    if (text !== undefined) { out.push(text.replace(/[{}<>]/g, "")); continue; }
    if (closing) { out.push(`</${tag}>`); continue; }
    const attrs = jsxAttrs(tag, raw, spotHex);
    out.push(`<${tag}${attrs ? ` ${attrs}` : ""}${selfClose ? " />" : ">"}`);
  }
  return out.join("");
}

/** 한 그림의 인라인 모듈 원문. */
export function inlineModuleSource({ name, svg, spotHex, viewBox }) {
  const body = svgToJsx(svg, spotHex);
  return `// 생성 파일 — scripts/generate-manuscript-cards.mjs 가 쓴다. 손으로 고치지 않는다.
// "${name}" 원고 그림의 인라인 판: 판 맞춤(pm-plate)·컷 테두리(pm-draw)·말풍선(pm-pop) 움직임을 붙일 수 있다.
// 쓰는 쪽이 지연 import 한다(로더 파일 없음). 움직임은 조상 .pm-host[data-pm-state] 가 켠다.
import type { CSSProperties } from "react";

import { plateStyle } from "../../core/print-plates";
import type { PlateId } from "../../core/print-types";

export default function ManuscriptInline${name.replace(/(^|-)([a-z])/g, (_, __, c) => c.toUpperCase())}({ plate }: { readonly plate: PlateId }) {
  return (
    <svg viewBox="0 0 ${viewBox[0]} ${viewBox[1]}" aria-hidden="true" focusable="false" style={plateStyle(plate) as CSSProperties}>
      ${body}
    </svg>
  );
}
`;
}
