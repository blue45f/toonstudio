import { suiteSource } from "./lib/ci-suite-source.mjs";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { sampleFrameTimestamps } from "../e2e/fixtures/creator-handoff-browser-webm.ts";
import { CREATOR_BACKGROUND_ASSET, classifyControlOverlaps, classifyLibraryPassiveCleanup, inspectPinnedPngResponse, inspectSyntheticLibraryRequestInput, paintedControlRect } from "./lib/creator-handoff-browser-evidence.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const owner = "creator-handoff-synthetic-account";
const project = "handoff-motion-browser";
const receipt = "900000000000001";
const documentId = "synthetic-document";
const empty = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
const phase = (at) => ({ at, step: "motion-workflow-boundary", capture: null });
const scope = { path: "/api/me/merge", method: "POST", hasQuery: false, documentPath: "/studio/generate", documentProjectId: project };
const originalInput = (requestId) => ({ ...scope, requestId, fixtureActive: true, boundaryAccountId: owner, mainFrame: true, originMatches: true,
  documentOriginMatches: true, headers: { "content-type": "application/json" }, bodyText: JSON.stringify(empty), bodyByteLength: Buffer.byteLength(JSON.stringify(empty)) });
const cleanupStack = `Error: 서재 요청 AbortSignal 관찰
    at AbortSignal.observeAbort (<anonymous>:16:105)
    at AbortSignal.abortAttempt (http://127.0.0.1:5323/src/domains/auth/components/store-sync.tsx:48:23)
    at http://127.0.0.1:5323/src/domains/auth/components/store-sync.tsx:281:15
    at commitHookEffectListUnmount (http://127.0.0.1:5323/react.js:6675:149)
    at commitHookPassiveUnmountEffects (http://127.0.0.1:5323/react.js:6688:55)
    at disconnectPassiveEffect (http://127.0.0.1:5323/react.js:8301:6)`;

function eligibleEvidence() {
  const snapshot = { graph: { id: "saved-graph" }, jobs: [{ id: "declined", state: "rejected" }, { id: "accepted", providerId: receipt, state: "queued" }], references: [{ jobId: "accepted" }] };
  return {
    workflowBoundary: { mode: "synthetic-account-empty-library-and-one-motion-receipt", accountId: owner, realAuthentication: false, providerCalled: false,
      realCharge: false, libraryErrors: [], receiptErrors: [], requests: [{ syntheticReceipt: true }],
      libraryRouteAttempts: [10, 11].map((requestId) => ({ requestId, enteredAt: 130, stage: "request-validated" })),
      libraryResponses: [10, 11].map((requestId) => ({ ...scope, requestId, documentId, accountId: owner, noRealAuthHeaders: true, empty: true, serverCalled: false, body: structuredClone(empty) })) },
    requestLedger: [
      { ...scope, id: 10, started: phase(110), finished: { ...phase(132), failed: true, error: "net::ERR_ABORTED", closingContext: false } },
      { ...scope, id: 11, started: phase(129), response: { ...phase(219), status: 200 }, finished: { ...phase(220), failed: false, error: null, closingContext: false } },
    ].map((entry) => ({ ...entry, libraryInput: inspectSyntheticLibraryRequestInput(originalInput(entry.id)) })),
    failedRequests: [{ ...scope, requestId: 10, error: "net::ERR_ABORTED", expected: null, ...phase(132) }],
    libraryBrowserObservation: { documentId, lifecycle: [], requests: [
      { ...scope, documentId, inputKind: "string-with-data-init", id: 1, started: { at: 1, visibility: "visible" }, abort: { at: 9, name: "AbortError", visibility: "visible", stack: cleanupStack } },
      { ...scope, documentId, inputKind: "string-with-data-init", id: 2, started: { at: 9, visibility: "visible" } },
    ] },
    libraryFinalState: { documentId, documentPath: scope.documentPath, documentProjectId: project, sessionOwnerId: owner, libraryOwnerId: owner,
      libraryMergeOwnerId: null, authTokenPresent: false, collectionOutboxCount: 0, sliceCounts: Object.fromEntries(Object.keys(empty).map((key) => [key, 0])) },
    motionLedgerObservation: { source: "actual-repository-after-queued-ui", expectedReceipt: receipt, queuedUiObserved: true,
      reads: [0, 1, 2].map((index) => ({ stage: `after-queued-ui-${index + 1}`, startedAfterMs: 100 + index * 110, finishedAfterMs: 105 + index * 110, snapshot: structuredClone(snapshot) })) },
    checks: [{ name: "motion-workflow-boundary", passed: true, details: { sourceAccount: owner, dirtyGraphHttpRequests: 0, syntheticMotionHttpRequests: 1, accepted: structuredClone(snapshot) } }],
    fixtureDrain: { finishedAt: 1000, pendingIds: [] }, lifecycle: [{ event: "main-navigation", at: 0 }, { event: "context-close", expected: true, at: 1001 }],
  };
}

