import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { readStageSnapshot } from "./helpers/studio-linked-stage";
import { verifyStageArtwork, withRestoredStageArchive } from "./helpers/studio-stage-artwork";
import {
  checkStageAssistantLayout, createStudioStageJourney, openStageFilters, PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";

const PEN = "#ff00cf";
const HAIR = "온실의 잔머리";
type Activate = (target: Locator) => Promise<void>;
const button = (root: Locator, name: string) => root.getByRole("button", { name, exact: true }).filter({ visible: true });
const workbench = (page: Page) => page.locator('[data-character-authoring-workbench="true"]');
const character = (page: Page) => page.locator('[data-character-shaper="true"]');
const stage = (page: Page) => page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
const preview = (assistant: Locator) => assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();

async function waitForLinkedActor(dialog: Locator, activate: Activate) {
  const assistant = await waitForStageAssistant(dialog, activate);
  // 엔진은 인물의 머리카락과 표면 펜선이 준비되기 전에도 카메라를 그릴 수 있다.
  await test.step("장면에 원고 인물의 외형과 촬영 연결이 반영됐다", async () => {
    const included = assistant.locator('[data-stage-character-capture="included"] [role="status"]');
    await expect(included).toHaveText("원고 인물 1명 포함", { timeout: PREPARE });
  });
  return assistant;
}

async function openWorkbench(page: Page, activate: Activate) {
  const room = character(page);
  const launcher = button(room, "캐릭터 세부 편집 열기");
  if (!await launcher.isVisible()) await activate(button(room, "편집 도구 펼치기"));
  await activate(launcher);
  const panel = workbench(page);
  await expect(panel).toBeVisible();
  return panel;
}

async function closeWorkbench(panel: Locator, activate: Activate) {
  await activate(button(panel, "캐릭터 세부 편집 닫기"));
  await expect(panel).toBeHidden();
}

async function addHair(page: Page, info: TestInfo, activate: Activate) {
  const panel = await openWorkbench(page, activate);
  await activate(panel.getByRole("tab", { name: "헤어 가닥", exact: true }));
  const editor = panel.getByRole("region", { name: "헤어 가이드 편집", exact: true });
  const add = button(editor, "그룹 추가");
  await expect(add).toBeEnabled({ timeout: PREPARE });
  // 그룹에서 폭을 먼저 다듬고 같은 가이드를 정수리 가닥으로 바꾼다.
  await activate(add);
  await editor.getByLabel("그룹 이름", { exact: true }).fill(HAIR);
  const width = editor.getByRole("spinbutton", { name: "가닥 폭 (cm)", exact: true });
  await width.fill("6.5");
  await width.blur();
  await expect(width).toHaveValue("6.5");
  const crown = button(editor, "정수리");
  await crown.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const locks = editor.getByRole("group", { name: "가닥 모양" });
  await expect(locks.getByRole("button")).toHaveCount(5);
  for (const pick of await locks.getByRole("button").all()) {
    const bounds = await pick.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({ path: info.outputPath("hair-shapes.png") });
  await activate(crown);
  const apply = button(editor, "헤어 적용");
  await expect(apply).toBeEnabled({ timeout: PREPARE });
  await expect(editor.getByRole("status").filter({ hasText: /1 가이드 · [1-9]\d* 삼각형/u })).toBeVisible();
  const sample = character(page).locator("[data-character-shaper-stage] canvas").first();
  await renderedStageSample(sample);
  const density = await sample.evaluate(node => {
    const { width, height } = node.getBoundingClientRect();
    const canvas = node as HTMLCanvasElement;
    return { width, height, pixels: [canvas.width, canvas.height], scale: canvas.width / width };
  });
  await info.attach("hair-density", { body: JSON.stringify(density), contentType: "application/json" });
  if (page.viewportSize()?.width === 375) {
    const adjust = editor.getByRole("combobox", { name: "미리보기에서 조절할 값" });
    await expect(adjust.locator("option")).toHaveCount(6);
    await expect(adjust).toBeInViewport({ ratio: 1 });
    await adjust.selectOption("baseWidth");
    const value = editor.locator("output");
    await expect(value).toHaveText("6.5 cm");
    for (const [name, result] of [["폭 +1cm", "7.5 cm"], ["폭 -1cm", "6.5 cm"]]) {
      const step = button(editor, name);
      await expect(step).toBeInViewport({ ratio: 1 });
      const size = await step.boundingBox();
      expect(Math.min(size?.width ?? 0, size?.height ?? 0)).toBeGreaterThanOrEqual(44);
      await activate(step);
      await expect(value).toHaveText(result);
      await expect(apply).toBeEnabled({ timeout: PREPARE });
      await renderedStageSample(sample);
      expect((await sample.boundingBox())?.height ?? 0).toBeGreaterThan(300);
    }
    expect(await panel.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    await expect(apply).toBeInViewport({ ratio: 1 });
  }
  await page.screenshot({ path: info.outputPath("hair-preview.png") });
  await activate(apply);
  await expect(apply).toBeDisabled();
  await expect(editor.getByLabel("그룹 이름", { exact: true })).toHaveValue(HAIR);
  await expect(width).toHaveValue("6.5");
  await expect(editor.locator("details select option")).toHaveCount(5);
  await closeWorkbench(panel, activate);
}

/** 포즈나 화면 비율에 따라 볼 위치가 바뀐다. 확대 화면에서 조작 버튼이 가리지 않은 연속된 피부색 구간을 고른다. */
async function cheek(canvas: Locator) {
  const png = await canvas.screenshot({ scale: "css" });
  return canvas.evaluate(async (element, encoded) => {
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    try {
      const { width, height } = image;
      const ctx = new OffscreenCanvas(width, height).getContext("2d");
      if (!ctx) throw new Error("얼굴 확대 화면의 픽셀을 읽지 못했어요.");
      ctx.drawImage(image, 0, 0);
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const bounds = element.getBoundingClientRect();
      const skin = (x: number, y: number) => {
        const index = (y * width + x) * 4;
        const [r, g, b] = [rgba[index], rgba[index + 1], rgba[index + 2]];
        return r >= 165 && g >= 100 && b >= 82 && r > g + 5 && r > b + 12 && g > b - 12;
      };
      let best: { x: number; y: number; length: number; score: number } | null = null;
      const left = Math.ceil(width * 0.24), right = Math.floor(width * 0.76);
      for (let y = Math.ceil(height * 0.32); y < height * 0.72; y += 2) {
        let start = left;
        for (let x = left; x <= right; x++) {
          if (x !== right && skin(x, y) && skin(x, y - 2) && skin(x, y + 2)) continue;
          const center = (x + start) / 2;
          const length = Math.min(height * 0.16, (x - start) * 0.74);
          start = x + 1;
          if (length < 12) continue;
          const score = length - Math.abs(center - width / 2) * 0.5 - Math.abs(y - height * 0.55);
          if (best && best.score >= score) continue;
          const px = bounds.x + (center - length / 2) * bounds.width / width;
          const py = bounds.y + y * bounds.height / height;
          const span = length * bounds.width / width;
          if ([0, 0.25, 0.5, 0.75, 1].every(t => document.elementFromPoint(px + span * t, py) === element)) {
            best = { x: px, y: py, length: span, score };
          }
        }
      }
      return best;
    } finally {
      image.close();
    }
  }, png.toString("base64"));
}

/** 고른 펜 색이 가로로 이어진 픽셀을 센다. 밝기·톤 매핑 차이와 가장자리의 반투명 픽셀을 허용한다. */
async function pinkRun(page: Page, png: Buffer) {
  return page.evaluate(async encoded => {
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    try {
      const { width, height } = image;
      const ctx = new OffscreenCanvas(width, height).getContext("2d");
      if (!ctx) throw new Error("펜선 픽셀을 확인하지 못했어요.");
      ctx.drawImage(image, 0, 0);
      const rgba = ctx.getImageData(0, 0, width, height).data;
      let longest = 0;
      for (let y = 0; y < height; y++) {
        let run = 0;
        for (let x = Math.floor(width * 0.12); x < width * 0.88; x++) {
          const i = 4 * (y * width + x);
          const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
          run = r > 145 && b > 115 && r - g > 70 && b - g > 45 && rgba[i + 3] > 128 ? run + 1 : 0;
          longest = Math.max(longest, run);
        }
      }
      return longest;
    } finally {
      image.close();
    }
  }, png.toString("base64"));
}

async function expectInk(canvas: Locator, previous = 0) {
  await expect.poll(async () => pinkRun(canvas.page(), await canvas.screenshot({ scale: "css" })), {
    timeout: 35_000, intervals: [450, 800, 1500],
    message: "실제 3D 화면에서 분홍색 펜선이 이어져 보여야 해요.",
  }).toBeGreaterThan(Math.max(2, previous + 1));
}

async function outlineControl(page: Page, activate: Activate) {
  const room = character(page);
  await activate(room.locator('[data-character-category="face"]'));
  await activate(room.locator('[data-character-subslot-tabs] [data-character-slot="face-shape"]'));
  const inspector = room.getByRole("tab", { name: "정밀 조절", exact: true });
  if (await inspector.getAttribute("aria-selected") !== "true") await activate(inspector);
  const section = room.getByTestId("shaper-inspector-material-section");
  if (!await section.isVisible()) await activate(room.getByText("웹툰 음영 · 외곽선 스타일", { exact: true }));
  const scale = section.getByRole("slider", { name: "외곽선 굵기 배율", exact: true });
  await expect(scale).toBeEnabled();
  await scale.scrollIntoViewIfNeeded();
  await expect(scale).toBeInViewport({ ratio: 0.95 });
  return scale;
}

async function showHighlights(page: Page, activate: Activate) {
  const room = character(page);
  await activate(room.locator('[data-character-category="face"]'));
  await activate(room.locator('[data-character-subslot-tabs] [data-character-slot="irises"]'));
  const inspector = room.getByRole("tab", { name: "정밀 조절", exact: true });
  if (await inspector.getAttribute("aria-selected") !== "true") await activate(inspector);
  const panel = room.getByTestId("shaper-eyeball-highlight-controls");
  if (!await panel.isVisible()) await activate(room.getByText("눈 하이라이트", { exact: true }));
  await expect(panel).toBeVisible();
  const toggle = panel.getByRole("switch", { name: /하이라이트 그리기/u });
  const heart = panel.locator('[data-eye-highlight-shape="heart-glint"]');
  const size = panel.getByRole("textbox", { name: "크기 값 입력", exact: true });
  const hidden = panel.getByRole("switch", { name: /모델 기본 하이라이트 숨기기/u });
  return { toggle, heart, size, hidden };
}

async function addHighlights(page: Page, info: TestInfo, activate: Activate) {
  const room = character(page);
  const canvas = room.locator("[data-character-shaper-stage] canvas").first();
  const original = await renderedStageSample(canvas);
  const { toggle, heart, size, hidden } = await showHighlights(page, activate);
  const back = room.locator('[data-character-detail-view="return"]');
  await expect(back).toBeVisible({ timeout: PREPARE });
  const cameras = room.getByRole("group", { name: "카메라 프리셋" });
  await expect(button(cameras, "얼굴 줌")).toHaveAttribute("aria-pressed", "true");
  const zoomed = await renderedStageSample(canvas, original, PREPARE);
  await expect(toggle).toBeEnabled({ timeout: PREPARE });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await activate(toggle);
  await activate(heart);
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  await size.fill("1.8");
  await size.press("Enter");
  await expect.poll(async () => Number(await size.inputValue())).toBe(1.8);
  const hideOriginal = await hidden.isEnabled();
  if (hideOriginal) await activate(hidden);
  await expect(hidden).toHaveAttribute("aria-checked", String(hideOriginal));
  await heart.scrollIntoViewIfNeeded();
  await checkStageAssistantLayout(page, info, "heart-glint", "character");
  await page.screenshot({ path: info.outputPath("heart-glint.png") });
  await activate(back);
  await expect(back).toBeHidden();
  await renderedStageSample(canvas, zoomed, PREPARE);
  // 복귀한 뒤 수치를 다시 조절해도 정밀 탭 진입으로 오인하지 않는다.
  await size.fill("1.7");
  await size.press("Enter");
  await expect.poll(async () => Number(await size.inputValue())).toBe(1.7);
  await size.fill("1.8");
  await size.press("Enter");
  await expect.poll(async () => Number(await size.inputValue())).toBe(1.8);
  await expect(back).toBeHidden();
  await page.screenshot({ path: info.outputPath("heart-glint-return.png") });
  await activate(character(page).getByRole("tab", { name: "프리셋", exact: true }));
  return hideOriginal;
}

async function drawInk(page: Page, info: TestInfo, mobile: boolean, activate: Activate) {
  const room = character(page);
  await activate(room.locator('[data-character-category="face"]'));
  await activate(room.locator('[data-character-subslot-tabs] [data-character-slot="face-shape"]'));
  const cameras = room.getByRole("group", { name: "카메라 프리셋" });
  await activate(button(cameras, "전신"));
  await activate(room.locator('[data-character-detail-view="inspect"]'));
  const back = room.locator('[data-character-detail-view="return"]');
  await expect(back).toBeVisible();
  await expect(button(cameras, "얼굴 줌")).toHaveAttribute("aria-pressed", "true");
  const canvas = room.locator("[data-character-shaper-stage] canvas").first();
  await renderedStageSample(canvas);
  const panel = await openWorkbench(page, activate);
  await activate(panel.getByRole("tab", { name: "3D 펜선", exact: true }));
  await expect(panel.getByText("3D 펜선 · 0획", { exact: true })).toBeVisible();
  const color = panel.getByLabel("3D 펜선 색", { exact: true });
  await activate(panel.getByRole("radio", { name: "직접 고른 색", exact: true }));
  await color.fill(PEN);
  await expect(color).toHaveValue(PEN);
  const width = panel.getByRole("slider", { name: /선 굵기/u });
  await width.fill("0.009");
  await expect(width).toHaveValue("0.009");
  for (const name of ["좌우 대칭", "마우스 필압 흉내"]) {
    const toggle = panel.getByRole("switch", { name, exact: true });
    if (await toggle.getAttribute("aria-checked") === "true") await activate(toggle);
  }
  await activate(panel.getByRole("switch", { name: "뷰포트에 그리기", exact: true }));
  await expect(panel).toHaveAttribute("data-drawing", "true");
  await page.screenshot({ path: info.outputPath("before-ink.png") });
  const previous = await pinkRun(page, await canvas.screenshot());
  await expect.poll(() => cheek(canvas), { timeout: 25_000, message: "그릴 수 있는 얼굴 표면을 찾습니다." }).not.toBeNull();
  const line = await cheek(canvas);
  if (!line) throw new Error("펜선을 그릴 때 얼굴이 가려졌어요.");
  await info.attach("stroke-position", { body: JSON.stringify(line), contentType: "application/json" });

  const touch = mobile && page.context().browser()?.browserType().name() === "chromium"
    ? await page.context().newCDPSession(page) : null;
  const point = (t: number) => ({
    x: line.x + line.length * t, y: line.y + Math.min(line.length * 0.15, 4) * Math.sin(Math.PI * t),
    id: 1, force: 0.9,
  });
  try {
    if (touch) await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0)] });
    else {
      await page.mouse.move(line.x, line.y);
      await page.mouse.down();
    }
    try {
      for (let step = 1; step <= 14; step++) {
        const next = point(step / 14);
        if (touch) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [next] });
        else await page.mouse.move(next.x, next.y);
      }
    } finally {
      if (touch) await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      else await page.mouse.up();
    }
  } finally {
    await touch?.detach();
  }
  await expect(panel.getByRole("status").filter({ hasText: /표면점을 저장/u })).toBeVisible({ timeout: PREPARE });
  await expectInk(canvas, previous);
  await activate(button(panel, "펜선 실행 취소"));
  await expect.poll(async () => pinkRun(page, await canvas.screenshot({ scale: "css" })), { timeout: PREPARE })
    .toBeLessThanOrEqual(previous + 1);
  await activate(button(panel, "펜선 다시 실행"));
  await expectInk(canvas, previous);
  await page.screenshot({ path: info.outputPath("ink-on-cheek.png") });
  await activate(button(panel, "그리기 종료"));
  await expect(panel.getByText("3D 펜선 · 1획", { exact: true })).toBeVisible();
  await closeWorkbench(panel, activate);
  await activate(back);
}

