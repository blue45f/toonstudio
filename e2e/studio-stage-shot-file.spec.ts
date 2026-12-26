import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test, type Download } from "@playwright/test";
import { initializeCanvas, readPsd } from "ag-psd";
import { decodePng } from "image-js";

import {
  checkStageAssistantLayout, createStudioStageJourney, openStageFilters, PREPARE, renderedStageSample, waitForStageAssistant,
} from "./helpers/studio-stage-journey";

function verifyScenePsd(bytes: Buffer) {
  initializeCanvas(
    () => { throw new Error("레이어의 픽셀을 직접 읽어야 해요."); },
    (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: "srgb" }),
  );
  const psd = readPsd(bytes, { useImageData: true });
  expect(psd.height).toBe(1080);
  expect(Math.abs(psd.width - psd.height * 9 / 16)).toBeLessThanOrEqual(1);
  expect(psd.children?.map(layer => layer.name)).toEqual([
    "3D LT · 톤", "3D LT · 주선",
  ]);
  const visible = (data: ArrayLike<number>) => {
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]) count++;
    return count;
  };
  const merged = visible(psd.imageData?.data ?? []);
  expect(merged).toBeGreaterThan(psd.width * psd.height * .01);
  expect(merged).toBeLessThan(psd.width * psd.height * .99);
  for (const layer of psd.children ?? []) {
    expect(layer.hidden).not.toBe(true);
    expect(visible(layer.imageData?.data ?? []), layer.name).toBeGreaterThan(0);
  }
  const [tone, line] = (psd.children ?? []).map(layer => layer.imageData?.data);
  const preview = psd.imageData?.data;
  if (!tone || !line || !preview) throw new Error("미리보기와 각 작화 레이어가 모두 필요해요.");
  expect([tone.length, line.length, preview.length]).toEqual(Array(3).fill(psd.width * psd.height * 4));
  // 주선 아래에 톤이 남고, 투명 배경까지 합성본과 일치해야 한다.
  let alphaDifference = 0;
  for (let i = 3; i < preview.length; i += 4) {
    const alpha = line[i] + tone[i] * (1 - line[i] / 255);
    alphaDifference = Math.max(alphaDifference, Math.abs(preview[i] - Math.round(alpha)));
  }
  expect(alphaDifference).toBeLessThanOrEqual(1);
}