test("서로 다른 이벤트 전달 지연에서도 유일한 취소와 완료 재요청만 분류하며 원시는 보존한다", () => {
  const result = eligibleEvidence(); const before = structuredClone(result);
  const classified = classifyLibraryPassiveCleanup(result);
  assert.equal(classified.matched, true); assert.equal(classified.requestId, 10); assert.equal(classified.replayRequestId, 11);
  assert.equal(classified.kind, "synthetic-library-react-passive-effect-cleanup");
  assert.ok(classified.conditions.every((condition) => condition.passed)); assert.deepEqual(result, before);
  result.requestLedger[0].started.at = 26; result.requestLedger[0].finished.at = 27;
  result.requestLedger[1].started.at = 26; result.requestLedger[1].response.at = 125; result.requestLedger[1].finished.at = 125;
  result.failedRequests[0].at = 27;
  assert.equal(classifyLibraryPassiveCleanup(result).matched, true, "두 Node 시작 이벤트가 같은 밀리초여도 고유 ID와 순서를 보존합니다.");
});

test("route 진입 전 취소도 두 요청의 원본 입력과 둘째 fixture 완료를 모두 확인한다", () => {
  const result = eligibleEvidence();
  result.workflowBoundary.libraryResponses.shift(); result.workflowBoundary.libraryRouteAttempts.shift();
  const classified = classifyLibraryPassiveCleanup(result);
  assert.equal(classified.matched, true); assert.equal(classified.requestId, 10);
  assert.equal(classified.cancelledRouteObservation, "handler-not-observed-before-cancellation");
  assert.equal(classified.cancelledInputEvidence, "original-playwright-request-event");
  delete result.requestLedger[0].libraryInput;
  assert.equal(classifyLibraryPassiveCleanup(result).matched, false, "첫 요청의 실제 입력이 없으면 후속 성공으로 면제하지 않습니다.");
});

test("원래 request 입력 검증은 비어 있지 않은 본문과 인증 헤더 값을 보고서에 복사하지 않는다", () => {
  const input = originalInput(10); input.bodyText = JSON.stringify({ ...empty, reads: { privateStory: true } });
  input.headers.authorization = "synthetic-sensitive-marker";
  const evidence = inspectSyntheticLibraryRequestInput(input);
  assert.equal(evidence.validated, false); assert.equal(evidence.body, null); assert.equal(evidence.noRealAuthHeaders, false);
  assert.ok(!JSON.stringify(evidence).includes("privateStory")); assert.ok(!JSON.stringify(evidence).includes("synthetic-sensitive-marker"));
  for (const change of [
    (value) => { value.fixtureActive = false; }, (value) => { value.mainFrame = false; }, (value) => { value.originMatches = false; },
    (value) => { value.documentOriginMatches = false; }, (value) => { value.documentProjectId = "another-project"; },
    (value) => { value.bodyByteLength = 2049; }, (value) => { value.bodyText = "not-json"; },
    (value) => { value.headers["content-type"] = "text/plain"; }, (value) => { value.headers["x-user-id"] = "another-account"; },
  ]) { const invalid = originalInput(10); change(invalid); assert.equal(inspectSyntheticLibraryRequestInput(invalid).validated, false); }
});

