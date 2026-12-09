import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { assertManuscriptEqual, assertManuscriptEvidence, manuscriptScenarios } from "./verify-studio-service-worker-manuscript.mjs";
import { syntheticManuscript } from "./lib/service-worker-manuscript-fixture.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const scenarios = [
  "later-draft-reopen", "saved-apply-reopen", "pending-save-apply-reopen",
  "failed-save-blocks-update", "activation-edit-cancels-reload", "reset-preserves-manuscript",
];
const copy = (value) => structuredClone(value);

// 실제 브라우저를 흉내 내는 검사가 아니라, 누락되거나 손상된 근거의 통과를 막는 계약 검사다.
function fingerprint(payload) {
  const serialized = JSON.stringify(payload);
  return { payload: copy(payload), serialized, byteLength: Buffer.byteLength(serialized),
    sha256: createHash("sha256").update(serialized).digest("hex") };
}
function durable(revision) {
  return { ...fingerprint(syntheticManuscript(revision)), authority: "opfs-journal", state: "snapshot",
    revision, sequence: revision * 3 };
}
function receipt(revision) {
  return { authority: "opfs-journal", revision, sequence: revision * 3 };
}
function manuscript(draftRevision, durableRevision, { reopened = false, unsafe = false } = {}) {
  return {
    draft: fingerprint(syntheticManuscript(draftRevision)), durable: durable(durableRevision),
    safety: unsafe ? { safe: false, reason: "unsaved-work" } : { safe: true },
    state: {
      bootstrapJournalWrites: 0, lastReceipt: reopened ? null : receipt(durableRevision),
      lastSaveStatus: reopened ? null : "saved", lastError: null,
      native: { journalWrites: reopened ? 0 : durableRevision, lockCalls: 2 }, lifecycle: [],
    },
  };
}
function oldDocument(contents) {
  return { documentBuild: "a", controllerBuild: "boundary-a", waitingBuild: "boundary-b",
    navigationCount: 1, promptVisible: true, manuscript: copy(contents) };
}
function evidence(name) {
  const seed = manuscript(1, 1);
  const observed = {
    name, pageErrors: [], externalRequests: [], seed, before: oldDocument(seed),
    latestDraft: fingerprint(syntheticManuscript(2)),
    saved: { receipt: receipt(2), durable: durable(2) },
  };
  if (name === "saved-apply-reopen" || name === "pending-save-apply-reopen") {
    observed.after = { documentBuild: "b", controllerBuild: "boundary-b", waitingBuild: null,
      navigationCount: 2, manuscript: manuscript(2, 2, { reopened: true }) };
    if (name === "pending-save-apply-reopen") {
      observed.held = { heldCloseReached: true, saving: true };
      observed.blocked = { ...oldDocument(manuscript(2, 1, { unsafe: true })), disabled: true, apiRejected: true };
      observed.blocked.manuscript.safety.reason = "save-in-progress";
    }
  } else if (name === "later-draft-reopen") {
    observed.afterDismiss = { ...oldDocument(manuscript(2, 1, { unsafe: true })), promptVisible: false };
    observed.after = { ...oldDocument(manuscript(2, 2)), promptVisible: false };
    observed.reopened = manuscript(2, 2, { reopened: true });
  } else if (name === "failed-save-blocks-update") {
    const unsaved = manuscript(2, 1, { unsafe: true });
    unsaved.state.lastSaveStatus = "failed";
    unsaved.state.lastError = { name: "QuotaExceededError", message: "합성 원고 쓰기 실패" };
    unsaved.state.lifecycle = [{ event: "native-write-rejected" }, { event: "save-failed" }];
    observed.saveFailure = { rejected: true, error: "QuotaExceededError: 합성 원고 쓰기 실패" };
    observed.blocked = { ...oldDocument(unsaved), disabled: true, apiRejected: true };
    observed.after = oldDocument(unsaved);
    observed.reopened = manuscript(1, 1, { reopened: true });
  } else if (name === "activation-edit-cancels-reload") {
    const unsaved = manuscript(2, 1, { unsafe: true });
    unsaved.state.lifecycle = [{ event: "controllerchange-edit", revision: 2 }];
    observed.after = { ...oldDocument(unsaved), controllerBuild: "boundary-b", waitingBuild: null };
  } else {
    observed.reset = { registrations: 0, ownedCaches: [], unrelatedBody: "foreign-cache-sentinel" };
    observed.after = oldDocument(seed);
    observed.reopened = manuscript(1, 1, { reopened: true });
  }
  return observed;
}
function rejects(name, mutate, reason) {
  const observed = evidence(name);
  mutate(observed);
  assert.throws(() => assertManuscriptEvidence(observed), reason);
}

test("원고 회귀 시나리오는 독립적으로 명시한 여섯 동작을 모두 포함한다", () => {
  assert.deepEqual([...manuscriptScenarios], scenarios);
});
for (const name of scenarios) {
  test(`${name}: 완전한 전환·영속 저장 근거를 승인한다`, () => {
    assert.doesNotThrow(() => assertManuscriptEvidence(evidence(name)));
  });
}

