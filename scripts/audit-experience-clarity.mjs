#!/usr/bin/env node
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";
import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";
import { inspectExperienceCharacterRecovery } from "./lib/experience-graphics-recovery.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/experience-clarity"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("읽기 감사는 격리된 로컬 개발 서버에서 실행하세요.");
const require = createRequire(path.join(root, "package.json"));
const { chromium } = require("playwright");
const { collectAuditRouteInventory } = await import(pathToFileURL(path.join(root, "scripts/lib/sitewide-audit-route-inventory.mjs")));
const { waitForAuditRouteReadiness, classifyAuditRouteCoverage, areAuditViewportImagesComplete } = await import(pathToFileURL(path.join(root, "scripts/lib/sitewide-visual-ux-audit.mjs")));
const inventory = await collectAuditRouteInventory(root);
const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const sourceEvidence = await experienceAuditSource(root);
const theme = process.env.AUDIT_THEME || "light";
if (!["light", "dark", "contrast"].includes(theme)) throw new Error("AUDIT_THEME은 light, dark, contrast 중 하나여야 합니다.");
const availableProfiles = [{ name: "desktop", width: 1440, height: 900, isMobile: false, hasTouch: false }, { name: "mobile", width: 375, height: 812, isMobile: true, hasTouch: true }, { name: "narrow", width: 320, height: 812, isMobile: true, hasTouch: true }];
const requestedProfiles = (process.env.AUDIT_PROFILES || "desktop,mobile").split(",");
if (requestedProfiles.some((name) => !availableProfiles.some((profile) => profile.name === name))) throw new Error("AUDIT_PROFILES은 desktop,mobile,narrow 이름을 사용하세요.");
const profiles = availableProfiles.filter((profile) => requestedProfiles.includes(profile.name));
const preferred = ["/", "/create", "/studio", "/discover", "/market", "/reviews", "/learn", "/research", "/showcase", "/settings", "/studio/generate", "/studio/motion-webtoon"];
const requested = process.env.AUDIT_ROUTES?.split(",").filter(Boolean) ?? inventory.routes;
const routes = [...new Set([...preferred.filter((route) => requested.includes(route)), ...requested])];
const conditions = { auth: "guest-fixture", api: "503-fixture-except-auth-session", gpu: "disabled-observation-only", theme, language: "ko", functionalVerification: "not-performed" };
await mkdir(path.join(output, "observations"), { recursive: true });
await mkdir(path.join(output, "screenshots"), { recursive: true });
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const metricSha256 = createHash("sha256").update(await readFile(new URL("./lib/experience-clarity-metrics.mjs", import.meta.url))).digest("hex");
const plan = { head, sourceEvidence, driverSha256, metricSha256, root, base: base.origin, conditions, profiles, routes, inventory, metricsContract: "visible text nodes intersecting viewport; primary styles are candidates, not inferred business priority; click depth requires a separate journey" };
if (process.env.AUDIT_RESUME === "1") {
  const previous = JSON.parse(await readFile(path.join(output, "plan.json"), "utf8"));
  const same = ["head", "sourceEvidence", "driverSha256", "metricSha256", "base", "conditions", "profiles", "routes"].every((key) => JSON.stringify(previous[key]) === JSON.stringify(plan[key]));
  if (!same) throw new Error("기존 감사의 소스·적용본·측정 함수·조건이 다릅니다. AUDIT_RESUME을 빼고 새 출력 디렉터리를 사용하세요.");
}
await writeFile(path.join(output, "plan.json"), JSON.stringify(plan, null, 2));
const launch = { args: ["--disable-dev-shm-usage", "--disable-gpu", "--disable-software-rasterizer"] };
if (process.env.AUDIT_CHROME) launch.executablePath = process.env.AUDIT_CHROME;
const results = [];
const existing = new Set(process.env.AUDIT_RESUME === "1" ? await readdir(path.join(output, "observations")) : []);
if (existing.size) for (const file of existing) {
  const result = JSON.parse(await readFile(path.join(output, "observations", file), "utf8"));
  const expectedKey = createHash("sha256").update(`${result.viewport}\n${result.route}`).digest("hex").slice(0, 24);
  if (file !== `${expectedKey}.json` || !routes.includes(result.route) || !profiles.some((profile) => profile.name === result.viewport) || JSON.stringify(result.sourceEvidence) !== JSON.stringify(sourceEvidence)) throw new Error("재개할 관측 파일의 경로·프로필·적용 소스가 맞지 않습니다. 새 출력 디렉터리를 사용하세요.");
  results.push(result);
}
const summarize = () => {
  const counts = {};
  for (const result of results) { const key = result.coverage?.content ?? "unobserved"; counts[key] = (counts[key] ?? 0) + 1; }
  return { head, sourceEvidence, driverSha256, metricSha256, expected: routes.length * profiles.length, completed: results.length, coverage: counts, graphicsRecoveryObserved: results.filter((result) => result.characterGraphicsRecovery?.visible).length, conditions };
};
const browser = await chromium.launch(launch);
try {
  for (const profile of profiles) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, colorScheme: theme === "light" ? "light" : "dark", locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.isMobile, hasTouch: profile.hasTouch });
    await context.addInitScript((theme) => {
      try {
        localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: theme, studioPreference: theme }, version: 0 }));
        localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
        localStorage.setItem("toonstudio:site-experience:v1", "vivid");
        sessionStorage.setItem("toonstudio-compat-dismissed", "true");
      } catch { /* opaque origin에는 다음 실제 탐색에서 적용한다. */ }
    }, theme);
    await context.route("**/api/**", async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      const fixture = experienceAuditApiFixture(pathname);
      return fixture ? route.fulfill(fixture) : route.continue();
    });
    // 첫 화면의 실제 CSS 적용을 확인한 뒤에만 전체 경로 관측을 시작한다.
    const sample = await context.newPage();
    await sample.goto(base.href, { waitUntil: "domcontentloaded", timeout: 60000 });
    await waitForAuditRouteReadiness(sample, { timeoutMs: 30000 });
    const style = await sample.evaluate(() => {
      const probe = document.createElement("div"); probe.className = "fixed flex min-h-11"; document.body.append(probe);
      const css = getComputedStyle(probe); const result = { display: css.display, position: css.position, minHeight: css.minHeight, background: getComputedStyle(document.body).backgroundColor, sheets: document.styleSheets.length };
      probe.remove(); return result;
    });
    await sample.screenshot({ path: path.join(output, `preflight-${profile.name}.png`), animations: "disabled" });
    await writeFile(path.join(output, `preflight-${profile.name}.json`), JSON.stringify(style, null, 2));
    await sample.close();
    if (style.display !== "flex" || style.position !== "fixed" || parseFloat(style.minHeight) < 44) throw new Error("Tailwind 스타일이 준비되지 않았습니다. 저장소 cwd와 Vite config를 확인하세요.");
    console.log(JSON.stringify({ phase: "styles-verified", profile: profile.name, style }));
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(2, routes.length) }, async () => {
      while (cursor < routes.length) {
        const route = routes[cursor++];
        const key = createHash("sha256").update(`${profile.name}\n${route}`).digest("hex").slice(0, 24);
        if (existing.has(`${key}.json`)) continue;
        const result = { head, sourceEvidence, route, viewport: profile.name, conditions, inventory: inventory.entries.find((entry) => entry.path === route), pageErrors: [], failedRequests: [], badResponses: [], startedAt: new Date().toISOString() };
        const page = await context.newPage();
        page.on("pageerror", (error) => { if (result.pageErrors.length < 20) result.pageErrors.push(error.message.slice(0, 400)); });
        page.on("requestfailed", (request) => { if (result.failedRequests.length < 20) result.failedRequests.push({ path: new URL(request.url()).pathname, reason: request.failure()?.errorText }); });
        page.on("response", (response) => { const url = new URL(response.url()); if (response.status() >= 400 && !url.pathname.startsWith("/api/") && result.badResponses.length < 20) result.badResponses.push({ path: url.pathname, status: response.status() }); });
        try {
          const response = await page.goto(new URL(route, base).href, { waitUntil: "domcontentloaded", timeout: 45000 });
          result.status = response?.status() ?? null;
          result.readiness = await waitForAuditRouteReadiness(page, { timeoutMs: 20000 });
          await page.evaluate(async () => { await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 2000))]); });
          try { await page.waitForFunction(areAuditViewportImagesComplete, undefined, { timeout: 5000 }); result.viewportImagesSettled = true; } catch { result.viewportImagesSettled = false; }
          result.finalUrl = page.url();
          result.coverage = classifyAuditRouteCoverage(result.readiness, route);
          result.characterGraphicsRecovery = await page.evaluate(inspectExperienceCharacterRecovery, route);
          result.metrics = await page.evaluate(measureExperienceClarity);
          result.screenshot = `screenshots/${key}.png`;
          await page.screenshot({ path: path.join(output, result.screenshot), animations: "disabled", timeout: 20000 });
        } catch (error) {
          result.error = error instanceof Error ? error.message : String(error);
          result.coverage ??= { content: "unobserved", functionalVerification: "not-performed" };
          try { result.metrics ??= await page.evaluate(measureExperienceClarity); result.screenshot = `screenshots/${key}.png`; await page.screenshot({ path: path.join(output, result.screenshot), animations: "disabled", timeout: 5000 }); } catch { /* 실패를 기록하고 화면 성공으로 세지 않는다. */ }
        } finally {
          await page.close();
        }
        result.completedAt = new Date().toISOString();
        await writeFile(path.join(output, "observations", `${key}.json`), JSON.stringify(result, null, 2));
        results.push(result);
        await writeFile(path.join(output, "progress.json"), JSON.stringify(summarize(), null, 2));
        if (preferred.includes(route) || results.length % 25 === 0) console.log(JSON.stringify({ ...summarize(), latest: { route, viewport: profile.name, content: result.coverage?.content, mainWords: result.metrics?.text.mainViewport.words, controls: result.metrics?.controls.mainViewport, imageAreaRatio: result.metrics?.images.mainAreaRatio, error: result.error } }));
      }
    }));
    await context.close();
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ ...summarize(), results }, null, 2));
}
console.log(JSON.stringify({ phase: "complete", ...summarize() }));