const counterexamples = [
  ["실제 인증", (r) => { r.workflowBoundary.realAuthentication = true; }],
  ["외부 제공자 호출", (r) => { r.workflowBoundary.providerCalled = true; }],
  ["합성 계정 범위 이탈", (r) => { r.workflowBoundary.accountId = "another-account"; }],
  ["fixture 검증 오류", (r) => { r.workflowBoundary.libraryErrors.push("invalid"); }],
  ["원래 request 입력 누락", (r) => { delete r.requestLedger[0].libraryInput; }],
  ["원래 request 입력 ID 불일치", (r) => { r.requestLedger[0].libraryInput.requestId = 11; }],
  ["원래 request 비어 있지 않은 입력", (r) => { r.requestLedger[0].libraryInput.body.reads.story = true; }],
  ["원래 request 인증 경계 이탈", (r) => { r.requestLedger[0].libraryInput.noRealAuthHeaders = false; }],
  ["첫 route 진입 후 검증 미완료", (r) => { r.workflowBoundary.libraryResponses.shift(); r.workflowBoundary.libraryRouteAttempts[0].stage = "entered"; }],
  ["첫 응답 검증만 있고 route 진입 없음", (r) => { r.workflowBoundary.libraryRouteAttempts.shift(); }],
  ["둘째 route 미도달", (r) => { r.workflowBoundary.libraryResponses.pop(); r.workflowBoundary.libraryRouteAttempts.pop(); }],
  ["둘째 route 검증 미완료", (r) => { r.workflowBoundary.libraryRouteAttempts[1].stage = "entered"; }],
  ["본문 값 존재", (r) => { r.workflowBoundary.libraryResponses[0].body.reads.story = true; }],
  ["본문 필드 추가", (r) => { r.workflowBoundary.libraryResponses[0].body.extra = {}; }],
  ["실제 인증 헤더", (r) => { r.workflowBoundary.libraryResponses[0].noRealAuthHeaders = false; }],
  ["검증한 응답 ID 불일치", (r) => { r.workflowBoundary.libraryResponses[0].requestId = 12; }],
  ["다른 문서의 fixture", (r) => { r.workflowBoundary.libraryResponses[0].documentId = "other-document"; }],
  ["원시 실패 ID 불일치", (r) => { r.failedRequests[0].requestId = 12; }],
  ["동일 ID 원시 실패 중복", (r) => { r.failedRequests.push(structuredClone(r.failedRequests[0])); }],
  ["Node 요청 추가", (r) => { r.requestLedger.push({ ...r.requestLedger[1], id: 12 }); }],
  ["브라우저 요청 추가", (r) => { r.libraryBrowserObservation.requests.push({ ...r.libraryBrowserObservation.requests[1], id: 3 }); }],
  ["쿼리 포함", (r) => { r.requestLedger[0].hasQuery = true; }],
  ["다른 HTTP 메서드", (r) => { r.requestLedger[0].method = "GET"; }],
  ["다른 작품 요청", (r) => { r.requestLedger[0].documentProjectId = "other-project"; }],
  ["캡처 중 취소", (r) => { r.requestLedger[0].finished.capture = { state: "motion", operation: "axe" }; }],
  ["cleanup 종료 중 취소", (r) => { r.requestLedger[0].finished.closingContext = true; }],
  ["다른 네트워크 실패", (r) => { r.failedRequests[0].error = "net::ERR_FAILED"; }],
  ["이미 받은 응답 취소", (r) => { r.requestLedger[0].response = { ...phase(115), status: 200 }; }],
  ["재요청 HTTP 오류", (r) => { r.requestLedger[1].response.status = 500; }],
  ["재요청 미완료", (r) => { delete r.requestLedger[1].finished; }],
  ["재요청 실패", (r) => { r.requestLedger[1].finished.failed = true; }],
  ["재요청 이전 Node 응답 시각", (r) => { r.requestLedger[1].response.at = 1; }],
  ["다른 원래 fetch 입력", (r) => { r.libraryBrowserObservation.requests[0].inputKind = "request"; }],
  ["다른 문서의 AbortSignal", (r) => { r.libraryBrowserObservation.requests[0].documentId = "other-document"; }],
  ["다른 작품의 AbortSignal", (r) => { r.libraryBrowserObservation.requests[0].documentProjectId = "other-project"; }],
  ["다른 취소 타입", (r) => { r.libraryBrowserObservation.requests[0].abort.name = "TimeoutError"; }],
  ["StoreSync 정리 호출 근거 없음", (r) => { r.libraryBrowserObservation.requests[0].abort.stack = "at disconnectPassiveEffect (react.js:1:1)"; }],
  ["React passive 정리 근거 없음", (r) => { r.libraryBrowserObservation.requests[0].abort.stack = cleanupStack.replace("commitHookPassiveUnmountEffects", "timeoutHandler"); }],
  ["두 번째 AbortSignal", (r) => { r.libraryBrowserObservation.requests[1].abort = { ...r.libraryBrowserObservation.requests[0].abort }; }],
  ["15초 타임아웃", (r) => { r.libraryBrowserObservation.requests[0].abort.at = 15001; r.libraryBrowserObservation.requests[1].started.at = 15001; }],
  ["즉시 재시작 아닌 재시도", (r) => { r.libraryBrowserObservation.requests[1].started.at = 1009; }],
  ["취소 전 두 번째 fetch", (r) => { r.libraryBrowserObservation.requests[1].started.at = 2; }],
  ["문서 종료 관측", (r) => { r.libraryBrowserObservation.lifecycle.push({ event: "pagehide", at: 9 }); }],
  ["Node 문서 이동 관측", (r) => { r.lifecycle.push({ event: "main-navigation", at: 130 }); }],
  ["관측 중단", (r) => { r.libraryObservationError = "page closed"; }],
  ["잘못된 최종 소유자", (r) => { r.libraryFinalState.libraryOwnerId = "other-account"; }],
  ["병합 중 상태 잔류", (r) => { r.libraryFinalState.libraryMergeOwnerId = owner; }],
  ["다른 최종 세션", (r) => { r.libraryFinalState.sessionOwnerId = "other-account"; }],
  ["최종 인증 토큰 존재", (r) => { r.libraryFinalState.authTokenPresent = true; }],
  ["최종 outbox 잔류", (r) => { r.libraryFinalState.collectionOutboxCount = 1; }],
  ["최종 서재 비어 있지 않음", (r) => { r.libraryFinalState.sliceCounts.collections = 1; }],
  ["최종 slice 누락", (r) => { delete r.libraryFinalState.sliceCounts.ratings; }],
  ["접수 UI 미확인", (r) => { r.motionLedgerObservation.queuedUiObserved = false; }],
  ["세 번 읽기 미달", (r) => { r.motionLedgerObservation.reads.pop(); }],
  ["두 번째 조회 원장 유실", (r) => { r.motionLedgerObservation.reads[1].snapshot.jobs.pop(); }],
  ["조회 시간 중첩", (r) => { r.motionLedgerObservation.reads[1].startedAfterMs = 104; }],
  ["원장 조회 오류", (r) => { r.motionLedgerObservation.reads[1].error = "read failed"; }],
  ["기능 검증 실패", (r) => { r.checks[0].passed = false; }],
  ["dirty graph 전송 발생", (r) => { r.checks[0].details.dirtyGraphHttpRequests = 1; }],
  ["두 번의 접수 응답", (r) => { r.workflowBoundary.requests.push({ syntheticReceipt: true }); }],
  ["미완료 fixture 요청", (r) => { r.fixtureDrain.pendingIds.push(12); }],
  ["응답 종료 timeout", (r) => { r.fixtureDrain.error = "drain failed"; }],
];
for (const [name, change] of counterexamples) test(`근거 불충분을 면제하지 않는다: ${name}`, () => {
  const result = eligibleEvidence(); change(result); const before = structuredClone(result);
  const classified = classifyLibraryPassiveCleanup(result);
  assert.equal(classified.matched, false); assert.equal(classified.requestId, undefined); assert.deepEqual(result, before);
});

