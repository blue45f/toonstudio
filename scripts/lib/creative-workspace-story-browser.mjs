import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { observeStudioPreviewNavigationRequests } from "./studio-preview-navigation-settlement.ts";

const FIXTURE = "/src/domains/creator/ai/__fixtures__/story-workspace-browser-fixture.tsx";
const STORY = '[data-testid="tooning-pillar-tg"]';
const SAVED = "이 브라우저에 저장됨";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

async function waitForStoryReady(page, saved = false) {
  const handle = await page.waitForFunction(({ selector, message, requireSaved }) => {
    const root = document.querySelector(selector);
    if (!root) return false;
    const problem = root.querySelector('[role="alert"]');
    if (problem?.textContent?.trim()) throw new Error(problem.textContent.trim());
    const button = [...root.querySelectorAll("button")].find((node) => node.textContent?.trim() === "지금 저장");
    return Boolean(button && !button.disabled
      && (!requireSaved || root.querySelector('[role="status"]')?.textContent?.trim() === message));
  }, { selector: STORY, message: SAVED, requireSaved: saved }, { timeout: 60000 });
  await handle.dispose();
}

async function readSnapshot(page) {
  return page.evaluate(async (path) => {
    const fixture = await import(path); return fixture.readStoryWorkspaceBrowserFixture();
  }, FIXTURE);
}

function assertSnapshot(snapshot, scope) {
  assert.deepEqual(snapshot.scope, scope, "실제 읽기 영수증은 이번 guest 검증 원고에 속해야 합니다.");
  assert.equal(snapshot.receiptKey, scope.key);
  assert.equal(snapshot.warning, "");
  assert.equal(typeof snapshot.raw, "string"); assert.ok(snapshot.raw.length > 0);
  assert.ok(Number.isSafeInteger(snapshot.storageRevision) && snapshot.storageRevision > 0);
  assert.ok(snapshot.document);
  assert.deepEqual(snapshot.legacyKeyAccesses, { reads: 0, writes: 0, removals: 0 }, "기본 경로에서 이전 브라우저 KV 원고를 읽거나 쓰면 안 됩니다.");
  const envelope = JSON.parse(snapshot.raw);
  assert.equal(envelope.key, scope.key); assert.equal(envelope.storageRevision, snapshot.storageRevision);
  assert.deepEqual(envelope.document, snapshot.document);
}

function assertEditedDocument(document, expected) {
  assert.equal(document.title, expected.title);
  assert.equal(document.canvasText, expected.body); assert.equal(document.splitSourceText, expected.body);
  assert.equal(document.cuts.length, 2);
  assert.deepEqual(document.cuts.map(({ markerCode, description, originalDescription, isModified }) =>
    ({ markerCode, description, originalDescription, isModified })), [
    { markerCode: "C#1", description: expected.editedCut, originalDescription: expected.firstCut, isModified: true },
    { markerCode: "C#2", description: expected.secondCut, originalDescription: expected.secondCut, isModified: false },
  ]);
  assert.equal(document.prompt, ""); assert.equal(document.generatedText, "");
}