async function closeMobileInspector(page: Page, activate: Activate) {
  // 복원 직후에는 레이어 시트가 열린 상태일 수 있다. 시트를 닫아야 원고 메뉴도 터치할 수 있다.
  const sheet = page.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
  if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
  await expect(sheet).toBeHidden();
}

async function pickActor(assistant: Locator, location: string) {
  const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
  await expect(picker.locator("option:enabled")).toHaveCount(2, { timeout: PREPARE });
  await expect(picker.locator("option").filter({ hasText: location })).toHaveCount(1);
  const actor = picker.locator('option[value^="linked:"]');
  await expect(actor).toHaveCount(1);
  const key = await actor.getAttribute("value");
  if (!key) throw new Error("원고 배우를 선택할 수 없어요.");
  if (await picker.inputValue() !== key) await picker.selectOption(key);
  await expect(button(assistant.getByTestId("linked-cast-position"), "가로 +10 cm")).toBeEnabled({ timeout: PREPARE });
}

async function drawingSnapshot(page: Page, info: TestInfo, label: string, location: string, hideModelHighlight: boolean) {
  const saved = await readStageSnapshot(page, info, label);
  const { character, background } = saved.snapshot;
  expect(background.nodes).toHaveLength(1);
  expect(background.nodes[0].name).toContain(location);
  expect(character).toMatchObject({
    model: { source: "bundled" },
    characterDocumentId: expect.stringMatching(/^character:/u),
    characterDrawing: {
      version: 1, modelKey: character.model.id, tone: { outlineScale: 1.65, outlineColorHex: "#09090b" },
      eyeHighlight: {
        enabled: true, linked: true, hideModelHighlight,
        left: { shape: "heart-glint", size: 1.8 }, right: { shape: "heart-glint", size: 1.8 },
      },
      groom: { groups: [{ name: HAIR, visible: true, profile: { baseWidth: 0.065 },
        guides: [{ status: "valid", coordinateSpace: "anatomical-head",
          points: Array.from({ length: 5 }, () => expect.objectContaining({ position: expect.any(Array) })) }] }] },
      ink: [{ visible: true, strokes: [{
        status: "valid", meshAssetId: expect.any(String), topologyRevision: expect.any(String),
        style: { color: PEN, baseWidth: 0.009 }, anchors: expect.arrayContaining([expect.any(Array)]),
      }] }],
    },
  });
  return saved;
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  const location = mobile ? "유리온실" : "장미 온실 회랑";
  test.describe(width + "px 입체선과 헤어의 장면 배치", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("캐릭터에 한 가닥과 한 획을 그리고 온실에서 촬영한 뒤 원고를 다시 연다", async ({ page, context, browser, baseURL }, info) => {
      test.setTimeout(mobile ? 540_000 : 660_000);
      const { prepare, diagnostics, openTool, saveDraft, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      let current = page;
      try {
        await prepare(page, "/studio/draft/character-drawing-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        await openTool(page, "vrm3d");
        const room = character(page);
        const place = room.locator('[data-character-stage-placement="' + (mobile ? "dock" : "header") + '"]');
        await expect(place).toBeEnabled({ timeout: PREPARE });
        const guide = room.locator("[data-character-gesture-guide]");
        if (await guide.isVisible()) await activate(guide.getByRole("button", { name: "확인" }));
        await test.step("헤어 가이드 한 가닥을 편집하고 실제 메시를 확인해 확정", () => addHair(page, info, activate));
        await test.step("캐릭터 외곽선의 굵기를 바꾸고 컷에 보존", async () => {
          const scale = await outlineControl(page, activate);
          await expect(scale).toHaveValue("1");
          const proofer = room.getByTestId("shaper-inspector-material-section");
          const styles = proofer.getByRole("group", { name: "음영과 선 비교" });
          await expect(styles.getByRole("button")).toHaveCount(4);
          const noir = button(styles, "느와르 먹선 음영 스타일 적용");
          await activate(noir);
          await expect(noir).toHaveAttribute("aria-pressed", "true");
          await expect(scale).toHaveValue("1.45");
          await styles.scrollIntoViewIfNeeded();
          await page.screenshot({ path: info.outputPath("style-presets.png") });
          for (let i = 0; i < 4; i++) await scale.press("ArrowRight");
          await expect(scale).toHaveValue("1.65");
          await expect(noir).toHaveAttribute("aria-pressed", "false");
          await activate(button(proofer, "입체 보기"));
          await expect(scale).toBeDisabled();
          await activate(button(proofer, "웹툰 음영"));
          await expect(scale).toBeEnabled();
          await expect(scale).toHaveValue("1.65");
          const readout = room.getByTestId("shaper-inspector-material-readout");
          await expect(readout).toContainText("1.65×");
          await expect(readout).toContainText("#09090B");
          await scale.scrollIntoViewIfNeeded();
          await renderedStageSample(room.locator("[data-character-shaper-stage] canvas").first());
          await checkStageAssistantLayout(page, info, "character-tone", "character");
          await page.screenshot({ path: info.outputPath("character-tone.png") });
        });
        const hideOriginal = await test.step("양쪽 눈의 하트 하이라이트를 조절", () => addHighlights(page, info, activate));
        await test.step("확대한 얼굴 표면에 분홍색 펜선을 직접 그리기", () => drawInk(page, info, mobile, activate));
        await test.step("온실과 배우를 한 화면에 놓고 상반신 구도로 촬영", async () => {
          await expect(place).toBeEnabled({ timeout: PREPARE });
          await activate(place);
          await expect(room).toBeHidden({ timeout: PREPARE });
          const dialog = stage(page);
          const assistant = await waitForLinkedActor(dialog, activate);
          if (mobile) {
            const jump = button(assistant, "장소 찾기");
            await expect(jump).toBeEnabled({ timeout: PREPARE });
            await activate(jump);
            await assistant.getByRole("searchbox", { name: "배경 모델 검색" }).fill("유리온실");
            const garden = assistant.getByTestId("scene-assistant-env-asset-grid")
              .getByRole("button", { name: /햇살 드는 유리온실.*인물에 맞춰 배치/u });
            await expect(garden).toBeEnabled({ timeout: PREPARE });
            await activate(garden);
          } else {
            // ZIP에 원본을 함께 묶을 수 있는 웹툰 세트를 쓴다. 일반 배경의 파일 반출 제한은 그대로 유지한다.
            const library = assistant.getByTestId("webtoon-stage-library");
            await expect(library.getByRole("button", { name: "원고 인물 유지", exact: true })).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
            await openStageFilters(library, activate);
            await library.getByRole("searchbox", { name: "장면 검색" }).fill("유리 온실");
            const garden = library.getByTestId("webtoon-stage-add-rose-hall");
            await expect(garden).toBeEnabled({ timeout: PREPARE });
            await activate(garden);
          }
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await pickActor(assistant, location);
          await activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
          const upper = assistant.getByTestId("stage-portrait-shots").getByRole("button", { name: /상반신 담기$/u });
          await expect(upper).toBeEnabled({ timeout: PREPARE });
          await activate(upper);
          await expectInk(preview(assistant));
          await page.screenshot({ path: info.outputPath("greenhouse.png") });
          const primary = assistant.locator(".scene-assistant__primary");
          await activate(primary);
          await expect(assistant).toHaveAttribute("data-step", "finish");
          await expect(primary).toBeEnabled({ timeout: PREPARE });
          await activate(primary);
          await waitForStageInsertion(dialog, assistant, info);
        });

        const saved = await test.step("백업에서 가닥과 획 및 배경 연결을 확인하고 원고 저장", async () => {
          const result = await drawingSnapshot(page, info, "placed", location, hideOriginal);
          await page.screenshot({ path: info.outputPath("manuscript.png") });
          await saveDraft(page);
          const src = result.sheet.elements.find(item => item.id === result.snapshot.backgroundId)?.src;
          if (!src) throw new Error("촬영한 배경 레이어가 없어요.");
          if (!mobile) {
            await verifyStageArtwork(page, info, src, "greenhouse-artwork");
            const attachment = info.attachments.find(item => item.name === "greenhouse-artwork");
            const image = attachment?.body ?? (attachment?.path ? await readFile(attachment.path) : null);
            if (!image) throw new Error("프로젝트에 들어 있는 합성 PNG를 읽지 못했어요.");
            expect(await pinkRun(page, image)).toBeGreaterThan(3);
          } else if (src.startsWith("data:image/png;base64,")) {
            const png = Buffer.from(src.split("#")[0].slice("data:image/png;base64,".length), "base64");
            expect(await pinkRun(page, png)).toBeGreaterThan(3);
            await info.attach("greenhouse-artwork", { body: png, contentType: "image/png" });
          }
          return result;
        });

        const openSavedActor = async (source: Page, shot: string) => {
          await openTool(source, "bg3d");
          const assistant = await waitForLinkedActor(stage(source), activate);
          await activate(button(assistant, "2. 배치·포즈"));
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await pickActor(assistant, location);
          await expectInk(preview(assistant));
          await source.screenshot({ path: info.outputPath(shot) });
          await expect(assistant.locator("[data-stage-source-refresh]")).toHaveCount(0);
          const edit = button(assistant, "원본 캐릭터 편집");
          await expect(edit).toBeEnabled({ timeout: PREPARE });
          await test.step("원본 캐릭터 편집 버튼에 포인터가 닿는다", async () => {
            if (mobile) await edit.tap({ trial: true });
            else await edit.click({ trial: true });
          });
          await activate(edit);
          await expect(button(character(source), "저장하고 장면으로 돌아가기")).toBeEnabled({ timeout: PREPARE });
        };

        current = await context.newPage();
        await page.close();
        await test.step("새 페이지에서 저장된 원고를 열고 온실과 얼굴의 선을 확인", async () => {
          await prepare(current, url);
          await waitForStudioPageRestored(current, saved.sheet);
          await closeMobileInspector(current, activate);
          const restored = await drawingSnapshot(current, info, "restored", location, hideOriginal);
          expect(restored.snapshot).toEqual(saved.snapshot);
          await selectStudioLayerThroughNavigator(current, saved.snapshot.backgroundId);
          await closeMobileInspector(current, activate);
          await openSavedActor(current, "reopened-stage.png");
          const scale = await test.step("다시 연 얼굴에서 외곽선 조절을 연다", () => outlineControl(current, activate));
          await expect(scale).toHaveValue("1.65");
          await expect(character(current).getByTestId("shaper-inspector-material-readout")).toContainText("#09090B");
          await current.screenshot({ path: info.outputPath("reopened-tone.png") });
          const { toggle, heart, size, hidden } = await showHighlights(current, activate);
          await expect(toggle).toHaveAttribute("aria-checked", "true");
          await expect(heart).toHaveAttribute("aria-pressed", "true");
          await expect.poll(async () => Number(await size.inputValue())).toBe(1.8);
          await expect(hidden).toHaveAttribute("aria-checked", String(hideOriginal));
          await current.screenshot({ path: info.outputPath("reopened-glint.png") });
          const panel = await openWorkbench(current, activate);
          await activate(panel.getByRole("tab", { name: "헤어 가닥", exact: true }));
          const hair = panel.getByRole("region", { name: "헤어 가이드 편집", exact: true });
          await expect(hair.getByLabel("그룹 이름", { exact: true })).toHaveValue(HAIR);
          await expect(hair.getByRole("status").filter({ hasText: /1 가이드 · [1-9]\d* 삼각형/u })).toBeVisible({ timeout: PREPARE });
          await expect(hair.locator("details select option")).toHaveCount(5);
          await expect(hair.getByRole("spinbutton", { name: "가닥 폭 (cm)" })).toHaveValue("6.5");
          await current.screenshot({ path: info.outputPath("reopened-hair.png") });
          await activate(panel.getByRole("tab", { name: "3D 펜선", exact: true }));
          await expect(panel.getByText("3D 펜선 · 1획", { exact: true })).toBeVisible();
          await current.screenshot({ path: info.outputPath("reopened-ink.png") });
        });
        if (!mobile) {
          await current.close();
          await test.step("다른 작업실에서 ZIP을 복구해 가닥과 획이 그대로인 원본을 바로 편집한다", async () => {
            await withRestoredStageArchive(browser, info, "greenhouse-artwork", baseURL, prepare, saved.sheet, saved.snapshot.backgroundId, async fresh => {
              const restored = await drawingSnapshot(fresh, info, "portable", location, hideOriginal);
              expect(restored.snapshot.character).toEqual(saved.snapshot.character);
              expect(restored.snapshot.links).toEqual(saved.snapshot.links);
              await openSavedActor(fresh, "portable-stage.png");
            });
          });
        }
        assertClean();
      } catch (error) {
        if (!current.isClosed()) await current.screenshot({ path: info.outputPath("drawing-failure.png") });
        throw error;
      } finally {
        await info.attach("drawing-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