function compareScenePng(original: Buffer, styled: Buffer) {
  const before = decodePng(original), after = decodePng(styled);
  expect(before.height).toBe(2160);
  expect(Math.abs(before.width - before.height * 9 / 16)).toBeLessThanOrEqual(1);
  expect(before.channels).toBe(4);
  expect([after.width, after.height, after.channels]).toEqual([before.width, before.height, before.channels]);
  let shared = 0, changed = 0, transparent = 0;
  for (let i = 0; i < before.size; i += 11) {
    const a = before.getValueByIndex(i, 3), b = after.getValueByIndex(i, 3);
    if (!a && !b) transparent++;
    if (a > 127 && b > 127) {
      shared++;
      if (Math.abs(before.getValueByIndex(i, 0) - after.getValueByIndex(i, 0)) > 12) changed++;
    }
  }
  expect(transparent).toBeGreaterThan(before.size / 1100);
  expect(shared).toBeGreaterThan(before.size / 1100);
  expect(changed).toBeGreaterThan(shared * .02);
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 현재 장면 파일로 저장", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce", acceptDownloads: true });

    test("세로 컷을 투명 원본과 작화 PNG, 레이어 PSD로 저장해도 인물과 구도가 유지된다", async ({ page, baseURL }, info) => {
      test.setTimeout(600_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const downloads: Download[] = [];
      page.on("download", file => downloads.push(file));
      try {
        await prepare(page, "/studio/draft/shot-export-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        const library = assistant.getByTestId("webtoon-stage-library");
        await openStageFilters(library, activate);
        await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
        await activate(library.getByTestId("webtoon-stage-add-window-call"));
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
        await expect(picker.locator("option:enabled")).toHaveCount(2);
        const cast = await picker.locator("option:enabled").allTextContents();
        const next = assistant.locator(".scene-assistant__primary");
        const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        await renderedStageSample(canvas);
        await activate(next);
        const ratio = assistant.getByRole("combobox", { name: "삽입 비율" });
        await ratio.selectOption("9-16");
        await activate(next);
        await expect(assistant).toHaveAttribute("data-step", "finish");
        const tone = assistant.getByRole("button", { name: /톤 배경/u });
        await activate(tone);
        const transparent = assistant.getByRole("checkbox", { name: /투명 배경/u });
        if (!await transparent.isChecked()) await activate(assistant.getByText("투명 배경으로 삽입", { exact: true }));
        await expect(transparent).toBeChecked();
        const select = assistant.getByTestId("stage-shot-file-format");
        const save = assistant.getByTestId("stage-shot-file-save");
        const status = select.locator("xpath=ancestor::section[1]").getByRole("status");
        await expect(select).toBeEnabled({ timeout: PREPARE });
        await select.selectOption("lt-composite");
        await activate(save);
        const cancel = dialog.getByTestId("bg3d-batch-cancel");
        await expect(cancel).toHaveAccessibleName(/파일 저장 취소/u);
        await activate(cancel);
        await expect(save).toHaveAttribute("data-file-status", "cancelled", { timeout: PREPARE });
        await expect(status).toContainText("저장을 취소");
        await expect(select).toBeEnabled();
        await expect(cancel).toBeHidden();
        expect(downloads).toHaveLength(0);
        const receive = async (format: string, name: string) => {
          const offset = downloads.length;
          await expect(select).toBeEnabled({ timeout: PREPARE });
          await select.selectOption(format);
          await save.scrollIntoViewIfNeeded();
          await expect(save).toBeInViewport();
          await checkStageAssistantLayout(page, info, format);
          await page.screenshot({ path: info.outputPath(format + ".png") });
          await activate(save);
          await expect(save).toHaveAttribute("data-file-status", /^(requested|cancelled|stopped|[a-z]+-changed)$/u, { timeout: PREPARE });
          expect(await save.getAttribute("data-file-status"), await status.textContent() ?? name).toBe("requested");
          await expect.poll(() => downloads.length).toBe(offset + 1);
          const download = downloads[offset];
          expect(download.suggestedFilename()).toBe(name);
          expect(await download.failure()).toBeNull();
          const path = info.outputPath(name);
          await download.saveAs(path);
          await expect(tone).toHaveAttribute("aria-pressed", "true");
          await expect(transparent).toBeChecked();
          await expect(assistant).toHaveAttribute("data-step", "finish");
          const bytes = await readFile(path);
          // PNG의 IHDR과 PSD 고정 헤더에서 실제 파일의 픽셀 수를 읽어 기기 한도가 반영된 표시와 대조한다.
          const w = bytes.readUInt32BE(format === "psd" ? 18 : 16);
          const h = bytes.readUInt32BE(format === "psd" ? 14 : 20);
          await expect(status).toContainText(`${w} × ${h}px · ${name}`);
          await checkStageAssistantLayout(page, info, format + "-saved");
          if (format === "psd") await page.screenshot({ path: info.outputPath("receipt.png") });
          return bytes;
        };
        const beauty = await receive("beauty", "toonstudio-scene.png");
        const art = await receive("lt-composite", "toonstudio-scene-art.png");
        compareScenePng(beauty, art);
        verifyScenePsd(await receive("psd", "toonstudio-scene.psd"));
        expect(downloads).toHaveLength(3);
        await activate(assistant.getByRole("button", { name: "이전", exact: true }));
        await expect(ratio).toHaveValue("9-16");
        await activate(assistant.getByRole("button", { name: /배치로 돌아가기/u }));
        await expect(picker.locator("option:enabled")).toHaveText(cast);
        await renderedStageSample(canvas);
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
