/// <reference types="node" />
import { expect, test } from "@playwright/test";

import { openStudioLayerNavigator } from "../scripts/lib/studio-shell-interactions";

import {
  activate, armHints, AUTO_COLOR_SIZE, backup, closeInspector, drawHint, exportFamily, family, fixtures,
  history, historyDepth, images, importPng, manualApply, openHints, pngSamples, record,
  seedCount, setAuto, waitApplied, workflowStatus, type WorkflowProject,
} from "./helpers/studio-auto-color-workflow";
import { installGuestOfflineEnvironment, warmUpEditor } from "./helpers/studio-editor-a11y";

function withHidden(project: WorkflowProject, id: string) {
  if (!Array.isArray(project.pagesList)) throw new Error("원고 페이지 배열이 없습니다.");
  return project.pagesList.map(record).map(page => {
    if (page.id !== project.currentPageId) return page;
    if (!Array.isArray(page.elements)) throw new Error("원고 요소 배열이 없습니다.");
    return { ...page, elements: page.elements.map(record).map(element => element.id === id ? { ...element, hidden: true } : element) };
  });
}
function bytes(value: Uint8Array | undefined): Uint8Array {
  if (!value) throw new Error("필수 결과 PNG가 없습니다.");
  return value;
}

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  await warmUpEditor(browser, baseURL);
});

