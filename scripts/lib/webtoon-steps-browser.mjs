import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { expect } from "@playwright/test";

/** 처음 온 작가가 이동할 실제 목적지. 원고와 권한이 없을 때만 여는 화면을 확인한다. */
const stops = [
  ["기획", "plan", "/story-lab"],
  ["캐릭터·세계", "assets", "/studio/assets/characters/new"],
  ["대본·콘티", "storyboard", "/studio/comic"],
  ["작화", "create", "/studio/new"],
  ["검수·협업", "review", "/home"],
  ["저장·내보내기", "recovery", "/studio/publish"],
  ["연재 관리", "publish", "/production"],
];

/** 연재 관리의 원고 벽에 붙은 실습 팀의 회차. */
export const SAMPLE_WALL_PAGE = 'a.wall-page[href^="/production/projects/sample-project/episodes/"]';

/** 작업실 소개의 여섯 컷과 번호 그림은 '연습·도움'을 펼치면 나온다. */
export async function openStudioPractice(page, origin) {
  await page.goto(origin + "/about/studio", { waitUntil: "domcontentloaded" });
  const practice = page.locator("main summary").filter({ hasText: /^연습·도움/u });
  await expect(practice).toBeVisible({ timeout: 25000 });
  await practice.press("Enter");
  await expect(practice).toBeFocused();
}

export async function checkShelfActions(scope, width) {
  const actions = scope.locator(".workspace-current-actions a");
  await expect(actions).toHaveCount(2);
  await expect(actions.last()).toHaveAttribute("href", "/studio");
  if (width <= 760) {
    const [first, last] = await actions.evaluateAll((links) =>
      links.map((item) => item.getBoundingClientRect().toJSON()));
    assert(last.top >= first.bottom, "작은 화면의 내 작품 전체는 첫 작업 아래에 있어야 한다");
  }
  for (const link of await actions.all()) {
    await link.evaluate((item) => item.scrollIntoView({ block: "center", behavior: "instant" }));
    await link.click({ trial: true, timeout: 5000 });
    await link.focus();
    await expect(link).toBeFocused();
  }
}

export async function checkFileChoice({ page, open, measure, output, width, projectPath }) {
  assert.ok(projectPath, "새 원고의 프로젝트가 필요함");
  const picker = await open("/studio/publish", "[data-file-export-choice]");
  const trigger = picker.locator("summary");
  await expect(picker.getByRole("combobox")).toHaveCount(0);
  await trigger.press("Enter");
  const list = picker.getByRole("combobox", { name: "이 기기에서 내보낼 작품" });
  await expect(list).toBeVisible({ timeout: 20000 });
  const link = picker.getByRole("link", { name: "내보내기 열기" });
  await expect(link).toHaveCount(0);
  await list.selectOption(decodeURIComponent(projectPath.split("/").at(-1)));
  await expect(link).toHaveAttribute("href", projectPath + "/export?view=preflight");
  await measure(page, picker, output, `choose-export-${width}`, "summary, select, a");
  await link.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(list).toBeHidden();
  await expect(page.locator('[data-route-ready="studio-publish"]')).toBeVisible({ timeout: 20000 });
}

