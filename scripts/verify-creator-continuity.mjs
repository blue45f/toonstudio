import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";

import { chromium, expect } from "@playwright/test";

import { installBetaEventDismissal } from "./lib/public-page-event-gate.mjs";

const origin = process.env.CREATOR_HOME_ORIGIN || "http://127.0.0.1:4173";
const output = "artifacts/creator-continuity";
const storageKey = "toonstudio:creator-continuity:v1";
const expectedIntentHrefs = [
  "/story-lab",
  "/create",
  "/studio/bg3d",
  "/studio/assets",
  "/production",
  "/studio/publish",
];
mkdirSync(output, { recursive: true });

for (let attempt = 0; attempt < 60; attempt += 1) {
  try {
    const response = await fetch(origin);
    if (response.ok) break;
  } catch {
    // Preview server is starting.
  }
  if (attempt === 59) throw new Error("Preview server did not become ready");
  await new Promise((resolve) => setTimeout(resolve, 500));
}

const browser = await chromium.launch({ headless: true });
const results = [];
let failure;
let currentPage;
let currentName;

try {
  for (const [name, width, height] of [
    ["desktop", 1440, 1000],
    ["mobile", 390, 844],
  ]) {
    currentName = name;
    const now = Date.now();
    const context = await browser.newContext({
      viewport: { width, height },
      locale: "ko-KR",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    await context.addInitScript(({ key, now }) => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      // Keep the creator-home assertions in the deterministic task view. The install prompt
      // is verified later on a public route because immersive workspace chrome does not own it.
      localStorage.setItem(
        "toonstudio-creator-experience-mode-v1",
        JSON.stringify({ mode: "classic" }),
      );
      // Seed once: init scripts run again on reload and must not overwrite normalization.
      if (localStorage.getItem(key) !== null) return;
      localStorage.setItem(key, JSON.stringify({
        version: 1,
        recent: [
          {
            id: "studio",
            href: "/studio?preset=illustration&workId=private-document&token=secret",
            visitedAt: now,
          },
        ],
        plan: { goal: "comic", pace: "project", updatedAt: now },
      }));
    }, { key: storageKey, now });

    const page = await context.newPage();
    await installBetaEventDismissal(page);
    currentPage = page;
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));

    await page.goto(`${origin}/about/studio?tab=start`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    const intent = page.locator(".cf-intent");
    await intent.waitFor({ state: "visible", timeout: 60_000 });
    const intentLinks = intent.locator("nav a");
    await expect(intentLinks).toHaveCount(expectedIntentHrefs.length);
    assert.deepEqual(
      await intentLinks.evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
      expectedIntentHrefs,
      `Unexpected creator intent destinations: ${name}`,
    );

    const recent = intent.locator(".cf-recent-card");
    await expect(recent).toBeVisible();
    // 최근 도구와 현재 탭에서 연 원고는 다르다. 이 방문자에게는 연결할 원고가 없다.
    await expect(recent).toHaveAttribute("href", "/home");
    await expect(recent).toContainText("작업 홈 열기");
    assert.equal((await recent.getAttribute("href"))?.includes("workId"), false);
    assert.equal((await recent.getAttribute("href"))?.includes("token"), false);

    const normalizedBeforeReload = await page.evaluate((key) => localStorage.getItem(key), storageKey);
    assert(normalizedBeforeReload);
    const normalized = JSON.parse(normalizedBeforeReload);
    assert(normalized.recent.some(({ href }) => href === "/studio?preset=illustration"));
    assert.equal(normalizedBeforeReload.includes("private-document"), false);
    assert.equal(normalizedBeforeReload.includes("secret"), false);

    await page.reload({ waitUntil: "domcontentloaded" });
    const reloadedIntent = page.locator(".cf-intent");
    await reloadedIntent.waitFor({ state: "visible" });
    await expect(reloadedIntent.locator(".cf-recent-card")).toHaveAttribute(
      "href",
      "/home",
    );
    const afterReload = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), storageKey);
    assert(afterReload.recent.some(({ href }) => href === "/studio?preset=illustration"));

    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.locator(".cf-intent")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("online")));

    await page.goto(`${origin}/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.defineProperties(event, {
        prompt: { value: async () => undefined },
        userChoice: { value: Promise.resolve({ outcome: "accepted", platform: "web" }) },
      });
      window.dispatchEvent(event);
    });
    const nudge = page.getByRole("status", { name: "툰스튜디오를 앱처럼 열어보세요" });
    await expect(nudge).toBeVisible();
    await nudge.getByRole("button", { name: "설치", exact: true }).click();
    await expect(nudge).toHaveCount(0);

    await page.goto(`${origin}/about/studio?tab=start`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await expect(page.locator(".cf-intent")).toBeVisible();

    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
      false,
      `Horizontal overflow: ${name}`,
    );
    assert.deepEqual(errors, [], `Uncaught page errors: ${name}`);
    await page.screenshot({
      path: `${output}/${name}.png`,
      fullPage: true,
      animations: "disabled",
    });
    results.push({
      name,
      viewport: [width, height],
      intentDestinations: expectedIntentHrefs.length,
      recentCardVisible: true,
      sanitizedRecentHref: true,
      sanitizedOnHydration: true,
      persistedAcrossReload: true,
      installPrompt: true,
      offlineResilient: true,
      noHorizontalOverflow: true,
    });
    await context.close();
    currentPage = undefined;
  }
} catch (error) {
  failure = String(error);
  if (currentPage && !currentPage.isClosed()) {
    await currentPage.screenshot({
      path: `${output}/failure-${currentName}.png`,
      fullPage: true,
      animations: "disabled",
    }).catch(() => {});
  }
  throw error;
} finally {
  await browser.close();
  writeFileSync(
    `${output}/report.json`,
    JSON.stringify({
      status: failure ? "failed" : "passed",
      failure,
      sourceCommit: process.env.GITHUB_SHA || "local",
      origin,
      results,
    }, null, 2) + "\n",
  );
}

console.log(JSON.stringify({ status: "passed", results }, null, 2));
