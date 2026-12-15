import assert from "node:assert/strict";

import { assessOpaqueTextContrastEvidence } from "../e2e/fixtures/market-cart-contrast-proof.ts";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const paint = (value, alpha = 1) => ({ css: `rgba(${value}, ${value}, ${value}, ${alpha})`, rgba: [value, value, value, Math.round(alpha * 255)], alpha, colorSpace: "srgb" });
const effects = () => ({
  opacity: "1", visibility: "visible", display: "block", zoom: "1", clip: "auto", "mix-blend-mode": "normal",
  "background-blend-mode": "normal", "background-clip": "border-box", "-webkit-text-stroke-width": "0px", "pointer-events": "none",
  ...Object.fromEntries(["filter", "backdrop-filter", "background-image", "text-shadow", "mask-image", "clip-path",
    "transform", "translate", "rotate", "scale", "border-image-source"].map((name) => [name, "none"])),
  ...Object.fromEntries(["border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width"].map((name) => [name, "0px"])),
});

function validEvidence() {
  const nodes = [[1, "p", 2], [2, "div", 3], [3, "div", 4], [4, "body", 5], [5, "html", null],
    [6, "svg", 7], [7, "div", 4], [8, "span", 7], [9, "i", 8]]
    .map(([id, tag, parent]) => ({ id, tag, parent, svg: id === 6 ? 6 : null,
      rect: { x: 0, y: 0, width: 200, height: 100 }, generated: false,
      background: id === 3 || id === 4 ? paint(255) : paint(0, 0), effects: effects(),
      children: [], classes: id === 6 || id === 8 ? ["site-theme-art"] : id === 7 ? ["site-experience-ambient"] : [],
      ariaHidden: id === 7 ? "true" : null, role: null, href: null, tabIndex: -1, editable: null,
      directText: id === 1 ? "원본 문단의 두 줄 텍스트" : "", pseudoContent: ["none", "none"] }));
  for (const node of nodes) if (node.parent !== null) nodes.find((parent) => parent.id === node.parent).children.push(node.id);
  const lines = [{ x: 10, y: 20, width: 100, height: 16 }, { x: 10, y: 44, width: 80, height: 16 }].map((rect, index) => ({
    rect, stack: index === 0 ? [1, 2, 3, 6, 7, 4, 5] : [1, 2, 3, 7, 4, 5],
    samples: [0.25, 0.5, 0.75].flatMap((fy) => [0.1, 0.5, 0.9].map((fx) => ({
      x: rect.x + rect.width * fx, y: rect.y + rect.height * fy, stack: [1, 2, 3, 4, 5],
    }))),
  }));
  return { selector: ".description", matches: 1, target: 1, leafText: true, ancestors: [1, 2, 3, 4, 5], nodes, lines,
    viewport: { width: 375, height: 812 }, foreground: paint(0), textFill: paint(0) };
}

test("동일한 불투명 배경 뒤 실제 소유권이 검증된 SVG 차이를 승인하고 원본을 보존한다", () => {
  const evidence = validEvidence(); const original = structuredClone(evidence);
  const result = assessOpaqueTextContrastEvidence(evidence);
  assert.equal(result.passed, true);
  assert.equal(result.ratio, 21);
  assert.equal(result.minimumRatio, 4.5);
  assert.equal(result.surface, 3);
  assert.deepEqual(result.identicalPrefix, [1, 2, 3]);
  assert.deepEqual(result.decorativeDifference, [6]);
  assert.equal(result.decorativeOwner, 7);
  assert.deepEqual(result.decorativeRoots, [6]);
  assert.deepEqual(evidence, original);
});

test("같은 숨김 컨테이너의 SVG와 span 장식 차이를 함께 증명한다", () => {
  const evidence = validEvidence();
  evidence.lines[0].stack = [1, 2, 3, 6, 8, 7, 4, 5];
  const result = assessOpaqueTextContrastEvidence(evidence);
  assert.equal(result.passed, true);
  assert.deepEqual(result.decorativeDifference, [6, 8]);
  assert.deepEqual(result.decorativeRoots, [6, 8]);
  assert.equal(result.decorativeOwner, 7);
});

test("SVG 없이 span 장식만 다른 행도 전체 소유권 증거로 판정한다", () => {
  const evidence = validEvidence();
  evidence.lines[0].stack = [1, 2, 3, 8, 7, 4, 5];
  evidence.nodes[7].pseudoContent = ['""', '""']; evidence.nodes[7].generated = true;
  const result = assessOpaqueTextContrastEvidence(evidence);
  assert.equal(result.passed, true);
  assert.deepEqual(result.decorativeDifference, [8]);
  assert.deepEqual(result.decorativeRoots, [8]);
});

test("span의 검증된 비대화형 하위 요소만 다른 경우도 소유권 체인을 따라 판정한다", () => {
  const evidence = validEvidence();
  evidence.lines[0].stack = [1, 2, 3, 9, 8, 7, 4, 5];
  evidence.lines[1].stack = [1, 2, 3, 8, 7, 4, 5];
  const result = assessOpaqueTextContrastEvidence(evidence);
  assert.equal(result.passed, true);
  assert.deepEqual(result.decorativeDifference, [9]);
  assert.deepEqual(result.decorativeRoots, [8]);
});