export async function checkWebtoonSteps({ page, open, measure, output, width }) {
  const nav = await open("/create?section=pipeline", "[data-studio-stage-handoff-bar]");
  const steps = nav.getByRole("list", { name: "제작 순서" });
  const links = steps.getByRole("link");
  await expect(links).toHaveCount(stops.length);
  await expect(nav.locator("[data-handoff-optional]").first()).toBeHidden();
  await expect(steps.locator("[aria-current=step]")).toHaveCount(1);
  await measure(page, nav, output, `steps-${width}`, ".webtoon-route__stages a, summary, .webtoon-route__moves a");
  for (const [i, [label, art, href]] of stops.entries()) {
    const link = links.nth(i);
    await expect(link.locator("strong")).toHaveText(label);
    await expect(link).toHaveAttribute("href", href);
    const illustration = link.locator("[data-artwork-concept]");
    await expect(illustration).toHaveAttribute("data-visual-purpose", art);
    await expect(illustration.locator("img").first()).toBeVisible();
    await expect(illustration).toHaveAttribute("aria-hidden", "true");
    if (i === 0) await link.focus();
    else await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    const box = await link.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, label);
  }
  await expect(links.nth(5)).toHaveAccessibleDescription(/업로드·예약은 해당 채널에서 해요/u);
  const more = nav.locator("summary");
  await page.keyboard.press("Tab");
  await expect(more).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(nav.locator("[data-handoff-optional]")).toHaveCount(2);
  await expect(nav.locator('[data-handoff-optional="motion-dubbing"]')).toHaveAttribute("href", "/studio/motion-webtoon");
  await expect(nav.locator('[data-handoff-optional="promo-cards"]')).toHaveAttribute("href", "/showcase/promo");
  await measure(page, nav, output, `tools-${width}`, ".webtoon-route__more a, summary");
  await more.press("Enter");
  await expect(nav.locator("[data-handoff-optional]").first()).toBeHidden();
  await links.last().press("Enter");
  await expect(page.locator(SAMPLE_WALL_PAGE).first()).toBeVisible({ timeout: 30000 });
  await page.goBack();
  await expect(steps).toBeVisible({ timeout: 25000 });
}

/** 도식 위 숫자와 이름표가 한 링크를 공유하며 화면 폭이 달라져도 어긋나지 않는다. */
export async function checkDrawingDesk({ page, origin, width, height }) {
  await openStudioPractice(page, origin);
  const figure = page.locator("#creator-bridge .ps-proof");
  await expect(figure).toBeVisible({ timeout: 25000 });
  const links = figure.getByRole("link");
  await expect(links).toHaveCount(5);
  const destinations = ["/studio/canvas", "/studio/assets/characters/new", "/production", "/studio/space", "/studio/ai-lab"];
  try {
    for (const size of width >= 1180 ? [820, width] : [320, width]) {
      await page.setViewportSize({ width: size, height });
      await page.evaluate(() => document.fonts.ready);
      for (const [index, href] of destinations.entries()) {
        const number = index + 1;
        const hit = links.nth(index).locator(`[data-for-pin="${number}"]`);
        await expect(links.nth(index)).toHaveAttribute("href", href);
        await expect(hit).toBeVisible();
        const rect = await hit.boundingBox();
        assert.ok(rect && rect.width >= 44 && rect.height >= 44, `작업실 ${number}번 누를 영역`);
        const dot = figure.locator(`.ps-proof__pin[data-n="${number}"] circle`).first();
        await dot.evaluate((circle) => circle.scrollIntoView({ block: "center", behavior: "instant" }));
        await expect.poll(() => dot.evaluate((circle) => {
          const box = circle.getBoundingClientRect();
          const element = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return element?.closest("a")?.getAttribute("href");
        }), { message: `작업실 그림 ${size}px · ${number}번 → ${href}` }).toBe(href);
      }
    }
    await links.first().focus();
    await page.keyboard.press("Tab");
    await expect(links.nth(1)).toBeFocused();
    await links.nth(2).locator(".ps-proof__hit").click();
    await expect(page.locator(SAMPLE_WALL_PAGE).first()).toBeVisible({ timeout: 30000 });
    await page.goBack();
    await expect(page.locator("main summary").filter({ hasText: /^연습·도움/u })).toBeVisible({ timeout: 25000 });
  } finally {
    await page.setViewportSize({ width, height });
  }
}

