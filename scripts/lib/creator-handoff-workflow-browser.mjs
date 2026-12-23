import assert from "node:assert/strict";
import { inspectSyntheticLibraryRequestInput } from "./creator-handoff-browser-evidence.mjs";

const OWNER = "creator-handoff-synthetic-account";
const PROJECT = "handoff-motion-browser";
const KEY = "fixture-not-a-real-api-key";
const RECEIPT_ID = "900000000000001";
const user = { id: OWNER, name: "합성 제작 검증 계정", email: null, image: null, role: "creator" };
const EMPTY_LIBRARY = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
const emptyLibraryBody = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).length === 6 && Object.keys(EMPTY_LIBRARY).every((key) => key === "collections"
    ? Array.isArray(value[key]) && value[key].length === 0
    : value[key] !== null && typeof value[key] === "object" && !Array.isArray(value[key]) && Object.keys(value[key]).length === 0);
const readMotionState = (page) => page.evaluate(({ owner, project, key }) => window.creatorWorkflowBrowser.readMotionState(owner, project, key), { owner: OWNER, project: PROJECT, key: KEY });

/** 정확히 지정한 합성 세션과 한 번의 접수 응답만 제공한다. 외부 제공자에게 요청하지 않는다. */
export async function installWorkflowBoundary(context, base, result, requestId) {
  const evidence = { mode: "synthetic-account-empty-library-and-one-motion-receipt", accountId: OWNER, realAuthentication: false, providerCalled: false,
    realCharge: false, requests: [], receiptErrors: [], sessionResponses: 0, offlineInferenceResponses: 0, libraryResponses: [], libraryRouteAttempts: [], libraryErrors: [] };
  result.workflowBoundary = evidence;
  let active = false; let activePage; let expectedPrompt = null;
  await context.route((url) => url.origin === base && ["/api/auth/session", "/api/studio-ai/motion/requests", "/api/studio-ai/media/status", "/api/me", "/api/me/merge"].includes(url.pathname), async (route) => {
    const request = route.request(); const url = new URL(request.url());
    if (!active) return route.fallback();
    if (url.pathname === "/api/auth/session" && request.method() === "GET" && !url.search) {
      evidence.sessionResponses += 1;
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "Cache-Control": "no-store" }, body: JSON.stringify({ authenticated: true, user }) });
    }
    if (url.pathname === "/api/studio-ai/media/status" && request.method() === "GET" && !url.search) {
      evidence.offlineInferenceResponses += 1;
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "Cache-Control": "no-store" }, body: JSON.stringify({ configured: false,
        capabilities: ["image-to-video", "image-to-3d", "render-to-2d"].map((kind) => ({ kind, ready: false, missing: ["브라우저 검증의 오프라인 추론 서버"] })) }) });
    }
    if (["/api/me", "/api/me/merge"].includes(url.pathname)) {
      const attempt = { requestId: requestId(request), enteredAt: Date.now(), stage: "entered" }; evidence.libraryRouteAttempts.push(attempt);
      try {
        const merge = url.pathname === "/api/me/merge";
        assert.ok(activePage && request.frame() === activePage.mainFrame(), "합성 모션 문서의 서재 초기화만 허용합니다.");
        const document = new URL(request.frame().url());
        assert.ok(document.origin === base && document.pathname === "/studio/generate" && document.searchParams.get("projectId") === PROJECT, "합성 모션 작품의 초기화여야 합니다.");
        assert.ok(!url.search && request.method() === (merge ? "POST" : "GET"), "서재 fixture의 경로·메서드·쿼리가 다릅니다.");
        assert.ok(!request.headers().authorization && !request.headers()["x-user-id"], "실제 인증 헤더는 서재 fixture에서 사용할 수 없습니다.");
        const identity = await request.frame().evaluate(() => ({ owner: JSON.parse(sessionStorage.getItem("toonstudio-auth-session") ?? "null")?.user?.id,
          documentId: window.creatorHandoffObservation?.library().documentId }));
        assert.ok(identity.owner === OWNER, "지정한 합성 계정의 초기화여야 합니다.");
        if (merge) {
          assert.ok(/^application\/json(?:\s*;|$)/iu.test(request.headers()["content-type"] ?? ""), "빈 서재 병합은 JSON 요청이어야 합니다.");
          assert.ok((request.postDataBuffer()?.byteLength ?? Infinity) <= 2048 && emptyLibraryBody(request.postDataJSON()), "StoreSync의 정확한 빈 서재 여섯 항목만 병합합니다.");
        } else assert.equal(request.postData(), null, "서재 조회에는 요청 본문이 없어야 합니다.");
        // StoreSync의 HydratePayload 계약을 사용한다. 실제 계정 서재나 서버 병합을 검증하지 않는다.
        const body = { profile: { id: OWNER, name: user.name, image: null, avatar: null, email: null, bio: null, status: "active" }, ...EMPTY_LIBRARY, collectionIdMap: {} };
        evidence.libraryResponses.push({ requestId: requestId(request), path: url.pathname, method: request.method(), hasQuery: Boolean(url.search),
          documentPath: document.pathname, documentProjectId: document.searchParams.get("projectId"), documentId: identity.documentId,
          accountId: identity.owner, noRealAuthHeaders: true, empty: true, serverCalled: false, ...(merge ? { body: request.postDataJSON() } : {}) });
        attempt.stage = "request-validated";
        return route.fulfill({ status: 200, contentType: "application/json", headers: { "Cache-Control": "no-store" }, body: JSON.stringify(body) });
      } catch (error) {
        attempt.error = error.stack || String(error);
        evidence.libraryErrors.push(error.stack || String(error));
        return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "브라우저 검증의 빈 합성 서재 초기화 범위를 벗어났습니다." }) });
      }
    }
    if (url.pathname !== "/api/studio-ai/motion/requests" || request.method() !== "POST" || url.search) return route.fallback();
    const body = request.postDataJSON();
    const entry = { method: request.method(), path: url.pathname, body, syntheticReceipt: false };
    evidence.requests.push(entry);
    try {
      assert.ok(activePage && expectedPrompt, "접수 전 검증 단계에서 HTTP 요청이 생기면 안 됩니다.");
      assert.equal(evidence.requests.length, 1, "합성 접수도 한 번만 허용합니다.");
      assert.ok(request.headers()["x-motion-api-key"] === KEY, "합성 API 키만 사용해야 합니다.");
      assert.equal(body.operation, "text-to-video"); assert.equal(body.costConfirmed, true); assert.equal(body.payload.prompt, expectedPrompt);
      const persisted = await readMotionState(activePage);
      const job = persisted.jobs.find((value) => value.state === "submission-unknown" && value.payload.prompt === expectedPrompt);
      assert.ok(job, "HTTP 응답 전에 실제 로컬 원장에 접수 대기 작업이 있어야 합니다.");
      const reference = persisted.references.find((value) => value.jobId === job.id);
      assert.ok(reference, "HTTP 응답 전에 실제 흐름 참조가 저장되어야 합니다.");
      assert.equal(reference.workflowId, persisted.graph.id); assert.equal(reference.nodeId, "motion");
      assert.equal(reference.jobFingerprint, job.fingerprint);
      entry.beforeResponse = { job, reference, graphId: persisted.graph.id };
      entry.syntheticReceipt = true;
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "Cache-Control": "no-store" }, body: JSON.stringify({ id: RECEIPT_ID, kind: "video" }) });
    } catch (error) {
      evidence.receiptErrors.push(error.stack || String(error));
      return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "브라우저 검증 경계가 요청을 거부했습니다." }) });
    }
  });
  return {
    evidence,
    observeLibraryRequest(request, entry) {
      const url = new URL(request.url()); if (url.origin !== base || url.pathname !== "/api/me/merge") return;
      try {
        const document = new URL(request.frame().url());
        entry.libraryInput = inspectSyntheticLibraryRequestInput({ requestId: entry.id, fixtureActive: active, boundaryAccountId: OWNER,
          mainFrame: Boolean(activePage && request.frame() === activePage.mainFrame()), originMatches: url.origin === base,
          documentOriginMatches: document.origin === base, path: url.pathname, method: request.method(), hasQuery: Boolean(url.search),
          documentPath: document.pathname, documentProjectId: document.searchParams.get("projectId"), headers: request.headers(),
          bodyText: request.postData(), bodyByteLength: request.postDataBuffer()?.byteLength ?? null });
      } catch { entry.libraryInput = { source: "playwright-request-event", requestId: entry.id, validated: false, error: "요청 메타데이터를 읽지 못했어요." }; }
    },
    async activate(page) {
      active = true; activePage = page;
      await context.addInitScript((profile) => sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user: profile, token: null })), user);
    },
    allowOneReceipt(prompt) { expectedPrompt = prompt; },
  };
}

