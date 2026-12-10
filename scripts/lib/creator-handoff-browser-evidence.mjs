import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";

export const CREATOR_BACKGROUND_ASSET = {
  path: "/assets/studio/generated-backgrounds/gpt25-v1/action/gpt25-bg-action-jungle-temple-vertical-depth/background.png",
  byteLength: 4818318, width: 1152, height: 2048, sha256: "cf1224b6f69156d211df464599a2d207bf040b20959e5710930b83937ed44394",
};

/** Vite의 HTML fallback 200을 이미지 성공으로 취급하지 않고 고정 원본의 HTTP 바이트를 확인한다. */
export function inspectPinnedPngResponse(bytes, response, expected = CREATOR_BACKGROUND_ASSET) {
  const png = bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    && bytes.readUInt32BE(8) === 13 && bytes.toString("ascii", 12, 16) === "IHDR";
  const evidence = { status: response.status, contentType: response.contentType, pngHeader: png, byteLength: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"), width: png ? bytes.readUInt32BE(16) : null, height: png ? bytes.readUInt32BE(20) : null };
  evidence.passed = evidence.status === 200 && /^image\/png(?:\s*;|$)/iu.test(evidence.contentType)
    && evidence.pngHeader && evidence.byteLength === expected.byteLength && evidence.sha256 === expected.sha256
    && evidence.width === expected.width && evidence.height === expected.height;
  return evidence;
}

const OWNER = "creator-handoff-synthetic-account";
const PROJECT = "handoff-motion-browser";
const RECEIPT = "900000000000001";
const LIBRARY_KEYS = ["ratings", "reads", "subscriptions", "reviews", "likedReviews", "collections"];
const isLibraryPath = (path) => path === "/api/me" || path === "/api/me/merge";
const isInitialMotion = (phase) => phase?.step === "motion-workflow-boundary" && phase.capture === null && Number.isFinite(phase.at);
const emptyLibrary = (body) => body !== null && typeof body === "object" && !Array.isArray(body)
  && Object.keys(body).length === LIBRARY_KEYS.length && LIBRARY_KEYS.every((key) => key === "collections"
    ? Array.isArray(body[key]) && body[key].length === 0
    : body[key] !== null && typeof body[key] === "object" && !Array.isArray(body[key]) && Object.keys(body[key]).length === 0);

/** route 콜백보다 먼저 끝난 요청도 원래 request 이벤트의 입력으로 검증한다. 비어 있지 않은 본문·헤더 값은 기록하지 않는다. */
export function inspectSyntheticLibraryRequestInput(input) {
  let body; try { body = JSON.parse(input.bodyText); } catch { body = null; }
  const noRealAuthHeaders = !input.headers?.authorization && !input.headers?.["x-user-id"];
  const contentTypeIsJson = /^application\/json(?:\s*;|$)/iu.test(input.headers?.["content-type"] ?? "");
  const bodyHasExactEmptyFields = emptyLibrary(body);
  const evidence = { source: "playwright-request-event", requestId: input.requestId, fixtureActive: input.fixtureActive === true,
    boundaryAccountId: input.boundaryAccountId, mainFrame: input.mainFrame === true, originMatches: input.originMatches === true,
    documentOriginMatches: input.documentOriginMatches === true, path: input.path, method: input.method, hasQuery: input.hasQuery,
    documentPath: input.documentPath, documentProjectId: input.documentProjectId, noRealAuthHeaders, contentTypeIsJson,
    bodyByteLength: input.bodyByteLength, bodyHasExactEmptyFields, body: bodyHasExactEmptyFields ? body : null };
  evidence.validated = Number.isInteger(evidence.requestId) && evidence.fixtureActive && evidence.boundaryAccountId === OWNER && evidence.mainFrame
    && evidence.originMatches && evidence.documentOriginMatches && evidence.path === "/api/me/merge" && evidence.method === "POST"
    && evidence.hasQuery === false && evidence.documentPath === "/studio/generate" && evidence.documentProjectId === PROJECT
    && evidence.noRealAuthHeaders && evidence.contentTypeIsJson && Number.isInteger(evidence.bodyByteLength)
    && evidence.bodyByteLength > 0 && evidence.bodyByteLength <= 2048 && evidence.bodyHasExactEmptyFields;
  return evidence;
}

/** 원시 실패를 수정하지 않고, 동일 문서의 유일한 취소·완료 재요청 쌍만 근거로 분류한다. */
export function classifyLibraryPassiveCleanup(result) {
  const conditions = [];
  const requireEvidence = (name, passed) => { conditions.push({ name, passed: passed === true }); return passed === true; };
  const classification = { kind: "synthetic-library-react-passive-effect-cleanup", matched: false, conditions,
    browserNodeCorrelation: "same-document-unique-ordered-pair",
    limits: ["브라우저와 Node는 공유 요청 ID 없이 동일 문서의 정확히 두 요청을 순서로 대응합니다.", "이 스택만으로 StrictMode와 Suspense/Offscreen을 구별하지 않습니다."] };
  const boundary = result?.workflowBoundary;
  const browser = result?.libraryBrowserObservation;
  const records = result?.requestLedger?.filter((entry) => isLibraryPath(entry.path)) ?? [];
  const failures = result?.failedRequests?.filter((entry) => isLibraryPath(entry.path)) ?? [];
  const responses = boundary?.libraryResponses ?? [];
  const attempts = boundary?.libraryRouteAttempts ?? [];
  const native = browser?.requests ?? [];
  requireEvidence("합성 계정과 외부 호출 없는 서재 fixture", boundary?.mode === "synthetic-account-empty-library-and-one-motion-receipt"
    && boundary.accountId === OWNER && boundary.realAuthentication === false && boundary.providerCalled === false && boundary.realCharge === false
    && Array.isArray(boundary.libraryErrors) && boundary.libraryErrors.length === 0);
  if (!requireEvidence("Node와 브라우저에 정확히 두 요청과 원시 실패 한 건", records.length === 2 && native.length === 2 && failures.length === 1)) return classification;
  const [cancelled, replay] = records;
  const [nativeCancelled, nativeReplay] = native;
  const failure = failures[0];
  requireEvidence("Node requestId로 원시 실패를 정확히 연결", Number.isInteger(cancelled.id) && Number.isInteger(replay.id) && cancelled.id < replay.id
    && failure.requestId === cancelled.id && result.failedRequests.filter((entry) => entry.requestId === cancelled.id).length === 1
    && result.requestLedger.filter((entry) => entry.id === cancelled.id || entry.id === replay.id).length === 2);
  requireEvidence("동일 합성 작품의 초기 병합 경로", records.every((entry) => entry.path === "/api/me/merge" && entry.method === "POST" && entry.hasQuery === false
    && entry.documentPath === "/studio/generate" && entry.documentProjectId === PROJECT && isInitialMotion(entry.started) && isInitialMotion(entry.finished))
    && failure.path === cancelled.path && failure.method === cancelled.method && failure.documentPath === cancelled.documentPath && isInitialMotion(failure));
  requireEvidence("실패 한 건은 종료 중이 아닌 응답 전 취소", failure.error === "net::ERR_ABORTED" && failure.expected === null
    && cancelled.finished?.failed === true && cancelled.finished.error === failure.error && cancelled.finished.closingContext === false && !cancelled.response);
  requireEvidence("재요청의 200 응답과 requestfinished", replay.response?.status === 200 && isInitialMotion(replay.response)
    && replay.finished?.failed === false && replay.finished.error === null && replay.finished.closingContext === false);
  requireEvidence("Node 이벤트의 유일한 시작·완료 순서", cancelled.started?.at <= replay.started?.at && cancelled.started.at <= cancelled.finished?.at
    && replay.started.at <= replay.response?.at && replay.response.at <= replay.finished?.at && cancelled.finished.at <= replay.finished.at);
  requireEvidence("두 요청의 원래 입력을 request 이벤트에서 검증", records.every((record) => {
    const entry = record.libraryInput;
    return entry?.source === "playwright-request-event" && entry.validated === true && entry.requestId === record.id && entry.fixtureActive === true
      && entry.boundaryAccountId === OWNER && entry.mainFrame === true && entry.originMatches === true && entry.documentOriginMatches === true
      && entry.path === record.path && entry.method === record.method && entry.hasQuery === false && entry.documentPath === record.documentPath
      && entry.documentProjectId === PROJECT && entry.noRealAuthHeaders === true && entry.contentTypeIsJson === true
      && Number.isInteger(entry.bodyByteLength) && entry.bodyByteLength > 0 && entry.bodyByteLength <= 2048
      && entry.bodyHasExactEmptyFields === true && emptyLibrary(entry.body);
  }));
  const cancelledResponses = responses.filter((entry) => entry.requestId === cancelled.id);
  const replayResponses = responses.filter((entry) => entry.requestId === replay.id);
  const cancelledAttempts = attempts.filter((entry) => entry.requestId === cancelled.id);
  const replayAttempts = attempts.filter((entry) => entry.requestId === replay.id);
  const cancelledRouteNotObserved = cancelledResponses.length === 0 && cancelledAttempts.length === 0;
  const routeValidated = (entry) => entry?.stage === "request-validated" && !entry.error;
  requireEvidence("첫 route 미도달 또는 검증 완료와 둘째 route의 필수 검증", Array.isArray(boundary?.libraryRouteAttempts)
    && replayResponses.length === 1 && replayAttempts.length === 1 && routeValidated(replayAttempts[0])
    && (cancelledRouteNotObserved || cancelledResponses.length === 1 && cancelledAttempts.length === 1 && routeValidated(cancelledAttempts[0]))
    && responses.length === (cancelledRouteNotObserved ? 1 : 2) && attempts.length === responses.length);
  requireEvidence("도달한 route의 실제 세션과 빈 본문 검증", responses.length >= 1 && responses.every((entry) => {
    const matches = records.filter((record) => record.id === entry.requestId);
    const record = matches[0];
    return matches.length === 1 && entry.path === record.path && entry.method === record.method && entry.hasQuery === false
      && entry.documentPath === record.documentPath && entry.documentProjectId === PROJECT && entry.accountId === OWNER
      && entry.noRealAuthHeaders === true && entry.empty === true && entry.serverCalled === false && emptyLibrary(entry.body)
      && typeof browser?.documentId === "string" && entry.documentId === browser.documentId && isDeepStrictEqual(entry.body, record.libraryInput?.body);
  }));
  requireEvidence("같은 문서의 원래 fetch 두 건을 순서로 연결", nativeCancelled.id === 1 && nativeReplay.id === 2
    && native.every((entry) => entry.path === cancelled.path && entry.method === "POST" && entry.hasQuery === false
      && entry.documentPath === "/studio/generate" && entry.documentProjectId === PROJECT && entry.documentId === browser.documentId
      && entry.inputKind === "string-with-data-init" && entry.started?.visibility === "visible"));
  const abort = nativeCancelled.abort;
  const stack = typeof abort?.stack === "string" ? abort.stack : "";
  const stackLines = stack.split("\n");
  const source = /\/src\/domains\/auth\/components\/store-sync\.tsx:\d+:\d+/u;
  const attempt = stackLines.findIndex((line) => /at AbortSignal\.abortAttempt /u.test(line) && source.test(line));
  const cleanup = stackLines.findIndex((line, index) => index > attempt && source.test(line) && !/abortAttempt/u.test(line));
  const unmount = stackLines.findIndex((line) => /at commitHookPassiveUnmountEffects /u.test(line));
  const disconnect = stackLines.findIndex((line) => /at disconnectPassiveEffect /u.test(line));
  requireEvidence("React passive-effect cleanup 호출 스택", abort?.name === "AbortError" && abort.visibility === "visible"
    && attempt >= 0 && cleanup > attempt && unmount > cleanup && disconnect > unmount && !nativeReplay.abort);
  requireEvidence("브라우저 내부에서 즉시 취소 후 재시작", Number.isFinite(nativeCancelled.started?.at) && Number.isFinite(nativeReplay.started?.at) && Number.isFinite(abort?.at)
    && abort.at >= nativeCancelled.started.at && abort.at - nativeCancelled.started.at <= 1000
    && nativeReplay.started.at >= abort.at && nativeReplay.started.at - abort.at <= 100);
  // Node의 이벤트 전달 지연은 브라우저 시각과 다를 수 있으므로 두 시계의 밀리초 차이는 매칭 근거로 쓰지 않는다.
  requireEvidence("문서 종료·이동·가시성 전환 없는 초기화", Array.isArray(browser?.lifecycle) && browser.lifecycle.length === 0 && Array.isArray(result.lifecycle)
    && !result.lifecycle.some((entry) => ["main-navigation", "main-page-close", "context-close"].includes(entry.event)
      && entry.at >= cancelled.started?.at && entry.at <= replay.finished?.at)
    && !result.unexpectedPageClosure && !result.unexpectedContextClosure && !result.rendererCrash && !result.libraryObservationError);
  const final = result.libraryFinalState;
  requireEvidence("최종 서재 소유자와 병합 완료·빈 outbox", final?.documentPath === "/studio/generate" && final.documentProjectId === PROJECT
    && final.documentId === browser.documentId && final.sessionOwnerId === OWNER && final.libraryOwnerId === OWNER
    && final.libraryMergeOwnerId === null && final.authTokenPresent === false && final.collectionOutboxCount === 0
    && LIBRARY_KEYS.every((key) => final.sliceCounts?.[key] === 0));
  const observation = result.motionLedgerObservation;
  const reads = observation?.reads?.filter((read) => /^after-queued-ui-[123]$/u.test(read.stage)) ?? [];
  const snapshot = reads[0]?.snapshot;
  const job = snapshot?.jobs?.find((entry) => entry.providerId === RECEIPT && entry.state === "queued");
  requireEvidence("접수 UI 뒤 실제 원장을 직렬 세 번 동일하게 조회", observation?.source === "actual-repository-after-queued-ui"
    && observation.expectedReceipt === RECEIPT && observation.queuedUiObserved === true && !observation.queuedUiError
    && reads.length === 3 && reads.every((read, index) => read.stage === `after-queued-ui-${index + 1}` && !read.error && read.snapshot
      && Number.isFinite(read.startedAfterMs) && Number.isFinite(read.finishedAfterMs) && read.startedAfterMs <= read.finishedAfterMs
      && (index === 0 || reads[index - 1].finishedAfterMs <= read.startedAfterMs) && isDeepStrictEqual(read.snapshot, snapshot))
    && Boolean(job) && snapshot.jobs.length === 2 && snapshot.jobs.filter((entry) => entry.state === "rejected").length === 1
    && snapshot.references?.length === 1 && snapshot.references[0].jobId === job.id);
  const motion = result.checks?.find((entry) => entry.name === "motion-workflow-boundary");
  requireEvidence("미전송 거절과 한 번의 합성 접수 검증 완료", motion?.passed === true && motion.details?.sourceAccount === OWNER
    && motion.details.dirtyGraphHttpRequests === 0 && motion.details.syntheticMotionHttpRequests === 1 && isDeepStrictEqual(motion.details.accepted, snapshot)
    && boundary.requests?.length === 1 && boundary.requests[0].syntheticReceipt === true && boundary.receiptErrors?.length === 0);
  requireEvidence("모든 fixture 응답 종료", Number.isFinite(result.fixtureDrain?.finishedAt) && !result.fixtureDrain.error
    && Array.isArray(result.fixtureDrain.pendingIds) && result.fixtureDrain.pendingIds.length === 0);
  if (conditions.every((condition) => condition.passed)) Object.assign(classification, { matched: true, requestId: cancelled.id,
    browserRequestId: nativeCancelled.id, replayRequestId: replay.id, browserReplayRequestId: nativeReplay.id, documentId: browser.documentId,
    cancelledRouteObservation: cancelledRouteNotObserved ? "handler-not-observed-before-cancellation" : "request-validated-before-cancellation",
    cancelledInputEvidence: "original-playwright-request-event" });
  return classification;
}

/** viewport는 자르지 않는다. DOM에서 적용 가능성을 입증한 overflow 조상만 교차한다. */
export function paintedControlRect(target) {
  let { left, top, right, bottom } = target;
  for (const clip of target.clippingAncestors ?? []) {
    if (clip.appliedX) { left = Math.max(left, clip.clientBox.left); right = Math.min(right, clip.clientBox.right); }
    if (clip.appliedY) { top = Math.max(top, clip.clientBox.top); bottom = Math.min(bottom, clip.clientBox.bottom); }
  }
  return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

export function classifyControlOverlaps(targets, rawOverlaps) {
  const touchTargets = targets.map((target) => ({ ...target, paintedRect: paintedControlRect(target) }));
  const overlaps = []; const scrollClippedOverlaps = [];
  for (const raw of rawOverlaps) {
    const one = touchTargets[raw.firstIndex]; const two = touchTargets[raw.secondIndex];
    if (!one || !two) throw new Error("겹침 후보의 실제 컨트롤 측정값이 없습니다.");
    const width = Math.max(0, Math.min(one.paintedRect.right, two.paintedRect.right) - Math.max(one.paintedRect.left, two.paintedRect.left));
    const height = Math.max(0, Math.min(one.paintedRect.bottom, two.paintedRect.bottom) - Math.max(one.paintedRect.top, two.paintedRect.top));
    const evidence = { ...raw, paintedOverlap: { width, height }, firstPaintedRect: one.paintedRect, secondPaintedRect: two.paintedRect };
    (width > 1 && height > 1 ? overlaps : scrollClippedOverlaps).push(evidence);
  }
  return { touchTargets, overlaps, scrollClippedOverlaps };
}
