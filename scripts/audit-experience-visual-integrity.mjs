#!/usr/bin/env node
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";
import { collectExperienceArtworkFacts } from "./lib/experience-artwork-facts.mjs";
import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/experience-visual-integrity"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("시각 검증은 격리 로컬 서버에서 실행하세요.");
const require = createRequire(path.join(root, "package.json"));
const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const { waitForAuditRouteReadiness, classifyAuditRouteCoverage } = await import(pathToFileURL(path.join(root, "scripts/lib/sitewide-visual-ux-audit.mjs")));
const { collectPageFacts } = await import(pathToFileURL(path.join(root, "scripts/ux-audit/page-facts.mjs")));
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const themes = process.env.AUDIT_THEMES?.split(",") || ["light", "dark", "contrast"];
if (themes.some((theme) => !["light", "dark", "contrast"].includes(theme))) throw new Error("AUDIT_THEMES 값을 확인하세요.");
const allProfiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }, { name: "narrow", width: 320, height: 812 }];
const profileNames = process.env.AUDIT_PROFILES?.split(",") || ["desktop", "mobile"];
if (profileNames.some((name) => !allProfiles.some((profile) => profile.name === name))) throw new Error("AUDIT_PROFILES 값을 확인하세요.");
const profiles = allProfiles.filter((profile) => profileNames.includes(profile.name));
const cases = [
  { id: "create", route: "/create" },
  { id: "studio", route: "/studio", previews: true },
  { id: "learn", route: "/learn" },
  { id: "discover", route: "/discover" },
  { id: "market", route: "/market" },
  { id: "reviews", route: "/reviews" },
  { id: "research", route: "/research" },
  { id: "tech", route: "/tech" },
  { id: "settings", route: "/settings" },
  { id: "layered", route: "/studio/generate", anchor: "[data-layered-stage-workbench]" },
  { id: "scenario", route: "/studio/motion-webtoon#scenario-node-studio", anchor: "#scenario-node-studio", openScenario: true },
  { id: "character-recovery", route: "/studio/character", anchor: "[data-studio-character-graphics-recovery='true']" },
];
const requested = process.env.AUDIT_CASES?.split(",");
if (requested?.some((id) => !cases.some((entry) => entry.id === id))) throw new Error("AUDIT_CASES에 정의되지 않은 화면이 있습니다.");
const targets = requested ? cases.filter((entry) => requested.includes(entry.id)) : cases;
const forcedColors = process.env.AUDIT_FORCED_COLORS === "active" ? "active" : "none";
const conditions = { auth: "guest-fixture", api: "503-except-guest-session", gpu: "disabled", motion: "reduce", forcedColors, concurrency: "one-browser-one-page", functionalVerification: "not-performed; visual-and-accessibility-only" };
await mkdir(path.join(output, "screenshots"), { recursive: true });
const results = [];
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
try {
  for (const theme of themes) for (const profile of profiles) for (const target of targets) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, colorScheme: theme === "dark" ? "dark" : "light", forcedColors, locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name !== "desktop", hasTouch: profile.name !== "desktop" });
    await context.addInitScript((chosen) => {
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: chosen, studioPreference: chosen }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      localStorage.setItem("toonstudio:site-experience:v1", "vivid");
      sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    }, theme);
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin) return route.abort();
      const fixture = experienceAuditApiFixture(url.pathname);
      return fixture ? route.fulfill(fixture) : route.continue();
    });
    const page = await context.newPage();
    const result = { ...target, theme, profile: profile.name, sourceEvidence, conditions, pageErrors: [], staticHttpErrors: [] };
    page.on("pageerror", (error) => result.pageErrors.push(error.message.slice(0, 500)));
    page.on("response", (response) => { if (response.status() >= 400 && !new URL(response.url()).pathname.startsWith("/api/")) result.staticHttpErrors.push({ url: response.url(), status: response.status() }); });
    try {
      await page.goto(new URL(target.route, base).href, { waitUntil: "domcontentloaded", timeout: 60000 });
      result.readiness = await waitForAuditRouteReadiness(page, { timeoutMs: 30000 });
      result.coverage = classifyAuditRouteCoverage(result.readiness, target.route);
      if (target.anchor) { await page.locator(target.anchor).waitFor({ timeout: 30000 }); await page.locator(target.anchor).scrollIntoViewIfNeeded(); }
      if (target.openScenario) {
        const toggle = page.getByTestId("scenario-workbench-toggle");
        if (await toggle.getAttribute("aria-expanded") === "false") {
          await toggle.click();
          result.preparation = ["실제 시나리오 작업실 펼치기 버튼 클릭"];
        }
        await page.getByTestId("scenario-tab-project").waitFor({ state: "visible" });
      }
      if (target.previews) {
        await page.waitForFunction(() => [...document.querySelectorAll("[data-studio-project-thumbnail]")].every((element) => {
          const rect = element.getBoundingClientRect();
          if (rect.bottom <= 0 || rect.top >= innerHeight) return true;
          const state = element.getAttribute("data-project-preview-state");
          return state && !["idle", "loading"].includes(state) && !element.querySelector("[data-studio-thumbnail-skeleton]") && (state !== "autosave" || element.querySelector("svg,canvas"));
        }), undefined, { timeout: 20000 }).catch(() => { result.previewTimeout = true; });
        result.projectPreviews = await page.locator("[data-studio-project-thumbnail]").evaluateAll((elements) => elements.map((element) => ({ state: element.getAttribute("data-project-preview-state"), svg: element.querySelectorAll("svg").length, canvas: element.querySelectorAll("canvas").length, skeleton: Boolean(element.querySelector("[data-studio-thumbnail-skeleton]")) })));
      }
      await page.evaluate(async () => {
        const bounded = (promise, milliseconds) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, milliseconds))]);
        await bounded(document.fonts.ready, 2000);
        const visibleImages = [...document.images].filter((image) => {
          const rect = image.getBoundingClientRect();
          return image.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight;
        });
        await bounded(Promise.all(visibleImages.map((image) => image.decode().catch(() => undefined))), 5000);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      result.metrics = await page.evaluate(measureExperienceClarity);
      result.facts = await page.evaluate(collectPageFacts, profile);
      result.artwork = await page.evaluate(collectExperienceArtworkFacts);
      const axe = await new AxeBuilder({ page }).analyze();
      result.axe = { violations: axe.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description, help: violation.help, helpUrl: violation.helpUrl, nodes: violation.nodes.map((node) => ({ target: node.target, html: node.html, failureSummary: node.failureSummary })) })), incomplete: axe.incomplete.map((entry) => ({ id: entry.id, nodes: entry.nodes.length })), passes: axe.passes.length };
      result.finalUrl = page.url();
      result.screenshot = `screenshots/${target.id}-${profile.name}-${theme}.png`;
      await page.screenshot({ path: path.join(output, result.screenshot), animations: "disabled", timeout: 20000 });
      result.status = "observed";
    } catch (error) {
      result.status = "incomplete";
      result.error = error.message;
      await page.screenshot({ path: path.join(output, `screenshots/${target.id}-${profile.name}-${theme}-incomplete.png`), animations: "disabled" }).catch(() => undefined);
    } finally { await context.close(); }
    results.push(result);
    await writeFile(path.join(output, `${target.id}-${profile.name}-${theme}.json`), JSON.stringify(result, null, 2));
    await writeFile(path.join(output, "progress.json"), JSON.stringify({ sourceEvidence, driverSha256, expected: themes.length * profiles.length * targets.length, completed: results.length }, null, 2));
    console.log(JSON.stringify({ completed: results.length, id: target.id, profile: profile.name, theme, status: result.status, axe: result.axe?.violations.length, overflow: result.facts?.layout?.overflowPx, small44: result.facts?.tapTargets?.small44, artworkIssues: result.artwork?.filter((entry) => entry.geometry.length).length, error: result.error }));
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, expected: themes.length * profiles.length * targets.length, completed: results.length, results }, null, 2));
}
if (results.some((result) => result.status === "incomplete")) process.exitCode = 1;
