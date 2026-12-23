import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { installBetaEventDismissal } from './public-page-event-gate.mjs';

/** 여섯 컷 만화는 소개 화면의 "연습·도움" 접기 안에 있다. */
export async function openFlow(page, introduction) {
  await page.goto(introduction, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const fold = page.locator('details.stage-cut-more');
  await expect(fold).toBeVisible({ timeout: 60000 });
  if (await fold.getAttribute('open') === null) await fold.locator(':scope > summary').click();
  await expect(page.locator('#creator-flow')).toBeVisible();
}

/** 그림 파일을 하나도 받지 못해도 컷 그림과 작업 이동은 유지한다. */
export async function verifyWorkflowImageFailure(browser, introduction, output) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  try {
    await context.addInitScript(() => localStorage.setItem('toonstudio-lang', JSON.stringify({ state: { lang: 'ko' }, version: 0 })));
    await context.route((url) => /\.(?:webp|png|jpe?g|avif)$/u.test(url.pathname), (route) => route.abort('failed'));
    const page = await context.newPage();
    await installBetaEventDismissal(page);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openFlow(page, introduction);
    const card = page.locator('#creator-flow li[data-step="plan"]');
    await card.scrollIntoViewIfNeeded();
    const art = card.locator('.studio-strip__art');
    await expect(art.locator('svg')).toBeVisible();
    await expect(art.locator('img')).toHaveCount(0);
    const bounds = await art.boundingBox();
    assert(bounds && bounds.height >= 90, '이미지 실패가 카드의 예약 크기를 없애면 안 됩니다.');
    await page.screenshot({ path: `${output}/workflow-image-unavailable-mobile.png`, animations: 'disabled' });
    const action = card.locator('a.studio-strip__link');
    await action.focus();
    await expect(action).toBeFocused();
    await action.press('Enter');
    await expect(page).toHaveURL(/\/story-lab$/u);
    await expect(page.locator('#main-content')).toBeVisible();
    assert.deepEqual(errors, []);
    return { width: 390, imagesBlocked: true, drawnPanelVisible: true, keyboardNavigation: true, errors };
  } finally { await context.close(); }
}