async function assertUi(page, expected) {
  const story = page.locator(STORY);
  assert.equal(await story.getByRole("textbox", { name: "작품 제목", exact: true }).inputValue(), expected.title);
  assert.equal(await story.getByRole("textbox", { name: "스토리 본문", exact: true }).inputValue(), expected.body);
  assert.equal(await story.getByRole("textbox", { name: "C#1 컷 지문 편집", exact: true }).inputValue(), expected.editedCut);
  assert.equal(await story.getByRole("textbox", { name: "C#2 컷 지문 편집", exact: true }).inputValue(), expected.secondCut);
  assert.equal(await story.getByRole("button", { name: "원복", exact: true }).count(), 1);
  assert.equal(await story.getByTestId("story-generation-settings").evaluate((node) => node.open), false, "AI 생성 설정은 열거나 실행하지 않습니다.");
  assert.equal(await story.locator('[data-testid="tg-apply-split-cuts-to-storyboard-btn"]').count(), 0);
  assert.equal(await story.getByRole("button", { name: "스토리보드 컷 만들기", exact: true }).count(), 0);
  const stage = story.getByTestId("story-open-3d-cuts");
  assert.match(await stage.getAttribute("href"), /^\/studio\/bg3d#story-cues-v1=\d{18}$/u);
  assert.equal(await stage.getAttribute("target"), "_blank");
}

/** 합성 원고의 명시적인 재로드에서만 실제 이탈 확인을 수락한다. 제품의 경고 리스너는 유지한다. */
async function reloadSyntheticStoryPage(page) {
  const dialogs = []; const pending = []; const failures = [];
  const handle = (dialog) => {
    const type = dialog.type(); dialogs.push({ type, accepted: type === "beforeunload" });
    pending.push((async () => {
      if (type !== "beforeunload") {
        await dialog.dismiss(); throw new Error("스토리 재로드 중 예상하지 않은 대화상자가 열렸습니다: " + type);
      }
      await dialog.accept();
    })().catch((cause) => { failures.push(cause); }));
  };
  page.on("dialog", handle);
  try { await page.reload({ waitUntil: "domcontentloaded" }); }
  catch (cause) { failures.push(cause); }
  finally { page.off("dialog", handle); await Promise.all(pending); }
  if (failures.length) throw new AggregateError(failures, "스토리 재로드와 이탈 확인을 완료하지 못했습니다.");
  return dialogs;
}

/** 실제 Story UI + 기본 SQLite + 실제 reload 증거다. 전체 원고 route/AI 생성/원고 적용은 검사하지 않는다. */
export async function verifyCreativeStoryControls(page, capture, profileKey, result, output) {
  // 호출자는 기존 전역 요청 관찰자도 진입 직전에 drain한다. 이 관찰자는 여기서 시작한 요청을 끝까지 확인한다.
  const navigation = observeStudioPreviewNavigationRequests(page, page.url());
  const forbiddenRequests = [];
  const origin = new URL(page.url()).origin;
  const observeRequest = (request) => {
    const url = new URL(request.url());
    const external = ["http:", "https:"].includes(url.protocol) && url.origin !== origin;
    const aiMutation = url.pathname.startsWith("/api/") && /(?:studio-ai|inference|generate)/u.test(url.pathname) && request.method() !== "GET";
    if (external || aiMutation) forbiddenRequests.push({ origin: url.origin, path: url.pathname, method: request.method() });
  };
  page.on("request", observeRequest);
  const failures = [];
  let fixtureAttempted = false;
  let evidence;
  try {
    fixtureAttempted = true;
    const fixture = await page.evaluate(async ({ path, profile }) => {
      const module = await import(path); return module.mountStoryWorkspaceBrowserFixture({ profileKey: profile });
    }, { path: FIXTURE, profile: profileKey });
    const story = page.locator(STORY); await story.waitFor({ state: "visible" });
    await waitForStoryReady(page);
    await story.getByRole("textbox", { name: "작품 제목", exact: true }).fill(`첫 저장 검증 · ${profileKey}`);
    await story.getByRole("button", { name: "지금 저장", exact: true }).click();
    await waitForStoryReady(page, true);
    const baseline = await readSnapshot(page); assertSnapshot(baseline, fixture.scope);
    assert.equal(baseline.document.canvasText, fixture.initialText);

    const expected = { title: `편집한 스토리 저장 검증 · ${profileKey}`,
      firstCut: "새벽의 작업실에서 주인공이 오래된 지도를 펼친다.",
      secondCut: "문밖에서 들려온 발소리에 동료가 창문 쪽으로 다가간다.",
      editedCut: "사용자가 고친 첫 컷: 주인공은 지도 끝에 숨겨진 별을 발견한다." };
    expected.body = `${expected.firstCut}\n-----\n${expected.secondCut}`;
    await story.getByRole("textbox", { name: "작품 제목", exact: true }).fill(expected.title);
    await story.getByRole("textbox", { name: "스토리 본문", exact: true }).fill(expected.body);
    await story.getByRole("button", { name: "본문에서 컷 분할", exact: true }).click();
    await story.getByRole("textbox", { name: "C#1 컷 지문 편집", exact: true }).fill(expected.editedCut);
    await story.getByRole("button", { name: "지금 저장", exact: true }).click();
    await waitForStoryReady(page, true); await assertUi(page, expected);
    const saved = await readSnapshot(page); assertSnapshot(saved, fixture.scope); assertEditedDocument(saved.document, expected);
    assert.ok(saved.storageRevision > baseline.storageRevision, "실제 UI 편집이 다음 SQLite 저장 세대에 반영되어야 합니다.");
    assert.equal(saved.document.id, baseline.document.id);
    const savedSha256 = sha256(saved.raw);
    await capture(page, profileKey, "story-saved", result, STORY);
    await navigation.settle("story-ui-before-reload", { timeoutMs: 20000, quietMs: 250 });

    // 새 React root뿐 아니라 실제 페이지와 모듈 메모리를 버린다. 영수증은 직렬화하여 쓰기 권한으로 재사용하지 않는다.
    const reloadDialogs = await reloadSyntheticStoryPage(page);
    await navigation.settle("story-ui-app-after-reload", { timeoutMs: 20000, quietMs: 250 });
    const reloadedFixture = await page.evaluate(async ({ path, profile, nonce }) => {
      const module = await import(path); return module.mountStoryWorkspaceBrowserFixture({ profileKey: profile, restoreNonce: nonce });
    }, { path: FIXTURE, profile: profileKey, nonce: fixture.scope.nonce });
    assert.notEqual(reloadedFixture.documentTimeOrigin, fixture.documentTimeOrigin, "실제 페이지 reload로 실행 문맥이 바뀌어야 합니다.");
    assert.notEqual(reloadedFixture.initialText, expected.body, "복원은 새 초기 본문을 보여주는 것으로 대체할 수 없습니다.");
    await waitForStoryReady(page, true); await assertUi(page, expected);
    const restored = await readSnapshot(page); assertSnapshot(restored, fixture.scope); assertEditedDocument(restored.document, expected);
    assert.equal(restored.raw, saved.raw, "재로드가 정확히 같은 SQLite 원문을 복원해야 합니다.");
    assert.equal(restored.storageRevision, saved.storageRevision, "재로드가 편집한 원고를 새 기본값으로 덮어쓰면 안 됩니다.");
    assert.equal(sha256(restored.raw), savedSha256);
    assert.deepEqual(restored.document, saved.document);
    await capture(page, profileKey, "story-restored", result, STORY);
    await navigation.settle("story-ui-restored", { timeoutMs: 20000, quietMs: 250 });
    assert.deepEqual(forbiddenRequests, [], "스토리 저장·복원 검증에서 AI 생성이나 외부 요청이 실행되면 안 됩니다.");
    evidence = { evidenceKind: "actual-story-component-isolated-fixture-sqlite-ui-reload", scope: fixture.scope,
      namespace: fixture.namespace, actualComponent: fixture.actualComponent, storagePortInjected: false,
      fullManuscriptRouteTested: false, manuscriptApplyTested: false, aiRequestsExecuted: 0, forbiddenRequests,
      baseline, saved, restored, savedSha256, restoredSha256: sha256(restored.raw),
      documentTimeOrigins: [fixture.documentTimeOrigin, reloadedFixture.documentTimeOrigin], reloadDialogs,
      navigationSettlements: navigation.receipts };
  } catch (cause) { failures.push(cause); }
  finally {
    try {
      if (fixtureAttempted && !page.isClosed()) await page.evaluate(async (path) => {
        const fixture = await import(path); await fixture.unmountStoryWorkspaceBrowserFixture();
      }, FIXTURE);
    } catch (cause) { failures.push(cause); }
    finally { navigation.dispose(); page.off("request", observeRequest); }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "스토리 저장 검증과 화면 정리가 모두 완료되어야 합니다.");
  assert.deepEqual(forbiddenRequests, [], "검증 화면을 닫는 동안에도 AI 생성이나 외부 요청이 실행되면 안 됩니다.");
  assert.ok(evidence);
  const artifact = `${profileKey}-story-ui-persistence.json`;
  await writeFile(join(output, artifact), JSON.stringify(evidence, null, 2));
  result.actions.push({ action: "story-actual-component-sqlite-ui-reload", evidenceKind: evidence.evidenceKind,
    scope: evidence.scope, namespace: evidence.namespace, actualComponent: evidence.actualComponent,
    storagePortInjected: false, fullManuscriptRouteTested: false, manuscriptApplyTested: false, aiRequestsExecuted: 0,
    savedStatus: SAVED, exactRawRestored: true, editedCutPreserved: true, originalCutPreserved: true,
    revisions: { baseline: evidence.baseline.storageRevision, saved: evidence.saved.storageRevision, restored: evidence.restored.storageRevision },
    sha256: { saved: evidence.savedSha256, restored: evidence.restoredSha256 },
    legacyKeyAccesses: { saved: evidence.saved.legacyKeyAccesses, restored: evidence.restored.legacyKeyAccesses },
    documentTimeOrigins: evidence.documentTimeOrigins, reloadDialogs: evidence.reloadDialogs, artifact });
}
