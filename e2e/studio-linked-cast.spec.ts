import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { unzipSync } from "fflate";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";
import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { selectBg3dUiTask } from "./helpers/studio-bg3d-editor-ui-journey.mjs";
import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { GREETING_POSE, readLinkedScene, readStageSnapshot } from "./helpers/studio-linked-stage";
import { verifyStageArtwork, withRestoredStageArchive } from "./helpers/studio-stage-artwork";
import { changedArea, checkStageAssistantLayout, checkStagePanelEdges, createStudioStageJourney, frameSample, PREPARE, renderedStageSample, settledStageFrame, stageFrame, waitForStageAssistant } from "./helpers/studio-stage-journey";

/** 지면에 손가락을 댄 동안은 발점만 미리 보이고, 놓으면 하나의 이력이 생긴다. */
async function exerciseFloorPlacement(page: Page, info: TestInfo, mobile: boolean, assistant: Locator, actor: Locator,
  activate: (target: Locator) => Promise<void>) {
  const original = ["0 cm", "0 cm", "0°"];
  const values = actor.locator("strong");
  const view = assistant.getByRole("button", { name: "발 위치 지정", exact: true });
  const touch = mobile && page.context().browser()?.browserType().name() === "chromium"
    ? await page.context().newCDPSession(page) : null;
  try {
    await activate(assistant.getByRole("button", { name: "화면에서 발 위치 찍기", exact: true }));
    await expect(view).toBeFocused();
    await expect(view).toHaveCSS("touch-action", "none");
    const box = await view.boundingBox();
    if (!box) throw new Error("발 위치를 짚을 화면이 없습니다.");
    const x = box.x + box.width * 0.52, y = box.y + box.height * 0.8;
    const end = { x: box.x + box.width * 0.63, y: box.y + box.height * 0.86, id: 1 };
    if (touch) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [end] });
      const blocked = assistant.getByRole("status").filter({ hasText: "몸이 벽이나 가구에 걸려요" });
      await expect(blocked).toBeVisible();
      await expect(assistant.locator("[data-stage-foot-point]")).toHaveCount(0);
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect(view).toBeFocused();
      await expect(values).toHaveText(original);
      await expect(blocked).toBeVisible();
      await page.screenshot({ path: info.outputPath("floor-blocked.png") });
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [end] });
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...end, x: box.x + box.width * 0.4 }] });
      await expect(blocked).toHaveCount(0);
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 6 });
    }
    await expect(assistant.locator("[data-stage-foot-point]")).toBeVisible();
    await expect(values).toHaveText(original);
    await page.screenshot({ path: info.outputPath("floor-preview.png") });
    if (touch) await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    else await page.mouse.up();
    await expect(view).toHaveCount(0);
    await expect(values).not.toHaveText(original);
    const moved = await values.allTextContents();
    expect(moved[2]).toBe("0°");
    await page.screenshot({ path: info.outputPath("floor-moved.png") });
    const undo = assistant.getByRole("button", { name: "장면 실행 취소", exact: true });
    await activate(undo);
    await expect(values).toHaveText(original);
    await activate(assistant.getByRole("button", { name: "장면 다시 실행", exact: true }));
    await expect(values).toHaveText(moved);
    await activate(undo);
    await expect(values).toHaveText(original);
  } finally {
    await touch?.detach();
  }
}