test("전체 UTF-8 원고 바이트·본문·SHA가 일치하는 독립 복사본을 승인한다", () => {
  const expected = fingerprint(syntheticManuscript(2));
  assert.ok(expected.byteLength > expected.serialized.length, "한글·이모지의 바이트 수를 실제로 검사한다");
  assert.doesNotThrow(() => assertManuscriptEqual(expected, copy(expected)));
});

test("페이지와 획 ID가 같아도 마지막 획의 좌표가 바뀌면 거절한다", () => {
  const original = syntheticManuscript(2);
  const damaged = copy(original);
  damaged.pagesList[1].elements[1].points[5] += 0.125;
  assert.equal(damaged.pagesList[1].elements[1].id, original.pagesList[1].elements[1].id);
  assert.throws(() => assertManuscriptEqual(fingerprint(original), fingerprint(damaged)), /전체 원고 해시/u);
});

test("가짜 SHA·본문과 직렬화 불일치·문자 수를 쓴 바이트 길이를 거절한다", () => {
  const expected = fingerprint(syntheticManuscript(2));
  const falseHash = { ...copy(expected), sha256: "f".repeat(64) };
  assert.throws(() => assertManuscriptEqual(expected, falseHash), /실제 직렬화 바이트/u);
  const falsePayload = copy(expected);
  falsePayload.payload.title = "본문만 바뀐 원고";
  assert.throws(() => assertManuscriptEqual(expected, falsePayload), /본문과 직렬화/u);
  assert.throws(() => assertManuscriptEqual(expected, { ...copy(expected), byteLength: expected.serialized.length }), /UTF-8/u);
});

test("출력끼리 일치해도 최신 합성 원고의 실제 내용을 함께 훼손하면 거절한다", () => {
  const observed = evidence("saved-apply-reopen");
  const corrupt = syntheticManuscript(2);
  corrupt.pagesList[1].elements[1].points[5] = 0;
  const damaged = fingerprint(corrupt);
  observed.latestDraft = copy(damaged);
  observed.saved.durable = { ...observed.saved.durable, ...copy(damaged) };
  observed.after.manuscript.draft = copy(damaged);
  observed.after.manuscript.durable = { ...observed.after.manuscript.durable, ...copy(damaged) };
  assert.throws(() => assertManuscriptEvidence(observed), /합성 원고/u);
});

test("저장소 null·메모리 폴백·삭제 표식·불일치 영수증을 영속 보존으로 인정하지 않는다", () => {
  rejects("saved-apply-reopen", (e) => { e.after.manuscript.durable = null; }, /다시 읽어야/u);
  rejects("saved-apply-reopen", (e) => { e.after.manuscript.durable.authority = "memory"; }, /메모리 폴백/u);
  rejects("saved-apply-reopen", (e) => { e.after.manuscript.durable.state = "cleared"; }, /삭제 표식/u);
  rejects("saved-apply-reopen", (e) => { e.after.manuscript.durable.sequence += 1; }, /영수증/u);
});

test("native 기록이나 Web Locks 증거가 빠진 원고를 보존 성공으로 인정하지 않는다", () => {
  for (const key of ["journalWrites", "lockCalls"]) {
    rejects("saved-apply-reopen", (e) => { e.seed.state.native[key] = 0; }, /native OPFS/u);
  }
});

test("새 문서가 원고를 재시딩해서 복구처럼 보이는 근거를 거절한다", () => {
  rejects("saved-apply-reopen", (e) => { e.after.manuscript.state.lastReceipt = receipt(2); }, /재시딩/u);
  rejects("saved-apply-reopen", (e) => { e.after.manuscript.state.bootstrapJournalWrites = 1; });
  for (const name of ["later-draft-reopen", "failed-save-blocks-update", "reset-preserves-manuscript"]) {
    rejects(name, (e) => { e.reopened.state.lastReceipt = receipt(1); });
    rejects(name, (e) => { e.reopened.state.bootstrapJournalWrites = 1; });
  }
});

test("A 문서 유지나 같은 빌드 대기를 새 배포 전환으로 오인하지 않는다", () => {
  rejects("saved-apply-reopen", (e) => { e.before.waitingBuild = "boundary-a"; }, /다른 B 워커/u);
  rejects("saved-apply-reopen", (e) => { e.after.documentBuild = "a"; }, /B의 새 문서/u);
  rejects("saved-apply-reopen", (e) => { e.after.controllerBuild = "boundary-a"; }, /B 워커/u);
  rejects("saved-apply-reopen", (e) => { e.after.waitingBuild = "boundary-b"; });
});

test("나중에의 조기 새로고침과 적용 뒤 반복 새로고침을 거절한다", () => {
  rejects("later-draft-reopen", (e) => { e.afterDismiss.navigationCount = 2; }, /새로고침/u);
  rejects("saved-apply-reopen", (e) => { e.after.navigationCount = 3; }, /한 번만/u);
  rejects("pending-save-apply-reopen", (e) => { e.blocked.navigationCount = 2; }, /저장 완료 전에/u);
});

