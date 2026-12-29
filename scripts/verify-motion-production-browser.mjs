#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createLogger, createServer } from "vite";
import { verifyMotionWorkflowExport } from "./verify-motion-workflow-export.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "artifacts/motion-production-browser");
const evidence = { status: "running", scope: "실제 컴포넌트·정본 CSS, 인증·외부 API·미디어 저장소는 모의 경계", screens: [], errors: [], paidRequests: 0 };
await mkdir(output, { recursive: true });
let serverLog = "";
const logger = createLogger();
const record = (write) => (message, options) => {
  serverLog = (serverLog + message + "\n").slice(-16000);
  write(message, options);
};
let server;
let browser;
let failureStage = "server-create";

// CI exposes only a fixed diagnostic category. Detailed errors remain in the report artifact.
function publicFailureCode(error) {
  if (error instanceof assert.AssertionError) return "assertion";
  if (!(error instanceof Error)) return "unknown";
  if (error.name === "TimeoutError") return "timeout";
  if (error.name === "TypeError") return "type-error";
  if (error.name === "SyntaxError") return "syntax-error";
  switch (error.code) {
    case "ENOENT": return "missing-file";
    case "EACCES": case "EPERM": return "permission-error";
    case "EADDRINUSE": return "port-in-use";
    case "ERR_MODULE_NOT_FOUND": return "missing-module";
    default: return "runtime-error";
  }
}

async function checkScreen(page, name) {
  failureStage = `screen-${name}-geometry`;
  const geometry = await page.evaluate(() => {
    const visible = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden";
    const controls = [...document.querySelectorAll("button, summary, select, input:not([type=checkbox]):not([type=radio]), textarea")].filter(visible);
    const small = controls.flatMap((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width + 0.5 < 44 || rect.height + 0.5 < 44 ? [{ label: element.textContent?.trim().slice(0,80), width: rect.width, height: rect.height }] : [];
    });
    for (const input of [...document.querySelectorAll("input[type=checkbox], input[type=radio]")].filter(visible)) {
      const areas = [input, ...input.labels].filter(visible).map((element) => element.getBoundingClientRect());
      if (!areas.some((area) => area.width + 0.5 >= 44 && area.height + 0.5 >= 44)) small.push({ label: input.getAttribute("aria-label") ?? input.labels[0]?.textContent?.trim().slice(0,80), width: input.offsetWidth, height: input.offsetHeight });
    }
    const overflow = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth;
    const brokenImages = [...document.images].filter((image) => visible(image) && (!image.complete || image.naturalWidth === 0)).length;
    const escaped = controls.filter((element) => { const box = element.getBoundingClientRect(); return box.left < -1 || box.right > window.innerWidth + 1; }).length;
    return { overflow, brokenImages, small, escaped };
  });
  failureStage = `screen-${name}-accessibility`;
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const violations = axe.violations.map((item) => ({ id: item.id, impact: item.impact, nodes: item.nodes.map((node) => node.target) }));
  evidence.screens.push({ name, ...geometry, violations });
  failureStage = `screen-${name}-screenshot`;
  await page.screenshot({ path: path.join(output, name + ".png"), fullPage: true });
  failureStage = `screen-${name}-assertions`;
  assert.equal(geometry.overflow, 0, `${name}: 가로 넘침이 있습니다.`);
  assert.equal(geometry.brokenImages, 0, `${name}: 깨진 이미지가 있습니다.`);
  assert.equal(geometry.escaped, 0, `${name}: 화면 밖으로 벗어난 입력이 있습니다.`);
  assert.deepEqual(geometry.small, [], `${name}: 44px 미만의 입력 영역이 있습니다.`);
  assert.deepEqual(violations, [], `${name}: 접근성 위반이 있습니다.`);
}

