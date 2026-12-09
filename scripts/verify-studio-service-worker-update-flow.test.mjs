import assert from "node:assert/strict";

import { assertUpdateFlowEvidence } from "./verify-studio-service-worker-update-flow.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

function evidence(name = "later") {
  const old = { controllerBuild: "boundary-a", waitingBuild: "boundary-b", documentBuild: "a", navigationCount: 1 };
  return {
    name, before: { ...old, lazyCached: false, promptVisible: true }, pageErrors: [],
    after: name === "later" ? { ...old, promptVisible: false } : { controllerBuild: "boundary-b", waitingBuild: null, documentBuild: "b", navigationCount: 2 },
    lazyImport: { ok: true, build: "a" }, lazyResponse: { status: 200, contentType: "application/javascript; charset=utf-8" },
    blocked: ["unsaved-work", "save-in-progress", "sync-pending"].map((reason) => ({ ...old, reason, disabled: true, apiRejected: true })),
    staleSafetyClick: { ...old, disabled: true },
  };
}

test("나중에와 저장 완료 후 적용의 실제 동작 근거를 각각 승인한다", () => {
  assert.doesNotThrow(() => assertUpdateFlowEvidence(evidence()));
  assert.doesNotThrow(() => assertUpdateFlowEvidence(evidence("save-gated-apply")));
});

test("같은 sw.js 주소만 확인하거나 앱 셸이 A에 남은 전환은 거절한다", () => {
  const same = evidence("save-gated-apply");
  same.before.waitingBuild = "boundary-a";
  assert.throws(() => assertUpdateFlowEvidence(same), /다른 B 빌드/u);
  const stale = evidence("save-gated-apply");
  stale.after.documentBuild = "a";
  assert.throws(() => assertUpdateFlowEvidence(stale), /새 B 앱 셸/u);
});

test("잡힌 import 오류와 HTML 200을 나중에 흐름 성공으로 집계하지 않는다", () => {
  const rejected = evidence();
  rejected.lazyImport = { ok: false, error: "text/html is not a JavaScript MIME type" };
  assert.throws(() => assertUpdateFlowEvidence(rejected), /실제로 실행/u);
  const html = evidence();
  html.lazyResponse.contentType = "text/html; charset=utf-8";
  assert.throws(() => assertUpdateFlowEvidence(html));
  const cached = evidence();
  cached.before.lazyCached = true;
  assert.throws(() => assertUpdateFlowEvidence(cached), /미로딩 lazy/u);
});

test("나중에 새로고침과 적용 후 반복 새로고침을 실패로 남긴다", () => {
  for (const [name, navigationCount] of [["later", 2], ["save-gated-apply", 3]]) {
    const observed = evidence(name);
    observed.after.navigationCount = navigationCount;
    assert.throws(() => assertUpdateFlowEvidence(observed), /새로고침/u);
  }
});

test("누락된 저장 경계·공개 API 우회·클릭 시점의 안전 상태 누락을 거절한다", () => {
  const missing = evidence("save-gated-apply");
  missing.blocked.pop();
  assert.throws(() => assertUpdateFlowEvidence(missing), /모두 검사/u);
  const bypassed = evidence("save-gated-apply");
  bypassed.blocked[0].apiRejected = false;
  assert.throws(() => assertUpdateFlowEvidence(bypassed), /공개 적용 API/u);
  const raced = evidence("save-gated-apply");
  raced.staleSafetyClick.controllerBuild = "boundary-b";
  assert.throws(() => assertUpdateFlowEvidence(raced));
});

test("잡히지 않은 페이지 오류를 보고서 성공으로 숨기지 않는다", () => {
  const observed = evidence();
  observed.pageErrors.push("TypeError: module script MIME mismatch");
  assert.throws(() => assertUpdateFlowEvidence(observed), /페이지 오류/u);
});
