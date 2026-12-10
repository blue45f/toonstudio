import { createHash, randomUUID } from "node:crypto";
import { buffer } from "node:stream/consumers";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { openStudioAllTools, openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";
import { openStudioMainMenu, selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { attachBg3dEditorUiDiagnostics, prepareBg3dEditorUiEnvironment } from "./helpers/studio-bg3d-editor-ui-environment.mjs";
import { addBg3dUiPrimitive, openBg3dUiCamera } from "./helpers/studio-bg3d-editor-ui-journey.mjs";

type Layer = {
  readonly id: string;
  readonly src?: string;
  readonly groupId?: string;
  readonly bg3dLtBundleId?: string;
  readonly bg3dLtRole?: string;
  readonly bg3dLtRenderMode?: string;
  readonly bg3dScene?: { readonly nodes: readonly { readonly kind: string; readonly name: string }[] };
};

async function openBackgroundEditor(page: Page): Promise<Locator> {
  const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
  const rail = page.locator('[data-studio-rail-tool-id="bg3d"]').filter({ visible: true }).first();
  if (await rail.isVisible()) await rail.click();
  else {
    const catalog = await openStudioAllTools(page);
    await catalog.locator('[data-studio-catalog-tool-id="bg3d"]').click();
  }
  await openStudioBg3dProfessionalMode(dialog, 120_000);
  return dialog;
}

async function exportLayers(page: Page): Promise<readonly Layer[]> {
  const menu = await openStudioMainMenu(page, "file");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    menu.locator('[data-studio-menu-item-id="export-json"]').press("Enter"),
  ]);
  const stream = await download.createReadStream();
  if (!stream) throw new Error("원고 백업 파일을 읽지 못했어요.");
  const manuscript = JSON.parse((await buffer(stream)).toString("utf8")) as {
    readonly payload: { readonly data: { readonly pagesList: readonly { readonly elements: readonly Layer[] }[] } };
  };
  return manuscript.payload.data.pagesList.flatMap(({ elements }) => elements);
}

function snapshotBundle(layers: readonly Layer[]) {
  const passes = layers.filter(layer => layer.bg3dLtBundleId);
  expect(passes).toHaveLength(6);
  expect(passes.map(layer => layer.bg3dLtRole).sort()).toEqual(["color", "depth", "main-line", "shadow", "texture-line", "tone"]);
  expect(new Set(passes.map(layer => layer.bg3dLtBundleId)).size).toBe(1);
  const anchor = passes.find(layer => layer.bg3dScene);
  if (!anchor?.bg3dScene) throw new Error("여섯 출력 레이어에 연결된 3D 원본이 없어요.");
  expect(anchor.bg3dScene.nodes.some(node => node.kind === "primitive")).toBe(true);
  return {
    anchorId: anchor.id,
    scene: anchor.bg3dScene,
    passes: passes.map(({ src, ...layer }) => {
      if (!src?.startsWith("data:image/png;base64,")) throw new Error(`출력 레이어 ${layer.id}에 PNG 데이터가 없어요.`);
      return { ...layer, pngSha256: createHash("sha256").update(src).digest("hex") };
    }),
  };
}

