#!/usr/bin/env node
/** 격리된 WebKit의 실제 A/B 워커 전환과 제품 OPFS 원고 재열기를 함께 검사한다. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { bundleWorkers, createFixtureServer, makeManifest } from "./verify-studio-service-worker-deploy-boundary.mjs";
import { snapshot as workerSnapshot, waitForWorkerBuild } from "./verify-studio-service-worker-update-flow.mjs";
import { createManuscriptFixtureSource, manuscriptSources, syntheticManuscript } from "./lib/service-worker-manuscript-fixture.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const manuscriptScenarios = Object.freeze([
  "later-draft-reopen", "saved-apply-reopen", "pending-save-apply-reopen",
  "failed-save-blocks-update", "activation-edit-cancels-reload", "reset-preserves-manuscript",
]);
const scope = "loopback-only; synthetic manuscript; actual product SW, registration, autosave serializer and native OPFS; excludes full Studio, SQLite fallback, real deployment and device WebViews";

/** ID 개수만 맞거나 임의 해시를 제시한 근거는 전체 원고 보존으로 인정하지 않는다. */
export function assertManuscriptEqual(expected, actual) {
  assert.ok(expected && actual, "원고를 새 저장 세션에서 다시 읽어야 한다");
  for (const item of [expected, actual]) {
    assert.equal(typeof item.serialized, "string", "전체 직렬화 원고가 필요하다");
    assert.equal(item.sha256, hash(item.serialized), "원고 해시는 실제 직렬화 바이트와 일치해야 한다");
    assert.deepEqual(item.payload, JSON.parse(item.serialized), "원고 본문과 직렬화 바이트가 일치해야 한다");
    assert.equal(item.byteLength, Buffer.byteLength(item.serialized), "원고 UTF-8 바이트 길이가 일치해야 한다");
  }
  assert.equal(actual.sha256, expected.sha256, "마지막 획까지 전체 원고 해시를 보존해야 한다");
  assert.equal(actual.serialized, expected.serialized, "새 문서에서 읽은 원고 바이트가 같아야 한다");
  assert.deepEqual(actual.payload, expected.payload, "페이지·획·좌표·문자열을 모두 보존해야 한다");
}

function assertSyntheticContent(fingerprint, revision) {
  assertManuscriptEqual(fingerprint, fingerprint);
  const expected = syntheticManuscript(revision);
  for (const key of ["title", "description", "tagsText", "currentPageId", "savedAt", "pagesList"]) {
    assert.deepEqual(fingerprint.payload[key], expected[key], "합성 원고의 " + key + " 전체 내용을 보존해야 한다");
  }
}

function assertDurable(expected, actual, receipt) {
  assertManuscriptEqual(expected, actual);
  assert.equal(actual.authority, "opfs-journal", "메모리 폴백을 영속 원고로 집계하면 안 된다");
  assert.equal(actual.state, "snapshot", "삭제 표식을 정상 원고로 집계하면 안 된다");
  for (const key of ["revision", "sequence"]) {
    assert.ok(Number.isSafeInteger(actual[key]) && actual[key] > 0, "실제 journal " + key + "이 필요하다");
    if (receipt) assert.equal(actual[key], receipt[key], "재열기와 영속 저장 영수증의 " + key + "이 같아야 한다");
  }
}

function assertOldDocument(state) {
  assert.equal(state.documentBuild, "a", "A 문서가 아직 유지돼야 한다");
  assert.equal(state.controllerBuild, "boundary-a", "적용 전에 A 워커를 바꾸면 안 된다");
  assert.equal(state.waitingBuild, "boundary-b", "다른 B 워커가 실제로 대기해야 한다");
  assert.equal(state.navigationCount, 1, "저장 완료 전에 문서를 새로고침하면 안 된다");
}

