import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { GREETING_POSE, readLinkedScene, readStageSnapshot } from "./helpers/studio-linked-stage";
import { verifyStageArtwork, withRestoredStageArchive } from "./helpers/studio-stage-artwork";
import { changedArea, checkStageAssistantLayout, createStudioStageJourney, frameSample, PREPARE, renderedStageSample, waitForStageAssistant } from "./helpers/studio-stage-journey";

async function selectActor(assistant: Locator, count = 3) {
  const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
  await expect(picker.locator("option:enabled")).toHaveCount(count);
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

    test("내 인물의 양발에 온실을 맞추고 카메라를 유지해 등대로 바꾼다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, diagnostics, openTool, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/linked-place-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        const character = page.locator('[data-character-shaper="true"]');
        const place = character.locator('[data-character-stage-placement="' + (mobile ? "dock" : "header") + '"]');
        await expect(place).toBeEnabled({ timeout: PREPARE });
        await activate(place);
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        const jump = assistant.getByRole("button", { name: "장소 찾기", exact: true });
        await expect(jump).toBeEnabled({ timeout: PREPARE });
        const preview = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        // 회색 바닥의 중앙에서 기본 인물의 갈색 머리와 검은 신발 사이 높이를 측정한다.
        await expect.poll(async () => {
          const frame = await frameSample(preview);
          let top = 32, bottom = -1;
          for (let y = 0; y < 32; y++) {
            for (let x = 17; x <= 30; x++) {
              const i = (48 * y + x) * 4;
              if (frame[i] - frame[i + 2] > 25) top = Math.min(top, y);
              if (Math.max(frame[i], frame[i + 1], frame[i + 2]) < 90) bottom = Math.max(bottom, y);
            }
          }
          return (bottom - top + 1) / 32;
        }, { timeout: 25_000, message: "첫 화면에 캐릭터가 전신으로 보입니다." }).toBeGreaterThan(0.48);
        await page.screenshot({ path: info.outputPath("fit-opening.png") });
        await checkStageAssistantLayout(page, info, "fit-opening");
        await activate(jump);
        const search = assistant.getByRole("searchbox", { name: "배경 모델 검색" });
        const grid = assistant.getByTestId("scene-assistant-env-asset-grid");
        const automatic = assistant.getByRole("button", { name: "인물에 맞춤", exact: true });
        await expect(automatic).toHaveAttribute("aria-pressed", "true");
        await search.fill("유리온실");
        const garden = grid.getByRole("button", { name: /햇살 드는 유리온실.*인물에 맞춰 배치/ });
        await expect(garden).toBeEnabled({ timeout: PREPARE });
        await garden.scrollIntoViewIfNeeded();
        if (mobile) {
          const panel = assistant.locator(".scene-assistant__panel");
          await expect.poll(async () => {
            const [frame, tools] = await Promise.all([preview.boundingBox(), panel.boundingBox()]);
            return frame && tools ? Math.min(frame.height, tools.y - frame.y) : 0;
          }).toBeGreaterThan(100);
        }
        await page.screenshot({ path: info.outputPath("fit-menu.png") });
        await checkStageAssistantLayout(page, info, "fit-menu");
        await activate(garden);
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        await expect(dialog.getByRole("button", { name: "이 위치에 배치" })).toHaveCount(0);
        const object = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
        const rows = object.locator("option:enabled");
        await expect(rows).toHaveCount(2);
        const original = await rows.allTextContents();
        const greenhouse = rows.filter({ hasText: "유리온실" });
        const room = await greenhouse.getAttribute("value");
        if (!room) throw new Error("온실이 장면에 없습니다.");
        await object.selectOption(room);
        const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const before = await renderedStageSample(canvas);
        await page.screenshot({ path: info.outputPath("fit-garden.png") });
        await activate(assistant.getByRole("button", { name: "1. 시작점 선택", exact: true }));
        await activate(assistant.locator('[data-scene-goal="background"]'));
        await expect(jump).toBeEnabled({ timeout: PREPARE });
        await activate(jump);
        await activate(assistant.getByRole("button", { name: "선택한 장소 바꾸기", exact: true }));
        await expect(assistant.getByText(/원고 인물과 카메라는 그대로/)).toBeVisible();
        await search.fill("붉은 등대");
        await activate(grid.getByRole("button", { name: /붉은 등대와 방파제.*이 장소로 바꾸기/ }));
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const expand = assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true });
        if (await expand.isVisible()) await activate(expand);
        await expect(rows).toHaveCount(2);
        await expect(rows.filter({ hasText: "등대" })).toHaveCount(1);
        const after = await renderedStageSample(canvas, before);
        await page.screenshot({ path: info.outputPath("fit-coast.png") });
        await activate(assistant.getByRole("button", { name: "장면 실행 취소", exact: true }));
        await expect.poll(async () => changedArea(before, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
        expect(await rows.allTextContents()).toEqual(original);
        await activate(assistant.getByRole("button", { name: "장면 다시 실행", exact: true }));
        await expect.poll(async () => changedArea(after, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
        const actor = await selectActor(assistant, 2);
        await expect(actor.locator("strong")).toHaveText(["0 cm", "0 cm", "0°"]);
        await checkStageAssistantLayout(page, info, "fit-coast");
        const planToggle = assistant.getByRole("button", { name: "위에서 배치", exact: true });
        await activate(planToggle);
        const plan = assistant.getByRole("group", { name: "위에서 본 장면" });
        const dot = plan.getByRole("button", { name: /평면에서 .*원고 인물 선택/u });
        await expect(dot).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
        await activate(plan.getByRole("button", { name: /평면에서 .*등대.* 선택/u }));
        await expect(actor).toHaveCount(0);
        await activate(dot);
        await expect(actor).toBeVisible();
        const right = plan.getByRole("button", { name: "화면 오른쪽으로 10 cm", exact: true });
        const beforeMove = await renderedStageSample(canvas);
        await activate(right);
        await expect(actor.locator("strong")).toHaveText(["10 cm", "0 cm", "0°"]);
        await expect.poll(async () => changedArea(beforeMove, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.008);
        await expect(plan.locator("[data-stage-plan-grid]")).toBeInViewport({ ratio: 0.98 });
        await expect(right).toBeInViewport({ ratio: 0.98 });
        await page.screenshot({ path: info.outputPath("overhead-move.png") });
        await checkStageAssistantLayout(page, info, "overhead-move");
        await activate(assistant.getByRole("button", { name: "장면 실행 취소", exact: true }));
        await expect(actor.locator("strong")).toHaveText(["0 cm", "0 cm", "0°"]);
        await expect.poll(async () => changedArea(beforeMove, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.025);
        await activate(planToggle);
        await expect(plan).toHaveCount(0);
        // 휴대폰에서는 평면도를 접어 동일한 화면 비율로 돌아온 뒤 원래 컷과도 비교한다.
        await expect.poll(async () => changedArea(after, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
        for (const step of ["frame", "finish"]) {
          await activate(assistant.locator(".scene-assistant__primary"));
          await expect(assistant).toHaveAttribute("data-step", step);
        }
        const primary = assistant.locator(".scene-assistant__primary");
        await expect(primary).toBeEnabled({ timeout: PREPARE });
        await activate(primary);
        await expect(assistant).toBeHidden({ timeout: PREPARE });
        const { snapshot, placement } = await readStageSnapshot(page, info, "fit-inserted");
        expect(snapshot.background.nodes).toHaveLength(1);
        expect(snapshot.background.nodes[0].name).toMatch(/등대/);
        expect(snapshot.background.camera.fovDegrees).toBeCloseTo(40);
        expect(placement.position).toEqual([0, 0, 0]);
        expect(placement.rotationY).toBe(0);
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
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