for (const [width, height] of [[1440, 900], [375, 812]]) {
  const mobile = width < 768;
  test.describe(width + "px 채색 입력·자동 밑색", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
      locale: "ko-KR", reducedMotion: "reduce", actionTimeout: 10_000 });
    test("완료한 힌트만 한 번 적용하고 두 결과와 배경 분리 결과를 원자적으로 교체한다", async ({ page }, info) => {
      test.setTimeout(360_000);
      const pageErrors: string[] = [], executionRequests: string[] = [];
      const consoleErrors: { text: string; url: string }[] = [], offlineResponses = new Set<string>();
      page.on("pageerror", error => pageErrors.push(error.message));
      page.on("console", message => {
        if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url });
      });
      page.on("response", response => {
        if (response.status() === 503 && new URL(response.url()).pathname.startsWith("/api/")) offlineResponses.add(response.url());
      });
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (/\.onnx$/iu.test(path) || request.method() === "POST"
          && (/^\/api\/.*(?:generate|relight|depth|comfy)/iu.test(path) || /\/(?:ai|studio-ai)(?:\/|$)/u.test(path))) {
          executionRequests.push(request.url());
        }
      });
      await installGuestOfflineEnvironment(page, { dismissStartDock: true });
      await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
      await page.locator(mobile ? '[data-studio-clarity-more-trigger="true"]'
        : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]')
        .filter({ visible: true }).first().waitFor({ state: "visible", timeout: 120_000 });
      await backup(page, info, "empty-before-inputs.json");

      const input = await fixtures(page);
      const placement = { x: 280, y: 460 };
      const characterId = await importPng(page, input.character, "character-hints.png", placement);
      const backgroundId = await importPng(page, input.background, "background-hints.png", placement);
      const sourceId = await importPng(page, input.line, "line-art.png", placement);
      const before = await backup(page, info, "three-inputs-before.json");
      const originalInputs = images(before);
      expect(originalInputs.map(image => image.id).sort()).toEqual([characterId, sourceId, backgroundId].sort());
      const source = originalInputs.find(image => image.id === sourceId);
      if (!source) throw new Error("실제 선화 원본이 없습니다.");
      for (const image of originalInputs) {
        expect([image.width, image.height, image.rotation ?? 0, image.flipX ?? false, image.flipY ?? false])
          .toEqual([AUTO_COLOR_SIZE, AUTO_COLOR_SIZE, 0, false, false]);
      }
      let hints = await openHints(page);
      const sourceSelect = hints.getByRole("combobox", { name: "선화", exact: true });
      await sourceSelect.selectOption(sourceId);
      await hints.getByRole("combobox", { name: "캐릭터 힌트 입력", exact: true }).selectOption("strokes");
      const initialDepth = await historyDepth(page);
      hints = await setAuto(page, true);
      await expect(workflowStatus(page)).toContainText("현재 입력으로 밑색 계획을 준비했어요.");
      expect(await historyDepth(page)).toBe(initialDepth);
      const automatic = hints.getByRole("checkbox", { name: /^힌트가 바뀌면 밑색 자동 적용/u });
      const controls = hints.locator('[data-studio-auto-color-workflow="true"]');
      await controls.scrollIntoViewIfNeeded({ timeout: 10_000 });
      expect((await sourceSelect.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      expect((await automatic.locator("xpath=..").boundingBox())?.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
      await page.screenshot({ path: info.outputPath("auto-color-input-controls-" + width + ".png") });
      await armHints(page);

      if (mobile) {
        // 브라우저의 실제 touchCancel이다. DOM 이벤트를 만들어 보내거나 앱 상태를 쓰지 않는다.
        await drawHint(page, source, "cancel");
        await expect(workflowStatus(page)).toHaveAttribute("data-auto", "on");
        await expect(workflowStatus(page)).toHaveAttribute("data-phase", "idle");
        expect(await seedCount(page)).toBe(0);
        expect(await historyDepth(page)).toBe(initialDepth);
        expect((await backup(page, info, "cancelled-hint.json")).pagesList).toEqual(before.pagesList);
      }

      await drawHint(page, source, "tap");
      await waitApplied(page, initialDepth);
      await expect(workflowStatus(page)).toHaveAttribute("data-auto", "on");
      const tap = await backup(page, info, "tap-auto-two-output.json");
      const tapFamily = family(tap, sourceId, 2);
      expect(images(tap)).toHaveLength(5);
      expect(tapFamily.source).toEqual({ ...source, hidden: true });
      for (const hint of originalInputs.filter(image => image.id !== sourceId)) {
        expect(images(tap).find(image => image.id === hint.id)).toEqual(hint);
      }
      expect(await historyDepth(page)).toBe(initialDepth + 1);
      await history(page, "undo");
      expect((await backup(page, info, "tap-single-undo.json")).pagesList).toEqual(before.pagesList);
      await history(page, "redo");
      expect((await backup(page, info, "tap-single-redo.json")).pagesList).toEqual(tap.pagesList);

      await setAuto(page, true); await armHints(page);
      const dragDepth = await historyDepth(page);
      await drawHint(page, source, "drag");
      await waitApplied(page, dragDepth);
      const dragged = await backup(page, info, "drag-replaces-owned-two-output.json");
      const dragFamily = family(dragged, sourceId, 2);
      expect(images(dragged)).toHaveLength(5);
      expect(dragFamily.color.id).toBe(tapFamily.color.id); expect(dragFamily.line.id).toBe(tapFamily.line.id);
      expect(dragFamily.color.src).not.toBe(tapFamily.color.src);
      expect(await historyDepth(page)).toBe(dragDepth + 1);
      await history(page, "undo");
      expect((await backup(page, info, "drag-single-undo.json")).pagesList).toEqual(tap.pagesList);
      await history(page, "redo");
      expect((await backup(page, info, "drag-single-redo.json")).pagesList).toEqual(dragged.pagesList);

      await setAuto(page, false); await armHints(page);
      const offDepth = await historyDepth(page), offSeeds = await seedCount(page);
      await drawHint(page, source, "tap");
      expect(await seedCount(page)).toBeGreaterThan(offSeeds);
      await expect(workflowStatus(page)).toHaveAttribute("data-auto", "off");
      await expect(workflowStatus(page)).toHaveAttribute("data-phase", "idle");
      expect(await historyDepth(page)).toBe(offDepth);
      expect((await backup(page, info, "manual-hint-does-not-apply.json")).pagesList).toEqual(dragged.pagesList);

      hints = await openHints(page);
      await hints.getByRole("combobox", { name: "캐릭터 힌트 입력", exact: true }).selectOption("image");
      await hints.getByRole("combobox", { name: "캐릭터 힌트 이미지", exact: true }).selectOption(characterId);
      const split = hints.getByRole("checkbox", { name: "배경을 별도 레이어로", exact: true });
      // 모바일에서는 고정 헤더와 하단 경계를 피해 실제 44px 라벨 영역을 누른다.
      await activate(mobile ? split.locator("xpath=parent::label") : split);
      await expect(split).toBeChecked();
      await hints.getByRole("combobox", { name: "배경 힌트 이미지", exact: true }).selectOption(backgroundId);
      await expect(hints.getByRole("checkbox", { name: /^힌트가 바뀌면 밑색 자동 적용/u })).toBeDisabled();
      const threeDepth = await historyDepth(page);
      await manualApply(page, threeDepth);
      await expect(workflowStatus(page)).toContainText("밑색·투명 선화·배경을 별도 결과로 만들어요.");
      const separated = await backup(page, info, "manual-three-output.json");
      const triple = family(separated, sourceId, 3);
      expect(images(separated)).toHaveLength(6);
      for (const original of originalInputs) {
        expect(images(separated).find(image => image.id === original.id)).toEqual({ ...original, hidden: true });
      }
      expect(triple.color.id).toBe(dragFamily.color.id); expect(triple.line.id).toBe(dragFamily.line.id);
      const zip = await exportFamily(page, info, "three-color-results.zip");
      // Download only reads the prepared document. It must not drop the live
      // color session or swap the selected source for a result layer.
      const retainedWorkflow = page.locator('[data-studio-auto-color-workflow="true"]');
      await expect(retainedWorkflow.getByRole("combobox", { name: "선화", exact: true, includeHidden: true })).toHaveValue(sourceId);
      await expect(retainedWorkflow.getByRole("combobox", { name: "배경 힌트 이미지", exact: true, includeHidden: true })).toHaveValue(backgroundId);
      expect(Object.keys(zip).sort()).toEqual(["images/background.png", "images/color.png", "images/lineart.png", "images/source.png", "manifest.json"]);
      const manifest = record(JSON.parse(new TextDecoder().decode(bytes(zip["manifest.json"]))));
      expect(manifest).toMatchObject({
        schema: "toonstudio.auto-color-layer-pair/v2", sourceLayerId: sourceId,
        baseLayerId: triple.color.id, lineartLayerId: triple.line.id, backgroundLayerId: triple.background?.id,
        pixelMode: "source-rgba", opacityAndGeometry: "manifest-only", complete: true, totalCount: 4, exportedCount: 4,
      });
      if (!Array.isArray(manifest.entries)) throw new Error("채색 묶음 항목이 없습니다.");
      expect(manifest.entries.map(record).map(entry => entry.role).sort()).toEqual(["background", "color", "lineart", "source"]);
      expect(Buffer.from(bytes(zip["images/source.png"]))).toEqual(Buffer.from(input.line.split(",")[1]!, "base64"));
      const colorPixels = await pngSamples(page, bytes(zip["images/color.png"]));
      const backgroundPixels = await pngSamples(page, bytes(zip["images/background.png"]));
      const linePixels = await pngSamples(page, bytes(zip["images/lineart.png"]));
      for (const pixels of [colorPixels, backgroundPixels, linePixels]) {
        expect([pixels.width, pixels.height]).toEqual([160, 160]);
      }
      expect(colorPixels.character).toEqual([20, 180, 70, 255]);
      // 이미지 힌트를 선택하면 이전 직접 입력의 오른쪽 피부색 획을 섞지 않는다.
      expect(colorPixels.secondCharacter).toEqual([255, 255, 255, 255]);
      expect(colorPixels.background[3]).toBe(0);
      expect(backgroundPixels.character[3]).toBe(0); expect(backgroundPixels.secondCharacter[3]).toBe(0);
      expect(backgroundPixels.background).toEqual([50, 100, 230, 255]);
      expect(linePixels.character[3]).toBe(0); expect(linePixels.background[3]).toBe(0);
      expect(linePixels.line).toEqual([0, 0, 0, 255]);
      expect((await backup(page, info, "three-output-after-download.json")).pagesList).toEqual(separated.pagesList);
      expect(await historyDepth(page)).toBe(threeDepth + 1);
      await history(page, "undo");
      expect((await backup(page, info, "three-output-single-undo.json")).pagesList).toEqual(dragged.pagesList);
      await history(page, "redo");
      expect((await backup(page, info, "three-output-single-redo.json")).pagesList).toEqual(separated.pagesList);

      hints = await openHints(page);
      await hints.getByRole("combobox", { name: "배경 힌트 이미지", exact: true }).selectOption("");
      const fallbackDepth = await historyDepth(page);
      await manualApply(page, fallbackDepth);
      await expect(workflowStatus(page)).toContainText("배경 힌트가 없어 두 결과 레이어만 만들어요.");
      const fallback = await backup(page, info, "missing-background-two-output.json");
      const pair = family(fallback, sourceId, 2);
      expect(images(fallback)).toHaveLength(5);
      expect(pair.color.id).toBe(triple.color.id); expect(pair.line.id).toBe(triple.line.id);
      expect(images(fallback).some(image => image.id === triple.background?.id)).toBe(false);
      expect(await historyDepth(page)).toBe(fallbackDepth + 1);

      await setAuto(page, true);
      const editDepth = await historyDepth(page);
      await closeInspector(page); await openStudioLayerNavigator(page, 30_000);
      // 탐색기 진입 때문에 이미 꺼진 자동 상태를 출력 편집 보호로 잘못 판정하지 않는다.
      await expect(workflowStatus(page)).toHaveAttribute("data-auto", "on");
      const row = page.locator('[id=' + JSON.stringify("studio-layer-" + pair.color.id) + ']');
      const hide = row.locator('[data-studio-layer-row-action="visibility"]');
      await expect(hide).toHaveAttribute("aria-label", / 숨김$/u);
      await activate(hide);
      await expect(workflowStatus(page)).toHaveAttribute("data-auto", "off", { timeout: 10_000 });
      await expect(workflowStatus(page)).toContainText("입력이나 결과가 바뀌어 자동 적용을 멈췄어요.");
      await expect(workflowStatus(page)).toHaveAttribute("data-phase", "idle");
      const edited = await backup(page, info, "owned-output-user-edit.json");
      expect(edited.pagesList).toEqual(withHidden(fallback, pair.color.id));
      expect(await historyDepth(page)).toBe(editDepth + 1);
      await history(page, "undo");
      expect((await backup(page, info, "owned-edit-single-undo.json")).pagesList).toEqual(fallback.pagesList);

      await info.attach("auto-color-workflow-evidence", { body: JSON.stringify({
        viewport: { width, height }, sourceId, characterId, backgroundId,
        tapOutputIds: tapFamily.outputs.map(image => image.id), dragOutputIds: dragFamily.outputs.map(image => image.id),
        separatedOutputIds: triple.outputs.map(image => image.id), fallbackOutputIds: pair.outputs.map(image => image.id),
        history: { initialDepth, dragDepth, threeDepth, fallbackDepth, editDepth },
        manifest, colorPixels, backgroundPixels, linePixels, pointerCancelChecked: mobile,
      }), contentType: "application/json" });
      expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
      expect(executionRequests).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(consoleErrors.filter(error => !(offlineResponses.has(error.url)
        && error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"))).toEqual([]);
    });
  });
}
