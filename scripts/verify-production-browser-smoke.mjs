#!/usr/bin/env node
/**
 * 운영·로컬 프리뷰 공통 실브라우저 무결함 스모크 검증 스크립트.
 * 데스크톱(1440x900)·모바일(375x812)에서 COOP/COEP 격리, 가로 오버플로,
 * 깨진 이미지, 콘솔/페이지/HTTP 오류 및 선택적 Memory64 WASM 계약을 점검한다.
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_ROUTES = Object.freeze(["/studio/bg3d", "/studio/character"]);
export const DEFAULT_WASM_PATH = "/wasm/studio-wasm64-scene3d-kernels-memory64.wasm";
export const VIEWPORTS = Object.freeze([
  Object.freeze({ name: "desktop", width: 1440, height: 900 }),
  Object.freeze({ name: "mobile", width: 375, height: 812 }),
]);

const requireFromScript = createRequire(import.meta.url);

function readValue(argv, index, flag) {
  const token = argv[index];
  const eq = token.indexOf("=");
  if (eq >= 0) return [token.slice(eq + 1), index];
  const next = argv[index + 1];
  if (next === undefined || next.startsWith("--")) throw new Error(`${flag} 옵션 값이 필요합니다.`);
  return [next, index + 1];
}

export function parseSmokeArgs(argv = process.argv.slice(2)) {
  const values = { url: "", routes: "", expectWasmExports: "0", wasmPath: DEFAULT_WASM_PATH };
  let json = false;
  let help = false;
  const flagMap = { "--url": "url", "--routes": "routes", "--expect-wasm-exports": "expectWasmExports", "--wasm-path": "wasmPath" };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const flag = token.includes("=") ? token.slice(0, token.indexOf("=")) : token;
    if (flag === "--help" || flag === "-h") help = true;
    else if (flag === "--json") json = true;
    else if (Object.hasOwn(flagMap, flag)) [values[flagMap[flag]], i] = readValue(argv, i, flag);
    else throw new Error(`알 수 없는 옵션입니다: ${token}`);
  }
  if (help) return { help: true, url: "", routes: [...DEFAULT_ROUTES], expectWasmExports: 0, wasmPath: values.wasmPath, json };
  if (!values.url.trim()) throw new Error("--url 옵션이 필요합니다.");
  let parsed;
  try { parsed = new URL(values.url.trim()); } catch { throw new Error(`유효하지 않은 URL입니다: ${values.url}`); }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error(`http/https URL만 허용됩니다: ${values.url}`);
  const url = `${parsed.origin}${parsed.pathname.replace(/\/+$/u, "")}`;
  const routes = values.routes ? values.routes.split(",").map((entry) => entry.trim()).filter(Boolean) : [...DEFAULT_ROUTES];
  if (routes.length === 0) throw new Error("--routes에는 최소 1개 경로가 필요합니다.");
  for (const route of routes) {
    if (!route.startsWith("/") || /\s/u.test(route)) throw new Error(`경로는 '/'로 시작하고 공백이 없어야 합니다: ${route}`);
  }
  if (!/^\d+$/u.test(values.expectWasmExports.trim())) throw new Error(`--expect-wasm-exports는 0 이상의 정수여야 합니다: ${values.expectWasmExports}`);
  const expectWasmExports = Number(values.expectWasmExports.trim());
  if (!Number.isSafeInteger(expectWasmExports) || expectWasmExports < 0) throw new Error(`--expect-wasm-exports 값이 허용 범위를 벗어났습니다: ${values.expectWasmExports}`);
  if (!values.wasmPath.startsWith("/") || /\s/u.test(values.wasmPath)) throw new Error(`--wasm-path는 '/'로 시작하고 공백이 없어야 합니다: ${values.wasmPath}`);
  return { help: false, url, routes, expectWasmExports, wasmPath: values.wasmPath, json };
}

export function evaluateSmokeReport(report) {
  const failures = [];
  const checks = Array.isArray(report?.checks) ? report.checks : [];
  if (checks.length === 0) failures.push("스모크 점검 결과가 비어 있습니다.");
  for (const check of checks) {
    const label = `${check?.viewport ?? "unknown"} ${check?.route ?? "unknown"}`;
    if (check?.navigationError) failures.push(`${label}: 이동 실패 (${check.navigationError})`);
    if (check?.crossOriginIsolated !== true) failures.push(`${label}: crossOriginIsolated !== true`);
    const validWidths = typeof check?.scrollWidth === "number" && typeof check?.innerWidth === "number";
    if (!validWidths || check.scrollWidth > check.innerWidth) failures.push(`${label}: 가로 오버플로 (${check?.scrollWidth} > ${check?.innerWidth})`);
    for (const [field, name] of [["brokenImages", "깨진 이미지"], ["consoleErrors", "console.error"], ["pageErrors", "pageerror"], ["httpErrors", "HTTP >= 400 응답"]]) {
      const items = check?.[field];
      if (!Array.isArray(items)) failures.push(`${label}: ${name} 결과 형식 오류`);
      else if (items.length > 0) failures.push(`${label}: ${name} ${items.length}건 (${items.slice(0, 3).join(", ")})`);
    }
  }
  const expected = report?.expectWasmExports ?? 0;
  if (expected > 0) {
    const wasm = report?.wasm;
    if (!wasm || wasm.ok !== true) failures.push(`WASM 검증 실패: ${wasm?.error ?? "결과 없음"}`);
    else {
      if (wasm.pointerWidthBits !== 64) failures.push(`WASM 포인터 폭 불일치: ${wasm.pointerWidthBits} (기대값 64)`);
      if (wasm.abiVersion !== 1) failures.push(`WASM ABI 버전 불일치: ${wasm.abiVersion} (기대값 1)`);
      if (typeof wasm.exportCount !== "number" || wasm.exportCount < expected) failures.push(`WASM export 수 부족: ${wasm.exportCount} (기대값 >= ${expected})`);
    }
  }
  return { ok: failures.length === 0, failures, summary: { totalChecks: checks.length, failedChecks: failures.length, wasmChecked: expected > 0 } };
}

async function probeWasm(page, wasmPath) {
  return page.evaluate(async (targetPath) => {
    try {
      const response = await fetch(targetPath);
      if (!response.ok) return { ok: false, status: response.status, error: `HTTP ${response.status}` };
      const { instance: { exports: mod } } = await WebAssembly.instantiateStreaming(response);
      const numExport = (key) => (typeof mod[key] === "function" ? Number(mod[key]()) : null);
      return { ok: true, status: response.status, exportCount: Object.keys(mod).length, pointerWidthBits: numExport("wasm_pointer_width_bits"), abiVersion: numExport("wasm_scene3d_kernels_abi_version") };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }, wasmPath);
}

async function inspectRoute(page, targetUrl, viewportName, route, needWasm, wasmPath) {
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  const onConsole = (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); };
  const onPageError = (err) => pageErrors.push(err.message);
  const onResponse = (res) => { if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`); };
  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("response", onResponse);
  let navigationError = "";
  let state = { crossOriginIsolated: false, scrollWidth: 0, innerWidth: 0, brokenImages: [] };
  let wasm = null;
  try {
    try { await page.goto(targetUrl, { waitUntil: "load", timeout: 45_000 }); }
    catch (error) { navigationError = error instanceof Error ? error.message : String(error); }
    if (!navigationError) {
      try {
        state = await page.evaluate(async () => {
          const pending = [...document.images].filter((img) => !img.complete);
          if (pending.length > 0) {
            const done = (img) => new Promise((r) => { img.addEventListener("load", r, { once: true }); img.addEventListener("error", r, { once: true }); });
            await Promise.race([Promise.all(pending.map(done)), new Promise((r) => setTimeout(r, 5000))]);
          }
          const brokenImages = [...document.querySelectorAll("img")]
            .filter((img) => {
              const s = window.getComputedStyle(img);
              const b = img.getBoundingClientRect();
              return s.display !== "none" && s.visibility !== "hidden" && Number.parseFloat(s.opacity || "1") > 0 && b.width > 0 && b.height > 0 && img.complete && img.naturalWidth === 0;
            })
            .map((img) => img.currentSrc || img.getAttribute("src") || "(empty)");
          return { crossOriginIsolated: window.crossOriginIsolated === true, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, brokenImages };
        });
      } catch (error) {
        navigationError = error instanceof Error ? error.message : String(error);
      }
    }
  } finally {
    page.off("console", onConsole);
    page.off("pageerror", onPageError);
    page.off("response", onResponse);
  }
  if (needWasm && !navigationError) {
    wasm = await probeWasm(page, wasmPath);
  }
  return { check: { viewport: viewportName, route, navigationError, ...state, consoleErrors, pageErrors, httpErrors }, wasm };
}

async function runBrowserSmoke(options) {
  const { chromium } = requireFromScript("playwright");
  const checks = [];
  let wasm = null;
  const browser = await chromium.launch();
  try {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
      try {
        for (const route of options.routes) {
          const page = await context.newPage();
          try {
            const result = await inspectRoute(page, `${options.url}${route}`, vp.name, route, options.expectWasmExports > 0 && wasm === null, options.wasmPath);
            checks.push(result.check);
            if (result.wasm !== null) wasm = result.wasm;
          } finally { await page.close(); }
        }
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  return { url: options.url, routes: options.routes, expectWasmExports: options.expectWasmExports, wasmPath: options.wasmPath, checks, wasm };
}

async function main() {
  const options = parseSmokeArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write("사용법: node scripts/verify-production-browser-smoke.mjs --url <http|https> [--routes /studio/bg3d,/studio/character] [--expect-wasm-exports N] [--wasm-path /wasm/...] [--json]\n");
    return;
  }
  const report = await runBrowserSmoke(options);
  const verdict = evaluateSmokeReport(report);
  if (options.json) process.stdout.write(`${JSON.stringify({ ...report, ...verdict }, null, 2)}\n`);
  else if (verdict.ok) process.stdout.write(`스모크 통과: ${verdict.summary.totalChecks}개 점검 완료\n`);
  else process.stderr.write(`스모크 실패 (${verdict.failures.length}건):\n${verdict.failures.map((item) => `- ${item}`).join("\n")}\n`);
  if (!verdict.ok) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    if (process.argv.includes("--json")) {
      process.stdout.write(`${JSON.stringify({ ok: false, failures: [message], summary: { totalChecks: 0 } }, null, 2)}\n`);
    } else {
      process.stderr.write(`${message}\n`);
    }
    process.exitCode = 1;
  });
}