for (const device of [
  { name: "데스크톱", width: 1440, height: 900, mobile: false },
  { name: "모바일", width: 375, height: 812, mobile: true },
]) {
  test.describe(device.name, () => {
    test.use({
      viewport: { width: device.width, height: device.height }, deviceScaleFactor: 1,
      isMobile: device.mobile, hasTouch: device.mobile, locale: "ko-KR", serviceWorkers: "block",
    });
    test("새 원고에 배경 6패스를 삽입하고 기기 저장 후 새 페이지에서 원본을 다시 연다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(300_000);
      if (!baseURL) throw new Error("로컬 원고 서버 주소가 없어요.");
      const origin = new URL(baseURL).origin;
      expect(["127.0.0.1", "localhost"]).toContain(new URL(origin).hostname);
      const route = `/studio/draft/bg3d-persistence-${randomUUID()}?workspace=draw`;
      const ready = '[data-studio-canvas-input-state="ready"]';
      const diagnostics = [];
      const prepare = async (current: Page) => {
        const record = attachBg3dEditorUiDiagnostics(current);
        diagnostics.push(record);
        await prepareBg3dEditorUiEnvironment(current, origin, record);
        await current.goto(route, { waitUntil: "domcontentloaded" });
        await current.locator(ready).filter({ visible: true }).first().waitFor({ timeout: 120_000 });
      };

      await test.step("실제 원고에서 WebGL2 배경 편집 열기", async () => {
        await prepare(page);
        expect((await exportLayers(page)).filter(layer => layer.bg3dLtBundleId)).toHaveLength(0);
      });
      const dialog = await openBackgroundEditor(page);
      await openBg3dUiCamera(dialog);
      const webgl = dialog.getByTestId("studio-bg3d-engine-preference-webgl2");
      if (await webgl.getAttribute("aria-pressed") !== "true") await webgl.click();
      await expect(dialog.getByTestId("studio-bg3d-engine-active-backend")).toHaveText(/WebGL2 사용 중/u, { timeout: 90_000 });
      const primitiveId = await addBg3dUiPrimitive(dialog);
      expect(primitiveId).toBeTruthy();

      await test.step("6패스 설정을 적용하고 실제 원고에 추가", async () => {
        await openBg3dUiCamera(dialog);
        const launcher = dialog.getByTestId("bg3d-advanced-workbench-launcher-toggle");
        await launcher.click();
        const examples = dialog.getByTestId("spatial-modeler-example-tools");
        await examples.locator(":scope > summary").click({ timeout: 60_000 });
        const sixPass = dialog.getByTestId("sketchup-lt-apply-btn");
        await expect(sixPass).toBeVisible();
        await expect(sixPass).toBeEnabled();
        await sixPass.click({ timeout: 30_000 });
        await expect(sixPass).toHaveAttribute("aria-pressed", "true");
        await launcher.click();
        const insert = dialog.getByRole("button", { name: /^(컬러|톤) 배경 추가$/u });
        await expect(insert).toBeEnabled();
        await insert.click();
        try {
          await expect(dialog).toBeHidden({ timeout: 90_000 });
        } catch (error) {
          const alert = await dialog.getByRole("alert").allTextContents();
          throw new Error(`원고에 3D 배경을 추가하지 못했어요. ${alert.join(" ")}`, { cause: error });
        }
      });

      const saved = snapshotBundle(await exportLayers(page));
      await test.step("기기 저장 후 새 페이지에서 여섯 레이어와 3D 원본 복원", async () => {
        await page.keyboard.press("ControlOrMeta+s");
        await page.locator('[data-studio-save-dot-state="saved"]').first().waitFor({ state: "attached", timeout: 60_000 });
        await page.close();
        const reopened = await context.newPage();
        await prepare(reopened);
        expect(snapshotBundle(await exportLayers(reopened))).toEqual(saved);
        await selectStudioLayerThroughNavigator(reopened, saved.anchorId);
        const editor = await openBackgroundEditor(reopened);
        await expect(editor.getByRole("button", { name: "3D 배경 업데이트", exact: true })).toBeVisible({ timeout: 60_000 });
        await expect(editor.getByTestId("studio-bg3d-viewport").locator(`[data-studio-bg3d-node-id="${primitiveId}"]`).first())
          .toBeAttached({ timeout: 60_000 });
        await reopened.screenshot({ path: info.outputPath("reopened.png") });
      });
      expect(diagnostics.flatMap(record => record.pageErrors)).toEqual([]);
      await info.attach("manuscript-persistence", { body: JSON.stringify({ route, device, saved, diagnostics }, null, 2), contentType: "application/json" });
    });
  });
}