/** 사용자 데이터를 복사하지 않고 실제 저장본의 소유권과 빈 서재 개수만 읽는다. */
export async function readWorkflowLibraryState(page) {
  return page.evaluate((owner) => {
    const state = JSON.parse(localStorage.getItem("toonstudio-store") ?? "null")?.state;
    const session = JSON.parse(sessionStorage.getItem("toonstudio-auth-session") ?? "null");
    const safeOwner = (value) => value === owner || value === null ? value : "unexpected-or-missing-owner";
    const sliceCounts = Object.fromEntries(["ratings", "reads", "subscriptions", "reviews", "likedReviews", "collections"].map((key) => {
      const value = state?.[key];
      const valid = key === "collections" ? Array.isArray(value) : value !== null && typeof value === "object" && !Array.isArray(value);
      return [key, valid ? Object.keys(value).length : null];
    }));
    return { documentPath: location.pathname, documentProjectId: new URL(location.href).searchParams.get("projectId"),
      documentId: window.creatorHandoffObservation?.library().documentId, sessionOwnerId: safeOwner(session?.user?.id),
      libraryOwnerId: safeOwner(state?.libraryOwnerId), libraryMergeOwnerId: safeOwner(state?.libraryMergeOwnerId),
      authTokenPresent: Boolean(session?.token), sliceCounts, collectionOutboxCount: Array.isArray(state?.collectionOutbox) ? state.collectionOutbox.length : null };
  }, OWNER);
}