/** 실패·미지원·같은 문서의 메모리 값을 통과로 오인하지 않도록 근거 계약을 독립 검증한다. */
export function assertManuscriptEvidence(evidence) {
  assert.ok(manuscriptScenarios.includes(evidence.name));
  assert.deepEqual(evidence.pageErrors, [], "원고 전환 중 페이지 오류가 없어야 한다");
  assert.deepEqual(evidence.externalRequests, [], "로컬 검사에서 외부 origin으로 접속하면 안 된다");
  assertOldDocument(evidence.before);
  assert.equal(evidence.before.promptVisible, true, "실제 제품 업데이트 UI가 표시돼야 한다");
  assertDurable(evidence.seed.draft, evidence.seed.durable, evidence.seed.state.lastReceipt);
  assertSyntheticContent(evidence.seed.draft, 1);
  assert.equal(evidence.seed.state.bootstrapJournalWrites, 0, "부팅 과정에서 원고를 다시 생성하면 안 된다");
  assert.ok(evidence.seed.state.native.journalWrites > 0 && evidence.seed.state.native.lockCalls > 0,
    "실제 native OPFS 기록과 Web Locks 근거가 필요하다");

  if (["later-draft-reopen", "saved-apply-reopen", "pending-save-apply-reopen", "failed-save-blocks-update"].includes(evidence.name)) {
    assertSyntheticContent(evidence.latestDraft, 2);
  }
  if (["pending-save-apply-reopen", "failed-save-blocks-update"].includes(evidence.name)) {
    assert.ok(evidence.blocked, "저장 중·실패 시 UI와 공개 API 차단 근거가 필요하다");
  }
  if (evidence.blocked) {
    assertOldDocument(evidence.blocked);
    assert.equal(evidence.blocked.disabled, true, "실제 저장이 끝나기 전 적용 버튼을 막아야 한다");
    assert.equal(evidence.blocked.apiRejected, true, "공개 적용 API도 실제 미저장 상태를 차단해야 한다");
    assert.equal(evidence.blocked.manuscript.safety.safe, false);
    assertManuscriptEqual(evidence.latestDraft, evidence.blocked.manuscript.draft);
    assertDurable(evidence.seed.durable, evidence.blocked.manuscript.durable, evidence.seed.state.lastReceipt);
  }
  if (evidence.name === "saved-apply-reopen" || evidence.name === "pending-save-apply-reopen") {
    assertSyntheticContent(evidence.latestDraft, 2);
    assertDurable(evidence.latestDraft, evidence.saved.durable, evidence.saved.receipt);
    assert.ok(evidence.saved.receipt.revision > evidence.seed.durable.revision, "이전 원고의 저장 성공으로 최신 원고 검사를 대신하면 안 된다");
    assert.equal(evidence.after.documentBuild, "b", "B의 새 문서가 실행돼야 한다");
    assert.equal(evidence.after.controllerBuild, "boundary-b", "B 워커의 실제 제어권을 확인해야 한다");
    assert.equal(evidence.after.waitingBuild, null);
    assert.equal(evidence.after.navigationCount, 2, "저장 후 한 번만 새로고침해야 한다");
    assert.equal(evidence.after.manuscript.state.lastReceipt, null, "B 부팅 시 원고를 재시딩하면 안 된다");
    assert.equal(evidence.after.manuscript.state.bootstrapJournalWrites, 0);
    assertManuscriptEqual(evidence.latestDraft, evidence.after.manuscript.draft);
    assertDurable(evidence.latestDraft, evidence.after.manuscript.durable, evidence.saved.receipt);
    if (evidence.name === "pending-save-apply-reopen") {
      assert.equal(evidence.held.heldCloseReached, true, "실제 native close 대기 지점을 지나야 한다");
      assert.equal(evidence.held.saving, true);
      assert.equal(evidence.blocked.manuscript.safety.reason, "save-in-progress");
    }
  } else if (evidence.name === "later-draft-reopen") {
    assertOldDocument(evidence.afterDismiss);
    assert.equal(evidence.afterDismiss.promptVisible, false);
    assertManuscriptEqual(evidence.latestDraft, evidence.afterDismiss.manuscript.draft);
    assert.equal(evidence.afterDismiss.manuscript.safety.safe, false, "나중에를 누른 것만으로 저장 완료가 되면 안 된다");
    assertOldDocument(evidence.after);
    assertDurable(evidence.latestDraft, evidence.reopened.durable, evidence.saved.receipt);
    assertManuscriptEqual(evidence.latestDraft, evidence.reopened.draft);
    assert.equal(evidence.reopened.state.lastReceipt, null, "별도 문서는 원고를 읽기만 해야 한다");
    assert.equal(evidence.reopened.state.bootstrapJournalWrites, 0);
  } else if (evidence.name === "failed-save-blocks-update") {
    assert.equal(evidence.saveFailure.rejected, true, "저장 실패는 실패로 반환해야 한다");
    assert.equal(evidence.after.manuscript.state.lastSaveStatus, "failed");
    assertOldDocument(evidence.after);
    assertManuscriptEqual(evidence.latestDraft, evidence.after.manuscript.draft);
    assert.notEqual(evidence.latestDraft.sha256, evidence.seed.draft.sha256, "미저장 최신 획을 별도로 검사해야 한다");
    assertDurable(evidence.seed.durable, evidence.after.manuscript.durable, evidence.seed.state.lastReceipt);
    assertDurable(evidence.seed.durable, evidence.reopened.durable, evidence.seed.state.lastReceipt);
    assertManuscriptEqual(evidence.seed.durable, evidence.reopened.draft);
    assert.equal(evidence.reopened.state.lastReceipt, null);
    assert.equal(evidence.reopened.state.bootstrapJournalWrites, 0);
  } else if (evidence.name === "activation-edit-cancels-reload") {
    assert.equal(evidence.after.controllerBuild, "boundary-b");
    assert.equal(evidence.after.documentBuild, "a", "전환 도중 새 획이 생기면 현재 문서를 유지해야 한다");
    assert.equal(evidence.after.navigationCount, 1, "전환 도중 미저장 원고가 생기면 reload를 막아야 한다");
    assert.equal(evidence.after.manuscript.safety.safe, false);
    assertSyntheticContent(evidence.after.manuscript.draft, 2);
    assertDurable(evidence.seed.durable, evidence.after.manuscript.durable, evidence.seed.state.lastReceipt);
    assert.equal(evidence.after.manuscript.state.lifecycle.filter((item) => item.event === "controllerchange-edit").length, 1);
  } else {
    assert.equal(evidence.reset.registrations, 0, "reset은 실제 SW 등록을 해제해야 한다");
    assert.deepEqual(evidence.reset.ownedCaches, [], "reset은 앱 소유 캐시를 정리해야 한다");
    assert.equal(evidence.reset.unrelatedBody, "foreign-cache-sentinel", "다른 캐시를 지우면 안 된다");
    assert.equal(evidence.after.navigationCount, 1, "SW reset 자체가 원고 문서를 닫으면 안 된다");
    assertDurable(evidence.seed.durable, evidence.after.manuscript.durable, evidence.seed.state.lastReceipt);
    assertDurable(evidence.seed.durable, evidence.reopened.durable, evidence.seed.state.lastReceipt);
    assertManuscriptEqual(evidence.seed.durable, evidence.reopened.draft);
    assert.equal(evidence.reopened.state.lastReceipt, null);
    assert.equal(evidence.reopened.state.bootstrapJournalWrites, 0);
  }
}