const box = (left, top, right, bottom, clippingAncestors = []) => ({ left, top, right, bottom, width: right - left, height: bottom - top, clippingAncestors });
const clip = (clientBox, appliedX = true, appliedY = true) => ({ clientBox, appliedX, appliedY });
const pair = [{ first: "목록 행", second: "뒤 summary", firstIndex: 0, secondIndex: 1, width: 100, height: 21 }];
test("스크롤 client box 뒤의 raw 겹침과 그려진 겹침을 구분하되 원래 터치 크기를 보존한다", () => {
  const targets = [box(0, 470, 100, 514, [clip(box(0, 0, 100, 480))]), box(0, 493, 100, 537)];
  const result = classifyControlOverlaps(targets, pair);
  assert.equal(result.overlaps.length, 0); assert.equal(result.scrollClippedOverlaps.length, 1);
  assert.equal(result.touchTargets[0].height, 44); assert.equal(result.touchTargets[0].paintedRect.height, 10);
  assert.equal(result.scrollClippedOverlaps[0].height, 21); assert.equal(result.scrollClippedOverlaps[0].paintedOverlap.height, 0);
});
test("스크롤 상자 안에 실제로 남은 겹침은 실패 후보로 유지한다", () => {
  const result = classifyControlOverlaps([box(0, 470, 100, 514, [clip(box(0, 0, 100, 510))]), box(0, 493, 100, 537)], pair);
  assert.equal(result.overlaps.length, 1); assert.equal(result.overlaps[0].paintedOverlap.height, 17);
});
test("viewport 밖의 컨트롤과 containing block을 입증 못한 클립은 raw 범위를 유지한다", () => {
  const viewport = clip(box(0, 0, 375, 812), false, false);
  const unproven = clip(box(0, 900, 100, 980), false, false);
  const one = box(0, 970, 100, 1014, [viewport, unproven]);
  assert.deepEqual(paintedControlRect(one), { left: 0, top: 970, right: 100, bottom: 1014, width: 100, height: 44 });
  assert.equal(classifyControlOverlaps([one, box(0, 993, 100, 1037)], pair).overlaps.length, 1);
});
test("축별·중첩 overflow 교집합과 완전히 잘린 행을 보존한다", () => {
  const one = box(-10, 90, 120, 160, [clip(box(0, 0, 100, 200), true, false), clip(box(-100, 100, 200, 150), false, true)]);
  assert.deepEqual(paintedControlRect(one), { left: 0, top: 100, right: 100, bottom: 150, width: 100, height: 50 });
  const outside = box(0, 170, 100, 214, [clip(box(0, 0, 100, 150))]);
  assert.equal(paintedControlRect(outside).height, 0);
  assert.equal(classifyControlOverlaps([outside, box(0, 180, 100, 224)], pair).overlaps.length, 0);
});

