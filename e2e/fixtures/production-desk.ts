import { expect, type Locator, type Page } from "@playwright/test";

const exact = (label: string) => new RegExp(`^${label}$`, "u");

/** 제작 화면의 한 줄을 눌러 판을 연다. 처음 다섯 줄 뒤의 줄은 "더 보기"를 펴야 보인다. */
export async function openDeskRow(page: Page, label: string, title = label): Promise<Locator> {
  const desk = page.locator("[data-production-desk]");
  await expect(desk).toBeVisible({ timeout: 120_000 });
  const row = desk.getByRole("listitem").getByRole("button").filter({ hasText: new RegExp(`^${label}`, "u") });
  if (!await row.count()) await desk.getByRole("button", { name: "더 보기", exact: true }).click();
  await row.click();
  return deskPanel(page, title);
}

/** 줄로 놓이지 않은 판은 "도구" 메뉴에서 연다. */
export async function openDeskTool(page: Page, label: string, title = label): Promise<Locator> {
  const desk = page.locator("[data-production-desk]");
  await expect(desk).toBeVisible({ timeout: 120_000 });
  await desk.getByRole("button", { name: "도구", exact: true }).click();
  await page.locator(".more-menu__item").filter({ hasText: exact(label) }).click();
  return deskPanel(page, title);
}

async function deskPanel(page: Page, title: string): Promise<Locator> {
  const panel = page.getByRole("dialog", { name: title, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

export async function closeDeskPanel(page: Page, panel: Locator): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
}
