import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";

import { createStudioProject, STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../apps/web/src/domains/creator/project/project-library-store";

export async function closeNotice(page: Page) {
  // showModal() 뒤의 알림은 화면에 남아도 클릭할 수 없다. 현재 조작할 수 있는 창에서만 찾는다.
  const modal = page.locator("dialog:modal");
  const scope = await modal.count() ? modal : page;
  const notice = scope.getByRole("button", { name: "알림 닫기", exact: true });
  if (await notice.isVisible()) await notice.click();
}

export async function checkPage(page: Page, info: TestInfo, name: string, selector: string) {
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

const surface = '[aria-label="여러 화 미리 짜기"]';

export async function checkScriptPicker(page: Page, info: TestInfo) {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  createStudioProject(storage, { id: "episode-letter", title: "바닷가의 편지", kind: "webtoon", createdAt: "2026-11-01T00:00:00Z" });
  createStudioProject(storage, { id: "episode-newer", title: "오늘의 원고", kind: "webtoon", createdAt: "2026-11-02T00:00:00Z" });
  const key = STUDIO_PROJECT_LIBRARY_STORAGE_KEY;
  const raw = values.get(key);
  if (!raw) throw new Error("작품 목록이 비어 있어요.");
  await page.addInitScript(({ key, raw }) => {
    if (window.top === window && localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  }, { key, raw });
  await page.goto("/home?scope=personal&panel=episode-script", { waitUntil: "domcontentloaded" });
  const guest = page.getByRole("button", { name: "로그인 없이 둘러보기", exact: true });
  const picker = page.getByRole("dialog", { name: "대본을 쓸 작품 선택" });
  await expect(guest.or(picker).first()).toBeVisible();
  if (!await picker.isVisible()) await guest.click();
  await expect(picker).toHaveAttribute("aria-modal", "true");
  const search = picker.getByRole("searchbox", { name: "작품 제목 검색" });
  await search.fill("편지");
  const result = picker.getByRole("button", { name: /바닷가의 편지/u });
  await expect(result).toBeVisible();
  await expect(picker.getByRole("button", { name: /오늘의 원고/u })).toHaveCount(0);
  await search.press("ArrowDown");
  await expect(result).toBeFocused();
  await checkPage(page, info, "대본을 쓸 작품 선택", ".workspace-project-picker");
  await expect(result).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/studio\/p\/episode-letter\/story\?uiMode=focus&view=script$/u);
  const editor = page.getByRole("region", { name: "내 대본" });
  await expect(editor.getByRole("button", { name: "다음 화 초안 만들기" })).toBeEnabled();
  await expect(editor.getByRole("button", { name: "여러 화 미리 짜기" })).toBeEnabled();
}

export async function checkSavedPanelTarget(page: Page, body: string) {
  const editor = page.getByRole("region", { name: "내 대본" });
  const script = editor.getByRole("textbox", { name: "대본", exact: true });
  await editor.locator("summary").filter({ hasText: "대본을 새 컷 계획으로 나누기" }).click();
  const scriptCount = editor.getByRole("spinbutton", { name: "이 대본으로 만들 컷 수" });
  await scriptCount.fill("12");
  await editor.getByRole("button", { name: "목표 컷 수 저장", exact: true }).click();
  await expect(editor.getByText("목표를 12컷으로 저장했어요. 기존 컷은 그대로예요.")).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(script).toHaveValue(body);
  await editor.locator("summary").filter({ hasText: "대본을 새 컷 계획으로 나누기" }).click();
  await expect(scriptCount).toHaveValue("12");
  await expect(editor.getByRole("button", { name: "자동 계산으로 저장" })).toBeEnabled();
  await editor.getByRole("button", { name: "새 컷 계획으로 교체" }).click();
  await editor.getByRole("button", { name: "확인하고 교체" }).click();
  await expect(editor.getByText("컷 계획 12컷 준비됨")).toBeVisible();
}

export async function checkEpisodeSequence(page: Page, info: TestInfo) {
  await page.goto("/studio/p/episode-sequence/story?view=script&uiMode=focus", { waitUntil: "domcontentloaded" });
  const editor = page.getByRole("region", { name: "내 대본" });
  const script = editor.getByRole("textbox", { name: "대본", exact: true });
  const original = "장면 1 — 승강장\n지우가 빈 의자를 본다.\n지우: “막차가 벌써 떠났어?”";
  await script.fill(original);
  await editor.getByRole("combobox", { name: "회차 상태" }).selectOption("locked");
  const status = editor.getByText(/^컷 계획 (?:전|\d+컷 준비됨)$/u);
  const before = await status.innerText();
  const base = Number(before.match(/\d+/u)?.[0] ?? 0);
  await editor.getByRole("button", { name: "여러 화 미리 짜기" }).click();
  const planner = editor.getByRole("region", { name: "여러 화 미리 짜기" });
  await planner.getByRole("button", { name: "5화", exact: true }).click();
  await expect(planner.getByRole("spinbutton", { name: "추가할 회차 수" })).toHaveValue("5");
  await planner.getByRole("spinbutton", { name: "한 화 기본 컷 수" }).fill("10");
  await planner.getByRole("textbox", { name: "회차별 사건" }).fill("기차표 뒤에 편지가 있다.\n\n편지의 주인을 찾는다.");
  const finale = "지우: “이제 같이 돌아가자.”";
  await planner.getByRole("textbox", { name: "마지막 화의 끝 장면" }).fill(finale);
  await planner.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "다섯 화 사건과 결말", surface);
  await planner.getByRole("button", { name: "전개와 대본 미리보기" }).click();
  const outline = planner.getByRole("list", { name: "회차별 전개" });
  await expect(outline.getByRole("button")).toHaveCount(5);
  expect(await outline.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  const body = planner.getByRole("textbox", { name: "회차별 대본" });
  await expect(body).toHaveValue(/막차가 벌써 떠났어[?][\s\S]*기차표 뒤에 편지가 있다/u);
  const target = outline.getByRole("spinbutton", { name: "4화 목표 컷 수" });
  await planner.getByRole("button", { name: "여러 화 컷 수 한 번에 입력" }).click();
  const targets = planner.getByRole("textbox", { name: "2~6화 목표 컷 수" });
  await expect(targets).toBeFocused();
  await targets.fill("9\n-\n181\n10\n10");
  await planner.getByRole("button", { name: "바뀔 컷 수 확인" }).click();
  await expect(planner.getByRole("alert").filter({ hasText: /4화는 .*180/u })).toBeVisible();
  await expect(targets).toBeFocused();
  await page.keyboard.type("13");
  await expect(targets).toHaveValue("9\n-\n13\n10\n10");
  expect(await targets.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await planner.getByRole("button", { name: "바뀔 컷 수 확인" }).click();
  await expect(planner.getByText("2편 변경 예정 · 총 52컷")).toBeVisible();
  await planner.getByRole("group", { name: "여러 화 컷 수 입력" }).evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "여러 화 컷 수 확인", surface);
  await planner.getByRole("button", { name: "목차에 반영" }).click();
  await expect(target).toHaveValue("13");
  await planner.getByRole("button", { name: "컷 수 일괄 변경 취소" }).click();
  await expect(target).toHaveValue("10");
  await expect(planner.getByText("5편 · 총 50컷")).toBeVisible();
  await target.fill("12");
  await expect(planner.getByText("5편 · 총 52컷")).toBeVisible();
  await expect(planner.getByRole("heading", { name: "2화 대본 편집" })).toBeVisible();
  await outline.getByRole("button", { name: "4화 편집" }).click();
  await expect(body).toHaveValue(/편지의 주인을 찾는다/u);
  await expect(planner.getByRole("spinbutton", { name: "이 화의 목표 컷 수" })).toHaveValue("12");
  if (page.viewportSize()!.width < 640) {
    await expect(planner.getByRole("heading", { name: "4화 대본 편집" })).toBeInViewport();
  }
  await planner.getByRole("textbox", { name: "초안 제목" }).fill("4화 · 편지의 주인");
  await planner.getByRole("textbox", { name: "이 화의 핵심 사건" }).fill("소연이 편지 봉투를 내민다.");
  await expect(body).toHaveValue(/소연이 편지 봉투를 내민다/u);
  const edited = (await body.inputValue()).replace(/[^\n]+$/u, "소연: “다음 역에서 만나.”");
  await body.fill(edited);
  await planner.getByRole("spinbutton", { name: "이 화의 목표 컷 수" }).fill("14");
  await expect(planner.getByText("5편 · 총 54컷")).toBeVisible();
  await expect(target).toHaveValue("14");
  await outline.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "다섯 화 목차와 개별 컷 수", surface);
  await body.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "네 번째 화 대본 수정", surface);
  const compare = planner.getByRole("button", { name: "4화 다른 전개 보기" });
  const comparison = planner.getByRole("region", { name: "4화 전개 비교" });
  const save = planner.getByRole("button", { name: "대본 5편 추가" });
  await compare.click();
  await expect(save).toBeDisabled();
  await comparison.getByRole("button", { name: "마음의 변화" }).click();
  await expect(comparison).toContainText("나머지는 같이 읽을래?");
  await comparison.getByRole("button", { name: "기존 대본 유지" }).click();
  await expect(body).toHaveValue(edited);
  await expect(compare).toBeFocused();
  await expect(save).toBeEnabled();
  await compare.click();
  await comparison.getByRole("button", { name: "반전" }).click();
  await expect(comparison).toContainText("내 글씨잖아.");
  await comparison.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "네 번째 화 전개 비교", surface);
  await comparison.getByRole("button", { name: "4화에 적용" }).click();
  await expect(body).toHaveValue(/소연이 편지 봉투를 내민다[\s\S]*내 글씨잖아[\s\S]*다음 역에서 만나.”$/u);
  await expect(planner.getByText("5편 · 총 54컷")).toBeVisible();
  await planner.getByRole("button", { name: "전개 변경 취소" }).click();
  await expect(body).toHaveValue(edited);
  await planner.locator("summary").filter({ hasText: "편수 조절" }).click();
  await planner.getByRole("spinbutton", { name: "전체 편수" }).fill("2");
  await planner.getByRole("button", { name: "편수 적용" }).click();
  await expect(outline.getByRole("button")).toHaveCount(2);
  await expect(planner.getByText("2편 · 총 20컷")).toBeVisible();
  const restore = planner.getByRole("button", { name: "5편으로 복원" });
  await restore.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "두 편만 남긴 뒤 복원", surface);
  await restore.click();
  await expect(outline.getByRole("button")).toHaveCount(5);
  await outline.getByRole("button", { name: "4화 편집" }).click();
  await expect(body).toHaveValue(edited);
  await expect(planner.getByText("5편 · 총 54컷")).toBeVisible();
  await outline.getByRole("button", { name: "5화 편집" }).click();
  expect((await body.inputValue()).split("\n")[1]).toContain("다음 역에서 만나.");
  await outline.getByRole("button", { name: "6화 편집" }).click();
  const last = await body.inputValue();
  expect(last.endsWith(finale)).toBe(true);
  await planner.getByRole("button", { name: "초안 5개 모아 보기" }).click();
  const collection = planner.getByRole("textbox", { name: "모아 둔 초안" });
  const all = await collection.inputValue();
  expect(all).toContain(`[4화 · 14컷] 4화 · 편지의 주인\n\n${edited}`);
  await planner.getByRole("button", { name: "컷 계획 함께 보기" }).click();
  const plans = (await collection.inputValue()).split("\n\n────────\n\n");
  expect(plans.map(row => row.match(/^\d+컷 /gmu)?.length)).toEqual([10, 10, 14, 10, 10]);
  expect(plans[2]).toContain("14컷  소연: “다음 역에서 만나.”");
  expect(plans.at(-1)).toContain(`10컷  ${finale}`);
  await expect(planner.getByRole("button", { name: "대본과 컷 계획 복사" })).toBeVisible();
  // 4화의 마지막 컷까지 입력 칸을 스크롤해 회차마다 컷 번호가 다시 시작하는 위치를 함께 남긴다.
  await collection.focus();
  await collection.evaluate((el: HTMLTextAreaElement) => {
    const end = el.value.indexOf("14컷  소연");
    el.setSelectionRange(end, end);
  });
  await collection.press("ArrowDown");
  await collection.evaluate(el => {
    el.scrollTop += el.clientHeight / 3;
    el.scrollIntoView({ block: "center" });
  });
  await checkPage(page, info, "다섯 화 대본과 컷 계획", surface);
  await planner.getByRole("button", { name: "대본만 보기" }).click();
  await expect(collection).toHaveValue(all);
  await expect(status).toHaveText(before);
  await planner.getByRole("button", { name: "대본 5편 추가" }).click();
  await expect(script).toHaveValue(last);
  await expect(status).toHaveText(before);
  const fourth = editor.getByRole("button", { name: /^4화 · 편지의 주인/u });
  await expect(fourth).toContainText("목표 14컷");
  const add = editor.getByRole("button", { name: "5편 · 54컷을 계획에 추가" });
  await fourth.click();
  await editor.getByRole("button", { name: "이 회차 컷 나누기" }).click();
  const unsaved = editor.getByRole("spinbutton", { name: "이 대본으로 만들 컷 수" });
  await unsaved.fill("17");
  await script.fill(edited + "\n직접 적은 한 줄.");
  await expect(unsaved).toHaveValue("17");
  await script.fill(edited);
  await editor.getByRole("button", { name: /^3화 · /u }).click();
  await expect(add).toBeDisabled();
  await editor.getByRole("button", { name: "목표 확인 · 4화 · 편지의 주인" }).click();
  await expect(unsaved).toHaveValue("17");
  await editor.getByRole("button", { name: "저장한 14컷으로 되돌리기" }).click();
  await expect(add).toBeEnabled();
  await expect(unsaved).toHaveValue("14");
  await add.click();
  await expect(status).toHaveText(`컷 계획 ${base + 54}컷 준비됨`);
  await expect(fourth).toContainText("컷 계획 14컷");
  await expect(add).toHaveCount(0);
  await fourth.click();
  // 4화의 목표를 입력한 탭에 1화 컷만 남아도, 조절 대상이 저절로 넘어가면 안 된다.
  const second = await page.context().newPage();
  try {
    await second.goto(page.url(), { waitUntil: "domcontentloaded" });
    const other = second.getByRole("region", { name: "내 대본" });
    await other.getByRole("button", { name: /^4화 · 편지의 주인/u }).click();
    await other.getByRole("button", { name: "컷 수 조절", exact: true }).click();
    const panel = other.getByRole("region", { name: "현재 컷 계획 조절" });
    const count = panel.getByRole("spinbutton", { name: "현재 계획의 목표 컷 수" });
    await expect(count).toHaveValue("14");
    await count.fill("8");
    const apply = panel.getByRole("button", { name: "컷 수 적용" });
    await expect(apply).toBeEnabled();
    await page.bringToFront();
    await editor.getByRole("button", { name: "여러 화 컷 추가 취소" }).click();
    await second.bringToFront();
    await expect(panel.getByRole("alert")).toContainText("현재 회차에 남은 컷이 없어요");
    await expect(apply).toHaveCount(0);
    await panel.evaluate(el => el.scrollIntoView({ block: "center" }));
    await checkPage(second, info, "다른 탭에서 바뀐 컷 계획", '[aria-label="현재 컷 계획 조절"]');
    await panel.getByRole("button", { name: "바뀐 컷 계획 확인" }).click();
    await expect(count).toHaveValue(String(base));
    await expect(apply).toBeDisabled();
    await expect(other.getByRole("textbox", { name: "대본", exact: true })).toHaveValue(edited);
  } finally {
    await second.close();
  }
  await expect(status).toHaveText(before);
  await expect(add).toBeEnabled();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(status).toHaveText(before);
  await expect(add).toBeEnabled();
  await expect(fourth).toContainText("목표 14컷");
  await expect(script).toHaveValue(edited);
  await editor.getByRole("button", { name: /^1화\s*확정/u }).click();
  await expect(script).toHaveValue(original);
  await expect(script).not.toBeEditable();

  // 기준 원고가 1화여도 다음 기획은 저장된 마지막 6화 뒤에서 시작한다.
  await editor.getByRole("button", { name: "여러 화 미리 짜기" }).click();
  await planner.getByRole("spinbutton", { name: "추가할 회차 수" }).fill("12");
  await planner.getByRole("spinbutton", { name: "한 화 기본 컷 수" }).fill("8");
  await planner.getByRole("button", { name: "전개와 대본 미리보기" }).click();
  const jump = planner.getByRole("combobox", { name: "편집할 회차" });
  await expect(jump).toHaveValue("7");
  await jump.focus();
  await jump.selectOption("18");
  await expect(jump).toBeFocused();
  const openLast = outline.getByRole("button", { name: "18화 편집", pressed: true });
  await expect(openLast).toBeVisible();
  await jump.evaluate(el => el.scrollIntoView({ block: "center" }));
  await expect(openLast).toBeInViewport({ ratio: 0.99 });
  await checkPage(page, info, "긴 기획에서 마지막 화 선택", surface);
  await planner.getByRole("button", { name: "대본 보기", exact: true }).click();
  await expect(planner.getByRole("heading", { name: "18화 대본 편집" })).toBeFocused();
  await planner.getByRole("button", { name: "취소", exact: true }).click();
  await planner.getByRole("button", { name: "버리고 닫기" }).click();
  await expect(planner).toHaveCount(0);
  await expect(script).toHaveValue(original);
}

