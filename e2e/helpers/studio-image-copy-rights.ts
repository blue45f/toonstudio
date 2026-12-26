import { expect, type Locator } from "@playwright/test";

/** 이 검사에서 직접 그린 래스터의 편집용 사본만 허용한다. */
export async function confirmFixtureEditingRights(section: Locator): Promise<void> {
  const permission = section.getByRole("checkbox", { name: /편집용으로 저장할 권한/u });
  await expect(permission).toBeVisible();
  await expect(section.getByRole("button", { name: "모든 이미지 레이어 PNG ZIP", exact: true })).toBeDisabled();
  if (await section.page().evaluate(() => navigator.maxTouchPoints > 0)) await permission.tap();
  else await permission.check();
  await expect(permission).toBeChecked();
}