test("저장 중·저장 실패의 실제 차단 근거가 없으면 거절한다", () => {
  for (const name of ["pending-save-apply-reopen", "failed-save-blocks-update"]) {
    rejects(name, (e) => { delete e.blocked; }, /차단 근거/u);
    rejects(name, (e) => { e.blocked.disabled = false; }, /적용 버튼/u);
    rejects(name, (e) => { e.blocked.apiRejected = false; }, /공개 적용 API/u);
    rejects(name, (e) => { e.blocked.manuscript.safety.safe = true; });
  }
});

test("native close를 실제로 기다리지 않은 저장 대기를 거절한다", () => {
  rejects("pending-save-apply-reopen", (e) => { e.held.heldCloseReached = false; }, /native close/u);
  rejects("pending-save-apply-reopen", (e) => { e.held.saving = false; });
  rejects("pending-save-apply-reopen", (e) => { e.blocked.manuscript.safety.reason = "unsaved-work"; });
});

test("실패하지 않은 저장이나 성공으로 바뀐 상태를 실패 보존 근거로 집계하지 않는다", () => {
  rejects("failed-save-blocks-update", (e) => { e.saveFailure.rejected = false; }, /저장 실패/u);
  rejects("failed-save-blocks-update", (e) => { e.after.manuscript.state.lastSaveStatus = "saved"; });
  rejects("failed-save-blocks-update", (e) => { e.after.manuscript.draft = fingerprint(syntheticManuscript(1)); }, /전체 원고 해시/u);
});

test("새 문서의 영속 원고가 맞아도 실제 편집 초안이 비거나 다르면 거절한다", () => {
  for (const name of ["saved-apply-reopen", "pending-save-apply-reopen", "later-draft-reopen", "failed-save-blocks-update", "reset-preserves-manuscript"]) {
    const restored = (e) => name.endsWith("apply-reopen") ? e.after.manuscript : e.reopened;
    rejects(name, (e) => { restored(e).draft = null; }, /다시 읽어야/u);
    rejects(name, (e) => { restored(e).draft = fingerprint(syntheticManuscript(3)); }, /전체 원고 해시/u);
  }
});

test("나중에 선택은 미저장 획을 지우거나 저장 완료로 표시할 수 없다", () => {
  rejects("later-draft-reopen", (e) => { e.afterDismiss.manuscript.draft = fingerprint(syntheticManuscript(1)); }, /전체 원고 해시/u);
  rejects("later-draft-reopen", (e) => { e.afterDismiss.manuscript.safety.safe = true; }, /저장 완료/u);
});

test("controllerchange 중 새 획이 생기면 reload·편집 손실·가짜 이벤트를 거절한다", () => {
  rejects("activation-edit-cancels-reload", (e) => { e.after.documentBuild = "b"; }, /현재 문서를 유지/u);
  rejects("activation-edit-cancels-reload", (e) => { e.after.navigationCount = 2; }, /reload/u);
  rejects("activation-edit-cancels-reload", (e) => { e.after.manuscript.draft = fingerprint(syntheticManuscript(1)); }, /합성 원고/u);
  rejects("activation-edit-cancels-reload", (e) => { e.after.manuscript.safety.safe = true; });
  rejects("activation-edit-cancels-reload", (e) => { e.after.manuscript.state.lifecycle = []; });
  rejects("activation-edit-cancels-reload", (e) => { e.after.manuscript.state.lifecycle.push({ event: "controllerchange-edit" }); });
});

test("controllerchange 직후 초안도 실제 직렬화 바이트와 일치하는 해시가 필요하다", () => {
  rejects("activation-edit-cancels-reload", (e) => { e.after.manuscript.draft.sha256 = "f".repeat(64); }, /실제 직렬화 바이트/u);
});

test("SW reset의 다른 캐시 삭제와 원고 삭제·변경을 모두 거절한다", () => {
  rejects("reset-preserves-manuscript", (e) => { e.reset.unrelatedBody = null; }, /다른 캐시/u);
  rejects("reset-preserves-manuscript", (e) => { e.reset.ownedCaches = ["toonstudio-sw-regression"]; }, /앱 소유 캐시/u);
  rejects("reset-preserves-manuscript", (e) => { e.reset.registrations = 1; }, /등록을 해제/u);
  rejects("reset-preserves-manuscript", (e) => { e.after.manuscript.durable = null; }, /다시 읽어야/u);
  rejects("reset-preserves-manuscript", (e) => { e.reopened.durable = durable(2); }, /전체 원고 해시/u);
});

test("격리 검사에서 외부 요청과 페이지 오류를 성공 보고에 숨기지 않는다", () => {
  for (const name of scenarios) {
    rejects(name, (e) => { e.externalRequests.push("https://www.toonstudio.cloud"); }, /외부 origin/u);
    rejects(name, (e) => { e.pageErrors.push("TypeError: module MIME mismatch"); }, /페이지 오류/u);
  }
});
