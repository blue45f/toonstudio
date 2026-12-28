import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { decodePng } from "image-js";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { checkStageAssistantLayout, createStudioStageJourney, PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion } from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

const digest = "567fc5ae83dc08aaa7ccfec124db03289fe785f4fe819f59f7db5e2888a96cc2";

function verifyWheel({ scene }: Awaited<ReturnType<typeof readStage>>) {
  const models = scene.nodes.filter(node => node.kind === "model");
  expect(models).toHaveLength(1);
  expect(scene.attachments).toHaveLength(1);
  expect(models[0].transform.position[1]).toBeCloseTo(0, 5);
  const attachment = scene.attachments.find(item => item.id === models[0].attachmentId);
  checkCredit(attachment);
}

function checkCredit(attachment: Awaited<ReturnType<typeof readStage>>["scene"]["attachments"][number] | undefined) {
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

    test("책상에 올린 도예 물레의 높이와 저작자 표시를 원고에서 보존한다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/pottery-studio-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        const props = assistant.locator('[data-scene-goal="props"]');
        if (!await props.isVisible()) await activate(assistant.locator("[data-scene-goal-toggle]"));
        await activate(props);
        await activate(assistant.getByRole("button", { name: "기본 소품", exact: true }));
        const search = assistant.getByRole("searchbox", { name: "소품 모델 검색" });
        await search.fill("원목 서랍 책상");
        await search.blur();
        const grid = assistant.getByTestId("scene-assistant-private-asset-grid");
        await activate(grid.getByRole("button", { name: /원목 서랍 책상/u }));
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        await expect(dialog.getByRole("button", { name: "3D 모델 배치 취소" })).toBeVisible({ timeout: PREPARE });
        const viewport = assistant.getByTestId("studio-bg3d-viewport");
        const canvas = viewport.locator("canvas:visible").first();
        const bounds = await canvas.boundingBox();
        if (!bounds) throw new Error("책상을 배치할 작업 화면이 없어요.");
        const position = { x: Math.round(bounds.width * 0.5), y: Math.round(bounds.height * 0.58) };
        if (mobile) {
          await viewport.tap({ position });
          await activate(dialog.getByRole("button", { name: "이 위치에 배치", exact: true }));
        } else await viewport.click({ position });
        await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", /.+/u, { timeout: PREPARE });
        const toggle = assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true });
        const expand = async () => {
          if (mobile && await assistant.getAttribute("data-sheet-state") === "peek") await activate(toggle);
        };
        const visibleStageHeight = () => canvas.evaluate(element => {
          const parent = element.closest(".scene-assistant");
          const image = element.getBoundingClientRect();
          const tools = parent?.querySelector(".scene-assistant__panel")?.getBoundingClientRect();
          const history = parent?.querySelector(".scene-assistant__history")?.getBoundingClientRect();
          if (!tools || image.bottom > tools.top + 1) return 0;
          const top = Math.max(image.top, history?.bottom ?? 0);
          const hit = document.elementFromPoint(image.left + image.width / 2, (top + image.bottom) / 2);
          return hit?.closest('[data-testid="studio-bg3d-viewport"]') ? image.bottom - top : 0;
        });
        await expand();
        const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
        const options = picker.locator("option:enabled");
        await expect(options).toHaveCount(1, { timeout: PREPARE });
        await expect(options.first()).toContainText("원목 서랍 책상");
        const desk = await options.getAttribute("value");
        if (!desk) throw new Error("책상 식별자가 없어요.");
        if (await picker.inputValue() !== desk) await picker.selectOption(desk);
        const wheel = assistant.getByTestId("studio-tabletop-pottery-wheel");
        await expect(wheel).toBeEnabled({ timeout: PREPARE });
        await wheel.scrollIntoViewIfNeeded();
        await expect(wheel).toHaveAccessibleName(/도예 물레/u);
        await expect.poll(() => wheel.locator("img").evaluate(img => img instanceof HTMLImageElement && img.naturalWidth > 0)).toBe(true);
        await expect(wheel).toContainText("CC BY 4.0");
        // 편집용 빈 바닥이 대부분을 차지하지 않도록 첫 책상의 나뭇결을 실제 뷰포트에서 잰다.
        const worktop = await renderedStageSample(canvas, undefined, PREPARE);
        let wood = 0;
        for (let i = 0; i < worktop.length; i += 4) {
          const red = worktop[i], green = worktop[i + 1], blue = worktop[i + 2];
          if (red > blue + 20 && red > green + 8 && green > blue + 5 && red < 207) wood++;
        }
        expect(wood * 4 / worktop.length, "첫 책상 상판이 작업 화면에서 너무 작아요.").toBeGreaterThan(0.015);
        await checkStageAssistantLayout(page, info, "worktop");
        await page.screenshot({ path: info.outputPath("worktop.png") });
        await activate(wheel);
        await expect(options).toHaveCount(2, { timeout: PREPARE });
        await renderedStageSample(canvas, undefined, PREPARE);
        await expand();
        if (mobile) {
          await expect(assistant).toHaveAttribute("data-sheet-state", "half");
          await activate(toggle);
          await expect(assistant).toHaveAttribute("data-sheet-state", "full");
          await expect.poll(visibleStageHeight).toBeGreaterThan(140);
          await renderedStageSample(canvas, undefined, PREPARE);
          await checkStageAssistantLayout(page, info, "workshop-controls");
          await page.screenshot({ path: info.outputPath("workshop-controls.png") });
        }
        await picker.selectOption(desk);
        const together = assistant.getByTestId("studio-stage-select-tabletop");
        await expect(together).toBeEnabled({ timeout: PREPARE });
        await activate(together);
        const focus = assistant.getByRole("button", { name: "선택 항목 보기", exact: true });
        await expect(focus).toBeEnabled({ timeout: PREPARE });
        const before = await renderedStageSample(canvas, undefined, PREPARE);
        await activate(focus);
        if (mobile) {
          await expect(assistant).toHaveAttribute("data-sheet-state", "peek");
          await expect(assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true })).toBeFocused();
          await expect.poll(async () => (await viewport.boundingBox())?.height ?? 0).toBeGreaterThan(340);
        }
        await renderedStageSample(canvas, before, PREPARE);
        await checkStageAssistantLayout(page, info, "workshop");
        await page.screenshot({ path: info.outputPath("workshop.png") });
        if (mobile) {
          await expand();
          await expect(assistant).toHaveAttribute("data-sheet-state", "full");
          await expect(focus).toBeFocused();
          await expect.poll(visibleStageHeight).toBeGreaterThan(140);
          await expect(focus).toBeInViewport({ ratio: 0.95 });
        }
        const selected = await viewport.getAttribute("data-studio-bg3d-viewport-selected-ids");
        if (!selected) throw new Error("책상과 물레가 선택되어 있어야 해요.");
        const all = assistant.getByRole("button", { name: "장면 전체 보기", exact: true });
        await expect(all).toBeEnabled({ timeout: PREPARE });
        await activate(all);
        if (mobile) await expect(assistant).toHaveAttribute("data-sheet-state", "half");
        await renderedStageSample(canvas, undefined, PREPARE);
        await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", selected);
        await checkStageAssistantLayout(page, info, "workshop-framed");
        await page.screenshot({ path: info.outputPath("workshop-framed.png") });
        const next = assistant.locator(".scene-assistant__primary");
        for (const step of ["frame", "finish"]) {
          await expect(next).toBeEnabled({ timeout: PREPARE });
          await activate(next);
          await expect(assistant).toHaveAttribute("data-step", step);
        }
        await activate(next);
        await waitForStageInsertion(dialog, assistant, info);
        const { scene } = await readStage(page, info, "workshop");
        expect(scene.nodes).toHaveLength(2);
        expect(scene.attachments).toHaveLength(2);
        const table = scene.nodes.find(item => item.id === desk);
        const model = scene.nodes.find(item => item.id !== desk);
        if (!table || !model) throw new Error("원고에 책상과 물레를 함께 저장하지 못했어요.");
        const wheelPosition = model.transform.position;
        expect(wheelPosition[1] - table.transform.position[1]).toBeCloseTo(0.75, 3);
        for (const index of [0, 2]) expect(wheelPosition[index]).toBeCloseTo(table.transform.position[index], 3);
        const source = scene.attachments.find(item => item.id === model.attachmentId);
        checkCredit(source);
        expect(scene.attachments.find(item => item.id === table.attachmentId)?.rights.attributionRequired).toBe(false);
        assertClean();
      } finally {
        await writeFile(info.outputPath("diagnostics.json"), JSON.stringify(diagnostics, null, 2));
        if (!page.isClosed()) await page.screenshot({ path: info.outputPath("last-workshop.png") });
      }
    });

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
