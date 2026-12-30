import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { verifyStageArtwork } from "./helpers/studio-stage-artwork";
import {
  changedArea, checkStageAssistantLayout, createStudioStageJourney, openStageFilters, openStageGoals,
  PREPARE, settledStageFrame, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

const fields = ["머리 크기", "어깨 너비", "상체 길이", "팔 길이", "다리 길이"] as const;
const original = [100, 100, 100, 100, 100] as const;
// 데포르메의 머리 배율은 7.5 / 5.2에 편집 한도 128%를 적용한다.
const deformed = [128, 90, 92, 90, 88] as const;

function bodyTools(editor: Locator) {
  const details = editor.getByTestId("stage-body-disclosure");
  const panel = details.getByTestId("stage-body-controls");
  const slider = (name: typeof fields[number]) => panel.getByRole("slider", { name, exact: true });
  const grip = editor.getByTestId("stage-grip-tools").getByRole("group", { name: "소품을 들 손" });
  return {
    details, panel, slider,
    summary: details.locator(":scope > summary"),
    apply: panel.getByTestId("stage-body-apply"),
    preset: panel.getByTestId("unified-proportion-preset-deformed-chibi"),
    picker: editor.getByRole("combobox", { name: "장면에서 편집할 물체" }),
    right: grip.getByRole("button", { name: /^오른손/u }),
    canvas: editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first(),
  };
}

async function expectPercentages(editor: Locator, values: readonly number[]) {
  const { slider, panel } = bodyTools(editor);
  await expect(panel.getByRole("slider")).toHaveCount(fields.length);
  for (const [i, name] of fields.entries()) {
    await expect(slider(name)).toHaveValue(String(values[i]));
    await expect(slider(name)).toHaveAttribute("aria-valuetext", values[i] + "%");
  }
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 배역 체형과 키", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce", acceptDownloads: true,
    });

    test("오른손에 휴대폰을 든 서윤의 체형을 적용·취소·재실행하고 팔 길이를 바꾼 원고를 다시 연다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(600_000);
      const { prepare, openTool, saveDraft, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const open = async (current: Page) => {
        await openTool(current, "bg3d");
        const dialog = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        return { dialog, editor: await waitForStageAssistant(dialog, activate) };
      };
      const choose = async (control: Locator) => {
        await expect(control).toBeEnabled({ timeout: PREPARE });
        await control.scrollIntoViewIfNeeded();
        if (mobile) await activate(control);
        else await control.press("Enter");
      };
      const selectSeoyun = async (editor: Locator, count: 1 | 2) => {
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        if (mobile && await editor.getAttribute("data-sheet-state") === "peek") {
          await activate(editor.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
        }
        const { picker } = bodyTools(editor);
        await expect(picker).toBeEnabled({ timeout: PREPARE });
        const options = picker.locator("option:enabled");
        await expect(options).toHaveCount(count, { timeout: PREPARE });
        const id = await options.filter({ hasText: "서윤" }).getAttribute("value");
        if (!id) throw new Error("원고에서 서윤을 찾을 수 없습니다.");
        if (await picker.inputValue() !== id) await picker.selectOption(id);
        await expect(picker).toHaveValue(id);
        return id;
      };
      const inspectBody = async (editor: Locator, id: string) => {
        const { details, summary, right, picker, panel, slider } = bodyTools(editor);
        await expect(editor).toHaveAttribute("data-assistant-readiness", "ready", { timeout: PREPARE });
        await expect(picker).toHaveValue(id, { timeout: PREPARE });
        await expect(picker.locator("option:enabled")).toHaveCount(2, { timeout: PREPARE });
        await expect(editor.getByTestId("studio-bg3d-viewport"))
          .toHaveAttribute("data-studio-bg3d-viewport-selected-ids", id, { timeout: PREPARE });
        await expect(right).toContainText("휴대폰", { timeout: PREPARE });
        await expect(summary).toContainText("체형과 키", { timeout: PREPARE });
        if (await details.getAttribute("open") === null) await choose(summary);
        await expect(details).toHaveJSProperty("open", true);
        await expect(panel).toBeVisible({ timeout: PREPARE });
        await expect(panel.getByRole("alert")).toHaveCount(0);
        await expect(slider("머리 크기")).toBeEnabled({ timeout: PREPARE });
      };
      try {
        await prepare(page, "/studio/draft/body-proportions-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        const { dialog, editor } = await open(page);
        const library = editor.getByTestId("webtoon-stage-library");
        await openStageGoals(editor, activate);
        await activate(editor.locator('[data-scene-goal="character"]'));
        await openStageFilters(library, activate);
        const profile = await library.getAttribute("data-profile");
        if (profile !== "desktop" && profile !== "mobile") throw new Error("배역의 모델 해상도가 없습니다.");
        if (mobile) expect(profile).toBe("mobile");
        await activate(library.getByTestId("webtoon-stage-add-seoyun"));
        const actorId = await selectSeoyun(editor, 1);
        const { preset, right, panel, picker, apply, slider, canvas } = bodyTools(editor);
        await activate(editor.getByRole("group", { name: "선택 인물 바로 가기" })
          .getByRole("button", { name: "소품 바로 가기", exact: true }));
        await activate(right);
        await expect(right).toHaveAttribute("aria-pressed", "true");
        const phone = editor.getByTestId("stage-grip-meshy-prop-handheld-smartphone");
        await expect(phone).toBeEnabled({ timeout: PREPARE });
        await activate(phone);
        await inspectBody(editor, actorId);
        const phoneId = await picker.locator("option:enabled").evaluateAll((items, selectedId) =>
          items.map(item => item.getAttribute("value")).find(id => id && id !== selectedId), actorId);
        if (!phoneId) throw new Error("오른손에 추가한 휴대폰이 장면에 없습니다.");

        await test.step("적용 전에는 장면을 유지하고 한 번의 실행 취소와 다시 실행으로 같은 구도를 복원한다", async () => {
          await expectPercentages(editor, original);
          await expect(apply).toBeDisabled();
          await expect(preset).toContainText("데포르메");
          await expect(preset).toContainText("145 cm");
          const preview = panel.getByTestId("stage-body-preview");
          await preview.scrollIntoViewIfNeeded();
          const silhouettes = preview.locator("svg path");
          await expect(silhouettes).toHaveCount(1, { timeout: PREPARE });
          const current = await silhouettes.first().getAttribute("d");
          expect(current).toMatch(/^M/);
          await preset.scrollIntoViewIfNeeded();
          const before = await settledStageFrame(canvas, { timeout: PREPARE });
          await page.screenshot({ path: info.outputPath("body-original.png") });
          await choose(preset);
          await expect(preset).toHaveAttribute("aria-pressed", "true");
          await expectPercentages(editor, deformed);
          await preview.scrollIntoViewIfNeeded();
          await expect(preview).toHaveAttribute("aria-busy", "false", { timeout: PREPARE });
          await expect(silhouettes).toHaveCount(2, { timeout: PREPARE });
          expect(await silhouettes.first().getAttribute("d")).toBe(current);
          const proposed = await silhouettes.last().getAttribute("d");
          expect(proposed).toMatch(/^M/);
          expect(proposed).not.toBe(current);
          await expect(preview).toContainText("145 cm");
          await checkStageAssistantLayout(page, info, "body-preview");
          await page.screenshot({ path: info.outputPath("body-preview.png") });
          const draft = await settledStageFrame(canvas, { timeout: PREPARE });
          expect(changedArea(before.full, draft.full)).toBeLessThan(0.01);
          if (mobile) await choose(apply);
          else {
            await apply.focus();
            await page.keyboard.press("Enter");
          }
          await expect(apply).toBeDisabled();
          if (!mobile) {
            await expect(panel).toBeFocused();
            await page.keyboard.press("Delete");
          }
          await inspectBody(editor, actorId);
          await expect(preset).toHaveAttribute("aria-pressed", "false");
          await expectPercentages(editor, deformed);
          await preview.scrollIntoViewIfNeeded();
          await expect(silhouettes).toHaveCount(1, { timeout: PREPARE });
          expect(await silhouettes.first().getAttribute("d")).toBe(proposed);
          const changed = await settledStageFrame(canvas, {
            timeout: PREPARE, matchesCenter: center => changedArea(before.center, center) > 0.01,
          });
          await page.screenshot({ path: info.outputPath("body-applied.png") });
          await activate(editor.getByRole("button", { name: "장면 실행 취소", exact: true }));
          await inspectBody(editor, actorId);
          await expectPercentages(editor, original);
          const undone = await settledStageFrame(canvas, {
            timeout: PREPARE, matchesCenter: center => changedArea(before.center, center) < 0.01,
          });
          expect(changedArea(before.full, undone.full)).toBeLessThan(0.01);
          await activate(editor.getByRole("button", { name: "장면 다시 실행", exact: true }));
          await inspectBody(editor, actorId);
          await expectPercentages(editor, deformed);
          const redone = await settledStageFrame(canvas, {
            timeout: PREPARE, matchesCenter: center => changedArea(changed.center, center) < 0.01,
          });
          expect(changedArea(changed.full, redone.full)).toBeLessThan(0.01);
        });

        const armPercent = await test.step("기본 체형으로 되돌리기를 취소하고 팔 길이만 직접 조절한다", async () => {
          await choose(panel.getByRole("button", { name: "기본 체형", exact: true }));
          await expectPercentages(editor, original);
          await choose(panel.getByRole("button", { name: "취소", exact: true }));
          await expectPercentages(editor, deformed);
          await expect(apply).toBeDisabled();
          const arm = slider("팔 길이");
          await arm.scrollIntoViewIfNeeded();
          await expect(arm).toBeInViewport({ ratio: 0.98 });
          const box = await arm.boundingBox();
          if (!box) throw new Error("팔 길이 조절 막대가 보이지 않습니다.");
          expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
          if (mobile) await arm.tap({ position: { x: box.width / 2, y: box.height / 2 } });
          else await arm.press("End");
          await expect(apply).toBeEnabled();
          const value = Number(await arm.inputValue());
          // 모바일에서는 기기의 터치 좌표가 픽셀 단위로 반올림된다. 원고에는 실제 표시값이 그대로 남아야 한다.
          if (mobile) expect(Math.abs(value - 101)).toBeLessThanOrEqual(1);
          else expect(value).toBe(112);
          await expectPercentages(editor, [128, 90, 92, value, 88]);
          await choose(apply);
          await inspectBody(editor, actorId);
          await expect(apply).toBeDisabled();
          await expectPercentages(editor, [128, 90, 92, value, 88]);
          await arm.scrollIntoViewIfNeeded();
          await checkStageAssistantLayout(page, info, "body-adjusted");
          await page.screenshot({ path: info.outputPath("body-adjusted.png") });
          return value;
        });

        const next = editor.locator(".scene-assistant__primary");
        for (const step of ["frame", "finish"]) {
          await expect(next).toBeEnabled({ timeout: PREPARE });
          await activate(next);
          await expect(editor).toHaveAttribute("data-step", step, { timeout: PREPARE });
        }
        await expect(next).toBeEnabled({ timeout: PREPARE });
        await activate(next);
        await waitForStageInsertion(dialog, editor, info);
        const saved = await readStage(page, info, "body-saved");
        expect(saved.scene.nodes).toHaveLength(2);
        expect(saved.scene.attachments).toHaveLength(2);
        const actor = saved.scene.nodes.find(node => node.id === actorId);
        expect(actor).toMatchObject({
          kind: "model", pose: { enabled: true },
          bodyProportions: {
            headScale: 1.28, shoulderRatio: 0.9, torsoRatio: 0.92, armRatio: Math.round(armPercent * 10) / 1000, legRatio: 0.88,
          },
        });
        const bytes = await readFile("apps/web/public/assets/3d/webtoon-scenes/seoyun-" + profile + ".glb");
        expect(saved.scene.attachments.find(file => file.id === actor?.attachmentId)?.hash)
          .toBe("sha256:" + createHash("sha256").update(bytes).digest("hex"));
        const held = saved.scene.nodes.find(node => node.id === phoneId);
        expect(held).toMatchObject({ parentId: actorId, handGrip: { side: "right" } });
        expect(held?.handGrip?.before.length).toBeGreaterThan(0);
        const src = saved.sheet.elements.find(layer => layer.id === saved.layerId)?.src;
        if (!src) throw new Error("원고에서 체형을 편집한 장면을 찾을 수 없습니다.");
        await verifyStageArtwork(page, info, src, "body-artwork");
        await saveDraft(page);
        await page.close();
        const fresh = await context.newPage();
        try {
          await prepare(fresh, url);
          await waitForStudioPageRestored(fresh, saved.sheet);
          await selectStudioLayerThroughNavigator(fresh, saved.layerId);
          const sheet = fresh.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
          const restored = await readStage(fresh, info, "body-restored");
          expect(restored.scene).toEqual(saved.scene);
          const { editor: reopened } = await open(fresh);
          expect(await selectSeoyun(reopened, 2)).toBe(actorId);
          await inspectBody(reopened, actorId);
          await expectPercentages(reopened, [128, 90, 92, armPercent, 88]);
          const current = bodyTools(reopened);
          await expect(current.apply).toBeDisabled();
          await current.slider("팔 길이").scrollIntoViewIfNeeded();
          await settledStageFrame(current.canvas, { timeout: PREPARE });
          await checkStageAssistantLayout(fresh, info, "body-restored");
          await fresh.screenshot({ path: info.outputPath("body-restored.png") });
        } finally {
          await fresh.close();
        }
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
