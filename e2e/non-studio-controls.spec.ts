import { expect, test } from "./fixtures/non-studio-test";
import { expectReadableControl } from "./helpers/expect-readable-control";
import { openPageExtras } from "./helpers/page-extras";

const backup = { _app: "toonstudio-library", version: 1, ratings: { "isolated-work": 4.5 }, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
const reference = { id: 'kmas:["id","non-studio-control-fixture"]', title: "검증용 가상 작품", subtitle: "테스트 데이터", writer: "검증용 작가", illustrator: "검증용 작가", publisher: "검증용 출판사", platform: "", genre: "테스트", age: "전체연령", isbn: "", outline: "테스트용 줄거리" };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  });
  await page.route("**/api/**", async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/auth/session")) {
      await route.fulfill({ status: 200, json: { user: null, expires: null } });
    } else {
      await route.fulfill({ status: 503, json: { message: "Isolated browser outage fixture" } });
    }
  });
});

test("workspace primary controls keep their explicit foreground colors", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto("/sitemap");
  await expectReadableControl(page.getByRole("banner").getByRole("link", { name: "작품 시작하기", exact: true }).first());
  await page.getByRole("link", { name: "전체 기능 목록 보기", exact: true }).click();
  await expect(page).toHaveURL(/\/sitemap\/all$/u);
  await expectReadableControl(page.getByRole("link", { name: "제보·제안", exact: true }));

  await page.goto("/events");
  const eventAction = page.getByRole("main").getByRole("link", { name: "참여", exact: true });
  await expect(eventAction).toHaveAttribute("href", /^\/(?:events\/[^/]+|community\/events)$/u);
  await expectReadableControl(eventAction);

  await page.goto("/events/beta-open");
  const signupButtons = page.getByRole("button", { name: "가입하고 6개월 무료 받기", exact: true });
  await expect(signupButtons).toHaveCount(1);
  await expectReadableControl(signupButtons);

  await page.goto("/membership/usage");
  await expectReadableControl(page.getByRole("button", { name: "로그인하기", exact: true }));

  await page.goto("/membership");
  await expectReadableControl(page.getByRole("main").getByRole("link", { name: "시작", exact: true }));
  // 현재 멤버십 소개의 오디오 가이드는 더보기에서 사용자가 직접 열어야 마운트된다.
  await openPageExtras(page);
  const mediaDeck = page.getByTestId("membership-media-deck");
  const audioTitle = "브랜드 필름·비즈니스 제휴·사업 계획·경쟁 비교·멤버십 가이드";
  const audioGuide = mediaDeck.getByRole("button", { name: audioTitle + " (2:00)", exact: true });
  const audio = mediaDeck.locator("audio[controls]");
  await expect(audioGuide).toHaveAttribute("aria-pressed", "false");
  await expect(audio).toHaveCount(0);
  await expectReadableControl(audioGuide);
  await audioGuide.press("Enter");
  await expect(audioGuide).toHaveAttribute("aria-pressed", "true");
  await expectReadableControl(audioGuide);
  await expect(audio).toHaveAttribute("src", "/audio/notebooklm-guides/guide-atlas-brand-business.mp3");
  await expect(audio).toHaveAttribute("preload", "none");
  await expect(audio).toHaveJSProperty("autoplay", false);
  await audioGuide.press("Enter");
  await expect(audioGuide).toHaveAttribute("aria-pressed", "false");
  await expect(audio).toHaveCount(0);

  await page.goto("/about/workflow");
  await expectReadableControl(page.getByRole("main").getByRole("link", { name: "연재 열기", exact: true }));

  await page.goto("/accessibility");
  await expectReadableControl(page.getByRole("button", { name: "포커스 확인 버튼", exact: true }));

  await page.goto("/studio/engines");
  await expectReadableControl(page.getByRole("main").getByRole("button", { name: "실행기 연결", exact: true }));

  await page.goto("/studio/toolchain");
  await expectReadableControl(page.getByRole("main").getByRole("link", { name: "작업 시작", exact: true }));
});

