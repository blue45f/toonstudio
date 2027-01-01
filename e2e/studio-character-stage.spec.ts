import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { decodePng } from "image-js";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";
import { openStudioLayerNavigator, selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { ARTWORK_PHONE_NAME, inspectPhone, paintedPhone } from "./helpers/studio-artwork-grip";
import { openBg3dUiCamera, selectBg3dUiTask } from "./helpers/studio-bg3d-editor-ui-journey.mjs";
import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { closeStageSheet, GREETING_POSE, readLinkedScene, readStageSnapshot, selectStageActor, waitForLinkedActor } from "./helpers/studio-linked-stage";
import { checkStageCharacterDiscard } from "./helpers/studio-stage-edit-confirmations";
import { checkStageAssistantLayout, createStudioStageJourney, openStageGoals, PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion } from "./helpers/studio-stage-journey";

const BOX_X = 1;

/** 인사 포즈에서 루미의 손이 뷰포트 밖으로 나가지 않고, 상체가 실제로 보이는지 픽셀로 검사한다. */
async function greetingMargins(canvas: Locator) {
  const screenshot = await canvas.screenshot();
  return canvas.evaluate(async (_, encoded) => {
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    try {
      const { width, height } = image;
      const context = new OffscreenCanvas(width, height).getContext("2d");
      if (!context) throw new Error("모델 화면을 읽지 못했어요.");
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, width, height).data;
      // 좌우 조작 버튼·하단 상태 표시를 피해 손과 셔츠가 그려진 범위를 찾는다.
      let top = height, bottom = -1;
      for (let y = 0; y < height * 0.9; y++) {
        let lit = 0;
        for (let x = Math.ceil(width * 0.22); x < width * 0.7; x++) {
          const i = (y * width + x) * 4;
          if (pixels[i] > 197 && pixels[i + 1] > 161 && pixels[i + 2] > 152) lit++;
        }
        if (lit >= 3) {
          top = Math.min(top, y);
          bottom = y;
        }
      }
      return { width, height, top, bottom, inFrame: top >= height * 0.025 && top < height * 0.24 && bottom > height * 0.52 };
    } finally {
      image.close();
    }
  }, screenshot.toString("base64"));
}

/** 흰 바닥 위 기본 인물의 갈색 머리와 양쪽 검은 신발을 찾는다. 테두리와 그림자는 제외한다. */
async function readFullBody(canvas: Locator) {
  await renderedStageSample(canvas, undefined, PREPARE);
  const { width, height, data } = decodePng(await canvas.screenshot()).convertColor("RGBA").getRawImage();
  let top = height, bottom = 0, hair = 0, hairX = 0;
  const shoes = new Set<number>();
  for (let y = 0; y < height; y++) {
    for (let x = Math.ceil(width * 0.1); x < width * 0.65; x++) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (y < height * 0.35 && r > g + 10 && r < 145 && b < 85) {
        top = Math.min(top, y);
        hairX += x;
        hair++;
      }
      if (y > height * 0.85 && Math.max(r, g, b) < 74) {
        bottom = Math.max(bottom, y);
        shoes.add(x);
      }
    }
  }
  // 머리와 발이 프레임에 모두 들어오고, 두 발 사이에 바닥이 보여야 한다.
  expect(hair).toBeGreaterThan(50);
  const center = hairX / hair;
  expect(center / width).toBeGreaterThan(0.28);
  expect(center / width).toBeLessThan(0.38);
  expect(top / height).toBeGreaterThan(0.04);
  expect(top / height).toBeLessThan(0.15);
  expect(bottom / height).toBeGreaterThan(0.87);
  expect(bottom / height).toBeLessThan(0.97);
  const left = Math.min(...shoes), right = Math.max(...shoes);
  expect(center - left).toBeGreaterThan(height * 0.05);
  expect(right - center).toBeGreaterThan(height * 0.05);
  expect(shoes.has(Math.round(center))).toBe(false);
  return [top / height, bottom / height, center / width, left / width, right / width];
}

