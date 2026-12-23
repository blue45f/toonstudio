import { expect, type Locator, type Page } from "@playwright/test";

type Activate = (target: Locator) => Promise<void>;
type PoserTool = "포즈" | "관절" | "카메라";

/** 독립 포즈 화면이면 참, 원고 위에 뜬 창이면 거짓. */
export async function isPoserPage(poser: Locator): Promise<boolean> {
  return await poser.getAttribute("data-studio-mannequin-presentation") === "page";
}

/** 인형 설정을 펼친다. 독립 화면의 도구 줄은 켜진 도구를 다시 누르면 접히므로 꺼져 있을 때만 누른다. */
export async function openPoserTool(poser: Locator, tool: PoserTool, activate: Activate): Promise<void> {
  const label = tool === "카메라" && !await isPoserPage(poser) ? "카메라·캡처" : tool;
  const button = poser.locator('nav[aria-label="데생 인형 설정 탭"] button').filter({ hasText: new RegExp(`^${label}$`, "u") });
  await expect(button).toHaveCount(1);
  if (await button.getAttribute("aria-pressed") !== "true") await activate(button);
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/** 독립 화면의 도구 줄에서 더보기를 열고 넓은 도구를 고른다. */
export async function openPoserPageTool(poser: Locator, label: string, activate: Activate): Promise<void> {
  await activate(poser.locator('nav[aria-label="데생 인형 설정 탭"] .more-menu__trigger'));
  await activate(poser.page().locator(".more-menu__item").filter({ hasText: new RegExp(`^${label}$`, "u") }));
}

/** 독립 화면의 ⋯을 열고 포즈 파일 항목을 돌려준다. 폰에서는 메뉴가 아래에서 올라오는 시트다. */
export async function poserPageFileItem(page: Page, kind: "export" | "import", activate: Activate): Promise<Locator> {
  await activate(page.getByRole("button", { name: "포즈 더보기", exact: true }));
  const item = page.locator(".more-menu__item").filter({ hasText: kind === "export" ? /^포즈 파일 저장$/u : /^포즈 파일 열기$/u });
  await expect(item).toBeVisible({ timeout: 10_000 });
  return item;
}
