import { expect, test } from "./fixtures/non-studio-test";
import { openPageExtras } from "./helpers/page-extras";

import type { Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  });
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (/\/auth\/session$/u.test(pathname)) {
      await route.fulfill({ status: 200, json: { authenticated: false, user: null } });
      return;
    }
    await route.fulfill({
      status: 503,
      json: { message: "Engineering story browser regression", error: "Service Unavailable" },
    });
  });
});

/** 접힌 구역의 이름표 옆 숫자(담긴 개수). */
async function countOnFold(page: Page, name: string): Promise<number> {
  const summary = page.getByRole("region", { name, exact: true }).locator("summary").first();
  await expect(summary, `${name} 구역에 적힌 개수`).toHaveText(/[1-9]\d*\s*$/u);
  return Number((await summary.textContent())?.match(/(\d+)\s*$/u)?.[1]);
}

/** 화면에 적힌 "… N …" 문구에서 첫 숫자를 읽는다. 개수를 스펙에 적어 두면 콘텐츠가 늘 때마다 낡는다(챕터 31 → 40, 참고 카드 13 → 15). */
async function numberShownIn(page: Page, text: RegExp, pick: RegExp): Promise<number> {
  const shown = await page.getByText(text).first().textContent();
  const value = Number(shown?.match(pick)?.[1]);
  expect(value, `${String(text)} 문구에서 읽은 개수`).toBeGreaterThan(0);
  return value;
}

test("mobile engineering hub leads to every evidence-backed chapter", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/about/technology");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("기술");
  const documents = page.getByRole("group", { name: "기술 문서", exact: true });
  const story = documents.getByRole("link", { name: "제작 스토리", exact: true });
  await expect(story).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "발표 모드", exact: true })).toHaveAttribute("href", "/about/technology/deck");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);

  // 허브가 약속한 챕터 수를 먼저 읽고, 제작 스토리의 본문·목차가 그 수와 같은지 본다.
  const promised = await countOnFold(page, "제작 기록");

  await story.click();
  await expect(page).toHaveURL(/\/about\/technology\/story$/u);
  await expect(page.locator("article[id]")).toHaveCount(promised);
  await expect(page.locator('nav[aria-label="기술 스토리 목차"]').first().locator('a[href^="#"]')).toHaveCount(promised);

  // 묶음 → 챕터 → 근거 순으로 펼치면 코드 경로까지 읽을 수 있다.
  const firstChapter = page.locator("article[id]").first();
  await page.locator("section").filter({ has: firstChapter }).locator("summary").first().click();
  const chapterSummary = firstChapter.locator("summary").first();
  await chapterSummary.click();
  const evidence = firstChapter.locator("details details").filter({ has: page.locator("code") }).first();
  if (await evidence.count()) await evidence.locator("summary").first().click();
  await expect(firstChapter.locator("code").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
});

test("engineering hub shows where to start and three reading routes before the long chapter library", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/about/technology");

  // 처음이라면: 구조(아키텍처)와 재료(라이브러리) 두 해설이 문서 묶음의 맨 앞이다.
  const start = page.getByRole("group", { name: "기술 문서", exact: true });
  await expect(start.getByRole("link").first()).toHaveAttribute("href", "/about/technology/architecture");
  await expect(start.getByRole("link").nth(1)).toHaveAttribute("href", "/about/technology/libraries");

  // 읽는 길은 세 가지다. 길마다 대상·단계 링크·시작 단추가 있다.
  const reading = page.getByRole("region", { name: "읽는 길", exact: true });
  const readingToggle = reading.locator("summary").first();
  await readingToggle.focus();
  await page.keyboard.press("Enter");
  await expect(readingToggle).toBeFocused();
  const routes = reading.locator("section").filter({ has: page.getByRole("heading", { level: 3, name: "훑어보기", exact: true }) }).last();
  await expect(routes.getByRole("article")).toHaveCount(3);
  await expect(routes.getByRole("heading", { level: 3 })).toHaveText(["훑어보기", "이해하기", "깊이 파고들기"]);

  // 챕터 도서관(카드가 길게 이어진다)은 시작점과 읽는 길 뒤에 온다.
  const startTop = await start.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
  const libraryTop = await page.locator("#engineering-library").evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
  expect(libraryTop).toBeGreaterThan(startTop);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);

  // 시작점에서 아키텍처 해설로 들어가면 머리말이 질문·대상·다음에 읽을 것을 말하고, 다음은 라이브러리 해설이다.
  await start.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/about\/technology\/architecture$/u);
  // 앞 화면이 아직 남아 있을 때 그 머리를 누르지 않게, 새 문서의 이름표를 기다린다.
  await expect(page.getByRole("button", { name: "아키텍처, 기술 문서", exact: true })).toBeVisible();
  const guide = page.locator("dl").filter({ hasText: "이 페이지가 답하는 질문" });
  const guideToggle = await openPageExtras(page);
  await expect(guideToggle).toBeFocused();
  await expect(guide).toBeVisible();
  await expect(guide).toContainText("이런 분께");
  const nextGuide = guide.getByRole("link", { name: /라이브러리/u });
  await expect(nextGuide).toHaveAttribute("href", "/about/technology/libraries");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
  await nextGuide.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/about\/technology\/libraries$/u);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
});

