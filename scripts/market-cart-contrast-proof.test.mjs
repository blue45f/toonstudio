import assert from "node:assert/strict";

import { assessOpaqueTextContrastEvidence, assessSelectArrowContrastEvidence } from "../e2e/fixtures/market-cart-contrast-proof.ts";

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

const ARROW = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;

/** Chromium이 마켓 정렬 상자에 실제로 돌려준 계산값 모양이다. */
function selectEvidence() {
  const nodes = [[1, "select", 2], [2, "div", 3], [3, "body", 4], [4, "html", null]].map(([id, tag, parent]) => ({
    id, tag, parent, svg: null, rect: { x: 20, y: 40, width: 162, height: 48 }, generated: false,
    background: id === 1 ? paint(255) : paint(0, 0), effects: effects(), children: id === 1 ? [] : [id - 1], classes: [], ariaHidden: null,
    role: null, href: null, tabIndex: id === 1 ? 0 : -1, editable: null, directText: "", pseudoContent: ["none", "none"] }));
  Object.assign(nodes[0].effects, { "background-image": ARROW, "pointer-events": "auto",
    ...Object.fromEntries(["top", "right", "bottom", "left"].map((side) => [`border-${side}-width`, "1px"])),
    ...Object.fromEntries(["top-left", "top-right", "bottom-left", "bottom-right"].map((corner) => [`border-${corner}-radius`, "9px"])) });
  return { selector: ".sort", matches: 1, target: 1, leafText: false, ancestors: [1, 2, 3, 4], nodes, lines: [],
    viewport: { width: 375, height: 812 }, foreground: paint(0), textFill: paint(0),
    select: { multiple: false, size: 0, selected: 1, above: [], textWidth: 90, css: {
      appearance: "none", direction: "ltr", "writing-mode": "horizontal-tb", "text-align": "start", "text-indent": "0px", "text-transform": "none",
      "word-spacing": "0px", "line-height": "21.6px", "padding-left": "12px", "padding-right": "32px", "background-repeat": "no-repeat",
      "background-attachment": "scroll", "background-origin": "padding-box", "background-size": "14px",
      "background-position": "calc(100% - 12px) 50%", "box-shadow": "oklch(0.969 0.006 86 / 0.05) 0px 1px 0px 0px inset",
    } } };
}

test("끝쪽 여백 안에만 있는 선택 상자 화살표를 승인하고 원본을 보존한다", () => {
  const evidence = selectEvidence(); const original = structuredClone(evidence);
  const result = assessSelectArrowContrastEvidence(evidence);
  assert.equal(result.passed, true, result.reason);
  assert.equal(result.ratio, 21);
  assert.equal(result.minimumRatio, 4.5);
  assert.deepEqual(result.arrow, { x: 134, y: 16, width: 14, height: 14 });
  assert.deepEqual(result.textArea, { left: 12, right: 128, textWidth: 90 });
  assert.deepEqual(evidence, original);
  assert.equal(assessOpaqueTextContrastEvidence(evidence).passed, false);
});

for (const [name, css, arrow] of [
  ["높이가 auto인 크기", { "background-size": "14px auto" }, { x: 134, y: 16, width: 14, height: 14 }],
  ["가로와 세로를 모두 적은 크기", { "background-size": "16px 12px", "background-position": "calc(100% - 10px) 50%" }, { x: 134, y: 17, width: 16, height: 12 }],
  ["여백 끝에 딱 맞는 화살표", { "background-position": "128px 0px" }, { x: 128, y: 0, width: 14, height: 14 }],
  ["그림자 없음", { "box-shadow": "none" }, { x: 134, y: 16, width: 14, height: 14 }],
]) {
  test(`선택 상자 화살표의 계산값을 읽는다: ${name}`, () => {
    const evidence = selectEvidence(); Object.assign(evidence.select.css, css);
    const result = assessSelectArrowContrastEvidence(evidence);
    assert.equal(result.passed, true, result.reason);
    assert.deepEqual(result.arrow, arrow);
  });
}

test("선택 상자도 4.5:1 기준을 반올림 없이 판정한다", () => {
  const adequate = selectEvidence(); adequate.foreground = adequate.textFill = paint(118);
  assert.equal(assessSelectArrowContrastEvidence(adequate).passed, true);
  const inadequate = selectEvidence(); inadequate.foreground = inadequate.textFill = paint(119);
  const result = assessSelectArrowContrastEvidence(inadequate);
  assert.equal(result.passed, false);
  assert.match(result.reason, /4\.5:1 미만/u);
});

