import AxeBuilder from "@axe-core/playwright";

import { DIRECTION_MODES, directionLessonLink, type DirectionMode } from "../apps/web/src/domains/learn/direction/direction-lab-registry";
import {
  COMMUNITY_PARTICIPATION_PRIVACY_VERSION, COMMUNITY_PARTICIPATION_RETENTION_DAYS,
  CommunityParticipationSchema, type CommunityParticipationInput,
} from "../packages/contracts/src/community-participation";
import { studioOfflinePreviewCapabilities } from "../scripts/lib/studio-offline-preview-fixture.mjs";

import { expect, test } from "./fixtures/non-studio-test";

import type { Locator, Page, TestInfo } from "@playwright/test";

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 375, height: 812 },
] as const;
const SERVICE_STATUS = {
  available: true,
  privacyVersion: COMMUNITY_PARTICIPATION_PRIVACY_VERSION,
  retentionDays: COMMUNITY_PARTICIPATION_RETENTION_DAYS,
};

test.use({ locale: "ko-KR", reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
  });
  // 브라우저 UI는 소유한 로컬 서버와 명시한 HTTP fixture로 검사한다.
  // 실제 API·PostgreSQL 검증과 구분하며, 미등록 API는 외부 서버로 보내지 않고 실패로 드러낸다.
  await page.route("**/api/**", (route) => route.fulfill({
    status: 404, json: { message: "연출 브라우저 검증에 등록하지 않은 API입니다." },
  }));
  await page.route("**/api/health/capabilities", (route) => route.fulfill({
    status: 200, json: studioOfflinePreviewCapabilities(),
  }));
  await page.route("**/api/auth/session**", (route) => route.fulfill({
    status: 200, json: { authenticated: false, user: null },
  }));
});

function observeErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`page: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  page.on("requestfailed", (request) => {
    // 새 주소로 이동하면서 취소한 이전 요청은 전송 실패와 구별한다.
    if (request.failure()?.errorText !== "net::ERR_ABORTED") errors.push(`request: ${request.url()} ${request.failure()?.errorText}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  return errors;
}

async function openPractice(page: Page, mode: DirectionMode): Promise<Locator> {
  await page.goto(directionLessonLink(mode, true));
  const lab = page.getByRole("region", { name: "연출 실험실", exact: true });
  await expect(lab).toBeVisible();
  await expect(page.getByRole("navigation", { name: "수업 단계", exact: true }).getByRole("button", { name: "한 과제", exact: true })).toHaveAttribute("aria-current", "step");
  await page.evaluate(async () => { await document.fonts.ready; });
  return lab;
}

async function checkLayout(page: Page, surface: Locator) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "문서 가로 넘침").toBeLessThanOrEqual(0);
  const brokenImages = await page.locator("img").evaluateAll((images) => images.flatMap((image) =>
    image instanceof HTMLImageElement && image.complete && image.naturalWidth === 0 ? [image.currentSrc] : [],
  ));
  expect(brokenImages, "깨진 이미지").toEqual([]);
  const undersized = await surface.locator("button, a[href], input:not([type=checkbox]):not([type=radio]), textarea, select, summary").evaluateAll((elements) => elements.flatMap((element) => {
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || element.closest("[hidden]")) return [];
    return box.width < 43.5 || box.height < 43.5
      ? [{ name: element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 50), width: box.width, height: box.height }]
      : [];
  }));
  expect(undersized, "44px보다 작은 조작 영역").toEqual([]);
  await expect(surface).toHaveCSS("word-break", "keep-all");
}

async function captureSurface(surface: Locator, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await surface.screenshot({ path, animations: "disabled" });
  await info.attach(name, { path, contentType: "image/png" });
}

async function captureViewport(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  await info.attach(name, { path, contentType: "image/png" });
}

async function expectPointerTarget(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const target = await control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      reachable: hit === element || (hit !== null && element.contains(hit)),
      hit: hit?.tagName ?? null,
      bounds: { x: box.x, y: box.y, width: box.width, height: box.height },
    };
  });
  expect(target.reachable, `실제 포인터 대상: ${JSON.stringify(target)}`).toBe(true);
  return target;
}

