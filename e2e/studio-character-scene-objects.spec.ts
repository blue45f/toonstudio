import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { openStudioLayerNavigator, selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { closeStageSheet, readStageSnapshot, selectStageActor, waitForLinkedActor } from "./helpers/studio-linked-stage";
import {
  checkStageAssistantLayout, checkStudioToolLayout, createStudioStageJourney, PREPARE, renderedStageSample, waitForStageInsertion,
} from "./helpers/studio-stage-journey";

function button(scope: Locator, name: string) {
  return scope.getByRole("button", { name, exact: true }).filter({ visible: true });
}

/** 원고 인물과 가구를 번갈아 선택한다. 배경에 인물 복제본이나 두 번째 가구가 있어도 실패해야 한다. */
async function selectPair(page: Page, activate: ReturnType<typeof createStudioStageJourney>["activate"], label: string) {
  const { dialog, assistant } = await waitForLinkedActor(page, activate);
  const arrival = page.getByRole("dialog", { name: "소품 배치", exact: true });
  await expect(arrival.getByRole("status")).toHaveCount(0, { timeout: PREPARE });
  await expect(arrival).toBeHidden();
  if (await assistant.getAttribute("data-sheet-state") === "peek") {
    await activate(button(assistant, "도구 패널 펼치기"));
  }
  await activate(button(assistant, "2. 배치·포즈"));
  const actor = await selectStageActor(assistant, 2);
  const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
  const furniture = picker.locator("option:enabled").filter({ hasText: label });
  await expect(furniture).toHaveCount(1);
  const id = await furniture.getAttribute("value");
  if (!id || id === actor) throw new Error(label + "의 독립 물체를 찾을 수 없습니다.");
  await picker.selectOption(id);
  await expect(picker).toHaveValue(id);
  await expect(assistant.locator("[data-stage-selected-object]")).toContainText(label);
  await renderedStageSample(assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first(), undefined, PREPARE);
  return { dialog, assistant, actor, id };
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  const target = mobile ? "학교 책상" : "네온 벤치";
  const cancelled = mobile ? "네온 벤치" : "학교 책상";
  test.describe(width + "px 캐릭터 편집의 장면 소품", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("기본 편집에서 가구 원본을 보고, 적용 전 닫아 둔 인물과 가구를 이어서 편집한다", async ({ page, baseURL }, info) => {
      test.setTimeout(480_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const label = mobile ? "마법 보물상자" : "편의점 자판기";
      const editor = page.locator('[data-character-shaper="true"]');
      const region = editor.getByRole("region", { name: "가구와 함께 배치", exact: true });
      const openFurniture = async (actorId?: string) => {
        if (actorId) {
          // 도구함의 새 인물 만들기와 달리 원고에 저장한 바로 그 인물을 다시 편집한다.
          await openStudioLayerNavigator(page);
          await selectStudioLayerThroughNavigator(page, actorId);
          const properties = page.locator('[data-studio-inspector-primary-tab="properties"]:visible');
          if (await properties.count()) await activate(properties.first());
          await activate(page.locator('[data-inspector-control-id="selection.edit-vrm"]:visible'));
        } else {
          await openTool(page, "vrm3d");
        }
        await expect(editor.locator('[data-character-dock-action="place-bg3d"]')).toBeEnabled({ timeout: PREPARE });
        await activate(editor.locator('[data-character-category="pose"]'));
        await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="pose"]'));
        const details = editor.getByRole("tablist", { name: "시트 내용" }).getByRole("tab", { name: "정밀 조절" });
        if (await details.getAttribute("aria-selected") !== "true") await activate(details);
        const toggle = button(region, "가구와 함께 배치");
        if (await toggle.getAttribute("aria-expanded") !== "true") await activate(toggle);
        const group = region.getByRole("group", { name: "장면에 놓을 가구" });
        await expect(group.getByRole("button")).toHaveCount(4);
        await activate(button(group, label));
        const preview = region.getByRole("img", { name: label + " 원본 미리보기" });
        await expect(preview).toBeVisible({ timeout: PREPARE });
        const confirm = button(region, "저장하고 장면에 놓기");
        await expect(confirm).toHaveAccessibleDescription(new RegExp(label + ".*초안이 있으면", "u"));
        await confirm.scrollIntoViewIfNeeded();
        await expect(confirm).toBeInViewport({ ratio: 0.98 });
        await expect(preview).toBeInViewport({ ratio: 0.75 });
        return confirm;
      };

      try {
        await prepare(page, "/studio/draft/character-draft-furniture-" + randomUUID() + "?workspace=draw");
        const first = await test.step("인물에게 장착하지 않고 바닥에 놓은 가구를 별도로 선택한다", async () => {
          const confirm = await openFurniture();
          await checkStudioToolLayout(page, info, "basic-furniture", '[data-character-inspector-section="가구와 함께 배치"]');
          await page.screenshot({ path: info.outputPath("basic-furniture.png") });
          await activate(confirm);
          await expect(editor).toBeHidden({ timeout: PREPARE });
          const pair = await selectPair(page, activate, label);
          await checkStageAssistantLayout(page, info, "basic-arrangement");
          await page.screenshot({ path: info.outputPath("basic-arrangement.png") });
          return pair;
        });

        await test.step("원고에 넣기 전에 닫은 장면을 같은 원고 인물에서 다시 연다", async () => {
          await activate(button(first.dialog, "닫기"));
          await expect(first.dialog).toBeHidden({ timeout: PREPARE });
          await closeStageSheet(page, activate);
          await activate(await openFurniture(first.actor.slice("linked:".length)));
          await expect(editor).toBeHidden({ timeout: PREPARE });
          const draft = page.getByRole("dialog", { name: "장면 초안", exact: true });
          await expect(draft).toBeVisible({ timeout: PREPARE });
          await expect(draft).toContainText(label);
          await expect(button(draft, "인물 옆에 추가")).toHaveCount(0);
          await checkStudioToolLayout(page, info, "resume-furniture", "dialog[open][data-studio-shortcut-boundary]");
          await page.screenshot({ path: info.outputPath("resume-furniture.png") });
          await activate(button(draft, "이어서 편집"));
          await expect(draft).toBeHidden();
          const second = await selectPair(page, activate, label);
          expect(second.actor).toBe(first.actor);
          expect(second.id).toBe(first.id);
          await page.screenshot({ path: info.outputPath("resumed-furniture.png") });
        });
        assertClean();
      } finally {
        await info.attach("draft-furniture-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test(cancelled + " 배치를 취소하고 " + target + "만 인물과 함께 저장한 뒤 원고를 다시 연다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(480_000);
      const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      let restored: Page | undefined;
      try {
        await prepare(page, "/studio/draft/character-furniture-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        await openTool(page, "vrm3d");
        const editor = page.locator('[data-character-shaper="true"]');
        await expect(editor.locator('[data-character-dock-action="place-bg3d"]')).toBeEnabled({ timeout: PREPARE });
        const more = editor.locator("[data-character-summary-more]").filter({ visible: true });
        if (await more.isVisible()) await activate(more);
        await activate(page.getByRole("button", { name: "고급 편집", exact: true }).filter({ visible: true }));
        await activate(page.locator("#vrm-tab-props"));
        const panel = page.locator("#vrm-panel-body");
        const shelf = panel.getByRole("region", { name: "장면에 놓을 소품" });
        const confirm = button(shelf, "저장하고 장면에 놓기");

        await test.step("선택만으로 저장하지 않고 취소하면 장착 목록도 그대로 둔다", async () => {
          const choice = button(shelf, cancelled);
          await expect(choice).toBeEnabled({ timeout: PREPARE });
          await activate(choice);
          await expect(confirm).toHaveAccessibleDescription(/인물을 원고에 저장해요.*초안이 있으면 이어서 열어요/u);
          const cancel = button(shelf, "취소");
          if (mobile) await activate(cancel);
          else {
            await expect(cancel).toBeFocused();
            await page.keyboard.press("Escape");
            await expect(choice).toBeFocused();
          }
          await expect(confirm).toBeHidden();
          await expect(choice).toHaveAttribute("aria-pressed", "false");
          await expect(panel.getByText("아직 장착된 소품이 없어요.", { exact: true })).toBeVisible();
          await expect(page.getByTestId("studio-bg3d-dialog").filter({ visible: true })).toHaveCount(0);
        });

        const saved = await test.step("다른 가구를 확정해 새 장면으로 보내고 원고에 적용한다", async () => {
          await activate(button(shelf, target));
          await expect(confirm).toHaveAccessibleDescription(new RegExp(target, "u"));
          await confirm.scrollIntoViewIfNeeded();
          await checkStudioToolLayout(page, info, "confirm-furniture", "#vrm-panel-body");
          await page.screenshot({ path: info.outputPath("confirm-furniture.png") });
          await activate(confirm);
          await expect(panel).toBeHidden({ timeout: PREPARE });
          const { dialog, assistant, actor, id } = await selectPair(page, activate, target);
          await checkStageAssistantLayout(page, info, "placed-furniture");
          await page.screenshot({ path: info.outputPath("placed-furniture.png") });
          const next = assistant.locator(".scene-assistant__primary");
          for (const step of ["frame", "finish"]) {
            await expect(next).toBeEnabled({ timeout: PREPARE });
            await activate(next);
            await expect(assistant).toHaveAttribute("data-step", step);
          }
          await test.step("현재 구도를 유지하며 톤과 선화를 바꾸고 선택한 선화로 원고에 적용한다", async () => {
            const cards = assistant.getByRole("region", { name: "작화 스타일" });
            const grid = cards.locator("[data-preview]");
            const selected = grid.getByRole("button", { pressed: true });
            const original = await selected.innerText();
            const compare = button(cards, "현재 구도 비교");
            await expect(compare).toBeEnabled({ timeout: PREPARE });
            await expect(grid).toHaveAttribute("data-preview", "sample");
            await expect(grid.locator(".scene-assistant__output-preview svg")).toHaveCount(4);
            await compare.scrollIntoViewIfNeeded();
            await checkStageAssistantLayout(page, info, "style-samples");
            await page.screenshot({ path: info.outputPath("style-samples.png") });
            await activate(compare);
            await expect(grid).toHaveAttribute("data-preview", "scene", { timeout: PREPARE });
            await expect(grid.locator("canvas")).toHaveCount(4);
            expect(await selected.innerText()).toBe(original);
            const copies = await grid.locator("canvas").evaluateAll(views => views.map(view => {
              if (!(view instanceof HTMLCanvasElement)) throw new Error("작화 카드가 없습니다.");
              const { width, height } = view;
              const pixels = view.getContext("2d")?.getImageData(0, 0, width, height).data;
              if (!pixels) throw new Error("작화 카드의 픽셀이 없습니다.");
              let visible = 0, opacity = 0, ink = 0;
              for (let i = 0; i < pixels.length; i += 4) {
                const alpha = pixels[i + 3];
                if (!alpha) continue;
                visible++;
                opacity += alpha;
                ink += alpha * (765 - pixels[i] - pixels[i + 1] - pixels[i + 2]);
              }
              return { width, height, visible, opacity, ink };
            }));
            for (const image of copies) {
              expect(Math.max(image.width, image.height)).toBe(256);
              expect(image.visible).toBeGreaterThan(0);
              expect(image.ink).toBeGreaterThan(0);
            }
            expect(new Set(copies.map(image => image.width + "×" + image.height)).size).toBe(1);
            expect(new Set(copies.map(image => image.ink)).size).toBe(4);
            expect(copies[3].opacity).toBeLessThan(copies[0].opacity);
            if (!mobile) await grid.scrollIntoViewIfNeeded();
            await expect(grid).toBeInViewport({ ratio: 0.98 });
            const choices = grid.getByRole("button");
            await expect(choices).toHaveCount(4);
            for (const option of await choices.all()) await expect(option).toBeInViewport({ ratio: 0.98 });
            const stored = await grid.locator("canvas").evaluateAll(views => views.map(view => (view as HTMLCanvasElement).toDataURL()));
            for (const name of ["톤 배경", "선화 가이드"]) {
              const option = button(grid, name);
              await activate(option);
              await expect(option).toHaveAttribute("aria-pressed", "true");
              await expect(grid).toHaveAttribute("data-preview", "scene");
              const same = await grid.locator("canvas").evaluateAll((views, originals) =>
                views.length === originals.length && views.every((view, i) =>
                  view instanceof HTMLCanvasElement && view.toDataURL() === originals[i]), stored);
              expect(same).toBe(true);
            }
            await checkStageAssistantLayout(page, info, "style-results");
            await page.screenshot({ path: info.outputPath("style-results.png") });
            await grid.screenshot({ path: info.outputPath("style-grid.png") });
            await activate(button(cards, "예시로 돌아가기"));
            await expect(grid).toHaveAttribute("data-preview", "sample");
            await expect(grid.locator("canvas")).toHaveCount(0);
            await expect(selected).toHaveAccessibleName("선화 가이드");
          });
          await expect(next).toBeEnabled({ timeout: PREPARE });
          await activate(next);
          await waitForStageInsertion(dialog, assistant, info);
          const result = await readStageSnapshot(page, info, "saved-furniture");
          const { snapshot, placement } = result;
          expect(actor).toBe("linked:" + snapshot.actorId);
          expect(snapshot.character).toMatchObject({ props: null, sceneProps: null });
          expect(snapshot.background.output).toMatchObject({
            line: { enabled: true, depthEnabled: true, depthOutlineOnly: true, textureLineEnabled: false },
            tone: { mode: "none" },
          });
          expect(snapshot.background.nodes).toHaveLength(1);
          const [node] = snapshot.background.nodes;
          expect(node).toMatchObject({ id, kind: "model", name: expect.stringContaining(target) });
          expect(node).not.toHaveProperty("handGrip");
          expect(node).not.toHaveProperty("parentId", expect.anything());
          const [x, , z] = node.transform.position;
          const radius = mobile ? 0.64 : 1.02;
          expect(Math.hypot(x - placement.position[0], z - placement.position[2])).toBeGreaterThan(radius);
          await saveDraft(page);
          return result;
        });

        await test.step("새 탭에서 같은 원고 인물과 가구를 각각 다시 선택한다", async () => {
          const fresh = await context.newPage();
          restored = fresh;
          await page.close();
          await prepare(fresh, url);
          await waitForStudioPageRestored(fresh, saved.sheet);
          await closeStageSheet(fresh, activate);
          expect((await readStageSnapshot(fresh, info, "restored-furniture")).snapshot).toEqual(saved.snapshot);
          await selectStudioLayerThroughNavigator(fresh, saved.snapshot.backgroundId);
          await closeStageSheet(fresh, activate);
          await openTool(fresh, "bg3d");
          const { actor, id } = await selectPair(fresh, activate, target);
          expect(actor).toBe("linked:" + saved.snapshot.actorId);
          expect(id).toBe(saved.snapshot.background.nodes[0].id);
          await fresh.screenshot({ path: info.outputPath("restored-furniture.png") });
        });
        assertClean();
      } finally {
        await restored?.close();
        await info.attach("furniture-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
