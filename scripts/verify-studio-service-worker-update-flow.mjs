#!/usr/bin/env node
/** 실제 업데이트 UI와 저장 안전 레지스트리를 A/B 워커 전환에 연결하는 로컬 검사다. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { bundleWorkers, createFixtureServer, makeManifest } from "./verify-studio-service-worker-deploy-boundary.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const registrationSource = "apps/web/src/app/service-worker/studio-service-worker-registration.ts";
const safetySource = "apps/web/src/domains/creator/studio-update-safety.ts";
export const updateFlowScenarios = ["later", "save-gated-apply"];
const unsafeReasons = ["unsaved-work", "save-in-progress", "sync-pending"];
const scope = "loopback; actual product worker, update UI and safety registry; synthetic page; excludes full Studio, manuscript durability and device WebViews";

/** 오류를 기대한 import 실패를 사용자 복구 성공으로 집계하지 않는다. */
export function assertUpdateFlowEvidence(evidence) {
  assert.ok(updateFlowScenarios.includes(evidence.name), "지원하지 않는 업데이트 흐름이다");
  assert.equal(evidence.before.controllerBuild, "boundary-a", "기존 문서는 A 워커가 제어해야 한다");
  assert.equal(evidence.before.waitingBuild, "boundary-b", "실제로 다른 B 빌드가 대기해야 한다");
  assert.equal(evidence.before.documentBuild, "a", "기존 문서를 전환 전에 새로 열면 안 된다");
  assert.equal(evidence.before.navigationCount, 1, "전환 전에는 최초 문서 한 번만 열어야 한다");
  assert.equal(evidence.before.promptVisible, true, "실제 업데이트 안내를 통해 흐름을 시작해야 한다");
  assert.equal(evidence.before.lazyCached, false, "미로딩 lazy 청크는 전환 전에 캐시하면 안 된다");
  assert.deepEqual(evidence.pageErrors, [], "업데이트 흐름에 페이지 오류가 없어야 한다");
  if (evidence.name === "later") {
    assert.equal(evidence.after.controllerBuild, "boundary-a", "나중에는 기존 A 제어권을 유지해야 한다");
    assert.equal(evidence.after.waitingBuild, "boundary-b", "나중에는 B를 대기 상태로 유지해야 한다");
    assert.equal(evidence.after.documentBuild, "a");
    assert.equal(evidence.after.navigationCount, 1, "나중에는 자동 새로고침을 실행하면 안 된다");
    assert.equal(evidence.after.promptVisible, false, "나중에 동작으로 안내가 닫혀야 한다");
    assert.deepEqual(evidence.lazyImport, { ok: true, build: "a" }, "구 lazy 청크는 실제로 실행되어야 한다");
    assert.equal(evidence.lazyResponse?.status, 200);
    assert.match(evidence.lazyResponse?.contentType ?? "", /^(?:application|text)\/javascript(?:;|$)/u);
  } else {
    assert.deepEqual(evidence.blocked.map((check) => check.reason), unsafeReasons, "미저장·저장 중·동기화 중을 모두 검사해야 한다");
    for (const check of [...evidence.blocked, evidence.staleSafetyClick]) {
      assert.equal(check.disabled, true, "안전하지 않은 상태에서 실제 적용 버튼이 비활성화돼야 한다");
      assert.equal(check.controllerBuild, "boundary-a");
      assert.equal(check.waitingBuild, "boundary-b");
      assert.equal(check.navigationCount, 1, "저장 안전 검사 전에 새로고침하면 안 된다");
    }
    assert.ok(evidence.blocked.every((check) => check.apiRejected === true), "공개 적용 API도 안전 상태를 다시 검사해야 한다");
    assert.equal(evidence.after.controllerBuild, "boundary-b", "실제 적용 버튼으로 B 워커가 활성화돼야 한다");
    assert.equal(evidence.after.documentBuild, "b", "새로고침 후 새 B 앱 셸이 실행돼야 한다");
    assert.equal(evidence.after.waitingBuild, null);
    assert.equal(evidence.after.navigationCount, 2, "안전 상태의 업데이트는 새로고침 한 번으로 끝나야 한다");
  }
}

