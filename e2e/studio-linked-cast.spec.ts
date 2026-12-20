import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { GREETING_POSE, readLinkedScene } from "./helpers/studio-linked-stage";
import { verifyStageArtwork, withRestoredStageArchive } from "./helpers/studio-stage-artwork";
import { changedArea, checkStageAssistantLayout, createStudioStageJourney, frameSample, PREPARE, waitForStageAssistant } from "./helpers/studio-stage-journey";

async function selectActor(assistant: Locator) {
  const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
  await expect(picker.locator("option:enabled")).toHaveCount(3);
  const actor = picker.locator('option[value^="linked:"]');
  await expect(actor).toHaveCount(1);
  await expect(actor).toContainText("원고 인물");
  const key = await actor.getAttribute("value");
  if (!key) throw new Error("원고 인물 식별자가 없습니다.");
  if (await picker.inputValue() !== key) await picker.selectOption(key);
  const position = assistant.getByTestId("linked-cast-position");
  await expect(position.getByRole("button", { name: "가로 +10 cm" })).toBeEnabled({ timeout: PREPARE });
  return position;
}

async function comparePortraits(assistant: Locator, info: TestInfo, activate: (target: Locator) => Promise<void>) {
  const group = assistant.getByTestId("stage-portrait-shots");
  const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
  await expect(group.getByRole("button")).toHaveCount(4);
  await expect(assistant.getByTestId("stage-dialogue-shots")).toHaveCount(0);
  await group.scrollIntoViewIfNeeded();
  await checkStageAssistantLayout(assistant.page(), info, "portrait");
  const frames = [await frameSample(canvas)];
  for (const [label, file] of [["얼굴", "face"], ["상반신", "waist"], ["전신", "full"], ["얼굴과 손", "emotion"]]) {
    const before = frames[frames.length - 1];
    await activate(group.getByRole("button", { name: new RegExp(label + " 담기$") }));
    await expect(group.getByRole("status")).toHaveCount(0);
    await expect.poll(async () => changedArea(before, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.12);
    frames.push(await frameSample(canvas));
    await assistant.page().screenshot({ path: info.outputPath(file + ".png") });
  }
  for (const previous of frames.slice(0, -1).reverse()) {
    await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
    await expect.poll(async () => changedArea(previous, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
  }
}

async function readStreet(page: Page, info: TestInfo, label: string) {
  const saved = await readLinkedScene(page, info, label);
  expect(saved.placement.position[0]).toBeCloseTo(0.1, 4);
  const { background, links } = saved.snapshot;
  expect(background.nodes).toHaveLength(2);
  expect(background.nodes.every(node => node.kind === "model")).toBe(true);
  expect(background.nodes.map(node => node.name).sort()).toEqual(["노을 정류장 1", "달빛 자판기 1"]);
  expect(background.background).toMatchObject({ skyPresetId: "apricot", stageScenery: "street" });
  expect(background.camera.fovDegrees).toBeCloseTo(31);
  [0.075, 1.24, 0.02].forEach((coord, index) => expect(background.camera.target[index]).toBeCloseTo(coord, 4));
  const [actor] = links.stages[0].characters;
  expect(actor.placement.rotationY).toBeCloseTo(Math.PI / 12, 4);
  expect(actor.placement.position[2]).toBeCloseTo(-0.1, 4);
  return saved;
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 원고 인물의 장면 배치", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("직접 만든 인물에 장소만 더하고 배치를 되돌린 뒤 원고에서 다시 연다", async ({ page, context, browser, baseURL }, info) => {
      test.setTimeout(mobile ? 540_000 : 720_000);
      const { prepare, diagnostics, openTool, saveDraft, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      const editor = (current: Page) => waitForStageAssistant(current.getByTestId("studio-bg3d-dialog").filter({ visible: true }), activate);
      try {
        await prepare(page, "/studio/draft/linked-cast-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        await test.step("얼굴과 인사 포즈를 선택하고 배경 작업으로 넘긴다", async () => {
          await openTool(page, "vrm3d");
          const shaper = page.locator('[data-character-shaper="true"]');
          const dock = shaper.locator('[data-character-dock-action="place-bg3d"]');
          const top = shaper.getByRole("button", { name: "장면에 배치", exact: true });
          const place = mobile ? dock : top;
          await expect(shaper.locator('a[href="/studio/bg3d"]')).toHaveCount(0);
          await expect(top).toHaveCount(mobile ? 0 : 1);
          await expect(shaper.locator("[data-character-shaper-stage] canvas").first()).toBeVisible({ timeout: PREPARE });
          await expect(place).toBeEnabled({ timeout: PREPARE });
          for (const [category, slot, preset] of [["face", "face-shape", "oval"], ["pose", "pose", GREETING_POSE]]) {
            await activate(shaper.locator('[data-character-category="' + category + '"]'));
            await activate(shaper.locator('[data-character-subslot-tabs] [data-character-slot="' + slot + '"]'));
            const card = shaper.locator('[data-character-slot-card="' + slot + ":" + preset + '"]');
            await activate(card);
            await expect(card).toHaveAttribute("aria-pressed", "true");
            await expect(place).toBeEnabled({ timeout: PREPARE });
          }
          if (!mobile) await page.mouse.move(0, 0);
          await page.screenshot({ path: info.outputPath("character.png") });
          await activate(place);
          await expect(shaper).toBeHidden({ timeout: PREPARE });
        });
        const assistant = await editor(page);
        const primary = assistant.locator(".scene-assistant__primary");
        await test.step("원고 인물은 그대로 두고 정류장과 자판기만 추가한다", async () => {
          await expect(assistant).toHaveAttribute("data-step", "choose");
          const library = assistant.getByTestId("webtoon-stage-library");
          await expect(library.getByRole("button", { name: "원고 인물 유지", exact: true })).toHaveAttribute("aria-pressed", "true");
          await expect(library.getByText(/작업실에서 만든 인물/)).toBeVisible({ timeout: PREPARE });
          const add = library.getByTestId("webtoon-stage-add-last-bus");
          await add.scrollIntoViewIfNeeded();
          await page.screenshot({ path: info.outputPath("choose.png") });
          await checkStageAssistantLayout(page, info, "choose");
          await activate(add);
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await expect(primary).toBeEnabled({ timeout: PREPARE });
        });
        await test.step("가로·깊이·방향을 조절한 뒤 방향만 되돌리고 다시 적용한다", async () => {
          await activate(assistant.getByRole("button", { name: "내 인물 조정", exact: true }));
          const selection = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
          await expect(selection).toHaveValue(/^linked:/u);
          await expect(selection).toBeFocused();
          const position = await selectActor(assistant);
          const turn = position.locator("strong").last();
          for (const name of ["가로 +10 cm", "깊이 -10 cm", "회전 +15°"]) {
            await activate(position.getByRole("button", { name, exact: true }));
          }
          await expect(position.locator("strong")).toHaveText(["10 cm", "-10 cm", "15°"]);
          await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
          await expect(turn).toHaveText("0°");
          await activate(assistant.getByRole("button", { name: "장면 다시 실행" }));
          await expect(turn).toHaveText("15°");
          await position.scrollIntoViewIfNeeded();
          await page.screenshot({ path: info.outputPath("joined.png") });
          await checkStageAssistantLayout(page, info, "joined");
        });
        const captured = await test.step("장면을 캡처하고 원본 모델과 연결을 확인한다", async () => {
          for (const step of ["frame", "finish"]) {
            await activate(primary);
            await expect(assistant).toHaveAttribute("data-step", step);
            await expect(primary).toBeEnabled({ timeout: PREPARE });
            if (step === "frame") await comparePortraits(assistant, info, activate);
          }
          await page.screenshot({ path: info.outputPath("finish.png") });
          await activate(primary);
          await expect(assistant).toBeHidden({ timeout: PREPARE });
          const saved = await readStreet(page, info, "captured");
          await page.screenshot({ path: info.outputPath("manuscript.png") });
          await saveDraft(page);
          if (!mobile) {
            const layer = saved.sheet.elements.find(item => item.id === saved.snapshot.backgroundId);
            if (!layer?.src) throw new Error("원고의 장면 레이어가 없습니다.");
            await verifyStageArtwork(page, info, layer.src, "street");
          }
          return saved;
        });
        await page.close();
        const reopened = await context.newPage();
        await test.step("다시 연 원고에서 같은 인물의 세 좌표를 편집할 수 있다", async () => {
          await prepare(reopened, url);
          await waitForStudioPageRestored(reopened, captured.sheet);
          await selectStudioLayerThroughNavigator(reopened, captured.snapshot.backgroundId);
          const sheet = reopened.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
          const restored = await readStreet(reopened, info, "restored");
          expect(restored.snapshot).toEqual(captured.snapshot);
          await openTool(reopened, "bg3d");
          const scene = await editor(reopened);
          await expect(scene).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          const position = await selectActor(scene);
          await expect(position.locator("strong")).toHaveText(["10 cm", "-10 cm", "15°"]);
          await position.scrollIntoViewIfNeeded();
          await reopened.screenshot({ path: info.outputPath("restored.png") });
        });
        if (!mobile) {
          await reopened.close();
          await test.step("빈 작업실에서 프로젝트 백업만으로 장면을 다시 편집", async () => {
            await withRestoredStageArchive(browser, info, "street", baseURL, prepare, captured.sheet, captured.snapshot.backgroundId, async fresh => {
              const imported = await readStreet(fresh, info, "portable");
              expect(imported.snapshot.character).toEqual(captured.snapshot.character);
              expect(imported.snapshot.links).toEqual(captured.snapshot.links);
              await openTool(fresh, "bg3d");
              const position = await selectActor(await editor(fresh));
              await expect(position.locator("strong")).toHaveText(["10 cm", "-10 cm", "15°"]);
            });
          });
        }
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
