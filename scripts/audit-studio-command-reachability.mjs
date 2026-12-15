#!/usr/bin/env node
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/studio-command-reachability"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("명령 감사는 격리된 로컬 편집기에서 실행하세요.");
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const { waitForAuditRouteReadiness } = await import(pathToFileURL(path.join(root, "scripts/lib/sitewide-visual-ux-audit.mjs")));
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }];
await mkdir(output, { recursive: true });
const results = [];
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
try {
  for (const profile of profiles) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", colorScheme: "light", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
    await context.addInitScript(() => {
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: "light", studioPreference: "light" }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      localStorage.setItem("toonstudio:site-experience:v1", "vivid");
      sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    });
    const requests = [];
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin) {
        requests.push({ path: url.pathname, method: route.request().method(), disposition: "external-blocked" });
        return route.abort();
      }
      const fixture = experienceAuditApiFixture(url.pathname);
      if (fixture) {
        requests.push({ path: url.pathname, method: route.request().method(), disposition: `fixture-${fixture.status}` });
        return route.fulfill(fixture);
      }
      return route.continue();
    });
    const page = await context.newPage();
    const report = { viewport: profile.name, sourceEvidence, driverSha256, context: "fresh-guest-no-selection", setup: "/studio/canvas", commands: [], actions: [], requests, pageErrors: [] };
    page.on("pageerror", (error) => report.pageErrors.push(error.message.slice(0, 400)));
    try {
      await page.goto(new URL("/studio/canvas", base).href, { waitUntil: "domcontentloaded", timeout: 60000 });
      report.routeReadiness = await waitForAuditRouteReadiness(page, { timeoutMs: 30000 });
      // 캔버스만 먼저 나온 route-ready와 실제 메뉴 호스트 설치를 구분한다.
      await page.waitForFunction(async () => {
        const registry = await import("/src/domains/creator/hardware/command-execution-registry.ts");
        const { hasStudioCommandSearchHost } = await import("/src/domains/creator/studio-help-center-channel.ts");
        return hasStudioCommandSearchHost() && registry.getStudioCommandExecutionBindings().size > 0 && document.querySelector("#studio-menubar button, #studio-menubar summary") !== null;
      }, undefined, { timeout: 45000 });
      const catalog = await page.evaluate(async () => {
        const { STUDIO_COMMAND_CATALOG } = await import("/src/domains/creator/studio-command-catalog.ts");
        const { getStudioCommandExecutionBindings } = await import("/src/domains/creator/hardware/command-execution-registry.ts");
        const bindings = getStudioCommandExecutionBindings();
        return STUDIO_COMMAND_CATALOG.map((command) => {
          const binding = bindings.get(command.id);
          return { id: command.id, category: command.category, label: command.labels.find((entry) => entry.locale === "ko")?.label ?? command.id, origins: command.origins, binding: binding ? { disabled: binding.disabled, reason: binding.unavailableReason ?? null, label: binding.label } : null };
        });
      });
      report.catalogCount = catalog.length;
      await page.screenshot({ path: path.join(output, `editor-ready-${profile.name}.png`), animations: "disabled" });
      const viewport = page.locator("[data-studio-canvas-viewport]").filter({ visible: true }).first();
      await viewport.focus();
      if (!await viewport.evaluate((element) => document.activeElement === element)) throw new Error("기능 검색 전 실제 캔버스로 초점을 옮기지 못했습니다.");
      report.actions.push({ action: "focus", target: "visible-canvas-viewport", observed: true });
      await page.keyboard.press("F1");
      report.actions.push({ action: "key", value: "F1", expected: "Studio 기능 검색 열림" });
      const input = page.getByPlaceholder("도구나 기능 이름으로 찾기", { exact: true });
      await input.waitFor({ timeout: 20000 });
      await page.locator("button[data-scope='command']").click();
      report.actions.push({ action: "click", selector: "button[data-scope='command']", expected: "명령 범위" });
      const readRows = () => page.locator("[role='listbox'] [role='option']").evaluateAll((options) => options.map((element) => ({
        label: element.querySelector("span.truncate.text-sm")?.textContent?.trim() ?? "",
        text: element.textContent?.replace(/\s+/gu, " ").trim(),
        action: element.getAttribute("data-action"),
        disabled: element.getAttribute("aria-disabled") === "true",
      })));
      const query = async (value) => {
        await input.fill(value);
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        return readRows();
      };
      const capturedCategories = new Set();
      for (const command of catalog) {
        const nameRows = await query(command.label);
        const namedMatches = nameRows.filter((row) => row.label === command.label);
        const entry = { ...command, userQuery: command.label, nameMatches: namedMatches, userReachability: namedMatches.length === 1 ? "canonical-name-visible" : namedMatches.length > 1 ? "canonical-name-ambiguous" : "not-visible-by-canonical-name", ui: namedMatches.length === 1 ? namedMatches[0] : null, interaction: "not-executed", userQuerySteps: 1 };
        if (!entry.ui) {
          const idRows = await query(command.id);
          const idMatches = idRows.filter((row) => row.label === command.label);
          entry.sourceIdProbe = { query: command.id, rows: idRows, match: idMatches[0] ?? null, note: "내부 ID 검색은 일반 이름의 발견 가능성을 대신하지 않는다." };
          entry.ui = idMatches[0] ?? null;
          entry.userQuerySteps += 1;
        }
        entry.availability = !entry.ui ? "not-observed-in-ui" : entry.ui.disabled || entry.ui.action === "none" ? "disabled-or-unavailable" : entry.ui.action === "execute" ? "execution-offered" : entry.ui.action === "help" ? "help-offered" : `${entry.ui.action}-offered`;
        entry.reason = entry.ui?.text ?? command.binding?.reason ?? "명령 메뉴·호스트의 실제 활성 조건을 추가 확인해야 합니다.";
        report.commands.push(entry);
        if (!capturedCategories.has(command.category) || !entry.ui) {
          const screenshot = `${profile.name}-${command.id.replace(/[^a-z0-9.-]/giu, "_")}.png`;
          await page.screenshot({ path: path.join(output, screenshot), animations: "disabled" });
          entry.screenshot = screenshot;
          capturedCategories.add(command.category);
        }
        if (report.commands.length % 25 === 0) console.log(JSON.stringify({ viewport: profile.name, observed: report.commands.length, expected: catalog.length }));
        await writeFile(path.join(output, `commands-${profile.name}.json`), JSON.stringify(report, null, 2));
      }
      await page.keyboard.press("Escape");
      report.actions.push({ action: "key", value: "Escape", expected: "검색 닫힘", observed: !(await input.isVisible()) });
      report.summary = report.commands.reduce((counts, entry) => { counts[entry.availability] = (counts[entry.availability] ?? 0) + 1; return counts; }, {});
      report.status = report.commands.length === catalog.length ? "availability-observed-not-functional-completion" : "incomplete";
    } catch (error) {
      report.error = error instanceof Error ? error.message : String(error);
      report.status = "blocked";
      await page.screenshot({ path: path.join(output, `blocked-${profile.name}.png`), animations: "disabled" }).catch(() => undefined);
    } finally {
      await context.close();
    }
    results.push(report);
    await writeFile(path.join(output, `commands-${profile.name}.json`), JSON.stringify(report, null, 2));
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions: "게스트·선택 없음·API503·외부 요청 차단·GPU 비활성; 검색 도달과 제공 행동만 관측, 명령 엔진 실행은 별도", results }, null, 2));
}
console.log(JSON.stringify({ complete: true, profiles: results.map((result) => ({ viewport: result.viewport, catalog: result.catalogCount, observed: result.commands.length, status: result.status, summary: result.summary, error: result.error })) }));
if (results.length !== profiles.length || results.some((result) => result.status !== "availability-observed-not-functional-completion")) process.exitCode = 1;
