import assert from "node:assert/strict";

import { chromium, expect } from "@playwright/test";
import { assertStudioWorkspaceHome } from "./lib/studio-workspace-browser-contract.mjs";

const origin = process.env.CREATOR_HOME_ORIGIN || "http://127.0.0.1:4173";
const viewports = [
  ["desktop", 1440, 1000, "ko-KR"],
  ["tablet", 820, 1180, "ko-KR"],
  ["mobile", 390, 844, "ko-KR"],
  ["english-mobile", 390, 844, "en-US"],
];
const requiredDestinations = [
  "/story-lab",
  "/create",
  "/create?intent=my-story",
  "/studio/new",
  "/studio/bg3d",
  "/studio",
  "/studio/assets",
  "/production",
  "/production/projects/sample-project/review",
  "/studio/publish",
  "/collaborate",
  "/learn",
];

const browser = await chromium.launch({ headless: true });
try {
  for (const [name, width, height, locale] of viewports) {
    const context = await browser.newContext({
      viewport: { width, height },
      locale,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    await context.addInitScript((language) => {
      localStorage.setItem(
        "toonstudio-lang",
        JSON.stringify({ state: { lang: language.startsWith("ko") ? "ko" : "en" }, version: 0 }),
      );
      // 2026-09-30부터 /home은 로그인 또는 게스트 세션이 없으면 환영 게이트를 먼저 보인다.
      // 작업 홈 계약을 검증하려면 게스트 신원(client-local)을 먼저 심어 둔다.
      localStorage.setItem(
        "toonstudio-guest-session-v1",
        JSON.stringify({ id: "guest_e2e-purpose-first-home", createdAt: Date.now() }),
      );
      // Validate the settled list workspace first, then exercise the explicit
      // Spatial Campus entry boundary later in the same browser contract.
      localStorage.setItem(
        "toonstudio-creator-experience-mode-v1",
        JSON.stringify({ mode: "classic" }),
      );
    }, locale);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));

    await page.goto(`${origin}/home`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await assertStudioWorkspaceHome(page);
    await page.goto(`${origin}/about/studio`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator('[data-creator-home="production-first"]').waitFor({ timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);

    // 소개(/about/studio)는 탭 3개로 한 번에 하나씩 보여 주던 방식을 한 번에 읽히는 서사 스크롤로 바꿨다.
    // 작품을 만드는 여섯 장면은 탭 없이 읽는다. 작업실 안내는 번호를 선택해야 각 도구가 나타난다.
    assert.equal(
      await page.locator('[role="tablist"]').first().getByRole("tab").count(),
      0,
      `Introduction must stay a single narrative scroll, not tabbed: ${name}`,
    );
    const introduction = page.locator('[data-creator-home="production-first"]');
    const exposedHrefs = new Set();
    const collectHrefs = async () => {
      const hrefs = await introduction.locator("a[href]:visible").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
      for (const href of hrefs) exposedHrefs.add(href);
    };
    const purposeTitle = introduction.locator("#creator-toolkit-title");
    const summary = introduction.locator("summary").filter({ hasText: /^(연습·도움|Practice & help)$/u });
    await expect(summary).toBeVisible();
    await expect(purposeTitle).toHaveCount(1);
    await expect(purposeTitle).toBeHidden();

    // The page keeps the initial narrative short. Open the real disclosure by keyboard,
    // then verify that a public legacy hash also opens it and focuses the same heading.
    await summary.press("Enter");
    await expect(purposeTitle).toBeVisible();
    await summary.press("Enter");
    await expect(purposeTitle).toBeHidden();
    await page.goto(`${origin}/about/studio#creator-desk-title`);
    await expect(purposeTitle).toBeVisible();
    await expect(purposeTitle).toBeFocused();
    await collectHrefs();
    assert.equal(await page.locator("video").count(), 0, `Video must stay lazy before gesture: ${name}`);

    const tour = introduction.locator("#creator-tour");
    const controls = tour.getByRole("group", { name: /^(작업실 영역 고르기|Choose a studio area)$/u }).getByRole("button");
    const targets = ["/studio/canvas", "/studio/comic", "/studio/canvas", "/studio/new", "/studio/publish"];
    await expect(controls).toHaveCount(targets.length);
    for (const [index, target] of targets.entries()) {
      const control = controls.nth(index);
      await control.press("Enter");
      await expect(control).toHaveAttribute("aria-pressed", "true");
      const destination = tour.locator("article a[href]");
      await expect(destination).toBeVisible();
      await expect(destination).toHaveAttribute("href", target);
      await collectHrefs();
    }
    for (const href of requiredDestinations) {
      assert(
        exposedHrefs.has(href),
        `Purpose homepage must expose ${href}: ${name}`,
      );
    }

    const bounds = await purposeTitle.boundingBox();
    assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1, `Clipped purpose title: ${name}`);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
      false,
      `Horizontal overflow: ${name}`,
    );
    assert.deepEqual(errors, [], `Uncaught page errors: ${name}`);
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify({ status: "passed", viewports: viewports.map(([name]) => name) }, null, 2));
