import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { decodePng } from "image-js";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { createStudioStageJourney, PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion } from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

const digest = "567fc5ae83dc08aaa7ccfec124db03289fe785f4fe819f59f7db5e2888a96cc2";

function verifyWheel({ scene }: Awaited<ReturnType<typeof readStage>>) {
  const models = scene.nodes.filter(node => node.kind === "model");
  expect(models).toHaveLength(1);
  expect(scene.attachments).toHaveLength(1);
  expect(models[0].transform.position[1]).toBeCloseTo(0, 5);
  const attachment = scene.attachments.find(item => item.id === models[0].attachmentId);
  expect(attachment).toMatchObject({
    hash: "sha256:" + digest, source: "bundled", byteSize: 4055152,
    rights: { status: "licensed", commercialUse: true, licenseName: "CC BY 4.0", attributionRequired: true },
  });
  expect(attachment?.rights.attribution).toContain("blue45f");
  expect(attachment?.rights.attribution).toContain("VARCO 3D");
}

function verifyPng(file: Buffer) {
  const description = file.indexOf("tEXtDescription\0", 0, "ascii");
  expect(description).toBeGreaterThan(0);
  const length = file.readUInt32BE(description - 4);
  const credit = file.toString("ascii", description + 16, description + 4 + length);
  expect(credit).toContain('3D model "Mini Electric Pottery Wheel" by blue45f (VARCO 3D)');
  expect(credit).toContain("https://3d.varco.ai/myAssets/1a1f3adf-5c56-4102-a36b-8186aef17a3d");
  expect(credit).toContain("CC BY 4.0 | https://creativecommons.org/licenses/by/4.0/");
  expect(credit).toContain("Modified housing");
  const image = decodePng(file);
  expect(image.channels).toBe(4);
  expect(Math.min(image.width, image.height)).toBeGreaterThan(100);
  let transparent = 0;
  let visible = 0;
  const colors = new Set<number>();
  for (let i = 0; i < image.size; i += 7) {
    const alpha = image.getValueByIndex(i, 3);
    if (alpha === 0) transparent++;
    if (alpha <= 127) continue;
    visible++;
    const r = image.getValueByIndex(i, 0);
    const g = image.getValueByIndex(i, 1);
    const b = image.getValueByIndex(i, 2);
    colors.add((r << 16) | (g << 8) | b);
  }
  expect(visible).toBeGreaterThan(image.size / 7000);
  expect(transparent).toBeGreaterThan(image.size / 7000);
  expect(colors.size).toBeGreaterThan(32);
  return { width: image.width, height: image.height, credit, visible, transparent, stride: 7, colors: colors.size,
    sha256: createHash("sha256").update(file).digest("hex") };
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 도예 물레", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce", acceptDownloads: true });

    test("한 대를 놓고 원고를 다시 열어 출처와 실제 PNG를 확인한다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(480_000);
      const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const save = (name: string, data: unknown) => writeFile(info.outputPath(name + ".json"), JSON.stringify(data, null, 2));
      const open = async (current: Page) => {
        await openTool(current, "bg3d");
        const dialog = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        return { dialog, assistant };
      };
      const expand = async (assistant: Locator) => {
        const toggle = assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true });
        if (await toggle.isVisible()) await activate(toggle);
      };
      const checkSelection = async (assistant: Locator, focus: boolean) => {
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        await expand(assistant);
        const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
        const option = picker.locator("option:enabled");
        await expect(option).toHaveCount(1, { timeout: PREPARE });
        const id = await option.getAttribute("value");
        if (!id) throw new Error("배치한 물레의 식별자가 없어요.");
        if (await picker.inputValue() !== id) await picker.selectOption(id);
        await expect(picker).toHaveValue(id);
        const viewport = assistant.getByTestId("studio-bg3d-viewport");
        await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", id, { timeout: PREPARE });
        const frame = assistant.getByRole("button", { name: "선택 항목 보기", exact: true });
        if (focus && await frame.isVisible()) await activate(frame);
        // 좁은 화면의 펼친 조작 패널이 모델을 가리므로 캔버스를 비교할 때는 접는다.
        const collapse = assistant.getByRole("button", { name: "도구 패널 접기", exact: true });
        if (mobile && await collapse.isVisible()) await activate(collapse);
        const canvas = viewport.locator("canvas:visible").first();
        await renderedStageSample(canvas, undefined, PREPARE);
        await canvas.screenshot({ path: info.outputPath(focus ? "placed-viewport.png" : "restored-viewport.png") });
        return id;
      };
      const finish = async (assistant: Locator) => {
        await expand(assistant);
        const next = assistant.locator(".scene-assistant__primary");
        for (const step of ["frame", "finish"]) {
          await expect(next).toBeEnabled({ timeout: PREPARE });
          await activate(next);
          await expect(assistant).toHaveAttribute("data-step", step);
        }
        await expand(assistant);
        return next;
      };

      let current = page;
      try {
        await prepare(page, "/studio/draft/pottery-wheel-" + randomUUID() + "?workspace=draw");
        const manuscriptUrl = page.url();
        const { dialog, assistant } = await open(page);
        await activate(assistant.getByRole("button", { name: "공간과 소품", exact: true }));
        const shelf = assistant.getByTestId("unified-stage-catalog");
        const search = shelf.getByRole("searchbox", { name: "배경과 소품 검색" });
        await search.fill("도예 물레");
        await search.blur();
        const card = shelf.getByTestId("unified-varco-item-pottery-wheel");
        await expect(card).toBeVisible();
        await expect(card).toHaveAccessibleName(/도예 물레/u);
        await expect.poll(() => card.locator("img").evaluate(image => image instanceof HTMLImageElement && image.naturalWidth > 0)).toBe(true);
        await card.scrollIntoViewIfNeeded();
        await expect(card).toContainText("CC BY 4.0 · blue45f");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        await page.screenshot({ path: info.outputPath("library.png") });
        const [response] = await Promise.all([
          page.waitForResponse(res => new URL(res.url()).pathname.endsWith("/pottery-wheel.glb"), { timeout: PREPARE }),
          activate(card),
        ]);
        expect(response.ok()).toBe(true);
        expect(createHash("sha256").update(await response.body()).digest("hex")).toBe(digest);
        const id = await checkSelection(assistant, true);
        await page.screenshot({ path: info.outputPath("placed.png") });
        const insert = await finish(assistant);
        await expect(insert).toBeEnabled({ timeout: PREPARE });
        await activate(insert);
        await waitForStageInsertion(dialog, assistant, info);
        await saveDraft(page);
        const before = await readStage(page, info, "saved");
        await save("saved", before);
        verifyWheel(before);
        await page.screenshot({ path: info.outputPath("saved.png") });
        await page.close();

        current = await context.newPage();
        await prepare(current, manuscriptUrl);
        await waitForStudioPageRestored(current, before.sheet);
        await selectStudioLayerThroughNavigator(current, before.layerId);
        const sheet = current.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
        if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
        const after = await readStage(current, info, "restored");
        await save("restored", after);
        verifyWheel(after);
        expect(after.layerId).toBe(before.layerId);
        expect(after.scene).toEqual(before.scene);
        await current.screenshot({ path: info.outputPath("restored.png") });
        const { assistant: editor } = await open(current);
        expect(await checkSelection(editor, false)).toBe(id);
        await finish(editor);
        const transparent = editor.getByRole("checkbox", { name: /투명 배경/u });
        if (!await transparent.isChecked()) await activate(editor.getByText("투명 배경으로 삽입", { exact: true }));
        await expect(transparent).toBeChecked();
        const format = editor.getByTestId("stage-shot-file-format");
        await expect(format).toBeEnabled({ timeout: PREPARE });
        await format.selectOption("beauty");
        const downloadButton = editor.getByTestId("stage-shot-file-save");
        const [download] = await Promise.all([
          current.waitForEvent("download", { timeout: PREPARE }),
          activate(downloadButton),
        ]);
        await expect(downloadButton).toHaveAttribute("data-file-status", "requested", { timeout: PREPARE });
        expect(download.suggestedFilename()).toBe("toonstudio-scene.png");
        expect(await download.failure()).toBeNull();
        const output = info.outputPath("toonstudio-scene.png");
        await download.saveAs(output);
        const png = verifyPng(await readFile(output));
        await save("export", { manuscriptUrl, layerId: after.layerId, nodeId: id, modelSha256: digest, png });
        await current.screenshot({ path: info.outputPath("exported.png") });
        assertClean();
      } finally {
        await save("diagnostics", diagnostics);
        if (!current.isClosed()) await current.screenshot({ path: info.outputPath("last-view.png") });
      }
    });
  });
}
