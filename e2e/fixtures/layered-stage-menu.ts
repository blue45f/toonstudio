import { expect, type Locator } from "@playwright/test";

/** 레이어 작화 머리의 "원고 더보기"를 열고 항목 위치를 돌려준다. */
export async function openArtworkMenu(workbench: Locator, name: string): Promise<Locator> {
  await workbench.getByRole("button", { name: "원고 더보기", exact: true }).click();
  const item = workbench.page().locator(".more-menu__item").filter({ hasText: new RegExp(`^${name}$`, "u") });
  await expect(item).toBeVisible();
  return item;
}

export async function chooseArtworkMenu(workbench: Locator, name: string): Promise<void> {
  const item = await openArtworkMenu(workbench, name);
  await item.click();
  await expect(item).toHaveCount(0);
}

/** PSD·PNG 저장과 원고 되살리기는 메뉴에서 펼치는 자리다. 이미 펼쳐져 있으면 그대로 쓴다. */
export async function openArtworkFiles(workbench: Locator): Promise<void> {
  const files = workbench.locator("[data-layered-files]");
  if (!await files.isVisible()) await chooseArtworkMenu(workbench, "내보내기·원고 되살리기");
  await expect(files.getByRole("button", { name: "레이어 PSD", exact: true })).toBeVisible();
}