async function bundleClient() {
  const { build } = await import("vite");
  const id = "virtual:service-worker-manuscript";
  const source = createManuscriptFixtureSource(root);
  const built = await build({
    configFile: false, envDir: false, root, publicDir: false, logLevel: "error",
    plugins: [{ name: "service-worker-manuscript", resolveId: (input) => input === id ? "\0" + id : null,
      load: (input) => input === "\0" + id ? source : null }],
    build: { write: false, emptyOutDir: false, copyPublicDir: false, sourcemap: false, minify: false,
      rollupOptions: { input: id, output: { format: "iife", name: "manuscriptRegression" } } },
  });
  const chunks = (Array.isArray(built) ? built : [built]).flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
  assert.equal(chunks.length, 1, "원고 클라이언트는 독립된 실제 제품 모듈 번들이어야 한다");
  const dependencies = Object.keys(chunks[0].modules).filter((id) => id.startsWith(root + path.sep) && !id.includes("?")).sort();
  return { code: chunks[0].code, sourceSha256: Object.fromEntries(await Promise.all(dependencies.map(async (id) =>
    [path.relative(root, id), hash(await readFile(id))]))) };
}

async function ready(page) {
  await page.waitForFunction(() => Boolean(window.__manuscriptFixture));
  await page.evaluate(() => window.__manuscriptFixture.ready);
}
const readManuscript = (page) => page.evaluate(() => window.__manuscriptFixture.snapshot());
async function state(page, navigations) {
  return { ...await workerSnapshot(page, navigations), manuscript: await readManuscript(page) };
}
async function blockEvidence(page, navigations) {
  const apiRejected = await page.evaluate(async () => {
    try { await window.__toonspectrumServiceWorker.applyUpdate(); return false; }
    catch (error) { return String(error).includes("studio-update-blocked:"); }
  });
  return { ...await state(page, navigations), apiRejected, disabled: await page.locator("#toonstudio-sw-update .apply").isDisabled() };
}
async function reopen(context, origin, errors) {
  const reader = await context.newPage();
  reader.on("pageerror", (error) => errors.push(error.message));
  try { await reader.goto(origin, { waitUntil: "load" }); await ready(reader); return await readManuscript(reader); }
  finally { await reader.close(); }
}

