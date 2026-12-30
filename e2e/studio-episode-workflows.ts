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

export async function checkReferenceSequence(page: Page, info: TestInfo) {
  await page.goto("/studio/p/episode-reference/story?view=script&uiMode=focus", { waitUntil: "domcontentloaded" });
  const editor = page.getByRole("region", { name: "내 대본" });
  const script = editor.getByRole("textbox", { name: "대본", exact: true });
  const original = "장면 1 — 승강장\n지우: 막차가 벌써 떠났어?";
  await script.fill(original);
  await editor.getByRole("combobox", { name: "회차 상태" }).selectOption("locked");
  await editor.getByRole("button", { name: "여러 화 미리 짜기" }).click();
  const planner = editor.getByRole("region", { name: "여러 화 미리 짜기" });
  await planner.getByRole("button", { name: "웹툰·대본 분석" }).click();
  const analysis = planner.getByRole("region", { name: "원고 분석" });
  await analysis.getByRole("button", { name: "웹툰 이미지" }).click();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 230;
    canvas.height = 800;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("합성 원고를 그릴 수 없어요.");
    const pixels = ctx.createImageData(230, 800);
    pixels.data.fill(255);
    for (const top of [15, 240, 540]) {
      for (let y = top; y < top + 190; y++) for (let x = 14; x < 216; x++) {
        const i = (y * 230 + x) * 4;
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = (y * 5 + x * 3) % 130;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    ctx.fillStyle = "white";
    ctx.beginPath();
    ctx.ellipse(115, 93, 78, 48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "black";
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Hello!", 115, 100);
    return canvas.toDataURL().slice("data:image/png;base64,".length);
  });
  const picker = analysis.getByLabel("원고 이미지 선택");
  const pageFile = (name: string) => ({ name, mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  const read = analysis.getByRole("button", { name: "원고 분석하기" });
  await picker.setInputFiles(["10화-01.png", "8화-02.png", "8화-01.png"].map(pageFile));
  await analysis.getByRole("button", { name: "파일 이름의 회차대로" }).click();
  const order = analysis.getByRole("list", { name: "회차별 이미지 순서" });
  await expect(order.getByRole("listitem")).toHaveCount(2);
  await expect(order.getByRole("listitem").first()).toContainText("8화-01.png → 8화-02.png");
  await expect(order.getByRole("listitem").last()).toContainText("10화-01.png");
  await expect(read).toBeDisabled();
  await analysis.getByRole("checkbox", { name: /내가 권리를 가진/ }).check();
  await read.click();
  await expect(analysis.getByText("분석한 원고 2편")).toBeVisible({ timeout: 45_000 });
  await expect(analysis.getByRole("spinbutton", { name: "1번째 원고 참고할 컷 수" })).toHaveValue("6");
  await expect(analysis.getByRole("spinbutton", { name: "2번째 원고 참고할 컷 수" })).toHaveValue("3");
  await order.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "파일 이름으로 회차 묶기", surface);
  await picker.setInputFiles(pageFile("승강장-01.png"));
  await expect(analysis.getByText("분석한 원고 2편")).toHaveCount(0);
  await expect(analysis.getByRole("checkbox", { name: /내가 권리를 가진/ })).not.toBeChecked();
  await expect(read).toBeDisabled();
  await analysis.getByRole("combobox", { name: "이미지와 대조할 대본" }).selectOption("paste");
  await analysis.getByRole("textbox", { name: "대조할 대본 본문" }).fill("1화\n1컷 표가 떨어진다.\n2컷 지우: Hello!");
  await expect(read).toBeDisabled();
  await analysis.getByRole("checkbox", { name: /내가 권리를 가진/ }).check();
  // 넓은 화면에서는 번들 모델까지 실제로 실행하고, 좁은 화면에서는 선택하지 않은 상태를 검증한다.
  const recognize = (page.viewportSize()?.width ?? 0) >= 1000;
  const option = analysis.getByRole("checkbox", { name: /말풍선 글자도 읽기/ });
  await expect(option).not.toBeChecked();
  const recover = analysis.getByRole("checkbox", { name: "읽은 대사를 컷별 대본으로 정리" });
  await expect(recover).toHaveCount(0);
  if (recognize) {
    await option.check();
    await expect(recover).not.toBeChecked();
    await recover.check();
  }
  await read.click();
  const peak = analysis.getByText(/가장 긴 세로 여백 · 3컷 앞/u);
  await expect(peak).toBeVisible({ timeout: 45_000 });
  const textSummary = analysis.getByText(/말풍선 \d+개 감지/u);
  if (recognize) await expect(textSummary).toBeVisible();
  else await expect(textSummary).toHaveCount(0);
  await expect(analysis.getByText(/글자를 읽지 못해|크기가 달라/u)).toHaveCount(0);
  const reference = analysis.getByRole("spinbutton", { name: "1번째 원고 참고할 컷 수" });
  await expect(reference).toHaveValue("3");
  await analysis.locator("summary", { hasText: "컷별로 확인" }).click();
  await expect(analysis.getByRole("list", { name: "컷별 분석" }).getByRole("listitem")).toHaveCount(3);
  await peak.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "웹툰 컷과 여백 분석", surface);
  const counts = analysis.getByText("대본 2컷 · 이미지 3컷 감지", { exact: true });
  await expect(counts).toBeVisible();
  await expect(analysis.getByText(/컷 번호가 다른 대사/u)).toHaveCount(recognize ? 1 : 0);
  await analysis.getByRole("button", { name: "1번째 원고 대본 2컷 참고하기" }).click();
  await expect(reference).toHaveValue("2");
  await counts.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "대본과 이미지의 컷 대조", surface);
  await analysis.getByRole("button", { name: "1번째 원고 이미지 3컷 참고하기" }).click();
  await expect(reference).toHaveValue("3");
  const transcript = analysis.getByRole("textbox", { name: "컷별로 정리한 대본" });
  const names = analysis.getByRole("checkbox", { name: "대조한 대본의 화자 이름 붙이기" });
  if (recognize) {
    await expect(transcript).toHaveValue(/^1화\n1컷\n“[^\n]+”\n2컷\n3컷$/u);
    const raw = await transcript.inputValue();
    const words = raw.split("\n")[2]?.normalize("NFKC").toLowerCase().replace(/\s/gu, "");
    // 테스트 기기의 글꼴에 따라 실제 모델이 Hello를 다르게 읽을 수 있다.
    if (/^[“”‘’"'「」『』]+hello[“”‘’"'「」『』.?!…]*$/u.test(words ?? "")) {
      await expect(names).not.toBeChecked();
      await names.check();
      await expect(transcript).toHaveValue(raw.replace("1컷\n", "1컷\n지우: "));
      await names.uncheck();
      await expect(transcript).toHaveValue(raw);
    } else {
      await expect(names).toHaveCount(0);
      await expect(analysis.getByText(/화자를 연결할 대사가 없어요/u)).toBeVisible();
    }
    await transcript.evaluate(el => el.scrollIntoView({ block: "center" }));
  } else {
    await expect(names).toHaveCount(0);
    await expect(transcript).toHaveCount(0);
    await option.evaluate(el => el.scrollIntoView({ block: "center" }));
  }
  await checkPage(page, info, "말풍선에서 컷별 대본으로", surface);
  if (recognize) {
    await analysis.getByRole("button", { name: "복원 대본으로 열기" }).click();
    const copy = analysis.getByRole("textbox", { name: "복원 대본 본문" });
    await expect(copy).toHaveValue(/^1화\n1컷\n“[^\n]+”\n2컷\n3컷$/u);
    await copy.press("Control+Home");
    await analysis.getByRole("button", { name: "다음 빈 컷 찾기" }).click();
    await expect(copy).toBeFocused();
    await expect(analysis.getByText(/1화 2컷 · 빈 컷 1\/2/u)).toBeVisible();
    await copy.press("Enter");
    await page.keyboard.insertText("지우: 반가워!");
    await expect(copy).toHaveValue(/2컷\n지우: 반가워!\n3컷$/u);
    await read.click();
    await expect(reference).toHaveValue("3");
    await analysis.getByRole("button", { name: "여러 화 붙여넣기" }).click();
    await expect(analysis.getByRole("textbox", { name: "분석할 대본", exact: true })).toHaveValue("1화\n1컷 표가 떨어진다.\n2컷 지우: Hello!");
  }
  await planner.getByRole("combobox", { name: "전개 방향" }).selectOption("clue");
  await analysis.getByRole("button", { name: "여러 화 붙여넣기" }).click();
  await analysis.getByRole("textbox", { name: "분석할 대본", exact: true })
    .fill("1화 원고\n컷 1 빗소리. 유리팽이가 돈다.\n컷 2 나침반이 흔들린다.\n컷 3 그림자가 달린다.\n2화 원고\n1컷 나침반에 빗방울이 떨어진다.\n2컷 외부화자: 누구야?");
  await analysis.locator("summary", { hasText: "내 소품 찾기" }).click();
  await analysis.getByRole("textbox", { name: "찾을 소품 이름" }).fill("유리팽이");
  await read.click();
  await expect(reference).toHaveValue("3");
  await analysis.getByRole("button", { name: "2화의 빈 사건에 넣기" }).click();
  await expect(planner.getByRole("textbox", { name: "회차별 사건" })).toHaveValue(/먼저 손을 든다/u);
  const motif = analysis.getByRole("combobox", { name: "빈 회차에 이어 쓸 소재" });
  await expect(motif).toHaveValue("");
  const propDetail = analysis.locator("summary", { hasText: "내 소품이 나온 회차와 컷" });
  await propDetail.click();
  await expect(propDetail.locator("..").getByRole("listitem")).toContainText("1컷");
  await motif.selectOption("유리팽이");
  const thread = analysis.getByRole("list", { name: "소재별 사건 미리보기" });
  await expect(thread.getByRole("listitem").first()).toContainText("유리팽이를 들어 올리자");
  await expect(thread.locator("strong")).toHaveText(["3화", "4화"]);
  await motif.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "내 소품을 찾은 회차와 컷", surface);
  await propDetail.click();
  await motif.selectOption("나침반");
  await analysis.locator("summary", { hasText: "소재가 나온 회차와 컷" }).click();
  await expect(thread.locator("strong")).toHaveText(["3화", "4화"]);
  await expect(thread).not.toContainText("유리팽이");
  const ideas = (await thread.getByRole("listitem").allTextContents()).map(text => text.replace(/^\d+화 · /u, ""));
  await thread.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "소재를 찾은 컷과 새 사건", surface);
  await analysis.getByRole("button", { name: "총 컷 수 나누기" }).click();
  await analysis.getByRole("spinbutton", { name: "새 대본에 쓸 총 컷 수" }).fill("24");
  const preview = analysis.getByRole("button", { name: "이 소재와 분량으로 3편 미리보기" });
  await expect(analysis.getByText("새 대본 합계 24컷")).toBeVisible();
  await preview.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "분석한 분량으로 세 화 배분", surface);
  await analysis.locator("summary", { hasText: "원고 호흡을 연출 지문으로" }).click();
  const staging = analysis.getByRole("list", { name: "회차별 연출 지문" });
  await staging.getByRole("combobox", { name: "2화 연출 지문" }).selectOption("silent");
  const line = "말풍선 없이 두 눈이 천천히 커지는 모습을 잡는다.";
  await expect(staging.getByText(line)).toBeVisible();
  await expect(staging.getByRole("combobox", { name: "4화 연출 지문" })).toHaveValue("");
  await staging.evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "원고에서 연출 지문 고르기", surface);
  await preview.click();
  await expect(planner.getByText("3편 · 총 24컷")).toBeVisible();
  await planner.getByRole("button", { name: "초안 3개 모아 보기" }).click();
  const all = await planner.getByRole("textbox", { name: "모아 둔 초안" }).inputValue();
  expect(all).not.toMatch(/외부화자|그림자가 달린다|나침반에 빗방울이|유리팽이/u);
  for (const idea of ideas) expect(all).toContain(idea);
  expect(all.split(line)).toHaveLength(2);
  expect(all).toContain("먼저 손을 든다.");
  await planner.getByRole("button", { name: "대본 3편 추가" }).click();
  await expect(editor.getByRole("button", { name: "3편 · 24컷을 계획에 추가" })).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await editor.getByRole("button", { name: /^1화\s*확정/u }).click();
  await expect(script).toHaveValue(original);
  await editor.getByRole("button", { name: /^2화 · /u }).click();
  await expect(script).toHaveValue(/먼저 손을 든다/u);
  expect(await script.inputValue()).toContain(line);
}

