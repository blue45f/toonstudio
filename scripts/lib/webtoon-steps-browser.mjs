import { reviewPublicSample } from "./public-opening-browser-contract.mjs";
import assert from "node:assert/strict";
import { expect } from "@playwright/test";

/** 처음 온 작가가 이동할 실제 목적지. 원고와 권한이 없을 때만 여는 화면을 확인한다. */
const stops = [
  ["기획", "plan", "/story-lab"],
  ["캐릭터·세계", "assets", "/studio/assets/characters/new"],
  ["대본·콘티", "storyboard", "/studio/comic"],
  ["작화", "create", "/studio/new"],
  ["검수·협업", "review", "/home"],
  ["저장·내보내기", "recovery", "/studio/publish"],
  ["연재 관리", "publish", "/production"],
];

export async function checkWebtoonSteps({ page, open, measure, output, width }) {
  const nav = await open("/create?section=pipeline", "[data-studio-stage-handoff-bar]");
  const steps = nav.getByRole("list", { name: "제작 순서" });
  const links = steps.getByRole("link");
  await expect(links).toHaveCount(stops.length);
  await expect(nav.locator("[data-handoff-optional]").first()).toBeHidden();
  await expect(steps.locator("[aria-current=step]")).toHaveCount(1);
  await measure(page, nav, output, `steps-${width}`, ".webtoon-route__stages a, summary, .webtoon-route__moves a");
  await reviewPublicSample(page, `steps-${width}`, await nav.screenshot({ scale: "css", animations: "disabled" }));
  for (const [i, [label, art, href]] of stops.entries()) {
    const link = links.nth(i);
    await expect(link.locator("strong")).toHaveText(label);
    await expect(link).toHaveAttribute("href", href);
    const illustration = link.locator("[data-artwork-concept]");
    await expect(illustration).toHaveAttribute("data-visual-purpose", art);
    await expect(illustration.locator("img").first()).toBeVisible();
    await expect(illustration).toHaveAttribute("aria-hidden", "true");
    if (i === 0) await link.focus();
    else await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    const box = await link.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, label);
  }
  await expect(links.nth(5)).toHaveAccessibleDescription(/업로드·예약은 해당 채널에서 해요/u);
  const more = nav.locator("summary");
  await page.keyboard.press("Tab");
  await expect(more).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(nav.locator("[data-handoff-optional]")).toHaveCount(2);
  await expect(nav.locator('[data-handoff-optional="motion-dubbing"]')).toHaveAttribute("href", "/studio/motion-webtoon");
  await expect(nav.locator('[data-handoff-optional="promo-cards"]')).toHaveAttribute("href", "/showcase/promo");
  await measure(page, nav, output, `tools-${width}`, ".webtoon-route__more a, summary");
  await more.press("Enter");
  await expect(nav.locator("[data-handoff-optional]").first()).toBeHidden();
  await links.last().press("Enter");
  await expect(page.locator(".production-front-intro .series-week")).toBeVisible({ timeout: 30000 });
  await page.goBack();
  await expect(steps).toBeVisible({ timeout: 25000 });
}
