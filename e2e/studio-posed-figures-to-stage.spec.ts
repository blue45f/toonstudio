import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { openPoserPageTool, openPoserTool, poserPageFileItem } from "./fixtures/poser-page";
import { attachBg3dEditorUiDiagnostics, prepareBg3dEditorUiEnvironment } from "./helpers/studio-bg3d-editor-ui-environment.mjs";
import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import {
  checkStageAssistantLayout, checkStudioToolLayout, createStudioStageJourney, PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage, type WebtoonScene } from "./helpers/studio-webtoon-scene";

type Activate = (control: Locator) => Promise<void>;
const figureNames = ["포즈 인형", "상대 인형"] as const;

function watchCastFiles(page: Page) {
  const files: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    const file = /\/3d\/webtoon-scenes\/((?:seoyun|dojin)-(?:mobile|desktop)\.glb)$/u.exec(path);
    if (file) files.push(file[1]);
  });
  return files;
}

async function composePair(page: Page, info: TestInfo, activate: Activate) {
  await page.goto("/studio/poser", { waitUntil: "domcontentloaded" });
  const poser = page.locator('[data-studio-mannequin-dialog="true"][data-studio-mannequin-presentation="page"]');
  await expect(poser).toBeVisible({ timeout: PREPARE });
  await expect(page.getByTestId("studio-poser-engine-status")).toHaveAttribute("data-engine-state", "ready", { timeout: PREPARE });
  await openPoserTool(poser, "포즈", activate);
  const search = poser.getByRole("textbox", { name: "포즈 라이브러리 검색" });
  await search.fill("하이파이브");
  await search.blur();
  const card = poser.locator('[data-studio-pose-library-entry="mannequin:couple-high-five"]');
  await activate(card.getByRole("button", { name: "하이파이브", exact: true }));
  const figures = poser.locator('[data-studio-mannequin-stage="true"]').getByRole("group", { name: "조작할 인형" });
  await expect(figures.getByRole("button", { name: "상대", exact: true })).toBeVisible();
  const lead = figures.getByRole("button", { name: "주인공", exact: true });
  if (await lead.getAttribute("aria-pressed") !== "true") await activate(lead);

  await openPoserPageTool(poser, "빠른 조절", activate);
  // 실제 터치로 두 이름표를 오간다. 오른쪽 위의 되돌리기 단추에 가려지면 실패한다.
  const partner = figures.getByRole("button", { name: "상대", exact: true });
  await activate(partner);
  await expect(partner).toHaveAttribute("aria-pressed", "true");
  await activate(lead);
  await expect(lead).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: info.outputPath("high-five.png") });
  const quick = page.getByTestId("studio-3d-pose-quick-gizmo-bar").filter({ visible: true });
  await activate(quick.locator("summary").filter({ hasText: "손 파지" }));
  const smile = quick.getByTestId("quick-expr-smile");
  await activate(smile);
  await expect(smile).toHaveAttribute("aria-pressed", "true");
  const grip = quick.getByTestId("quick-hand-grip-coffee-cup");
  await activate(grip);
  await expect(grip).toHaveAttribute("aria-pressed", "true");
  const lens = quick.getByRole("combobox", { name: "카메라 렌즈 프리셋" });
  await lens.selectOption("dialogue-35mm");
  await expect(lens).toHaveValue("dialogue-35mm");

  // 앱에서 직접 저장한 두 인물과 손 모양을 읽는다. 원고나 브라우저 저장소에는 주입하지 않는다.
  const save = await poserPageFileItem(page, "export", activate);
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), activate(save)]);
  expect(await download.failure()).toBeNull();
  const path = info.outputPath("high-five.mannequin");
  await download.saveAs(path);
  const authored: unknown = JSON.parse(await readFile(path, "utf8"));
  expect(authored).toMatchObject({
    pose: { joints: { rightUpperArm: expect.any(Array) } },
    hands: { fingerPose: { left: { index: [62, 62, 62] }, right: { index: [62, 62, 62] } } },
    partner: { pose: { joints: expect.any(Object) }, offset: expect.any(Array) },
  });
  await checkStudioToolLayout(page, info, "pose-quick", '[data-studio-mannequin-dialog="true"][data-studio-mannequin-presentation="page"]');
  await page.screenshot({ path: info.outputPath("posed-grip.png") });
  // 컵을 쥔 손은 파일에 남기고, 장면에는 손을 다시 편 하이파이브를 보낸다.
  await activate(page.getByRole("button", { name: "되돌리기", exact: true }));
  await expect(grip).toHaveAttribute("aria-pressed", "false");
  await expect(lens).toHaveValue("dialogue-35mm");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await activate(page.getByRole("button", { name: "포즈 더보기", exact: true }));
  const transfer = page.locator(".more-menu__item").filter({ hasText: /^배경과 함께 보기$/u });
  await expect(transfer).toBeEnabled();
  const bounds = await transfer.boundingBox();
  expect(bounds?.width).toBeGreaterThanOrEqual(44);
  expect(bounds?.height).toBeGreaterThanOrEqual(44);
  await activate(transfer);
}

