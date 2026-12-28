import { buffer } from "node:stream/consumers";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page, type TestInfo } from "@playwright/test";

import { createDefaultStudioProjectFeatureSuite, studioProjectFeatureSuiteStorageKey } from "../apps/web/src/domains/creator/project/project-feature-suite-store";
import { studioOfflinePreviewCapabilities } from "../scripts/lib/studio-offline-preview-fixture.mjs";
import { openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";

import type { CreatorAnalyticsResponse } from "../apps/web/src/domains/creator/analytics/types";
import type { StudioProjectRecord } from "../apps/web/src/domains/creator/project-graph/studio-project-graph-contract";
import type { HydratePayload } from "../apps/web/src/shared/lib/store-types";

const viewports = [
  { width: 1440, height: 900 },
  { width: 375, height: 812 },
];

const issues = new WeakMap<BrowserContext, string[]>();
test.beforeEach(async ({ context }) => {
  // 미리보기 빌드도 테스트 중 방문 기록을 보내지 않도록 브라우저의 추적 거부 설정을 켠다.
  await context.addInitScript(() => Object.defineProperty(navigator, "globalPrivacyControl", { value: true }));
  const errors: string[] = [];
  issues.set(context, errors);
  context.on("weberror", event => errors.push(event.error().message));
  context.on("console", event => { if (event.type() === "error") errors.push(event.text()); });
  context.on("response", response => {
    if (response.status() >= 400) errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });
  await context.route("**/api/auth/session", route => route.fulfill({ json: { authenticated: false, user: null } }));
  await context.route("**/api/health/capabilities", route => route.fulfill({ json: studioOfflinePreviewCapabilities() }));
  // 비회원이 작가 전용 통계를 요청하면 운영과 같은 401 응답으로 검사가 실패한다.
  await context.route("**/api/creator/analytics**", route => route.fulfill({ status: 401 }));
  await context.route("**/api/studio-ai/**/status", route => route.fulfill({ json: { configured: false, requiresAuth: true } }));
  await context.route("**/api/studio-ai/status", route => route.fulfill({ json: { configured: false, provider: "none", providers: [], capabilities: [], requiresAuth: true } }));
});

test.afterEach(({ context }) => {
  expect(issues.get(context)).toEqual([]);
});

async function closeNotice(page: Page) {
  const notice = page.getByRole("button", { name: "알림 닫기" });
  if (await notice.isVisible()) await notice.click();
}

async function checkPage(page: Page, info: TestInfo, name: string, selector: string) {
  await closeNotice(page);
  const surface = page.locator(selector);
  await expect(surface).toBeVisible();
  // 회차를 다시 열면 표지의 srcset 선택과 로딩이 대본보다 늦게 끝날 수 있다.
  const pendingImages = () => page.locator("img:visible").evaluateAll(images => images.flatMap((img, i) =>
    img instanceof HTMLImageElement && (!img.complete || !img.naturalWidth || !img.naturalHeight) ? [img.alt || i] : []));
  await expect.poll(pendingImages, { timeout: 10_000 }).toEqual([]);
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
  // 도구 창이 열리는 동안에는 크기 변환이 적용되므로 실제로 44px에 도달하는지 기다린다.
  const tooSmall = () => surface.locator("button:visible, input:visible, textarea:visible, select:visible, summary:visible")
    .evaluateAll(controls => controls.flatMap(control => {
      const { width, height } = control.getBoundingClientRect();
      return width >= 44 && height >= 44 ? [] : [[control.getAttribute("aria-label") ?? control.textContent, width, height]];
    }));
  await expect.poll(tooSmall, { timeout: 3_000 }).toEqual([]);
  const audit = await new AxeBuilder({ page }).include(selector)
    .withRules(["color-contrast", "button-name", "label", "aria-valid-attr-value", "aria-required-attr"]).analyze();
  expect(audit.violations.map(v => [v.id, v.nodes.map(node => node.failureSummary)])).toEqual([]);
  await info.attach(name, { body: await page.screenshot({ path: info.outputPath(`${name}.png`) }), contentType: "image/png" });
}

interface ManuscriptElement {
  id: string;
  type: string;
  frameClipId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  src?: string;
  text?: string;
}

type ManuscriptPages = { elements: ManuscriptElement[] }[];

async function exportManuscript(page: Page) {
  const file = await openStudioMainMenu(page, "file");
  const [download] = await Promise.all([
    page.waitForEvent("download"), file.locator('[data-studio-menu-item-id="export-json"]').click(),
  ]);
  const stream = await download.createReadStream();
  if (!stream) throw new Error("원고 백업을 읽을 수 없습니다.");
  const backup = JSON.parse((await buffer(stream)).toString("utf8")) as {
    payload: { data: { title: string; pagesList: ManuscriptPages } };
  };
  expect(backup.payload.data.pagesList).toHaveLength(1);
  return backup;
}

async function archive(page: Page) {
  return (await exportManuscript(page)).payload.data.pagesList;
}

async function openCutCount(page: Page, mobile: boolean) {
  const tool = page.locator("[data-studio-cut-tool]:visible");
  if (!await tool.isVisible()) {
    if (mobile) {
      await page.locator('[data-studio-clarity-more-trigger="true"]:visible').tap();
      const summary = page.locator("details.studio-drawing-all-tools:not([open]) > summary");
      if (await summary.isVisible()) await summary.tap();
      await page.locator('[data-drawing-task-category="drawing"]:visible').tap();
      await page.getByRole("button", { name: "컷 넣기·나누기", exact: true }).tap();
    } else {
      await page.locator('[data-studio-rail-tool-id="panel"]').click();
      await page.getByRole("button", { name: "컷", exact: true }).filter({ visible: true }).first().click();
    }
  }
  const summary = tool.locator("details:not([open]) > summary").filter({ hasText: "컷 수 조절" });
  await expect(tool).toBeVisible();
  if (await summary.isVisible()) await summary.click();
  return tool;
}

async function changePanelCount(page: Page, mobile: boolean, target: number, info?: TestInfo) {
  const tool = await openCutCount(page, mobile);
  const input = tool.getByRole("spinbutton", { name: "이 페이지의 목표 컷 수" });
  await input.fill(String(target));
  await input.blur();
  const apply = tool.getByRole("button", { name: `${target}컷으로 변경` });
  await apply.scrollIntoViewIfNeeded();
  if (info) await checkPage(page, info, `${target}컷 미리보기`, '[data-studio-cut-tool] details[open]');
  await apply.click();
  if (mobile) await expect(tool).toBeHidden();
  else {
    await expect(tool.locator("summary").filter({ hasText: "컷 수 조절" })).toContainText(`현재 ${target}컷`);
    await page.keyboard.press("Escape");
  }
  const result = await archive(page);
  expect(result[0]!.elements.filter(el => el.type === "frame")).toHaveLength(target);
  return result;
}

async function historyPages(page: Page, action: "undo" | "redo") {
  const edit = await openStudioMainMenu(page, "edit");
  await edit.locator(`[data-studio-menu-item-id="${action}"]`).click();
  return archive(page);
}

async function reopenManuscript(page: Page) {
  // 비회원 원고는 기기에 자동 저장된다. ‘초안 저장’ 메뉴는 로그인한 작가의 서버 저장용이다.
  await page.locator('[data-studio-save-dot-state="saved"]').first().waitFor({ state: "attached", timeout: 60_000 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-studio-canvas-viewport]").first())
    .toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 90_000 });
  return archive(page);
}

