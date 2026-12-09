#!/usr/bin/env node
/** Real example document, durable local-save state, and rendered library preview. No document injection. */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/library-saved-preview"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["http:", "https:"].includes(base.protocol) || !["localhost", "127.0.0.1"].includes(base.hostname) || base.username || base.password) throw new Error("격리 loopback에서만 실행합니다.");
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }];
const selector = 'a[data-studio-card-continue="true"][href^="/studio/p/example-first-webtoon/d/example-ep01"]';
const results = [];
const conditions = { auth: "fresh isolated guest", api: "503-except-guest-session", storage: "native app OPFS/SQLite; no metadata or document injection", gpu: "disabled", scope: "example document local save and lightweight SVG preview; not production pixels or cloud sync" };
await mkdir(path.join(output, "screenshots"), { recursive: true });
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
try {
  for (const profile of profiles) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", colorScheme: "light", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
    const result = { profile: profile.name, status: "running", browserVersion: browser.version(), pageErrors: [], staticHttpErrors: [], storageWarnings: [], steps: [] };
    await context.addInitScript(() => {
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: "light", studioPreference: "light" }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      localStorage.setItem("toonstudio:site-experience:v1", "vivid");
      sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    });
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== base.origin || !["GET", "HEAD"].includes(request.method())) return route.abort();
      const fixture = experienceAuditApiFixture(url.pathname);
      return fixture ? route.fulfill(fixture) : route.continue();
    });
    await context.routeWebSocket("**", socket => socket.close());
    const page = await context.newPage();
    const observationStartedAt = Date.now();
    page.on("console", message => {
      if (!["warning", "error"].includes(message.type()) || result.storageWarnings.length >= 80) return;
      const text = message.text();
      if (/OPFS|SQLITE|LEASE_|autosave|hydrat|recover/i.test(text)) result.storageWarnings.push({ elapsedMs: Date.now() - observationStartedAt, type: message.type(), text: text.slice(0, 1500) });
    });
    page.on("pageerror", error => result.pageErrors.push(error.message.slice(0, 1000)));
    page.on("response", response => { if (response.status() >= 400 && !new URL(response.url()).pathname.startsWith("/api/")) result.staticHttpErrors.push({ url: response.url(), status: response.status() }); });
    const link = page.locator(selector).first();
    const previewFacts = () => page.evaluate(linkSelector => {
      const anchor = document.querySelector(linkSelector), card = anchor?.closest("article");
      const thumbnails = card ? [...card.querySelectorAll("[data-studio-project-thumbnail]")] : [];
      return { cardPresent: Boolean(card), title: anchor?.textContent?.trim(), thumbnailCount: thumbnails.length,
        thumbnails: thumbnails.map(element => {
          const svg = element.querySelector("svg[viewBox]"), rect = svg?.getBoundingClientRect();
          const rects = svg?.querySelectorAll("rect").length || 0;
          const nonBackgroundPrimitives = (svg?.querySelectorAll("path,polyline,polygon,line,circle,ellipse,text,image").length || 0) + Math.max(0, rects - 1);
          return { state: element.getAttribute("data-project-preview-state"), skeleton: Boolean(element.querySelector("[data-studio-thumbnail-skeleton]")), empty: Boolean(element.querySelector("[data-thumbnail-empty]")), rasterPlaceholder: Boolean(element.querySelector("[data-raster-source-placeholder]")), viewBox: svg?.getAttribute("viewBox"), width: rect?.width || 0, height: rect?.height || 0, nonBackgroundPrimitives };
        }) };
    }, selector);
    const readyPreview = async stage => {
      await link.waitFor({ state: "visible", timeout: 30000 });
      await link.scrollIntoViewIfNeeded();
      const started = Date.now();
      let facts;
      do {
        facts = await previewFacts();
        if (facts.thumbnailCount > 0 && facts.thumbnails.every(t => t.state === "autosave" && !t.skeleton && !t.empty && !t.rasterPlaceholder && t.width > 0 && t.height > 0 && t.nonBackgroundPrimitives > 0)) break;
        await page.waitForTimeout(100);
      } while (Date.now() - started < 30000);
      result[stage] = { ...facts, elapsedMs: Date.now() - started };
      if (!(facts.thumbnailCount > 0 && facts.thumbnails.every(t => t.state === "autosave" && !t.skeleton && !t.empty && !t.rasterPlaceholder && t.width > 0 && t.height > 0 && t.nonBackgroundPrimitives > 0))) throw new Error(stage + ": 실제 자동저장 SVG 준비 조건을 충족하지 못했습니다.");
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    try {
      await page.goto(new URL("/studio", base).href, { waitUntil: "domcontentloaded", timeout: 45000 });
      result.steps.push("기본 앱이 직접 예제를 생성하는 작업 목록 진입");
      await readyPreview("beforeOpen");
      await link.click();
      await page.waitForURL(url => url.pathname.startsWith("/studio/p/example-first-webtoon/d/example-ep01"), { timeout: 30000 });
      await page.locator('[data-studio-editor="true"]').filter({ visible: true }).first().waitFor({ state: "visible", timeout: 30000 });
      const saved = page.locator('[data-studio-drawing-save-summary="true"][data-studio-local-save-state="saved"][data-studio-save-matched-page-id="example-page-1"]').first();
      await saved.waitFor({ state: "attached", timeout: 30000 });
      result.saved = await saved.evaluate(element => ({ local: element.getAttribute("data-studio-local-save-state"), matchedPage: element.getAttribute("data-studio-save-matched-page-id"), text: element.textContent?.trim() }));
      result.steps.push("실제 예제 편집기에서 현재 페이지의 로컬 저장 완료 확인");
      await page.locator("[data-studio-editor-return]").filter({ visible: true }).first().click();
      await page.waitForURL(url => url.pathname === "/studio", { timeout: 30000 });
      await readyPreview("afterReturn");
      result.steps.push("정식 돌아가기 후 같은 예제의 실제 원고 SVG 재확인");
      await page.evaluate(linkSelector => {
        for (let element = document.querySelector(linkSelector); element; element = element.parentElement) {
          if (element.scrollHeight > element.clientHeight) element.scrollTop = 0;
        }
        window.scrollTo({ top: 0, behavior: "instant" });
      }, selector);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      result.firstScreen = await page.evaluate(linkSelector => {
        const anchor = document.querySelector(linkSelector), card = anchor?.closest("article");
        const cover = card?.querySelector(".studio-library-resume-cover"), library = card?.closest('[data-studio-library-vivid="true"]');
        const rect = element => element ? element.getBoundingClientRect().toJSON() : null;
        const action = rect(anchor), otherWork = rect(document.getElementById("studio-library-work-list-title"));
        const hit = action ? document.elementFromPoint(action.x + action.width / 2, action.y + action.height / 2) : null;
        return {
          viewport: { width: innerWidth, height: innerHeight },
          cover: rect(cover), card: rect(card), action, otherWork,
          actionCenterHit: Boolean(anchor && hit && anchor.contains(hit)),
          horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1 || Boolean(library && library.scrollWidth > library.clientWidth + 1),
          svgPreserveAspectRatio: cover?.querySelector("svg[viewBox]")?.getAttribute("preserveAspectRatio") || null,
          imageFit: cover?.querySelector("img") ? getComputedStyle(cover.querySelector("img")).objectFit : null,
        };
      }, selector);
      if (result.firstScreen.horizontalOverflow) throw new Error("첫 화면에 가로 넘침이 있습니다.");
      if (!result.firstScreen.actionCenterHit) throw new Error("첫 화면의 이어서 작업 버튼을 누를 수 없습니다.");
      if (profile.name === "desktop" && !(result.firstScreen.cover?.height >= 338 && result.firstScreen.cover?.height <= 342 && result.firstScreen.otherWork?.top >= 0 && result.firstScreen.otherWork?.bottom <= profile.height)) throw new Error("PC 첫 화면의 표지 크기·다른 작업 노출 조건을 충족하지 못했습니다.");
      result.steps.push("첫 화면으로 돌아와 표지 크기·이어서 작업 누름 영역·가로 넘침 확인");
      result.screenshot = "screenshots/library-" + profile.name + "-saved-preview.png";
      await page.screenshot({ path: path.join(output, result.screenshot), animations: "disabled" });
      result.status = result.pageErrors.length || result.staticHttpErrors.length ? "fail" : "pass";
    } catch (error) {
      result.status = "fail";
      result.error = String(error.message || error).slice(0, 1500);
      result.lastPreview = await previewFacts().catch(() => null);
      // 저장 실패와 후보 발견·복구 대기를 실제 화면 상태로 구분한다. 원고나 저장소는 변경하지 않는다.
      result.editorState = await page.evaluate(() => {
        const markers = 'button[data-studio-drawing-save-summary="true"], [data-studio-canvas-input-state], [data-studio-canvas-input-notice], [data-studio-recovery-notice], [data-studio-autosave-document-follower], [data-studio-reliability-signal="save"]';
        return [...document.querySelectorAll(markers)].slice(0, 40).map(element => {
          const rect = element.getBoundingClientRect();
          return { tag: element.tagName, visible: rect.width > 0 && rect.height > 0, text: element.textContent?.trim().slice(0, 500), attributes: Object.fromEntries([...element.attributes].filter(attribute => attribute.name.startsWith("data-studio-") || attribute.name === "aria-busy").map(attribute => [attribute.name, attribute.value])) };
        });
      }).catch(() => null);
      result.screenshot = "screenshots/library-" + profile.name + "-failed.png";
      await page.screenshot({ path: path.join(output, result.screenshot), animations: "disabled" }).catch(() => undefined);
    } finally {
      result.finalUrl = page.url();
      await context.close();
      results.push(result);
      await writeFile(path.join(output, profile.name + ".json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, ...result }, null, 2));
      console.log(JSON.stringify({ profile: profile.name, status: result.status, error: result.error }));
    }
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, results }, null, 2));
}
if (results.some(result => result.status !== "pass")) process.exitCode = 1;