/** 마우스와 터치가 똑같이 놓을 때만 배치를 확정하는지 원고 좌표로 확인한다. */
async function exercisePlanDrag(page: Page, info: TestInfo, mobile: boolean, actor: Locator, plan: Locator, dot: Locator) {
  const original = ["0 cm", "0 cm", "0°"];
  const grid = plan.locator("[data-stage-plan-grid]");
  await grid.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect(grid).toBeInViewport({ ratio: 0.98 });
  await expect(dot).toHaveAttribute("data-stage-plan-draggable", "true");
  await expect(dot).toHaveCSS("touch-action", "none");
  await expect(grid).not.toHaveCSS("touch-action", "none");
  const preview = plan.locator("[data-stage-plan-preview]");
  const status = plan.getByRole("status").filter({ hasText: /이동 [1-9]\d* cm/u });
  const values = actor.locator("strong");
  const touch = mobile && page.context().browser()?.browserType().name() === "chromium"
    ? await page.context().newCDPSession(page) : null;
  try {
    for (const action of ["block", "cancel", "move"]) {
      const cancel = action === "cancel";
      const point = await dot.boundingBox();
      if (!point) throw new Error("선택한 번호의 위치를 읽을 수 없습니다.");
      const x = point.x + point.width / 2, y = point.y + point.height / 2;
      // 화면 중앙과 번호의 소수점 오차에 관계없이 오른쪽 계선주와 왼쪽 빈 바닥을 각각 짚는다.
      const nextX = x + (action === "block" ? 61 : -38);
      const nextY = y + (action === "block" ? -33 : -12);
      if (touch) {
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: nextX, y: nextY, id: 1 }] });
      } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(nextX, nextY, { steps: 6 });
      }
      await expect(preview).toBeVisible();
      if (action === "block") {
        const blocked = plan.getByRole("status").filter({ hasText: "몸이 벽이나 가구에 걸려요" });
        await expect(preview).toHaveAttribute("data-blocked", "true");
        await expect(blocked).toBeVisible();
        await page.screenshot({ path: info.outputPath("plan-blocked.png") });
        if (touch) await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        else await page.mouse.up();
        await expect(preview).toHaveCount(0);
        await expect(blocked).toBeVisible();
        await expect.poll(async () => (await dot.boundingBox())?.y).toBeCloseTo(point.y, 0);
        await expect(values).toHaveText(original);
        await expect(dot).toHaveAttribute("aria-pressed", "true");
        continue;
      }
      await expect(preview).not.toHaveAttribute("data-blocked", "true");
      await expect(status).toBeVisible();
      await expect(values).toHaveText(original);
      if (!cancel) await page.screenshot({ path: info.outputPath("plan-drag.png") });
      if (touch) {
        await touch.send("Input.dispatchTouchEvent", { type: cancel ? "touchCancel" : "touchEnd", touchPoints: [] });
      } else {
        if (cancel) await page.keyboard.press("Escape");
        await page.mouse.up();
      }
      await expect(preview).toHaveCount(0);
      await expect(dot).toHaveAttribute("aria-pressed", "true");
      if (cancel) await expect(values).toHaveText(original);
      else await expect(values).toHaveText([/^-?[1-9]\d*0 cm$/u, /^-?[1-9]\d*0 cm$/u, "0°"]);
    }
  } finally {
    await touch?.detach();
  }
}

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

