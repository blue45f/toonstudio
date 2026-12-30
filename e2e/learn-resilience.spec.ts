import { readFile } from "node:fs/promises";

import { EMPTY_LESSON } from "../apps/web/src/domains/learn/learning-model";
import { learningProgressStorageKey } from "../apps/web/src/domains/learn/learning-storage";

import { expect, test, installBetaEventDismissal } from "./fixtures/non-studio-test";
import { openLessonLab, openLessonNotes } from "./helpers/learning-lesson-steps";

import type { Page } from "@playwright/test";

// 로그인하지 않은 학습자의 진도는 게스트 파티션 키에 저장된다(learning-storage의 소유자별 키).
const GUEST_STORAGE_KEY = learningProgressStorageKey("guest");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("toonstudio-compat-dismissed", "true"));
});

function backup(notes: string) {
  return JSON.stringify({
    format: "toonstudio-learning-backup", version: 1,
    progress: { version: 1, lessons: { "story-board": { ...EMPTY_LESSON, notes }, "color-layers": { ...EMPTY_LESSON, notes: "새 채색 메모" } }, bookmarks: ["layer"] },
  });
}

/** 저장하거나 복구한 메모가 있는 첫 강의는 지금 이어서 배우기의 주 대상이다. */
async function openStoryBoardFromHub(page: Page) {
  const resume = page.getByRole("main").getByRole("link", { name: "이어서 배우기", exact: true });
  await expect(resume).toHaveAttribute("href", "/learn/lessons/story-board?from=first-three-panels");
  await resume.click();
  await expect(page).toHaveURL((url) => url.pathname === "/learn/lessons/story-board"
    && url.searchParams.get("from") === "first-three-panels");
}

/** 쪽 머리의 학습 메뉴(지금 화면 이름이 적힌 단추)로 다른 배우기 화면에 간다. */
async function openLearningDestination(page: Page, name: string, path: string) {
  const trigger = page.getByRole("navigation", { name: "학습 메뉴", exact: true }).getByRole("button");
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.locator('.more-menu__popover[role="menu"], .more-menu__sheet[role="dialog"]');
  const destination = menu.locator("a").filter({ hasText: new RegExp(`^${name}$`, "u") });
  await expect(destination).toHaveAttribute("href", path);
  await destination.click();
  await expect(page).toHaveURL((url) => url.pathname === path);
  await expect(menu).toHaveCount(0);
  if (path === "/learn") {
    await expect(page.getByRole("heading", { name: "배우기", level: 1, exact: true })).toBeVisible();
    const lessons = page.getByRole("region", { name: "같은 경로의 다른 강의", exact: true });
    await expect(lessons.getByRole("group", { name: "강의 목록", exact: true })).toBeVisible();
  }
}

/** 백업·복원은 기록 화면의 '기록 보관'을 펼치면 나온다. */
async function openRecordKeeping(page: Page) {
  const summary = page.locator("summary").filter({ hasText: /^기록 보관/u });
  await summary.press("Enter");
  await expect(summary).toBeFocused();
}

async function openLearningRecords(page: Page) {
  // 강좌 화면에서는 공통 메뉴 대신 이 기기 기록의 펼침 메뉴를 사용한다.
  const summary = page.locator("summary").filter({ hasText: /^강좌 정보와 이 기기 기록$/u });
  await expect(summary).toBeVisible();
  const disclosure = page.locator("details").filter({ has: summary });
  if (await disclosure.getAttribute("open") === null) await summary.press("Enter");
  await expect(disclosure).toHaveJSProperty("open", true);
  const records = disclosure.getByRole("link", { name: "학습 기록 백업·복구", exact: true });
  await expect(records).toHaveAttribute("href", "/learn/records");
  await records.click();
  await expect(page).toHaveURL((url) => url.pathname === "/learn/records");
}

