import assert from "node:assert/strict";
import test from "node:test";

import { assessOpaqueTextContrastEvidence } from "../e2e/fixtures/market-cart-contrast-proof.ts";

const paint = (value, alpha = 1) => ({ css: `rgba(${value}, ${value}, ${value}, ${alpha})`, rgba: [value, value, value, Math.round(alpha * 255)], alpha, colorSpace: "srgb" });
const effects = () => ({
  opacity: "1", visibility: "visible", display: "block", zoom: "1", clip: "auto", "mix-blend-mode": "normal",
  "background-blend-mode": "normal", "background-clip": "border-box", "-webkit-text-stroke-width": "0px",
  ...Object.fromEntries(["filter", "backdrop-filter", "background-image", "text-shadow", "mask-image", "clip-path",
    "transform", "translate", "rotate", "scale", "border-image-source"].map((name) => [name, "none"])),
  ...Object.fromEntries(["border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width"].map((name) => [name, "0px"])),
});

function validEvidence() {
  const nodes = [[1, "p", 2], [2, "div", 3], [3, "div", 4], [4, "body", 5], [5, "html", null], [6, "svg", 4]]
    .map(([id, tag, parent]) => ({ id, tag, parent, svg: id === 6 ? 6 : null,
      rect: { x: 0, y: 0, width: 200, height: 100 }, generated: false,
      background: id === 3 || id === 4 ? paint(255) : paint(0, 0), effects: effects() }));
  const lines = [{ x: 10, y: 20, width: 100, height: 16 }, { x: 10, y: 44, width: 80, height: 16 }].map((rect, index) => ({
    rect, stack: index === 0 ? [1, 2, 3, 6, 4, 5] : [1, 2, 3, 4, 5],
    samples: [0.25, 0.5, 0.75].flatMap((fy) => [0.1, 0.5, 0.9].map((fx) => ({
      x: rect.x + rect.width * fx, y: rect.y + rect.height * fy, stack: [1, 2, 3, 4, 5],
    }))),
  }));
  return { selector: ".description", matches: 1, target: 1, leafText: true, ancestors: [1, 2, 3, 4, 5], nodes, lines,
    viewport: { width: 375, height: 812 }, foreground: paint(0), textFill: paint(0) };
}

test("동일한 불투명 배경 뒤 SVG 차이만 있는 검증 증거를 승인하고 원본을 보존한다", () => {
  const evidence = validEvidence(); const original = structuredClone(evidence);
  const result = assessOpaqueTextContrastEvidence(evidence);
  assert.equal(result.passed, true);
  assert.equal(result.ratio, 21);
  assert.equal(result.minimumRatio, 4.5);
  assert.equal(result.surface, 3);
  assert.deepEqual(result.identicalPrefix, [1, 2, 3]);
  assert.deepEqual(result.decorativeDifference, [6]);
  assert.deepEqual(evidence, original);
});

test("4.5:1 기준을 반올림 없이 실제 sRGB 선형 휘도로 판정한다", () => {
  const adequate = validEvidence(); adequate.foreground = adequate.textFill = paint(118);
  assert.equal(assessOpaqueTextContrastEvidence(adequate).passed, true);
  const inadequate = validEvidence(); inadequate.foreground = inadequate.textFill = paint(119);
  assert.equal(assessOpaqueTextContrastEvidence(inadequate).passed, false);
});