for (const viewport of VIEWPORTS) {
  test(`${viewport.name}: 온라인 기능 제한 안내가 학습 조작을 가리지 않는다`, async ({ page }, info) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const errors = observeErrors(page);
    const lab = await openPractice(page, "color");
    const notice = page.locator('[data-service-degraded-banner="degraded"]');
    // 기능 제한 fixture와 경고를 유지한 상태로 부모 레이아웃과 실제 클릭 대상을 검사한다.
    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute("data-service-status-placement", "page-inline");
    await expect(notice).toHaveCSS("position", "static");
    await expect(notice).toContainText("일부 온라인 기능을 잠시 쓸 수 없어요.");
    const noticeBounds = await notice.boundingBox();
    const mainBounds = await page.locator("#main-content").boundingBox();
    if (!noticeBounds || !mainBounds) throw new Error("상태 안내 또는 학습 본문의 화면 영역이 없습니다.");
    expect(noticeBounds.y + noticeBounds.height, "상태 안내가 학습 본문 앞의 공간을 차지한다").toBeLessThanOrEqual(mainBounds.y);
    await notice.scrollIntoViewIfNeeded();
    await captureViewport(page, info, `${viewport.name}-degraded-inline-notice`);

    const slider = lab.getByRole("slider", { name: /명도 비교 경계/u });
    await slider.press("Home");
    await expect(slider).toHaveValue("0");
    const sliderTarget = await expectPointerTarget(slider);
    await slider.click();
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0);
    const reset = lab.getByRole("button", { name: "처음 상태", exact: true });
    const resetTarget = await expectPointerTarget(reset);
    await reset.click();
    await expect(slider).toHaveValue("50");
    await expect(notice).toHaveCount(1);
    await expect(page.locator("html")).toHaveAttribute("data-service-capability-state", "degraded");
    await checkLayout(page, lab);
    await captureViewport(page, info, `${viewport.name}-degraded-inline-controls`);
    await info.attach("nonblocking-status-evidence", {
      body: JSON.stringify({ noticeBounds, mainBounds, sliderTarget, resetTarget, errors }, null, 2),
      contentType: "application/json",
    });
    expect(errors).toEqual([]);
  });

  test(`${viewport.name}: 허브와 14개 실제 연출 실습의 폭·조작 영역·런타임을 검증한다`, async ({ page }, info) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const errors = observeErrors(page);
    await page.goto("/learn/direction");
    const hub = page.locator(".direction-learning-page");
    await expect(hub.getByRole("heading", { level: 1 })).toHaveText("컷 연출");
    await expect(hub.locator(".direction-course-card")).toHaveCount(14);
    await checkLayout(page, hub);
    await captureSurface(hub, info, `${viewport.name}-hub`);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await captureViewport(page, info, `${viewport.name}-hub-viewport`);
    for (const card of await hub.locator(".direction-course-card").all()) {
      await card.scrollIntoViewIfNeeded();
      await expect(card).toBeVisible();
    }
    await captureViewport(page, info, `${viewport.name}-hub-last-cards`);
    await hub.getByRole("button", { name: /실습 분류$/u }).click();
    await page.locator(".more-menu__item").filter({ hasText: /^컷과 스크롤$/u }).click();
    await expect(hub.locator(".direction-course-card")).toHaveCount(5);
    await hub.getByRole("searchbox").fill("없는 검색 결과 확인");
    await expect(hub.locator(".direction-course-card")).toHaveCount(0);
    await hub.getByRole("button", { name: "필터 초기화", exact: true }).click();
    await expect(hub.locator(".direction-course-card")).toHaveCount(14);

    for (const mode of DIRECTION_MODES) {
      await test.step(mode, async () => {
        const lab = await openPractice(page, mode);
        await expect(lab.locator("svg").first()).toBeVisible();
        await checkLayout(page, lab);
        await captureSurface(lab, info, `${viewport.name}-${mode}`);
      });
    }
    await info.attach("runtime-errors", { body: JSON.stringify(errors, null, 2), contentType: "application/json" });
    expect(errors).toEqual([]);
  });

  test(`${viewport.name}: 확대 실습은 상태·키보드 초점·스크롤 잠금을 복구한다`, async ({ page }, info) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const lab = await openPractice(page, "color");
    const originalOverflow = await page.locator("body").evaluate((element) => element.style.overflow);
    const slider = lab.getByRole("slider", { name: /명도 비교 경계/u });
    await slider.focus();
    await slider.press("End");
    await slider.press("ArrowLeft");
    await expect(slider).toHaveValue("99");
    const trigger = lab.getByRole("button", { name: "실습 크게 보기", exact: true });
    await trigger.click();
    const expanded = page.getByRole("dialog", { name: "연출 실험실", exact: true });
    await expect(expanded).toBeFocused();
    // 전역 토스트와 하단 메뉴 위에 실제로 그려지는 최상위 레이어인지 확인한다.
    await expect.poll(() => expanded.evaluate((element) => element.matches(":popover-open"))).toBe(true);
    await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
    const bounds = await expanded.boundingBox();
    expect(bounds).not.toBeNull();
    if (!bounds) throw new Error("확대 실습의 화면 영역이 없습니다.");
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
    await captureViewport(page, info, `${viewport.name}-expanded-viewport`);
    await expanded.getByRole("button", { name: "확대 닫기", exact: true }).click({ trial: true });
    await page.keyboard.press("Tab");
    await expect(expanded.getByRole("button", { name: "확대 닫기", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(expanded.getByRole("button", { name: "처음 상태", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(expanded.getByRole("button", { name: "확대 닫기", exact: true })).toBeFocused();
    await checkLayout(page, expanded);
    await page.keyboard.press("Escape");
    await expect(expanded).toHaveCount(0);
    expect(await lab.evaluate((element) => element.matches(":popover-open"))).toBe(false);
    await expect(trigger).toBeFocused();
    await expect(slider).toHaveValue("99");
    expect(await page.locator("body").evaluate((element) => element.style.overflow)).toBe(originalOverflow);

    const shotLab = await openPractice(page, "shots");
    await shotLab.getByRole("button", { name: "실습 크게 보기", exact: true }).click();
    const shotDialog = page.getByRole("dialog", { name: "연출 실험실", exact: true });
    await shotDialog.getByRole("button", { name: "눈", exact: true }).focus();
    await page.keyboard.press("Tab");
    const reference = shotDialog.locator(".direction-camera-reference > summary");
    await expect(reference).toBeFocused();
    await reference.press("Enter");
    await expect(shotDialog.locator(".direction-camera-reference")).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
  });
}

test("읽기·컷 크기·전환·컷새·스크롤·이야기 조작이 실제 장면을 바꾼다", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 375, height: 812 });
  let lab = await openPractice(page, "reading");
  await expect(lab.getByRole("button", { name: "이전 출판 페이지" })).toBeDisabled();
  await lab.getByRole("button", { name: "다음 출판 페이지" }).click();
  await expect(lab.getByRole("button", { name: "다음 출판 페이지" })).toBeDisabled();
  await expect(lab.getByRole("status", { name: "출판 페이지" })).toHaveText("2 / 2");
  await lab.getByRole("button", { name: "시선 모두 보기" }).click();
  await expect(lab.locator(".direction-seq-gaze__marker[aria-pressed=true]")).toHaveCount(4);
  await lab.getByRole("button", { name: "시선 지우기" }).click();
  await expect(lab.locator(".direction-seq-gaze__marker[aria-pressed=true]")).toHaveCount(0);
  await lab.getByRole("slider", { name: "콘티가 보이는 비율" }).press("End");
  await expect(lab.locator(".direction-seq-reveal__sketch")).toHaveCSS("clip-path", /^inset\(0(?:px|%)?(?: 0(?:px|%)?){0,3}\)$/u);

  lab = await openPractice(page, "panels");
  const horizontal = lab.getByRole("button", { name: "가로", exact: true });
  await horizontal.focus();
  await horizontal.press("ArrowRight");
  await expect(lab.getByRole("button", { name: "세로", exact: true })).toBeFocused();
  await expect(lab.locator(".direction-seq-panel")).toHaveAttribute("data-shape", "tall");
  await lab.getByRole("slider", { name: "화면에서 컷이 차지하는 폭" }).press("Home");
  await expect(lab.getByRole("slider")).toHaveValue("35");
  await lab.getByRole("button", { name: "그림만 90°", exact: true }).click();
  await expect(lab.locator(".direction-seq-rotation")).toHaveAttribute("data-rotation", "art");
  await lab.getByRole("button", { name: "화면을 가로로", exact: true }).click();
  await expect(lab.locator(".direction-seq-rotation")).toHaveAttribute("data-rotation", "screen");

  lab = await openPractice(page, "transitions");
  const pairs = new Set<string>();
  for (const choice of await lab.getByRole("group", { name: "컷 전환 유형" }).getByRole("button").all()) {
    await choice.click();
    pairs.add(await lab.locator(".direction-seq-transition svg").evaluateAll((items) => items.map((item) => item.getAttribute("data-scene")).join("|")));
  }
  expect(pairs.size).toBe(6);

  lab = await openPractice(page, "time");
  await lab.getByRole("button", { name: "촘촘하게 167", exact: true }).click();
  await expect(lab.getByRole("slider", { name: "컷 사이 여백" })).toHaveValue("167");
  const strip = lab.getByRole("region", { name: "컷새와 시간 미리보기" });
  const gapBefore = await strip.locator("figure").nth(1).evaluate((figure) => parseFloat(getComputedStyle(figure).marginBlockStart));
  await lab.getByRole("button", { name: "시간 건너뜀 1600", exact: true }).click();
  const gapAfter = await strip.locator("figure").nth(1).evaluate((figure) => parseFloat(getComputedStyle(figure).marginBlockStart));
  expect(gapAfter).toBeGreaterThan(gapBefore * 8);
  await strip.focus();
  await strip.press("End");
  await expect.poll(() => strip.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(lab.getByRole("progressbar", { name: "스크롤 진행률" })).toHaveAttribute("value", "100");

  lab = await openPractice(page, "scroll");
  await lab.getByRole("button", { name: "책 속의 편지", exact: true }).click();
  await lab.getByRole("button", { name: "읽는 순서 보기", exact: true }).click();
  const reader = lab.getByRole("region", { name: "스크롤 연출 비교" });
  await expect(reader.locator(".direction-seq-order")).toHaveCount(4);
  const notes = lab.getByRole("list", { name: "장면과 연출 의도" });
  await notes.getByRole("button").last().click();
  await expect.poll(() => reader.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(notes.getByRole("button").last()).toHaveAttribute("aria-current", "step");
  await notes.getByRole("button").first().click();
  await expect.poll(() => reader.evaluate((element) => element.scrollTop)).toBe(0);

  lab = await openPractice(page, "story");
  const sentence = "<img src=x> 바람에 날아온 편지를 발견한다.";
  await lab.getByRole("textbox", { name: /처음: 누구와 어디/u }).fill(sentence);
  const preview = lab.getByRole("region", { name: "세 장면 이야기 미리보기" });
  await expect(preview.locator("figcaption").first()).toHaveText(sentence);
  await expect(preview.locator("img")).toHaveCount(0);
  await lab.getByRole("button", { name: "작성한 글 비우기", exact: true }).click();
  await expect(lab.getByRole("textbox", { name: /처음: 누구와 어디/u })).toBeEmpty();
});

test("샷·앵글·구도·축·표현은 키보드와 동작 줄이기 설정으로 사용할 수 있다", async ({ page }) => {
  test.setTimeout(180_000);
  let lab = await openPractice(page, "shots");
  const shot = lab.getByRole("button", { name: "원경", exact: true });
  await shot.press("End");
  await expect(lab.getByRole("button", { name: "눈", exact: true })).toHaveAttribute("aria-pressed", "true");
  lab = await openPractice(page, "angles");
  await lab.getByRole("button", { name: "비스듬히 35°", exact: true }).click();
  await lab.getByRole("slider", { name: /눈높이/u }).press("End");
  await expect(lab.locator(".direction-camera-perspective")).toHaveAttribute("data-horizon", "100");
  await expect(lab.locator(".direction-camera-perspective")).toHaveAttribute("data-perspective", "oblique");
  lab = await openPractice(page, "framing");
  await lab.getByRole("slider", { name: /머리 위 여백/u }).press("Home");
  await expect(lab.locator("[data-headroom]")).toHaveAttribute("data-headroom", "0");
  lab = await openPractice(page, "space");
  const orbit = lab.getByRole("slider", { name: "카메라 위치를 드래그하거나 방향키로 이동" });
  await orbit.press("Home");
  await expect(orbit).toHaveAttribute("aria-valuenow", "0");
  await expect(lab.locator("[data-screen-order]")).toHaveAttribute("data-screen-order", "aligned");
  await lab.getByRole("button", { name: "반대편", exact: true }).click();
  await expect(lab.locator("[data-screen-order]")).toHaveAttribute("data-screen-order", "opposite");
  await expect(lab.getByRole("button", { name: "움직임 재생", exact: true })).toBeDisabled();
  await lab.getByRole("button", { name: "마지막 보기", exact: true }).click();
  await expect(lab.getByRole("slider", { name: /카메라 재생 위치/u })).toHaveValue("100");
  lab = await openPractice(page, "emotion");
  await lab.getByRole("tab", { name: "불길", exact: true }).press("End");
  await expect(lab.getByRole("tab", { name: "붉은 긴장", exact: true })).toBeFocused();
  await expect(lab.getByRole("tabpanel", { name: "붉은 긴장", exact: true })).toBeVisible();
  lab = await openPractice(page, "lettering");
  await lab.getByRole("textbox", { name: "내 효과음으로 비교" }).fill("와르르르르르르릉");
  const sound = lab.locator(".direction-sound-art text").first();
  await expect(sound).toHaveText("와르르르르르르릉");
  expect(await sound.evaluate((element) => {
    if (!(element instanceof SVGGraphicsElement)) return false;
    const bounds = element.getBBox();
    return bounds.width <= 330 && bounds.x >= 0 && bounds.x + bounds.width <= 360;
  }), "8자 효과음이 SVG 안에서 읽혀야 한다").toBe(true);
});

test("연출 용어를 영문·분류·첫 글자로 찾고 관련 강좌로 이동한다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/learn/glossary");
  await page.getByRole("searchbox", { name: "용어 검색", exact: true }).fill("HEADROOM");
  await page.getByRole("combobox", { name: "분류", exact: true }).selectOption({ label: "구도" });
  await expect(page.locator(".learn-term-card")).toHaveCount(1);
  await expect(page.locator(".learn-term-card h2")).toHaveText("헤드룸");
  await page.locator(".learn-glossary-index > summary").click();
  const initial = page.getByRole("group", { name: "용어 첫 글자" }).getByRole("button", { name: "ㅎ", exact: true });
  await initial.click();
  await expect(initial).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".learn-term-card")).toHaveCount(1);
  await expect(page.getByRole("searchbox", { name: "용어 검색", exact: true })).toHaveValue("HEADROOM");
  await expect(page.getByRole("combobox", { name: "분류", exact: true })).toHaveValue("구도");
  const study = page.locator(".learn-framing-study");
  const range = study.getByRole("slider", { name: "머리 위 여백" });
  await range.press("End");
  await expect(study.getByRole("img")).toHaveAttribute("data-frame-value", "100");
  await range.press("Home");
  await expect(study.getByRole("img")).toHaveAttribute("data-frame-value", "0");
  expect(await range.evaluate((input) => input.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("link", { name: "관련 강좌에서 실험하기 →", exact: true }).click();
  await expect(page).toHaveURL(/\/learn\/lessons\/direction-framing/u);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

for (const viewport of VIEWPORTS) {
  for (const preference of ["light", "dark", "contrast"] as const) {
    test(`${viewport.name} ${preference}: 테마에서 비교 도식의 글자가 읽힌다`, async ({ page }, info) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.addInitScript((theme) => localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: theme, studioPreference: "inherit" }, version: 0 })), preference);
      const lab = await openPractice(page, "color");
      await expect(page.locator("html")).toHaveAttribute("data-design-theme", preference);
      await checkLayout(page, lab);
      const audit = await new AxeBuilder({ page }).include(".direction-lab").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(audit.violations.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.target) }))).toEqual([]);
      await captureSurface(lab, info, `${viewport.name}-${preference}-contrast`);
    });
  }
}