async function bundleUpdateClient() {
  const { build } = await import("vite");
  const virtualId = "virtual:studio-update-flow";
  const source = `
import { registerStudioServiceWorker } from ${JSON.stringify(path.resolve(root, registrationSource))};
import { registerStudioUpdateSafetySource, refreshStudioUpdateSafety } from ${JSON.stringify(path.resolve(root, safetySource))};
let snapshot = { safe: true };
registerStudioUpdateSafetySource("deployment-fixture", () => snapshot);
globalThis.__studioUpdateFlowFixture = {
  setSafety(reason, notify = true) {
    snapshot = reason ? { safe: false, reason, message: "검증 중: " + reason, pendingCount: 1 } : { safe: true };
    if (notify) refreshStudioUpdateSafety();
  },
};
registerStudioServiceWorker();
`;
  const built = await build({
    configFile: false, envDir: false, root, logLevel: "error", publicDir: false,
    plugins: [{ name: "studio-update-flow-fixture", resolveId: (id) => id === virtualId ? `\0${id}` : null,
      load: (id) => id === `\0${virtualId}` ? source : null }],
    build: { write: false, emptyOutDir: false, copyPublicDir: false, sourcemap: false, minify: false,
      rollupOptions: { input: virtualId, output: { format: "iife", name: "studioUpdateFlow", entryFileNames: "update-client.js" } } },
  });
  const chunks = (Array.isArray(built) ? built : [built]).flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
  assert.equal(chunks.length, 1, "실제 등록·안전 레지스트리를 한 번만 번들해야 한다");
  return chunks[0].code;
}

export async function inspect(page, kind) {
  return page.evaluate(async (target) => {
    const registration = await navigator.serviceWorker.getRegistration();
    const worker = target === "controller" ? navigator.serviceWorker.controller : registration?.waiting;
    if (!worker) return null;
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => { channel.port1.close(); reject(new Error("워커 응답 4초 제한 초과")); }, 4_000);
      channel.port1.onmessage = (event) => { clearTimeout(timer); channel.port1.close(); resolve(event.data?.buildId ?? null); };
      worker.postMessage({ type: "toonstudio-sw:inspect" }, [channel.port2]);
    });
  }, kind);
}

export async function snapshot(page, navigations) {
  const state = {
    controllerBuild: await inspect(page, "controller"), waitingBuild: await inspect(page, "waiting"),
    documentBuild: await page.evaluate(() => window.fixtureBuild),
    promptVisible: await page.locator("#toonstudio-sw-update").count() > 0,
  };
  return { ...state, navigationCount: navigations.length };
}

export async function waitForWorkerBuild(page, kind, buildId) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (await inspect(page, kind) === buildId) return;
    await page.waitForTimeout(50);
  }
  throw new Error(`${kind} 워커 ${buildId} 확인 10초 제한 초과`);
}