export async function runModelerHandoff({ page, base, fixtureModule, result, capture, png }) {
  const route = "/studio/generate?view=tools&projectId=handoff-modeler-browser&handoff-modeler=1";
  await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 120000 });
  const modeler = page.getByRole("region", { name: "웹툰 모델러 및 이미지 생성 패널", exact: true });
  await modeler.waitFor({ timeout: 120000 });
  const documentMarker = await page.evaluate(() => { window.creatorHandoffDocumentMarker = crypto.randomUUID(); return window.creatorHandoffDocumentMarker; });
  await modeler.getByRole("button", { name: "컷 프롬프트 준비", exact: true }).click();
  const link = modeler.getByRole("link", { name: "이미지 생성 화면에서 확인", exact: true }); await link.waitFor();
  const href = await link.getAttribute("href"); assert.ok(href?.includes("modelerBrief="));
  await capture(page, result, "modeler-prepared", 'section[aria-label="웹툰 모델러 및 이미지 생성 패널"]');
  await link.click();
  const workspace = page.getByRole("region", { name: "이미지 제작 작업공간", exact: true }); await workspace.waitFor({ timeout: 120000 });
  assert.equal(await page.evaluate(() => window.creatorHandoffDocumentMarker), documentMarker, "메모리 준비물을 유지하는 실제 SPA 이동이어야 합니다.");
  const prepared = await page.evaluate(async (url) => { await import(url); return window.creatorWorkflowBrowser.readModelerBrief(); }, fixtureModule);
  assert.ok(prepared.handoff); assert.equal(prepared.scope.projectId, "handoff-modeler-browser"); assert.equal(prepared.scope.ownerId, "local");
  const prompt = workspace.getByLabel("무엇을 만들까요?", { exact: true });
  await prompt.fill("덮어쓰기를 확인할 기존 컷 설명");
  await workspace.getByTestId("creative-reference-files").setInputFiles({ name: "보존할-참고.png", mimeType: "image/png", buffer: png });
  const referenceImage = workspace.locator('img[alt="보존할-참고.png"]');
  await referenceImage.waitFor(); const originalReference = await referenceImage.getAttribute("src");
  const apply = workspace.getByRole("button", { name: "준비한 컷 설명 적용", exact: true });
  const consent = workspace.getByRole("checkbox", { name: "현재 프롬프트와 크기를 바꾸는 데 동의해요", exact: true });
  assert.equal(await apply.isDisabled(), true, "기존 입력을 동의 없이 바꾸면 안 됩니다.");
  await consent.check();
  await prompt.fill("동의 후 다시 바뀐 기존 컷 설명");
  assert.equal(await consent.isChecked(), false, "입력이 바뀌면 이전 동의를 재사용하면 안 됩니다.");
  assert.equal(await apply.isDisabled(), true);
  await capture(page, result, "modeler-proposal", 'section[aria-label="이미지 제작 작업공간"]');
  await consent.check(); await apply.click();
  await page.waitForFunction((expected) => [...document.querySelectorAll('section[aria-label="이미지 제작 작업공간"] textarea')].some((node) => node.value === expected), prepared.handoff.prompt);
  assert.equal(await prompt.inputValue(), prepared.handoff.prompt);
  assert.equal(await workspace.getByLabel("작업", { exact: true }).inputValue(), "generate");
  assert.equal(await workspace.getByRole("combobox", { name: /^요청 비율/u }).inputValue(), prepared.handoff.size);
  assert.equal(await referenceImage.getAttribute("src"), originalReference, "기존 참고 이미지 원본을 보존해야 합니다.");
  const consumed = await page.evaluate(() => window.creatorWorkflowBrowser.readModelerBrief()); assert.equal(consumed.handoff, null);
  assert.equal(await workspace.getByRole("button", { name: "이미지 만들기", exact: true }).isDisabled(), true, "공급자 연결 없이 생성 요청을 보내면 안 됩니다.");
  await capture(page, result, "modeler-applied", 'section[aria-label="이미지 제작 작업공간"]');
  return { passed: true, entry: "실제 Page의 공급자 슬롯에 실제 AiAssistDock를 마운트한 검증 진입점", route, destination: new URL(page.url()).pathname + new URL(page.url()).search,
    spaDocumentPreserved: true, explicitOverwriteConsent: true, changedInputInvalidatedConsent: true, originalReferencePreserved: true,
    scope: prepared.scope, consumed: true, providerCalled: false, generated: false };
}

