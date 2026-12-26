import { expect, test } from "@playwright/test";

import {
  STUDIO_BETA_NOTICE_REVISION,
  STUDIO_BETA_NOTICE_STORAGE_KEY,
} from "../apps/web/src/domains/creator/workspace/beta-notice-storage";

const SHAPER = '[data-character-shaper="true"]';
const QUICKSTART_KEY = "toonstudio-studio-quick-start-dismissed";
const MOBILE_HINT_KEY = "toonstudio-studio-mobile-hint-dismissed";

test("Character Platform V3 executes its authoring core inside the browser", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(({
    quickstart,
    mobileHint,
    betaNoticeKey,
    betaNoticeRevision,
  }) => {
    localStorage.setItem(quickstart, "1");
    localStorage.setItem(mobileHint, "1");
    localStorage.setItem(betaNoticeKey, betaNoticeRevision);
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, {
    quickstart: QUICKSTART_KEY,
    mobileHint: MOBILE_HINT_KEY,
    betaNoticeKey: STUDIO_BETA_NOTICE_STORAGE_KEY,
    betaNoticeRevision: STUDIO_BETA_NOTICE_REVISION,
  });

  await page.goto("/studio/character", { waitUntil: "domcontentloaded" });
  await page.locator(SHAPER).waitFor({ timeout: 120_000 });
  await page.locator(`${SHAPER} canvas`).first().waitFor({ timeout: 120_000 });

  const launcher = page.locator(`${SHAPER} [data-character-quality-trigger="true"]`);
  await expect(launcher).toBeVisible();
  // The launcher is portaled into the moving 3D shell. Keyboard activation verifies the accessible
  // browser path without making the gate depend on a continuously animating pointer hit box.
  await launcher.focus();
  await expect(launcher).toBeFocused();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "캐릭터 세부 편집" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "캐릭터 세부 편집", exact: true })).toBeVisible();
  await expect(dialog.getByRole("tab", { name: "헤어 가닥" })).toHaveAttribute("aria-selected", "true");
  await dialog.getByRole("tab", { name: "환경 검사" }).click();

  const runtime = dialog.getByRole("tabpanel", { name: "환경 검사" });
  await expect(runtime.getByRole("heading", { name: "브라우저 3D 실행 상태", exact: true })).toBeVisible();
  await expect(runtime.getByRole("heading", { name: /^캐릭터 문서 v3 · 수정 \d+회$/u })).toBeVisible();
  await expect(runtime.getByText("웹 실행", { exact: true })).toBeVisible();
  await expect(runtime.getByText("설치 불필요", { exact: true })).toBeVisible();

  const kernelRows = runtime.locator("li").filter({ hasText: /viewport|kernel|project store|output/iu });
  await expect(kernelRows).not.toHaveCount(0);
  await expect(dialog.getByText(/manifold-wasm-(?:worker|main)/u)).toBeVisible();
  await expect(dialog.getByText(/occt-wasm-(?:worker|main)/u)).toBeVisible();

  await dialog.getByRole("button", { name: "3D 코어 검증" }).click();
  await expect(dialog.getByRole("status")).toContainText("브라우저 3D 코어 정상", {
    timeout: 30_000,
  });
  await expect(dialog.getByRole("status")).toContainText(/정점 \d+개 · 삼각형 \d+개/u);
});