test("실제 수집 함수는 개별 scale·rotate·motion path의 클립 적용을 보류한다", () => {
  const source = readFileSync(new URL("./creator-handoff-browser.mjs", import.meta.url), "utf8");
  const body = source.slice(source.indexOf("    const bounds = (box) =>"), source.indexOf("    const seen = new Set();"));
  const baseStyle = { overflowX: "visible", overflowY: "visible", perspective: "none", transform: "none", zoom: "1", position: "static",
    scale: "none", rotate: "none", translate: "none", offsetPath: "none", overflowClipMargin: "0px" };
  const ancestor = { parentElement: null, style: { ...baseStyle, overflowX: "auto", overflowY: "auto" }, tagName: "OL", id: "", className: "scroll",
    getBoundingClientRect: () => box(0, 0, 200, 200), clientLeft: 0, clientTop: 0, clientWidth: 100, clientHeight: 100, scrollLeft: 0, scrollTop: 0, scrollWidth: 100, scrollHeight: 200 };
  const target = { parentElement: ancestor, style: baseStyle };
  const collect = () => vm.runInNewContext(`(() => { ${body}\nreturn clippingAncestors(target); })()`, { target, document: {}, getComputedStyle: (node) => node.style });
  assert.equal(collect()[0].appliedX, true);
  for (const [property, value] of [["scale", "2"], ["rotate", "15deg"], ["offsetPath", "path('M0 0 L10 10')"]]) {
    ancestor.style = { ...baseStyle, overflowX: "auto", overflowY: "auto", [property]: value };
    const clips = collect(); assert.equal(clips[0].appliedX, false); assert.equal(clips[0].appliedY, false);
    assert.equal(clips[0].reason, "transform-or-zoom-geometry-unproven");
    assert.equal(classifyControlOverlaps([box(130, 130, 180, 180, clips), box(150, 150, 200, 200)], pair).overlaps.length, 1);
  }
});