// Exercise the real guest story route and persisted scripts, rather than the component callback mock.
export async function checkReferencePayoff(page: Page, count: number) {
  await page.goto(`/studio/p/episode-payoff-${count}/story?view=script&uiMode=focus`, { waitUntil: "domcontentloaded" });
  const editor = page.getByRole("region", { name: "내 대본" });
  const script = editor.getByRole("textbox", { name: "대본", exact: true });
  const original = "장면 1 — 승강장\n지우: 막차가 벌써 떠났어?";
  const source = "6화\n1컷 은우: 편지는 어디에 숨겼어?\n2컷 약속을 잊지 마.\n8화\n1컷 기차가 온다.\n2컷 약속을 지켰어.\n3컷 편지를 기다렸다.";
  const manual = "중간에 직접 쓴 사건";
  const finale = "밖에서 종이 울린다.";
  const last = count + 1;
  await script.fill(original);
  await editor.getByRole("combobox", { name: "회차 상태" }).selectOption("locked");
  await editor.getByRole("button", { name: "여러 화 미리 짜기" }).click();
  const planner = editor.getByRole("region", { name: "여러 화 미리 짜기" });
  const quantity = planner.getByRole("spinbutton", { name: "추가할 회차 수" });
  await quantity.fill(String(count));
  await planner.getByRole("button", { name: "웹툰·대본 분석" }).click();
  const analysis = planner.getByRole("region", { name: "원고 분석" });
  await analysis.getByRole("button", { name: "여러 화 붙여넣기" }).click();
  const manuscript = analysis.getByRole("textbox", { name: "분석할 대본" });
  const read = analysis.getByRole("button", { name: "원고 분석하기" });
  await manuscript.fill(source);
  await read.click();
  await expect(analysis.getByText("분석한 원고 2편")).toBeVisible();
  const motif = analysis.getByRole("combobox", { name: "빈 회차에 이어 쓸 소재" });
  const target = analysis.getByRole("combobox", { name: "복선을 회수할 화" });
  const events = planner.getByRole("textbox", { name: "회차별 사건" });
  const preview = analysis.getByRole("button", { name: `이 소재와 분량으로 ${count}편 미리보기` });
  await planner.getByRole("combobox", { name: "전개 방향" }).selectOption("clue");
  await events.fill(`\n${manual}`);
  await planner.getByRole("textbox", { name: "마지막 화의 끝 장면" }).fill(finale);
  await expect(motif.locator('option[value="payoff:약속"]')).toHaveCount(0);
  await motif.selectOption("payoff:편지");
  await expect(target.locator("option")).toHaveCount(count); // placeholder + all except the manually occupied episode 3
  await expect(target.locator('option[value="3"]')).toHaveCount(0);
  await expect(preview).toBeDisabled();
  await target.selectOption(String(last));
  // Newly authored events invalidate the chosen payoff rather than move it silently.
  const occupied = Array.from({ length: count }, (_, i) => i === 1 ? manual : i === count - 1 ? "직접 쓴 마지막 사건" : "").join("\n");
  await events.fill(occupied);
  await expect(target).toHaveValue("");
  await expect(target.locator(`option[value="${last}"]`)).toHaveCount(0);
  await events.fill(`\n${manual}`);
  await expect(target).toHaveValue("");
  await expect(preview).toBeDisabled();
  await target.selectOption(String(last));
  if (count > 3) {
    await quantity.fill("3");
    await expect(target).toHaveValue("");
    await quantity.fill(String(count));
    await expect(target).toHaveValue("");
    await target.selectOption(String(last));
  }
  // Resolving the clue in revised source invalidates its candidate (even on mobile).
  await manuscript.fill(source + "\n4컷 편지를 돌려받았다.");
  await expect(target).toHaveCount(0);
  await read.click();
  await expect(analysis.getByText("분석한 원고 2편")).toBeVisible();
  await expect(motif.locator('option[value="payoff:편지"]')).toHaveCount(0);
  await manuscript.fill(source);
  await read.click();
  await motif.selectOption("payoff:편지");
  await target.selectOption(String(last));
  const payoff = analysis.getByRole("list", { name: "소재별 사건 미리보기" })
    .getByRole("listitem").filter({ hasText: " · 회수 · " });
  await expect(payoff).toHaveCount(1);
  await expect(payoff.locator("strong")).toHaveText(`${last}화`);
  const answer = (await payoff.innerText()).split(" · 회수 · ")[1];
  if (!answer) throw new Error("Payoff action missing");
  await preview.click();
  const outline = planner.getByRole("list", { name: "회차별 전개" });
  await expect(outline.getByRole("button")).toHaveCount(count);
  await planner.getByRole("button", { name: "취소", exact: true }).click();
  await expect(planner.getByRole("button", { name: "계속 쓰기" })).toBeVisible();
  await planner.getByRole("button", { name: "계속 쓰기" }).click();
  await expect(outline.getByRole("button")).toHaveCount(count);
  await expect(editor.getByRole("button", { name: /^2화 · /u })).toHaveCount(0);
  await planner.getByRole("button", { name: `대본 ${count}편 추가` }).click();
  await expect(planner).toHaveCount(0);
  await expect.poll(async () => (await script.inputValue()).endsWith(finale)).toBe(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await editor.getByRole("button", { name: /^1화\s*확정/u }).click();
  await expect(script).toHaveValue(original);
  const saved: string[] = [];
  for (let episode = 2; episode <= last; episode++) {
    await editor.getByRole("button", { name: new RegExp(`^${episode}화 · `, "u") }).click();
    saved.push(await script.inputValue());
  }
  expect(saved.filter(body => body.includes(answer))).toEqual([saved.at(-1)]);
  expect(saved.at(-1)?.split(answer)).toHaveLength(2);
  expect(saved[1]).toContain(manual);
  expect(saved.at(-1)?.endsWith(finale)).toBe(true);
  expect(saved.join("\n")).not.toMatch(/은우|어디에 숨겼어|기다렸다/u);
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
}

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
  await target.fill("14");
  const distribute = planner.getByRole("button", { name: "총 컷 수로 나누기" });
  await distribute.click();
  const totalPanels = planner.getByRole("spinbutton", { name: "5편 총 컷 수" });
  await expect(totalPanels).toBeFocused();
  await expect(planner.getByRole("checkbox", { name: "4화 컷 수 고정" })).toBeChecked();
  await totalPanels.fill("60");
  await planner.getByRole("radio", { name: "지금 분량 비율 유지" }).check();
  await planner.getByRole("button", { name: "바뀔 컷 수 확인" }).click();
  await expect(planner.getByText("4편 변경 예정 · 총 60컷")).toBeVisible();
  await expect(planner.getByRole("list", { name: "컷 수 변경 미리보기" })).not.toContainText("4화");
  await planner.getByRole("group", { name: "여러 화 컷 수 입력" }).evaluate(el => el.scrollIntoView({ block: "center" }));
  await checkPage(page, info, "한 화 고정하고 총 컷 수 나누기", surface);
  await planner.getByRole("button", { name: "목차에 반영" }).click();
  await expect(distribute).toBeFocused();
  await expect(target).toHaveValue("14");
  await expect(planner.getByText("5편 · 총 60컷")).toBeVisible();
  await planner.getByRole("button", { name: "컷 수 일괄 변경 취소" }).click();
  await expect(target).toHaveValue("14");
  await expect(planner.getByText("5편 · 총 54컷")).toBeVisible();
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
