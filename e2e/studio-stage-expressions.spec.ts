import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import {
  checkStageAssistantLayout, createStudioStageJourney, openStageFilters, PREPARE,
  renderedStageSample, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

/** 썸네일이나 눌림 표시가 아니라 멈춘 뷰포트 중앙에 그려진 얼굴 픽셀을 비교한다. */
async function comparePortrait(canvas: Locator, before: Buffer, after: Buffer) {
  return canvas.evaluate(async (_, frames) => {
    const [first, second] = await Promise.all(frames.map(frame => createImageBitmap(
      new Blob([Uint8Array.from(atob(frame), c => c.charCodeAt(0))], { type: "image/png" }),
    )));
    try {
      const { width, height } = first;
      if (width !== second.width || height !== second.height) throw new Error("표정 변경 중 화면 크기가 달라졌습니다.");
      const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("얼굴 화면을 검사할 수 없습니다.");
      const crop = (img: ImageBitmap) => {
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(width * 0.2, height * 0.15, width * 0.6, height * 0.7).data;
      };
      const a = crop(first);
      const b = crop(second);
      let changes = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 42) changes++;
      }
      return { changes, portion: changes / (a.length / 4) };
    } finally {
      first.close();
      second.close();
    }
  }, [before.toString("base64"), after.toString("base64")]);
}