async function runScenario(name, browserType, launchOptions, bundles, client, timeoutMs) {
  const fixture = await createFixtureServer(bundles);
  // WebKit의 비영속 컨텍스트는 OPFS를 지원하지 않을 수 있다. 기존 profile은 받지 않는다.
  const profile = await mkdtemp(path.join(tmpdir(), "toonstudio-manuscript-regression-"));
  const evidence = { name, phase: "initial-load", pageErrors: [], externalRequests: [], navigations: [] };
  let context;
  let page;
  let timeout;
  try {
    context = await browserType.launchPersistentContext(profile, { ...launchOptions, serviceWorkers: "allow" });
    evidence.browserVersion = context.browser()?.version() ?? null;
    context.setDefaultTimeout(timeoutMs);
    context.setDefaultNavigationTimeout(timeoutMs);
    await context.route("**/*", (route) => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort());
    context.on("request", (request) => {
      if (new URL(request.url()).origin !== fixture.origin) evidence.externalRequests.push(new URL(request.url()).origin);
    });
    await context.addInitScript({ content: "addEventListener('DOMContentLoaded', () => { " + client + "\n }, { once: true });" });
    page = await context.newPage();
    page.on("pageerror", (error) => evidence.pageErrors.push(error.message));
    page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) evidence.navigations.push(frame.url()); });
    await Promise.race([(async () => {
      await page.goto(fixture.origin, { waitUntil: "load" });
      await ready(page);
      const empty = await readManuscript(page);
      assert.equal(empty.durable, null, "새 컨텍스트는 사용자 원고가 없는 빈 저장소여야 한다");
      await waitForWorkerBuild(page, "controller", "boundary-a");
      await page.evaluate(async () => { window.__manuscriptFixture.edit(1); await window.__manuscriptFixture.save(); });
      evidence.seed = await readManuscript(page);
      fixture.state.version = "b";
      fixture.state.oldMode = "retained";
      evidence.phase = "install-b";
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
      await waitForWorkerBuild(page, "waiting", "boundary-b");
      await page.locator("#toonstudio-sw-update .apply").waitFor({ state: "visible" });
      evidence.before = await state(page, evidence.navigations);

      if (["later-draft-reopen", "saved-apply-reopen", "pending-save-apply-reopen", "failed-save-blocks-update"].includes(name)) {
        await page.evaluate(() => window.__manuscriptFixture.edit(2));
        evidence.latestDraft = (await readManuscript(page)).draft;
      }
      if (name === "later-draft-reopen") {
        evidence.phase = "later";
        await page.locator("#toonstudio-sw-update .dismiss").click();
        evidence.afterDismiss = await state(page, evidence.navigations);
        evidence.saved = await page.evaluate(() => window.__manuscriptFixture.save());
        evidence.reopened = await reopen(context, fixture.origin, evidence.pageErrors);
        evidence.after = await state(page, evidence.navigations);
      } else if (name === "failed-save-blocks-update") {
        evidence.phase = "failed-save";
        evidence.saveFailure = await page.evaluate(async () => {
          window.__manuscriptFixture.failNextSave();
          try { await window.__manuscriptFixture.save(); return { rejected: false }; }
          catch (error) { return { rejected: true, error: String(error) }; }
        });
        evidence.blocked = await blockEvidence(page, evidence.navigations);
        evidence.reopened = await reopen(context, fixture.origin, evidence.pageErrors);
        evidence.after = await state(page, evidence.navigations);
      } else if (name === "activation-edit-cancels-reload") {
        evidence.phase = "activation-edit";
        await page.evaluate(() => window.__manuscriptFixture.armEditOnControllerChange(2));
        await page.locator("#toonstudio-sw-update .apply").click();
        await waitForWorkerBuild(page, "controller", "boundary-b");
        await page.waitForFunction(() => document.getElementById("toonstudio-sw-update")?.shadowRoot?.querySelector(".card")?.dataset.state === "blocked");
        await page.waitForTimeout(1_700);
        evidence.after = await state(page, evidence.navigations);
      } else if (name === "reset-preserves-manuscript") {
        evidence.phase = "reset";
        await page.evaluate(async () => {
          for (const name of ["toonstudio-sw-regression", "toonstudio-pwa-regression", "toonstudio-covers-regression", "foreign-cache"]) {
            await (await caches.open(name)).put("/cache-sentinel", new Response("foreign-cache-sentinel"));
          }
          await window.__manuscriptFixture.reset();
        });
        evidence.reset = await page.evaluate(async () => ({
          registrations: (await navigator.serviceWorker.getRegistrations()).length,
          ownedCaches: (await caches.keys()).filter((name) => /^(toonstudio-sw-|toonstudio-pwa-|toonstudio-covers-)/u.test(name)),
          unrelatedBody: await (await (await caches.open("foreign-cache")).match("/cache-sentinel"))?.text() ?? null,
        }));
        evidence.after = await state(page, evidence.navigations);
        evidence.reopened = await reopen(context, fixture.origin, evidence.pageErrors);
      } else {
        evidence.phase = "save-before-apply";
        if (name === "pending-save-apply-reopen") {
          evidence.held = await page.evaluate(() => window.__manuscriptFixture.beginHeldSave());
          evidence.blocked = await blockEvidence(page, evidence.navigations);
          evidence.saved = await page.evaluate(() => window.__manuscriptFixture.releaseHeldSave());
        } else evidence.saved = await page.evaluate(() => window.__manuscriptFixture.save());
        evidence.phase = "apply";
        await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.locator("#toonstudio-sw-update .apply").click()]);
        await ready(page);
        await waitForWorkerBuild(page, "controller", "boundary-b");
        await page.waitForFunction(() => window.fixtureBuild === "b");
        await page.waitForTimeout(1_700);
        evidence.after = await state(page, evidence.navigations);
      }
      assertManuscriptEvidence(evidence);
      evidence.phase = "complete";
    })(), new Promise((_resolve, reject) => { timeout = setTimeout(() => reject(new Error("원고 전환 시나리오 " + timeoutMs + "ms 제한 초과")), timeoutMs); })]);
    evidence.status = "passed";
  } catch (error) {
    evidence.status = "failed";
    evidence.error = error instanceof Error ? error.message : String(error);
    let diagnosticTimeout;
    evidence.stateAtFailure = page ? await Promise.race([
      page.evaluate(() => ({ documentBuild: window.fixtureBuild ?? null, fixture: window.__manuscriptFixture?.state ?? null }))
        .catch((failure) => ({ error: String(failure) })),
      new Promise((resolve) => { diagnosticTimeout = setTimeout(() => resolve({ error: "실패 상태 조회 2초 제한 초과" }), 2000); }),
    ]) : null;
    clearTimeout(diagnosticTimeout);
  } finally {
    clearTimeout(timeout);
    evidence.serverRequests = [...fixture.requests];
    try { await context?.close(); }
    finally {
      await fixture.close();
      await rm(profile, { recursive: true, force: true });
    }
  }
  return evidence;
}

