import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { ARTWORK_PHONE_NAME, expectHeldPhone, inspectPhone, paintedPhone } from "./helpers/studio-artwork-grip";
import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import {
  changedArea, checkStageAssistantLayout, createStudioStageJourney, frameSample, openStageFilters, openStageGoals, PREPARE,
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

/** 오른쪽 손잡이와 유약 무늬가 있는 직접 그린 화병. 빈 모서리는 투명하게 둔다. */
async function paintedVase(page: Page) {
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 176;
    canvas.height = 224;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("그림을 준비할 수 없어요.");
    ctx.strokeStyle = "#ed9c41";
    ctx.lineWidth = 13;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(94, 60);
    ctx.bezierCurveTo(177, 14, 172, 129, 119, 141);
    ctx.stroke();
    const shape = new Path2D("M47 16 Q80 8 105 16 L97 26 L97 62 C97 87 158 84 138 165 L121 204 Q79 213 35 204 L18 165 C0 84 57 87 57 62 L57 26 Z");
    const glaze = ctx.createLinearGradient(13, 25, 136, 179);
    glaze.addColorStop(0, "#11456b");
    glaze.addColorStop(0.37, "#52dfc6");
    glaze.addColorStop(0.74, "#16859b");
    glaze.addColorStop(1, "#143562");
    ctx.fillStyle = glaze;
    ctx.fill(shape);
    ctx.clip(shape);
    ctx.strokeStyle = "#ffe7a2";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(44, 23);
    ctx.lineTo(109, 23);
    for (const y of [112, 170, 193]) {
      ctx.moveTo(4, y);
      ctx.quadraticCurveTo(69, y + 22, 155, y - 3);
    }
    ctx.stroke();
    ctx.fillStyle = "#fff2c2";
    ctx.fill(new Path2D("M61 125 L67 141 L85 146 L67 151 L61 168 L55 151 L39 146 L55 141 Z"));
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name: "glazed-vase.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") };
}