async function changeSmile(page: Page, slider: Locator, touch: boolean) {
  await slider.evaluate(el => el.scrollIntoView({ block: "center" }));
  await expect(slider).toBeInViewport({ ratio: 0.99 });
  const bounds = await slider.boundingBox();
  if (!bounds) throw new Error("입꼬리 슬라이더가 보이지 않습니다.");
  const points = Array.from({ length: 10 }, (_, index) => ({
    x: bounds.x + bounds.width * (0.1 + 0.08 * index), y: bounds.y + bounds.height / 2,
  }));
  if (touch) {
    const session = await page.context().newCDPSession(page);
    try {
      for (const [index, point] of points.entries()) {
        await session.send("Input.dispatchTouchEvent", {
          type: index ? "touchMove" : "touchStart", touchPoints: [{ ...point, id: 1 }],
        });
      }
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await session.detach();
    }
  } else {
    const [first, ...rest] = points;
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    try {
      for (const point of rest) await page.mouse.move(point.x, point.y);
    } finally {
      await page.mouse.up();
    }
  }
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 장면 안에서 표정 연출", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("표정과 입꼬리를 조절해 원고에 넣고 다시 열어 편집한다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(540_000);
      const { prepare, openTool, activate, diagnostics, saveDraft, assertClean } = createStudioStageJourney(baseURL, mobile);
      const open = async (current: Page) => {
        await openTool(current, "bg3d");
        return waitForStageAssistant(current.getByTestId("studio-bg3d-dialog").filter({ visible: true }), activate);
      };
      const selectLead = async (editor: Locator) => {
        const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
        await expect(picker.locator("option:enabled")).toHaveCount(2, { timeout: PREPARE });
        const id = await picker.locator("option").filter({ hasText: "시안" }).getAttribute("value");
        if (!id) throw new Error("창가 장면에서 시안을 찾을 수 없습니다.");
        if (await picker.inputValue() !== id) await picker.selectOption(id);
        await expect(picker).toHaveValue(id);
        return id;
      };
      const faces = (editor: Locator) => editor.getByTestId("unified-face-controls");
      const show = async (editor: Locator) => {
        await activate(editor.getByRole("button", { name: "표정 바로 가기", exact: true }));
        await expect(faces(editor)).toBeFocused();
      };
      const details = async (editor: Locator) => {
        const controls = faces(editor).getByTestId("unified-asymmetric-expression-details");
        if (await controls.getAttribute("open") === null) await activate(controls.locator("summary"));
        const mouth = controls.getByTestId("unified-expr-slider-mouth");
        const brow = controls.getByTestId("unified-expr-slider-innerBrow");
        await expect(mouth).toBeEnabled();
        await expect(brow).toBeEnabled();
        return { mouth, brow };
      };
      try {
        await prepare(page, "/studio/draft/portrait-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        const editor = await open(page);
        const library = editor.getByTestId("webtoon-stage-library");
        await openStageFilters(library, activate);
        await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
        await activate(library.getByTestId("webtoon-stage-add-window-call"));
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const id = await selectLead(editor);
        const canvas = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const camera = editor.getByRole("group", { name: "선택 인물 확대" });
        const undo = editor.getByRole("button", { name: "장면 실행 취소" });
        const redo = editor.getByRole("button", { name: "장면 다시 실행" });
        const preset = (name: string) => faces(editor).getByRole("button", { name, exact: true });
        const capture = async (key: string) => {
          await renderedStageSample(canvas);
          return canvas.screenshot({ path: info.outputPath("face-" + key + ".png") });
        };
        const full = await renderedStageSample(canvas);
        await activate(camera.getByRole("button", { name: "얼굴 크게 보기" }));
        await renderedStageSample(canvas, full);
        await show(editor);
        await expect(preset("평온·기본")).toHaveAttribute("aria-pressed", "true");
        const tools = editor.getByRole("group", { name: "선택 인물 바로 가기" }).getByRole("button");
        await expect(tools).toHaveCount(6);
        const row = await tools.evaluateAll(items => items.map(item => {
          const { x, y, width, height } = item.getBoundingClientRect();
          return { x, y, width, height };
        }));
        expect(row.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
        expect(row.every(({ y }, index) => y === row[0].y
          && (index === 0 || row[index - 1].x + row[index - 1].width <= row[index].x))).toBe(true);
        const portraits = faces(editor).locator("img");
        await expect(portraits).toHaveCount(4);
        await expect.poll(() => portraits.evaluateAll(tiles => tiles.every(tile =>
          tile instanceof HTMLImageElement && tile.complete && tile.naturalWidth === 640 && tile.naturalHeight === 160
          && tile.getBoundingClientRect().width >= 4 * 44))).toBe(true);
        await checkStageAssistantLayout(page, info, "expressions");
        await page.screenshot({ path: info.outputPath("expressions.png") });
        if (mobile) {
          for (const [w, h] of [[320, 568], [568, 320], [320, 568], [812, 375], [375, 812]]) {
            await page.setViewportSize({ width: w, height: h });
            await show(editor);
            await expect(preset("평온·기본")).toHaveAttribute("aria-pressed", "true");
            await expect(canvas).toBeInViewport({ ratio: 0.95 });
            const smile = preset("밝은 미소");
            await smile.scrollIntoViewIfNeeded();
            await expect(smile).toBeInViewport({ ratio: 0.95 });
            await smile.tap({ trial: true });
            await renderedStageSample(canvas);
            await checkStageAssistantLayout(page, info, "rotate-" + w);
            await page.screenshot({ path: info.outputPath("rotate-" + w + ".png") });
          }
          await renderedStageSample(canvas);
        }
        const neutral = await capture("neutral");
        const pick = async (name: string, key: string, before: Buffer) => {
          await activate(preset(name));
          await expect(preset(name)).toHaveAttribute("aria-pressed", "true");
          const after = await capture(key);
          const diff = await comparePortrait(canvas, before, after);
          await info.attach(key + "-pixels", { body: JSON.stringify(diff), contentType: "application/json" });
          expect(diff.changes).toBeGreaterThan(10);
          expect(diff.portion).toBeLessThan(0.15);
          return after;
        };
        const smile = await pick("밝은 미소", "smile", neutral);
        await activate(undo);
        await expect(preset("평온·기본")).toHaveAttribute("aria-pressed", "true");
        const restored = await capture("undo");
        const returnDiff = await comparePortrait(canvas, neutral, restored);
        expect(returnDiff.changes).toBeLessThan((await comparePortrait(canvas, smile, restored)).changes);
        await activate(redo);
        await expect(preset("밝은 미소")).toHaveAttribute("aria-pressed", "true");
        const firm = await pick("단호하게", "firm", smile);
        const { mouth, brow } = await details(editor);
        await expect(mouth).toHaveValue("-0.32");
        await expect(mouth).toHaveAttribute("aria-valuetext", "-32%");
        await pick("시무룩", "sad", firm);
        await expect(mouth).toHaveAttribute("aria-valuetext", "-100%");
        await expect(brow).toHaveAttribute("aria-valuetext", "85%");
        await changeSmile(page, mouth, mobile);
        const value = await mouth.inputValue();
        expect(Number(value)).toBeGreaterThan(0.3);
        await expect(brow).toHaveAttribute("aria-valuetext", "85%");
        await checkStageAssistantLayout(page, info, "custom-smile");
        await page.screenshot({ path: info.outputPath("custom-smile.png") });
        await activate(undo);
        await expect(mouth).toHaveValue("-1");
        await expect(preset("시무룩")).toHaveAttribute("aria-pressed", "true");
        await activate(redo);
        await expect(mouth).toHaveValue(value);
        await expect(brow).toHaveValue("0.85");

        await activate(editor.getByRole("button", { name: "확대 전 구도로 돌아가기" }));
        const primary = editor.locator(".scene-assistant__primary");
        await activate(primary);
        await expect(editor).toHaveAttribute("data-step", "frame");
        await activate(editor.getByTestId("stage-portrait-shots").getByRole("button", { name: /얼굴과 손 담기$/u }));
        await activate(primary);
        await expect(editor).toHaveAttribute("data-step", "finish");
        await activate(primary);
        await waitForStageInsertion(page.getByTestId("studio-bg3d-dialog"), editor, info);
        const saved = await readStage(page, info, "portrait");
        const lead = saved.scene.nodes.find(node => node.id === id);
        expect(lead?.morph).toMatchObject({ enabled: true, weight: 1 });
        expect(lead?.morph?.targets).toHaveLength(2);
        expect(lead?.morph?.targets).toEqual(expect.arrayContaining([
          expect.objectContaining({ targetKey: "mesh-0:target-0", weightOffset: Number(value) }),
          expect.objectContaining({ targetKey: "mesh-0:target-2", weightOffset: 0.85 }),
        ]));
        await saveDraft(page);
        await page.close();
        const fresh = await context.newPage();
        await prepare(fresh, url);
        await waitForStudioPageRestored(fresh, saved.sheet);
        await selectStudioLayerThroughNavigator(fresh, saved.layerId);
        const sheet = fresh.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
        if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
        await expect(sheet).toBeHidden();
        const result = await readStage(fresh, info, "portrait-restored");
        expect(result.scene).toEqual(saved.scene);
        const reopened = await open(fresh);
        expect(await selectLead(reopened)).toBe(id);
        await show(reopened);
        const controls = await details(reopened);
        await expect(controls.mouth).toHaveValue(value);
        await expect(controls.brow).toHaveValue("0.85");
        await activate(faces(reopened).getByRole("button", { name: "평온·기본", exact: true }));
        await expect(controls.mouth).toHaveValue("0");
        await expect(controls.brow).toHaveValue("0");
        await activate(reopened.getByRole("button", { name: "장면 실행 취소" }));
        await expect(controls.mouth).toHaveValue(value);
        await expect(controls.brow).toHaveValue("0.85");
        await checkStageAssistantLayout(fresh, info, "portrait-restored");
        await fresh.screenshot({ path: info.outputPath("portrait-restored.png") });
        // 눈썹에 맞지 않는 배역을 고르려 해도 숨겨 둔 값이 사라지거나 모델을 다시 받지 않는다.
        await activate(reopened.getByRole("button", { name: "배역 바로 가기", exact: true }));
        const search = reopened.getByRole("searchbox", { name: "새 배역 검색" });
        await search.fill("민준");
        const clear = reopened.getByRole("button", { name: "눈썹만 초기화", exact: true });
        await clear.scrollIntoViewIfNeeded();
        await expect(clear).toBeEnabled();
        const replace = reopened.getByRole("button", { name: /배역 교체 민준/u });
        await expect(replace).toHaveCount(0);
        await checkStageAssistantLayout(fresh, info, "brow-guide");
        await fresh.screenshot({ path: info.outputPath("brow-guide.png") });
        await activate(clear);
        await expect(replace).toBeEnabled();
        await expect(search).toHaveValue("민준");
        await expect(controls.mouth).toHaveValue(value);
        await expect(controls.brow).toHaveValue("0");
        await activate(reopened.getByRole("button", { name: "장면 실행 취소" }));
        await expect(controls.mouth).toHaveValue(value);
        await expect(controls.brow).toHaveValue("0.85");
        await expect(replace).toHaveCount(0);
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
