import { directionMode } from "../apps/web/src/domains/learn/direction/direction-lab-registry";
import { LESSONS, TERMS } from "../apps/web/src/domains/learn/learning-content";
import { learningProgressStorageKey } from "../apps/web/src/domains/learn/learning-storage";

import { expect, test } from "./fixtures/non-studio-test";
import { openLessonDisclosure, openLessonLab, openLessonNotes, selectLessonStep } from "./helpers/learning-lesson-steps";

import type { Page } from "@playwright/test";

// 로그인하지 않은 학습자의 진도는 게스트 파티션 키에 저장된다(learning-storage의 소유자별 키).
const GUEST_STORAGE_KEY = learningProgressStorageKey("guest");

/**
 * 학습 홈은 탭 허브(?view=today|paths|library|skills)이고 강좌 카드는 '전체 강좌' 탭에만 있다.
 * 목록은 처음 몇 개만 보여 주고 '강좌 더 보기'로 늘리므로, 모든 카드가 보일 때까지 늘린다.
 */
async function showEveryLesson(page: Page) {
  await page.locator(".learn-card").first().waitFor();
  const more = page.getByRole("button", { name: /강좌 더 보기/u });
  while (await more.count()) await more.click();
}

async function showEveryGlossaryTerm(page: Page) {
  await page.locator(".learn-term-card").first().waitFor();
  const expandAll = page.getByRole("button", { name: "전체 펼치기", exact: true });
  if (await expandAll.count()) await expandAll.click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("toonstudio-compat-dismissed", "true"));
  await page.route("**/api/auth/session**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify({ authenticated: false, user: null }),
    });
  });
});

test("curriculum, glossary and invalid addresses render", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/learn?view=library");
  await showEveryLesson(page);
  await expect(page.locator(".learn-card")).toHaveCount(LESSONS.length);
  await page.goto("/learn/glossary");
  await showEveryGlossaryTerm(page);
  await expect(page.locator(".learn-term-card")).toHaveCount(TERMS.length);
  await page.goto("/learn/lessons/does-not-exist");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("학습 페이지를 찾을 수 없어요.");
  expect(errors).toEqual([]);
});