const PLACE = /화살표가 끝쪽 여백/u; const PICTURE = /화살표 한 장/u; const EFFECT = /합성 효과/u; const PAINT = /칠이 단순하지/u;
const SINGLE = /단일 선택 상자가 아닙니다/u; const FLOW = /가로쓰기/u; const ROOM = /글자가 여백 안쪽/u; const SHADOW = /그림자/u;
const css = (name, value) => (e) => { e.select.css[name] = value; };
const own = (name, value) => (e) => { e.nodes[0].effects[name] = value; };
const above = (name, value) => (e) => { e.nodes[1].effects[name] = value; };
for (const [name, alter, reason] of [
  ["글자 칸에 1px 걸친 화살표", css("background-position", "127px 50%"), PLACE],
  ["왼쪽에 놓인 화살표", css("background-position", "0% 50%"), PLACE],
  ["여백보다 큰 화살표", css("background-size", "40px"), PLACE],
  ["오른쪽 밖으로 나간 화살표", css("background-position", "calc(100% + 1px) 50%"), PLACE],
  ["위로 삐져나간 화살표", css("background-position", "calc(100% - 12px) -1px"), PLACE],
  ["여백을 줄인 상자", css("padding-right", "20px"), PLACE],
  ["둘째 그림", own("background-image", `${ARROW}, ${ARROW}`), PICTURE],
  ["그러데이션", own("background-image", "linear-gradient(red, blue)"), PICTURE],
  ["화살표와 그러데이션", own("background-image", `${ARROW}, linear-gradient(red, blue)`), PICTURE],
  ["외부 그림", own("background-image", 'url("https://example.com/arrow.svg")'), PICTURE],
  ["PNG 그림", own("background-image", 'url("data:image/png;base64,AAAA")'), PICTURE],
  ["그림 없음", own("background-image", "none"), PICTURE],
  ["반복", css("background-repeat", "repeat"), PICTURE],
  ["가로 반복", css("background-repeat", "repeat-x"), PICTURE],
  ["고정 배경", css("background-attachment", "fixed"), PICTURE],
  ["다른 기준 상자", css("background-origin", "content-box"), PICTURE],
  ["cover 크기", css("background-size", "cover"), PICTURE],
  ["크기 없음", css("background-size", "auto"), PICTURE],
  ["비율을 모르는 SVG", own("background-image", ARROW.replace("width='14' ", "")), PICTURE],
  ["읽지 못하는 위치", css("background-position", "calc(100% - 1em) 50%"), PICTURE],
  ["반투명 배경색", (e) => { e.nodes[0].background = paint(255, 0.9); }, /불투명하지/u],
  ["불투명한 조상 위 투명 배경색", (e) => { e.nodes[0].background = paint(0, 0); e.nodes[1].background = paint(255); }, /불투명하지/u],
  ["흐린 조상", above("opacity", "0.6"), EFFECT],
  ["흐린 상자", own("opacity", "0.99"), EFFECT],
  ["조상 filter", above("filter", "contrast(0.5)"), EFFECT],
  ["조상 backdrop filter", above("backdrop-filter", "blur(2px)"), EFFECT],
  ["조상 blend", above("mix-blend-mode", "multiply"), EFFECT],
  ["조상 mask", above("mask-image", "linear-gradient(black, transparent)"), EFFECT],
  ["배경 blend", own("background-blend-mode", "multiply"), PAINT],
  ["글자 그림자", own("text-shadow", "0 0 4px white"), PAINT],
  ["글자 칸까지 번지는 안쪽 그림자", css("box-shadow", "rgb(0, 0, 0) 0px 0px 0px 40px inset"), SHADOW],
  ["읽지 못하는 그림자", css("box-shadow", "red"), SHADOW],
  ["큰 모서리", own("border-top-left-radius", "24px"), /모서리/u],
  ["반투명 글자", (e) => { e.foreground = e.textFill = paint(0, 0.9); }, /글자색/u],
  ["다른 text fill", (e) => { e.textFill = paint(255); }, /글자색/u],
  ["여러 개 고르는 상자", (e) => { e.select.multiple = true; }, SINGLE],
  ["목록으로 펼친 상자", (e) => { e.select.size = 4; }, SINGLE],
  ["고른 항목 없음", (e) => { e.select.selected = 0; }, SINGLE],
  ["글자를 덮는 요소가 있는 상자", (e) => { e.select.above = ["i"]; }, SINGLE],
  ["덮는 요소를 확인하지 않은 상자", (e) => { delete e.select.above; }, SINGLE],
  ["오른쪽에서 왼쪽으로 쓰는 상자", css("direction", "rtl"), FLOW],
  ["세로쓰기", css("writing-mode", "vertical-rl"), FLOW],
  ["오른쪽 정렬", css("text-align", "right"), FLOW],
  ["브라우저 기본 모양", css("appearance", "auto"), FLOW],
  ["칸보다 긴 글자", (e) => { e.select.textWidth = 117; }, ROOM],
  ["글자 폭 증거 손상", (e) => { e.select.textWidth = NaN; }, ROOM],
  ["배경 그림이 있는 다른 요소", (e) => { e.nodes[0].tag = "div"; delete e.select; }, /선택 상자가 아닙니다/u],
  ["선택 상자라고만 적은 다른 요소", (e) => { e.nodes[0].tag = "button"; }, /조상 경계/u],
  ["여러 selector 대상", (e) => { e.matches = 2; }, /필수 수집 증거/u],
  ["조상 일부 누락", (e) => { e.ancestors.splice(1, 1); }, /조상 경계/u],
  ["수집 중 오류", (e) => { e.error = "수집 실패"; }, /필수 수집 증거/u],
]) {
  test(`선택 상자 화살표 증명을 거절한다: ${name}`, () => {
    const evidence = selectEvidence(); alter(evidence);
    const result = assessSelectArrowContrastEvidence(evidence);
    assert.equal(result.passed, false);
    assert.match(result.reason, reason);
  });
}

test("누락·손상된 선택 상자 증거는 예외 없이 거절한다", () => {
  for (const value of [undefined, null, {}, [], "evidence", { ...selectEvidence(), nodes: null }, { ...selectEvidence(), select: { css: null } }, validEvidence()]) {
    assert.equal(assessSelectArrowContrastEvidence(value).passed, false);
  }
});