test("고정 PNG 검증은 HTML fallback 200·다른 바이트·크기·Content-Type을 거부한다", () => {
  const bytes = Buffer.alloc(24); Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.writeUInt32BE(13, 8); bytes.write("IHDR", 12, "ascii"); bytes.writeUInt32BE(1152, 16); bytes.writeUInt32BE(2048, 20);
  const expected = { byteLength: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), width: 1152, height: 2048 };
  const response = { status: 200, contentType: "image/png" };
  assert.equal(inspectPinnedPngResponse(bytes, response, expected).passed, true);
  assert.equal(inspectPinnedPngResponse(Buffer.from("<!doctype html><html>fallback</html>"), { status: 200, contentType: "text/html" }, expected).passed, false);
  assert.equal(inspectPinnedPngResponse(bytes, { ...response, status: 404 }, expected).passed, false);
  assert.equal(inspectPinnedPngResponse(bytes, { ...response, contentType: "text/html" }, expected).passed, false);
  for (const field of ["width", "height", "byteLength"]) assert.equal(inspectPinnedPngResponse(bytes, response, { ...expected, [field]: 1 }).passed, false);
  const changed = Buffer.from(bytes); changed[changed.length - 1] ^= 1;
  assert.equal(inspectPinnedPngResponse(changed, response, expected).passed, false);
});