try {
  server = await createServer({
    configFile: path.join(root, "config/vite/vite.motion-production.config.mts"),
    customLogger: { ...logger, info: record(logger.info), warn: record(logger.warn), warnOnce: record(logger.warnOnce), error: record(logger.error) },
    server: { host: "127.0.0.1", port: 0, strictPort: true, watch: null, hmr: false },
  });
  failureStage = "server-listen";
  await server.listen();
  const address = server.httpServer?.address();
  assert.ok(address && typeof address !== "string", "미디어 제작 검증 서버의 주소를 확인하지 못했습니다.");
  const origin = `http://127.0.0.1:${address.port}`;
  serverLog += `미디어 제작 검증 서버: ${origin}\n`;
  const executablePath = process.env.MOTION_CHROMIUM_EXECUTABLE;
  // 메모리가 작은 로컬 검증기는 뷰포트마다 별도 프로세스를 쓴다. CI에서는 기본 Chromium 실행 옵션을 유지한다.
  const singleProcess = Boolean(executablePath) && process.env.MOTION_CHROMIUM_SINGLE_PROCESS === "1";
  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
    failureStage = `browser-${viewport.width}-launch`;
    browser ??= await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      ...(singleProcess ? { args: ["--disable-gpu", "--disable-dev-shm-usage", "--disable-extensions", "--single-process", "--no-zygote"] } : {}),
    });
    failureStage = `browser-${viewport.width}-context`;
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.on("pageerror", (error) => evidence.errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") evidence.errors.push(message.text()); });
    page.on("response", (response) => { if (response.status() >= 400) evidence.errors.push(`${response.status()} ${response.url()}`); });
    page.on("requestfailed", (request) => evidence.errors.push(`전송 실패: ${request.url()} ${request.failure()?.errorText ?? "unknown"}`));
    await page.route("**/*", async (route) => {
      if (new URL(route.request().url()).origin === origin) await route.continue();
      else { evidence.errors.push("검증 중 예상하지 않은 외부 요청: " + route.request().url()); await route.abort(); }
    });
    await page.route("**/api/studio-ai/motion/**", async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname.endsWith("/requests")) {
        evidence.paidRequests += 1;
        await route.fulfill({ json: { id: "123", kind: "video", traceId: "browser-fixture" } });
      } else if (pathname.includes("/catalog/")) {
        const kind = pathname.split("/").at(-1);
        await route.fulfill({ json: { kind, data: { catalog: kind, items: [], page: 1, pageSize: 100, total: 0 }, traceId: "browser-fixture" } });
      } else {
        await route.fulfill({ json: { id: "123", kind: "video", state: "running", traceId: "browser-fixture" } });
      }
    });
    failureStage = `browser-${viewport.width}-navigation`;
    await page.goto(origin + "/apps/web/tools/motion-production/", { waitUntil: "networkidle" });
    failureStage = `browser-${viewport.width}-heading`;
    await expect(page.getByRole("heading", { name: "영상 제작 워크벤치" })).toBeVisible();
    for (const appearance of ["dark", "light", "contrast"]) {
      failureStage = `browser-${viewport.width}-${appearance}-appearance`;
      await page.emulateMedia({ colorScheme: appearance === "light" ? "light" : "dark", contrast: appearance === "contrast" ? "more" : "no-preference" });
      await page.evaluate((mode) => {
        document.documentElement.dataset.theme = mode === "light" ? "light" : "dark";
        document.documentElement.dataset.contrast = mode === "contrast" ? "more" : "normal";
      }, appearance);
      await page.getByRole("tab", { name: "바로 제작", exact: true }).click();
      await checkScreen(page, `${viewport.width}-${appearance}-production`);
      failureStage = `browser-${viewport.width}-${appearance}-workflow-tab`;
      await page.getByRole("tab", { name: "제작 흐름", exact: true }).click();
      await checkScreen(page, `${viewport.width}-${appearance}-workflow`);
    }
    failureStage = `browser-${viewport.width}-portrait-mode`;
    await page.getByRole("tab", { name: "바로 제작", exact: true }).click();
    await page.getByRole("button", { name: "말하는 인물", exact: true }).click();
    await checkScreen(page, `${viewport.width}-portrait-inputs`);
    failureStage = `browser-${viewport.width}-reference-mode`;
    await page.getByRole("button", { name: "참조로 영상", exact: true }).click();
    await checkScreen(page, `${viewport.width}-reference-inputs`);
    failureStage = `browser-${viewport.width}-music-mode`;
    await page.getByRole("button", { name: "뮤직비디오", exact: true }).click();
    await expect(page.getByLabel("음악 ID *", { exact: true })).toBeVisible();
    await checkScreen(page, `${viewport.width}-music-video`);
    failureStage = `browser-${viewport.width}-music-guard`;
    await expect(page.getByRole("button", { name: "내 음악 보관함 열기", exact: true })).toBeDisabled();
    failureStage = `browser-${viewport.width}-property-mode`;
    await page.getByRole("button", { name: "부동산 투어", exact: true }).click();
    await expect(page.getByLabel("매물 사진 목록 *", { exact: true })).toBeVisible();
    await checkScreen(page, `${viewport.width}-property-tour`);
    failureStage = `browser-${viewport.width}-workflow-handoff`;
    await expect(page.getByRole("button", { name: "이 설정으로 한 번 생성", exact: true })).toBeDisabled();
    await page.getByRole("tab", { name: "제작 흐름", exact: true }).click();
    const before = evidence.paidRequests;
    await page.getByRole("button", { name: "선택 경로 계획", exact: true }).click();
    await page.getByRole("button", { name: "영상 생성 · 워크벤치에 준비", exact: true }).click();
    await expect(page.getByRole("tab", { name: "바로 제작", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "바로 제작", exact: true })).toBeFocused();
    await expect(page.getByRole("textbox", { name: "장면·움직임 설명 *", exact: true })).toHaveValue("인물이 창밖의 비를 바라보고 카메라가 천천히 다가간다.");
    assert.equal(evidence.paidRequests, before, "흐름 준비가 유료 요청을 자동 접수했어요.");
    failureStage = `browser-${viewport.width}-explicit-fixture-request`;
    await page.getByLabel("API 키", { exact: true }).fill("fixture-only-motion-key");
    await page.getByRole("button", { name: "키 사용", exact: true }).click();
    // 키 연결은 공급자 원본 식별자 재사용을 막기 위해 입력을 초기화한다.
    await page.getByRole("textbox", { name: "장면·움직임 설명 *", exact: true }).fill("창밖으로 비가 내리는 장면");
    await page.getByLabel("선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요.", { exact: true }).check();
    await page.getByRole("button", { name: "이 설정으로 한 번 생성", exact: true }).click();
    await expect(page.getByRole("heading", { name: / · 대기 중$/u })).toBeVisible();
    assert.equal(evidence.paidRequests, before + 1, "명시 실행 한 번에 요청이 여러 번 접수됐어요.");
    await expect(page.getByRole("button", { name: "이 설정으로 한 번 생성", exact: true })).toBeDisabled();
    if (viewport.width === 1440) {
      failureStage = "browser-1440-workflow-export";
      await verifyMotionWorkflowExport(page);
      assert.equal(evidence.paidRequests, before + 1, "형식 변환이 새 생성 요청을 보내면 안 됩니다.");
    }
    failureStage = `browser-${viewport.width}-image-decoder`;
    const decoder = await page.evaluate(async (modulePath) => {
      const module = await import(modulePath);
      const canvas = document.createElement("canvas"); canvas.width = 2; canvas.height = 2;
      const drawing = canvas.getContext("2d"); if (!drawing) throw new Error("2D canvas unavailable"); drawing.fillRect(0, 0, 2, 2);
      const original = await new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG unavailable")), "image/png"));
      const valid = await module.validateMotionArtifact(original, "image");
      let damagedRejected = false;
      try { await module.validateMotionArtifact(new Blob([new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0])], { type: "image/png" }), "image"); }
      catch { damagedRejected = true; }
      return { valid, damagedRejected };
    }, "/apps/web/src/domains/creator/generative/motion-production-client.ts");
    assert.deepEqual(decoder, { valid: "image/png", damagedRejected: true }, "이미지 디코더가 손상된 원본을 받아들였어요.");
    failureStage = `browser-${viewport.width}-close`;
    await context.close();
    if (singleProcess) { await browser.close(); browser = undefined; }
  }
  failureStage = "browser-error-summary";
  assert.deepEqual(evidence.errors, [], "브라우저 또는 네트워크 오류가 있습니다.");
  evidence.status = "passed";
  console.log(`미디어 제작 브라우저 검사 통과: ${evidence.screens.length}개 화면, 두 뷰포트의 명시 접수·이미지 디코더와 데스크톱 영상 변환 확인`);
} catch (error) {
  evidence.status = "failed";
  evidence.errors.push(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
  console.error(`[motion-browser] failed stage=${failureStage} code=${publicFailureCode(error)} screens=${evidence.screens.length}`);
  console.error("미디어 제작 브라우저 검증이 완료되지 않았어요. artifacts/motion-production-browser/report.json을 확인한 뒤 pnpm exec playwright install chromium --with-deps 및 이 스크립트를 다시 실행하세요.");
} finally {
  await browser?.close();
  await server?.close();
  await writeFile(path.join(output, "report.json"), JSON.stringify(evidence, null, 2) + "\n");
  await writeFile(path.join(output, "server.log"), serverLog);
}
