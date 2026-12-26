import { createHash, randomUUID } from "node:crypto";
import { buffer } from "node:stream/consumers";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioMainMenu, selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";
import { enabledStudioHistoryControl } from "../scripts/lib/studio-verify-history-controls.mts";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { downloadStudioProjectBackup } from "./helpers/studio-project-backup";
import {
  checkStageAssistantLayout, createStudioStageJourney, openStageFilters, PREPARE, renderedStageSample,
  waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";

import type { WebtoonScene } from "./helpers/studio-webtoon-scene";

type Journey = ReturnType<typeof createStudioStageJourney>;
type Layer = {
  id: string; type: string; x: number; y: number; width: number; height: number;
  groupId?: string; frameClipId?: string; src?: string; hidden?: boolean;
  bg3dScene?: WebtoonScene; bg3dLtBundleId?: string; bg3dLtRole?: string; vrmScene?: { model: { id: string } };
};
type Sheet = Record<string, unknown> & {
  id: string; canvasH: number; elements: Layer[]; groups?: { id: string }[];
  shared3dStage?: {
    stages: {
      id: string; background: { bundleId: string }; capturePolicy: string;
      characters: { elementId: string; placement: { position: number[]; rotationY: number } }[];
    }[];
    visibilityReceipts: { elementId: string }[];
  };
};

/** 원고 백업에서만 읽는다. 여러 장면의 PNG를 반복해서 들고 있지 않도록 같은 바이트를 같은 해시로 비교한다. */
async function manuscript(page: Page, info: TestInfo, label: string) {
  const file = await downloadStudioProjectBackup(page, info, label);
  const stream = await file.createReadStream();
  if (!stream) throw new Error("원고 백업을 읽지 못했습니다.");
  const backup: { payload: { data: { currentPageId: string; pagesList: Sheet[] } } } =
    JSON.parse((await buffer(stream)).toString("utf8"), (key, value: unknown) => {
      if (key !== "src" || typeof value !== "string") return value;
      const prefix = "data:image/png;base64,";
      return value.startsWith(prefix)
        ? "sha256:" + createHash("sha256").update(value.slice(prefix.length), "base64").digest("hex")
        : value.replace(/^studio-opfs-cas:/u, "");
    });
  const { currentPageId, pagesList } = backup.payload.data;
  const sheet = pagesList.find(item => item.id === currentPageId);
  if (!sheet) throw new Error("백업에 편집 중이던 페이지가 없습니다.");
  const ids = sheet.elements.map(item => item.id);
  expect(new Set(ids).size).toBe(ids.length);
  await info.attach(label, { contentType: "application/json", body: JSON.stringify({
    currentPageId, height: sheet.canvasH, groups: sheet.groups, stage: sheet.shared3dStage,
    layers: sheet.elements.map(({ id, type, x, y, width, height, groupId, frameClipId, bg3dLtBundleId, bg3dLtRole, bg3dScene }) =>
      ({ id, type, x, y, width, height, groupId, frameClipId, bg3dLtBundleId, bg3dLtRole, camera: bg3dScene?.camera })),
  }, null, 2) });
  return { sheet, pageIds: pagesList.map(item => item.id) };
}

const cuts = (sheet: Sheet) => sheet.elements.filter(item => item.type === "frame");
const picker = (assistant: Locator) => assistant.getByRole("combobox", { name: "장면을 넣을 곳", exact: true });
const primary = (assistant: Locator) => assistant.locator(".scene-assistant__primary");
const viewport = (assistant: Locator) => assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();

function sceneBundle(sheet: Sheet, except?: string) {
  const anchors = sheet.elements.filter(layer => layer.bg3dScene && layer.id !== except);
  expect(anchors).toHaveLength(1);
  const [anchor] = anchors;
  if (!anchor?.bg3dScene || !anchor.bg3dLtBundleId || !anchor.groupId) throw new Error("3D 원본이나 레이어 묶음이 없습니다.");
  const group = sheet.groups?.find(item => item.id === anchor.groupId);
  const stage = sheet.shared3dStage?.stages.find(item => item.background.bundleId === anchor.bg3dLtBundleId);
  if (!group || !stage) throw new Error("컷의 레이어 그룹과 3D 장면 연결이 일치하지 않습니다.");
  const layers = sheet.elements.filter(item => item.bg3dLtBundleId === anchor.bg3dLtBundleId);
  for (const layer of layers) {
    expect(layer.groupId).toBe(group.id);
    expect(layer.src).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect([layer.x, layer.y, layer.width, layer.height]).toEqual([anchor.x, anchor.y, anchor.width, anchor.height]);
  }
  return { anchor, group, layers, stage, scene: anchor.bg3dScene };
}

function fillsCut(layers: Layer[], frame: Layer) {
  for (const layer of layers) {
    expect(layer.x + layer.width / 2).toBeCloseTo(frame.x + frame.width / 2, 2);
    expect(layer.y + layer.height / 2).toBeCloseTo(frame.y + frame.height / 2, 2);
    expect(layer.width).toBeGreaterThanOrEqual(frame.width);
    expect(layer.height).toBeGreaterThanOrEqual(frame.height);
    // 같은 중심에서 적당히 넘치는 배경은 원고가 자동으로 자른다. 그보다 크면 명시적인 컷 연결이 필요하다.
    if (layer.frameClipId !== undefined || layer.width > frame.width * 1.4 || layer.height > frame.height * 1.4) {
      expect(layer.frameClipId).toBe(frame.id);
    }
  }
}

type Snapshot = Awaited<ReturnType<typeof manuscript>>;
function checkCopy(before: Snapshot, after: Snapshot, frame: Layer) {
  expect(after.pageIds).toEqual(before.pageIds);
  expect(after.sheet.id).toBe(before.sheet.id);
  const original = sceneBundle(before.sheet);
  const copy = sceneBundle(after.sheet, original.anchor.id);
  expect(sceneBundle(after.sheet, copy.anchor.id)).toEqual(original);
  expect(after.sheet.shared3dStage?.stages).toHaveLength(2);
  expect(copy.stage.id).not.toBe(original.stage.id);
  expect(copy.anchor.bg3dLtBundleId).not.toBe(original.anchor.bg3dLtBundleId);
  expect(copy.layers.map(layer => layer.bg3dLtRole)).toEqual(original.layers.map(layer => layer.bg3dLtRole));
  expect(before.sheet.groups?.some(group => group.id === copy.group.id)).toBe(false);
  const priorIds = new Set(before.sheet.elements.map(layer => layer.id));
  expect(after.sheet.elements.filter(layer => priorIds.has(layer.id))).toEqual(before.sheet.elements);
  expect(copy.layers.every(layer => !priorIds.has(layer.id))).toBe(true);
  fillsCut(copy.layers, frame);
  expect(after.sheet.canvasH).toBeGreaterThanOrEqual(frame.y + frame.height);
  return { original, copy };
}

async function selectSource(page: Page, journey: Journey, id: string) {
  await selectStudioLayerThroughNavigator(page, id);
  const inspector = page.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
  if (await inspector.isVisible()) await journey.activate(inspector.locator('[data-inspector-control-id="panel.chrome.close"]'));
  await expect(inspector).toBeHidden();
}

async function sceneEditor(page: Page, journey: Journey) {
  const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
  const assistant = await waitForStageAssistant(dialog, journey.activate);
  return { dialog, assistant };
}

async function checkPreviewFrame(assistant: Locator, ratio: number) {
  const frame = assistant.getByTestId("studio-bg3d-viewport").locator('[aria-hidden="true"] > .border-dashed[style*="width"][style*="height"]');
  await expect(frame).toHaveCount(1);
  await expect.poll(() => frame.evaluate(node => {
    const box = node.getBoundingClientRect();
    return box.width / box.height;
  })).toBeCloseTo(ratio, 2);
}

async function deliver(page: Page, journey: Journey, info: TestInfo, target?: { value: string; action: string; frame?: Layer }) {
  const { dialog, assistant } = await sceneEditor(page, journey);
  await expect(picker(assistant)).toHaveCount(0);
  await journey.activate(assistant.getByRole("button", { name: "4. 작화 적용" }));
  await expect(assistant).toHaveAttribute("data-step", "finish");
  const apply = primary(assistant);
  await expect(apply).toBeEnabled({ timeout: PREPARE });
  if (target) {
    const destination = picker(assistant);
    if (await assistant.getAttribute("data-sheet-state") === "peek") {
      await journey.activate(assistant.getByRole("button", { name: "삽입 설정 열기" }));
    }
    await expect(destination).toHaveValue("current");
    await expect(apply).toHaveAccessibleName("현재 컷에 다시 적용");
    const empty = destination.locator('option[value^="frame:"]');
    await expect(empty).toHaveCount(target.value === "next" ? 0 : 1);
    await destination.selectOption(target.value);
    await expect(destination).toHaveValue(target.value);
    await expect(apply).toHaveAccessibleName(target.action);
    if (target.frame) {
      const ratio = assistant.getByRole("combobox", { name: "삽입 비율" });
      const preview = assistant.getByRole("button", { name: "고른 컷 비율로 미리 보기" });
      const original = await ratio.inputValue();
      const targetRatio = target.frame.width / target.frame.height;
      await journey.activate(preview);
      await expect(ratio).toHaveValue("cut");
      await checkPreviewFrame(assistant, targetRatio);
      await destination.selectOption("current");
      await expect(apply).toHaveAccessibleName("현재 컷에 다시 적용");
      await expect(ratio).toHaveValue(original);
      await checkPreviewFrame(assistant, original === "16-9" ? 16 / 9 : 4 / 3);
      await destination.selectOption(target.value);
      await expect(ratio).toHaveValue(original);
      await journey.activate(preview);
      await expect(apply).toHaveAccessibleName(target.action);
      await checkPreviewFrame(assistant, targetRatio);
    }
    await destination.scrollIntoViewIfNeeded();
    await expect(destination).toBeInViewport();
    expect(await destination.evaluate(control => control.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await checkStageAssistantLayout(page, info, "destination");
    await page.screenshot({ path: info.outputPath("destination.png") });
  }
  await journey.activate(apply);
  await waitForStageInsertion(dialog, assistant, info);
}

async function portrait(assistant: Locator, journey: Journey, shot: "전신" | "상반신", aspect: "9-16" | "16-9") {
  await journey.activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
  const ratio = assistant.getByRole("combobox", { name: "삽입 비율" });
  await ratio.selectOption(aspect);
  const button = assistant.getByTestId("stage-portrait-shots").getByRole("button", { name: new RegExp(shot + " 담기$", "u") });
  await expect(button).toBeEnabled({ timeout: PREPARE });
  await journey.activate(button);
  await expect(ratio).toHaveValue(aspect);
  await renderedStageSample(viewport(assistant));
}

test.use({ locale: "ko-KR", deviceScaleFactor: 1, serviceWorkers: "block", reducedMotion: "reduce", acceptDownloads: true });

test.describe("등대 앞 인물의 다음 컷", () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

  test("전신 다음에 상반신을 넣고 원고에서 한 번씩 되돌리고 다시 실행한다", async ({ page, baseURL }, info) => {
    test.setTimeout(600_000);
    const journey = createStudioStageJourney(baseURL, false);
    const { prepare, openTool, activate, assertClean } = journey;
    try {
      await prepare(page, "/studio/draft/portrait-panels-" + randomUUID() + "?workspace=draw");
      await openTool(page, "vrm3d");
      const place = page.locator('[data-character-stage-placement="header"]');
      await expect(place).toBeEnabled({ timeout: PREPARE });
      await activate(place);
      const { assistant } = await sceneEditor(page, journey);
      await activate(assistant.getByRole("button", { name: "장소 찾기", exact: true }));
      await assistant.getByRole("searchbox", { name: "배경 모델 검색" }).fill("붉은 등대");
      const fit = assistant.getByRole("button", { name: /붉은 등대와 방파제.*인물에 맞춰 배치/u });
      await expect(fit).toBeEnabled({ timeout: PREPARE });
      await activate(fit);
      await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
      await portrait(assistant, journey, "전신", "9-16");
      await deliver(page, journey, info);
      const before = await manuscript(page, info, "full-figure");
      const source = sceneBundle(before.sheet);
      expect(source.scene.output.exportAspectRatio).toBeCloseTo(9 / 16);
      expect(source.scene.nodes.some(node => node.name.includes("등대"))).toBe(true);
      const actors = before.sheet.elements.filter(item => item.vrmScene);
      expect(actors).toHaveLength(1);
      const [actor] = actors;
      if (!actor?.vrmScene?.model.id || !actor.hidden) throw new Error("연결한 인물의 원본이 누락됐거나 다시 표시됐습니다.");
      expect(source.stage.capturePolicy).toBe("require-all-linked");
      expect(source.stage.characters.map(item => item.elementId)).toEqual([actor.id]);
      expect(source.stage.characters[0]?.placement?.position).toHaveLength(3);

      await selectSource(page, journey, source.anchor.id);
      await openTool(page, "bg3d");
      const { assistant: edit } = await sceneEditor(page, journey);
      await portrait(edit, journey, "상반신", "16-9");
      await deliver(page, journey, info, { value: "next", action: "다음 컷에 추가" });
      const after = await manuscript(page, info, "upper-body");
      const added = cuts(after.sheet).filter(cut => !before.sheet.elements.some(item => item.id === cut.id));
      expect(added).toHaveLength(1);
      const [frame] = added;
      if (!frame) throw new Error("다음 컷이 만들어지지 않았습니다.");
      const { original, copy } = checkCopy(before, after, frame);
      expect(frame.y).toBeGreaterThanOrEqual(original.anchor.y + original.anchor.height);
      expect(copy.scene.camera).not.toEqual(original.scene.camera);
      expect(copy.scene.nodes).toEqual(original.scene.nodes);
      expect(copy.anchor.src).not.toBe(original.anchor.src);
      expect(copy.stage.capturePolicy).toBe("require-all-linked");
      expect(copy.stage.characters).toEqual(original.stage.characters);
      expect(after.sheet.elements.filter(item => item.vrmScene)).toEqual(actors);
      expect(after.sheet.shared3dStage?.visibilityReceipts.map(item => item.elementId)).toEqual([actor.id]);
      await page.screenshot({ path: info.outputPath("next-cut.png") });

      // 장면 도우미가 닫힌 뒤 원고 이력에서 단 한 번씩 누른다. 빈 컷·폴더와 늘어난 종이도 같은 이력이다.
      for (const [kind, expected] of [["undo", before], ["redo", after]] as const) {
        await activate(await enabledStudioHistoryControl(page, kind));
        expect(await manuscript(page, info, kind)).toEqual(expected);
      }
      assertClean();
    } finally {
      await info.attach("stage-diagnostics", { body: JSON.stringify(journey.diagnostics), contentType: "application/json" });
    }
  });
});

test.describe("터치 원고의 빈 컷", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("첫 컷의 카페와 두 인물을 빈 두 번째 컷에만 복제하고 원고를 다시 연다", async ({ page, context, baseURL }, info) => {
    test.setTimeout(660_000);
    const journey = createStudioStageJourney(baseURL, true);
    const { prepare, openTool, activate, saveDraft, assertClean } = journey;
    try {
      await prepare(page, "/studio/draft/cafe-panels-" + randomUUID() + "?workspace=draw");
      const url = page.url();
      for (let index = 0; index < 2; index++) {
        const menu = await openStudioMainMenu(page, "comic");
        await activate(menu.locator('[data-studio-menu-item-id="add-cut"]'));
      }
      const empty = await manuscript(page, info, "two-cuts");
      const frames = cuts(empty.sheet);
      expect(frames).toHaveLength(2);
      const [first, second] = frames;
      if (!first || !second) throw new Error("두 컷을 모두 준비하지 못했습니다.");
      await selectSource(page, journey, first.id);
      await openTool(page, "bg3d");
      const { assistant } = await sceneEditor(page, journey);
      const library = assistant.getByTestId("webtoon-stage-library");
      await openStageFilters(library, activate);
      await activate(library.getByRole("button", { name: "인물과 함께", exact: true }));
      await library.getByRole("searchbox", { name: "장면 검색" }).fill("오후의 커피");
      await activate(library.getByTestId("webtoon-stage-add-coffee-break"));
      await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
      const subjects = (host: Locator) => host.getByRole("combobox", { name: "장면에서 편집할 물체" }).locator("option:enabled");
      await expect(subjects(assistant)).toHaveCount(3, { timeout: PREPARE });
      const names = await subjects(assistant).allTextContents();
      await renderedStageSample(viewport(assistant));
      // 두 컷의 크기가 같아도 원래 촬영 비율과 목적지 미리보기는 서로 달라야 한다.
      const sourceRatio = Math.abs(second.width / second.height - 16 / 9) < 0.01 ? "4-3" : "16-9";
      await activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
      const ratio = assistant.getByRole("combobox", { name: "삽입 비율" });
      await ratio.selectOption(sourceRatio);
      await expect(ratio).toHaveValue(sourceRatio);
      await deliver(page, journey, info);
      const before = await manuscript(page, info, "coffee-first");
      const source = sceneBundle(before.sheet);
      fillsCut(source.layers, first);
      expect(source.scene.output.exportAspectRatio).toBeCloseTo(sourceRatio === "16-9" ? 16 / 9 : 4 / 3, 5);
      expect(source.scene.nodes).toHaveLength(3);
      expect(source.scene.nodes.filter(node => node.pose?.enabled)).toHaveLength(2);
      await selectSource(page, journey, source.anchor.id);
      await openTool(page, "bg3d");
      const { assistant: edit } = await sceneEditor(page, journey);
      await expect(subjects(edit)).toHaveText(names, { timeout: PREPARE });
      await renderedStageSample(viewport(edit));
      await deliver(page, journey, info, { value: "frame:" + second.id, action: "2번째 컷에 추가", frame: second });
      const after = await manuscript(page, info, "coffee-second");
      expect(cuts(after.sheet)).toEqual(frames);
      expect(after.sheet.canvasH).toBe(before.sheet.canvasH);
      const { original, copy } = checkCopy(before, after, second);
      expect(copy.stage.capturePolicy).toBe("background-only");
      expect(copy.scene.output.exportAspectRatio).toBeCloseTo(second.width / second.height, 5);
      for (const layer of copy.layers) {
        expect(layer).toMatchObject({ x: second.x, y: second.y, width: second.width, height: second.height });
      }
      expect(copy.layers.every(layer => layer.frameClipId === second.id)).toBe(true);
      expect(copy.scene.nodes).toEqual(original.scene.nodes);
      expect(copy.scene.attachments.map(item => item.hash).sort()).toEqual(original.scene.attachments.map(item => item.hash).sort());
      expect(copy.scene.camera.fovDegrees).toBeCloseTo(original.scene.camera.fovDegrees, 4);
      original.scene.camera.target.forEach((value, index) => expect(copy.scene.camera.target[index]).toBeCloseTo(value, 4));
      await page.screenshot({ path: info.outputPath("both-cuts.png") });

      await saveDraft(page);
      await page.close();
      const fresh = await context.newPage();
      await prepare(fresh, url);
      await waitForStudioPageRestored(fresh, after.sheet);
      await selectSource(fresh, journey, copy.anchor.id);
      expect(await manuscript(fresh, info, "reopened")).toEqual(after);
      await openTool(fresh, "bg3d");
      const { assistant: restored } = await sceneEditor(fresh, journey);
      await expect(subjects(restored)).toHaveText(names, { timeout: PREPARE });
      await renderedStageSample(viewport(restored));
      await fresh.screenshot({ path: info.outputPath("second-restored.png") });
      await activate(restored.getByRole("button", { name: "4. 작화 적용" }));
      await expect(picker(restored)).toHaveValue("current");
      await expect(picker(restored).locator('option[value^="frame:"]')).toHaveCount(0);
      assertClean();
    } finally {
      await info.attach("stage-diagnostics", { body: JSON.stringify(journey.diagnostics), contentType: "application/json" });
    }
  });
});
