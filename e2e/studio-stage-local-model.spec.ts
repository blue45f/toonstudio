import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import {
  changedArea, checkStageAssistantLayout, createStudioStageJourney, frameSample, openStageFilters, PREPARE,
  renderedStageSample, settledStageFrame, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

/** 직접 만든 1초 동작이다. 0.5초에만 허리를 옆으로 30° 기울이고 다시 편다. */
function leaningMotion() {
  const half = Math.PI / 12;
  const values = [0, 0.5, 1, 0, 0, 0, 1, 0, 0, Math.sin(half), Math.cos(half), 0, 0, 0, 1];
  const binary = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => binary.writeFloatLE(value, i * 4));
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0" }, extensionsUsed: ["VRMC_vrm_animation"],
    extensions: { VRMC_vrm_animation: { specVersion: "1.0", humanoid: {
      humanBones: { hips: { node: 0 }, spine: { node: 1 } },
    } } },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ children: [1] }, { translation: [0, 0.2, 0] }],
    buffers: [{ byteLength: binary.length }],
    bufferViews: [{ buffer: 0, byteLength: 12 }, { buffer: 0, byteOffset: 12, byteLength: 48 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "SCALAR", min: [0], max: [1] },
      { bufferView: 1, componentType: 5126, count: 3, type: "VEC4" },
    ],
    animations: [{ samplers: [{ input: 0, output: 1, interpolation: "LINEAR" }],
      channels: [{ sampler: 0, target: { node: 1, path: "rotation" } }] }],
  }));
  const padded = 4 * Math.ceil(json.length / 4);
  const buffer = Buffer.alloc(28 + padded + binary.length, 0x20);
  [0x46546c67, 2, buffer.length, padded, 0x4e4f534a].forEach((value, i) => buffer.writeUInt32LE(value, i * 4));
  json.copy(buffer, 20);
  buffer.writeUInt32LE(binary.length, 20 + padded);
  buffer.writeUInt32LE(0x004e4942, 24 + padded);
  binary.copy(buffer, 28 + padded);
  return { name: "lean.vrma", mimeType: "model/gltf-binary", buffer };
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width < 768;
  test.describe(width + "px 장면 속 내 모델", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      locale: "ko-KR", serviceWorkers: "block", reducedMotion: "reduce" });

    test("창가의 시안에게 VRMA 한 시점만 적용하고 한 번에 되돌린 뒤 원고를 다시 연다",
      async ({ page, context, baseURL }, info) => {
        test.setTimeout(480_000);
        const { prepare, openTool, activate, saveDraft, assertClean, diagnostics } = createStudioStageJourney(baseURL, mobile);
        let current = page;
        const open = async (target: Page) => {
          await openTool(target, "bg3d");
          const dialog = target.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          return { dialog, editor: await waitForStageAssistant(dialog, activate) };
        };
        const selectLead = async (editor: Locator) => {
          await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          if (await editor.getAttribute("data-sheet-state") === "peek") {
            await activate(editor.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
          }
          const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
          await expect(picker.locator("option:enabled")).toHaveCount(2, { timeout: PREPARE });
          const id = await picker.locator("option:enabled").filter({ hasText: "시안" }).getAttribute("value");
          if (!id) throw new Error("창가 장면에서 시안을 찾을 수 없습니다.");
          if (await picker.inputValue() !== id) await picker.selectOption(id);
          await expect(picker).toHaveValue(id);
          return id;
        };
        try {
          await prepare(page, "/studio/draft/motion-" + randomUUID() + "?workspace=draw");
          const url = page.url();
          const { dialog, editor } = await open(page);
          const library = editor.getByTestId("webtoon-stage-library");
          await openStageFilters(library, activate);
          await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
          await activate(library.getByTestId("webtoon-stage-add-window-call"));
          const actorId = await selectLead(editor);
          const panel = editor.getByTestId("stage-motion-picker");
          const button = (name: string) => panel.getByRole("button", { name, exact: true });
          const canvas = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
          const undo = editor.getByRole("button", { name: "장면 실행 취소" });
          const redo = editor.getByRole("button", { name: "장면 다시 실행" });
          await activate(editor.getByRole("button", { name: "포즈 바로 가기", exact: true }));
          await activate(panel.locator("summary"));
          const before = await settledStageFrame(canvas, { timeout: PREPARE });
          await test.step("파일 선택기에서 세 시점이 있는 VRMA를 열고 중간 자세를 옆에서 확인한다", async () => {
            const [chooser] = await Promise.all([page.waitForEvent("filechooser"), activate(button("VRMA · BVH 열기"))]);
            await chooser.setFiles(leaningMotion());
            const time = panel.getByRole("slider", { name: /동작 시점/u });
            await expect(time.or(panel.getByRole("alert"))).toBeVisible({ timeout: PREPARE });
            await expect(panel.getByRole("alert")).toHaveCount(0);
            await expect(time).toHaveAttribute("max", "2");
            await expect(time).toHaveAttribute("aria-valuetext", "0.00초, 1번째 자세");
            const sketch = panel.getByRole("img", { name: "선택한 순간의 관절 미리보기" });
            await expect(sketch).toBeVisible();
            const start = await frameSample(sketch);
            await activate(button("다음 자세"));
            await expect(time).toHaveAttribute("aria-valuetext", "0.50초, 2번째 자세");
            const middle = await frameSample(sketch);
            expect(changedArea(start, middle), "중간 자세의 관절 미리보기").toBeGreaterThan(0.01);
            await activate(button("옆에서 보기"));
            await expect(button("옆에서 보기")).toHaveAttribute("aria-pressed", "true");
            expect(changedArea(middle, await frameSample(sketch)), "측면에서 본 관절 미리보기").toBeGreaterThan(0.01);
            await checkStageAssistantLayout(page, info, "motion-preview");
            await page.screenshot({ path: info.outputPath("motion-side.png") });
            await expect(redo).toBeDisabled();
            expect(changedArea(before.center, (await settledStageFrame(canvas)).center),
              "확인 전에는 3D 인물의 자세를 유지해야 합니다.").toBeLessThan(0.02);
          });
          await test.step("한 번만 적용하고 실행 취소·다시 실행 결과를 실제 무대에서 비교한다", async () => {
            await activate(panel.getByRole("button", { name: /이 자세 적용.*관절 1개/u }));
            await expect(panel.getByRole("status").or(panel.getByRole("alert")))
              .toHaveText("이 순간의 자세를 적용했어요.");
            const applied = await settledStageFrame(canvas, {
              matchesCenter: frame => changedArea(before.center, frame) > 0.025,
            });
            await page.screenshot({ path: info.outputPath("motion-applied.png") });
            const tolerance = changedArea(before.center, applied.center) / 3;
            await activate(undo);
            await expect(redo).toBeEnabled();
            await settledStageFrame(canvas, { matchesCenter: frame => changedArea(before.center, frame) < tolerance });
            await activate(redo);
            await expect(redo).toBeDisabled();
            await settledStageFrame(canvas, { matchesCenter: frame => changedArea(applied.center, frame) < tolerance });
          });
          const next = editor.locator(".scene-assistant__primary");
          await activate(next);
          await expect(editor).toHaveAttribute("data-step", "frame");
          await activate(next);
          await expect(editor).toHaveAttribute("data-step", "finish");
          await activate(next);
          await waitForStageInsertion(dialog, editor, info);
          const saved = await readStage(page, info, "motion-applied");
          expect(saved.scene.nodes).toHaveLength(2);
          expect(saved.scene.attachments).toHaveLength(2);
          const actor = saved.scene.nodes.find(node => node.id === actorId);
          expect(actor?.pose?.enabled).toBe(true);
          // 관절의 기준축이 달라도 회전각은 같다. 첫·끝 자세(0°) 대신 중간 자세(30°)가 기록되어야 한다.
          const turn = actor?.pose?.joints.at(-1);
          if (!turn || typeof turn !== "object" || !("rotationOffset" in turn) || !Array.isArray(turn.rotationOffset)) {
            throw new Error("저장한 시안의 포즈에 VRMA로 적용한 허리 회전이 없습니다.");
          }
          expect(turn.rotationOffset).toHaveLength(4);
          expect(Math.abs(turn.rotationOffset[3]), "시안의 30° 허리 회전").toBeCloseTo(Math.cos(Math.PI / 12), 5);
          expect(JSON.stringify(saved.scene)).not.toContain("lean.vrma");
          await saveDraft(page);
          await page.close();
          current = await context.newPage();
          await test.step("새 탭에서 같은 원고의 관절·세트·배역을 다시 편집할 수 있다", async () => {
            await prepare(current, url);
            await waitForStudioPageRestored(current, saved.sheet);
            await selectStudioLayerThroughNavigator(current, saved.layerId);
            const sheet = current.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
            if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
            await expect(sheet).toBeHidden();
            expect((await readStage(current, info, "motion-restored")).scene).toEqual(saved.scene);
            const reopened = (await open(current)).editor;
            expect(await selectLead(reopened)).toBe(actorId);
            const panel = reopened.getByTestId("stage-motion-picker");
            await activate(panel.locator("summary"));
            await expect(panel.getByRole("button", { name: "VRMA · BVH 열기" })).toBeEnabled();
            await expect(panel.getByRole("slider")).toHaveCount(0);
            await renderedStageSample(reopened.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first());
            await current.screenshot({ path: info.outputPath("motion-restored.png") });
          });
          assertClean();
        } catch (error) {
          if (!current.isClosed()) {
            await current.screenshot({ path: info.outputPath("motion-failure.png") });
            await info.attach("motion-messages", { contentType: "text/plain",
              body: (await current.locator('[role="alert"]:visible, [data-testid="stage-motion-picker"]:visible').allInnerTexts()).join("\n") });
          }
          throw error;
        } finally {
          await info.attach("motion-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
          if (current !== page) await current.close();
        }
      });

    test("배경과 시안이 있는 창가에 기기 인물을 더하고 한 번에 되돌린 뒤 세 모델을 한 컷에 저장한다", async ({ page, baseURL }, info) => {
      test.setTimeout(480_000);
      const { prepare, openTool, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      const requests: string[] = [];
      page.on("request", request => {
        if (new URL(request.url()).pathname.includes("/studio-ai/3d/")) requests.push(request.method());
      });
      await prepare(page, "/studio/draft/direct-model-" + randomUUID() + "?workspace=draw");
      await openTool(page, "bg3d");
      const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
      const editor = await waitForStageAssistant(dialog, activate);
      const library = editor.getByTestId("webtoon-stage-library");
      await openStageFilters(library, activate);
      await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
      await activate(library.getByTestId("webtoon-stage-add-window-call"));
      await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
      const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
      const items = picker.locator("option:enabled");
      await expect(items).toHaveCount(2, { timeout: PREPARE });
      const original = await items.allTextContents();
      expect(original.join(" ")).toContain("시안");
      await activate(editor.getByRole("button", { name: "이전", exact: true }));
      const own = editor.getByRole("button", { name: "내 GLB", exact: true });
      await activate(own);
      await expect(own).toHaveAttribute("aria-pressed", "true");
      await checkStageAssistantLayout(page, info, "device");
      const file = editor.getByLabel("이 기기의 GLB 파일");
      await file.setInputFiles("apps/web/public/assets/3d/toonstudio-props/reviewed-v1/study-desk-mobile.glb");
      const placement = editor.getByRole("group", { name: "무대에 놓을 크기" });
      const button = (name: string) => placement.getByRole("button", { name, exact: true });
      const preview = (degrees: number) => placement.getByRole("img", { name: "모델 배치 방향 " + degrees + "°", exact: true });
      const footprint = placement.locator("[data-model-footprint]");
      const input = placement.getByRole("spinbutton");
      await activate(button("소품"));
      await expect(input).toHaveValue("75", { timeout: PREPARE });
      await expect(footprint).toHaveText("예상 폭 112.5 · 깊이 65.9 cm");
      await activate(button("모델 미리보기"));
      await expect(preview(0)).toBeVisible({ timeout: PREPARE });
      const front = await frameSample(preview(0));
      await activate(button("오른쪽으로 90° 돌리기"));
      await expect(footprint).toHaveText("예상 폭 65.9 · 깊이 112.5 cm");
      await expect(preview(90)).toBeVisible();
      expect(changedArea(front, await frameSample(preview(90)))).toBeGreaterThan(0.04);
      await checkStageAssistantLayout(page, info, "desk-preview");
      await page.screenshot({ path: info.outputPath("desk-preview.png") });
      await activate(button("원래 방향으로 되돌리기"));
      await expect(preview(0)).toBeVisible();
      await activate(button("왼쪽으로 90° 돌리기"));
      await expect(preview(-90)).toBeVisible();
      await input.fill("80");
      await activate(button("파일 높이 75 cm"));
      await expect(input).toHaveValue("75");

      await file.setInputFiles("apps/web/public/assets/3d/webtoon-scenes/eunha-mobile.glb");
      await expect(button("원래 방향으로 되돌리기")).toBeDisabled({ timeout: PREPARE });
      await expect(button("모델 미리보기")).toHaveAttribute("aria-expanded", "false");
      await activate(button("인물"));
      await input.fill("167");
      const add = placement.getByRole("button", { name: "이 컷의 무대에 놓기" });
      await add.scrollIntoViewIfNeeded();
      await expect(add).toBeInViewport({ ratio: 0.98 });
      await checkStageAssistantLayout(page, info, "height");
      await page.screenshot({ path: info.outputPath("actor-height.png") });
      await activate(add);
      await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
      await expect(items).toHaveCount(3, { timeout: PREPARE });
      const added = await items.allTextContents();
      expect(added).toEqual(expect.arrayContaining(original));
      const canvas = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
      const two = await renderedStageSample(canvas);
      await page.screenshot({ path: info.outputPath("same-stage.png") });
      await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
      await expect(items).toHaveText(original);
      const one = await renderedStageSample(canvas);
      expect(changedArea(one, two)).toBeGreaterThan(0.01);
      await activate(editor.getByRole("button", { name: "장면 다시 실행" }));
      await expect(items).toHaveText(added);
      const restored = await renderedStageSample(canvas);
      expect(changedArea(one, restored)).toBeGreaterThan(0.01);
      expect(changedArea(two, restored)).toBeLessThan(changedArea(one, two));
      const next = editor.locator(".scene-assistant__primary");
      await activate(next);
      await expect(editor).toHaveAttribute("data-step", "frame");
      await activate(next);
      await expect(editor).toHaveAttribute("data-step", "finish");
      await activate(next);
      await waitForStageInsertion(dialog, editor, info);
      const { scene } = await readStage(page, info, "two-actors");
      expect(scene.nodes).toHaveLength(3);
      expect(scene.attachments).toHaveLength(3);
      const actor = scene.nodes.find(item => item.name.includes("시안"));
      const local = scene.nodes.find(item => item.name.includes("은하"));
      if (!actor || !local) throw new Error("원래 인물과 외부에서 가져온 인물이 모두 있어야 합니다.");
      const [x, , z] = actor.transform.position;
      expect(local.pose?.enabled).toBe(true);
      expect(local.pose?.joints.length).toBeGreaterThan(15);
      const [localX, , localZ] = local.transform.position;
      expect(Math.hypot(x - localX, z - localZ)).toBeGreaterThan(0.45);
      const attachment = scene.attachments.find(item => item.id === local.attachmentId);
      expect(attachment?.rights).toMatchObject({ status: "unknown", commercialUse: false });
      expect(attachment?.rights.aiGenerated).not.toBe("yes");
      expect(requests).toEqual([]);
      assertClean();
    });
  });
}
