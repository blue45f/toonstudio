import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

import { measureExperienceClarity } from "./experience-clarity-metrics.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

/** JSDOM에는 레이아웃 엔진이 없으므로 알려진 사각형만 제공하고 실제 DOM 분류를 검증한다. */
function measure(html, pathname = "/discover") {
  const dom = new JSDOM(html, { url: `http://localhost${pathname}`, runScripts: "outside-only" });
  const { window } = dom;
  Object.defineProperties(window, { innerWidth: { value: 200 }, innerHeight: { value: 100 } });
  const rect = (element) => {
    const [left, top, width, height] = (element?.closest("[data-rect]")?.getAttribute("data-rect") ?? "0,0,30,10").split(",").map(Number);
    return { left, top, width, height, right: left + width, bottom: top + height };
  };
  window.Element.prototype.getBoundingClientRect = function () { return rect(this); };
  window.Range.prototype.getClientRects = function () { return [rect(this.startContainer.parentElement)]; };
  Object.defineProperty(window.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
  const computed = window.getComputedStyle.bind(window);
  window.getComputedStyle = (element, pseudo) => {
    const style = computed(element);
    return {
      display: style.display,
      visibility: style.visibility,
      // 실제 브라우저의 초기 opacity는 1이다. JSDOM의 빈 기본값을 보정한다.
      opacity: style.opacity || "1",
      backgroundImage: pseudo ? "none" : style.backgroundImage,
    };
  };
  for (const image of window.document.images) {
    Object.defineProperties(image, {
      complete: { value: image.dataset.state !== "pending" },
      naturalWidth: { value: image.dataset.state === "loaded" ? 80 : 0 },
    });
  }
  try {
    return window.eval(`(${measureExperienceClarity.toString()})()`);
  } finally {
    window.close();
  }
}

test("중첩 텍스트를 한 번만 세고 전역 탐색과 본문, 접힌 내용과 화면 밖 내용을 분리한다", () => {
  const result = measure(`
    <nav><a href="/">탐색</a></nav>
    <main>
      <h1>그림 <span>시작</span></h1>
      <div hidden>숨긴 글</div><div aria-hidden="true">장식 글</div><span class="sr-only">읽기 안내</span>
      <div style="display:none">숨긴 화면</div><div style="opacity:0">투명 안내</div>
      <details><summary>도구</summary><button>접힌 실행</button></details>
      <p data-rect="0,120,100,20">아래 내용</p>
    </main>
  `);
  assert.equal(result.text.mainViewport.words, 3);
  assert.equal(result.text.mainDocument.words, 5);
  assert.equal(result.text.viewport.words, 4);
  assert.equal(result.controls.mainViewport, 1);
  assert.equal(result.controls.viewport, 2);
  assert.equal(result.controls.document, 2);
});

test("열린 세부 설명의 조작은 세되 화면 아래 조작을 첫 화면의 선택 부담으로 세지 않는다", () => {
  const result = measure('<main><details open><summary>도구</summary><button>실행</button></details><button data-rect="0,140,50,30">나중 실행</button></main>');
  assert.equal(result.controls.document, 3);
  assert.equal(result.controls.mainViewport, 2);
  assert.equal(result.text.mainDocument.words, 4);
  assert.equal(result.text.mainViewport.words, 2);
});

test("일부가 보이는 텍스트 노드는 전체 단어를 포함하며 이를 화소 단위 독해량으로 표현하지 않는다", () => {
  const result = measure('<main><p data-rect="0,95,120,20">일부 보이는 문장</p></main>');
  assert.equal(result.text.mainViewport.words, 3);
  assert.match(result.measurement, /text-node-intersection/u);
  assert.equal(result.clickDepth.status, "not-measured");
});

test("겹치는 이미지는 합집합 면적이며 로드 실패·대기·설명과 조작 연결을 별도로 남긴다", () => {
  const result = measure(`
    <main>
      <a href="/create"><img data-state="loaded" data-rect="0,0,50,40" src="/step.webp" alt="새 원고 결과"></a>
      <img data-state="loaded" data-rect="25,0,50,40" src="/decoration.webp" alt="">
      <img data-state="broken" data-rect="100,0,20,20" src="/missing.webp" alt="실패한 결과">
      <img data-state="pending" data-rect="130,0,20,20" src="/pending.webp" alt="대기 결과">
    </main>
  `);
  assert.equal(result.images.viewport, 4);
  assert.equal(result.images.mainAreaRatio, 0.15);
  assert.equal(result.images.informativeCandidates, 1);
  assert.equal(result.images.linkedActions, 1);
  assert.equal(result.images.broken, 1);
  assert.equal(result.images.pending, 1);
});

test("CSS 그림·SVG·빈 캔버스 영역을 실제 결과 이미지나 기능 성공으로 합산하지 않는다", () => {
  const result = measure(`
    <main>
      <div data-rect="0,0,100,50" style="background-image:url('/scene.webp')"></div>
      <svg data-rect="100,0,20,20" aria-hidden="true"></svg>
      <svg data-rect="125,0,20,20" role="img" aria-label="장면"></svg>
      <canvas data-rect="0,50,200,50"></canvas>
    </main>
  `);
  assert.equal(result.images.mainAreaRatio, 0);
  assert.equal(result.graphics.cssBackgrounds, 1);
  assert.equal(result.graphics.cssBackgroundAreaRatio, 0.25);
  assert.equal(result.graphics.inlineSvg, 1);
  assert.equal(result.graphics.allocatedCanvasAreaRatio, 0.5);
  assert.match(result.graphics.semanticMeaning, /기능 증거가 아니/u);
});

test("명시 스타일 후보와 비활성 조작을 기록하지만 클릭 깊이나 제품 우선순위를 추정하지 않는다", () => {
  const result = measure('<main><button class="bg-accent" disabled>준비 중</button><button class="custom-cta">시작</button></main>');
  assert.equal(result.controls.mainViewport, 2);
  assert.equal(result.controls.primaryStyleCandidates.length, 1);
  assert.equal(result.controls.primaryStyleCandidates[0].disabled, true);
  assert.equal(result.clickDepth.status, "not-measured");
});

test("3D 소유 portal은 해당 경로에서만 본문 측정에 포함한다", () => {
  const html = '<main><h1>작업</h1></main><aside data-testid="studio-bg3d-dialog"><button>장면 변경</button></aside>';
  const owned = measure(html, "/studio/bg3d");
  const unrelated = measure(html, "/discover");
  assert.equal(owned.text.mainViewport.words, 3);
  assert.equal(owned.controls.mainViewport, 1);
  assert.equal(unrelated.text.mainViewport.words, 1);
  assert.equal(unrelated.controls.mainViewport, 0);
});