async function main() {
  const { values } = parseArgs({ options: {
    browser: { type: "string", default: "webkit" }, scenario: { type: "string", multiple: true, default: [] },
    report: { type: "string" }, "timeout-ms": { type: "string", default: "45000" },
    "executable-path": { type: "string" }, list: { type: "boolean" }, help: { type: "boolean" },
  } });
  if (values.help) {
    console.log("사용법: node scripts/verify-studio-service-worker-manuscript.mjs --browser webkit|chromium --report artifacts/sw-manuscript.json [--scenario saved-apply-reopen] [--timeout-ms 45000] [--executable-path /browser]\n--list로 시나리오를 확인한다. 새 브라우저 컨텍스트와 loopback 합성 원고만 사용한다. 운영 URL·기존 profile은 지원하지 않는다.");
    return;
  }
  if (values.list) { console.log(manuscriptScenarios.join("\n")); return; }
  assert.ok(values.report, "--report 경로가 필요하다");
  assert.ok(["webkit", "chromium"].includes(values.browser), "--browser는 webkit 또는 chromium이어야 한다");
  const selected = values.scenario.length ? values.scenario : [...manuscriptScenarios];
  assert.equal(new Set(selected).size, selected.length, "중복 시나리오는 허용하지 않는다");
  for (const name of selected) assert.ok(manuscriptScenarios.includes(name), "알 수 없는 시나리오: " + name);
  const timeoutMs = Number(values["timeout-ms"]);
  assert.ok(Number.isSafeInteger(timeoutMs) && timeoutMs >= 1000 && timeoutMs <= 120_000, "--timeout-ms는 1000~120000 정수여야 한다");
  const report = {
    schema: "toonstudio.sw-manuscript/1", scope, checkedAt: new Date().toISOString(), engine: values.browser,
    status: "running", fullSuite: selected.length === manuscriptScenarios.length,
    contextKind: "fresh-temporary-persistent-profile",
    productionVerified: false, oldProductionChunksVerified: false, fullStudioVerified: false,
    sqliteFallbackVerified: false, deviceWebViewVerified: false, scenarios: [],
  };
  const output = path.resolve(root, values.report);
  const checkpoint = async () => { await mkdir(path.dirname(output), { recursive: true }); await writeFile(output, JSON.stringify(report, null, 2) + "\n"); };
  try {
    await checkpoint();
    const bundles = await bundleWorkers();
    const client = await bundleClient();
    const playwright = await import("playwright");
    const executablePath = values["executable-path"] ? path.resolve(values["executable-path"]) : undefined;
    const require = createRequire(import.meta.url);
    Object.assign(report, {
      gitHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
      executablePath: executablePath ?? playwright[values.browser].executablePath(),
      customExecutable: Boolean(executablePath), dependencies: Object.fromEntries(await Promise.all(["vite", "playwright", "zod"].map(async (name) =>
        [name, JSON.parse(await readFile(require.resolve(name + "/package.json"), "utf8")).version]))),
      verifierSha256: Object.fromEntries(await Promise.all([
        "scripts/verify-studio-service-worker-manuscript.mjs", "scripts/lib/service-worker-manuscript-fixture.mjs",
        "scripts/verify-studio-service-worker-deploy-boundary.mjs", "scripts/verify-studio-service-worker-update-flow.mjs",
      ].map(async (source) => [source, hash(await readFile(path.resolve(root, source)))]))),
      sourceSha256: { ...client.sourceSha256, ...Object.fromEntries(await Promise.all(manuscriptSources.map(async (source) => [source, hash(await readFile(path.resolve(root, source)))]))) },
      clientSha256: hash(client.code), workerBuilds: Object.fromEntries(["a", "b"].map((version) =>
        [version, { manifest: makeManifest(version), sha256: hash(bundles[version]) }])),
    });
    for (const name of selected) {
      const result = await runScenario(name, playwright[values.browser], { headless: true, timeout: timeoutMs, executablePath }, bundles, client.code, timeoutMs);
      report.browserVersion ??= result.browserVersion;
      report.scenarios.push(result);
      await checkpoint();
      console.log((result.status === "passed" ? "통과: " : "실패: ") + name + (result.error ? " — " + result.error : ""));
    }
    report.status = report.scenarios.every((item) => item.status === "passed") ? "passed" : "failed";
  } catch (error) {
    report.status = "failed";
    report.error = error instanceof Error ? error.message : String(error);
    console.error("원고 전환 검증 실패: " + report.error);
  } finally {
    report.finishedAt = new Date().toISOString();
    await checkpoint();
  }
  console.log(values.browser + ": " + report.scenarios.filter((item) => item.status === "passed").length + "/" + selected.length + " 통과");
  if (report.status !== "passed") process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error("원고 전환 검사 입력 오류: " + error.message); process.exitCode = 1; });
}