for (const lesson of LESSONS) {
  test(`lesson ${lesson.id} renders its complete exercise`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`/learn/lessons/${lesson.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(lesson.title);
    if (directionMode(lesson.id)) {
      const practice = await selectLessonStep(page, "한 과제");
      await openLessonDisclosure(page, /^예제 움직여 보며 이해하기$/u);
      const lab = practice.locator(".direction-lab");
      await expect(lab).toBeVisible();
      await expect(lab.getByRole("heading", { name: "연출 실험실", exact: true })).toBeVisible();
      await expect(lab.locator(".direction-sequence-lab, .direction-camera-lab, .direction-expression-lab")).toHaveCount(1);
    } else {
      const lab = await openLessonLab(page);
      await expect(lab.getByRole("slider")).toHaveCount(2);
    }
    await selectLessonStep(page, "자가 확인");
    await expect(page.getByRole("button", { name: "이 강좌 학습 완료", exact: true })).toBeDisabled();
    expect(errors).toEqual([]);
  });
}

test("Korean and English search, bookmarks, deep links and back navigation", async ({ page }) => {
  await page.goto("/learn/glossary");
  await page.getByLabel("용어 검색", { exact: true }).fill("CLIPPING");
  await expect(page.locator(".learn-term-card")).toHaveCount(1);
  await page.getByRole("button", { name: "클리핑 저장", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "클리핑 저장", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator(".learn-term-card h2 a").click();
  await expect(page).toHaveURL(/term=clipping/u);
  await expect(page.locator(".learn-term-card details")).toHaveAttribute("open", "");
  await page.goBack();
  await expect(page.getByLabel("용어 검색", { exact: true })).toHaveValue("CLIPPING");
  await page.getByLabel("용어 검색", { exact: true }).fill("소 실 점");
  await expect(page.locator(".learn-term-card h2")).toHaveText("소실점");
});

test("completion requires the assignment and correct quiz, survives reload, and revokes on uncheck", async ({ page }) => {
  const lesson = LESSONS[0];
  await page.goto(`/learn/lessons/${lesson.id}`);
  const check = await selectLessonStep(page, "자가 확인");
  const finish = check.getByRole("button", { name: "이 강좌 학습 완료", exact: true });
  await check.getByRole("radio").nth(lesson.quiz.answer).check();
  await expect(finish).toBeDisabled();
  await expect(check.getByRole("checkbox")).toHaveCount(lesson.checks.length);
  for (const checkbox of await check.getByRole("checkbox").all()) await checkbox.check();
  await (await openLessonNotes(page)).fill("컷의 역할을 구분했다.");
  await expect(finish).toBeEnabled();
  await finish.click();
  await page.reload();
  await expect(page.getByRole("button", { name: "학습 완료됨", exact: true })).toBeDisabled();
  await expect(await openLessonNotes(page)).toHaveValue("컷의 역할을 구분했다.");
  await check.getByRole("checkbox").first().uncheck();
  await expect(finish).toBeDisabled();
});

test("reduced motion remains step-readable and mobile has no document overflow", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/learn/lessons/camera-perspective");
  const lab = await openLessonLab(page);
  await expect(lab.getByRole("button", { name: "설명 재생", exact: true })).toBeDisabled();
  await lab.getByRole("button", { name: "3단계", exact: true }).click();
  await expect(lab.locator(".learn-caption")).toContainText("눈높이");
  await lab.getByRole("slider").first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(lab.getByRole("slider").first()).toHaveValue("131");
  for (const path of ["/learn", "/learn/glossary", "/learn/studio", "/learn/lessons/lettering"]) {
    await page.goto(path);
    if (path === "/learn") {
      await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "배우기", exact: true })).toBeVisible();
      await expect(page.getByRole("group", { name: "강의 목록", exact: true })).toBeVisible();
    } else {
      await expect(page.locator(".learn-page")).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("malformed storage and unavailable persistent writes do not crash learning", async ({ page }) => {
  await page.goto("/learn?view=library");
  await page.evaluate((key) => localStorage.setItem(key, "{invalid-json"), GUEST_STORAGE_KEY);
  await page.reload();
  await showEveryLesson(page);
  await expect(page.locator(".learn-card")).toHaveCount(LESSONS.length);
  await page.addInitScript((guestKey: string) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === guestKey) throw new DOMException("full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  }, GUEST_STORAGE_KEY);
  await page.goto("/learn/lessons/story-board");
  await (await openLessonNotes(page)).fill("저장 실패 중에도 유지할 메모");
  const check = await selectLessonStep(page, "자가 확인");
  await check.getByRole("checkbox").first().check();
  await expect(page.getByLabel("나의 실습 메모", { exact: true })).toHaveValue("저장 실패 중에도 유지할 메모");
  const warning = page.locator(".learn-page > [role=status]");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("기록을 기기에 저장하지 못했어요");
});

test("reset is explicit and does not erase records on cancel", async ({ page }) => {
  await page.goto("/learn/lessons/story-board");
  await (await openLessonNotes(page)).fill("보존할 메모");
  await page.getByRole("button", { name: "학습 기록 초기화…", exact: true }).click();
  await page.getByRole("button", { name: "취소", exact: true }).click();
  await expect(page.getByLabel("나의 실습 메모", { exact: true })).toHaveValue("보존할 메모");
  await page.getByRole("button", { name: "학습 기록 초기화…", exact: true }).click();
  await page.getByRole("button", { name: "모두 지우기", exact: true }).click();
  await expect(page.getByLabel("나의 실습 메모", { exact: true })).toHaveValue("");
});

test("personal plan persists, opens its guided path, and combines library filters", async ({ page }) => {
  // 목표·시간 설정은 접힌 영역이며 주소 해시(#learn-plan)로 펼쳐 시작한다. 새로고침해도 해시가 남아 같은 상태로 열린다.
  await page.goto("/learn#learn-plan");
  await page.locator("#learn-goal").selectOption("publish");
  await page.locator("#learn-level").selectOption("advanced");
  await page.locator("#learn-session-minutes").selectOption("45");
  await expect(page.locator(".learn-plan-result").getByRole("heading", { level: 3 })).toHaveText("첫 회차 게시 준비");
  await page.reload();
  await expect(page.locator("#learn-goal")).toHaveValue("publish");
  await expect(page.locator("#learn-level")).toHaveValue("advanced");
  await expect(page.locator("#learn-session-minutes")).toHaveValue("45");
  // 새로고침 뒤에는 접힌 채로 열릴 수 있으니 닫혀 있으면 펼친다.
  const closedPlan = page.locator("#learn-plan:not([open]) > summary");
  if (await closedPlan.count()) await closedPlan.click();
  await page.getByRole("link", { name: /추천 경로 자세히 보기/u }).click();
  await expect(page).toHaveURL(/\/learn\/paths\/publish-ready$/u);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("첫 회차 게시 준비");
  await expect(page.locator(".learn-path-course-list li")).toHaveCount(4);
  await page.goto("/learn?view=library");
  // 진행 상태는 '필터 더 보기' 안에 있다.
  await page.locator(".learn-filter-more summary").click();
  await page.getByRole("combobox", { name: "진행 상태", exact: true }).selectOption("not-started");
  await showEveryLesson(page);
  await expect(page.locator(".learn-card")).toHaveCount(LESSONS.length);
  await page.getByRole("searchbox", { name: "강좌 검색", exact: true }).fill("클리핑");
  await expect(page.locator(".learn-card")).toHaveCount(1);
  await expect(page.locator(".learn-card h3")).toHaveText("밑색·음영·클리핑을 분리해서 이해하기");
});
