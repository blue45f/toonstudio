import { expect, type Locator } from "@playwright/test";

/** 대상이 접힌 줄 안에 있으면 바깥 접기부터 차례로 제목 줄을 눌러 편다. */
export async function openFoldsAround(target: Locator): Promise<void> {
  await expect(target).toBeAttached({ timeout: 60_000 });
  const closed = target.locator("xpath=ancestor::details[not(@open)]");
  for (let count = await closed.count(); count > 0; count = await closed.count()) {
    // 문서 순서의 첫 접기가 가장 바깥이다.
    await closed.first().locator(":scope > summary").click();
    await expect(closed).toHaveCount(count - 1);
  }
  await expect(target).toBeVisible();
}