export async function runMotionWorkflow({ page, base, fixtureModule, result, capture, boundary }) {
  await boundary.activate(page);
  const route = `/studio/generate?view=media&projectId=${PROJECT}`;
  await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 120000 });
  // 움직임 제작은 "이미지로 만들기" 아래에 접혀 있다.
  await page.locator('[data-ai-hub="generate"] summary').filter({ hasText: /^움직임 자세히 만들기$/u }).click({ timeout: 120000 });
  const production = page.getByTestId("motion-production-panel"); await production.waitFor({ timeout: 120000 });
  await page.waitForFunction((owner) => {
    const state = JSON.parse(localStorage.getItem("toonstudio-store") ?? "null")?.state;
    return state?.libraryOwnerId === owner && state.libraryMergeOwnerId === null;
  }, OWNER);
  assert.ok(boundary.evidence.libraryResponses.some((response) => response.path === "/api/me/merge" && response.method === "POST"));
  assert.equal(boundary.evidence.libraryErrors.length, 0);
  await page.evaluate(async (url) => { await import(url); }, fixtureModule);
  await production.getByLabel("API 키", { exact: true }).fill(KEY);
  await production.getByRole("button", { name: "키 사용", exact: true }).click();
  await page.getByRole("tab", { name: "제작 흐름", exact: true }).click();
  const workflow = page.getByRole("region", { name: "제작 흐름", exact: true });
  await workflow.getByRole("button", { name: "이전 기기 저장본 가져오기", exact: true }).click();
  await workflow.getByText("가져올 이전 기기 저장본이 없어요.", { exact: true }).waitFor();
  const empty = await readMotionState(page);
  assert.equal(empty.graph, null); assert.equal(empty.revision, null);
  const firstPrompt = "합성 검증: 비 내리는 창가에서 인물이 손을 흔든다.";
  const nextPrompt = "합성 검증: 비 내리는 창가에서 카메라가 천천히 다가간다.";
  await workflow.getByLabel("흐름 제목", { exact: true }).fill("합성 계정의 단계 연결 검증");
  const description = workflow.getByRole("textbox", { name: /^장면과 움직임 지시/u }); await description.fill(firstPrompt);
  await workflow.getByRole("button", { name: "선택 경로 계획", exact: true }).click();
  const linked = workflow.getByRole("button", { name: "영상 생성 · 저장한 흐름으로 실행 준비", exact: true });
  assert.equal(await linked.isDisabled(), true, "저장하지 않은 흐름은 실행 준비할 수 없어야 합니다.");
  await workflow.getByRole("button", { name: "현재 흐름 저장", exact: true }).click();
  await linked.waitFor(); await page.waitForFunction(() => [...document.querySelectorAll('button[aria-label="영상 생성 · 저장한 흐름으로 실행 준비"]')].some((button) => !button.disabled));
  await capture(page, result, "motion-workflow-saved", 'section[aria-label="제작 흐름"]');
  await linked.click(); await production.waitFor();
  const prompt = production.getByLabel("장면·움직임 설명 *", { exact: true });
  await page.waitForFunction((expected) => [...document.querySelectorAll('[data-testid="motion-production-panel"] textarea')].some((node) => node.value === expected), firstPrompt);
  assert.equal(await prompt.isDisabled(), true);
  const cost = production.getByRole("checkbox", { name: "선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요.", exact: true });
  const submit = production.getByRole("button", { name: "이 설정으로 한 번 생성", exact: true });
  assert.equal(await cost.isChecked(), false); assert.equal(await submit.isDisabled(), true);
  assert.equal(boundary.evidence.requests.length, 0);
  const ready = await readMotionState(page); assert.equal(ready.jobs.length, 0); assert.equal(ready.references.length, 0);
  assert.ok(ready.revision);
  assert.equal(ready.graph.nodes.find((node) => node.kind === "prompt")?.text, firstPrompt);
  assert.equal(await production.getByTestId("apply-motion-director-prompt-btn").isDisabled(), true);
  await capture(page, result, "motion-step-prepared", '[data-testid="motion-production-panel"]');
  await page.getByRole("tab", { name: "제작 흐름", exact: true }).click(); await description.fill(nextPrompt);
  await page.getByRole("tab", { name: "바로 제작", exact: true }).click();
  await cost.check(); await submit.click();
  await production.getByRole("heading", { name: / · 접수 거절$/ }).waitFor();
  const rejectionAlert = production.getByRole("alert"); await rejectionAlert.waitFor();
  const rejectionNotice = await rejectionAlert.innerText();
  assert.equal(rejectionNotice, "흐름 연결을 확인하지 못해 생성 요청을 보내지 않았어요. 흐름을 저장하고 원본을 확인한 뒤 다시 준비해 주세요.");
  const rejected = await readMotionState(page);
  assert.equal(rejected.revision, ready.revision); assert.deepEqual(rejected.graph, ready.graph);
  assert.equal(boundary.evidence.requests.length, 0); assert.equal(rejected.jobs.length, 1); assert.equal(rejected.jobs[0].state, "rejected"); assert.equal(rejected.references.length, 0);
  await capture(page, result, "motion-stale-preparation", '[data-testid="motion-production-panel"]');
  await page.getByRole("tab", { name: "제작 흐름", exact: true }).click();
  await workflow.getByRole("button", { name: "현재 흐름 저장", exact: true }).click();
  await workflow.getByRole("button", { name: "선택 경로 계획", exact: true }).click(); await linked.click();
  await production.waitFor();
  await page.waitForFunction((expected) => [...document.querySelectorAll('[data-testid="motion-production-panel"] textarea')].some((node) => node.value === expected), nextPrompt);
  assert.equal(await prompt.inputValue(), nextPrompt); assert.equal(await cost.isChecked(), false);
  boundary.allowOneReceipt(nextPrompt); await cost.check(); await submit.click();
  const ledgerObservation = { source: "actual-repository-after-queued-ui", expectedReceipt: RECEIPT_ID, queuedUiObserved: false, reads: [] };
  result.motionLedgerObservation = ledgerObservation;
  const started = performance.now();
  const observeLedger = async (stage) => {
    const observation = { stage, startedAfterMs: performance.now() - started }; ledgerObservation.reads.push(observation);
    try { observation.snapshot = await readMotionState(page); return observation.snapshot; }
    catch (error) { observation.error = error.stack || String(error); return null; }
    finally { observation.finishedAfterMs = performance.now() - started; }
  };
  await observeLedger("after-submit-click");
  // async predicate의 Promise를 truthy로 판단하는 polling에 의존하지 않는다.
  // 제품은 원장 저장과 재읽기 후에만 이 대기 상태를 표시한다.
  try { await production.getByRole("heading", { name: / · 대기 중$/ }).waitFor(); ledgerObservation.queuedUiObserved = true; }
  catch (error) { ledgerObservation.queuedUiError = error.stack || String(error); }
  const stableReads = [];
  for (let index = 0; index < 3; index += 1) {
    // 준비 대기는 위 UI가 담당한다. 간격은 후속 조회에서 원장이 유지되는지 관찰하기 위한 것이다.
    if (index) await new Promise((resolveRead) => setTimeout(resolveRead, 100));
    stableReads.push(await observeLedger("after-queued-ui-" + (index + 1)));
  }
  assert.ok(ledgerObservation.queuedUiObserved, "실제 제작 화면이 접수 완료 후 대기 상태를 표시해야 합니다.");
  assert.ok(ledgerObservation.reads.every((read) => !read.error), "실제 원장의 반복 조회 오류를 보고서에서 확인해 주세요.");
  const accepted = stableReads[0]; assert.ok(accepted);
  for (const snapshot of stableReads) assert.deepEqual(snapshot, accepted, "접수 후 직렬로 세 번 읽은 원장·흐름 참조가 같아야 합니다.");
  assert.ok(accepted.revision); assert.notEqual(accepted.revision, ready.revision);
  assert.equal(accepted.graph.id, ready.graph.id);
  assert.equal(accepted.graph.nodes.find((node) => node.kind === "prompt")?.text, nextPrompt);
  const job = accepted.jobs.find((value) => value.providerId === RECEIPT_ID);
  assert.ok(job, "대기 UI 표시 뒤 실제 원장에 합성 접수 ID가 있어야 합니다."); assert.equal(job.state, "queued");
  assert.equal(accepted.jobs.length, rejected.jobs.length + 1);
  assert.deepEqual(accepted.jobs.find((value) => value.id === rejected.jobs[0].id), rejected.jobs[0], "앞선 미전송 기록도 보존해야 합니다.");
  assert.equal(accepted.references.length, 1); assert.equal(accepted.references[0].jobId, job.id);
  assert.equal(boundary.evidence.requests.length, 1); assert.equal(boundary.evidence.receiptErrors.length, 0);
  const costInput = await cost.elementHandle(); assert.ok(costInput);
  try { await page.waitForFunction((input) => !input.checked, costInput); } finally { await costInput.dispose(); }
  assert.equal(await cost.isChecked(), false);
  await capture(page, result, "motion-synthetic-receipt", '[data-testid="motion-production-panel"]');
  return { passed: true, route, sourceAccount: OWNER, realAuthentication: false, providerCalled: false, realCharge: false,
    ready, rejected, rejectionNotice, accepted, persistedBeforeHttpReceipt: boundary.evidence.requests[0].beforeResponse,
    dirtyGraphHttpRequests: 0, syntheticMotionHttpRequests: 1, libraryInitializationResponses: boundary.evidence.libraryResponses };
}
