import { expect, type Locator, type Page } from "@playwright/test";

/** 포즈를 PNG 파일로 받도록 정한다. 사람이 누르는 순서(⋯ → 넣을 곳 → PNG 파일 → 닫기)를 그대로 밟는다. */
export async function choosePoseFileOutput(page: Page, activate: (target: Locator) => Promise<void>): Promise<void> {
  await activate(page.getByRole("button", { name: "포즈 더보기", exact: true }));
  await activate(page.locator(".more-menu__item").filter({ hasText: /^넣을 곳$/u }));
  const sheet = page.getByRole("dialog", { name: "넣을 곳", exact: true });
  const file = sheet.getByTestId("studio-poser-capture-mode-download");
  await activate(file);
  await expect(file).toHaveAttribute("aria-pressed", "true");
  await activate(sheet.getByRole("button", { name: "닫기", exact: true }));
  await expect(sheet).toBeHidden();
}
