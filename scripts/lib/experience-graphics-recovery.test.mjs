import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { inspectExperienceCharacterRecovery } from "./experience-graphics-recovery.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
function inspect(route, hidden = false) {
  const dom = new JSDOM(`<main></main><div data-studio-character-graphics-recovery="true" ${hidden ? "hidden" : ""}><div role="alertdialog" aria-modal="true" aria-labelledby="title" aria-describedby="reason"><h2 id="title">3D 편집기 지원 안내</h2><p id="reason">WebGL 2를 사용할 수 없어요.</p><button>다시 시도</button><button>원고로 돌아가기</button></div></div>`, { url: "http://localhost/studio/character", runScripts: "outside-only" });
  dom.window.Element.prototype.checkVisibility = function () { return !this.closest("[hidden]"); };
  try { return dom.window.eval(`(${inspectExperienceCharacterRecovery.toString()})(${JSON.stringify(route)})`); }
  finally { dom.window.close(); }
}

test("캐릭터 정본·별칭·동적 경로의 실제 복구 안내를 기록하며 3D 성공과 구분한다", () => {
  for (const route of ["/studio/character", "/character-lab", "/research/character-3d", "/studio/work/fixture/character", "/studio/remix/fixture/character"]) {
    const result = inspect(route);
    assert.equal(result.disposition, "graphics-fallback");
    assert.equal(result.reason, "WebGL 2를 사용할 수 없어요.");
    assert.equal(result.controls.length, 2);
    assert.match(result.functionalVerification, /not-3d-render-success/u);
  }
});

test("다른 경로의 portal이나 숨겨진 안내를 해당 화면의 준비 완료로 추정하지 않는다", () => {
  assert.equal(inspect("/studio/generate").applicable, false);
  const hidden = inspect("/studio/character", true);
  assert.equal(hidden.visible, false);
  assert.equal(hidden.functionalVerification, "not-performed");
});