/** 체험 안내는 작품 메뉴의 '샘플 둘러보기' 판에 있다. 제목을 확인하고 판을 닫아 쪽을 되돌려 놓는다. */
export async function checkSampleTour(page, title) {
  const menu = page.getByRole("button", { name: "작품 메뉴" });
  await expect(menu).toBeVisible({ timeout: 30000 });
  await menu.press("Enter");
  // 넓은 화면은 펼침 목록, 좁은 화면은 아래 판이라 줄의 역할이 다르다. 줄 자체로 찾는다.
  await page.locator(".more-menu__item").filter({ hasText: /^샘플 둘러보기$/u }).press("Enter");
  const tour = page.getByRole("dialog", { name: "샘플 둘러보기" });
  await expect(tour.locator("#production-sample-journey-title")).toHaveText(title, { timeout: 30000 });
  await page.keyboard.press("Escape");
  await expect(tour).toHaveCount(0);
  await expect(menu).toBeFocused();
}

/** 실습용 11·13화의 기록을 확인한 다음 12화 원고로 넘어간다. 실제 작품은 전혀 열지 않는다. */
export async function checkSeriesReturn({ page, open, measure, output, width }) {
  await open("/production", `${SAMPLE_WALL_PAGE} >> nth=0`);
  for (const n of [11, 13]) {
    const destination = `/production/projects/sample-project/episodes/episode-${n}`;
    const selected = page.locator(`${SAMPLE_WALL_PAGE}[href="${destination}"]`);
    await expect(selected).toHaveAccessibleName(new RegExp(`^밤의 우편배달부 ${n}화`, "u"));
    const scene = `/brand/ink-tide/night-mail-${n}.jpg`;
    await selected.press("Enter");
    const story = page.locator(`[data-sample-episode="episode-${n}"]`);
    await expect(story).toBeVisible({ timeout: 30000 });
    const still = story.getByRole("img", { name: n === 11 ? /우편함/u : /푸른 잉크/u });
    await expect(still).toHaveAttribute("src", scene);
    await still.scrollIntoViewIfNeeded();
    await expect(still).toHaveJSProperty("naturalHeight", 440);
    await checkSampleTour(page, `밤의 우편배달부 · ${n}화`);
    await expect(page.getByText("예시 원고·코멘트", { exact: true })).toHaveCount(0);
    await expect(story.getByRole("link", { name: "12화 검수하기" }))
      .toHaveAttribute("href", "/production/projects/sample-project/episodes/episode-12");
    if (n === 13) {
      await story.locator("summary").press("Enter");
      await expect(story.getByText(/미래의 자신이 편지를 보냈다는 가설/u)).toBeVisible();
      const checks = page.locator("#production-episode-qc");
      await page.getByTestId("episode-room-stages").locator("summary").press("Enter");
      const jump = page.locator('a[href="#production-episode-qc"]').first();
      await jump.press("Enter");
      await expect(checks).toBeFocused();
      await expect(checks.getByRole("link", { name: "원고 보기 · 최종 원고 고정" }))
        .toHaveAttribute("href", "/production/projects/sample-project/manuscripts?episode=episode-13");
      await expect(checks.getByRole("link", { name: "검수하기 · 통합 교정 승인" }))
        .toHaveAttribute("href", "/production/projects/sample-project/review?episode=episode-13");
      await page.goBack();
      await expect.poll(() => new URL(page.url()).hash).toBe("");
    } else {
      await expect(story.getByText("완료", { exact: true })).toHaveCount(3);
    }
    await measure(page, story, output, `episode-${n}-${width}`, "a, summary");
    await page.goBack();
    await expect(selected).toBeVisible({ timeout: 30000 });
  }
}

/** 합성 점검 링크의 상태만 읽고, 게시·업로드 없이 같은 회차로 돌아온다. */
export async function checkEpisodeReport({ page, open, measure, output, width }) {
  const query = new URLSearchParams({
    projectId: "sample-project", episodeId: "episode-13",
    qcPassed: "rights-preflight", qcSkipped: "stage-consensus-gate", qcBlocked: "story-lock",
  });
  const report = await open("/studio/publish?" + query.toString(), '[data-episode-review-handoff="sample"]');
  await expect(report).toContainText("13화 점검 기록");
  await expect(report).toContainText("연습용 점검 기록");
  await expect(report.getByRole("definition")).toHaveText(["1", "1", "1"]);
  await measure(page, report, output, `episode-return-${width}`, "a");
  await report.getByRole("link", { name: "13화로 돌아가기" }).press("Enter");
  await expect(page.locator('[data-sample-episode="episode-13"]')).toBeVisible({ timeout: 30000 });
}