function items(assistant: Locator) {
  return assistant.getByRole("combobox", { name: "장면에서 편집할 물체" }).locator("option:enabled");
}

const roles = ["서윤", "도진"] as const;

async function chooseActors(assistant: Locator, ids: string[], info: TestInfo, activate: Activate) {
  const select = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
  const single = assistant.getByRole("button", { name: "한 명만 선택", exact: true });
  const expand = assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true });
  if (await expand.isVisible()) await activate(expand);
  if (await single.isVisible()) await activate(single);
  for (const [index, name] of roles.entries()) {
    await select.selectOption(ids[index]);
    const show = assistant.getByRole("button", { name: "배역 입히기", exact: true });
    await expect(show).toBeEnabled({ timeout: PREPARE });
    await activate(show);
    const candidates = assistant.getByRole("toolbar", { name: "새 배역 후보" });
    await expect(candidates.getByRole("button")).toHaveCount(22);
    const find = assistant.getByRole("searchbox", { name: "새 배역 검색" });
    await find.fill(name);
    await find.blur();
    const choose = candidates.getByRole("button", { name: new RegExp("^배역 입히기 " + name + " ", "u") });
    await expect(choose).toBeEnabled();
    if (!index) {
      await checkStageAssistantLayout(assistant.page(), info, "drawing-candidates");
      await assistant.page().screenshot({ path: info.outputPath("drawing-candidates.png") });
    }
    await activate(choose);
    await expect(select.locator("option:checked")).toContainText(name, { timeout: PREPARE });
    await expect(show).toBeHidden();
    await expect(assistant.getByRole("button", { name: "배역 바꾸기", exact: true })).toBeEnabled({ timeout: PREPARE });
  }
  expect(await figureIds(assistant, roles)).toEqual(ids);
  await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
  expect(await figureIds(assistant, [roles[0], figureNames[1]])).toEqual(ids);
  await activate(assistant.getByRole("button", { name: "장면 다시 실행" }));
  expect(await figureIds(assistant, roles)).toEqual(ids);
  await select.selectOption(ids[0]);
  await activate(assistant.getByRole("button", { name: "둘 함께 선택" }));
  await expect(single).toBeEnabled({ timeout: PREPARE });
}

async function figureIds(assistant: Locator, names: readonly string[] = figureNames) {
  const ids = [];
  for (const name of names) {
    const option = items(assistant).filter({ hasText: name });
    await expect(option).toHaveCount(1, { timeout: PREPARE });
    const id = await option.getAttribute("value");
    if (!id) throw new Error(name + "의 장면 식별자가 없어요.");
    ids.push(id);
  }
  expect(new Set(ids).size).toBe(2);
  return ids;
}