test("guide filters and deck shortcuts preserve control keyboard behavior", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/about/technology/guides");

  const liveFilter = page.getByRole("group", { name: "가이드 상태 필터", exact: true }).getByRole("button");
  await liveFilter.click();
  await page.locator(".more-menu__item").filter({ hasText: /^운영 경로 \d+$/u }).click();
  await expect(liveFilter).toHaveText("운영 경로");
  // 거르면 해당 구역이 스스로 펼쳐져 결과가 바로 보인다.
  await expect(page.getByRole("heading", { name: "작업 중심 성능 예산" })).toBeVisible();

  await page.goto("/about/technology/deck");
  const previous = page.getByRole("button", { name: "이전", exact: true });
  const notes = page.getByRole("button", { name: "발표자 노트", exact: true });
  await expect(previous).toBeDisabled();

  await notes.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await expect(previous).toBeDisabled();

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("ArrowRight");
  await expect(previous).toBeEnabled();
  // 정본 주소는 ?track=talk#slide-N 이다(슬라이드 번호는 1부터). 이전 #deck=seminar:N 형식은 열린 뒤 이 형식으로 바뀐다.
  await expect(page).toHaveURL(/\?track=talk#slide-2$/u);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
});

test("reference search and the incident log it points to remain usable on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/about/technology/references");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("참고 자료");
  // 카드 수는 접힌 구역 이름표가 말하는 수와 같아야 한다.
  const references = await countOnFold(page, "기술과 자료");
  await expect(page.locator("[data-reference-card]")).toHaveCount(references);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);

  await page.getByRole("searchbox").fill("Blender MCP");
  await expect(page.locator("[data-reference-card]")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Blender MCP" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);

  // 장애 기록은 참고 자료가 아니라 심화 노트로 옮겼고, 이 페이지는 그 링크만 둔다.
  await page.getByRole("searchbox").fill("");
  const incidentLink = page.getByRole("link", { name: "심화 노트의 장애 기록" });
  await expect(incidentLink).toHaveAttribute("href", "/about/technology/field-notes#incidents");
  await incidentLink.click();
  await expect(page).toHaveURL(/\/about\/technology\/field-notes#incidents$/u);

  // 기록 주소로 들어오면 그 기록이 펼쳐진다(#incidents 는 구역 주소라 첫 기록만 펼친다).
  await page.evaluate(() => {
    window.location.hash = "service-worker-update-race";
  });
  const incident = page.locator("#service-worker-update-race");
  await expect(incident).toHaveJSProperty("open", true);
  await expect(incident.getByText("잘못된 접근", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
});

test("field notes expose workers, PWA, free-first AI, Blender, Open APIs and troubleshooting on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/about/technology/field-notes");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("심화 노트");
  const fieldNotes = page.getByRole("region", { name: "심화 노트", exact: true });
  // 운영 빌드는 정적 JSON을 비동기로 읽는다. 제목이 보일 때의 초기 0을 노트 수로 확정하지 않는다.
  const notesBadge = fieldNotes.locator("h2 + span");
  await expect(notesBadge, "심화 노트 구역에 적힌 개수").toHaveText(/^[1-9]\d*$/u);
  const listedNotes = Number((await notesBadge.textContent())?.trim());
  expect(listedNotes).toBeGreaterThan(0);
  await expect(fieldNotes.locator("[data-engineering-field-note]")).toHaveCount(listedNotes);
  for (const category of ["workers-pwa", "ai-cost", "three-d-dcc", "open-data", "reliability"]) {
    await expect(fieldNotes.locator(`[data-engineering-field-note="${category}"]`).first()).toBeAttached();
  }
  // 장애·Open API 묶음은 접혀 있고, 펼치면 안의 글이 나온다. 심화 노트 목록은 접지 않고 바로 보인다.
  for (const name of ["장애와 교훈", "Open API 어댑터"]) {
    await page.getByRole("region", { name, exact: true }).locator("summary").first().press("Enter");
  }
  // 노트 수는 검색 결과 줄("N개 / 전체 M개 노트")의 전체 수와 같아야 한다.
  const totalNotes = await numberShownIn(page, /^\d+개 \/ 전체 \d+개 노트$/u, /전체 (\d+)개/u);
  expect(totalNotes).toBe(listedNotes);
  await expect(fieldNotes.getByRole("status")).toHaveText(`${listedNotes}개 / 전체 ${totalNotes}개 노트`);
  await expect(page.locator("[data-engineering-field-note]")).toHaveCount(totalNotes);
  await expect(page.locator("#open-api article").first()).toBeVisible();
  await expect(page.locator("#service-worker-update-race")).toBeVisible();
  // 참고한 제품과 채택 경계는 참고 자료로 옮겼으므로 이 페이지에는 제목이 아니라 이동 링크가 있다.
  await page.getByRole("region", { name: "기준일과 이어 볼 자료", exact: true }).locator("summary").first().press("Enter");
  await expect(page.getByRole("link", { name: "참고한 제품 보기" })).toHaveAttribute(
    "href",
    "/about/technology/references#reference-products",
  );

  await page.getByRole("button", { name: "거르기", exact: true }).click();
  const filters = page.getByRole("group", { name: "노트 분야 필터", exact: true });
  const blenderFilter = filters.getByRole("button", { name: /^Blender · 3D/u });
  await blenderFilter.click();
  await expect(blenderFilter).toHaveAttribute("aria-pressed", "true");
  const threeDNotes = page.locator('[data-engineering-field-note="three-d-dcc"]');
  // 거르면 묶음이 펼쳐지고 노트마다 제목 줄이 보인다. 본문은 노트를 펼치면 나온다.
  await expect(page.locator("#field-notes article").filter({ has: threeDNotes }).first()).toBeVisible();
  await page.locator("#field-notes article").filter({ has: threeDNotes }).first().locator("summary").first().press("Enter");
  await expect(threeDNotes.first()).toBeVisible();
  await expect(page.locator("[data-engineering-field-note]")).toHaveCount(await threeDNotes.count());

  await filters.getByRole("button", { name: /^전체/u }).click();
  await page.getByRole("searchbox", { name: "기술 노트 검색" }).fill("MediaPipe");
  await expect(page.locator('[data-engineering-field-note-id="browser-local-ai"]')).toHaveCount(1);
  await expect(page.locator("[data-engineering-field-note]")).toHaveCount(1);
  await expect(page.getByText(`1개 / 전체 ${totalNotes}개 노트`, { exact: true })).toBeVisible();
  await page.getByRole("searchbox", { name: "기술 노트 검색" }).fill("");

  // 공식 문서 링크는 Open API 제공처 카드마다 하나씩 있다. 제품 비교 링크("공식 사이트")는 참고 자료 페이지로 옮겼으므로 여기서 세지 않는다.
  const providerCards = await page.locator("#open-api article").count();
  expect(providerCards).toBeGreaterThan(0);
  // 제공처 카드는 접지 않고, 공식 문서 링크가 바로 보인다.
  for (const card of await page.locator("#open-api article").all()) {
    await expect(card.getByRole("link", { name: /공식 API 문서/u })).toHaveAttribute("href", /^https:\/\//u);
  }
  await expect(page.getByRole("link", { name: /공식 API 문서/u })).toHaveCount(providerCards);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
});