test("참여 접수 장애를 알리고 원본 답변으로 재시도하며 확인되지 않은 접수를 성공 처리하지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let serviceReady = false;
  const submissions: CommunityParticipationInput[] = [];
  // 이 경로의 요청은 모두 로컬 테스트가 응답하므로 실제 참여 내용을 전송하지 않는다.
  await page.route("**/api/community/participation**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/status")) {
      await route.fulfill(serviceReady ? { status: 200, json: SERVICE_STATUS } : { status: 503, json: { message: "테스트 접수 장애" } });
      return;
    }
    const input = CommunityParticipationSchema.parse(route.request().postDataJSON());
    submissions.push(input);
    await route.fulfill({ status: 200, json: { accepted: true, receiptId: submissions.length === 1 ? "확인되지 않은 접수증" : input.submissionId } });
  });
  await page.goto("/community/participate");
  await expect(page.getByText("지금은 보낼 수 없어요. 답변은 쓸 수 있어요.", { exact: true })).toBeVisible();
  await page.getByRole("group", { name: "참여 방식 선택" }).getByRole("button", { name: /^독자\. /u }).click();
  await page.getByRole("radio", { name: "만 14세 미만", exact: true }).check();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  for (let step = 2; step < 10; step += 1) {
    await expect(page.getByRole("progressbar", { name: "참여 설문 진행" })).toHaveAttribute("value", String(step));
    await page.getByRole("button", { name: "이 질문 건너뛰기", exact: true }).click();
  }
  await expect(page.getByRole("heading", { name: "보내기 전에 확인해 주세요", exact: true })).toBeFocused();
  await expect(page.getByRole("textbox", { name: "이메일", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "동의하고 보내기", exact: true })).toBeDisabled();
  expect(submissions).toHaveLength(0);
  serviceReady = true;
  await page.getByRole("button", { name: "서버 상태 다시 확인", exact: true }).click();
  await expect(page.getByText("서버 접수를 이용할 수 있어요", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: /위 항목의 수집·보관에 동의/u }).check();
  await page.getByRole("button", { name: "동의하고 보내기", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("서버의 접수 확인을 받지 못했어요");
  await expect(page.getByRole("heading", { name: "서버에서 접수를 확인했어요", exact: true })).toHaveCount(0);
  expect(submissions).toHaveLength(1);
  await page.getByRole("button", { name: "같은 내용으로 재시도", exact: true }).click();
  await expect(page.getByRole("heading", { name: "서버에서 접수를 확인했어요", exact: true })).toBeVisible();
  expect(submissions).toHaveLength(2);
  expect(submissions[1]).toEqual(submissions[0]);
  expect(submissions[0]?.contact).toBeUndefined();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

for (const viewport of VIEWPORTS) {
  test(`${viewport.name}: 참여 번호 충돌 뒤 기존 답변을 검토하고 새 번호로만 보낸다`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const requests: CommunityParticipationInput[] = [];
    await page.route("**/api/community/participation**", async (route) => {
      if (new URL(route.request().url()).pathname.endsWith("/status")) {
        await route.fulfill({ status: 200, json: SERVICE_STATUS });
        return;
      }
      const input = CommunityParticipationSchema.parse(route.request().postDataJSON());
      requests.push(input);
      await route.fulfill(requests.length === 1
        ? { status: 409, json: { code: "participation_conflict", message: "이미 사용된 접수 번호예요." } }
        : { status: 200, json: { accepted: true, receiptId: input.submissionId } });
    });
    await page.goto("/community/participate");
    await page.getByRole("group", { name: "참여 방식 선택" }).getByRole("button", { name: /^소식\. /u }).click();
    await page.getByLabel("연령대", { exact: true }).selectOption("18-29");
    await page.getByRole("checkbox", { name: /연락 정보를 별도로 제공/u }).check();
    const email = page.getByLabel("이메일", { exact: true });
    await email.fill("draft@example.test");
    const consent = page.getByRole("checkbox", { name: /위 항목의 수집·보관에 동의/u });
    const send = page.getByRole("button", { name: "동의하고 보내기", exact: true });
    await consent.check();
    await send.click();
    const resume = page.getByRole("button", { name: "답변을 유지하고 새 번호로 작성", exact: true });
    await expect(resume).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("기존 철회증");
    await expect(email).toBeDisabled();
    await expect(page.getByText("접수 여부 미확인", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "같은 내용으로 재시도" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await resume.click();
    await expect(email).toBeEditable();
    await expect(email).toHaveValue("draft@example.test");
    await expect(consent).not.toBeChecked();
    await expect(page.getByRole("heading", { name: "설문 없이 소식을 신청하세요" })).toBeFocused();
    expect(requests).toHaveLength(1);
    await consent.check();
    await send.click();
    await expect(page.getByRole("heading", { name: "서버에서 접수를 확인했어요" })).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests[1]?.submissionId).not.toEqual(requests[0]?.submissionId);
    expect(requests[1]?.withdrawalToken).not.toEqual(requests[0]?.withdrawalToken);
    expect(requests[1]?.contact).toEqual(requests[0]?.contact);
    await expect(page.getByText("접수 여부 미확인", { exact: true })).toBeVisible();
    await expect(page.getByText("서버 접수 확인", { exact: true })).toBeVisible();
  });
}
