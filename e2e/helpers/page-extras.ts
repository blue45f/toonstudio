import { expect, type Locator, type Page } from "@playwright/test";

const NAMES = {
  ko: { open: "소개·소리·숫자", close: "소개·소리·숫자 닫기" },
  en: { open: "Intro, sound, and numbers", close: "Close intro, sound, and numbers" },
} as const;

/**
 * 소개·소리·숫자를 키보드로 연다. 더보기가 있는 머리에서는 그 메뉴의 맨 끝 항목이고, 없으면 그림 귀퉁이 단추다.
 * 판을 접는 단추를 돌려준다(더보기로 열었으면 초점이 이미 여기에 있다).
 */
export async function openPageExtras(page: Page, language: keyof typeof NAMES = "ko"): Promise<Locator> {
  const name = NAMES[language];
  const main = page.getByRole("main");
  const corner = main.getByRole("button", { name: name.open, exact: true });
  const more = main.locator("header .more-menu__trigger:not([data-named], .workspace-more-trigger)").first();
  await expect(corner.or(more).first()).toBeVisible();
  if (!(await more.isVisible())) {
    await corner.press("Enter");
    await expect(corner).toHaveAttribute("aria-expanded", "true");
    return corner;
  }
  await more.press("Enter");
  // 보조 내용은 늦게 들어온다. 메뉴가 열린 채로 항목이 생기기를 기다린다.
  await page.locator(".more-menu__item").filter({ hasText: name.open }).press("Enter");
  const close = main.getByRole("button", { name: name.close, exact: true });
  await expect(close).toBeFocused();
  return close;
}