test("exports a real file and restores only after preview and explicit confirmation", async ({ page, browser }) => {
  await page.goto("/learn/lessons/story-board");
  await (await openLessonNotes(page)).fill("내 컷의 호흡 🖋");
  await openLearningRecords(page);
  await expect(page).toHaveURL(/\/learn\/records$/u);
  await openRecordKeeping(page);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "학습 기록 백업", exact: true }).click();
  const download = await downloaded;
  const path = await download.path();
  expect(path).not.toBeNull();
  const raw = await readFile(path!, "utf8");
  expect(JSON.parse(raw).progress.lessons["story-board"].notes).toBe("내 컷의 호흡 🖋");
  const fresh = await browser.newContext();
  try {
    await fresh.addInitScript(() => sessionStorage.setItem("toonstudio-compat-dismissed", "true"));
    const destination = await fresh.newPage();
    await installBetaEventDismissal(destination);
    await destination.goto(new URL("/learn/records", page.url()).href);
    await openRecordKeeping(destination);
    await destination.getByText("백업 파일에서 복원", { exact: true }).click();
    await destination.getByLabel("학습 백업 파일 선택 (.json, 최대 512 KiB)", { exact: true }).setInputFiles({ name: "my-learning.json", mimeType: "application/json", buffer: Buffer.from(raw) });
    await expect(destination.getByRole("heading", { name: "복원 전 확인", exact: true })).toBeVisible();
    expect(await destination.evaluate((key) => localStorage.getItem(key), GUEST_STORAGE_KEY)).toBeNull();
    await destination.getByRole("button", { name: "기존 기록 유지하고 복원", exact: true }).click();
    await openLearningDestination(destination, "학습 홈", "/learn");
    await openStoryBoardFromHub(destination);
    await expect(await openLessonNotes(destination)).toHaveValue("내 컷의 호흡 🖋");
  } finally { await fresh.close(); }
});

test("restoring keeps existing notes and reports invalid files without changing records", async ({ page }) => {
  await page.goto("/learn/lessons/story-board");
  await (await openLessonNotes(page)).fill("덮어쓰면 안 되는 메모");
  await openLearningRecords(page);
  await openRecordKeeping(page);
  await page.getByText("백업 파일에서 복원", { exact: true }).click();
  const input = page.getByLabel("학습 백업 파일 선택 (.json, 최대 512 KiB)", { exact: true });
  await input.setInputFiles({ name: "valid.json", mimeType: "application/json", buffer: Buffer.from(backup("외부 메모")) });
  await expect(page.getByRole("heading", { name: "복원 전 확인", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "기존 기록 유지하고 복원", exact: true }).click();
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), GUEST_STORAGE_KEY);
  expect(saved.lessons["story-board"].notes).toBe("덮어쓰면 안 되는 메모");
  expect(saved.lessons["color-layers"].notes).toBe("새 채색 메모");
  await input.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from('{"version":999}') });
  await expect(page.locator(".learn-backup-preview")).toHaveCount(0);
  await expect(page.locator(".learn-record-tools [role=status]")).toContainText("버전 1 백업");
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), GUEST_STORAGE_KEY)).toEqual(saved);
});

