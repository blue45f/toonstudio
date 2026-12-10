import { expect } from "@playwright/test";
import { selectBg3dUiTask } from "./studio-bg3d-editor-ui-journey.mjs";

async function readPreviewPixels(canvas) {
  return canvas.evaluate(async element => {
    const context = element.getContext("2d");
    if (!context) throw new Error("실제 출력 미리보기의 2D 픽셀을 읽지 못했어요.");
    const rgba = context.getImageData(0, 0, element.width, element.height).data;
    const colors = new Set(); let alphaPixels = 0;
    for (let offset = 0; offset < rgba.length; offset += 4) {
      if (rgba[offset + 3] === 0) continue;
      alphaPixels += 1;
      colors.add(`${rgba[offset]},${rgba[offset + 1]},${rgba[offset + 2]},${rgba[offset + 3]}`);
    }
    const digest = await crypto.subtle.digest("SHA-256", rgba);
    return { width: element.width, height: element.height, alphaPixels, distinctColors: colors.size,
      sha256: Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("") };
  });
}

/** 제품 패널을 조작하고 실제 촬영한 beauty·depth 픽셀과 출력 선택 보존을 확인한다. */
export async function exerciseBg3dOutputPreview(dialog, mobile, checkpoint) {
  await selectBg3dUiTask(dialog, "view");
  const suiteTab = dialog.locator("#bg3d-view-tab-prosuite").filter({ visible: true });
  await suiteTab.click();
  const suite = dialog.locator("#bg3d-view-section-prosuite");
  await suite.getByRole("tab", { name: /원고 출력/u }).click();
  const passes = suite.getByRole("region", { name: "프로덕션 PNG 패스", exact: true });
  await expect(passes).toBeVisible({ timeout: 60_000 });
  const beautyTrigger = passes.getByRole("button", { name: "원본 렌더 미리보기", exact: true });
  await expect(beautyTrigger).toBeVisible();
  const readSelected = () => passes.getByRole("checkbox").evaluateAll(inputs => inputs.map(input => input.checked));
  const selectedBefore = await readSelected();
  expect(selectedBefore.length).toBeGreaterThan(0);
  if (mobile) await beautyTrigger.tap();
  else {
    await dialog.page().mouse.move(0, 0);
    // 실제 Tab 이동으로 진입한다. GPU 촬영이 조상 inert를 켜서 초점을 빼앗으면 아래 검사가 실패한다.
    await beautyTrigger.press("Shift+Tab");
    await passes.getByRole("checkbox", { name: "원본 렌더", exact: true }).press("Tab");
    await expect(beautyTrigger).toBeFocused();
  }
  const preview = passes.getByRole("region", { name: "현재 장면 출력 미리보기", exact: true });
  const beautyCanvas = preview.getByRole("img", { name: "원본 렌더 현재 장면 미리보기", exact: true });
  await expect(beautyCanvas).toBeVisible({ timeout: 60_000 });
  let beauty;
  await expect.poll(async () => { beauty = await readPreviewPixels(beautyCanvas); return beauty.distinctColors; },
    { timeout: 20_000 }).toBeGreaterThan(1);
  if (!mobile) {
    await expect(beautyTrigger).toBeFocused();
    expect(await beautyTrigger.evaluate(element => element.closest("[inert]") === null)).toBe(true);
    await beautyTrigger.hover();
  }
  const depthTrigger = passes.getByRole("button", { name: "깊이 미리보기", exact: true });
  if (mobile) await depthTrigger.tap(); else await depthTrigger.hover();
  const depthCanvas = preview.getByRole("img", { name: "깊이 현재 장면 미리보기", exact: true });
  await expect(depthCanvas).toBeVisible({ timeout: 30_000 });
  let depth;
  await expect.poll(async () => { depth = await readPreviewPixels(depthCanvas); return depth.distinctColors; },
    { timeout: 20_000 }).toBeGreaterThan(1);
  expect(depth.sha256).not.toBe(beauty.sha256);
  expect(Math.max(beauty.width, beauty.height)).toBe(256);
  expect(depth.width).toBe(beauty.width); expect(depth.height).toBe(beauty.height);
  // 공통 화면 검사는 tooltip을 닫으려고 포인터를 치운다. hover 픽셀 확인 뒤 실제 버튼으로 고정한다.
  if (!mobile) await depthTrigger.click();
  const selectedAfter = await readSelected();
  expect(selectedAfter).toEqual(selectedBefore);
  await checkpoint("output-preview", 'section[aria-label="현재 장면 출력 미리보기"]');
  await preview.getByRole("button", { name: "출력 미리보기 닫기", exact: true }).click();
  await expect(preview).toHaveCount(0);
  return { interaction: mobile ? "touch" : "hover", keyboardFocusRetained: mobile ? null : true,
    auditInteraction: mobile ? "touch-pin" : "click-pin-after-hover",
    beauty, depth, selectedBefore, selectedAfter, closed: true };
}