for (const viewport of viewports) {
  const mobile = viewport.width < 600;
  test.describe(`회차 편집 ${viewport.width}px`, () => {
    test.use({ viewport, isMobile: mobile, hasTouch: mobile, locale: "ko-KR", serviceWorkers: "block" });
    test("이전 화를 보존하고 새 대본과 컷 계획을 따로 편집한다", { tag: "@episode-draft" }, async ({ page, context }, info) => {
      // 새 탭을 포함해 기기 초안이 AI 요청을 보내면 프록시로 전달하기 전에 막고 실패시킨다.
      await context.route(url => url.pathname === "/api/studio-ai/chat", route => {
        issues.get(context)?.push("기기 미리보기에서 AI 요청 발생");
        return route.fulfill({ status: 403 });
      });
      await page.goto("/studio/p/episode-script/story?view=script&uiMode=focus", { waitUntil: "domcontentloaded" });
      const editor = page.getByRole("region", { name: "내 대본" });
      const script = editor.getByRole("textbox", { name: "대본", exact: true });
      const previous = "장면 1 — 봄비가 내리는 승강장\n지우가 빈 의자를 본다.\n지우: “잠깐만. 열차가 벌써 떠났어?”";
      await script.fill(previous);
      await editor.getByRole("combobox", { name: "회차 상태" }).selectOption("locked");
      await editor.getByRole("button", { name: "다음 화 초안 만들기" }).click();
      const draft = editor.getByRole("region", { name: "다음 화 초안" });
      await expect(draft.getByRole("textbox", { name: "이번 화 중심인물" })).toHaveAttribute("placeholder", "비워 두면 지우");
      const idea = draft.getByRole("textbox", { name: "다음 화에 담을 일" });
      await idea.fill("의자 밑 가방 안에는 내일 날짜가 찍힌 기차표가 들어 있다.");
      const ending = draft.getByRole("switch", { name: /마지막 줄로 이번 화 끝내기/u });
      await expect(ending).not.toBeChecked();
      await ending.click();
      await expect(ending).toBeChecked();
      await expect.poll(() => idea.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
      await draft.evaluate(el => el.scrollIntoView({ block: "center" }));
      await checkPage(page, info, "다음 화 구상", '[aria-label="다음 화 초안"]');
      await draft.getByRole("button", { name: "초안 미리보기" }).click();
      await expect(draft.getByRole("button", { name: "단서 추적", exact: true })).toHaveAttribute("aria-pressed", "true");
      const body = draft.getByRole("textbox", { name: "초안 대본" });
      await expect(body).toHaveValue(/지우: “잠깐만\. 열차가 벌써 떠났어\?”/u);
      await expect(body).toHaveValue(/가방 안에는 내일 날짜가 찍힌 기차표가 들어 있다\.$/u);
      const edited = (await body.inputValue()).replace("내일 날짜", "십 년 전 날짜");
      await body.fill(edited);
      await draft.getByRole("textbox", { name: "새 회차 제목" }).fill("2화 · 사라진 열차");
      await draft.getByRole("button", { name: "반전", exact: true }).click();
      await expect(body).toHaveValue(/순서가 바뀌었잖아/u);
      await expect(body).toHaveValue(/내일 날짜가 찍힌 기차표가 들어 있다\.$/u);
      await draft.getByRole("button", { name: "초안 2개 모아 보기" }).click();
      const collected = draft.getByRole("textbox", { name: "모아 둔 초안" });
      await expect(collected).not.toBeEditable();
      await expect(collected).toHaveValue(/십 년 전 날짜/u);
      await expect(collected).toHaveValue(/내일 날짜/u);
      await checkPage(page, info, "두 전개 비교", '[aria-label="다음 화 초안"]');
      await draft.getByRole("button", { name: "모아 보기 접기" }).click();
      await draft.getByRole("button", { name: "단서 추적" }).click();
      await expect(body).toHaveValue(edited);
      await expect(draft.getByRole("textbox", { name: "새 회차 제목" })).toHaveValue("2화 · 사라진 열차");
      await body.evaluate(el => { el.scrollTop = 0; });
      await draft.evaluate(el => el.scrollIntoView({ block: "center" }));
      await checkPage(page, info, "다음 화 대본 미리보기", '[aria-label="다음 화 초안"]');
      await draft.getByRole("button", { name: "새 회차로 추가" }).click();
      await expect(script).toHaveValue(edited);
      await editor.getByRole("button", { name: /^1화\s*확정/u }).click();
      await expect(script).toHaveValue(previous);
      await expect(script).not.toBeEditable();
      await editor.getByRole("button", { name: /^2화 · 사라진 열차/u }).click();
      await editor.locator("summary").filter({ hasText: "대본을 새 컷 계획으로 나누기" }).click();
      await editor.getByRole("spinbutton", { name: "이 대본으로 만들 컷 수" }).fill("12");
      await editor.getByRole("button", { name: "새 컷 계획으로 교체" }).click();
      await editor.getByRole("button", { name: "확인하고 교체" }).click();
      await expect(editor.getByText("컷 계획 12컷 준비됨")).toBeVisible();
      await editor.getByRole("button", { name: "컷 수 조절", exact: true }).click();
      const adjust = editor.getByRole("region", { name: "현재 컷 계획 조절" });
      const count = adjust.getByRole("spinbutton", { name: "현재 계획의 목표 컷 수" });
      await count.fill("6");
      await count.blur();
      await adjust.evaluate(el => el.scrollIntoView({ block: "center" }));
      await checkPage(page, info, "컷 계획 줄이기", '[aria-label="현재 컷 계획 조절"]');
      await adjust.getByRole("button", { name: "컷 수 적용" }).click();
      await expect(editor.getByText("컷 계획 6컷 준비됨")).toBeVisible();
      await adjust.getByRole("button", { name: "컷 수 조절 취소" }).click();
      await expect(editor.getByText("컷 계획 12컷 준비됨")).toBeVisible();
      await count.fill("7");
      await adjust.getByRole("button", { name: "컷 수 적용" }).click();
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(script).toHaveValue(edited);
      await expect(editor.getByText("컷 계획 7컷 준비됨")).toBeVisible();
      await editor.getByRole("button", { name: /^1화\s*확정/u }).click();
      const fresh = await page.context().newPage();
      await fresh.goto(page.url(), { waitUntil: "domcontentloaded" });
      const resumed = fresh.getByRole("region", { name: "내 대본" });
      await expect(resumed.getByRole("textbox", { name: "회차 제목" })).toHaveValue("2화 · 사라진 열차");
      await expect(resumed.getByRole("textbox", { name: "대본", exact: true })).toHaveValue(edited);
      await expect(resumed.getByText("컷 계획 7컷 준비됨")).toBeVisible();
      await fresh.close();
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(script).toHaveValue(previous);
      await expect(script).not.toBeEditable();
    });

    test("새 회차에서 목표 컷 수로 바로 가고 앞 회차를 남긴 채 이어 붙인다", async ({ page }, info) => {
      await page.goto("/studio/p/episode-panels/story?view=script&uiMode=focus", { waitUntil: "domcontentloaded" });
      const editor = page.getByRole("region", { name: "내 대본" });
      const script = editor.getByRole("textbox", { name: "대본", exact: true });
      const previous = "장면 1 — 선착장\n소연이 밧줄을 푼다.\n장면 2 — 등대\n등대가 두 번 깜빡인다.";
      await script.fill(previous);
      const split = editor.locator("summary").filter({ hasText: "대본을 새 컷 계획으로 나누기" });
      const target = editor.getByRole("spinbutton", { name: "이 대본으로 만들 컷 수" });
      await split.click();
      await target.fill("5");
      await editor.getByRole("button", { name: "새 컷 계획으로 교체" }).click();
      await editor.getByRole("button", { name: "확인하고 교체" }).click();
      await expect(editor.getByText("컷 계획 5컷 준비됨")).toBeVisible();
      await split.click();
      await editor.getByRole("button", { name: "다음 화 초안 만들기" }).click();
      const draft = editor.getByRole("region", { name: "다음 화 초안" });
      await draft.getByRole("textbox", { name: "이번 화 중심인물" }).fill("소연");
      await draft.getByRole("textbox", { name: "다음 화에 담을 일" }).fill("등대에서 보낸 신호에 답한다.");
      await draft.getByRole("button", { name: "초안 미리보기" }).click();
      await draft.getByRole("button", { name: "새 회차로 추가" }).click();
      await expect(script).toHaveValue(/소연은 고개를 돌려/u);
      const plan = editor.getByRole("button", { name: "이 회차 컷 나누기" });
      await expect(plan).toBeVisible();
      await expect(editor.getByRole("button", { name: "작품 전체 컷 수 조절" })).toBeVisible();
      await plan.evaluate(element => element.scrollIntoView({ block: "center" }));
      await checkPage(page, info, "새 회차 컷 나누기", '[aria-label="회차 초안과 컷 계획"]');
      await plan.click();
      await expect(target).toBeFocused();
      await expect(target).toBeInViewport({ ratio: 1 });
      await target.fill("9");
      await expect(editor.getByText("컷 계획 5컷 준비됨")).toBeVisible();
      await editor.getByRole("button", { name: "기존 계획 뒤에 추가" }).click();
      await expect(editor.getByText("컷 계획 14컷 준비됨")).toBeVisible();
      await expect(plan).toHaveCount(0);
      const adjust = editor.getByRole("button", { name: "컷 수 조절", exact: true });
      const scope = editor.getByRole("combobox", { name: "조절할 범위" });
      const count = editor.getByRole("spinbutton", { name: "현재 계획의 목표 컷 수" });
      await adjust.click();
      await expect(scope).toHaveValue("chapter");
      await expect(count).toHaveValue("9");
      await count.fill("6");
      await count.blur();
      const adjustments = editor.getByRole("region", { name: "현재 컷 계획 조절" });
      await expect(adjustments).toContainText("3, 5컷 반응 정리");
      const merged = adjustments.getByRole("listitem").filter({ hasText: "6–7컷 합침" });
      await expect(merged).toContainText("등대에서 보낸 신호에 답한다. “여기서부터였구나.”");
      await adjustments.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await expect(scope).toBeInViewport({ ratio: 1 });
      await checkPage(page, info, "두 번째 회차만 줄이기", '[aria-label="현재 컷 계획 조절"]');
      await editor.getByRole("button", { name: "컷 수 적용" }).click();
      await expect(editor.getByText("컷 계획 11컷 준비됨")).toBeVisible();
      await page.reload({ waitUntil: "domcontentloaded" });
      await adjust.click();
      await expect(count).toHaveValue("6");
      await count.fill("7");
      const saved = adjustments.getByRole("listitem").filter({ hasText: "등대에서 보낸 신호에 답한다." });
      await expect(saved).toContainText("“여기서부터였구나.”");
      await adjust.click();
      const revised = "장면 1 — 방파제\n소연이 손전등을 두 번 깜빡인다.\n“이제 보여?”";
      await script.fill(revised);
      await split.click();
      await target.fill("4");
      const replan = editor.getByRole("button", { name: "이 회차만 다시 나누기" });
      const confirm = editor.getByRole("button", { name: "이 회차만 교체" });
      await replan.click();
      const warning = editor.getByRole("group", { name: "컷 계획 교체 확인" });
      await expect(warning).toContainText("이 회차의 6컷을 4컷으로");
      await expect(warning).toContainText("다른 회차 5컷");
      await expect(editor.getByText("컷 계획 11컷 준비됨")).toBeVisible();
      await warning.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await checkPage(page, info, "고친 대본으로 이 회차만 다시 나누기", '[aria-label="컷 계획 교체 확인"]');
      await confirm.click();
      await expect(editor.getByText("컷 계획 9컷 준비됨")).toBeVisible();
      await editor.getByRole("button", { name: "다시 나누기 취소" }).click();
      await expect(editor.getByText("컷 계획 11컷 준비됨")).toBeVisible();
      await expect(script).toHaveValue(revised);
      await replan.click();
      await confirm.click();
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(script).toHaveValue(revised);
      await adjust.click();
      await expect(count).toHaveValue("4");
      await count.fill("5");
      await expect(adjustments.getByRole("list")).toContainText("이제 보여?");
      await editor.getByRole("button", { name: /^1화\s*초안/u }).click();
      await expect(script).toHaveValue(previous);
      await adjust.click();
      await expect(scope).toHaveValue("chapter");
      await expect(count).toHaveValue("5");
    });

    test("1화로 돌아와 손으로 더한 컷을 기본 컷과 함께 저장하고 2화 분량을 지킨다", async ({ page }, info) => {
      test.setTimeout(240_000);
      await page.goto("/studio/p/episode-manual-panels/story?view=script&uiMode=focus", { waitUntil: "domcontentloaded" });
      const editor = page.getByRole("region", { name: "내 대본" });
      const script = editor.getByRole("textbox", { name: "대본", exact: true });
      await script.fill("장면 1 — 등대\n해나가 불을 켠다.\n“저기야!”");
      await expect(editor.getByText("컷 계획 3컷 준비됨")).toBeVisible();
      await editor.getByRole("button", { name: "다음 화 초안 만들기" }).click();
      await editor.getByRole("button", { name: "초안 미리보기" }).click();
      await editor.getByRole("button", { name: "새 회차로 추가" }).click();
      await editor.getByRole("button", { name: "이 회차 컷 나누기" }).click();
      const target = editor.getByRole("spinbutton", { name: "이 대본으로 만들 컷 수" });
      await target.fill("6");
      await editor.getByRole("button", { name: "기존 계획 뒤에 추가" }).click();
      await editor.getByRole("button", { name: /^1화\s*초안/u }).click();
      await expect(editor.getByRole("button", { name: "이 회차 컷 나누기" })).toHaveCount(0);

      const plan = page.locator("[data-studio-current-panel-plan]");
      await plan.locator("summary").click();
      await expect(plan).toContainText("‘1화’ 마지막에 컷을 넣어요.");
      const action = plan.getByRole("textbox", { name: "컷에 담을 사건" });
      await action.fill("해나가 손전등을 한 번 더 켠다.");
      await plan.getByRole("textbox", { name: "컷에 넣을 대사" }).fill("이번엔 보여?");
      await action.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await checkPage(page, info, "1화에 직접 컷 추가", "[data-studio-current-panel-plan]");
      await plan.getByRole("button", { name: "추가", exact: true }).click();
      await expect(plan.getByText("“이번엔 보여?”", { exact: true })).toBeVisible();
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(script).toHaveValue(/해나가 불을 켠다/u, { timeout: 90_000 });
      await editor.getByRole("button", { name: "컷 수 조절" }).click();
      const count = editor.getByRole("spinbutton", { name: "현재 계획의 목표 컷 수" });
      await expect(count).toHaveValue("4");
      await count.fill("5");
      await expect(editor.getByRole("region", { name: "현재 컷 계획 조절" })).toContainText("이번엔 보여?");
      await editor.getByRole("button", { name: "컷 수 적용" }).click();
      await expect(editor.getByText("컷 계획 11컷 준비됨")).toBeVisible();
      await editor.getByRole("button", { name: /^2화/u }).click();
      await editor.getByRole("button", { name: "컷 수 조절" }).click();
      await expect(count).toHaveValue("6");
    });

    test("회차 없는 컷은 작가가 고른 구간만 연결하고 비어 있던 2화는 3화 앞에 넣는다", async ({ page }, info) => {
      test.setTimeout(240_000);
      const projectId = "chapter-placement";
      const initial = createDefaultStudioProjectFeatureSuite(projectId);
      const storyBeats = initial.storyBeats.map(beat => ({ ...beat, sourceChapterId: undefined }));
      const key = studioProjectFeatureSuiteStorageKey(projectId);
      await page.addInitScript(({ key, raw }) => {
        if (window.top === window && window.localStorage.getItem(key) === null) window.localStorage.setItem(key, raw);
      }, { key, raw: JSON.stringify({ ...initial, storyBeats }) });
      await page.goto(`/studio/p/${projectId}/story?view=script&uiMode=focus`, { waitUntil: "domcontentloaded" });
      const editor = page.getByRole("region", { name: "내 대본" });
      const button = (name: string) => editor.getByRole("button", { name, exact: true });
      const script = editor.getByRole("textbox", { name: "대본", exact: true });
      await script.fill("장면 1 — 등대\n지우가 불을 켠다.\n“이번에는 보일 거야.”");
      const link = page.locator("[data-studio-link-panels]");
      await link.locator("summary").click();
      await link.getByRole("combobox", { name: "시작 컷" }).selectOption("1");
      await expect(link.getByRole("combobox", { name: "시작 컷" })).toHaveAccessibleDescription(storyBeats[1]!.summary);
      await expect(link.getByRole("combobox", { name: "마지막 컷" })).toHaveAccessibleDescription(storyBeats[2]!.summary);
      await link.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await checkPage(page, info, "기존 컷을 회차에 연결", "[data-studio-link-panels]");
      await button("이 회차에 2컷 연결").click();
      await button("컷 수 조절").click();
      const current = editor.getByRole("spinbutton", { name: "현재 계획의 목표 컷 수" });
      await expect(current).toHaveValue("2");
      await button("컷 연결 취소").click();
      await button("이 회차에 3컷 연결").click();
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(button("컷 수 조절")).toBeVisible();
      await expect(link).toHaveCount(0);
      for (const number of [2, 3]) {
        await button("다음 화 초안 만들기").click();
        await button("초안 미리보기").click();
        await button("새 회차로 추가").click();
        await expect(editor.getByRole("textbox", { name: "회차 제목" })).toHaveValue(new RegExp(`^${number}화`));
      }
      await script.fill("장면 1 — 바다 건너\n산 너머에서 답장이 왔다.");
      const target = editor.getByRole("spinbutton", { name: "이 대본으로 만들 컷 수" });
      await button("이 회차 컷 나누기").click();
      await target.fill("2");
      await button("기존 계획 뒤에 추가").click();
      await editor.getByRole("button", { name: /^2화/u }).click();
      await script.fill("장면 1 — 작은 배\n지우가 불을 끈다.");
      await button("이 회차 컷 나누기").click();
      await target.fill("3");
      await button("회차 순서대로 추가").click();
      const plan = page.locator("[data-studio-current-panel-plan]");
      await plan.locator("summary").click();
      const action = plan.getByRole("textbox", { name: "컷에 담을 사건" });
      await action.fill("선장이 손을 흔든다.");
      await plan.getByRole("button", { name: "추가", exact: true }).click();
      await page.reload({ waitUntil: "domcontentloaded" });
      await button("컷 수 조절").click();
      await expect(current).toHaveValue("4");
      await plan.locator("summary").click();
      await expect(plan).toContainText(/지우가 불을 끈다[\s\S]*선장이 손을 흔든다[\s\S]*산 너머에서 답장이 왔다/u);
      await expect(plan.locator("[data-studio-plan-chapter]")).toHaveText([/^1화/u, /^2화/u, /^3화/u]);
      const metrics = plan.locator("[data-studio-plan-metrics] b");
      await expect(metrics).toHaveCount(3);
      expect(await metrics.evaluateAll(items => items.filter(item => item.scrollWidth > item.clientWidth).map(item => item.textContent))).toEqual([]);
      const last = plan.getByText("선장이 손을 흔든다.", { exact: true });
      await last.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await checkPage(page, info, "비어 있던 2화를 3화 앞에 넣기", "[data-studio-current-panel-plan]");
      await editor.getByRole("button", { name: /^3화/u }).click();
      await button("컷 수 조절").click();
      await expect(current).toHaveValue("2");
    });

    test("2화 대본을 다시 쓸 때 기존 컷을 보존하고 새 2화에 다시 연결한다", async ({ page }, info) => {
      test.setTimeout(240_000);
      await page.goto("/studio/p/rewrite-episode/story?view=script&uiMode=focus", { waitUntil: "domcontentloaded" });
      const editor = page.getByRole("region", { name: "내 대본" });
      const button = (name: string) => editor.getByRole("button", { name, exact: true });
      const script = editor.getByRole("textbox", { name: "대본", exact: true });
      const first = "장면 1 — 등대\n해나가 불을 켠다.";
      const second = "장면 1 — 선착장\n은색 배가 다가온다.\n“선장님, 이쪽이에요!”";
      await script.fill(first);
      await button("회차 추가").click();
      await script.fill(second);
      await button("이 회차 컷 나누기").click();
      await editor.getByRole("spinbutton", { name: "이 대본으로 만들 컷 수" }).fill("2");
      await button("기존 계획 뒤에 추가").click();
      await expect(editor.getByText("컷 계획 5컷 준비됨")).toBeVisible();
      await button("회차 삭제").click();
      const confirm = editor.getByRole("group", { name: "회차 삭제 확인" });
      await expect(confirm).toContainText("연결된 2컷");
      await confirm.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await checkPage(page, info, "대본 삭제 전 남는 컷 수 확인", "[data-studio-remove-chapter]");
      await confirm.getByRole("button", { name: "취소" }).click();
      await expect(script).toHaveValue(second);
      await button("회차 삭제").click();
      await button("대본만 삭제").click();
      await expect(script).toHaveValue(first);
      await page.reload({ waitUntil: "domcontentloaded" });
      await button("회차 추가").click();
      const revised = second + "\n돛을 펼친다.";
      await script.fill(revised);
      const link = page.locator("[data-studio-link-panels]");
      await link.locator("summary").click();
      await expect(link.getByRole("combobox", { name: "시작 컷" })).toHaveValue("3");
      await expect(link.getByRole("combobox", { name: "마지막 컷" })).toHaveValue("4");
      await link.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await checkPage(page, info, "새 2화에 남은 컷 다시 연결", "[data-studio-link-panels]");
      await button("이 회차에 2컷 연결").click();
      await button("컷 연결 취소").click();
      await button("이 회차에 2컷 연결").click();
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(script).toHaveValue(revised);
      await expect(editor.getByText("컷 계획 5컷 준비됨")).toBeVisible();
      await expect(link).toHaveCount(0);
      await button("컷 수 조절").click();
      const count = editor.getByRole("spinbutton", { name: "현재 계획의 목표 컷 수" });
      await expect(count).toHaveValue("2");
      await editor.getByRole("button", { name: /^1화\s*초안/u }).click();
      await button("컷 수 조절").click();
      await expect(count).toHaveValue("3");
      await expect(script).toHaveValue(first);
    });

    test("회차 안내의 단계별 그림이 모두 열리고 추가한 단계의 완료 표시를 구분한다", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/studio/manual/episode-flow#next-episode", { waitUntil: "domcontentloaded" });
      const section = page.getByRole("region", { name: "다음 화 초안과 컷 계획" });
      const steps = section.getByRole("listitem");
      const reassign = steps.filter({ hasText: "컷 연결 취소" }).getByRole("button");
      const remove = steps.filter({ hasText: "대본만 삭제" }).getByRole("button");
      await expect(reassign).toBeVisible();
      await closeNotice(page);
      const images = steps.locator("button img");
      await expect(images).toHaveCount(await steps.count());
      for (const image of await images.all()) {
        await image.scrollIntoViewIfNeeded();
        await image.evaluate(el => (el as HTMLImageElement).decode());
      }
      await reassign.click();
      await expect(reassign).toHaveAttribute("aria-pressed", "true");
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(reassign).toHaveAttribute("aria-pressed", "true");
      await expect(remove).toHaveAttribute("aria-pressed", "false");
    });

    test("두 탭에서 같은 대본을 고치면 경고를 화면 안에 표시하고 양쪽 편집을 보존한다", async ({ page, context }, info) => {
      const url = "/studio/p/episode-concurrent/story?view=script&uiMode=focus";
      const openScript = async (tab: Page) => {
        await tab.goto(url, { waitUntil: "domcontentloaded" });
        const editor = tab.getByRole("region", { name: "내 대본" });
        await expect(editor).toBeVisible({ timeout: 90_000 });
        return editor;
      };
      const first = await openScript(page);
      await first.getByRole("textbox", { name: "회차 제목" }).fill("7화 · 방파제");
      await first.getByRole("textbox", { name: "대본", exact: true }).fill("장면 1 — 방파제\n7컷: 솔: 지금 거기 누구야?");
      await expect(first.getByText("이 기기에 대본 저장됨")).toBeVisible();
      await first.getByRole("button", { name: "다음 화 초안 만들기" }).click();
      const draft = first.getByRole("region", { name: "다음 화 초안" });
      await draft.getByRole("button", { name: "초안 미리보기" }).click();
      const script = draft.getByRole("textbox", { name: "초안 대본" });
      await expect(script).toHaveValue(/솔은/u);
      await expect(draft.getByRole("textbox", { name: "새 회차 제목" })).toHaveValue(/^8화/u);
      const edited = (await script.inputValue()) + "\n솔이 멀리 손을 흔든다.";
      await script.fill(edited);

      const tab = await context.newPage();
      const other = await openScript(tab);
      const text = "장면 1 — 선착장\n솔: 난 조금 더 기다릴 거야.";
      const original = other.getByRole("textbox", { name: "대본", exact: true });
      await original.fill(text);
      await expect(other.getByText("이 기기에 대본 저장됨")).toBeVisible();
      await page.bringToFront();
      await closeNotice(page);
      await draft.getByRole("button", { name: "새 회차로 추가" }).click();
      const alert = draft.getByRole("alert");
      await expect(alert).toContainText("다른 탭");
      await expect(alert).toBeInViewport({ ratio: 0.99, timeout: 4_000 });
      await expect(script).toHaveValue(edited);
      await checkPage(page, info, "다른 탭에서 바뀐 대본", '[aria-label="다음 화 초안"]');
      await tab.reload({ waitUntil: "domcontentloaded" });
      await expect(original).toHaveValue(text, { timeout: 90_000 });
      await expect(other.getByRole("button", { name: /^8화/u })).toHaveCount(0);
      await tab.close();
    });

    test("AI를 선택할 때만 원고를 요청에 넣고 응답은 저장 전에 검토한다", async ({ page }) => {
      const requests: string[] = [];
      const previous = "장면 1 — 물가\n배가 돌아온다. 배 위에는 아무도 없다.";
      const idea = "배를 묶은 밧줄이 끊어진다.";
      const result = { title: "2화 · 빈 갑판", body: `장면 1 — 부두\n${idea}\n\n장면 2 — 갑판\n발자국이 하나씩 찍힌다.\n\n장면 3 — 선실\n“누구야?”` };
      await page.route("**/api/studio-ai/chat", async route => {
        requests.push(route.request().postData() ?? "");
        await route.fulfill({ json: { content: JSON.stringify(result), model: "fixture", provider: "gemini" } });
      });
      await page.goto("/studio/p/episode-assisted/story?view=script&uiMode=focus", { waitUntil: "domcontentloaded" });
      const editor = page.getByRole("region", { name: "내 대본" });
      const script = editor.getByRole("textbox", { name: "대본", exact: true });
      await script.fill(previous);
      await editor.getByRole("button", { name: "다음 화 초안 만들기" }).click();
      const draft = editor.getByRole("region", { name: "다음 화 초안" });
      await draft.getByRole("textbox", { name: "이번 화 중심인물" }).fill("  해진  ");
      await draft.getByRole("textbox", { name: "다음 화에 담을 일" }).fill(idea);
      await draft.getByRole("button", { name: "반전" }).click();
      await draft.getByRole("button", { name: "초안 미리보기" }).click();
      await expect(draft.getByRole("textbox", { name: "초안 대본" })).toHaveValue(/해진은 내쉬던 숨을 멈춘다/u);
      await draft.getByRole("button", { name: "초안 버리고 다시 설정" }).click();
      expect(requests).toEqual([]);
      await draft.getByRole("button", { name: "AI로 이어 쓰기" }).click();
      await expect(draft.getByRole("textbox", { name: "초안 대본" })).toHaveValue(result.body);
      expect(requests).toHaveLength(1);
      const payload = JSON.parse(requests[0]!);
      expect(payload.task).toBe("assistant");
      expect(JSON.parse(payload.user)).toMatchObject({ episode: 2, direction: "reversal", ending: previous, idea, lead: "해진" });
      await expect(script).toHaveValue(previous);
      await draft.getByRole("button", { name: "취소", exact: true }).click();
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(script).toHaveValue(previous);
      await expect(editor.getByRole("button", { name: /빈 갑판/u })).toHaveCount(0);
    });

    test("이야기 짜기에서 수정한 1화와 새 2화를 함께 저장한다", async ({ page }, info) => {
      await page.goto("/studio/p/episode-synopsis/story?view=episodes", { waitUntil: "domcontentloaded" });
      const stage = page.getByRole("region", { name: "이야기 짜기", exact: true });
      const episodes = stage.getByRole("list", { name: "회차 목록" });
      await expect(episodes.getByRole("button", { name: "1화", exact: true })).toBeVisible();
      const first = stage.getByRole("form", { name: "1화 줄거리" });
      await first.getByRole("textbox", { name: "이번 화의 목표" }).fill("실종된 친구의 마지막 행선지를 찾는다.");
      const hook = "해나의 무전기에서 친구의 목소리가 들린다.";
      await first.getByRole("textbox", { name: "마무리 훅" }).fill(hook);
      await stage.getByRole("button", { name: "다음 화 초안 만들기" }).click();
      const draft = stage.getByRole("region", { name: "다음 화 초안" });
      await draft.getByRole("textbox", { name: "다음 화에 담을 일" }).fill("해나는 무전기 주파수를 맞춘다.\n낯선 목소리가 끼어든다.");
      await draft.getByRole("button", { name: "초안 미리보기" }).click();
      const synopsis = draft.getByRole("textbox", { name: "초안 줄거리" });
      await expect(synopsis).toHaveValue(/^해나의 무전기에서/u);
      const saved = await synopsis.inputValue();
      const nextTitle = await draft.getByRole("textbox", { name: "새 회차 제목" }).inputValue();
      const selected = await draft.getByRole("button", { pressed: true }).innerText();
      await draft.getByRole("button", { name: "반전", exact: true }).click();
      await expect(synopsis).not.toHaveValue(saved);
      await expect(synopsis).not.toHaveValue(/^장면 1/u);
      await draft.getByRole("button", { name: selected, exact: true }).click();
      await expect(synopsis).toHaveValue(saved);
      await draft.evaluate(el => el.scrollIntoView({ block: "center" }));
      await checkPage(page, info, "다음 화 줄거리 미리보기", '[aria-label="다음 화 초안"]');
      await draft.getByRole("button", { name: "현재 화 저장하고 새 회차 추가" }).click();
      await expect(episodes.getByRole("button", { name: nextTitle, exact: true })).toBeVisible();
      const second = stage.getByRole("form", { name: "2화 줄거리" });
      await expect(second.getByRole("textbox", { name: "줄거리", exact: true })).toHaveValue(saved);
      await expect(second.getByRole("textbox", { name: "마무리 훅" })).toHaveValue("낯선 목소리가 끼어든다.");
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(first.getByRole("textbox", { name: "마무리 훅" })).toHaveValue(hook);
      await expect(stage.getByText("2/2화 작성", { exact: true })).toBeVisible();
      await page.goto("/studio/p/episode-synopsis/story?view=script&uiMode=focus", { waitUntil: "domcontentloaded" });
      const editor = page.getByRole("region", { name: "내 대본" });
      await editor.getByRole("button", { name: "다음 화 초안 만들기" }).click();
      await editor.getByRole("button", { name: "이 기획으로 대본 만들기" }).click();
      const imported = editor.getByRole("textbox", { name: "초안 대본" });
      await expect(imported).toHaveValue(/해나는 무전기 주파수를 맞춘다\./u);
      await expect(editor.getByRole("group", { name: "전개 방향" })).toHaveCount(0);
      const expected = await imported.inputValue();
      expect(expected.split(hook)).toHaveLength(2);
      expect(expected).toContain("낯선 목소리가 끼어든다.");
      await editor.getByRole("button", { name: "새 회차로 추가" }).click();
      const script = editor.getByRole("textbox", { name: "대본", exact: true });
      await expect(script).toHaveValue(expected);
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(editor).toBeVisible({ timeout: 90_000 });
      await expect(script).toHaveValue(expected);
    });

    test("로그인한 작가는 다음 화를 기획할 때 발행한 회차의 독자 반응을 본다", async ({ page }) => {
      const user = { id: "episode-author", name: "기획 테스트", email: null, image: null, role: "creator" };
      const publishedAt = "2026-11-20T00:00:00.000Z";
      const library: HydratePayload = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [], collectionIdMap: {} };
      const project: StudioProjectRecord = {
        id: "episode-project", workId: "episode-test", schemaVersion: 3, authorityVersion: "project-graph-v3",
        ownerUserId: user.id, createdAt: publishedAt, updatedAt: publishedAt, artifacts: [],
        access: { view: true, comment: true, edit: true, manageMembers: true, respondInvite: false, owner: true, role: "owner" },
      };
      const analytics: CreatorAnalyticsResponse = {
        seriesId: project.workId, period: "30d", generatedAt: publishedAt, mock: false,
        kpis: [], retention: [], trafficSources: [], dropOffEpisodes: [], series: [],
        episodes: [{ episode: 1, title: "첫 기차", views: 237, publishedAt }],
      };
      await page.route("**/api/auth/session", route => route.fulfill({ json: { authenticated: true, user } }));
      await page.route("**/api/me/merge", route => route.fulfill({ json: library }));
      await page.route("**/api/studio-project-graph/works/episode-test/project", route => route.fulfill({ json: project }));
      await page.route("**/api/creator/analytics?period=30d", route => route.fulfill({ json: analytics }));
      await page.goto("/studio/p/episode-test/story?view=episodes&uiMode=focus", { waitUntil: "domcontentloaded" });
      const quotes = page.getByRole("list", { name: "독자 반응 인용" });
      await expect(quotes).toContainText("1화 독자 반응");
      await expect(quotes).toContainText("조회 237");
    });

    test("아틀리에에서 글 콘티를 조절하고 저장한 뒤 이전 콘티로 복원한다", async ({ page }, info) => {
      await page.goto("/studio/p/episode-atelier/story?view=episodes", { waitUntil: "domcontentloaded" });
      const atelier = page.getByTestId("plotr-story-atelier-workbench");
      const saved = () => expect(atelier.getByTestId("story-save-state")).toHaveAttribute("data-state", "saved", { timeout: 60_000 });
      const open = async () => {
        await page.getByTestId("episode-story-plotr-atelier-toggle").click();
        await saved();
      };
      await open();
      const script = atelier.getByRole("textbox", { name: "대본 또는 줄거리 원고 입력" });
      const body = [
        "1컷: 해나가 교실로 들어간다.", "해나: “다들 어디 갔지?”", "2컷: 창문을 연다.",
        "3컷: 종소리가 들린다.", "4컷: 빈 의자에 물이 떨어진다.", "5컷: 불이 켜진다.",
      ].join("\n");
      await script.fill(body);
      await saved();
      await atelier.getByTestId("plotr-split-cuts-btn").click();
      const count = atelier.getByRole("region", { name: "콘티 컷 수" });
      const adjust = count.getByRole("button", { name: /콘티 컷 수 조절/u });
      await expect(adjust).toContainText("5컷");
      await saved();
      await adjust.click();
      const apply = async (target: number) => {
        const input = count.getByRole("spinbutton");
        await input.fill(String(target));
        await input.blur();
        if (target === 4) {
          await expect(count.getByText("3컷 반응 정리", { exact: true })).toBeVisible();
          await expect(count.getByText("2, 4컷 합침", { exact: true })).toBeVisible();
        }
        await count.evaluate(element => element.scrollIntoView({ block: "center" }));
        await checkPage(page, info, `콘티 ${target}컷 조절`, '[aria-label="콘티 컷 수"]');
        const save = count.getByRole("button", { name: "이전 콘티 보관 후 적용" });
        await expect(save).toBeEnabled();
        await save.click();
        await expect(adjust).toContainText(`${target}컷`);
        await saved();
        await expect(script).toHaveValue(body);
      };
      await apply(8);
      await apply(4);
      await page.reload({ waitUntil: "domcontentloaded" });
      await open();
      await expect(adjust).toContainText("4컷");
      await atelier.getByRole("button", { name: "이전 콘티 복원" }).click();
      await expect(adjust).toContainText("8컷");
      await saved();
      await page.reload({ waitUntil: "domcontentloaded" });
      await open();
      await expect(adjust).toContainText("8컷");
      await expect(script).toHaveValue(body);
    });

    test("원고에서 컷 여러 개를 늘리고 합친 뒤 실행 취소와 재열기로 확인한다", async ({ page }, info) => {
      test.setTimeout(240_000);
      await page.goto("/studio/draft/adjust-page-cut-count", { waitUntil: "domcontentloaded" });
      const canvas = page.locator("[data-studio-canvas-viewport]").first();
      await expect(canvas).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 100_000 });
      // 새 원고에서 컷 도구로 들어가는 단추는 첫 방문 안내가 떠 있어도 온전히 눌려야 한다.
      const tools = page.getByRole("button", { name: "모든 도구 보기", exact: true });
      await expect(tools).toBeInViewport({ ratio: 1 });
      const bounds = await tools.boundingBox();
      expect(bounds?.width).toBeGreaterThanOrEqual(44);
      expect(bounds?.height).toBeGreaterThanOrEqual(44);
      // 밝은 테마와 어두운 테마 사이에서 글자와 배경이 같은 밝기를 지나지 않아야 한다.
      const animated = await tools.evaluate((button) => {
        const style = getComputedStyle(button);
        return style.transitionDuration === "0s" ? [] : style.transitionProperty.split(", ");
      });
      expect(animated.filter((property) => ["all", "color", "background", "background-color"].includes(property))).toEqual([]);
      const start = await archive(page);
      const existing = start[0]!.elements.filter(e => e.type === "frame").length;
      const expanded = await changePanelCount(page, mobile, existing + 4, info);
      const merged = await changePanelCount(page, mobile, existing + 2, info);
      for (const [id, expected] of [["undo", expanded], ["undo", start], ["redo", expanded], ["redo", merged]] as const) {
        expect(await historyPages(page, id)).toEqual(expected);
      }
      expect(await reopenManuscript(page)).toEqual(merged);
    });

    test("그림과 말풍선이 있는 4컷을 2컷으로 묶고 5컷으로 늘려도 내용과 좌표를 보존한다", async ({ page }, info) => {
      test.setTimeout(240_000);
      await page.goto("/studio/draft/episode-painted-panel-sample", { waitUntil: "domcontentloaded" });
      await expect(page.locator("[data-studio-canvas-viewport]").first())
        .toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 100_000 });
      const images = await page.evaluate(() => ["#cd6a4b", "#768d4a", "#467aa3", "#b68e29"].map((color, index) => {
        const canvas = document.createElement("canvas");
        canvas.width = 120;
        canvas.height = 90;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = "white";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(13, 67);
        ctx.lineTo(41, 25 + 4 * index);
        ctx.lineTo(59, 49);
        ctx.lineTo(82, 19 + index * 6);
        ctx.lineTo(109, 69);
        ctx.stroke();
        return canvas.toDataURL();
      }));
      const backup = await exportManuscript(page);
      const draft = backup.payload.data;
      draft.title = "비가 그친 오후";
      const lines = ["잠깐만.", "무슨 소리지?", "해가 떴어.", "이제 가자."];
      draft.pagesList[0]!.elements = lines.flatMap((text, i) => {
        const y = 24 + 238 * i, frameClipId = `panel-${i}`;
        return [
          { id: frameClipId, type: "frame", x: 24, y, width: 660, height: 214 },
          { id: `color-${i}`, type: "image", x: 83, y: y + 33, width: 166, height: 126, rotation: 0, src: images[i]!, frameClipId },
          { id: `line-${i}`, type: "bubble", variant: "speech", text, x: 318, y: y + 64, width: 232, height: 76, fill: "#fff", textFill: "#000", rotation: 0, frameClipId },
        ];
      });
      const file = await openStudioMainMenu(page, "file");
      const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"), file.locator('[data-studio-menu-item-id="import-json"]').click(),
      ]);
      await chooser.setFiles({ name: `${draft.title}.json`, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
      await expect(page.getByRole("heading", { name: draft.title, exact: true }).first()).toBeAttached();
      const start = await archive(page);
      const contents = (pages: ManuscriptPages) => pages[0]!.elements.filter(el => el.type !== "frame")
        .map(el => ({ ...el, frameClipId: null }));
      const check = (pages: ManuscriptPages, count: number) => {
        const items = pages[0]!.elements;
        const frames = new Set(items.filter(el => el.type === "frame").map(el => el.id));
        expect(frames.size).toBe(count);
        expect(items.filter(el => el.type === "image").map(el => el.src)).toEqual(images);
        expect(items.filter(el => el.type === "bubble").map(el => el.text)).toEqual(lines);
        expect(contents(pages)).toEqual(contents(start));
        for (const el of items) if (el.type !== "frame") expect(frames.has(el.frameClipId!)).toBe(true);
      };
      check(start, 4);
      const merged = await changePanelCount(page, mobile, 2);
      check(merged, 2);
      await page.screenshot({ path: info.outputPath("그림과 말풍선을 남긴 두 컷.png") });
      expect(await historyPages(page, "undo")).toEqual(start);
      expect(await historyPages(page, "redo")).toEqual(merged);
      const expanded = await changePanelCount(page, mobile, 5);
      check(expanded, 5);
      expect(await historyPages(page, "undo")).toEqual(merged);
      expect(await historyPages(page, "redo")).toEqual(expanded);
      const saved = await reopenManuscript(page);
      check(saved, 5);
      expect(saved).toEqual(expanded);
      await page.screenshot({ path: info.outputPath("다시 연 다섯 컷.png") });
    });
  });
}