function checkSavedPair(scene: WebtoonScene, ids: string[], casting: boolean) {
  const figures = ids.map((id, index) => {
    const node = scene.nodes.find(item => item.id === id);
    if (!node) throw new Error("원고에서 포즈 인형이 사라졌어요.");
    expect(node.name).toContain((casting ? roles : figureNames)[index]);
    if (casting) {
      expect(node.pose?.enabled).toBe(true);
      expect(node.pose?.joints).toHaveLength(49);
    } else expect(node.pose).toBeUndefined();
    const attachment = scene.attachments.find(item => item.id === node.attachmentId);
    expect(attachment?.hash).toBeTruthy();
    return { position: node.transform.position, hash: attachment?.hash };
  });
  expect(figures[0].hash).not.toBe(figures[1].hash);
  expect(figures[0].position).not.toEqual(figures[1].position);
  // 마주 선 인물을 옆에서 담은 35mm 대화 구도. 두 창의 가로세로 비율에 따라 배율은 달라져도 화각과 보는 방향은 유지한다.
  expect(scene.camera.fovDegrees).toBeCloseTo(42, 3);
  const camera = scene.camera;
  if (!("position" in camera) || !Array.isArray(camera.position)) throw new Error("장면 카메라의 위치가 없어요.");
  const [x, y, z] = camera.position;
  const [tx, ty, tz] = camera.target;
  expect(z - tz).toBeCloseTo(0, 3);
  expect(x - tx).toBeGreaterThan(0);
  expect((y - ty) / (x - tx)).toBeCloseTo(0.18 / 3.4, 3);
  expect(scene.background.skyPresetId).toBe("mist");
  const behind = Math.min(...figures.map(item => item.position[0]));
  for (const node of scene.nodes.filter(item => !ids.includes(item.id))) {
    expect(node.transform.position[0], node.name).toBeLessThan(behind);
  }
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 포즈에서 배경 장면으로", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });

    for (const casting of [false, true]) test(casting ? "두 인형에 배역을 입히고 옥상에서 같은 포즈와 구도를 다시 연다"
      : "두 인물을 함께 옮기고 옥상과 소품을 더한 뒤 원고를 다시 연다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(casting ? 720_000 : 540_000);
      const names = casting ? roles : figureNames;
      const { prepare, openTool, activate, diagnostics, saveDraft, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        const loaded = watchCastFiles(page);
        const record = attachBg3dEditorUiDiagnostics(page);
        diagnostics.push(record);
        await prepareBg3dEditorUiEnvironment(page, new URL(baseURL!).origin, record, { localDraftOnly: true });
        await test.step("하이파이브와 손 모양, 미소, 대화 렌즈 선택", () => composePair(page, info, activate));
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        const primary = assistant.locator(".scene-assistant__primary");
        const undo = assistant.getByRole("button", { name: "장면 실행 취소" });
        const redo = assistant.getByRole("button", { name: "장면 다시 실행" });
        const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const options = items(assistant);
        const ids = await test.step("빈 장면에 두 인물이 한 번에 배치되고 함께 복원된다", async () => {
          await expect(assistant).toHaveAttribute("data-assistant-has-scene", "true", { timeout: PREPARE });
          await expect(primary).toBeEnabled({ timeout: PREPARE });
          if (await assistant.getAttribute("data-step") === "choose") await activate(primary);
          await expect(assistant).toHaveAttribute("data-step", "arrange");
          await expect(options).toHaveCount(2, { timeout: PREPARE });
          const pair = await figureIds(assistant);
          await renderedStageSample(canvas);
          const individual = assistant.getByRole("button", { name: "한 명만 선택" });
          await expect(individual).toBeEnabled({ timeout: PREPARE });
          await page.screenshot({ path: info.outputPath("posed-pair.png") });
          await activate(individual);
          const together = assistant.getByRole("button", { name: "둘 함께 선택" });
          await expect(together).toBeEnabled();
          await activate(together);
          await expect(individual).toBeEnabled();
          await activate(undo);
          await expect(assistant).not.toHaveAttribute("data-assistant-has-scene", "true");
          await activate(redo);
          await expect(options).toHaveCount(2, { timeout: PREPARE });
          expect(await figureIds(assistant)).toEqual(pair);
          return pair;
        });
        if (casting) await test.step("옷과 얼굴을 입힌 뒤 두 번째 교체만 취소하고 복원한다", async () => {
          const before = await renderedStageSample(canvas);
          await chooseActors(assistant, ids, info, activate);
          await renderedStageSample(canvas, before, PREPARE);
          await page.screenshot({ path: info.outputPath("dressed-pair.png") });
        });
        await test.step("옥상 배경과 벤치·랜턴·자판기만 취소하고 다시 추가한다", async () => {
          await activate(assistant.getByRole("button", { name: /^소품\s*가구/u }));
          await activate(assistant.getByRole("button", { name: "공간과 소품", exact: true }));
          const shelf = assistant.getByTestId("unified-stage-catalog");
          const search = shelf.getByRole("searchbox", { name: "배경과 소품 검색" });
          await search.fill("옥상 방과후 고백");
          await search.blur();
          await activate(shelf.getByTestId("unified-genre-bundle-rooftop-afterschool-breeze"));
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await expect(options).toHaveCount(6);
          for (const name of ["벤치", "랜턴", "자판기"]) await expect(options.filter({ hasText: name })).toHaveCount(1);
          const entries = await options.allTextContents();
          await activate(undo);
          await expect(options).toHaveCount(2);
          expect(await figureIds(assistant, names)).toEqual(ids);
          await activate(redo);
          await expect(options).toHaveText(entries, { timeout: PREPARE });
          expect(await figureIds(assistant, names)).toEqual(ids);
          await renderedStageSample(canvas);
          await checkStageAssistantLayout(page, info, "posed-rooftop");
          await page.screenshot({ path: info.outputPath("posed-rooftop.png") });
        });

        for (const step of ["frame", "finish"]) {
          await activate(primary);
          await expect(assistant).toHaveAttribute("data-step", step);
          await expect(primary).toBeEnabled({ timeout: PREPARE });
        }
        await activate(primary);
        await waitForStageInsertion(dialog, assistant, info);
        const saved = await readStage(page, info, "posed-cut");
        expect(saved.scene.nodes).toHaveLength(6);
        checkSavedPair(saved.scene, ids, casting);
        await writeFile(info.outputPath("posed-scene.json"), JSON.stringify(saved.scene));
        if (casting && mobile) {
          expect([...new Set(loaded)].sort()).toEqual(["dojin-mobile.glb", "seoyun-mobile.glb"]);
          for (const [index, actor] of ["seoyun", "dojin"].entries()) {
            const file = await readFile(`apps/web/public/assets/3d/webtoon-scenes/${actor}-mobile.glb`);
            const id = saved.scene.nodes.find(node => node.id === ids[index])?.attachmentId;
            expect(saved.scene.attachments.find(asset => asset.id === id)?.hash, actor)
              .toBe("sha256:" + createHash("sha256").update(file).digest("hex"));
          }
        }
        await saveDraft(page);
        await page.close();

        await test.step("저장한 원고를 새 탭에서 열어 배역과 구도를 다시 편집한다", async () => {
          const fresh = await context.newPage();
          const requestedAgain = watchCastFiles(fresh);
          await prepare(fresh, "/studio/canvas");
          await waitForStudioPageRestored(fresh, saved.sheet);
          await selectStudioLayerThroughNavigator(fresh, saved.layerId);
          const sheet = fresh.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
          const result = await readStage(fresh, info, "posed-cut-reopened");
          expect(result.scene).toEqual(saved.scene);
          await openTool(fresh, "bg3d");
          const reopened = await waitForStageAssistant(fresh.getByTestId("studio-bg3d-dialog").filter({ visible: true }), activate);
          await expect(items(reopened)).toHaveCount(6, { timeout: PREPARE });
          expect(await figureIds(reopened, names)).toEqual(ids);
          await renderedStageSample(reopened.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first());
          if (casting) expect(requestedAgain).toEqual([]);
          await fresh.screenshot({ path: info.outputPath("posed-rooftop-reopened.png") });
        });
        assertClean();
      } finally {
        await info.attach("pose-stage-diagnostics", { contentType: "application/json", body: JSON.stringify(diagnostics, null, 2) });
      }
    });
  });
}