test.describe("mobile campus map keyboard focus", () => {
  // 공간 지도가 있는 관측소에서 선택적 마케팅 닫기 동작을 끄고
  // 실제 지도 대화상자만 대상으로 키보드 진입·복귀를 확인한다.
  test.use({ dismissBetaEvent: false });

  test("campus map opens, closes with Escape and restores keyboard focus", async ({ page }) => {
    await page.goto("/fortune?content=rest");
    await expect(page.locator('[role="dialog"][aria-labelledby="beta-open-gate-title"]')).toHaveCount(0);
    // 공간 지도는 넓은 화면에서 작업공간 머리의 ⋯, 폰에서 아래 탭의 메뉴 안에 있다.
    const trigger = page.locator(".workspace-more-trigger, [data-workspace-menu-trigger]");
    const menu = page.locator('.more-menu__popover[role="menu"], [data-site-menu-panel="true"]');
    const map = page.getByRole("dialog", { name: "공간 지도", exact: true });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    await menu.locator("button, a").filter({ hasText: /^공간 지도$/u }).press("Enter");
    await expect(map).toBeVisible();
    await expect(map.getByRole("navigation", { name: "모든 공간", exact: true }).getByRole("link")).toHaveCount(9);
    await page.keyboard.press("Escape");
    await expect(map).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toBeFocused();
  });
});