test("cancelling a preview does not import and oversized files are rejected", async ({ page }) => {
  await page.goto("/learn/records");
  await openRecordKeeping(page);
  await page.getByText("백업 파일에서 복원", { exact: true }).click();
  const input = page.getByLabel("학습 백업 파일 선택 (.json, 최대 512 KiB)", { exact: true });
  await input.setInputFiles({ name: "valid.json", mimeType: "application/json", buffer: Buffer.from(backup("메모")) });
  await expect(page.getByRole("heading", { name: "복원 전 확인", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "복원 취소", exact: true }).click();
  expect(await page.evaluate((key) => localStorage.getItem(key), GUEST_STORAGE_KEY)).toBeNull();
  await input.setInputFiles({ name: "oversize.json", mimeType: "application/json", buffer: Buffer.alloc(512 * 1024 + 1, "x") });
  await expect(page.locator(".learn-record-tools [role=status]")).toContainText("512 KiB");
  await expect(page.locator(".learn-backup-preview")).toHaveCount(0);
});

test("mobile comparisons show one readable diagram and keyboard controls switch the view", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/learn/lessons/color-layers");
  const lab = await openLessonLab(page);
  const svg = lab.locator(".learn-diagram");
  await expect(svg).toHaveAttribute("data-view", "comparison");
  await lab.getByRole("button", { name: "기준만", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(svg).toHaveAttribute("viewBox", "0 0 320 360");
  await lab.getByRole("button", { name: "비교만", exact: true }).click();
  await expect(svg).toHaveAttribute("viewBox", "320 0 320 360");
  expect(await lab.locator(".learn-diagram-scroll").evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await test.info().attach("mobile-clipping-comparison", { body: await lab.screenshot(), contentType: "image/png" });
});

test("shared lab state restores paused and clipboard denial provides a privacy-safe manual link", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new DOMException("blocked", "NotAllowedError"); } } }));
  await page.goto("/learn/lessons/color-layers?labValue=72&labFrame=200&labView=reference&notes=private&token=secret");
  const practice = page.getByRole("region", { name: "직접 만들어 보세요", exact: true });
  const step = page.getByRole("navigation", { name: "수업 단계", exact: true }).getByRole("button", { name: "한 과제", exact: true });
  // 공유 주소 자체가 조작 단계를 열어야 한다. helper로 수동 이동해서 잘못된 진입을 가리지 않는다.
  await expect(step).toHaveAttribute("aria-current", "step");
  const lab = practice.locator(".learn-lab");
  await expect(lab).toBeVisible();
  await expect(lab.getByRole("slider").first()).toHaveValue("72");
  await expect(lab.getByRole("slider").nth(1)).toHaveValue("200");
  await expect(lab.getByRole("button", { name: "설명 재생", exact: true })).toBeVisible();
  await lab.getByRole("button", { name: "이 예제 설정 공유", exact: true }).click();
  const input = lab.getByLabel("직접 복사할 예제 링크", { exact: true });
  await expect(input).toBeVisible();
  const link = await input.inputValue();
  expect(link).toContain("labValue=72");
  expect(link).toContain("labFrame=200");
  expect(link).not.toContain("private");
  expect(link).not.toContain("secret");
  await page.goto(link);
  await expect(step).toHaveAttribute("aria-current", "step");
  await expect(lab).toBeVisible();
  await expect(lab.getByRole("slider").first()).toHaveValue("72");
  await expect(lab.getByRole("slider").nth(1)).toHaveValue("200");
  await expect(lab.locator(".learn-diagram")).toHaveAttribute("data-view", "reference");
  await expect(lab.getByRole("button", { name: "설명 재생", exact: true })).toBeVisible();
});

test("failed writes survive real other-tab edits and SPA navigation to record management", async ({ page, context }) => {
  await page.goto("/learn/lessons/story-board");
  await (await openLessonNotes(page)).fill("기준 메모");
  const other = await context.newPage();
  await installBetaEventDismissal(other);
  try {
    await other.addInitScript(() => sessionStorage.setItem("toonstudio-compat-dismissed", "true"));
    await other.goto(new URL("/learn/lessons/story-board", page.url()).href);
    await page.evaluate((guestKey) => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === guestKey) throw new DOMException("full", "QuotaExceededError");
        return original.call(this, key, value);
      };
    }, GUEST_STORAGE_KEY);
    await page.getByLabel("나의 실습 메모", { exact: true }).fill("반드시 보존할 미저장 메모");
    await (await openLessonNotes(other)).fill("다른 탭 메모");
    await expect(page.locator(".learn-page > [role=status]")).toContainText("다른 탭");
    await expect(page.getByLabel("나의 실습 메모", { exact: true })).toHaveValue("반드시 보존할 미저장 메모");
    const lessonAddress = page.url();
    await openLearningRecords(page);
    await expect(page.getByRole("heading", { name: "다른 탭의 기록과 충돌했어요", exact: true })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(lessonAddress);
    await expect(await openLessonNotes(page)).toHaveValue("반드시 보존할 미저장 메모");
    await openLearningRecords(page);
    await expect(page.getByRole("heading", { name: "다른 탭의 기록과 충돌했어요", exact: true })).toBeVisible();
    await openLearningDestination(page, "학습 홈", "/learn");
    await openStoryBoardFromHub(page);
    await expect(await openLessonNotes(page)).toHaveValue("반드시 보존할 미저장 메모");
    expect(await other.evaluate((key) => JSON.parse(localStorage.getItem(key)!).lessons["story-board"].notes, GUEST_STORAGE_KEY)).toBe("다른 탭 메모");
  } finally { await other.close(); }
});
