import { expect, test } from "./fixtures/non-studio-test";
import { capturePageEvidence } from "./helpers/capture-page-evidence";

import type { Page } from "@playwright/test";

const THEME_STORAGE_KEY = "toonstudio-theme";

function themeEnvelope() {
  return JSON.stringify({
    state: { preference: "light", studioPreference: "inherit", theme: "light" },
    version: 0,
  });
}

async function openFold(page: Page, name: RegExp) {
  const summary = page.locator("main summary").filter({ hasText: name });
  await expect(summary).toBeVisible();
  const details = summary.locator("..");
  if (!await details.evaluate((element) => (element as HTMLDetailsElement).open)) await summary.click();
  await expect(details).toHaveJSProperty("open", true);
}

async function openOperationsDetail(page: Page) {
  await expect(page.getByRole("heading", { name: "개요", exact: true })).toBeVisible();
  await openFold(page, /^더 보기$/u);
  const summary = page.locator("summary").filter({ hasText: "운영 자세히 보기" });
  const details = summary.locator("..");
  await expect(summary).toBeVisible();
  await expect(details).toHaveJSProperty("open", false);
  await summary.click();
  await expect(details).toHaveJSProperty("open", true);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ language, themeKey, theme }) => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: language }, version: 0 }));
    localStorage.setItem(themeKey, theme);
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, { language: "ko", themeKey: THEME_STORAGE_KEY, theme: themeEnvelope() });

  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (/\/auth\/session$/u.test(pathname)) {
      await route.fulfill({ status: 200, json: { authenticated: false, user: null } });
      return;
    }
    await route.fulfill({ status: 503, json: { message: "Deliberate offline fixture" } });
  });
});

test("predictive risk stays explainable and requires explicit registration on mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/production/projects/sample-project/overview", { waitUntil: "domcontentloaded" });

  await openOperationsDetail(page);
  await expect(page.getByRole("heading", { name: "위험 미리 보기", exact: true })).toBeVisible();
  await expect(page.getByText("왜 위험한가").first()).toBeVisible();
  await expect(page.getByText("예상 영향").first()).toBeVisible();
  await expect(page.getByText("권장 대응").first()).toBeVisible();
  await expect(page.getByText(/자동으로 담당자나 일정을 바꾸지 않아요/u)).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

  const riskPanel = page.locator("[data-production-risk-intelligence]");
  const firstRegister = riskPanel.getByRole("button", { name: /예측 신호를 제작 위험으로 등록/u }).first();
  const signalTitle = await firstRegister.locator("xpath=ancestor::article[1]").getByRole("heading", { level: 3 }).innerText();
  const register = riskPanel.getByRole("button", { name: `${signalTitle} 예측 신호를 제작 위험으로 등록`, exact: true });
  await expect(register).toBeEnabled();
  const signalCard = register.locator("xpath=ancestor::article[1]");
  await register.click();
  await expect(signalCard.getByText("위험 목록에 등록됨", { exact: true })).toBeVisible();
  await expect(register).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "제작 위험으로 등록했어요" })).toBeVisible();

  await capturePageEvidence(page, testInfo, "production-risk-overview-mobile");
  expect(pageErrors).toEqual([]);
});

test("schedule workspace exposes predicted risk as a distinct operational filter", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/production/projects/sample-project/schedule", { waitUntil: "domcontentloaded" });

  await openFold(page, /일정 작업실/u);
  await expect(page.getByRole("heading", { name: "일정·용량 작업실" })).toBeVisible();
  await expect(page.getByText("예측 위험", { exact: true }).first()).toBeVisible();
  // 거르기는 "보기·거르기"를 펼쳐야 나온다.
  await openFold(page, /보기·거르기/u);
  const filter = page.getByLabel("위험 필터");
  await expect(filter.locator('option[value="predicted"]')).toHaveText("예측 위험");
  await filter.selectOption("predicted");
  await expect(filter).toHaveValue("predicted");
  await expect(page.getByText("현재 필터에 맞는 작업이 없어요.")).toHaveCount(0);
  await expect(page.getByText(/마감보다 약|선행 작업|현재 작업이 차단/u).first()).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await capturePageEvidence(page, testInfo, "production-risk-schedule-mobile");
  expect(pageErrors).toEqual([]);
});

test("recovery scenarios compare outcomes and apply only an explicit reversible change", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/production/projects/sample-project/overview", { waitUntil: "domcontentloaded" });

  await openOperationsDetail(page);
  const recoveryPanel = page.locator("[data-production-recovery-scenarios]");
  await expect(recoveryPanel.getByRole("heading", { name: "복구 계획 비교", exact: true })).toBeVisible();
  await expect(page.getByText(/원본 데이터에 적용하지 않고/u)).toBeVisible();
  const selector = recoveryPanel.getByLabel("계획을 비교할 위험", { exact: true });
  await selector.selectOption("blocker:task-episode-12-background");
  await expect(selector).toHaveValue("blocker:task-episode-12-background");
  await expect(page.getByText("마감 2일 재조정", { exact: true })).toBeVisible();
  await expect(recoveryPanel.getByText("막힌 입력 즉시 확정", { exact: true })).toBeVisible();
  await expect(page.getByText("미리보기 전용").first()).toBeVisible();
  await expect(page.getByText("위험 점수").first()).toBeVisible();
  await expect(page.getByText("예상 개선").first()).toBeVisible();

  const apply = recoveryPanel.getByRole("button", { name: "마감 2일 재조정 복구 계획 적용", exact: true });
  const appliedStatus = recoveryPanel.getByRole("status").filter({ hasText: "마감 2일 재조정 적용됨" });
  await expect(appliedStatus).toHaveCount(0);
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(page.getByRole("status").filter({ hasText: "복구 계획을 적용했어요" })).toBeVisible();
  const undo = recoveryPanel.getByRole("button", { name: "마감 2일 재조정 복구 계획 되돌리기", exact: true });
  await expect(appliedStatus).toBeVisible();
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(page.getByRole("status").filter({ hasText: "복구 계획을 되돌렸어요" })).toBeVisible();
  await expect(undo).toHaveCount(0);
  await expect(appliedStatus).toHaveCount(0);
  await expect(apply).toBeEnabled();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await capturePageEvidence(page, testInfo, "production-recovery-scenario-mobile");
  expect(pageErrors).toEqual([]);
});