test("anonymous account gate opens and dismisses login without submitting credentials", async ({ page }) => {
  await page.goto("/me");
  await page.locator('main button:not([data-auth-trigger])', { hasText: /^로그인$/u }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("settings preserve preferences and require explicit valid backup replacement", async ({ page }, testInfo) => {
  await page.goto("/settings");
  // 다른 영역에 갔다가 '화면'으로 돌아와도 주소와 고른 탭이 맞는다.
  const areas = page.getByRole("tablist", { name: "설정 영역", exact: true });
  await areas.getByRole("tab", { name: "소리", exact: true }).click();
  await expect(areas.getByRole("tab", { name: "소리", exact: true })).toHaveAttribute("aria-selected", "true");
  await areas.getByRole("tab", { name: "화면", exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("view") ?? "display").toBe("display");
  const disclosure = page.getByTestId("settings-rating-scale-disclosure");
  const summary = disclosure.locator("summary").filter({ hasText: /^평점 표시 단위$/u });
  const scale = disclosure.getByRole("radiogroup", { name: "평점 표시 단위", exact: true });
  const hundred = scale.getByRole("radio", { name: "100점", exact: true });
  async function openRatingScale() {
    await expect(summary).toBeVisible();
    await expect(disclosure).toHaveJSProperty("open", false);
    await expect(scale).toHaveCount(0);
    await summary.press("Enter");
    await expect(disclosure).toHaveJSProperty("open", true);
    await expect(scale).toBeVisible();
  }
  await openRatingScale();
  await hundred.click();
  await expect(hundred).toBeChecked();
  await page.reload();
  await expect(areas.getByRole("tab", { name: "화면", exact: true })).toHaveAttribute("aria-selected", "true");
  await openRatingScale();
  await expect(hundred).toBeChecked();
  const dataTab = page.getByRole("tab", { name: "데이터", exact: true });
  await dataTab.click();
  await expect(dataTab).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe("data");
  await expect(page.getByRole("region", { name: "내 데이터", exact: true })).toBeVisible();
  const files = page.getByLabel("서재 백업 파일");
  const initial = await page.evaluate(() => JSON.parse(localStorage.getItem("toonstudio-store") ?? "{}").state?.ratings);
  await files.setInputFiles({ name: "unrelated.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.locator("[data-library-import]").getByRole("alert")).toContainText("기존 기록은 변경하지 않았어요");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("toonstudio-store") ?? "{}").state?.ratings)).toEqual(initial);
  await files.setInputFiles({ name: "library.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByRole("region", { name: "백업 복원 미리보기" })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("toonstudio-store") ?? "{}").state?.ratings)).toEqual(initial);
  await page.getByRole("button", { name: "취소", exact: true }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("toonstudio-store") ?? "{}").state?.ratings)).toEqual(initial);
  await files.setInputFiles({ name: "library.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByRole("region", { name: "백업 복원 미리보기" })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("toonstudio-store") ?? "{}").state?.ratings)).toEqual(initial);
  await page.getByRole("button", { name: "기존 기록 교체 확인" }).click();
  await expect(page.locator("[data-library-import]").getByRole("status")).toContainText("복원했어요");
  await page.reload();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("toonstudio-store") ?? "{}").state?.ratings)).toEqual(backup.ratings);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "내 서재 백업 내보내기", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^toonstudio-library-.*\.json$/u);
  await download.saveAs(testInfo.outputPath("isolated-library-backup.json"));
  await page.screenshot({ path: testInfo.outputPath("settings-390.png"), fullPage: true, animations: "disabled", timeout: 30_000 });
});

test("search supports mobile filters, saved-only and list controls during an outage", async ({ page }) => {
  await page.goto("/search?q=검증");
  const field = page.locator("#search-explorer-query");
  await expect(field).toHaveValue("검증");
  await field.fill("두번째 검색");
  // Let the real query navigation settle before checking modal focus restoration.
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("두번째 검색");
  // 시트가 열려 배경이 inert 상태가 되어도 같은 호출 버튼의 펼침 상태를 읽는다.
  const toggle = page.locator('button[aria-controls="search-filter-panel"]');
  await expect(toggle).toHaveAccessibleName("필터");
  const background = page.locator("#root");
  await expect(background).toHaveJSProperty("inert", false);
  await expect(background).not.toHaveAttribute("aria-hidden", "true");
  const previousAriaHidden = await background.getAttribute("aria-hidden");
  const filters = page.getByRole("dialog", { name: "필터", exact: true });
  for (const closeWith of ["Escape", "닫기", "결과 보기"]) {
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(filters).toBeVisible();
    await expect(filters).toHaveAttribute("id", "search-filter-panel");
    await expect(filters).toHaveAttribute("aria-modal", "true");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(background).toHaveJSProperty("inert", true);
    await expect(background).toHaveAttribute("aria-hidden", "true");
    await expect(page.getByRole("button", { name: "필터", exact: true })).toHaveCount(0);
    if (closeWith === "Escape") await page.keyboard.press("Escape");
    else if (closeWith === "결과 보기") await filters.getByRole("button", { name: /결과 보기$/u }).click();
    else await filters.getByRole("button", { name: closeWith, exact: true }).click();
    await expect(filters).toBeHidden();
    await expect(background).toHaveJSProperty("inert", false);
    if (previousAriaHidden === null) await expect(background).not.toHaveAttribute("aria-hidden");
    else await expect(background).toHaveAttribute("aria-hidden", previousAriaHidden);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
  }
  // 찜한 작품만 보기는 필터 시트의 '옵션' 묶음에 있다.
  await toggle.click();
  await filters.locator("summary").filter({ hasText: /^옵션/u }).press("Enter");
  const saved = filters.getByRole("button", { name: "내 찜만", exact: true });
  await saved.click(); await expect(saved).toHaveAttribute("aria-pressed", "true");
  await saved.click(); await expect(saved).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  // 목록 보기는 화면 머리의 ⋯ 안에서 켜고 끈다. 다시 열면 켜진 표시가 남아 있다.
  const more = page.locator("main .scene-head__more");
  const list = page.locator(".more-menu__item").filter({ hasText: /^리스트 보기$/u });
  await more.click();
  await list.click();
  await expect(page).toHaveURL(/view=list/u);
  await more.click();
  await expect(list).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await expect(field).toHaveValue("두번째 검색");
});

test("market kind, explicit search and sorting reach the API with the chosen conditions", async ({ page }) => {
  const requests: URL[] = [];
  await page.route(/\/api\/creator\/marketplace\/resources(?:\?.*)?$/u, async (route) => {
    requests.push(new URL(route.request().url()));
    await route.fulfill({ status: 200, json: { items: [], limit: 12, hasMore: false, nextCursor: null } });
  });
  await page.goto("/market/browse");
  const family = page.getByTestId("market-work-family-strip");
  await family.getByRole("button", { name: "소재 종류: 전체", exact: true }).click();
  await page.locator('.more-menu__popover[role="menu"], .more-menu__sheet[role="dialog"]').getByText("브러시", { exact: true }).click();
  await expect(family.getByRole("button", { name: "소재 종류: 브러시", exact: true })).toBeFocused();
  await expect(page).toHaveURL(/kind=brush/u);
  const field = page.getByRole("search", { name: "소재 검색", exact: true })
    .getByRole("searchbox", { name: "어떤 소재가 필요한가요?", exact: true });
  await field.fill("잉크"); await field.press("Enter");
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("잉크");
  const filterToggle = page.getByTestId("market-primary-filter-strip").getByRole("button", { name: /^필터/u });
  await filterToggle.press("Enter");
  await expect(filterToggle).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("combobox", { name: "정렬 기준" }).selectOption("newest");
  await expect.poll(() => requests.some((url) => url.searchParams.get("kind") === "brush" && url.searchParams.get("search") === "잉크" && url.searchParams.get("sort") === "newest")).toBe(true);
});

test("reference search, detail, notebook persistence and actual export remain connected", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  let requests = 0;
  await page.route("**/api/kmas/references?*", async (route) => {
    requests += 1;
    const url = new URL(route.request().url());
    await route.fulfill({ status: 200, json: { source: "kmas", items: [reference], total: 1, hasNext: false, cached: false, fetchedAt: "2026-09-06T00:00:00Z", query: { field: url.searchParams.get("field"), q: url.searchParams.get("q"), page: 1 } } });
  });
  await page.goto("/references");
  await expect(page.getByRole("region", { name: "무엇에서 영감을 찾고 있나요?", exact: true })).toBeVisible();
  expect(requests).toBe(0);
  await page.locator('input[name="q"]').fill("검증용");
  expect(requests).toBe(0);
  await page.locator(".ref-search-form").getByRole("button", { name: "검색", exact: true }).click();
  await expect(page.locator(".ref-card h3")).toHaveText(reference.title);
  await page.locator(".ref-card-main").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.locator("#ref-personal-note").fill("격리 브라우저 검증 메모");
  await dialog.getByRole("button", { name: "메모 저장", exact: true }).click();
  // Saving is asynchronous and intentionally blocks closing to prevent data loss.
  await expect(dialog.getByRole("status").filter({ hasText: "연구노트에 저장했어요" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "메모 저장", exact: true })).toBeDisabled();
  await expect(page.locator("#ref-personal-note")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".ref-card-main")).toBeFocused();
  await page.locator(".ref-tabs").getByRole("button", { name: /내 연구노트/u }).click();
  await expect(page.locator(".ref-note-preview")).toHaveText("격리 브라우저 검증 메모");
  await page.reload();
  await expect(page.locator(".ref-note-preview")).toHaveText("격리 브라우저 검증 메모");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "노트 관리", exact: true }).click();
  await page.getByRole("menu", { name: "노트 관리", exact: true }).locator('[role="menuitem"]').filter({ hasText: /노트 내보내기|Markdown/u }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.md$/u);
  await download.saveAs(testInfo.outputPath("isolated-reference-note.md"));
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("toonstudio:kmas-reference-notes:v1") ?? "{}").notes[0].item.outline)).toBe("");
  await page.screenshot({ path: testInfo.outputPath("reference-notebook-1440.png"), fullPage: true, animations: "disabled", timeout: 30_000 });
});
