import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { verifyStageArtwork } from "./helpers/studio-stage-artwork";
import {
  checkStageAssistantLayout, createStudioStageJourney, PREPARE, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

async function selectActor(editor: Locator, count: number) {
  const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
  await expect(picker.locator("option:enabled")).toHaveCount(count, { timeout: PREPARE });
  const actor = picker.locator("option").filter({ hasText: "시안" });
  const id = await actor.getAttribute("value");
  if (!id) throw new Error("아침 창가에서 인물을 찾지 못했습니다.");
  if (await picker.inputValue() !== id) await picker.selectOption(id);
  await expect(picker).toHaveValue(id);
  const panel = editor.getByTestId("stage-grip-tools");
  await expect(panel).toBeVisible({ timeout: PREPARE });
  return { id, panel, picker };
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 손 소품 편집", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("장면에서 양손에 소품을 들고 포즈를 바꾼 뒤 원고를 다시 열어 한 손만 분리한다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(600_000);
      const { prepare, openTool, saveDraft, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const open = async (current: Page) => {
        await openTool(current, "bg3d");
        const dialog = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        return waitForStageAssistant(dialog, activate);
      };
      const undo = (editor: Locator) => activate(editor.getByRole("button", { name: "장면 실행 취소" }));
      const redo = (editor: Locator) => activate(editor.getByRole("button", { name: "장면 다시 실행" }));
      const hand = (panel: Locator, side: "왼손" | "오른손") =>
        panel.getByRole("group", { name: "소품을 들 손" }).getByRole("button", { name: new RegExp("^" + side, "u") });
      try {
        await prepare(page, "/studio/draft/handheld-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        const editor = await open(page);
        const library = editor.getByTestId("webtoon-stage-library");
        await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
        await activate(library.getByTestId("webtoon-stage-add-window-call"));
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const { id, panel, picker } = await selectActor(editor, 2);
        const poses = editor.getByRole("region", { name: "선택 캐릭터 빠른 연기 포즈" });
        const talk = poses.getByRole("button", { name: "자연스러운 대화", exact: true });
        await test.step("선택한 배역의 전신 연기 여덟 가지를 같은 화면에서 확인", async () => {
          await expect(poses.getByRole("button")).toHaveCount(8);
          const frames = poses.locator('img[src$="/poses/sian.webp"]');
          await expect(frames).toHaveCount(8);
          await expect.poll(() => frames.evaluateAll(pictures => pictures.every(element =>
            element instanceof HTMLImageElement && element.complete && element.naturalWidth === 960 && element.naturalHeight === 162,
          ))).toBe(true);
          await poses.evaluate(element => element.scrollIntoView({ block: "center" }));
          await expect(poses.getByRole("button").first()).toBeInViewport({ ratio: 0.98 });
          await expect(poses.getByRole("button").last()).toBeInViewport({ ratio: 0.98 });
          await expect(editor.getByTestId("studio-bg3d-viewport")).toHaveCSS("touch-action", "none");
          await checkStageAssistantLayout(page, info, "acting");
          await page.screenshot({ path: info.outputPath("acting.png") });
        });
        const right = hand(panel, "오른손");
        const left = hand(panel, "왼손");
        await test.step("왼손 프리셋을 따로 바꾸고 취소와 재실행으로 손 모양을 확인", async () => {
          const toggle = editor.getByRole("button", { name: "손 모양 양손·손가락" });
          await activate(toggle);
          const fingers = editor.getByTestId("unified-independent-hand-pose-panel");
          await activate(fingers.getByRole("button", { name: "왼손", exact: true }));
          const point = fingers.getByRole("button", { name: "가리키기" });
          await activate(point);
          await expect(point).toHaveAttribute("aria-pressed", "true");
          await checkStageAssistantLayout(page, info, "fingers");
          await page.screenshot({ path: info.outputPath("fingers.png") });
          await undo(editor);
          await expect(point).toHaveAttribute("aria-pressed", "false");
          await redo(editor);
          await expect(point).toHaveAttribute("aria-pressed", "true");
          await activate(toggle);
        });
        await test.step("휴대폰과 손동작을 한 번에 추가하고 취소와 복원을 확인", async () => {
          await expect(right).toHaveAttribute("aria-pressed", "true");
          const phone = panel.getByTestId("stage-grip-meshy-prop-handheld-smartphone");
          await expect(phone).toBeEnabled({ timeout: PREPARE });
          await phone.scrollIntoViewIfNeeded();
          await page.screenshot({ path: info.outputPath("pick.png") });
          await checkStageAssistantLayout(page, info, "pick");
          await activate(phone);
          await expect(right).toContainText("휴대폰", { timeout: PREPARE });
          await expect(picker).toHaveValue(id);
          await expect(picker.locator("option:enabled")).toHaveCount(3);
          await expect(editor.getByRole("button", { name: "손 모양 왼손" })).toBeVisible();
          await undo(editor);
          await selectActor(editor, 2);
          await expect(right).not.toContainText("휴대폰");
          await redo(editor);
          await selectActor(editor, 3);
          await expect(right).toContainText("휴대폰");
        });
        await test.step("왼손으로 바꾸고 오른손에는 컵을 든 채 연기 포즈 적용", async () => {
          await activate(panel.getByRole("button", { name: "왼손으로 옮기기" }));
          await expect(left).toContainText("휴대폰");
          await expect(right).not.toContainText("휴대폰");
          await activate(right);
          await activate(panel.getByTestId("stage-grip-meshy-prop-iced-coffee-cup"));
          await expect(right).toContainText("아이스 커피", { timeout: PREPARE });
          await expect(left).toContainText("휴대폰");
          await expect(panel.getByRole("button", { name: "왼손으로 옮기기" })).toBeDisabled();
          await expect(picker).toHaveValue(id);
          await expect(picker.locator("option:enabled")).toHaveCount(4);
          await expect(editor.getByRole("button", { name: /^손 모양 /u })).toHaveCount(0);
          await activate(talk);
          await expect(talk).toHaveAttribute("aria-pressed", "true");
          await expect(editor.getByTestId("studio-bg3d-viewport")).toHaveCSS("touch-action", "none");
          await expect(poses.getByRole("status")).toHaveCount(0);
          await panel.scrollIntoViewIfNeeded();
          await checkStageAssistantLayout(page, info, "held");
          await page.screenshot({ path: info.outputPath("held.png") });
        });
        const primary = editor.locator(".scene-assistant__primary");
        await activate(primary);
        await expect(editor).toHaveAttribute("data-step", "frame");
        const ratio = editor.getByRole("combobox", { name: "삽입 비율" });
        await ratio.selectOption("4-5");
        await expect(ratio).toHaveValue("4-5");
        await activate(editor.getByRole("button", { name: "인물 전신 맞추기" }));
        await expect(editor.getByText("지금 보이는 인물을 전신으로 담았어요.")).toBeVisible();
        await checkStageAssistantLayout(page, info, "fit");
        await page.screenshot({ path: info.outputPath("full-figure.png") });
        const shots = editor.getByTestId("stage-portrait-shots");
        await activate(shots.getByRole("button", { name: /얼굴과 손 담기$/u }));
        await expect(shots.getByRole("status")).toHaveCount(0);
        await page.screenshot({ path: info.outputPath("portrait.png") });
        await activate(primary);
        await expect(editor).toHaveAttribute("data-step", "finish");
        await activate(primary);
        await waitForStageInsertion(page.getByTestId("studio-bg3d-dialog"), editor, info);
        const saved = await readStage(page, info, "grips");
        expect(saved.scene.output.exportAspectRatio).toBe(4 / 5);
        const src = saved.sheet.elements.find(layer => layer.id === saved.layerId)?.src;
        if (!src) throw new Error("원고에 삽입한 장면이 없습니다.");
        const png = await verifyStageArtwork(page, info, src, "held-portrait");
        expect(Math.abs(png.width - png.height * 4 / 5)).toBeLessThanOrEqual(1);
        expect(saved.scene.attachments).toHaveLength(4);
        expect(saved.scene.nodes).toHaveLength(4);
        const actor = saved.scene.nodes.find(node => node.name.startsWith("시안"));
        expect(actor?.id).toBe(id);
        expect(actor?.pose?.enabled).toBe(true);
        expect(actor?.pose?.joints.length).toBeGreaterThanOrEqual(36);
        const items = saved.scene.nodes.filter(node => node.handGrip);
        expect(items.map(item => item.handGrip?.side).sort()).toEqual(["left", "right"]);
        for (const item of items) {
          expect(item.parentId).toBe(id);
          expect(item.handGrip?.before.length).toBeGreaterThan(0);
          expect(item.transform.position.every(Number.isFinite)).toBe(true);
        }
        await saveDraft(page);
        await page.close();
        const fresh = await context.newPage();
        await test.step("다시 연 원고에서 한 손만 분리하고 같은 소품을 다시 든다", async () => {
          await prepare(fresh, url);
          await waitForStudioPageRestored(fresh, saved.sheet);
          await selectStudioLayerThroughNavigator(fresh, saved.layerId);
          const sheet = fresh.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
          const restored = await readStage(fresh, info, "restored-grips");
          expect(restored.scene).toEqual(saved.scene);
          const reopened = await open(fresh);
          const { panel: grips } = await selectActor(reopened, 4);
          await activate(hand(grips, "왼손"));
          await activate(grips.getByRole("button", { name: "손에서 분리" }));
          await expect(hand(grips, "왼손")).not.toContainText("휴대폰");
          await expect(hand(grips, "오른손")).toContainText("아이스 커피");
          await undo(reopened);
          await expect(hand(grips, "왼손")).toContainText("휴대폰");
          await redo(reopened);
          await activate(grips.getByText("장면에 있는 소품 들기"));
          await activate(grips.locator("details").getByRole("button"));
          await expect(hand(grips, "왼손")).toContainText("휴대폰");
          await expect(hand(grips, "오른손")).toContainText("아이스 커피");
          await checkStageAssistantLayout(fresh, info, "restored");
          await fresh.screenshot({ path: info.outputPath("restored.png") });
        });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
