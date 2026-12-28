import { createHash, randomUUID } from "node:crypto";
import { buffer } from "node:stream/consumers";

import { expect, test, type Download, type Locator, type Page } from "@playwright/test";
import { parseStudioBg3dSixPassArtifactSourceUri } from "@toonstudio/contracts/studio-bg3d-six-pass-reference";
import { unzipSync } from "fflate";

import { openStudioAllTools, openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";
import { openStudioMainMenu, selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { attachBg3dEditorUiDiagnostics, prepareBg3dEditorUiEnvironment } from "./helpers/studio-bg3d-editor-ui-environment.mjs";
import { addBg3dUiPrimitive, openBg3dUiCamera, selectBg3dUiTask } from "./helpers/studio-bg3d-editor-ui-journey.mjs";
import { waitForStudioCanvasTools } from "./helpers/studio-canvas-entry";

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
  await openBg3dUiCamera(dialog);
  const webgl = dialog.getByTestId("studio-bg3d-engine-preference-webgl2");
  if (await webgl.getAttribute("aria-pressed") !== "true") await webgl.click();
  await expect(dialog.getByTestId("studio-bg3d-engine-active-backend")).toHaveText(/WebGL2 사용 중/u, { timeout: 90_000 });
  return dialog;
}

async function readBackup(page: Page, kind: "json" | "archive"): Promise<Download> {
  const menu = await openStudioMainMenu(page, "file");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    menu.locator(`[data-studio-menu-item-id="export-${kind}"]`).press("Enter"),
  ]);
  return download;
}

async function readDownload(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream();
  if (!stream) throw new Error("원고 백업 파일을 읽지 못했어요.");
  return buffer(stream);
}

async function exportLayers(page: Page): Promise<readonly Layer[]> {
  const manuscript = JSON.parse((await readDownload(await readBackup(page, "json"))).toString("utf8")) as {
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
    passes: passes.map(layer => {
      const pngSha256 = layer.bg3dLtRole === "main-line"
        ? /^studio-opfs-cas:(sha256:[a-f0-9]{64})$/u.exec(layer.src ?? "")?.[1]
        : parseStudioBg3dSixPassArtifactSourceUri(layer.src);
      if (!pngSha256) throw new Error(`${layer.bg3dLtRole} 레이어에 검증할 PNG 보관 주소가 없어요.`);
      return { ...layer, pngSha256 };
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
      test.setTimeout(540_000);
      if (!baseURL) throw new Error("로컬 원고 서버 주소가 없어요.");
      const origin = new URL(baseURL).origin;
      expect(["127.0.0.1", "localhost"]).toContain(new URL(origin).hostname);
      const route = `/studio/draft/bg3d-persistence-${randomUUID()}?workspace=draw`;
      const ready = '[data-studio-canvas-input-state="ready"]';
      const diagnostics: ReturnType<typeof attachBg3dEditorUiDiagnostics>[] = [];
      const prepare = async (current: Page, manuscriptPath = route) => {
        const record = attachBg3dEditorUiDiagnostics(current);
        diagnostics.push(record);
        await prepareBg3dEditorUiEnvironment(current, origin, record, { localDraftOnly: true });
        await current.goto(manuscriptPath, { waitUntil: "domcontentloaded" });
        await waitForStudioCanvasTools(current, current.locator(ready).filter({ visible: true }).first(), 120_000);
      };

      await test.step("실제 원고에서 WebGL2 배경 편집 열기", async () => {
        await prepare(page);
        expect((await exportLayers(page)).filter(layer => layer.bg3dLtBundleId)).toHaveLength(0);
      });
      const dialog = await openBackgroundEditor(page);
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
      const manuscriptUrl = page.url();
      await test.step("기기 저장 후 새 페이지에서 여섯 레이어와 3D 원본 복원", async () => {
        await page.keyboard.press("ControlOrMeta+s");
        await page.locator('[data-studio-save-dot-state="saved"]').first().waitFor({ state: "attached", timeout: 60_000 });
        await page.close();
        const reopened = await context.newPage();
        await prepare(reopened, manuscriptUrl);
        expect(snapshotBundle(await exportLayers(reopened))).toEqual(saved);
        const files = unzipSync(await readDownload(await readBackup(reopened, "archive")));
        const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");
        const archivedPngHashes = new Set(Object.values(files)
          .filter(bytes => Buffer.from(bytes.subarray(0, pngSignature.length)).equals(pngSignature))
          .map(bytes => `sha256:${createHash("sha256").update(bytes).digest("hex")}`));
        for (const pass of saved.passes) expect(archivedPngHashes.has(pass.pngSha256), pass.bg3dLtRole).toBe(true);
        await selectStudioLayerThroughNavigator(reopened, saved.anchorId);
        const sheet = reopened.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
        if (await sheet.isVisible()) {
          await sheet.locator('[data-inspector-control-id="panel.chrome.close"]').click();
          await expect(sheet).toBeHidden();
        }
        const editor = await openBackgroundEditor(reopened);
        await expect(editor.getByRole("button", { name: "3D 배경 업데이트", exact: true })).toBeVisible({ timeout: 60_000 });
        await selectBg3dUiTask(editor, "layers");
        await expect(editor.locator(`[data-studio-bg3d-node-id="${primitiveId}"]`).filter({ visible: true }).first())
          .toBeVisible({ timeout: 30_000 });
        await expect(editor.getByTestId("studio-bg3d-viewport").locator("canvas").first()).toBeVisible();
        await reopened.screenshot({ path: info.outputPath("reopened.png") });
      });
      await info.attach("manuscript-persistence", { body: JSON.stringify({ route, device, saved, diagnostics }, null, 2), contentType: "application/json" });
      expect(diagnostics.flatMap(record => record.pageErrors)).toEqual([]);
      expect(diagnostics.flatMap(record => record.consoleErrors)).toEqual([]);
      expect(diagnostics.flatMap(record => record.httpErrors)).toEqual([]);
      expect(diagnostics.flatMap(record => record.failedRequests)).toEqual([]);
    });
  });
}
