#!/usr/bin/env node
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";
import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/experience-states"));
const admin = process.env.AUDIT_STATE_APP === "admin";
const base = new URL(process.env.AUDIT_BASE_URL || `http://127.0.0.1:${admin ? "5292" : "5291"}`);
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("격리 상태 감사는 로컬 서버에서 실행하세요.");
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const { waitForAuditRouteReadiness, classifyAuditRouteCoverage } = await import(pathToFileURL(path.join(root, "scripts/lib/sitewide-visual-ux-audit.mjs")));
const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const sourceChanges = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim().split("\n").filter(Boolean);
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }];
const webCases = [
  { id: "library-preview-ready", route: "/studio", projectPreviews: true },
  { id: "isolated-canvas", route: "/studio/canvas", commandBindings: true },
  { id: "layered-workbench", route: "/studio/generate", anchor: "[data-layered-stage-workbench]" },
  { id: "scenario-collapsed", route: "/studio/motion-webtoon#scenario-node-studio", anchor: "#scenario-node-studio", disclosure: "[data-testid='scenario-workbench-toggle']", expanded: false },
  { id: "scenario-expanded", route: "/studio/motion-webtoon#scenario-node-studio", anchor: "#scenario-node-studio", disclosure: "[data-testid='scenario-workbench-toggle']", expanded: true },
];
let cases = webCases;
let adminExpectedLinks = [];
if (admin) {
  if (!process.env.AUDIT_INVENTORY) throw new Error("독립 관리자 감사는 현재 수집한 AUDIT_INVENTORY JSON 경로가 필요합니다.");
  const inventory = JSON.parse(await readFile(process.env.AUDIT_INVENTORY, "utf8"));
  cases = inventory.admin.navigationStates.map((entry, index) => ({ id: `admin-state-${index + 1}`, route: entry.href }));
  adminExpectedLinks = cases.map((entry) => entry.route).sort();
}
if (process.env.AUDIT_STATE_IDS) {
  const requested = process.env.AUDIT_STATE_IDS.split(",");
  const unknown = requested.filter((id) => !cases.some((entry) => entry.id === id));
  if (unknown.length) throw new Error(`정본에 없는 상태입니다: ${unknown.join(", ")}. AUDIT_STATE_IDS를 확인하세요.`);
  cases = cases.filter((entry) => requested.includes(entry.id));
}
const conditions = { app: admin ? "independent-admin" : "web", context: "fresh-isolated-per-state", auth: "guest-fixture", api: admin ? "401-admin-identity-503-other-fixture" : "503-except-guest-session-fixture", gpu: "disabled-observation-only", theme: "light", language: "ko", functionalVerification: "only-explicit-disclosure-or-navigation-recorded" };
await mkdir(output, { recursive: true });
await writeFile(path.join(output, "plan.json"), JSON.stringify({ head, sourceEvidence, driverSha256, sourceChanges, cases, profiles, conditions }, null, 2));
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
const results = [];
try {
  for (const profile of profiles) for (const target of cases) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, colorScheme: "light", locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
    await context.addInitScript(() => {
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: "light", studioPreference: "light" }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      localStorage.setItem("toonstudio:site-experience:v1", "vivid");
      sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    });
    await context.route("**/api/**", (route) => {
      const pathname = new URL(route.request().url()).pathname;
      const fixture = experienceAuditApiFixture(pathname, { admin });
      return fixture ? route.fulfill(fixture) : route.continue();
    });
    const page = await context.newPage();
    const result = { id: target.id, route: target.route, viewport: profile.name, head, sourceEvidence, driverSha256, conditions, actions: [], pageErrors: [] };
    page.on("pageerror", (error) => result.pageErrors.push(error.message.slice(0, 400)));
    try {
      await page.goto(new URL(target.route, base).href, { waitUntil: "domcontentloaded", timeout: 45000 });
      if (admin) {
        // 독립 Access 컴포넌트의 class 이름 대신 실제 401 안내를 판정한다.
        const gate = page.locator(".admin-shell [role='alert']").filter({ hasText: "격리 감사: 관리자 인증이 필요한 게스트 상태" }).first();
        await gate.waitFor({ timeout: 20000 });
        result.coverage = { content: "auth-gate", functionalVerification: "not-performed" };
        result.gate = await gate.innerText();
        result.currentLinks = await page.locator(".admin-local-navigation [aria-current='page']").evaluateAll((links) => links.map((link) => ({ href: link.getAttribute("href"), label: link.textContent })));
        const navigation = page.getByRole("navigation", { name: "독립 관리자 메뉴", exact: true });
        result.navigationBefore = await navigation.evaluate((element) => ({
          links: [...element.querySelectorAll("a[href]")].map((link) => ({ href: link.getAttribute("href"), current: link.getAttribute("aria-current") })),
          groups: [...element.querySelectorAll("details")].map((group) => ({ label: group.querySelector("summary")?.textContent.trim(), open: group.open, ownsCurrent: Boolean(group.querySelector("[aria-current='page']")) })),
        }));
        const actualLinks = result.navigationBefore.links.map((entry) => entry.href).sort();
        if (JSON.stringify(adminExpectedLinks) !== JSON.stringify(actualLinks)) throw new Error("독립 관리자 11개 실제 링크가 현재 소스 정본과 다릅니다.");
        if (result.currentLinks.length !== 1 || result.currentLinks[0].href !== target.route) throw new Error("현재 관리자 목적지 링크의 aria-current가 URL과 다릅니다.");
        if (JSON.stringify(result.navigationBefore.groups.map((entry) => entry.label)) !== JSON.stringify(["작업·운영", "검증·배포", "사업·정책"])) throw new Error("독립 관리자 목적별 3개 탐색 그룹을 확인하지 못했습니다.");
        if (result.navigationBefore.groups.some((entry) => entry.open !== entry.ownsCurrent)) throw new Error("현재 목적지가 속한 관리자 그룹만 기본으로 열려야 합니다.");
        for (const [index, group] of result.navigationBefore.groups.entries()) {
          const details = navigation.locator("details").nth(index);
          const summary = details.locator("summary");
          for (const expected of [!group.open, group.open]) {
            await summary.click();
            const observed = await details.evaluate((element) => element.open);
            result.actions.push({ action: "click-disclosure", label: group.label, expectedOpen: expected, observedOpen: observed });
            if (observed !== expected) throw new Error(`${group.label}: 관리자 그룹 열기·닫기 결과가 다릅니다.`);
          }
        }
        result.navigationAfter = await navigation.locator("details").evaluateAll((groups) => groups.map((group) => ({ label: group.querySelector("summary")?.textContent.trim(), open: group.open })));
        result.coverage.functionalVerification = "navigation-groups-and-current-link-only";
        result.permissionBoundary = "401 게스트 거절 화면만 관측했으며 관리자 인증 성공·서버 자료 접근 권한은 검증하지 않았다.";
        result.styleProbe = await page.locator(".admin-shell").evaluate((element) => ({ display: getComputedStyle(element).display, background: getComputedStyle(document.body).backgroundColor }));
        if (result.styleProbe.display !== "grid") throw new Error("독립 관리자 CSS가 적용되지 않았습니다. apps/admin-web/vite.config.ts로 다시 시작하세요.");
      } else {
        result.readiness = await waitForAuditRouteReadiness(page, { timeoutMs: 30000 });
        result.coverage = classifyAuditRouteCoverage(result.readiness, target.route);
      }
      if (target.commandBindings) {
        // 경로의 빈 캔버스만 준비된 상태와 실제 편집 호스트가 연결된 상태를 구분한다.
        await page.waitForFunction(async () => {
          const registry = await import("/src/domains/creator/hardware/command-execution-registry.ts");
          return registry.getStudioCommandExecutionBindings().size > 0
            && Boolean(document.querySelector("#studio-menubar button, #studio-menubar summary"));
        }, undefined, { timeout: 45000 });
      }
      if (target.disclosure) {
        const toggle = page.locator(target.disclosure);
        const expected = String(target.expanded);
        result.disclosureBefore = await toggle.getAttribute("aria-expanded");
        if (result.disclosureBefore !== expected) {
          await toggle.click();
          await page.waitForFunction(({ selector, value }) => document.querySelector(selector)?.getAttribute("aria-expanded") === value, { selector: target.disclosure, value: expected });
          result.actions.push({ action: "click", selector: target.disclosure, expected: `aria-expanded=${expected}`, observed: await toggle.getAttribute("aria-expanded") });
        }
        result.disclosureAfter = await toggle.getAttribute("aria-expanded");
      }
      if (target.anchor) await page.locator(target.anchor).evaluate((element) => element.scrollIntoView({ block: "start" }));
      if (target.projectPreviews) {
        try {
          await page.waitForFunction(() => [...document.querySelectorAll("[data-studio-project-thumbnail]")].every((element) => {
            const rect = element.getBoundingClientRect();
            if (rect.bottom <= 0 || rect.top >= innerHeight || rect.width <= 0 || rect.height <= 0) return true;
            const state = element.getAttribute("data-project-preview-state");
            if (!state || state === "idle" || state === "loading" || element.querySelector("[data-studio-thumbnail-skeleton]")) return false;
            if (state === "autosave") return Boolean(element.querySelector("svg,canvas"));
            if (state === "stored") return [...element.querySelectorAll("img")].every((image) => image.complete && image.naturalWidth > 0);
            return true;
          }), undefined, { timeout: 20000 });
          result.projectPreviewsSettled = true;
        } catch {
          result.projectPreviewsSettled = false;
        }
        result.projectPreviews = await page.locator("[data-studio-project-thumbnail]").evaluateAll((elements) => elements.map((element) => ({
          state: element.getAttribute("data-project-preview-state"),
          skeleton: Boolean(element.querySelector("[data-studio-thumbnail-skeleton]")),
          svg: element.querySelectorAll("svg").length,
          canvas: element.querySelectorAll("canvas").length,
          visible: element.getBoundingClientRect().top < innerHeight && element.getBoundingClientRect().bottom > 0,
        })));
      }
      await page.evaluate(async () => { await document.fonts.ready; await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
      result.metrics = await page.evaluate(measureExperienceClarity);
      result.finalUrl = page.url();
      if (target.commandBindings && profile.name === "desktop") {
        result.commandRuntime = await page.evaluate(async () => {
          const registry = await import("/src/domains/creator/hardware/command-execution-registry.ts");
          const { STUDIO_COMMAND_CATALOG } = await import("/src/domains/creator/studio-command-catalog.ts");
          const bindings = registry.getStudioCommandExecutionBindings();
          return STUDIO_COMMAND_CATALOG.map((command) => {
            const binding = bindings.get(command.id);
            return { id: command.id, labels: command.labels, origins: command.origins, directSearchBinding: binding ? { label: binding.label, disabled: binding.disabled, reason: binding.unavailableReason ?? null } : null, availability: binding ? binding.disabled ? "bound-disabled" : "bound-enabled" : "not-bound-to-direct-search", reason: binding ? binding.unavailableReason ?? null : "검색 실행 정책·메뉴·호스트 전용 여부를 확인해야 하며 기능 자체의 비활성으로 추정하지 않는다.", interaction: "not-performed" };
          });
        });
      }
      result.screenshot = `${target.id}-${profile.name}.png`;
      await page.screenshot({ path: path.join(output, result.screenshot), animations: "disabled", timeout: 20000 });
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
      result.coverage ??= { content: "unobserved", functionalVerification: "not-performed" };
    } finally {
      await context.close();
    }
    const key = createHash("sha256").update(`${profile.name}\n${target.id}`).digest("hex").slice(0, 24);
    await writeFile(path.join(output, `${key}.json`), JSON.stringify(result, null, 2));
    results.push(result);
    console.log(JSON.stringify({ completed: results.length, expected: profiles.length * cases.length, id: target.id, viewport: profile.name, content: result.coverage.content, error: result.error }));
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ head, sourceEvidence, driverSha256, conditions, expected: profiles.length * cases.length, completed: results.length, results }, null, 2));
}
if (results.some((result) => result.error) || results.length !== profiles.length * cases.length) process.exitCode = 1;