async function runScenario(name, browser, bundles, client, timeoutMs) {
  const fixture = await createFixtureServer(bundles);
  const context = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 390, height: 664 } });
  await context.addInitScript({ content: `addEventListener("DOMContentLoaded", () => { ${client}\n }, { once: true });` });
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  page.setDefaultNavigationTimeout(timeoutMs);
  const evidence = { name, phase: "initial-load", pageErrors: [], responses: [], navigations: [] };
  page.on("pageerror", (error) => evidence.pageErrors.push(error.message));
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) evidence.navigations.push(frame.url()); });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith("/assets/")) evidence.responses.push({ path: url.pathname,
      status: response.status(), contentType: response.headers()["content-type"] ?? null, fromServiceWorker: response.fromServiceWorker() });
  });
  let timer;
  try {
    await Promise.race([(async () => {
      await page.goto(fixture.origin, { waitUntil: "load" });
      await page.waitForFunction(() => window.fixtureBuild === "a" && navigator.serviceWorker.controller?.state === "activated");
      assert.equal(await inspect(page, "controller"), "boundary-a");
      const lazyCached = await page.evaluate(async () => {
        for (const name of await caches.keys()) if (await (await caches.open(name)).match("/assets/lazy-a.js")) return true;
        return false;
      });
      fixture.state.version = "b";
      fixture.state.oldMode = "retained";
      evidence.phase = "install-b";
      await page.evaluate(async () => { const registration = await navigator.serviceWorker.getRegistration(); await registration.update(); });
      await page.waitForFunction(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting)
        && Boolean(document.getElementById("toonstudio-sw-update")?.shadowRoot?.querySelector(".apply")));
      await waitForWorkerBuild(page, "waiting", "boundary-b");
      evidence.before = { ...await snapshot(page, evidence.navigations), lazyCached };
      const prompt = page.locator("#toonstudio-sw-update");
      const apply = prompt.locator(".apply");
      if (name === "later") {
        evidence.phase = "later";
        await prompt.getByRole("button", { name: "나중에", exact: true }).click();
        evidence.lazyImport = await page.evaluate(async (lazyChunkPath) => {
          try { const loaded = await import(lazyChunkPath); return { ok: true, build: loaded.build }; }
          catch (error) { return { ok: false, error: String(error) }; }
        }, "/assets/lazy-a.js");
        evidence.lazyResponse = evidence.responses.findLast((item) => item.path === "/assets/lazy-a.js") ?? null;
        await page.waitForTimeout(1_700);
        evidence.after = await snapshot(page, evidence.navigations);
      } else {
        evidence.phase = "blocked-update";
        evidence.blocked = [];
        for (const reason of unsafeReasons) {
          await page.evaluate((next) => window.__studioUpdateFlowFixture.setSafety(next), reason);
          const apiRejected = await page.evaluate(async () => {
            try { await window.__toonspectrumServiceWorker.applyUpdate(); return false; }
            catch (error) { return String(error).includes("studio-update-blocked:"); }
          });
          evidence.blocked.push({ reason, apiRejected, disabled: await apply.isDisabled(), ...await snapshot(page, evidence.navigations) });
        }
        // DOM 갱신 직후 다시 미저장 상태가 된 경우도 실제 click handler가 재검사해야 한다.
        await page.evaluate(() => {
          window.__studioUpdateFlowFixture.setSafety(null);
          window.__studioUpdateFlowFixture.setSafety("unsaved-work", false);
          document.getElementById("toonstudio-sw-update").shadowRoot.querySelector(".apply").click();
        });
        evidence.staleSafetyClick = { disabled: await apply.isDisabled(), ...await snapshot(page, evidence.navigations) };
        await page.evaluate(() => window.__studioUpdateFlowFixture.setSafety(null));
        evidence.phase = "apply-navigation";
        await Promise.all([page.waitForNavigation({ waitUntil: "load" }), apply.click()]);
        evidence.phase = "new-document";
        await page.waitForFunction(() => window.fixtureBuild === "b" && navigator.serviceWorker.controller?.state === "activated");
        // 취소 피드백 타이머가 지난 뒤에도 새 문서가 추가로 다시 열리지 않아야 한다.
        await page.waitForTimeout(1_700);
        evidence.after = await snapshot(page, evidence.navigations);
      }
      assertUpdateFlowEvidence(evidence);
      evidence.phase = "complete";
    })(), new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`업데이트 흐름 ${timeoutMs}ms 제한 초과`)), timeoutMs); })]);
    evidence.status = "passed";
  } catch (error) {
    evidence.status = "failed";
    evidence.error = error instanceof Error ? error.message : String(error);
    let diagnosticTimer;
    evidence.stateAtFailure = await Promise.race([page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return { documentBuild: window.fixtureBuild ?? null, readyState: document.readyState,
        bodyText: document.body?.innerText ?? "", controller: navigator.serviceWorker.controller?.state ?? null,
        active: registration?.active?.state ?? null, waiting: registration?.waiting?.state ?? null };
    }).catch((failure) => ({ error: String(failure) })),
    new Promise((resolve) => { diagnosticTimer = setTimeout(() => resolve({ error: "실패 상태 조회 2초 제한 초과" }), 2_000); })]);
    clearTimeout(diagnosticTimer);
  } finally {
    clearTimeout(timer);
    evidence.serverRequests = [...fixture.requests];
    await context.close();
    await fixture.close();
  }
  return evidence;
}