/** 다운로드한 장면 소품의 실제 정점 범위와 저장된 인스턴스 배율을 대조한다. */
async function inspectVase(page: Page, downloadButton: Locator, activate: (target: Locator) => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), activate(downloadButton)]);
  expect(download.suggestedFilename()).toMatch(/\.glb$/iu);
  const stream = await download.createReadStream();
  if (!stream) throw new Error("저장한 화병 파일을 읽지 못했어요.");
  const { buffer } = await import("node:stream/consumers");
  const { createHash } = await import("node:crypto");
  const bytes = await buffer(stream);
  expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
  expect(bytes.readUInt32LE(4)).toBe(2);
  expect(bytes.readUInt32LE(8)).toBe(bytes.length);
  expect(bytes.toString("ascii", 16, 20)).toBe("JSON");
  const glb: {
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min: number[]; max: number[] }[];
    images: { bufferView: number }[];
  } = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
  expect(glb.images[0].bufferView).toBeGreaterThanOrEqual(0);
  const positions = glb.accessors[glb.meshes[0].primitives[0].attributes.POSITION];
  const size = positions.max.map((high, axis) => high - positions.min[axis]);
  expect(size).toHaveLength(3);
  expect(Math.min(...size)).toBeGreaterThan(0);
  expect(size[1]).toBeCloseTo(0.86, 3);
  return { hash: "sha256:" + createHash("sha256").update(bytes).digest("hex"), size };
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width < 768;
  test.describe(width + "px 원고 소품", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      locale: "ko-KR", serviceWorkers: "block", reducedMotion: "reduce" });

    test("투명 PNG 화병을 돌려 보고 창가 인물 곁에 놓은 뒤 실행 취소·다시 실행과 원고 재개방을 확인한다",
      async ({ page, context, baseURL }, info) => {
        test.setTimeout(480_000);
        const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
        let current = page;
        const external: string[] = [];
        page.on("request", request => {
          if (new URL(request.url()).pathname.includes("/studio-ai/3d/")) external.push(request.method());
        });
        const open = async (target: Page) => {
          await openTool(target, "bg3d");
          const dialog = target.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          return { dialog, editor: await waitForStageAssistant(dialog, activate) };
        };
        const objects = async (editor: Locator) => {
          await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          if (await editor.getAttribute("data-sheet-state") === "peek") {
            await activate(editor.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
          }
          return editor.getByRole("combobox", { name: "장면에서 편집할 물체" }).locator("option:enabled");
        };
        const viewport = (editor: Locator) => editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        try {
          await prepare(page, "/studio/draft/painted-vase-" + randomUUID() + "?workspace=draw");
          const url = page.url();
          const { dialog, editor } = await open(page);
          const library = editor.getByTestId("webtoon-stage-library");
          await openStageFilters(library, activate);
          await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
          await activate(library.getByTestId("webtoon-stage-add-window-call"));
          const initial = await objects(editor);
          await expect(initial).toHaveCount(2, { timeout: PREPARE });
          const before = await initial.allTextContents();
          expect(before.join(" ")).toContain("시안");
          const ids = await initial.evaluateAll(options => options.map(option => option.getAttribute("value")));
          await activate(editor.getByRole("button", { name: "이전", exact: true }));
          const props = editor.locator('[data-scene-goal="props"]');
          if (!await props.isVisible()) await activate(editor.locator("[data-scene-goal-toggle]"));
          await activate(props);
          await activate(editor.getByRole("button", { name: "원고에서 추출", exact: true }));
          const panel = editor.getByTestId("studio-reverse-asset-kit-panel");
          const manual = panel.getByRole("button", { name: "투명 PNG로 바로 입체화", exact: true });
          const preview = panel.getByRole("img", { name: /방향키/u });
          await test.step("원고를 열고 분석 권한을 확인한 뒤 투명 영역으로 입체화한다", async () => {
            await panel.getByTestId("reverse-kit-source-file-input").setInputFiles(await paintedVase(page));
            const consent = panel.getByRole("checkbox", { name: /이용 허락을 받은/u });
            await expect(consent).toBeVisible();
            await expect(consent).not.toBeChecked();
            await expect(preview).toHaveCount(0);
            await activate(consent);
            await expect(consent).toBeChecked();
            await activate(manual);
            await activate(panel.getByRole("button", { name: "둥글게", exact: true }));
            const heightCm = panel.getByLabel(/^높이/u);
            await heightCm.fill("86");
            await heightCm.blur();
            await expect(heightCm).toHaveValue("86");
            const thickness = panel.getByLabel(/^두께/u);
            const thicknessBefore = await thickness.inputValue();
            await thickness.press(await thickness.getAttribute("type") === "range" ? "ArrowRight" : "ArrowUp");
            await expect(thickness).not.toHaveValue(thicknessBefore);
            await expect(preview).toBeVisible({ timeout: PREPARE });
            const angles = panel.getByRole("group", { name: "미리보기 시점" });
            await activate(angles.getByRole("button", { name: "정면", exact: true }));
            await preview.scrollIntoViewIfNeeded();
            await preview.focus();
            const front = await renderedStageSample(preview);
            for (let i = 0; i < 5; i++) await preview.press("ArrowRight");
            await expect.poll(async () => changedArea(front, await frameSample(preview)),
              { message: "손잡이가 한쪽에 있는 화병을 옆으로 돌려 봅니다." }).toBeGreaterThan(0.025);
            await checkStageAssistantLayout(page, info, "vase-preview");
            await page.screenshot({ path: info.outputPath("vase-side.png") });
            await activate(angles.getByRole("button", { name: "옆면", exact: true }));
            await expect.poll(async () => changedArea(front, await frameSample(preview))).toBeGreaterThan(0.04);
            await activate(angles.getByRole("button", { name: "뒷면", exact: true }));
            await expect.poll(async () => changedArea(front, await frameSample(preview))).toBeGreaterThan(0.025);
            await activate(angles.getByRole("button", { name: "맞춤", exact: true }));
            await preview.press("Home");
            await expect.poll(async () => changedArea(front, await frameSample(preview))).toBeLessThan(0.01);
          });
          const rights = panel.getByRole("combobox", { name: /원화 이용 권리/u });
          const commercial = panel.getByRole("checkbox", { name: /상업적 이용 가능/u });
          await expect(commercial).not.toBeChecked();
          await rights.selectOption("owned");
          await activate(commercial);
          await expect(commercial).toBeChecked();
          const model = await inspectVase(page, panel.getByText("GLB 파일 받기", { exact: true }), activate);
          const place = panel.getByRole("button", { name: "장면에 놓기", exact: true });
          await place.scrollIntoViewIfNeeded();
          await expect(place).toBeInViewport({ ratio: 0.98 });
          await checkStageAssistantLayout(page, info, "vase-placement");
          await activate(place);
          const items = await objects(editor);
          await expect(items).toHaveCount(3, { timeout: PREPARE });
          const added = await items.allTextContents();
          expect(added).toEqual(expect.arrayContaining(before));
          const propId = await items.evaluateAll((options, existing) => options.map(option => option.getAttribute("value"))
            .find(id => id && !existing.includes(id)), ids);
          if (!propId) throw new Error("추가한 화병을 찾지 못했어요.");
          await test.step("화병만 한 번에 되돌리고 다시 실행해 원래 장면과 비교한다", async () => {
            const canvas = viewport(editor);
            const placed = await renderedStageSample(canvas);
            await page.screenshot({ path: info.outputPath("vase-on-stage.png") });
            await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
            await expect(items).toHaveText(before);
            const undone = await renderedStageSample(canvas);
            const difference = changedArea(placed, undone);
            expect(difference, "배경과 배역은 그대로 두고 화병만 사라져야 합니다.").toBeGreaterThan(0.005);
            await activate(editor.getByRole("button", { name: "장면 다시 실행" }));
            await expect(items).toHaveText(added);
            const restored = await renderedStageSample(canvas);
            expect(changedArea(placed, restored)).toBeLessThan(difference / 2);
          });
          const next = editor.locator(".scene-assistant__primary");
          await activate(next);
          await expect(editor).toHaveAttribute("data-step", "frame");
          await activate(next);
          await expect(editor).toHaveAttribute("data-step", "finish");
          await activate(next);
          await waitForStageInsertion(dialog, editor, info);
          const saved = await readStage(page, info, "vase-applied");
          expect(saved.scene.nodes).toHaveLength(3);
          expect(saved.scene.attachments).toHaveLength(3);
          expect(saved.scene.nodes.map(node => node.id)).toEqual(expect.arrayContaining(ids));
          const vase = saved.scene.nodes.find(node => node.id === propId);
          if (!vase || !("scale" in vase.transform) || !Array.isArray(vase.transform.scale)) {
            throw new Error("저장한 화병의 크기를 확인할 수 없습니다.");
          }
          const file = saved.scene.attachments.find(item => item.id === vase.attachmentId);
          expect(file?.hash).toBe(model.hash);
          expect(file?.rights).toMatchObject({ status: "owned", commercialUse: true });
          // 무대에 불러올 때 가장 긴 변을 2m로 맞추므로, 저장된 배율까지 반영한 실제 높이를 비교한다.
          expect(model.size[1] * 2 / Math.max(...model.size) * vase.transform.scale[1]).toBeCloseTo(0.86, 3);
          await saveDraft(page);
          await page.close();
          current = await context.newPage();
          await prepare(current, url);
          await waitForStudioPageRestored(current, saved.sheet);
          await selectStudioLayerThroughNavigator(current, saved.layerId);
          const sheet = current.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
          expect((await readStage(current, info, "vase-restored")).scene).toEqual(saved.scene);
          const reopened = (await open(current)).editor;
          await expect(await objects(reopened)).toHaveText(added);
          await renderedStageSample(viewport(reopened), undefined, PREPARE);
          await current.screenshot({ path: info.outputPath("vase-restored.png") });
          expect(external).toEqual([]);
          assertClean();
        } catch (error) {
          if (!current.isClosed()) {
            await current.screenshot({ path: info.outputPath("vase-failure.png") });
            await info.attach("vase-messages", { contentType: "text/plain",
              body: (await current.locator('[role="alert"]:visible, [data-testid="studio-reverse-asset-kit-panel"]:visible').allInnerTexts()).join("\n") });
          }
          throw error;
        } finally {
          await info.attach("vase-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
          if (current !== page) await current.close();
        }
      });

    test("투명 PNG에서 만든 14cm 휴대폰을 오른손에 쥐고 실행 취소·다시 실행한 뒤 원고를 다시 연다",
      async ({ page, context, baseURL }, info) => {
        test.setTimeout(600_000);
        const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
        let current = page;
        const external: string[] = [];
        context.on("request", request => {
          if (new URL(request.url()).pathname.includes("/studio-ai/3d/")) external.push(request.method());
        });
        const open = async (target: Page) => {
          await openTool(target, "bg3d");
          const dialog = target.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          return { dialog, editor: await waitForStageAssistant(dialog, activate) };
        };
        const viewport = (editor: Locator) => editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const objects = async (editor: Locator, count: number) => {
          await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          if (await editor.getAttribute("data-sheet-state") === "peek") {
            await activate(editor.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
          }
          const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
          const items = picker.locator("option:enabled");
          await expect(items).toHaveCount(count, { timeout: PREPARE });
          const ids = await items.evaluateAll(options => options.map(option => option.getAttribute("value")));
          return { picker, items, ids };
        };
        const selectHand = async (editor: Locator, actorId: string) => {
          const { picker, ids } = await objects(editor, 3);
          if (await picker.inputValue() !== actorId) await picker.selectOption(actorId);
          await expect(picker).toHaveValue(actorId);
          const panel = editor.getByTestId("stage-grip-tools");
          await expect(panel).toBeVisible({ timeout: PREPARE });
          await activate(editor.getByRole("group", { name: "선택 인물 바로 가기" })
            .getByRole("button", { name: "소품 바로 가기", exact: true }));
          const right = panel.getByRole("group", { name: "소품을 들 손" }).getByRole("button", { name: /^오른손/u });
          if (await right.getAttribute("aria-pressed") !== "true") await activate(right);
          await expect(right).toHaveAttribute("aria-pressed", "true");
          const hold = panel.getByRole("group", { name: "원화로 만든 소품" }).getByRole("button", { name: /오른손에 들기$/u });
          const detach = panel.getByRole("button", { name: "손에서 분리", exact: true });
          return { picker, ids, right, hold, detach, error: panel.getByRole("alert") };
        };
        try {
          await prepare(page, "/studio/draft/painted-phone-" + randomUUID() + "?workspace=draw");
          const url = page.url();
          const { dialog, editor } = await open(page);
          const library = editor.getByTestId("webtoon-stage-library");
          await openStageFilters(library, activate);
          await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
          await activate(library.getByTestId("webtoon-stage-add-window-call"));
          const initial = await objects(editor, 2);
          const actorId = await initial.items.filter({ hasText: "시안" }).getAttribute("value");
          if (!actorId) throw new Error("창가 장면에서 시안을 찾을 수 없습니다.");
          await activate(editor.getByRole("button", { name: "이전", exact: true }));
          await openStageGoals(editor, activate);
          await activate(editor.locator('[data-scene-goal="props"]'));
          await activate(editor.getByRole("button", { name: "원고에서 추출", exact: true }));
          const panel = editor.getByTestId("studio-reverse-asset-kit-panel");
          const model = await test.step("내 원화를 얇게 입체화하고 실제 GLB의 높이와 권리를 확인한다", async () => {
            await panel.getByTestId("reverse-kit-source-file-input").setInputFiles(await paintedPhone(page));
            await panel.getByRole("textbox", { name: "소품 이름", exact: true }).fill(ARTWORK_PHONE_NAME);
            const consent = panel.getByRole("checkbox", { name: /이용 허락을 받은/u });
            await expect(consent).not.toBeChecked();
            await activate(consent);
            await activate(panel.getByRole("button", { name: "투명 PNG로 바로 입체화", exact: true }));
            await activate(panel.getByRole("button", { name: "얇게", exact: true }));
            await expect(panel.getByLabel(/^두께/u)).toHaveValue("9");
            const heightCm = panel.getByLabel(/^높이/u);
            await heightCm.fill("14");
            await heightCm.blur();
            await expect(heightCm).toHaveValue("14");
            const preview = panel.getByRole("img", { name: /방향키/u });
            await expect(preview).toBeVisible({ timeout: PREPARE });
            const rights = panel.getByRole("combobox", { name: /원화 이용 권리/u });
            const commercial = panel.getByRole("checkbox", { name: /상업적 이용 가능/u });
            const download = panel.getByRole("button", { name: "GLB 파일 받기", exact: true });
            await expect(rights).toHaveValue("unknown");
            await expect(commercial).toBeDisabled();
            await expect(download).toBeDisabled();
            await rights.selectOption("owned");
            await expect(commercial).toBeEnabled();
            await expect(commercial).not.toBeChecked();
            await expect(download).toBeEnabled({ timeout: PREPARE });
            await preview.scrollIntoViewIfNeeded();
            await renderedStageSample(preview);
            await checkStageAssistantLayout(page, info, "phone-preview");
            await page.screenshot({ path: info.outputPath("phone-preview.png") });
            return inspectPhone(page, download, activate);
          });
          await activate(panel.getByRole("button", { name: "장면에 놓기", exact: true }));
          const { picker, ids, right, hold, detach, error } = await selectHand(editor, actorId);
          expect(ids).toEqual(expect.arrayContaining(initial.ids));
          const propId = ids.find(id => id && !initial.ids.includes(id));
          if (!propId) throw new Error("배치한 휴대폰을 찾을 수 없습니다.");
          await expect(hold).toBeEnabled({ timeout: PREPARE });
          await expect(hold).toContainText(ARTWORK_PHONE_NAME);
          await expect(hold).toBeInViewport({ ratio: 0.98 });
          await checkStageAssistantLayout(page, info, "phone-choice");
          await page.screenshot({ path: info.outputPath("phone-choice.png") });
          await test.step("같은 휴대폰과 손동작을 한 번에 되돌리고 다시 쥔다", async () => {
            const canvas = viewport(editor);
            const before = await settledStageFrame(canvas, { timeout: PREPARE });
            await activate(hold);
            await expect(detach.or(error)).toBeVisible({ timeout: PREPARE });
            await expect(error).toHaveCount(0);
            await expect(detach).toBeEnabled();
            await expect(right).toContainText(ARTWORK_PHONE_NAME);
            await expect(hold).toHaveCount(0);
            await expect(picker).toHaveValue(actorId);
            const held = await settledStageFrame(canvas, {
              timeout: PREPARE, matchesCenter: frame => changedArea(before.center, frame) > 0.003,
            });
            const tolerance = changedArea(before.center, held.center) / 3;
            await checkStageAssistantLayout(page, info, "phone-held");
            await page.screenshot({ path: info.outputPath("phone-held.png") });
            const redo = editor.getByRole("button", { name: "장면 다시 실행" });
            await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
            await expect(redo).toBeEnabled();
            expect((await selectHand(editor, actorId)).ids).toEqual(expect.arrayContaining(ids));
            await expect(hold).toBeEnabled();
            await expect(hold).toContainText(ARTWORK_PHONE_NAME);
            await expect(detach).toHaveCount(0);
            await expect(right).not.toContainText(ARTWORK_PHONE_NAME);
            await settledStageFrame(canvas, { matchesCenter: frame => changedArea(before.center, frame) < tolerance });
            await activate(redo);
            await expect(redo).toBeDisabled();
            expect((await selectHand(editor, actorId)).ids).toEqual(expect.arrayContaining(ids));
            await expect(right).toContainText(ARTWORK_PHONE_NAME);
            await expect(detach).toBeEnabled();
            await settledStageFrame(canvas, { matchesCenter: frame => changedArea(held.center, frame) < tolerance });
          });
          const next = editor.locator(".scene-assistant__primary");
          await activate(next);
          await expect(editor).toHaveAttribute("data-step", "frame");
          await activate(next);
          await expect(editor).toHaveAttribute("data-step", "finish");
          await activate(next);
          await waitForStageInsertion(dialog, editor, info);
          const saved = await readStage(page, info, "phone-applied");
          expect(saved.scene.nodes.map(node => node.id)).toEqual(expect.arrayContaining(ids));
          expectHeldPhone(saved.scene, actorId, propId, model);
          await saveDraft(page);
          await page.close();
          current = await context.newPage();
          await test.step("새 탭에서 장면을 복원하고 손에 든 휴대폰을 확대해 분리한다", async () => {
            await prepare(current, url);
            await waitForStudioPageRestored(current, saved.sheet);
            await selectStudioLayerThroughNavigator(current, saved.layerId);
            const sheet = current.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
            if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
            await expect(sheet).toBeHidden();
            expect((await readStage(current, info, "phone-restored")).scene).toEqual(saved.scene);
            const reopened = (await open(current)).editor;
            const restored = await selectHand(reopened, actorId);
            expect(restored.ids).toEqual(expect.arrayContaining(ids));
            await expect(restored.right).toContainText(ARTWORK_PHONE_NAME, { timeout: PREPARE });
            await expect(restored.detach).toBeEnabled();
            const closeUp = reopened.getByRole("group", { name: "선택 인물 확대" }).getByRole("button", { name: "오른손 크게 보기" });
            await activate(closeUp);
            await expect(reopened.getByTestId("studio-bg3d-viewport")).toHaveAttribute("data-stage-actor-detail", "rightHand");
            await renderedStageSample(viewport(reopened), undefined, PREPARE);
            await checkStageAssistantLayout(current, info, "phone-restored");
            await current.screenshot({ path: info.outputPath("phone-restored.png") });
            await activate(reopened.getByRole("button", { name: "확대 전 구도로 돌아가기" }));
            await activate(restored.detach);
            await expect(restored.hold).toBeEnabled();
            await expect(restored.hold).toContainText(ARTWORK_PHONE_NAME);
            await expect(restored.right).not.toContainText(ARTWORK_PHONE_NAME);
            expect((await objects(reopened, 3)).ids).toEqual(expect.arrayContaining(ids));
          });
          expect(external).toEqual([]);
          assertClean();
        } catch (error) {
          if (!current.isClosed()) {
            await current.screenshot({ path: info.outputPath("phone-failure.png") });
            await info.attach("phone-messages", { contentType: "text/plain",
              body: (await current.locator('[role="alert"]:visible, [data-testid="studio-reverse-asset-kit-panel"]:visible').allInnerTexts()).join("\n") });
          }
          throw error;
        } finally {
          await info.attach("phone-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
          if (current !== page) await current.close();
        }
      });
  });
}
