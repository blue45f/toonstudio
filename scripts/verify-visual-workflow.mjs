import { openFlow, verifyWorkflowImageFailure } from './lib/workflow-image-failure-browser.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { installBetaEventDismissal } from './lib/public-page-event-gate.mjs';

const base = process.env.WORKFLOW_VERIFY_ORIGIN || 'http://127.0.0.1:5310';
assert(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), '시각 조작 검증은 로컬 후보에서만 실행합니다.');
const output = process.env.WORKFLOW_VERIFY_OUTPUT || '.qa/visual-workflow';
// 소개 화면의 여섯 컷 만화. 컷 하나가 그 장면을 만드는 도구로 가는 링크다.
const introduction = `${base}/about/studio`;
const stages = ['plan', 'storyboard', 'create', 'review', 'publish', 'collaborate'];
const routes = ['/story-lab', '/create?intent=my-story', '/studio', '/production/projects/sample-project/review', '/studio/publish', '/production'];
await mkdir(output, { recursive: true });
const results = [];
let imageFailure;
const browser = await chromium.launch();
try {
  for (const width of [1440, 820, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await context.addInitScript(() => {
      localStorage.setItem('toonstudio-lang', JSON.stringify({ state: { lang: 'ko' }, version: 0 }));
      localStorage.setItem('toonstudio-theme', JSON.stringify({ state: { preference: 'starlight', studioPreference: 'starlight' }, version: 0 }));
    });
    const page = await context.newPage();
    await installBetaEventDismissal(page);
    const errors = []; page.on('pageerror', (error) => errors.push(error.message));
    await openFlow(page, introduction);
    const section = page.locator('#creator-flow');
    await expect(section).toBeVisible({ timeout: 60000 });
    const cards = section.locator('li[data-step]');
    await expect(cards).toHaveCount(6);
    for (let index = 0; index < 6; index += 1) {
      const card = cards.nth(index), art = card.locator('.studio-strip__art'), link = card.locator('a.studio-strip__link');
      await expect(card).toHaveAttribute('data-step', stages[index]);
      await art.scrollIntoViewIfNeeded();
      await expect(art.locator('svg, img').first()).toBeVisible();
      await expect.poll(() => art.locator('img').evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0))).toBe(true);
      const picture = await art.boundingBox(); assert(picture && picture.height >= 90, '컷 그림이 읽을 수 있는 크기여야 합니다.');
      await expect(link).toHaveAttribute('href', routes[index]);
      await expect(link).toHaveAccessibleName(/\S/u);
      await expect(link).toHaveAccessibleDescription(/\S{2,}/u);
      await link.click({ trial: true });
      const size = await link.boundingBox(); assert(size && size.height >= 44, '작업 이동 터치 영역은 44px 이상이어야 합니다.');
      await link.focus(); await expect(link).toBeFocused();
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.deepEqual(errors, []);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    const sectionBounds = await section.boundingBox();
    await page.screenshot({ path: `${output}/workflow-${width}.png`, fullPage: true, animations: 'disabled' });
    const destinationsVisited = [];
    for (let index = 0; index < routes.length; index += 1) {
      if (index > 0) await openFlow(page, introduction);
      const action = page.locator('#creator-flow li[data-step]').nth(index).locator('a.studio-strip__link');
      await action.click();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 30000 }).toBe(new URL(routes[index], base).pathname);
      await expect(page.locator('#main-content')).toBeVisible();
      destinationsVisited.push(routes[index]);
    }
    assert.deepEqual(errors, []);
    results.push({ width, sectionBounds, stages: 6, imageReady: true, keyboardAndTouch: true, firstActionNavigates: true, destinationsVisited, errors });
    await context.close();
  }
  imageFailure = await verifyWorkflowImageFailure(browser, introduction, output);
} finally { await browser.close(); }
await writeFile(`${output}/report.json`, JSON.stringify({ base, authenticatedWorkflowsVerified: false, imageFailure, results }, null, 2));
console.log(JSON.stringify(results, null, 2));
