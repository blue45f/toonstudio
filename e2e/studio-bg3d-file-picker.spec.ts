import { expect, test, type Locator, type Page } from "@playwright/test";

import { attachBg3dEditorUiDiagnostics, prepareBg3dEditorUiEnvironment } from "./helpers/studio-bg3d-editor-ui-environment.mjs";
import { openBg3dUiEditor, selectBg3dUiTask } from "./helpers/studio-bg3d-editor-ui-journey.mjs";

/** 이름이나 ID가 같아도 클릭 도중 교체된 입력은 원래 검증한 대상이 아니다. */
async function opensOriginalInput(page: Page, button: Locator, input: Locator): Promise<boolean> {
  await expect(input).toHaveAttribute("type", "file");
  const original = await input.evaluateHandle(element => element);
  try {
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser", { timeout: 15_000 }),
      button.click({ timeout: 15_000 }),
    ]);
    const same = await chooser.element().evaluate(
      (element, expected) => element.isConnected && element === expected,
      original,
    );
    await chooser.setFiles([]);
    return same;
  } finally {
    await original.dispose();
  }
}

test.describe("3D 모델 선택기 연결 검사", () => {
  test("두 버튼이 공유하는 입력은 각각 같은 파일 선택기를 연다", async ({ page }) => {
    await page.setContent(`
      <input id="model" type="file" hidden multiple>
      <button onclick="document.querySelector('#model').click()">배경</button>
      <button onclick="document.querySelector('#model').click()">소품</button>
    `);
    for (const name of ["배경", "소품"]) {
      expect(await opensOriginalInput(page, page.getByRole("button", { name }), page.locator("#model"))).toBe(true);
    }
  });

  test("연결 속성과 다른 입력을 열면 거절한다", async ({ page }) => {
    await page.setContent(`
      <input id="model" type="file" hidden><input id="other" type="file" hidden>
      <button aria-controls="model" onclick="document.querySelector('#other').click()">모델</button>
    `);
    expect(await opensOriginalInput(page, page.getByRole("button"), page.locator("#model"))).toBe(false);
  });

  test("같은 ID로 교체한 입력을 열면 거절한다", async ({ page }) => {
    await page.setContent(`
      <input id="model" type="file" hidden>
      <button onclick="const before=document.querySelector('#model'); const next=before.cloneNode();
        before.replaceWith(next); next.click()">모델</button>
    `);
    expect(await opensOriginalInput(page, page.getByRole("button"), page.locator("#model"))).toBe(false);
  });
});

test.use({ locale: "ko-KR", serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

test("정밀 편집의 모델 가져오기 버튼이 모델과 연결 파일을 받는 입력을 연다", async ({ page, baseURL }) => {
  test.setTimeout(300_000);
  if (!baseURL || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(baseURL).hostname)) {
    throw new Error("로컬 편집기에서만 검사할 수 있어요.");
  }
  const diagnostics = attachBg3dEditorUiDiagnostics(page);
  await prepareBg3dEditorUiEnvironment(page, new URL(baseURL).origin, diagnostics);
  const dialog = await openBg3dUiEditor(page, new URL(baseURL));
  await selectBg3dUiTask(dialog, "models");
  const library = dialog.locator('section[aria-labelledby="bg3d-asset-library-title"][aria-busy="false"]');
  await expect(library).toBeVisible({ timeout: 90_000 });
  const input = library.getByLabel("3D 모델 및 연결 파일 선택", { exact: true });
  const button = library.getByRole("button", { name: "3D 모델 및 연결 파일 가져오기", exact: true });
  await expect(input).toHaveJSProperty("multiple", true);
  await expect(button).toBeEnabled();
  expect(await opensOriginalInput(page, button, input)).toBe(true);
});