async function readScene(page: Page, info: TestInfo, label: string, boxId: string, actorX: number) {
  const result = await readLinkedScene(page, info, label);
  expect(result.placement.position[0]).toBeCloseTo(actorX, 4);
  const boxes = result.snapshot.background.nodes.filter(node => node.id === boxId && node.kind === "primitive");
  expect(boxes).toHaveLength(1);
  expect(boxes[0].transform.position[0]).toBeCloseTo(BOX_X, 4);
  return result;
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  const button = (root: Locator, name: string) => root.getByRole("button", { name, exact: true }).filter({ visible: true });
  test.describe(width + "px 캐릭터와 배경 연출", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("원고와 연결된 인물에게 휴대폰을 쥐여 한 컷에만 저장하고 다시 열어 제자리로 돌려놓는다",
      async ({ page, context, baseURL }, info) => {
        test.setTimeout(600_000);
        const { prepare, diagnostics, openTool, activate, saveDraft, assertClean } = createStudioStageJourney(baseURL, mobile);
        let current = page;
        const requests: string[] = [];
        context.on("request", request => {
          if (new URL(request.url()).pathname.includes("/studio-ai/3d/")) requests.push(request.method());
        });
        const showTools = async (assistant: Locator) => {
          if (await assistant.getAttribute("data-sheet-state") === "peek") {
            await activate(button(assistant, "도구 패널 펼치기"));
          }
        };
        const hand = (assistant: Locator) => assistant.locator("[data-stage-actor-artwork]");
        const viewHand = async (assistant: Locator, label: string) => {
          const viewport = assistant.getByTestId("studio-bg3d-viewport");
          const tools = assistant.getByRole("group", { name: "선택 인물 확대" });
          await activate(button(tools, "오른손 크게 보기"));
          await expect(viewport).toHaveAttribute("data-stage-actor-detail", "rightHand");
          await renderedStageSample(viewport.locator("canvas:visible").first(), undefined, PREPARE);
          await checkStageAssistantLayout(current, info, label);
          await current.screenshot({ path: info.outputPath(label + ".png") });
          await activate(button(assistant, "확대 전 구도로 돌아가기"));
        };
        try {
          await prepare(page, "/studio/draft/linked-phone-" + randomUUID() + "?workspace=draw");
          const url = page.url();
          await openTool(page, "vrm3d");
          const character = page.locator('[data-character-shaper="true"]');
          const place = character.locator('[data-character-stage-placement="' + (mobile ? "dock" : "header") + '"]');
          await expect(place).toBeEnabled({ timeout: PREPARE });
          await activate(character.locator('[data-character-category="pose"]'));
          await activate(character.locator('[data-character-subslot-tabs] [data-character-slot="pose"]'));
          await activate(character.locator('[data-character-slot-card="pose:' + GREETING_POSE + '"]'));
          await expect(place).toBeEnabled({ timeout: PREPARE });
          await activate(place);
          await expect(character).toBeHidden({ timeout: PREPARE });
          const { dialog, assistant } = await waitForLinkedActor(page, activate);
          const phone = await test.step("원고 인물은 유지하고 작가의 그림을 14cm 소품으로 만든다", async () => {
            await openStageGoals(assistant, activate);
            await activate(assistant.locator('[data-scene-goal="props"]'));
            await activate(button(assistant, "원고에서 추출"));
            const panel = assistant.getByTestId("studio-reverse-asset-kit-panel");
            await panel.getByTestId("reverse-kit-source-file-input").setInputFiles(await paintedPhone(page));
            await panel.getByRole("textbox", { name: "소품 이름", exact: true }).fill(ARTWORK_PHONE_NAME);
            await activate(panel.getByRole("checkbox", { name: /이용 허락을 받은/u }));
            await activate(button(panel, "투명 PNG로 바로 입체화"));
            await activate(button(panel, "얇게"));
            const height = panel.getByLabel(/^높이/u);
            await height.fill("14");
            await height.blur();
            await expect(height).toHaveValue("14");
            await expect(panel.getByLabel(/^두께/u)).toHaveValue("9");
            const preview = panel.getByRole("img", { name: /방향키/u });
            await expect(preview).toBeVisible({ timeout: PREPARE });
            const rights = panel.getByRole("combobox", { name: /원화 이용 권리/u });
            const download = button(panel, "GLB 파일 받기");
            const commercial = panel.getByRole("checkbox", { name: /상업적 이용 가능/u });
            await expect(rights).toHaveValue("unknown");
            await expect(download).toBeDisabled();
            await rights.selectOption("owned");
            await expect(commercial).toBeEnabled();
            await expect(commercial).not.toBeChecked();
            await expect(download).toBeEnabled({ timeout: PREPARE });
            const measured = await inspectPhone(page, download, activate);
            await activate(button(panel, "장면에 놓기"));
            return measured;
          });
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await showTools(assistant);
          const key = await selectStageActor(assistant);
          await test.step("원고 배역의 손과 소품을 함께 되돌리고 다시 적용한다", async () => {
            const action = hand(assistant);
            const hold = button(action, "오른손에 쥐기");
            const release = button(action, "제자리로 돌려놓기");
            await expect(action).toContainText(ARTWORK_PHONE_NAME);
            await expect(hold).toBeEnabled({ timeout: PREPARE });
            await hold.scrollIntoViewIfNeeded();
            await checkStageAssistantLayout(page, info, "linked-grip");
            await page.screenshot({ path: info.outputPath("linked-grip.png") });
            await activate(hold);
            await expect(release).toBeVisible();
            await expect(action).toContainText("오른손에 든 원화 소품");
            await expect(button(assistant, "가로 +10 cm")).toBeEnabled({ timeout: PREPARE });
            await activate(button(assistant, "장면 실행 취소"));
            await expect(hold).toBeEnabled({ timeout: PREPARE });
            await activate(button(assistant, "장면 다시 실행"));
            await expect(release).toBeEnabled({ timeout: PREPARE });
            expect(await selectStageActor(assistant)).toBe(key);
            await viewHand(assistant, "linked-hand");
          });
          const primary = assistant.locator(".scene-assistant__primary");
          for (const step of ["frame", "finish"]) {
            await activate(primary);
            await expect(assistant).toHaveAttribute("data-step", step);
            await expect(primary).toBeEnabled({ timeout: PREPARE });
          }
          await activate(primary);
          await waitForStageInsertion(dialog, assistant, info);
          const saved = await readStageSnapshot(page, info, "linked-phone-saved");
          const models = saved.snapshot.background.nodes.filter(node => node.kind === "model" && node.name.includes(ARTWORK_PHONE_NAME));
          expect(models).toHaveLength(1);
          const model = models[0];
          if (!model?.attachmentId) throw new Error("휴대폰이 장면에서 사라졌습니다.");
          // 손을 확대한 뒤 복귀한 구도는 원래 바닥 소품(14cm)이 아니라 인물을 비춰야 한다.
          expect(saved.snapshot.background.camera.target[1]).toBeGreaterThan(model.transform.position[1] + 0.14);
          expect(saved.snapshot.background.attachments.find(file => file.id === model.attachmentId)).toMatchObject({
            hash: phone.hash, source: "local-library", metricPolicy: "authored-metres",
            rights: { status: "owned", commercialUse: false },
          });
          expect(saved.snapshot.links.stages[0].characters[0]).toMatchObject({
            elementId: saved.snapshot.actorId,
            heldArtwork: { side: "right", propNodeId: model.id, hash: phone.hash },
          });
          // The shared stage owns the grip: the original VRM source never owns the artwork file.
          expect(model.parentId ?? null).toBeNull();
          expect(JSON.stringify(saved.snapshot.character)).not.toContain(phone.hash);
          await saveDraft(page);
          await page.close();
          current = await context.newPage();
          await prepare(current, url);
          await waitForStudioPageRestored(current, saved.sheet);
          await selectStudioLayerThroughNavigator(current, saved.snapshot.backgroundId);
          await closeStageSheet(current, activate);
          const restored = await readStageSnapshot(current, info, "linked-phone-restored");
          expect(restored.snapshot).toEqual(saved.snapshot);
          await openTool(current, "bg3d");
          const reopened = (await waitForLinkedActor(current, activate)).assistant;
          await showTools(reopened);
          expect(await selectStageActor(reopened)).toBe(key);
          await expect(hand(reopened)).toContainText("오른손에 든 원화 소품");
          await viewHand(reopened, "linked-reopened");
          await activate(button(hand(reopened), "제자리로 돌려놓기"));
          await expect(button(hand(reopened), "오른손에 쥐기")).toBeEnabled({ timeout: PREPARE });
          expect(await selectStageActor(reopened)).toBe(key);
          await activate(button(reopened, "장면 실행 취소"));
          await expect(button(hand(reopened), "제자리로 돌려놓기")).toBeEnabled({ timeout: PREPARE });
          expect(requests).toEqual([]);
          assertClean();
        } catch (error) {
          if (!current.isClosed()) await current.screenshot({ path: info.outputPath("linked-phone-failure.png") });
          throw error;
        } finally {
          await info.attach("linked-diagnostics", { body: JSON.stringify(diagnostics), contentType: "application/json" });
          if (current !== page && !current.isClosed()) await current.close();
        }
      });

    test("컷 범위를 펼치고 접어도 전신 구도와 양발이 같은 자리에 보인다", async ({ page, baseURL }, info) => {
      test.setTimeout(420_000);
      const { prepare, diagnostics, openTool, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/portrait-frame-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        const place = page.locator('[data-character-stage-placement="' + (mobile ? "dock" : "header") + '"]');
        await expect(place).toBeEnabled({ timeout: PREPARE });
        await activate(place);
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        await expect(assistant.locator('[data-stage-character-capture="included"] [role="status"]'))
          .toHaveText("원고 인물 1명 포함", { timeout: PREPARE });
        const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        for (const [preset, aspect] of [["16-9", 16 / 9], ["9-16", 9 / 16]] as const) {
          await activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
          await assistant.getByRole("combobox", { name: "삽입 비율" }).selectOption(preset);
          const checkSize = () => expect.poll(async () => {
            const bounds = await canvas.boundingBox();
            return bounds ? Math.abs(bounds.width - bounds.height * aspect) : Infinity;
          }, { timeout: PREPARE }).toBeLessThan(1.1);
          await checkSize();
          const full = assistant.getByTestId("stage-portrait-shots").getByRole("button", { name: /전신 담기$/u });
          await expect(full).toBeEnabled({ timeout: PREPARE });
          await activate(full);
          const anchor = button(assistant.getByRole("group", { name: "구도 속 인물 위치" }), "왼쪽");
          await activate(anchor);
          await expect(anchor).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
          const before = await readFullBody(canvas);
          const verify = async () => {
            await checkSize();
            const after = await readFullBody(canvas);
            after.forEach((value, i) => expect(Math.abs(value - before[i])).toBeLessThan(0.03));
          };
          await activate(assistant.locator(".scene-assistant__primary"));
          await expect(assistant).toHaveAttribute("data-step", "finish");
          await verify();
          if (mobile) {
            await activate(button(assistant, "컷 범위 보기"));
            await expect(assistant).toHaveAttribute("data-sheet-state", "peek");
            await verify();
            await page.screenshot({ path: info.outputPath("preview-" + preset + ".png") });
            await activate(button(assistant, "삽입 설정 열기"));
            await expect(assistant).toHaveAttribute("data-sheet-state", "half");
            await verify();
          }
          await checkStageAssistantLayout(page, info, "portrait-frame-" + preset);
        }
        assertClean();
      } finally {
        await info.attach("portrait-frame", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("직접 만든 캐릭터와 도형을 옮겨 캡처하고 원고를 다시 열어 같은 장면을 편집한다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(540_000);
      const { prepare, diagnostics, openTool, saveDraft, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      const openStage = async (current: Page) => {
        const dialog = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        await openStudioBg3dProfessionalMode(dialog, PREPARE);
        await openBg3dUiCamera(dialog);
        const webgl = dialog.getByTestId("studio-bg3d-engine-preference-webgl2");
        if (await webgl.getAttribute("aria-pressed") !== "true") await activate(webgl);
        await expect(dialog.getByTestId("studio-bg3d-engine-active-backend")).toHaveText(/WebGL2 사용 중/u, { timeout: PREPARE });
        await expect(dialog.getByTestId("studio-bg3d-viewport").locator("canvas").first()).toBeVisible({ timeout: PREPARE });
        return dialog;
      };
      const selectActor = async (dialog: Locator, restored: boolean) => {
        await selectBg3dUiTask(dialog, "layers");
        await expect(button(dialog, restored ? "현재 연결 유지" : "이 배경에 캐릭터 연결")).toHaveAttribute("aria-pressed", "true");
        const panel = dialog.getByTestId("studio-bg3d-shared-character-placement");
        const actor = panel.getByRole("list", { name: "공유 캐릭터 목록" }).getByRole("button", { name: /· 표시 준비됨$/u });
        await expect(actor).toBeVisible({ timeout: PREPARE });
        await activate(actor);
        await expect(actor).toHaveAttribute("aria-pressed", "true");
        await expect(panel.getByTestId("studio-bg3d-shared-character-grounding"))
          .toHaveAttribute("data-grounding-diagnosis", "grounded", { timeout: PREPARE });
        await expect(dialog.getByTestId("studio-bg3d-viewport")).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", "");
        return panel;
      };
      try {
        await prepare(page, "/studio/draft/character-stage-" + randomUUID() + "?workspace=draw");
        const manuscriptUrl = page.url();
        await test.step("계란형 얼굴과 손들어 인사 포즈를 적용하고 배경에 배치", async () => {
          await openTool(page, "vrm3d");
          const shaper = page.locator('[data-character-shaper="true"]');
          const place = shaper.locator('[data-character-dock-action="place-bg3d"]');
          await expect(shaper.locator("[data-character-shaper-stage] canvas").first()).toBeVisible({ timeout: PREPARE });
          await expect(place).toBeEnabled({ timeout: PREPARE });
          if (!mobile) {
            const faces = shaper.locator('[data-character-performance-strip="expression"] [data-character-performance-render]');
            await expect(faces).toHaveCount(28, { timeout: PREPARE });
            await expect(faces.first()).toHaveCSS("background-image", /sample-vrm-expression\.webp/u);
          }
          for (const [category, slot, preset] of [["face", "face-shape", "oval"], ["pose", "pose", GREETING_POSE]]) {
            await activate(shaper.locator('[data-character-category="' + category + '"]'));
            if (mobile && category === "face") {
              // 시트의 열기 버튼은 보관함이 열리면 사라진다. 머리글에는 현재 인물과 열림 상태가 남는다.
              await activate(button(shaper, "캐릭터 라이브러리"));
              const library = button(shaper, "루미 · 캐릭터 라이브러리");
              await expect(library).toHaveAttribute("aria-expanded", "true");
              const shelf = shaper.locator("[data-character-library]").filter({ visible: true });
              const mine = button(shelf, "내 캐릭터");
              const all = button(shelf, "전체 캐릭터");
              await activate(mine);
              await expect(mine).toHaveAttribute("aria-pressed", "true");
              const name = shelf.getByRole("textbox", { name: "새 캐릭터 이름" });
              await expect(name).toBeEditable();
              await name.tap();
              await expect(name).toBeFocused();
              await name.fill("마지막 버스를 기다리는 루미");
              await expect(name).toHaveValue("마지막 버스를 기다리는 루미");
              await name.blur();
              await activate(all);
              await expect(all).toHaveAttribute("aria-pressed", "true");
              const rumi = button(shelf, "캐릭터 선택: 루미");
              await rumi.tap({ trial: true });
              await expect(rumi).toBeInViewport();
              await page.screenshot({ path: info.outputPath("library.png") });
              await activate(library);
              await expect(library).toHaveAttribute("aria-expanded", "false");
            }
            await activate(shaper.locator('[data-character-subslot-tabs] [data-character-slot="' + slot + '"]'));
            const card = shaper.locator('[data-character-slot-card="' + slot + ":" + preset + '"]');
            if (slot === "pose") {
              // 원고에 넣기 전의 기본 포즈도 도해가 아닌 이 모델의 사진으로 비교할 수 있어야 한다.
              const pose = card.locator('[data-character-performance-render="pose:' + preset + '"]');
              await expect(pose).toBeVisible({ timeout: PREPARE });
              await expect(pose).toHaveCSS("background-image", /sample-vrm-pose\.webp/u);
              if (mobile) {
                const shelf = shaper.locator("[data-character-phone-presets] [data-character-shelf-list]");
                await expect(shelf).toBeInViewport({ ratio: 0.97 });
                const options = shelf.locator('[data-character-shaper-grid-columns="3"] [data-character-slot-card]');
                for (let index = 0; index < 3; index += 1) {
                  await expect(options.nth(index)).toBeInViewport({ ratio: 0.97 });
                }
                await expect(shaper.locator("[data-character-gesture-guide][data-brief]")).toBeVisible();
                await expect.poll(async () => (await shaper.locator("[data-character-shaper-stage] canvas").first().boundingBox())?.height ?? 0).toBeGreaterThan(170);
                const feedback = shaper.getByTestId("character-shaper-change-feedback");
                await expect(feedback).toBeVisible();
                const obstruction = await feedback.evaluate(element => {
                  const box = element.getBoundingClientRect();
                  const fields = element.closest("[data-character-sheet-panel]")?.querySelectorAll("input,button");
                  return [...fields ?? []].some(field => {
                    const other = field.getBoundingClientRect();
                    if (other.height === 0 || other.width === 0) return false;
                    return box.bottom > other.top && box.top < other.bottom && box.left < other.right && box.right > other.left;
                  });
                });
                expect(obstruction).toBe(false);
              } else {
                const library = shaper.locator(".character-library__scroll").filter({ visible: true });
                await expect(library).toBeVisible();
                const fit = await library.evaluate(root => {
                  const right = root.getBoundingClientRect().right;
                  const inputs = [...root.querySelectorAll("form input, form button")];
                  return {
                    fields: inputs.length, overflow: root.scrollWidth - root.clientWidth,
                    cut: inputs.some(el => el.getBoundingClientRect().right > right + 1 || el.getBoundingClientRect().height < 44),
                  };
                });
                expect(fit).toEqual({ fields: 2, overflow: 0, cut: false });
                const joy = shaper.locator('[data-character-performance-entry="expression:xf_joy"]');
                await expect(joy).toHaveAttribute("data-character-performance-source", "actor", { timeout: PREPARE });
                await expect.poll(() => joy.locator("img[data-character-face-render]")
                  .evaluate(img => img instanceof HTMLImageElement && img.naturalWidth > 0)).toBe(true);
              }
              await page.screenshot({ path: info.outputPath("presets.png") });
            }
            await activate(card);
            await expect(card).toHaveAttribute("aria-pressed", "true");
            if (!mobile) await page.mouse.move(0, 0);
            await expect(place).toBeEnabled({ timeout: PREPARE });
          }
          if (mobile) await activate(button(shaper, "모델 크게 보기"));
          const model = shaper.locator("[data-character-shaper-stage] canvas").first();
          await expect.poll(() => greetingMargins(model), {
            message: "손끝 위에 여백이 있고 올린 팔과 몸이 함께 보여야 해요.",
            timeout: 25_000, intervals: [500, 1000, 1500],
          }).toMatchObject({ inFrame: true });
          await info.attach("greeting-margins", {
            body: JSON.stringify(await greetingMargins(model)), contentType: "application/json",
          });
          const screenDensity = () => model.evaluate((canvas: HTMLCanvasElement) => {
            const rect = canvas.getBoundingClientRect();
            return {
              ratio: Math.round(100 * canvas.width / rect.width) / 100, pixels: canvas.width * canvas.height,
              width: rect.width, height: rect.height, cores: navigator.hardwareConcurrency,
              memory: "deviceMemory" in navigator ? Number(navigator.deviceMemory) : null,
            };
          });
          const hardware = await screenDensity();
          if (hardware.memory === null || hardware.memory > 4 || (hardware.memory > 1 && hardware.cores > 2)) {
            await expect.poll(async () => (await screenDensity()).ratio, { timeout: 18_000 }).toBeGreaterThanOrEqual(1.49);
          }
          const density = await screenDensity();
          expect(density.pixels).toBeLessThanOrEqual(mobile ? 500_000 : 1_600_000);
          await info.attach("display-density", { body: JSON.stringify(density), contentType: "application/json" });
          await page.screenshot({ path: info.outputPath("character.png") });
          await activate(place);
          await expect(shaper).toBeHidden({ timeout: PREPARE });
        });

        // 작업실에서 열린 편집기를 그대로 사용해야 이번에 넣은 캐릭터가 전달된다.
        const dialog = await openStage(page);
        const viewport = dialog.getByTestId("studio-bg3d-viewport");
        const boxId = await test.step("같은 공간에 상자를 놓고 가로 위치를 변경", async () => {
          await selectBg3dUiTask(dialog, "shapes");
          await activate(button(dialog, "상자 추가"));
          await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", /^[^,]+$/u);
          const id = await viewport.getAttribute("data-studio-bg3d-viewport-selected-ids");
          if (!id) throw new Error("새 상자가 선택되지 않았습니다.");
          await expect(dialog.locator('[data-bg3d-selected-inspector-id="' + id + '"]')).toBeVisible();
          const x = dialog.getByRole("spinbutton", { name: "위치 X", exact: true });
          await expect(x).not.toHaveValue(String(BOX_X));
          await x.fill(String(BOX_X));
          await x.blur();
          await expect(x).toHaveValue(String(BOX_X));
          return id;
        });

        const actorX = await test.step("상자 선택을 풀고 캐릭터를 25cm 옮겨 함께 캡처", async () => {
          const panel = await selectActor(dialog, false);
          const x = panel.getByRole("spinbutton", { name: "좌우 X (m)", exact: true });
          const next = Number((Number(await x.inputValue()) + 0.25).toFixed(3));
          await activate(button(panel, "X +0.25m"));
          await expect(x).toHaveValue(String(next));
          await expect(panel.getByTestId("studio-bg3d-shared-character-grounding"))
            .toHaveAttribute("data-grounding-diagnosis", "grounded", { timeout: PREPARE });
          if (mobile) {
            const pin = dialog.locator("[data-mobile-pin-control]");
            await expect(pin).toHaveAttribute("aria-pressed", "true");
            await expect(viewport).toBeInViewport({ ratio: 0.98 });
            const geometry = await viewport.evaluate(element => {
              const rect = element.getBoundingClientRect();
              return {
                w: rect.width, h: rect.height,
                overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                exposed: element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
              };
            });
            await info.attach("pinned-scene", { contentType: "application/json", body: JSON.stringify(geometry) });
            expect(geometry).toMatchObject({ exposed: true, overflow: 0 });
            expect(geometry.w).toBeGreaterThan(260);
            expect(geometry.h).toBeGreaterThan(150);
            await page.screenshot({ path: info.outputPath("pinned.png") });
            await activate(pin);
            await expect(pin).toHaveAttribute("aria-pressed", "false");
            await activate(pin);
            await expect(pin).toHaveAttribute("aria-pressed", "true");
            await expect(x).toHaveValue(String(next));
          }
          await expect(dialog.getByTestId("studio-bg3d-shared-characters-status")).toContainText("공유 캐릭터 1명 연결 예정", { timeout: PREPARE });
          const insert = button(dialog, "1명과 연결해 추가");
          await expect(insert).toBeEnabled({ timeout: PREPARE });
          await page.screenshot({ path: info.outputPath("placed.png") });
          await activate(insert);
          await expect(dialog).toBeHidden({ timeout: PREPARE });
          return next;
        });

        const saved = await test.step("원고의 배경과 배우 원본을 확인하고 기기에 저장", async () => {
          await expect(page).toHaveURL(manuscriptUrl);
          const result = await readScene(page, info, "captured", boxId, actorX);
          await page.screenshot({ path: info.outputPath("manuscript.png") });
          await saveDraft(page);
          return result;
        });

        await page.close();
        const reopened = await context.newPage();
        await test.step("새 페이지에서 저장한 원고와 3D 편집 상태를 다시 확인", async () => {
          await prepare(reopened, manuscriptUrl);
          await waitForStudioPageRestored(reopened, saved.sheet);
          await openStudioLayerNavigator(reopened, 30_000);
          const row = reopened.locator('[id="studio-layer-' + saved.snapshot.backgroundId + '"]:visible');
          await activate(row.locator("[data-studio-layer-row-primary] > span[aria-hidden=true]").last());
          await expect(row).toHaveAttribute("aria-selected", "true");
          const sheet = reopened.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
          const restored = await readScene(reopened, info, "restored", boxId, actorX);
          expect(restored.snapshot).toEqual(saved.snapshot);
          await openTool(reopened, "bg3d");
          const editor = await openStage(reopened);
          await expect(button(editor, "3D 배경 업데이트")).toBeVisible({ timeout: PREPARE });
          const panel = await selectActor(editor, true);
          await expect(panel.getByRole("spinbutton", { name: "좌우 X (m)", exact: true })).toHaveValue(String(actorX));
          await expect(editor.getByTestId("studio-bg3d-shared-characters-status")).toContainText("공유 캐릭터 1명 연결됨", { timeout: PREPARE });
          await reopened.screenshot({ path: info.outputPath("reopened.png") });
          const node = editor.locator('[data-studio-bg3d-node-id="' + boxId + '"]:visible').first();
          await activate(node.locator("button:not([aria-label])").first());
          await expect(node).toHaveAttribute("aria-selected", "true");
          await selectBg3dUiTask(editor, "shapes");
          await expect(editor.locator('[data-bg3d-selected-inspector-id="' + boxId + '"]')).toBeVisible();
          await expect(editor.getByRole("spinbutton", { name: "위치 X", exact: true })).toHaveValue(String(BOX_X));
        });
        await test.step("배치한 원본의 헤어만 바꾸고 같은 인물의 표시와 위치를 확인", async () => {
          const editor = reopened.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          await selectActor(editor, true);
          await activate(button(editor, mobile ? "간편" : "장면 도우미"));
          const assistant = await waitForStageAssistant(editor, activate);
          const edit = button(assistant, "원본 캐릭터 편집");
          await expect(assistant.locator("[data-stage-source-refresh]")).toHaveCount(0);
          await expect(edit).toBeEnabled({ timeout: PREPARE });
          await edit.scrollIntoViewIfNeeded();
          await checkStageAssistantLayout(reopened, info, "edit-source");
          await reopened.screenshot({ path: info.outputPath("edit-linked.png") });
          await activate(edit);
          const room = reopened.locator('[data-character-shaper="true"]');
          const submit = button(room, "저장하고 장면으로 돌아가기");
          await expect(submit).toBeEnabled({ timeout: PREPARE });
          await expect(room.locator('[data-character-dock-action="place-bg3d"]')).toHaveCount(0);
          if (!mobile) {
            await test.step("장면에서 돌아온 직후에는 원본을 유지하고 마우스를 움직일 때만 후보를 보여 준다", async () => {
              const candidate = room.locator('[data-character-slot-card="face-shape:soft-volume"]');
              await expect(candidate).toBeVisible({ timeout: PREPARE });
              await expect(room.locator('[data-character-slot-card-previewed="true"]')).toHaveCount(0);
              await expect(submit).toBeEnabled();
              await candidate.hover();
              await expect(candidate).toHaveAttribute("data-character-slot-card-previewed", "true", { timeout: PREPARE });
              await expect(submit).toBeDisabled();
              await expect(submit).toHaveAccessibleDescription(/후보 미리보기 중/u);
              await room.locator('[data-character-category="hair"]').hover();
              await expect(room.locator('[data-character-slot-card-previewed="true"]')).toHaveCount(0);
              await expect(submit).toBeEnabled({ timeout: PREPARE });
            });
          }
          await activate(room.locator('[data-character-category="hair"]'));
          await expect(room.locator('[data-character-detail-view="return"]')).toBeVisible();
          await expect(room.locator('[data-character-backplate-layer="off"][hidden]')).toHaveCount(1);
          const strip = room.getByRole("group", { name: "카메라 프리셋" });
          const back = button(strip, "헤어 후면");
          await expect(back).toBeInViewport({ ratio: 0.94 });
          await checkStageCharacterDiscard(assistant, room, info, activate);
          const hair = room.locator('[data-character-slot-card="hair:bob"]');
          await activate(hair);
          await expect(hair).toHaveAttribute("aria-pressed", "true");
          await expect(submit).toBeEnabled({ timeout: PREPARE });
          await checkStageAssistantLayout(reopened, info, "new-hair", "character");
          await reopened.screenshot({ path: info.outputPath("new-hair.png") });
          await activate(back);
          await expect(back).toHaveAttribute("aria-pressed", "true");
          await checkStageAssistantLayout(reopened, info, "hair-back", "character");
          await reopened.screenshot({ path: info.outputPath("hair-back.png") });
          await activate(room.getByRole("tab", { name: "정밀 조절", exact: true }));
          const palette = room.locator('[data-character-inspector-section="헤어 팔레트"]');
          await activate(palette.locator("summary"));
          await activate(button(palette, "로즈 핑크"));
          const parts = room.locator('[data-character-inspector-section="앞·옆·뒷머리 조합"]');
          await activate(parts.locator("summary"));
          const side = parts.getByRole("combobox", { name: "3분할 옆머리 파츠" });
          await side.selectOption("side-wave");
          await expect(side).toHaveValue("side-wave");
          await expect(palette.getByLabel("모발 끝 색 HEX 값")).toHaveValue("#FBCFE8");
          await activate(button(strip, "헤어 측면"));
          await expect(submit).toBeEnabled({ timeout: PREPARE });
          await expect(button(parts, "옆머리 다듬기")).toHaveAttribute("aria-pressed", "true");
          const sideLength = parts.getByRole("slider", { name: "옆머리 길이", exact: true });
          const sideWidth = parts.getByRole("slider", { name: "옆머리 가닥 폭", exact: true });
          await sideLength.scrollIntoViewIfNeeded();
          await expect(sideLength).toHaveValue("100");
          await sideLength.press("End");
          await expect(sideLength).toHaveValue("120");
          await expect(submit).toBeEnabled({ timeout: PREPARE });
          await sideWidth.press("Home");
          await expect(sideWidth).toHaveValue("80");
          await expect(submit).toBeEnabled({ timeout: PREPARE });
          await activate(button(room, "실행 취소"));
          await expect(sideWidth).toHaveValue("100");
          await expect(sideLength).toHaveValue("120");
          await activate(button(room, "다시 실행"));
          await expect(sideWidth).toHaveValue("80");
          await expect(palette.getByLabel("모발 끝 색 HEX 값")).toHaveValue("#FBCFE8");
          await expect(submit).toBeEnabled({ timeout: PREPARE });
          await sideLength.scrollIntoViewIfNeeded();
          await checkStageAssistantLayout(reopened, info, "hair-side", "character");
          await reopened.screenshot({ path: info.outputPath("hair-side.png") });
          await activate(submit);
          await expect(room).toBeHidden({ timeout: PREPARE });
          await expect(editor).toBeVisible({ timeout: PREPARE });
          await expect(button(editor, "원본 캐릭터 편집")).toBeVisible({ timeout: PREPARE });
          const refresh = assistant.locator("[data-stage-source-refresh]");
          await expect(refresh.getByRole("status")).toContainText("이전 모습", { timeout: PREPARE });
          const apply = button(refresh, "현재 컷에 다시 적용");
          await expect(apply).toBeEnabled({ timeout: PREPARE });
          await expect(edit).toBeDisabled();
          await checkStageAssistantLayout(reopened, info, "source-updated");
          await reopened.screenshot({ path: info.outputPath("source-updated.png") });
          const returned = await openStage(reopened);
          await selectBg3dUiTask(returned, "layers");
          const inspector = returned.getByTestId("studio-bg3d-shared-character-placement");
          await expect(inspector.getByRole("list", { name: "공유 캐릭터 목록" })
            .getByRole("button", { name: /· 표시 준비됨$/u })).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
          await expect(inspector.getByRole("spinbutton", { name: "좌우 X (m)", exact: true })).toHaveValue(String(actorX));
          await reopened.screenshot({ path: info.outputPath("returned.png") });
          const update = button(returned, "3D 배경 업데이트");
          await expect(update).toBeEnabled({ timeout: PREPARE });
          if (mobile) {
            await activate(button(returned, "간편"));
            await waitForStageAssistant(returned, activate);
            await activate(apply);
          } else {
            await activate(update);
          }
          await expect(returned).toBeHidden({ timeout: PREPARE });
          const after = await readScene(reopened, info, "returned", boxId, actorX);
          expect(after.snapshot.actorId).toBe(saved.snapshot.actorId);
          expect(after.snapshot.backgroundId).toBe(saved.snapshot.backgroundId);
          const expected = saved.snapshot.character.pose;
          // 시선을 다시 계산할 때 생기는 미세한 오차는 눈 각도에만 허용한다.
          const eye = (bone: typeof expected.bones.leftEye) => ({
            ...bone, rotation: bone.rotation.map(value => expect.closeTo(value, 8)),
          });
          expect(after.snapshot.character.pose).toEqual({
            ...expected,
            bones: { ...expected.bones, leftEye: eye(expected.bones.leftEye), rightEye: eye(expected.bones.rightEye) },
          });
          expect(after.snapshot.background.camera).toEqual(saved.snapshot.background.camera);
          expect(after.placement).toEqual(saved.placement);
          expect(after.snapshot.character).toMatchObject({
            appearance: { avatarForge: { hair: { style: "bob", sidePart: "side-wave", sideLength: 120, sideStrandWidth: 80, baseColor: "#9d174d", tipColor: "#fbcfe8" } } },
          });
        });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