test("실제 CI sparse pattern은 필수 배경 PNG 한 개를 포함하고 형제 대형 자산은 제외한다", () => {
  const workflow = suiteSource("creator-handoff");
  const block = workflow.match(/ {10}sparse-checkout: \|\r?\n((?: {12}.*\r?\n)+)/u)?.[1]; assert.ok(block);
  const patterns = block.split(/\r?\n/u).filter(Boolean).map((line) => line.slice(12)).join("\n") + "\n";
  const asset = "apps/web/public" + CREATOR_BACKGROUND_ASSET.path;
  const propsManifest = "apps/web/public/assets/3d/toonstudio-props/reviewed-v1/manifest.json";
  const included = [asset, propsManifest, "apps/web/src/keep.ts", "apps/web/public/brand/keep.webp", "package.json"];
  const excluded = [asset.replace("background.png", "sibling.png"), asset.replace("jungle-temple", "another-scene"),
    "apps/web/public/assets/studio/other/large.bin", "apps/web/public/assets/3d/large.glb",
    propsManifest.replace("manifest.json", "sibling.glb"), propsManifest.replace("manifest.json", "sibling.json"),
    "apps/web/public/models/large.vrm",
    "artifacts/report.json", "docs/report.md", "tests/benchmarks/results/result.json"];
  const folder = mkdtempSync(join(tmpdir(), "creator-sparse-checkout-"));
  // 푸시 훅이 넘긴 작업 트리와 인덱스가 임시 저장소에 섞이지 않도록 한다.
  const isolated = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull,
  };
  const git = (args, input) => execFileSync("git", args, { cwd: folder, env: isolated, input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  try {
    git(["init", "--quiet"]);
    for (const file of [...included, ...excluded]) { const target = join(folder, file); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, "local fixture\n"); }
    git(["add", "."]); git(["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "로컬 sparse 계약 검증"]);
    git(["sparse-checkout", "set", "--no-cone", "--stdin"], patterns);
    for (const file of included) assert.equal(existsSync(join(folder, file)), true, `포함할 파일: ${file}`);
    for (const file of excluded) assert.equal(existsSync(join(folder, file)), false, `제외할 파일: ${file}`);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("관측 wrapper는 원래 fetch의 this·인자·Promise·throw를 보존하고 getter를 먼저 읽지 않는다", async () => {
  const source = readFileSync(new URL("./creator-handoff-browser.mjs", import.meta.url), "utf8");
  const body = source.slice(source.indexOf("function installObservation() {"), source.indexOf("/** axe가"));
  const calls = []; let outcome = Promise.resolve("native"); let thrown;
  const nativeFetch = function (...args) { calls.push({ receiver: this, args }); if (thrown) throw thrown; return outcome; };
  const window = { fetch: nativeFetch, Worker: class {}, addEventListener() {} };
  const document = { readyState: "complete", visibilityState: "visible", addEventListener() {} };
  vm.runInNewContext(`${body}\ninstallObservation();`, { window, document, location: new URL("http://127.0.0.1:5323/studio/generate?projectId=handoff-motion-browser"),
    URL, Object, AbortSignal, crypto: webcrypto, Date, Error });
  const receiver = { id: "receiver" }; const controller = new AbortController(); const init = { method: "POST", signal: controller.signal };
  const returned = Reflect.apply(window.fetch, receiver, ["/api/me/merge", init]);
  assert.equal(returned, outcome); assert.equal(calls[0].receiver, receiver); assert.equal(calls[0].args[1], init);
  controller.abort(); assert.equal(window.creatorHandoffObservation.library().requests[0].abort.name, "AbortError");
  let getterReads = 0; const unusual = { get method() { getterReads += 1; return "POST"; } };
  assert.equal(window.fetch("/api/me/merge", unusual), outcome); assert.equal(getterReads, 0);
  const input = { toString() { throw new Error("호출하면 안 됨"); } };
  assert.equal(window.fetch(input, init), outcome); assert.equal(calls.at(-1).args[0], input);
  const invalidSignal = { get aborted() { throw new Error("관측기가 읽으면 안 됨"); } };
  assert.equal(window.fetch("/api/me/merge", { method: "POST", signal: invalidSignal }), outcome);
  const rejected = new Error("native rejection"); outcome = Promise.reject(rejected);
  assert.equal(window.fetch("/api/me/merge", { method: "POST", signal: null }), outcome); await assert.rejects(outcome, (error) => error === rejected);
  thrown = new Error("native synchronous throw");
  assert.throws(() => window.fetch("/other", init), (error) => error === thrown);
});


test("마스크 판독은 변경 시각에 시작한 프레임을 고르고 직전 표시 프레임을 사용하지 않는다", () => {
  const encodedTimestamps = [0, 500000, 1000000, 1500000, 1750000, 1916667];
  assert.deepEqual(sampleFrameTimestamps(encodedTimestamps, [0.25, 1, 1.51, 1.76, 1.93], 2),
    [0, 1000000, 1500000, 1750000, 1916667]);
  assert.deepEqual(sampleFrameTimestamps(encodedTimestamps, [1.749999, 1.75], 2), [1500000, 1750000]);
});

test("마스크 판독은 시각이 중복되거나 역순인 프레임과 영상 밖의 요청을 거부한다", () => {
  for (const timestamps of [[], [1, 1000000], [0, 1000000, 1000000], [0, 1000000, 999999]]) {
    assert.throws(() => sampleFrameTimestamps(timestamps, [1], 2), /프레임 시각 순서/);
  }
  for (const time of [-0.1, 2, NaN]) {
    assert.throws(() => sampleFrameTimestamps([0, 1000000], [time], 2), /영상 밖/);
  }
});
