import { randomUUID } from "node:crypto";
import { buffer } from "node:stream/consumers";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";
import { openStudioLayerNavigator } from "../scripts/lib/studio-shell-interactions";

import { openBg3dUiCamera, selectBg3dUiTask } from "./helpers/studio-bg3d-editor-ui-journey.mjs";
import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { downloadStudioProjectBackup } from "./helpers/studio-project-backup";
import { createStudioStageJourney, PREPARE } from "./helpers/studio-stage-journey";

const POSE = "xp_wave_greeting";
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

type SceneLayer = {
  id: string;
  src?: string;
  hidden?: boolean;
  bg3dLtBundleId?: string;
  bg3dScene?: { nodes: { id: string; kind: string; transform: { position: number[] } }[] };
  vrmScene?: {
    model: { source: string; id: string };
    pose: { bones: { rightHand: { rotation: number[] } } };
  };
};

type SavedPage = Record<string, unknown> & {
  id: string;
  elements: SceneLayer[];
  shared3dStage: {
    stages: {
      capturePolicy: string;
      background: { bundleId: string };
      characters: { elementId: string; placement: { position: number[] } }[];
    }[];
    visibilityReceipts: { elementId: string }[];
  };
};

async function readScene(page: Page, info: TestInfo, label: string, boxId: string, actorX: number) {
  const download = await downloadStudioProjectBackup(page, info, label);
  const stream = await download.createReadStream();
  if (!stream) throw new Error("저장한 원고를 읽을 수 없습니다.");
  const backup: { payload: { data: { pagesList: SavedPage[] } } } = JSON.parse((await buffer(stream)).toString("utf8"));
  const pages = backup.payload.data.pagesList.filter(p => p.elements.some(layer => layer.vrmScene));
  expect(pages).toHaveLength(1);
  const [sheet] = pages;
  const actors = sheet.elements.filter(layer => layer.vrmScene);
  const backgrounds = sheet.elements.filter(layer => layer.bg3dScene);
  expect(actors).toHaveLength(1);
  expect(backgrounds).toHaveLength(1);
  const [actor] = actors;
  const [background] = backgrounds;
  if (!actor.vrmScene || !background.bg3dScene) throw new Error("편집 가능한 3D 원본이 없습니다.");
  expect(actor.id).toBeTruthy();
  expect(background.id).toBeTruthy();
  expect(background.id).not.toBe(actor.id);
  expect(actor.src).toBeTruthy();
  expect(background.src).toBeTruthy();
  expect(actor.hidden).toBe(true);
  expect(actor.vrmScene).toMatchObject({
    model: { source: "bundled" },
    presetSelection: { poseId: POSE },
    appearance: { avatarForge: { face: { headWidth: 0.97, headHeight: 1.05 } } },
  });
  expect(actor.vrmScene.model.id).toBeTruthy();
  expect(Math.hypot(...actor.vrmScene.pose.bones.rightHand.rotation)).toBeGreaterThan(0.1);
  const boxes = background.bg3dScene.nodes.filter(node => node.id === boxId && node.kind === "primitive");
  expect(boxes).toHaveLength(1);
  expect(boxes[0].transform.position[0]).toBeCloseTo(BOX_X, 4);

  // 위치는 이 배경에만 귀속된다. 원본 캐릭터의 루트 좌표와 구분해 확인한다.
  expect(background.bg3dLtBundleId).toBeTruthy();
  expect(sheet.shared3dStage.stages).toHaveLength(1);
  const [stage] = sheet.shared3dStage.stages;
  expect(stage.background.bundleId).toBe(background.bg3dLtBundleId);
  expect(stage.capturePolicy).toBe("require-all-linked");
  expect(stage.characters).toHaveLength(1);
  expect(stage.characters[0].elementId).toBe(actor.id);
  expect(stage.characters[0].placement.position[0]).toBeCloseTo(actorX, 4);
  expect(sheet.shared3dStage.visibilityReceipts.map(item => item.elementId)).toEqual([actor.id]);
  const snapshot = {
    pageId: sheet.id, layerIds: sheet.elements.map(layer => layer.id), actorId: actor.id, backgroundId: background.id,
    character: actor.vrmScene, background: background.bg3dScene, links: sheet.shared3dStage,
  };
  await info.attach(label, { body: JSON.stringify(snapshot, null, 2), contentType: "application/json" });
  return { sheet, snapshot };
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  const button = (root: Locator, name: string) => root.getByRole("button", { name, exact: true }).filter({ visible: true });
  test.describe(width + "px 캐릭터와 배경 연출", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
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
          for (const [category, slot, preset] of [["face", "face-shape", "oval"], ["pose", "pose", POSE]]) {
            await activate(shaper.locator('[data-character-category="' + category + '"]'));
            if (mobile && category === "face") {
              const library = button(shaper, "캐릭터 라이브러리");
              await activate(library);
              await expect(library).toHaveAttribute("aria-expanded", "true");
              const shelf = shaper.locator("[data-character-library]").filter({ visible: true });
              const name = shelf.getByRole("textbox", { name: "새 캐릭터 이름" });
              await name.tap();
              await expect(name).toBeFocused();
              await name.fill("마지막 버스를 기다리는 루미");
              await name.blur();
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
                const faces = shaper.locator('[data-character-performance-strip="expression"] [data-character-performance-render]');
                await expect(faces).toHaveCount(28, { timeout: PREPARE });
                await expect(faces.first()).toHaveCSS("background-image", /sample-vrm-expression\.webp/u);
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
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