export async function checkSeasonSequence(page: Page, info: TestInfo) {
  const url = "/studio/p/season-sequence/story";
  await page.goto(`${url}?view=episodes`, { waitUntil: "domcontentloaded" });
  const stage = page.getByRole("region", { name: "이야기 짜기", exact: true });
  const first = stage.getByRole("form", { name: "1화 줄거리" });
  const hook = "무전기에서 기다리던 신호가 온다.";
  await first.getByRole("textbox", { name: "마무리 훅" }).fill(hook);
  await stage.getByRole("button", { name: "여러 화 미리 짜기" }).click();
  const planner = page.getByRole("region", { name: "여러 화 미리 짜기" });
  await planner.getByRole("spinbutton", { name: "한 화 기본 컷 수" }).fill("8");
  await planner.getByRole("button", { name: "전개와 대본 미리보기" }).click();
  const second = planner.getByRole("textbox", { name: "회차별 대본" });
  await expect(second).toHaveValue(/무전기에서 기다리던 신호/u);
  const script = await second.inputValue();
  await planner.getByRole("spinbutton", { name: "이 화의 목표 컷 수" }).fill("6");
  await planner.getByRole("button", { name: "현재 화 저장하고 기획 3편 추가" }).click();
  await expect(stage.getByRole("form", { name: "4화 줄거리" })).toBeVisible();
  const choose = stage.getByRole("link", { name: "내 대본에서 4화까지 기획 고르기" });
  await expect(choose).toHaveAttribute("href", `${url}?uiMode=focus&view=script#episode-plans-4`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(first.getByRole("textbox", { name: "마무리 훅" })).toHaveValue(hook);
  const episodes = stage.getByRole("list", { name: "회차 목록" });
  const fourth = episodes.getByRole("button", { name: /^4화/u });
  await expect(episodes.getByRole("button")).toHaveCount(4);
  const target = first.getByRole("spinbutton", { name: "이번 화 목표 컷 수" });
  const savedTarget = await target.inputValue();
  await target.fill("12");
  for (const [button, label] of [["다음 화 초안 만들기", "다음 화 초안"], ["여러 화 미리 짜기", "여러 화 미리 짜기"]] as const) {
    await stage.getByRole("button", { name: button, exact: true }).click();
    const active = stage.getByRole("region", { name: label, exact: true });
    await expect(active).toBeVisible();
    await expect(fourth).toBeDisabled();
    await active.getByRole("button", { name: "취소", exact: true }).click();
    await expect(fourth).toBeEnabled();
    await expect(target).toHaveValue("12");
  }
  await target.fill(savedTarget);
  await fourth.click();
  await choose.click();
  const editor = page.getByRole("region", { name: "내 대본" });
  await expect(editor.getByText("새 대본 · 아직 저장 전")).toBeVisible();
  await expect(planner.getByRole("spinbutton", { name: "추가할 회차 수" })).toHaveValue("3");
  await expect(planner.getByText("2~4화 · 기획 0편 선택 · 새로 쓸 대본 3편")).toBeVisible();
  const select = planner.getByRole("button", { name: "기획이 하나인 회차 모두 선택" });
  await select.click();
  await expect(planner.getByText("2~4화 · 기획 3편 선택 · 새로 쓸 대본 0편")).toBeVisible();
  const choices = planner.getByRole("group", { name: "가져올 회차", exact: true });
  await expect(choices.getByRole("combobox")).toHaveCount(3);
  expect(await choices.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  const showPlan = choices.getByText("2화 대본 확인 · 목표 6컷");
  await showPlan.click();
  await expect(choices.getByText(script, { exact: true })).toBeVisible();
  await showPlan.click();
  await choices.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "세 화의 기획 가져오기", surface);
  await planner.getByRole("button", { name: "전개와 대본 미리보기" }).click();
  await expect(second).toHaveValue(script);
  await expect(planner.getByText("3편 · 총 22컷")).toBeVisible();
  await planner.getByRole("button", { name: "대본 3편 추가" }).click();
  await expect(editor.getByRole("button", { name: "3편 · 22컷을 계획에 추가" })).toBeEnabled();
  await editor.getByRole("button", { name: /^2화 .*목표 6컷/u }).click();
  await expect(editor.getByRole("textbox", { name: "대본", exact: true })).toHaveValue(script);
}
