import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openFoldsAround } from "./fixtures/open-folds";
import { installGuestOfflineEnvironment, settleLayout } from "./helpers/studio-editor-a11y";

async function auditCardSurface(
  page: Page,
  card: Locator,
  selector: string,
  label: string,
  width: number,
  info: TestInfo,
): Promise<void> {
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeVisible();
  await settleLayout(page);

  for (const theme of ["dark", "light", "contrast"] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value === "light" ? "light" : "dark";
      document.documentElement.dataset.designTheme = value;
      document.documentElement.dataset.contrast = value === "contrast" ? "more" : "normal";
    }, theme);
    await settleLayout(page);

    const geometry = await card.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const visibleImages = [...document.querySelectorAll("img")].filter((img) => {
        const r = img.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(img).visibility !== "hidden";
      });
      const brokenImages = visibleImages
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute("src") ?? "(empty)");
      return {
        left: rect.left,
        right: rect.right,
        overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
        viewport: innerWidth,
        brokenImages,
      };
    });

    expect(geometry.left, `${label} (${theme}) left`).toBeGreaterThanOrEqual(0);
    expect(geometry.right, `${label} (${theme}) right`).toBeLessThanOrEqual(geometry.viewport + 1);
    expect(geometry.overflow, `${label} (${theme}) horizontal overflow`).toBeLessThanOrEqual(1);
    expect(geometry.brokenImages, `${label} (${theme}) broken images`).toEqual([]);

    // 테마를 바꾼 직후에는 색이 넘어가는 중이다. 전환이 끝난 실제 색으로 대비를 잰다.
    // 화면 밖에서 멈춘 전환은 끝나지 않으므로 넉넉한 상한을 둔다.
    await page.evaluate(() => Promise.race([
      Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished.catch(() => undefined))),
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ]));
    const audit = await new AxeBuilder({ page })
      .include(selector)
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const blocking = audit.violations.filter(
      (violation) => violation.impact === "serious" || violation.impact === "critical",
    );
    expect(
      blocking,
      `${label} (${theme}) serious/critical axe violations: ${JSON.stringify(
        blocking.map((v) => ({ id: v.id, help: v.help, nodes: v.nodes.map((n) => n.html) })),
      )}`,
    ).toEqual([]);
  }

  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
    document.documentElement.dataset.designTheme = "dark";
    document.documentElement.dataset.contrast = "normal";
  });
  await settleLayout(page);
  await page.screenshot({ path: info.outputPath(`${label}-${width}.png`) });
}

for (const [width, height] of [
  [1440, 900],
  [375, 812],
] as const) {
  test(`${width}×${height} 뷰포트에서 4대 창작 파이프라인 표면이 오버플로·접근성 위반 없이 동작한다`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    await installGuestOfflineEnvironment(page, { dismissStartDock: true });

    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    // 1. 스토리 도구: 5종 포맷 컴파일러 · 인물 고정 · 컷 리롤
    await page.goto("/studio/story-tools", { waitUntil: "domcontentloaded" });
    const storySelector = '[data-testid="episode-format-compiler-card"]';
    const storyCard = page.locator(storySelector);
    await openFoldsAround(storyCard);
    if (!(await storyCard.evaluate((el) => el.hasAttribute("open")))) {
      await storyCard.locator(":scope > summary").click();
    }
    await expect(page.getByTestId("reroll-panel-btn-1")).toBeVisible();
    await page.getByTestId("reroll-panel-btn-1").click();
    await auditCardSurface(page, storyCard, storySelector, "story-format-compiler", width, info);

    // 2. 생성 실험실 이미지: 무드보드 참조 강도 스티어링 · 출처 영수증
    await page.goto("/studio/generate?view=images", { waitUntil: "domcontentloaded" });
    const conceptSelector = '[data-testid="creative-concept-board-section"]';
    const conceptCard = page.locator(conceptSelector);
    await openFoldsAround(conceptCard);
    if (!(await conceptCard.evaluate((el) => el.hasAttribute("open")))) {
      await conceptCard.locator(":scope > summary").click();
    }
    await expect(page.getByTestId("apply-concept-board-prompt-btn")).toBeVisible();
    await page.getByTestId("apply-concept-board-prompt-btn").click();
    await auditCardSurface(page, conceptCard, conceptSelector, "concept-board-steering", width, info);

    // 3. 생성 실험실 미디어: 4레이어 모션 디렉터 · 카메라 궤적
    await page.goto("/studio/generate?view=media", { waitUntil: "domcontentloaded" });
    const motionSelector = '[data-testid="motion-director-assistant-card"]';
    const motionCard = page.locator(motionSelector);
    await openFoldsAround(motionCard);
    if (!(await motionCard.evaluate((el) => el.hasAttribute("open")))) {
      await motionCard.locator(":scope > summary").click();
    }
    await expect(page.getByTestId("apply-motion-director-prompt-btn")).toBeVisible();
    await page.getByTestId("apply-motion-director-prompt-btn").click();
    await auditCardSurface(page, motionCard, motionSelector, "motion-director", width, info);

    // 4. 프로덕션 출고 프리플라이트: 멀티 폭 세로 스트립 스티처 · C2PA 출처 점검
    await page.goto("/production/projects/sample-project/overview", {
      waitUntil: "domcontentloaded",
    });
    const preflightDisclosure = page.getByTestId("studio-publishing-preflight-disclosure");
    // 납품 점검은 화면 아래 "제작 도구"를 펼친 뒤에 불러온다.
    await page.getByTestId("production-tools").locator(":scope > summary").click();
    await openFoldsAround(preflightDisclosure);
    await preflightDisclosure.locator(":scope > summary").click();
    const stitchSelector = '[data-testid="ppf-strip-stitch-provenance-card"]';
    const stitchCard = page.locator(stitchSelector);
    await stitchCard.waitFor({ state: "visible", timeout: 60_000 });
    await page.getByTestId("ppf-stitch-preset-kr-mobile-690").click();
    await auditCardSurface(page, stitchCard, stitchSelector, "strip-stitch-provenance", width, info);

    expect(pageErrors).toEqual([]);
  });
}