/** 공개 작품과 구분한 예고편을 읽고 같은 팀의 열두 번째 화에서 검수를 연습한다. */
export async function checkNightMailReader({ page, open, measure, output, width }) {
  const story = await open("/discover", "details.night-mail");
  const handle = story.locator("summary");
  const panels = story.locator("figure");
  await expect(story.locator("img")).toHaveCount(0);
  await handle.press("Enter");
  await expect(panels).toHaveCount(3);
  await expect(panels.nth(1)).toContainText("보낸 사람도");
  const review = story.getByRole("link", { name: "12화 검수 연습하기" });
  await expect(review).toHaveAttribute("href", "/production/projects/sample-project/episodes/episode-12");
  await expect(story.locator("img")).toHaveCount(3);
  await measure(page, story, output, `night-mail-${width}`, "summary, a, button");
  await review.press("Escape");
  await expect(handle).toBeFocused();
  await expect(panels).toHaveCount(0);
  await handle.press("Enter");
  await review.press("Enter");
  await checkSampleTour(page, "밤의 우편배달부 · 12화");
  await page.goBack();
  await expect(page.locator("#discover-title")).toBeVisible({ timeout: 25000 });
}

/** 구역 하나의 그림·글자·단추 크기와 대비를 실제 화면에서 재고 사진을 남긴다. */
export async function measure(page, section, output, label, controls) {
  await expect(section).toBeVisible({ timeout: 25000 });
  await section.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const figures = section.locator("img:visible");
  for (const image of await figures.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((node) => node.complete && node.naturalWidth > 0)).toBe(true);
  }
  const report = await section.evaluate((root, selector) => {
    const px = document.createElement("canvas");
    px.width = px.height = 1;
    const ctx = px.getContext("2d", { willReadFrequently: true });
    const luminance = (color) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
      if (alpha !== 255) return null;
      const linear = (v) => v / 255 <= .04045 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4;
      return .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
    };
    // 고정 스크롤바 여백은 콘텐츠가 아니다. 실제로 가로 스크롤할 수 있는 거리만 측정한다.
    const viewport = document.documentElement.clientWidth;
    const actions = [...root.querySelectorAll(selector)].filter((element) => element.checkVisibility()).map((element) => {
      const rect = element.getBoundingClientRect();
      const css = getComputedStyle(element);
      const fg = luminance(css.color);
      const bg = css.backgroundImage === "none" ? luminance(css.backgroundColor) : null;
      const contrast = fg === null || bg === null || !element.textContent.trim()
        ? null : Number(((Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05)).toFixed(2));
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        edge: rect.left < -.5 || rect.right > viewport + .5,
        contrast,
      };
    });
    return { width: innerWidth, height: innerHeight, viewport, overflow: Math.max(0, document.documentElement.scrollWidth - viewport), actions };
  }, controls);
  await section.screenshot({ scale: "css", path: `${output}/folio-${label}.png`, animations: "disabled" });
  await writeFile(`${output}/folio-${label}.json`, JSON.stringify(report, null, 2));
  console.log(`UI ${label} ${JSON.stringify(report)}`);
  assert.equal(report.overflow, 0, label + " 가로 넘침");
  assert(report.actions.length > 0, label + " 주요 동작이 보이지 않음");
  for (const action of report.actions) {
    assert(!action.edge && action.width >= 44 && action.height >= 44, label + " 버튼 가장자리·크기");
    if (action.contrast !== null) assert(action.contrast >= 4.5, label + " 단색 버튼 대비 " + action.contrast);
  }
}
