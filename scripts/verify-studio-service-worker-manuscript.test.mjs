import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { assertManuscriptEqual, assertManuscriptEvidence, manuscriptScenarios } from "./verify-studio-service-worker-manuscript.mjs";
import { syntheticManuscript } from "./lib/service-worker-manuscript-fixture.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const scenarios = [
  "later-draft-reopen", "saved-apply-reopen", "pending-save-apply-reopen",
  "failed-save-blocks-update", "activation-edit-cancels-reload", "reset-preserves-manuscript",
  "stale-html-cancel-save-restart", "stale-404-cancel-save-restart",
];
const recoveryScenarios = ["stale-html-cancel-save-restart", "stale-404-cancel-save-restart"];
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
  const recovery = recoveryScenarios.includes(name);
  const observed = {
    name, pageErrors: [], externalRequests: [], seed, before: oldDocument(seed),
    latestDraft: fingerprint(syntheticManuscript(2)),
    saved: { receipt: receipt(2), durable: durable(2) },
  };
  if (recovery || name === "saved-apply-reopen" || name === "pending-save-apply-reopen") {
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
  if (recovery) {
    const html = name === "stale-html-cancel-save-restart";
    const failure = { path: "/assets/lazy-a.js", chunkId: "manuscript-lazy", status: "pending",
      importError: "TypeError: Importing a module script failed.", build: null };
    const cancelled = { ...oldDocument(manuscript(2, 1, { unsafe: true })), chunk: {
      guard: "1", flag: "1", owner: "chunk-reload:manuscript-lazy", attempts: [failure], renderedBuild: null,
    } };
    const retried = copy(cancelled);
    retried.chunk.attempts.push(
      { ...copy(failure), status: "rejected" },
      { ...copy(failure), path: "/assets/after-a.js", chunkId: "manuscript-other", status: "rejected" },
    );
    observed.blocked = { ...oldDocument(manuscript(2, 1, { unsafe: true })), disabled: true, apiRejected: true };
    observed.recovery = {
      dialogs: [{ type: "beforeunload", action: "dismiss", completed: true }],
      previousLazyRequests: 0, previousLazyCaches: [],
      oldRequests: [{ path: "/assets/lazy-a.js", version: "b", status: html ? 200 : 404,
        contentType: html ? "text/html; charset=utf-8" : "text/plain; charset=utf-8" }],
      oldResponses: [{ path: "/assets/lazy-a.js", status: html ? 200 : 404,
        contentType: html ? "text/html; charset=utf-8" : "text/plain; charset=utf-8", fromServiceWorker: true }],
      afterCancel: cancelled, afterRetry: retried,
      beforeLoad: { attempts: [], renderedBuild: null, guard: "1", flag: "1", owner: "chunk-reload:manuscript-lazy" },
      loaded: { guard: null, flag: null, owner: null, renderedBuild: "b", attempts: [
        { path: "/assets/lazy-b.js", chunkId: "manuscript-lazy", status: "loaded", build: "b", importError: null },
      ] },
    };
    observed.restarted = {
      previousContextClosed: true, previousBrowserDisconnected: true, sameTemporaryProfile: true, sameOrigin: true,
      state: { documentBuild: "b", controllerBuild: "boundary-b", waitingBuild: null,
        navigationCount: 1, promptVisible: false, manuscript: manuscript(2, 2, { reopened: true }) },
    };
  }
  return observed;
}
function rejects(name, mutate, reason) {
  const observed = evidence(name);
  mutate(observed);
  assert.throws(() => assertManuscriptEvidence(observed), reason);
}

test("원고 회귀 시나리오는 기존 여섯 동작과 두 stale 청크 복구를 모두 포함한다", () => {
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

test("최초 저장 영수증 누락이나 다른 저장 권위를 OPFS 보존으로 인정하지 않는다", () => {
  for (const name of scenarios) {
    rejects(name, (e) => { e.seed.state.lastReceipt = null; }, /영수증을 생략/u);
    rejects(name, (e) => { e.seed.state.lastReceipt.authority = "memory"; }, /OPFS 저장 권위/u);
    rejects(name, (e) => { e.seed.state.lastReceipt.sequence += 1; }, /영수증/u);
  }
});

test("최신 원고 저장 영수증이 없거나 SQLite 영수증이면 OPFS 전환으로 집계하지 않는다", () => {
  for (const name of ["saved-apply-reopen", "pending-save-apply-reopen", ...recoveryScenarios]) {
    rejects(name, (e) => { delete e.saved.receipt; }, /영수증을 생략/u);
    rejects(name, (e) => { e.saved.receipt.authority = "sqlite-fallback"; }, /OPFS 저장 권위/u);
  }
});

test("stale 청크 복구에는 완료된 native 이탈 경고 취소가 정확히 한 번 필요하다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { delete e.recovery; }, /stale 청크 복구 근거/u);
    rejects(name, (e) => { e.recovery.dialogs = []; }, /정확히 한 번 취소/u);
    rejects(name, (e) => { e.recovery.dialogs.push(copy(e.recovery.dialogs[0])); }, /정확히 한 번 취소/u);
    rejects(name, (e) => { e.recovery.dialogs[0].type = "confirm"; }, /정확히 한 번 취소/u);
    rejects(name, (e) => { e.recovery.dialogs[0].action = "accept"; }, /정확히 한 번 취소/u);
    rejects(name, (e) => { e.recovery.dialogs[0].completed = false; }, /정확히 한 번 취소/u);
  }
});