async function placeActorByLighthouse(page: Page, mobile: boolean, journey: ReturnType<typeof createStudioStageJourney>) {
  const { prepare, openTool, activate } = journey;
  const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
  await prepare(page, "/studio/draft/saved-frames-" + randomUUID() + "?workspace=draw");
  await openTool(page, "vrm3d");
  const place = page.locator('[data-character-stage-placement="' + (mobile ? "dock" : "header") + '"]');
  await expect(place).toBeEnabled({ timeout: PREPARE });
  await activate(place);
  const assistant = await waitForStageAssistant(dialog, activate);
  await activate(assistant.getByRole("button", { name: "장소 찾기", exact: true }));
  await assistant.getByRole("searchbox", { name: "배경 모델 검색" }).fill("붉은 등대");
  const fit = assistant.getByRole("button", { name: /붉은 등대와 방파제.*인물에 맞춰 배치/u });
  await expect(fit).toBeEnabled({ timeout: PREPARE });
  await activate(fit);
  await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
  return { dialog, assistant };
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
        await activate(assistant.getByRole("button", { name: "1. 장면 고르기", exact: true }));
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
        await exercisePlanDrag(page, info, mobile, actor, plan, dot);
        await checkStageAssistantLayout(page, info, "plan-drag");
        await activate(assistant.getByRole("button", { name: "장면 실행 취소", exact: true }));
        await expect(actor.locator("strong")).toHaveText(["0 cm", "0 cm", "0°"]);
        await expect.poll(async () => changedArea(beforeMove, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.025);
        await activate(planToggle);
        await expect(plan).toHaveCount(0);
        await exerciseFloorPlacement(page, info, mobile, assistant, actor, activate);
        const closeups = assistant.getByRole("group", { name: "선택 인물 확대" });
        const restore = assistant.getByRole("button", { name: "확대 전 구도로 돌아가기" });
        let previous = await renderedStageSample(canvas);
        for (const [part, filename] of [["얼굴", "face"], ["왼손", "left"], ["오른손", "right"]] as const) {
          await activate(closeups.getByRole("button", { name: part + " 크게 보기", exact: true }));
          await expect(restore).toBeVisible();
          await expect.poll(async () => changedArea(previous, await frameSample(canvas)), { timeout: PREPARE }).toBeGreaterThan(0.12);
          previous = await frameSample(canvas);
          await page.screenshot({ path: info.outputPath("linked-" + filename + ".png") });
        }
        const angle = assistant.getByRole("button", { name: "손등 맞춤", exact: true });
        await expect(angle).toHaveAttribute("aria-pressed", "true");
        await activate(angle);
        await expect(angle).toHaveAttribute("aria-pressed", "false");
        await expect.poll(async () => changedArea(previous, await frameSample(canvas)), { timeout: PREPARE }).toBeGreaterThan(0.12);
        await page.screenshot({ path: info.outputPath("hand-from-scene.png") });
        await activate(angle);
        await expect(angle).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(previous, await frameSample(canvas)), { timeout: PREPARE }).toBeLessThan(0.04);
        await checkStageAssistantLayout(page, info, "linked-close-up");
        await activate(restore);
        await expect(restore).toHaveCount(0);
        await expect(actor.locator("strong")).toHaveText(["0 cm", "0 cm", "0°"]);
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
        // 높이는 작업실이 발을 바닥에 맞추며 잰 몇 mm다. 가로 자리와 방향은 그대로여야 한다.
        expect(placement.position).toEqual([0, expect.closeTo(0, 2), 0]);
        expect(placement.rotationY).toBe(0);
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("정밀 편집의 출력 범위를 PNG와 여러 구도 저장에서 함께 확인하고 전체로 되돌린다", async ({ page, baseURL }, info) => {
      test.setTimeout(540_000);
      const journey = createStudioStageJourney(baseURL, mobile);
      const { activate, diagnostics, assertClean } = journey;
      try {
        const { dialog, assistant } = await placeActorByLighthouse(page, mobile, journey);
        await openStudioBg3dProfessionalMode(dialog, PREPARE);
        await selectBg3dUiTask(dialog, "layers");
        const summary = dialog.locator("summary").filter({ hasText: "이미지·LT 출력 객체" });
        await activate(summary);
        const selected = dialog.getByRole("radio", { name: "선택만", exact: true });
        if (await selected.isDisabled()) {
          const lighthouse = dialog.getByRole("treeitem").getByRole("button", { name: /^붉은 등대와 방파제 \d+$/u });
          await activate(lighthouse);
        }
        await expect(selected).toBeEnabled();
        await selected.check();
        await expect(selected).toBeChecked();
        await activate(dialog.getByRole("button", { name: mobile ? "간편" : "장면 도우미", exact: true }));
        await waitForStageAssistant(dialog, activate);
        await activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
        const frames = assistant.getByTestId("stage-saved-framing");
        await activate(frames.getByRole("button", { name: "현재 구도 저장" }));
        await expect(frames.getByRole("button", { name: /구도 불러오기$/u }).first()).toBeVisible();
        const mark = assistant.getByTestId("stage-framing-mark");
        await activate(mark);
        await activate(assistant.getByRole("button", { name: /구도 표시$/u, pressed: false }).first());
        await activate(mark);
        const all = assistant.getByRole("button", { name: "전체 객체로 변경", exact: true });
        const warning = /화면에 보이는 인물이나 소품이 빠질 수 있어요/u;
        await expect(all).toBeEnabled();
        await all.scrollIntoViewIfNeeded();
        await expect(assistant.getByTestId("stage-framing-export")).toHaveAccessibleDescription(warning);
        await checkStagePanelEdges(assistant);
        await checkStageAssistantLayout(page, info, "marked");
        await activate(assistant.getByRole("button", { name: "4. 작화 적용" }));
        const file = assistant.getByTestId("stage-shot-file-save");
        await all.scrollIntoViewIfNeeded();
        await expect(file).toHaveAccessibleDescription(warning);
        await checkStagePanelEdges(assistant);
        await checkStageAssistantLayout(page, info, "file");
        await all.focus();
        await all.press("Enter");
        await expect(all).toHaveCount(0);
        await expect(file).toBeFocused();
        await expect(file).not.toHaveAccessibleDescription(warning);
        await activate(assistant.getByRole("button", { name: "장면 실행 취소", exact: true }));
        await expect(all).toBeVisible();
        await expect(file).toHaveAccessibleDescription(warning);
        await activate(assistant.getByRole("button", { name: "장면 다시 실행", exact: true }));
        await expect(all).toHaveCount(0);
        await expect(file).not.toHaveAccessibleDescription(warning);
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("세로와 가로 구도를 각 비율로 내보내고 원고 편집을 취소해도 변경을 유지한다", async ({ page, baseURL }, info) => {
      test.setTimeout(540_000);
      const journey = createStudioStageJourney(baseURL, mobile);
      const { activate, diagnostics, assertClean, openTool } = journey;
      try {
        const { dialog, assistant } = await placeActorByLighthouse(page, mobile, journey);
        await activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
        const ratio = assistant.getByRole("combobox", { name: "삽입 비율" });
        const frames = assistant.getByTestId("stage-saved-framing");
        const save = frames.getByRole("button", { name: "현재 구도 저장" });
        const shots = frames.getByRole("button", { name: /구도 불러오기$/u });
        const portrait = assistant.getByTestId("stage-portrait-shots");
        await expect(save).toBeEnabled({ timeout: PREPARE });
        await ratio.selectOption({ label: "화면 맞춤" });
        // 고정 비율에서 화면 맞춤 컷을 다시 촬영할 때도 가이드의 바깥선까지 포함하지 않는다.
        const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        await expect.poll(() => canvas.evaluate(node => {
          const frame = node.closest('[data-testid="studio-bg3d-viewport"]')?.getBoundingClientRect();
          const area = node.getBoundingClientRect();
          return frame ? Math.max(Math.abs(frame.width - area.width), Math.abs(frame.height - area.height)) : Infinity;
        })).toBeLessThan(0.5);
        for (const [preset, shot] of [["9-16", /전신 담기$/u], ["16-9", /상반신 담기$/u]] as const) {
          await ratio.selectOption(preset);
          await expect(ratio).toHaveValue(preset);
          await activate(portrait.getByRole("button", { name: shot }));
          await activate(save);
        }
        await expect(shots).toHaveCount(2);
        await expect(shots.first()).toContainText("9:16");
        await expect(shots.last()).toContainText("16:9");
        await activate(shots.first());
        await expect(ratio).toHaveValue("9-16");
        await activate(assistant.getByRole("button", { name: "장면 실행 취소", exact: true }));
        await expect(ratio).toHaveValue("16-9");
        await activate(assistant.getByRole("button", { name: "장면 다시 실행", exact: true }));
        await expect(ratio).toHaveValue("9-16");
        const mark = assistant.getByTestId("stage-framing-mark");
        await activate(mark);
        const options = assistant.getByRole("button", { name: /구도 표시$/u, pressed: false });
        await expect(options).toHaveCount(2);
        await activate(options.last());
        await activate(options.first());
        await activate(mark);
        await activate(assistant.getByRole("button", { name: "2. 배치·포즈", exact: true }));
        await expect(assistant).toHaveAttribute("data-step", "arrange");
        await activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
        await expect(shots.first()).toHaveAttribute("data-framing-number", "001");
        await expect(shots.last()).toHaveAttribute("data-framing-number", "002");
        await expect(shots.first()).toHaveAttribute("aria-current", "true");
        await activate(frames.getByTestId("stage-framing-next"));
        await expect(ratio).toHaveValue("16-9");
        await expect(shots.last()).toHaveAttribute("aria-current", "true");
        const wideFrame = await settledStageFrame(canvas, { timeout: PREPARE });
        await activate(frames.getByTestId("stage-framing-previous"));
        await expect(ratio).toHaveValue("9-16");
        const tallFrame = await settledStageFrame(canvas, { previous: wideFrame.full, timeout: PREPARE });
        const zip = assistant.getByTestId("stage-framing-export");
        await expect(zip).toBeEnabled({ timeout: PREPARE });
        await shots.first().evaluate(button => button.scrollIntoView({ block: "center", behavior: "instant" }));
        await page.screenshot({ path: info.outputPath("two-crops.png") });
        await checkStagePanelEdges(assistant);
        await checkStageAssistantLayout(page, info, "two-crops");
        const [archive] = await Promise.all([
          page.waitForEvent("download", { timeout: 240_000 }),
          (async () => {
            await activate(zip);
            await expect(zip).not.toHaveAttribute("data-export-status", /^(?:pending|idle)$/u, { timeout: 240_000 });
            const alert = await assistant.getByRole("alert").allTextContents();
            expect(await zip.getAttribute("data-export-status"), alert.join(" ") || await zip.evaluate(button =>
              document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent ?? "구도 저장")).toBe("requested");
          })(),
        ]);
        const path = info.outputPath("frames.zip");
        await archive.saveAs(path);
        const files = unzipSync(await readFile(path));
        for (const [name, aspect] of [["001", 9 / 16], ["002", 16 / 9]] as const) {
          const image = files["shots/" + name + "/beauty.png"];
          if (!image) throw new Error(name + "번 컷에 PNG가 없습니다.");
          const png = Buffer.from(image);
          expect(png.readUInt32BE(0)).toBe(0x89504E47);
          const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
          expect(height).toBeGreaterThanOrEqual(720);
          expect(Math.abs(width - height * aspect)).toBeLessThanOrEqual(1);
          // 비율이 맞더라도 앞 컷의 카메라를 자르면 상반신 구도에서 얼굴이 잘린다.
          const shown = name === "001" ? tallFrame : wideFrame;
          const output = stageFrame(png);
          expect(changedArea(shown.full, output.full), name + "번 컷의 배경과 인물 배치").toBeLessThan(0.24);
          expect(changedArea(shown.center, output.center), name + "번 컷의 인물 크기").toBeLessThan(0.2);
        }
        await expect(ratio).toHaveValue("9-16");
        await activate(assistant.getByRole("button", { name: "4. 작화 적용" }));
        const insert = assistant.locator(".scene-assistant__primary");
        await activate(insert);
        await expect(assistant).toBeHidden({ timeout: PREPARE });
        const saved = await readStageSnapshot(page, info, "two-crops");
        expect(saved.snapshot.background).toMatchObject({
          output: { exportAspectRatio: 9 / 16 },
          shots: [{ output: { exportAspectRatio: 9 / 16 } }, { output: { exportAspectRatio: 16 / 9 } }],
        });
        await selectStudioLayerThroughNavigator(page, saved.snapshot.backgroundId);
        const sheet = page.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
        if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
        await openTool(page, "bg3d");
        const restored = await waitForStageAssistant(dialog, activate);
        await activate(restored.getByRole("button", { name: "3. 구도 잡기" }));
        await expect(ratio).toHaveValue("9-16");
        await activate(shots.last());
        await expect(ratio).toHaveValue("16-9");
        const close = dialog.locator("header").getByRole("button", { name: /^닫기/u });
        const [notice] = await Promise.all([
          page.waitForEvent("dialog", { timeout: 30_000 }).then(async prompt => {
            const message = prompt.message();
            await prompt.dismiss();
            return message;
          }),
          activate(close),
        ]);
        expect(notice).toContain("버리고 닫을까요");
        await expect(restored).toBeVisible();
        await expect(ratio).toHaveValue("16-9");
        await activate(restored.getByRole("button", { name: "4. 작화 적용" }));
        await activate(restored.getByRole("button", { name: "현재 컷에 다시 적용" }));
        await expect(restored).toBeHidden({ timeout: PREPARE });
        const updated = await readStageSnapshot(page, info, "two-crops-reopened");
        expect(updated.snapshot.background).toHaveProperty("output.exportAspectRatio", 16 / 9);
        expect(updated.placement).toEqual(saved.placement);
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("원고 밖 인물을 다시 담고 선화로 저장한 컷을 같은 설정으로 고친다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(420_000);
      const { prepare, openTool, saveDraft, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const dialog = (current: Page) => current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
      const finish = (host: Locator) => activate(host.getByRole("button", { name: "4. 작화 적용" }));
      const chooseLines = (host: Locator) => host.getByRole("button", { name: /선화 가이드/u });
      try {
        await prepare(page, "/studio/draft/ink-panel-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        await openTool(page, "vrm3d");
        const place = page.locator('[data-character-stage-placement="' + (mobile ? "dock" : "header") + '"]');
        await expect(place).toBeEnabled({ timeout: PREPARE });
        await activate(place);
        const assistant = await waitForStageAssistant(dialog(page), activate);
        await activate(assistant.getByRole("button", { name: "장소 찾기", exact: true }));
        await assistant.getByRole("searchbox", { name: "배경 모델 검색" }).fill("유리온실");
        const fit = assistant.getByRole("button", { name: /햇살 드는 유리온실.*인물에 맞춰 배치/u });
        await expect(fit).toBeEnabled({ timeout: PREPARE });
        await activate(fit);
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const actor = await selectActor(assistant, 2);
        const right = actor.getByRole("button", { name: "가로 +10 cm" });
        const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const undo = assistant.getByRole("button", { name: "장면 실행 취소", exact: true });
        const redo = assistant.getByRole("button", { name: "장면 다시 실행", exact: true });
        const frame = assistant.getByRole("button", { name: "3. 구도 잡기" });
        const figure = assistant.getByTestId("stage-portrait-shots").getByRole("button", { name: /전신 담기$/u });
        const align = assistant.getByRole("button", { name: "발밑에 장소 다시 맞추기" });
        for (let i = 0; i < 20; i++) await activate(right);
        await expect(actor.locator("strong").first()).toHaveText("200 cm");
        await activate(frame);
        await activate(figure);
        const adjusted = assistant.getByText("인물이 잘 보이도록 카메라 각도를 조정했어요.");
        await expect(adjusted).toBeVisible({ timeout: PREPARE });
        await expect(align).toHaveCount(0);
        await renderedStageSample(canvas);
        await adjusted.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("angle-clear.png") });
        await activate(undo);
        await expect(adjusted).toHaveCount(0);
        await activate(assistant.getByRole("button", { name: /^2\. /u }));
        await selectActor(assistant, 2);
        await expect(actor.locator("strong").first()).toHaveText("200 cm");
        for (let i = 0; i < 8; i++) await activate(right);
        await expect(actor.locator("strong").first()).toHaveText("280 cm");
        await finish(assistant);
        const insert = assistant.locator(".scene-assistant__primary");
        await expect(insert).toBeEnabled({ timeout: PREPARE });
        const [warning] = await Promise.all([
          page.waitForEvent("dialog", { timeout: 35_000 }).then(async prompt => {
            const message = prompt.message();
            await prompt.dismiss();
            return message;
          }),
          activate(insert),
        ]);
        expect(warning).toMatch(/원고 밖 인물.*루미/u);
        await expect(insert).toBeEnabled({ timeout: PREPARE });
        await activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
        await activate(figure);
        await expect(assistant.getByText("인물과 배경 물체가 겹쳐요.")).toBeVisible({ timeout: PREPARE });
        await expect(align).toBeEnabled();
        await align.scrollIntoViewIfNeeded();
        const overlapped = await renderedStageSample(canvas);
        await page.screenshot({ path: info.outputPath("desk-overlap.png") });
        await checkStageAssistantLayout(page, info, "desk-overlap");
        await activate(align);
        await expect(assistant.getByText("인물과 구도를 유지하고 장소만 옮겼어요.")).toBeVisible();
        const clear = await renderedStageSample(canvas, overlapped);
        await page.screenshot({ path: info.outputPath("desk-clear.png") });
        await activate(undo);
        await expect.poll(async () => changedArea(overlapped, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
        await activate(redo);
        await expect.poll(async () => changedArea(clear, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
        await finish(assistant);
        await activate(chooseLines(assistant));
        await expect(chooseLines(assistant)).toHaveAttribute("aria-pressed", "true");
        await activate(insert);
        await expect(assistant).toBeHidden({ timeout: PREPARE });
        const saved = await readStageSnapshot(page, info, "after-cancel");
        expect(saved.placement.position).toEqual([2.8, expect.closeTo(0, 2), 0]);
        expect(saved.snapshot.background).toMatchObject({ output: { line: { enabled: true }, tone: { mode: "none" } } });
        await saveDraft(page);
        await page.close();
        const reopened = await context.newPage();
        await prepare(reopened, url);
        await waitForStudioPageRestored(reopened, saved.sheet);
        await selectStudioLayerThroughNavigator(reopened, saved.snapshot.backgroundId);
        const sheet = reopened.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
        if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
        await openTool(reopened, "bg3d");
        const restored = await waitForStageAssistant(dialog(reopened), activate);
        await finish(restored);
        await expect(chooseLines(restored)).toHaveAttribute("aria-pressed", "true");
        await chooseLines(restored).scrollIntoViewIfNeeded();
        await reopened.screenshot({ path: info.outputPath("ink-ready.png") });
        await checkStageAssistantLayout(reopened, info, "ink-ready");
        await activate(restored.getByRole("button", { name: "현재 컷에 다시 적용" }));
        await expect(restored).toBeHidden({ timeout: PREPARE });
        const updated = await readStageSnapshot(reopened, info, "ink-restored");
        expect(updated.snapshot.background).toHaveProperty("output.line.enabled", true);
        expect(updated.snapshot.background).toHaveProperty("output.tone.mode", "none");
        expect(updated.placement).toEqual(saved.placement);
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
