import { expect, type Page } from "@playwright/test";

import { PROMO_STEP_ANCHOR, type PromoStepId } from "../../apps/web/src/domains/creator/promo/promo-steps";

/** 실제 단계 링크를 눌러 접힌 편집 영역을 열고 보이는지 확인한다. */
export async function openPromoSteps(page: Page, ...steps: PromoStepId[]): Promise<void> {
  for (const step of steps) {
    const anchor = PROMO_STEP_ANCHOR[step];
    await page.locator(`.promo-steps a[href="#${anchor}"]`).click();
    await expect(page.locator(`#${anchor}`)).toBeVisible();
  }
}