test("이미 요청했거나 캐시한 lazy 청크를 배포 후 첫 방문 오류로 인정하지 않는다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { e.recovery.previousLazyRequests = 1; }, /미방문/u);
    rejects(name, (e) => { e.recovery.previousLazyCaches = ["toonstudio-sw-boundary-a"]; }, /캐시가 오류/u);
  }
});

test("실제 서버의 A 청크 요청 없이 주입한 import 오류만으로 복구를 승인하지 않는다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { e.recovery.oldRequests = []; }, /실제 서버 요청/u);
    rejects(name, (e) => { e.recovery.oldRequests[0].path = "/assets/lazy-b.js"; });
    rejects(name, (e) => { e.recovery.oldRequests[0].version = "a"; });
    rejects(name, (e) => { e.recovery.oldRequests[0].status = 503; });
    rejects(name, (e) => { e.recovery.oldRequests[0].contentType = "application/javascript"; });
  }
});

test("브라우저의 다른 URL·상태·MIME·SW 미경유 응답은 stale 청크 근거가 아니다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { e.recovery.oldResponses = []; }, /응답 근거/u);
    rejects(name, (e) => { e.recovery.oldResponses[0].path = "/unrelated-resource"; });
    rejects(name, (e) => { e.recovery.oldResponses[0].status = 503; });
    rejects(name, (e) => { e.recovery.oldResponses[0].contentType = "application/javascript"; });
    rejects(name, (e) => { e.recovery.oldResponses[0].fromServiceWorker = false; });
  }
});

test("HTML 200과 일반 404를 서로 바꾼 근거는 해당 오류 시나리오를 검증하지 않는다", () => {
  for (const [name, other] of [[recoveryScenarios[0], recoveryScenarios[1]], [recoveryScenarios[1], recoveryScenarios[0]]]) {
    rejects(name, (e) => { e.recovery.oldResponses = copy(evidence(other).recovery.oldResponses); });
    rejects(name, (e) => { e.recovery.oldRequests = copy(evidence(other).recovery.oldRequests); });
  }
});

test("경고 취소·재시도 뒤 A 문서 이탈이나 미저장 획 손실을 거절한다", () => {
  for (const name of recoveryScenarios) {
    for (const stage of ["afterCancel", "afterRetry"]) {
      rejects(name, (e) => { e.recovery[stage].documentBuild = "b"; }, /A 문서/u);
      rejects(name, (e) => { e.recovery[stage].controllerBuild = "boundary-b"; }, /A 워커/u);
      rejects(name, (e) => { e.recovery[stage].waitingBuild = null; }, /B 워커/u);
      rejects(name, (e) => { e.recovery[stage].navigationCount = 2; }, /새로고침/u);
      rejects(name, (e) => { e.recovery[stage].manuscript.draft = fingerprint(syntheticManuscript(1)); }, /전체 원고 해시/u);
      rejects(name, (e) => { e.recovery[stage].manuscript.durable = durable(2); }, /전체 원고 해시/u);
      rejects(name, (e) => { e.recovery[stage].manuscript.safety.safe = true; }, /저장 완료/u);
    }
  }
});

test("취소 뒤 복구 가드 누락·소유자 변경·실제 첫 import 실패 누락을 거절한다", () => {
  for (const name of recoveryScenarios) {
    for (const stage of ["afterCancel", "afterRetry"]) {
      for (const key of ["guard", "flag", "owner"]) {
        rejects(name, (e) => { e.recovery[stage].chunk[key] = null; });
      }
      rejects(name, (e) => { e.recovery[stage].chunk.owner = "chunk-reload:manuscript-other"; });
      rejects(name, (e) => { e.recovery[stage].chunk.attempts[0].path = "/assets/after-a.js"; });
      rejects(name, (e) => { e.recovery[stage].chunk.attempts[0].chunkId = "manuscript-other"; });
      rejects(name, (e) => { e.recovery[stage].chunk.attempts[0].status = "rejected"; }, /현재 문서를 유지/u);
      rejects(name, (e) => { e.recovery[stage].chunk.attempts[0].importError = null; }, /실제.*import 실패/u);
    }
  }
});

test("같은 청크와 다른 청크의 반복 오류가 모두 확인돼야 reload 차단으로 승인한다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { e.recovery.afterRetry.chunk.attempts.pop(); }, /반복 실패 모두/u);
    rejects(name, (e) => { e.recovery.afterRetry.chunk.attempts[1].status = "pending"; }, /반복 실패 모두/u);
    rejects(name, (e) => { e.recovery.afterRetry.chunk.attempts[2].chunkId = "manuscript-lazy"; }, /반복 실패 모두/u);
    rejects(name, (e) => { e.recovery.afterRetry.chunk.attempts[2].importError = null; }, /실제 import 오류/u);
    rejects(name, (e) => { e.recovery.afterCancel.chunk.attempts.push(copy(e.recovery.afterRetry.chunk.attempts[1])); });
  }
});

