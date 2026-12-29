import { createHash, randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioMainMenu, selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import {
  checkStageAssistantLayout, checkStudioToolLayout, createStudioStageJourney, PREPARE,
  renderedStageSample, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage, type WebtoonScene } from "./helpers/studio-webtoon-scene";

type Activate = (target: Locator) => Promise<void>;
type DeskEditor = Awaited<ReturnType<typeof inspectDesk>>;
type Prop = { id: string; hash: string; label: string; longest: number };

async function modelHash(page: Page, file: string) {
  const response = await page.waitForResponse(res => new URL(res.url()).pathname === "/assets/3d/" + file, { timeout: PREPARE });
  expect(response.ok()).toBe(true);
  return "sha256:" + createHash("sha256").update(await response.body()).digest("hex");
}

async function schoolDeskCard(page: Page, activate: Activate, info: TestInfo) {
  const menu = await openStudioMainMenu(page, "vector");
  const elements = menu.locator('[data-studio-menu-item-id="elements"]');
  const advanced = menu.getByRole("menuitem", { name: /고급 도구 펼치기/u });
  if (!await elements.isVisible() && await advanced.isVisible()) await activate(advanced);
  await activate(elements);
  const panel = page.locator('[data-studio-elements-panel="true"]').filter({ visible: true });
  await activate(panel.getByRole("tab", { name: "3D 오브젝트", exact: true }));
  const search = panel.getByRole("searchbox", { name: "3D 오브젝트 검색" });
  await search.fill("학교 책상");
  await search.blur();
  const results = panel.locator('[data-studio-elements-3d-results="true"]');
  const card = results.locator('[data-studio-object-insert="obj-prop-blender_school_desk"]');
  await expect(card).toHaveCount(1);
  await activate(panel.getByRole("tab", { name: /^몸 소품/u }));
  await expect(card).toHaveCount(0);
  await activate(panel.getByRole("tab", { name: /^배경 가구/u }));
  await expect(card).toHaveAccessibleName(/^학교 책상, 배경 가구/u);
  await expect(card).toHaveAttribute("data-studio-object-open-target", "bg3d-editor");
  // 좁은 화면에서는 분류 줄과 카드 목록이 서로 다른 스크롤 영역이다.
  await card.evaluate(button => button.scrollIntoView({ block: "center", inline: "nearest" }));
  await expect(card).toBeInViewport({ ratio: 0.98 });
  await expect(card.locator('svg[viewBox="0 0 96 60"]')).toBeVisible();
  await checkStudioToolLayout(page, info, "desk-card", '[data-studio-elements-3d-results="true"]');
  await page.screenshot({ path: info.outputPath("desk-card.png") });
  return card;
}

async function inspectDesk(page: Page, activate: Activate, count: 1 | 3) {
  const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
  const poser = page.locator('[data-studio-vrm-dialog="true"]').filter({ visible: true });
  await expect(dialog.or(poser).first()).toBeVisible({ timeout: PREPARE });
  await expect(poser, "책상을 고를 때 캐릭터 작업실이 열렸어요.").toHaveCount(0);
  const assistant = await waitForStageAssistant(dialog, activate);
  await expect(assistant).toHaveAttribute("data-assistant-has-scene", "true", { timeout: PREPARE });
  const next = assistant.locator(".scene-assistant__primary");
  await expect(next).toBeEnabled({ timeout: PREPARE });
  // 첫 모델이 편집기 준비 뒤에 도착하면 아직 장면 선택 단계에 머물러 있다.
  if (await assistant.getAttribute("data-step") === "choose") await activate(next);
  await expect(assistant).toHaveAttribute("data-step", "arrange");
  if (await assistant.getAttribute("data-sheet-state") === "peek") {
    await activate(assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
  }
  const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
  const options = picker.locator("option:enabled");
  await expect(options).toHaveCount(count, { timeout: PREPARE });
  const desk = options.filter({ hasText: "학교 책상" });
  await expect(desk).toHaveCount(1);
  const id = await desk.getAttribute("value");
  if (!id) throw new Error("책상의 장면 물체 ID가 없습니다.");
  await picker.selectOption(id);
  await expect(assistant.locator("[data-stage-selected-object]")).toContainText("학교 책상");
  const viewport = assistant.getByTestId("studio-bg3d-viewport");
  const canvas = viewport.locator("canvas:visible").first();
  await renderedStageSample(canvas, undefined, PREPARE);
  return { dialog, assistant, next, id, picker, options, viewport, canvas };
}

async function selectDesk({ picker, assistant, id, viewport }: DeskEditor, activate: Activate, mobile: boolean) {
  if (mobile && await assistant.getAttribute("data-sheet-state") === "half") {
    await activate(assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
    await expect(assistant).toHaveAttribute("data-sheet-state", "full");
  }
  await expect(picker).toBeEnabled({ timeout: PREPARE });
  if (await picker.inputValue() !== id) await picker.selectOption(id);
  await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", id);
}

async function addTabletopProp(editor: DeskEditor, activate: Activate, mobile: boolean, info: TestInfo,
  item: { label: string; file: string; widthCm: number; longest: number }, count: 2 | 3): Promise<Prop> {
  const { assistant, options, picker, canvas, viewport } = editor;
  await selectDesk(editor, activate, mobile);
  const shelf = assistant.getByRole("region", { name: "상판에 소품 놓기" });
  const card = shelf.getByRole("button", { name: item.label + " 추가 · 기본 너비 " + item.widthCm + "cm", exact: true });
  await expect(card).toBeEnabled({ timeout: PREPARE });
  await card.evaluate(button => button.scrollIntoView({ block: "center", inline: "nearest" }));
  await expect(card).toBeInViewport({ ratio: 0.95 });
  const page = assistant.page();
  if (count === 2) {
    await checkStageAssistantLayout(page, info, "tabletop-choices");
    await page.screenshot({ path: info.outputPath("tabletop-choices.png") });
  }
  const [hash] = await Promise.all([modelHash(page, item.file), activate(card)]);
  await expect(options).toHaveCount(count, { timeout: PREPARE });
  const choice = options.filter({ hasText: item.label });
  await expect(choice).toHaveCount(1);
  const id = await choice.getAttribute("value");
  if (!id) throw new Error(item.label + "의 장면 물체 ID가 없습니다.");
  await expect(picker).toHaveValue(id, { timeout: PREPARE });
  await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", id);
  if (mobile) await expect(assistant).toHaveAttribute("data-sheet-state", "half", { timeout: PREPARE });
  await renderedStageSample(canvas, undefined, PREPARE);
  return { id, hash, label: item.label, longest: item.longest };
}

async function expectObjects({ options }: DeskEditor, props: readonly Prop[]) {
  await expect(options).toHaveCount(props.length, { timeout: PREPARE });
  for (const { id, label } of props) {
    await expect(options.filter({ hasText: label })).toHaveAttribute("value", id);
  }
}

function verifySceneProp(scene: WebtoonScene, { id, hash, label, longest }: Prop, precision: 3 | 4) {
  const node = scene.nodes.find(item => item.id === id);
  const asset = scene.attachments.find(item => item.id === node?.attachmentId);
  if (!node || !asset) throw new Error(label + "의 물체나 원본 첨부가 없습니다.");
  expect(node).toMatchObject({ id, kind: "model", name: expect.stringContaining(label), attachmentId: asset.id });
  expect(node.parentId ?? null).toBeNull();
  expect(node.handGrip).toBeUndefined();
  expect(asset).toMatchObject({
    hash, metricPolicy: "authored-metres",
    generic3dWorkflow: { classification: "prop", sourceFormat: "glb" },
    rights: { status: "public-domain", licenseName: "CC0-1.0", commercialUse: true, attributionRequired: false },
  });
  // 긴 변을 2m로 맞춘 렌더링용 모델의 배율을 원고에서 상쇄한다.
  if (!("scale" in node.transform) || !Array.isArray(node.transform.scale)) throw new Error(label + "의 저장된 배율이 없습니다.");
  expect(node.transform.scale).toHaveLength(3);
  for (const axis of node.transform.scale) expect(axis).toBeCloseTo(longest / 2, precision);
  return node.transform;
}

async function applyScene({ assistant, next, dialog }: DeskEditor, activate: Activate, info: TestInfo) {
  for (const step of ["frame", "finish"]) {
    await expect(next).toBeEnabled({ timeout: PREPARE });
    await activate(next);
    await expect(assistant).toHaveAttribute("data-step", step);
  }
  await expect(next).toBeEnabled({ timeout: PREPARE });
  await activate(next);
  await waitForStageInsertion(dialog, assistant, info);
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 요소 패널의 장면 소품", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });
    test("학교 책상을 독립 물체로 바닥에 놓고 기기에 저장한 원고를 다시 연다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(600_000);
      const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      let current = page;
      try {
        await prepare(page, "/studio/draft/elements-desk-" + randomUUID() + "?workspace=draw");
        const manuscriptUrl = page.url();
        const card = await test.step("요소에서 몸 소품과 배경 가구 구분", () => schoolDeskCard(page, activate, info));
        const [hash, placement] = await test.step("학교 책상 원본으로 장면 물체 한 개 배치", () => Promise.all([
          modelHash(page, "school_desk.glb"),
          activate(card).then(() => inspectDesk(page, activate, 1)),
        ]));
        const desk = { id: placement.id, hash, label: "학교 책상", longest: 1.10 };
        await checkStageAssistantLayout(page, info, "placed-desk");
        await page.screenshot({ path: info.outputPath("placed-desk.png") });
        const saved = await test.step("원고에 적용한 책상의 바닥 접점과 사용권 확인", async () => {
          await applyScene(placement, activate, info);
          await saveDraft(page);
          const snapshot = await readStage(page, info, "saved-desk");
          expect(snapshot.scene.nodes).toHaveLength(1);
          expect(snapshot.scene.attachments).toHaveLength(1);
          const floor = verifySceneProp(snapshot.scene, desk, 4);
          expect(floor.position[1]).toBeCloseTo(0, 4);
          return snapshot;
        });
        const reopen = async (snapshot: typeof saved, count: 1 | 3) => {
          await current.close();
          current = await context.newPage();
          await prepare(current, manuscriptUrl);
          await waitForStudioPageRestored(current, snapshot.sheet);
          await selectStudioLayerThroughNavigator(current, snapshot.layerId);
          const sheet = current.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) {
            await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
            await expect(sheet).toBeHidden();
          }
          const restored = await readStage(current, info, count === 1 ? "restored-desk" : "restored-tabletop");
          expect(restored.layerId).toBe(snapshot.layerId);
          expect(restored.scene).toEqual(snapshot.scene);
          await openTool(current, "bg3d");
          const reopened = await inspectDesk(current, activate, count);
          expect(reopened.id).toBe(desk.id);
          return reopened;
        };
        const editor = await test.step("새 탭에서 같은 원고와 책상을 다시 편집", async () => {
          const reopened = await reopen(saved, 1);
          await current.screenshot({ path: info.outputPath("reopened-desk.png") });
          return reopened;
        });
        const tea = await test.step("학교 책상 상판에 티 세트 놓기", () => addTabletopProp(editor, activate, mobile, info,
          { label: "찻주전자 티 세트", file: "tea_set.glb", widthCm: 37, longest: 0.37 }, 2));
        const bonsai = await test.step("책상을 다시 골라 분재를 빈자리에 놓기", () => addTabletopProp(editor, activate, mobile, info,
          { label: "선반용 분재 나무", file: "bonsai_tree.glb", widthCm: 24, longest: 0.26004 }, 3));
        const objects = [desk, tea, bonsai];
        await test.step("분재 배치 한 번만 취소하고 같은 물체로 다시 실행", async () => {
          const history = editor.assistant.getByRole("group", { name: "장면 편집 기록" });
          await activate(history.getByRole("button", { name: "장면 실행 취소" }));
          await expectObjects(editor, [desk, tea]);
          await activate(history.getByRole("button", { name: "장면 다시 실행" }));
          await expectObjects(editor, objects);
          await renderedStageSample(editor.canvas, undefined, PREPARE);
          await checkStageAssistantLayout(current, info, "tabletop-redone");
          await current.screenshot({ path: info.outputPath("tabletop-redone.png") });
        });
        const furnished = await test.step("같은 원고에 세 물체의 실제 크기와 상판 접점 보존", async () => {
          await applyScene(editor, activate, info);
          await saveDraft(current);
          const snapshot = await readStage(current, info, "saved-tabletop");
          expect(snapshot.layerId).toBe(saved.layerId);
          expect(snapshot.scene.nodes).toHaveLength(3);
          expect(snapshot.scene.attachments).toHaveLength(3);
          const floor = verifySceneProp(snapshot.scene, desk, 4);
          expect(floor).toEqual(saved.scene.nodes[0].transform);
          // 소품의 긴 변은 원본 실측값과 1mm 이내로 맞아야 한다.
          const tray = verifySceneProp(snapshot.scene, tea, 3).position;
          const pot = verifySceneProp(snapshot.scene, bonsai, 3).position;
          for (const point of [tray, pot]) expect(point[1] - floor.position[1]).toBeCloseTo(0.76, 4);
          // 두 GLB의 원점은 바닥 중심과 다르다. 같은 자리에 겹치지 않는지 보고 실제 접촉은 재개방 후 판정한다.
          expect(Math.hypot(tray[0] - pot[0], tray[2] - pot[2])).toBeGreaterThan(0.1);
          return snapshot;
        });
        await test.step("새 탭에서 상판에 닿는 두 소품을 책상과 함께 선택", async () => {
          const restored = await reopen(furnished, 3);
          await expectObjects(restored, objects);
          await selectDesk(restored, activate, mobile);
          const { assistant, viewport, canvas } = restored;
          await activate(assistant.getByRole("button", { name: "상판 소품 함께 선택", exact: true }));
          await expect(assistant.getByText("가구와 소품 2개를 함께 선택했어요.", { exact: true })).toBeVisible();
          await expect.poll(async () => (await viewport.getAttribute("data-studio-bg3d-viewport-selected-ids"))?.split(",").sort())
            .toEqual(objects.map(item => item.id).sort());
          await activate(assistant.getByRole("button", { name: "선택 항목 보기", exact: true }));
          if (mobile) {
            await expect(assistant).toHaveAttribute("data-sheet-state", "peek");
            await expect(assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true })).toBeFocused();
            await expect.poll(async () => (await viewport.boundingBox())?.height ?? 0).toBeGreaterThan(340);
          }
          await renderedStageSample(canvas, undefined, PREPARE);
          await checkStageAssistantLayout(current, info, "reopened-tabletop");
          await current.screenshot({ path: info.outputPath("reopened-tabletop.png") });
        });
        assertClean();
      } finally {
        await info.attach("diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
        if (!current.isClosed()) await current.close();
      }
    });
  });
}
