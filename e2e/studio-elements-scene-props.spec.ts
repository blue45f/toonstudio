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
  await checkStudioToolLayout(page, info, "desk-card", '[data-studio-elements-3d-results="true"]');
  await page.screenshot({ path: info.outputPath("desk-card.png") });
  return card;
}

async function inspectDesk(page: Page, activate: Activate) {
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
  const desk = picker.locator("option:enabled");
  await expect(desk).toHaveCount(1, { timeout: PREPARE });
  await expect(desk).toContainText("학교 책상");
  const id = await desk.getAttribute("value");
  if (!id) throw new Error("책상의 장면 물체 ID가 없습니다.");
  await picker.selectOption(id);
  await expect(assistant.locator("[data-stage-selected-object]")).toContainText("학교 책상");
  const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
  await renderedStageSample(canvas, undefined, PREPARE);
  return { dialog, assistant, next, id };
}

function expectFloorDesk(scene: WebtoonScene, id: string, hash: string) {
  expect(scene.nodes).toHaveLength(1);
  expect(scene.attachments).toHaveLength(1);
  const [node] = scene.nodes;
  const [asset] = scene.attachments;
  expect(node).toMatchObject({ id, kind: "model", name: expect.stringContaining("학교 책상"), attachmentId: asset.id });
  expect(node.parentId ?? null).toBeNull();
  expect(node.handGrip).toBeUndefined();
  expect(asset).toMatchObject({
    hash, metricPolicy: "authored-metres",
    generic3dWorkflow: { classification: "prop", sourceFormat: "glb" },
    rights: { status: "public-domain", licenseName: "CC0-1.0", commercialUse: true, attributionRequired: false },
  });
  // 학교 책상 GLB는 다리 끝이 y=0이고 가장 긴 변이 1.10m다. 로더의 2m 맞춤을 원고 배율로 상쇄한다.
  expect(node.transform.position[1]).toBeCloseTo(0, 4);
  if (!("scale" in node.transform) || !Array.isArray(node.transform.scale)) throw new Error("저장된 책상 배율이 없습니다.");
  expect(node.transform.scale).toHaveLength(3);
  for (const axis of node.transform.scale) expect(axis).toBeCloseTo(1.10 / 2, 4);
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 요소 패널의 장면 소품", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });
    test("학교 책상을 독립 물체로 바닥에 놓고 기기에 저장한 원고를 다시 연다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(420_000);
      const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      let current = page;
      try {
        await prepare(page, "/studio/draft/elements-desk-" + randomUUID() + "?workspace=draw");
        const manuscriptUrl = page.url();
        const card = await test.step("요소에서 몸 소품과 배경 가구 구분", () => schoolDeskCard(page, activate, info));
        const [response, placement] = await test.step("학교 책상 원본으로 장면 물체 한 개 배치", () => Promise.all([
          page.waitForResponse(res => new URL(res.url()).pathname === "/assets/3d/school_desk.glb", { timeout: PREPARE }),
          activate(card).then(() => inspectDesk(page, activate)),
        ]));
        expect(response.ok()).toBe(true);
        const hash = "sha256:" + createHash("sha256").update(await response.body()).digest("hex");
        const { assistant, dialog, next, id } = placement;
        await checkStageAssistantLayout(page, info, "placed-desk");
        await page.screenshot({ path: info.outputPath("placed-desk.png") });
        const saved = await test.step("원고에 적용한 책상의 바닥 접점과 사용권 확인", async () => {
          for (const step of ["frame", "finish"]) {
            await activate(next);
            await expect(assistant).toHaveAttribute("data-step", step);
            await expect(next).toBeEnabled({ timeout: PREPARE });
          }
          await activate(next);
          await waitForStageInsertion(dialog, assistant, info);
          await saveDraft(page);
          const snapshot = await readStage(page, info, "saved-desk");
          expectFloorDesk(snapshot.scene, id, hash);
          return snapshot;
        });
        await test.step("새 탭에서 같은 원고와 책상을 다시 편집", async () => {
          await page.close();
          current = await context.newPage();
          await prepare(current, manuscriptUrl);
          await waitForStudioPageRestored(current, saved.sheet);
          await selectStudioLayerThroughNavigator(current, saved.layerId);
          const sheet = current.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) {
            await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
            await expect(sheet).toBeHidden();
          }
          const restored = await readStage(current, info, "restored-desk");
          expect(restored.layerId).toBe(saved.layerId);
          expect(restored.scene).toEqual(saved.scene);
          await openTool(current, "bg3d");
          const reopened = await inspectDesk(current, activate);
          expect(reopened.id).toBe(id);
          await current.screenshot({ path: info.outputPath("reopened-desk.png") });
        });
        assertClean();
      } finally {
        await info.attach("diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
        if (!current.isClosed()) await current.close();
      }
    });
  });
}