test("stale 복구 뒤에도 저장 전 업데이트 UI와 공개 API 차단이 필요하다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { delete e.blocked; }, /차단 근거/u);
    rejects(name, (e) => { e.blocked.disabled = false; }, /적용 버튼/u);
    rejects(name, (e) => { e.blocked.apiRejected = false; }, /공개 적용 API/u);
    rejects(name, (e) => { e.blocked.manuscript.draft = fingerprint(syntheticManuscript(1)); }, /전체 원고 해시/u);
  }
});

test("B 청크 실행 전 근거 누락·부팅만으로 지워진 가드·이미 로드한 모듈을 거절한다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { delete e.recovery.beforeLoad; }, /실행 전 복구 가드/u);
    for (const key of ["guard", "flag", "owner"]) {
      rejects(name, (e) => { e.recovery.beforeLoad[key] = null; });
      rejects(name, (e) => { delete e.recovery.beforeLoad[key]; });
    }
    rejects(name, (e) => { e.recovery.beforeLoad.owner = "chunk-reload:manuscript-other"; });
    rejects(name, (e) => { e.recovery.beforeLoad.attempts = copy(e.recovery.loaded.attempts); }, /아직 lazy 청크/u);
    rejects(name, (e) => { e.recovery.beforeLoad.renderedBuild = "b"; });
  }
});

test("B의 실제 lazy 모듈 실행과 같은 논리 ID의 가드 해제를 함께 확인한다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { e.recovery.loaded.attempts = []; }, /실제 lazy 모듈/u);
    rejects(name, (e) => { e.recovery.loaded.attempts[0].path = "/assets/lazy-a.js"; }, /실제 lazy 모듈/u);
    rejects(name, (e) => { e.recovery.loaded.attempts[0].chunkId = "manuscript-other"; }, /같은 ID/u);
    rejects(name, (e) => { e.recovery.loaded.attempts[0].status = "rejected"; }, /실제 lazy 모듈/u);
    rejects(name, (e) => { e.recovery.loaded.attempts[0].build = "a"; }, /실제 lazy 모듈/u);
    rejects(name, (e) => { e.recovery.loaded.renderedBuild = null; }, /본문에 로드한/u);
    for (const key of ["guard", "flag", "owner"]) {
      rejects(name, (e) => { e.recovery.loaded[key] = "1"; }, /복구 가드를 해제/u);
    }
  }
});

test("원래 브라우저의 새 탭이나 다른 profile·origin을 영속 재시작으로 인정하지 않는다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { delete e.restarted; }, /새 브라우저 프로세스/u);
    for (const key of ["previousContextClosed", "previousBrowserDisconnected", "sameTemporaryProfile", "sameOrigin"]) {
      rejects(name, (e) => { e.restarted[key] = false; });
      rejects(name, (e) => { delete e.restarted[key]; });
    }
    rejects(name, (e) => { e.restarted.state.documentBuild = "a"; });
    rejects(name, (e) => { e.restarted.state.controllerBuild = "boundary-a"; });
    rejects(name, (e) => { e.restarted.state.navigationCount = 2; });
  }
});

test("재시작에서 새로 쓴 원고나 부팅 중 쓰기를 OPFS 재열기로 승인하지 않는다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { e.restarted.state.manuscript.state.lastReceipt = receipt(2); }, /재시딩/u);
    rejects(name, (e) => { e.restarted.state.manuscript.state.bootstrapJournalWrites = 1; });
    rejects(name, (e) => { e.restarted.state.manuscript.state.native.journalWrites = 1; });
  }
});

test("재시작 원고는 최신 메모리 초안과 OPFS 전체 바이트·영수증이 모두 같아야 한다", () => {
  for (const name of recoveryScenarios) {
    rejects(name, (e) => { e.restarted.state.manuscript.draft = null; }, /다시 읽어야/u);
    rejects(name, (e) => { e.restarted.state.manuscript.draft = fingerprint(syntheticManuscript(1)); }, /전체 원고 해시/u);
    rejects(name, (e) => { e.restarted.state.manuscript.durable = null; }, /다시 읽어야/u);
    rejects(name, (e) => { e.restarted.state.manuscript.durable = durable(1); }, /전체 원고 해시/u);
    rejects(name, (e) => { e.restarted.state.manuscript.durable.authority = "memory"; }, /메모리 폴백/u);
    rejects(name, (e) => { e.restarted.state.manuscript.durable.sequence += 1; }, /영수증/u);
    const corrupted = syntheticManuscript(2);
    corrupted.pagesList[1].elements[1].points[5] += 0.125;
    rejects(name, (e) => { e.restarted.state.manuscript.durable = { ...durable(2), ...fingerprint(corrupted) }; }, /전체 원고 해시/u);
  }
});