test("SVG 하위 요소도 실제 svg·parent·children 연결을 모두 검증한다", () => {
  const evidence = validEvidence();
  evidence.nodes.push({ ...structuredClone(evidence.nodes[5]), id: 10, parent: 6, tag: "path", classes: [], children: [] });
  evidence.nodes[5].children.push(10);
  evidence.lines[0].stack = [1, 2, 3, 10, 6, 7, 4, 5];
  evidence.lines[1].stack = [1, 2, 3, 6, 7, 4, 5];
  const result = assessOpaqueTextContrastEvidence(evidence);
  assert.equal(result.passed, true);
  assert.deepEqual(result.decorativeDifference, [10]);
  assert.deepEqual(result.decorativeRoots, [6]);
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
  ["허용하지 않은 장식 루트 태그", (e) => { e.nodes[5].tag = "div"; e.nodes[5].svg = null; }],
  ["SVG 차이 없음", (e) => { e.lines[0].stack = [...e.lines[1].stack]; }],
  ["숨김 컨테이너 ID만 주장", (e) => { e.nodes[5].parent = 4; }],
  ["장식 클래스 누락", (e) => { e.nodes[5].classes = []; }],
  ["비슷한 장식 클래스 위조", (e) => { e.nodes[5].classes = ["site-theme-art-fake"]; }],
  ["아무 span의 차이", (e) => { e.lines[0].stack = [1, 2, 3, 8, 7, 4, 5]; e.nodes[7].classes = []; }],
  ["소유자 클래스 위조", (e) => { e.nodes[6].classes = ["site-experience-ambient-fake"]; }],
  ["소유자 aria-hidden 누락", (e) => { e.nodes[6].ariaHidden = null; }],
  ["소유자 aria-hidden false", (e) => { e.nodes[6].ariaHidden = "false"; }],
  ["소유자의 부모 증거 누락", (e) => { e.nodes[6].parent = 999; }],
  ["장식의 부모 노드 누락", (e) => { e.nodes = e.nodes.filter((node) => node.id !== 7); }],
  ["장식의 자식 기록 누락", (e) => { e.nodes[6].children = [8]; }],
  ["부모가 기록한 하위 노드 누락", (e) => { e.lines[0].stack = [1, 2, 3, 8, 7, 4, 5]; e.nodes = e.nodes.filter((node) => node.id !== 9); }],
  ["하위 노드 부모 위조", (e) => { e.lines[0].stack = [1, 2, 3, 9, 7, 4, 5]; e.nodes[8].parent = 6; }],
  ["장식 subtree 순환", (e) => { e.lines[0].stack = [1, 2, 3, 8, 7, 4, 5]; e.nodes[8].children = [8]; }],
  ["장식 root pointer-events", (e) => { e.nodes[5].effects["pointer-events"] = "auto"; }],
  ["장식 owner pointer-events", (e) => { e.nodes[6].effects["pointer-events"] = "auto"; }],
  ["장식 자식 pointer-events", (e) => { e.lines[0].stack = [1, 2, 3, 8, 7, 4, 5]; e.nodes[8].effects["pointer-events"] = "auto"; }],
  ["장식 root tabindex", (e) => { e.nodes[5].tabIndex = 0; }],
  ["장식 owner tabindex", (e) => { e.nodes[6].tabIndex = 0; }],
  ["장식 자식 tabindex", (e) => { e.lines[0].stack = [1, 2, 3, 8, 7, 4, 5]; e.nodes[8].tabIndex = 1; }],
  ["장식 interactive role", (e) => { e.nodes[5].role = "button"; }],
  ["장식 href", (e) => { e.nodes[5].href = "/checkout"; }],
  ["장식 contenteditable", (e) => { e.nodes[5].editable = "true"; }],
  ["장식 plaintext-only", (e) => { e.nodes[5].editable = "plaintext-only"; }],
  ["장식 루트 텍스트", (e) => { e.nodes[5].directText = "구매"; }],
  ["장식 하위 텍스트", (e) => { e.lines[0].stack = [1, 2, 3, 8, 7, 4, 5]; e.nodes[8].directText = "보이는 글자"; }],
  ["장식 가상 요소 텍스트", (e) => { e.nodes[5].pseudoContent[0] = '"구매"'; }],
  ["장식 가상 요소 content 이미지", (e) => { e.nodes[5].pseudoContent[0] = "url(label.png)"; }],
  ["장식 하위 버튼", (e) => { e.lines[0].stack = [1, 2, 3, 8, 7, 4, 5]; e.nodes[8].tag = "button"; }],
  ["SVG foreignObject", (e) => { e.nodes[5].tag = "foreignobject"; }],
  ["SVG 소유권 필드 위조", (e) => { e.nodes[5].svg = 8; }],
  ["배경 앞 span 장식", (e) => { e.lines[0].stack = [1, 2, 8, 3, 7, 4, 5]; }],
  ["실제 sample 앞 span 가림", (e) => { e.lines[1].samples[4].stack.unshift(8); }],
  ["소유자가 행 스택에 없음", (e) => { e.lines[1].stack = [1, 2, 3, 4, 5]; }],
  ["장식이 소유자 뒤에 나타남", (e) => { e.lines[0].stack = [1, 2, 3, 7, 6, 4, 5]; }],
  ["공통 tail 순서 변조", (e) => { e.lines[1].stack = [1, 2, 3, 7, 5, 4]; }],
  ["같아 보이는 서로 다른 장식 소유자", (e) => {
    e.nodes.push({ ...structuredClone(e.nodes[6]), id: 10, children: [8] });
    e.nodes[3].children.push(10); e.nodes[6].children = [6]; e.nodes[7].parent = 10;
    e.lines[0].stack = [1, 2, 3, 6, 7, 8, 10, 4, 5]; e.lines[1].stack = [1, 2, 3, 7, 10, 4, 5];
  }],
  ["구 SVG 증거의 소유권 필드 없음", (e) => { for (const node of e.nodes) { delete node.children; delete node.classes; } }],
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
