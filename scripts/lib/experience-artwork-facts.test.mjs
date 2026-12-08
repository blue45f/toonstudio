import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { collectExperienceArtworkFacts } from "./experience-artwork-facts.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

/** 실제 브라우저에서 수집한 사각형을 사용한다. CSS 렌더 성공은 브라우저 검증의 몫이다. */
function inspect({ shifted = false, fallback = false } = {}) {
  const dom = new JSDOM(`<span class="workflow-illustration" data-visual-purpose="create" data-artwork-atlas="${!fallback}" data-artwork-fallback="${fallback}"><span class="workflow-illustration__viewport"><img src="/art.webp" style="--workflow-art-column: 1; --workflow-art-row: 0"></span></span>`, { url: "http://localhost/studio", runScripts: "outside-only" });
  const { window } = dom;
  const values = [[35, 290, 88, 88], [shifted ? 79 : 35, shifted ? 334 : 290, 88, 88], [shifted ? -9 : -53, shifted ? 334 : 290, 264, 176]];
  for (const [index, element] of [...window.document.querySelectorAll(".workflow-illustration, .workflow-illustration__viewport, img")].entries()) {
    const [x, y, width, height] = values[index];
    element.getBoundingClientRect = () => ({ x, y, width, height, right: x + width, bottom: y + height });
  }
  window.Element.prototype.checkVisibility = () => true;
  Object.defineProperties(window.document.querySelector("img"), { complete: { value: true }, naturalWidth: { value: 1536 }, naturalHeight: { value: 1024 } });
  try { return window.eval(`(${collectExperienceArtworkFacts.toString()})()`)[0]; }
  finally { window.close(); }
}

test("정상 셀과 로드 상태를 기록하되 생성 결과 완료로 해석하지 않는다", () => {
  const result = inspect();
  assert.equal(result.geometry.length, 0);
  assert.equal(result.image.loaded, true);
  assert.equal(result.purpose, "create");
  assert.match(result.semanticEvidence, /실제 원고\/생성 결과 완료로 세지 않는다/u);
});

test("reduced motion에서 정렬 transform이 사라진 실제 우하단 1/4 크롭을 감지한다", () => {
  const result = inspect({ shifted: true });
  assert.equal(result.image.loaded, true);
  assert.equal(result.geometry.length, 1);
  assert.equal(result.geometry[0], "cell-outside-wrapper");
});

test("대체 단일 그림에 3×2 atlas 규칙을 잘못 적용하지 않는다", () => {
  const result = inspect({ fallback: true, shifted: true });
  assert.equal(result.atlas, false);
  assert.equal(result.fallback, true);
  assert.equal(result.geometry.length, 0);
});