async function main() {
  const { values } = parseArgs({ options: {
    browser: { type: "string", default: "webkit" }, report: { type: "string" },
    "timeout-ms": { type: "string", default: "30000" }, "executable-path": { type: "string" }, help: { type: "boolean" },
  } });
  if (values.help) {
    console.log("로컬 실제 업데이트 UI 검사: node scripts/verify-studio-service-worker-update-flow.mjs [--browser webkit|chromium] [--timeout-ms 30000] [--executable-path /path/to/browser] [--report /tmp/sw-update.json]\n실제 등록 UI·저장 안전 레지스트리와 A/B 워커를 사용한다. 전체 Studio·원고 영속성·실기기 WebView·운영 배포 검사가 아니다.");
    return;
  }
  assert.ok(["webkit", "chromium"].includes(values.browser), "--browser는 webkit 또는 chromium이어야 한다");
  const timeoutMs = Number(values["timeout-ms"]);
  assert.ok(Number.isSafeInteger(timeoutMs) && timeoutMs >= 1_000 && timeoutMs <= 120_000, "--timeout-ms는 1000~120000 사이 정수여야 한다");
  const report = { schema: "toonstudio.sw-update-flow/1", scope, engine: values.browser, status: "running", scenarios: [] };
  const checkpoint = async () => {
    if (!values.report) return;
    const output = path.resolve(values.report);
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  };
  let browser;
  try {
    const bundles = await bundleWorkers();
    const client = await bundleUpdateClient();
    const playwright = await import("playwright");
    const executablePath = values["executable-path"] ? path.resolve(values["executable-path"]) : undefined;
    browser = await playwright[values.browser].launch({ headless: true, timeout: timeoutMs, executablePath });
    const require = createRequire(import.meta.url);
    Object.assign(report, {
      gitHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
      browserVersion: browser.version(),
      executablePath: executablePath ?? playwright[values.browser].executablePath(), customExecutable: Boolean(executablePath),
      dependencies: Object.fromEntries(await Promise.all(["vite", "playwright"].map(async (name) => [name, JSON.parse(await readFile(require.resolve(`${name}/package.json`), "utf8")).version]))),
      sourceSha256: Object.fromEntries(await Promise.all([registrationSource, safetySource].map(async (source) => [source, createHash("sha256").update(await readFile(path.resolve(root, source))).digest("hex")]))),
      clientSha256: createHash("sha256").update(client).digest("hex"),
      workerBuilds: Object.fromEntries(["a", "b"].map((version) => [version, { manifest: makeManifest(version), sha256: createHash("sha256").update(bundles[version]).digest("hex") }])),
    });
    for (const name of updateFlowScenarios) {
      const result = await runScenario(name, browser, bundles, client, timeoutMs);
      report.scenarios.push(result);
      await checkpoint();
      console.log(`${result.status === "passed" ? "통과" : "실패"}: ${name}${result.error ? ` — ${result.error}` : ""}`);
    }
    report.status = report.scenarios.length === updateFlowScenarios.length && report.scenarios.every((item) => item.status === "passed") ? "passed" : "failed";
  } catch (error) {
    report.status = "failed";
    report.error = error instanceof Error ? error.message : String(error);
    console.error(`업데이트 흐름 검증 실패: ${report.error}\n의존성과 브라우저를 준비한 뒤 다시 실행하세요.`);
  } finally {
    await browser?.close();
    await checkpoint();
  }
  if (report.status !== "passed") process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`업데이트 흐름 검증 실패: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
}