for (const [name, alter] of [
  ["투명한 표면", (e) => { e.nodes[2].background = paint(255, 0); }],
  ["반투명한 표면", (e) => { e.nodes[2].background = paint(255, 0.5); }],
  ["글자의 반투명 alpha", (e) => { e.foreground = e.textFill = paint(0, 0.999); }],
  ["배경 이미지", (e) => { e.nodes[2].effects["background-image"] = "url(scene.svg)"; }],
  ["배경 paint worklet", (e) => { e.nodes[2].effects["background-image"] = "paint(scene)"; }],
  ["배경 gradient", (e) => { e.nodes[2].effects["background-image"] = "linear-gradient(red, blue)"; }],
  ["글자 filter", (e) => { e.nodes[0].effects.filter = "blur(1px)"; }],
  ["표면 backdrop filter", (e) => { e.nodes[2].effects["backdrop-filter"] = "blur(1px)"; }],
  ["상위 그룹 opacity", (e) => { e.nodes[3].effects.opacity = "0.5"; }],
  ["상위 그룹 blend", (e) => { e.nodes[3].effects["mix-blend-mode"] = "multiply"; }],
  ["배경 blend", (e) => { e.nodes[2].effects["background-blend-mode"] = "screen"; }],
  ["텍스트 shadow", (e) => { e.nodes[0].effects["text-shadow"] = "0 0 4px white"; }],
  ["생성 콘텐츠", (e) => { e.nodes[1].generated = true; }],
  ["둥근 표면 모서리", (e) => { e.nodes[2].effects["border-top-left-radius"] = "50%"; }],
  ["표면 테두리", (e) => { e.nodes[2].effects["border-top-width"] = "12px"; }],
  ["border image", (e) => { e.nodes[2].effects["border-image-source"] = "url(border.png)"; }],
  ["background clip text", (e) => { e.nodes[0].effects["background-clip"] = "text"; }],
  ["다른 text fill", (e) => { e.textFill = paint(255); }],
  ["text stroke", (e) => { e.nodes[0].effects["-webkit-text-stroke-width"] = "1px"; }],
  ["clip path", (e) => { e.nodes[1].effects["clip-path"] = "circle(50%)"; }],
  ["mask", (e) => { e.nodes[1].effects["mask-image"] = "url(mask.png)"; }],
  ["실제 가림", (e) => { e.lines[1].samples[4].stack.unshift(6); }],
  ["행별 prefix 차이", (e) => { e.lines[1].stack.splice(1, 1); }],
  ["표면 앞 SVG", (e) => { e.lines[0].stack = [1, 2, 6, 3, 4, 5]; }],
  ["표면 뒤 비SVG 차이", (e) => { e.nodes[5].tag = "div"; e.nodes[5].svg = null; }],
  ["SVG 차이 없음", (e) => { e.lines[0].stack = [...e.lines[1].stack]; }],
  ["텍스트 일부가 배경 밖", (e) => { e.nodes[2].rect.width = 50; }],
  ["텍스트 일부가 뷰포트 밖", (e) => { e.viewport.height = 45; }],
  ["NaN 색상", (e) => { e.foreground.rgba[0] = NaN; }],
  ["Infinity alpha", (e) => { e.foreground.alpha = Infinity; }],
  ["잘못된 색 공간", (e) => { e.foreground.colorSpace = "display-p3"; }],
  ["색상 증거 누락", (e) => { delete e.foreground.rgba; }],
  ["색상 범위 초과", (e) => { e.foreground.rgba[0] = 256; }],
  ["NaN 텍스트 좌표", (e) => { e.lines[0].rect.x = NaN; }],
  ["가림 sample 누락", (e) => { e.lines[0].samples.pop(); }],
  ["가림 sample 좌표 변조", (e) => { e.lines[0].samples[0].x = 0; }],
  ["텍스트 rect 누락", (e) => { delete e.lines[0].rect; }],
  ["effect 증거 누락", (e) => { delete e.nodes[1].effects.filter; }],
  ["조상 일부 누락", (e) => { e.ancestors.splice(1, 1); }],
  ["중복 DOM id", (e) => { e.nodes.push(structuredClone(e.nodes[0])); }],
  ["여러 selector 대상", (e) => { e.matches = 2; }],
  ["자식 요소가 있는 텍스트", (e) => { e.leafText = false; }],
  ["수집 중 오류", (e) => { e.error = "수집 실패"; }],
]) {
  test(`지원 범위 밖 증거를 거절한다: ${name}`, () => {
    const evidence = validEvidence(); alter(evidence);
    assert.equal(assessOpaqueTextContrastEvidence(evidence).passed, false);
  });
}

test("누락·손상된 최상위 증거는 예외 없이 거절한다", () => {
  for (const value of [undefined, null, {}, [], "evidence", { ...validEvidence(), nodes: null }, { ...validEvidence(), lines: null }]) {
    assert.equal(assessOpaqueTextContrastEvidence(value).passed, false);
  }
});
