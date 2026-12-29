import { createHash, randomUUID } from "node:crypto";
import { buffer } from "node:stream/consumers";

import { NodeIO, type Primitive } from "@gltf-transform/core";
import { ALL_EXTENSIONS, type EmissiveStrength, type Light } from "@gltf-transform/extensions";
import { expect, test, type Download, type Locator, type Page } from "@playwright/test";
import { decodePng } from "image-js";
import { Color } from "three";

import {
  DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, STUDIO_BG3D_GLB_MIME_TYPE, validateStudioBg3dGlb,
} from "../apps/web/src/domains/creator/bg3d/studio-bg3d-glb-validation";
import { STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-meshopt";
import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";
import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { openBg3dUiCamera, openBg3dUiDetails, selectBg3dUiTask } from "./helpers/studio-bg3d-editor-ui-journey.mjs";
import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import {
  createStudioStageJourney, openStageFilters, openStageGoals, PREPARE, renderedStageSample, waitForStageAssistant,
} from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

const color = "#335577";
// 네 모서리가 모두 달라야 텍스처가 상하로 뒤집히거나 회전한 경우를 잡을 수 있다.
const pixels = [
  255, 0, 0, 255, 0, 255, 0, 255,
  0, 0, 255, 255, 255, 255, 0, 255,
];

async function screenImage(page: Page) {
  const png = await page.evaluate(rgba => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("검증용 게임기 이미지를 만들 수 없어요.");
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), 2, 2), 0, 0);
    return canvas.toDataURL("image/png").split(",")[1];
  }, pixels);
  return { name: "직접-그린-게임기-화면.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") };
}

type SceneName = "arcade-default" | "arcade-default-repeat" | "arcade-scene" | "arcade-reimport" | "arcade-repainted";
type Activate = (button: Locator) => Promise<void>;

/** -Z에서 보는 좌상단은 로컬 +X, +Y다. 정점 순서와 무관하게 실제 앞면 네 곳을 확인한다. */
function checkPanelUv(primitive: Primitive, [left, top, right, bottom]: readonly [number, number, number, number]) {
  const position = primitive.getAttribute("POSITION"), normal = primitive.getAttribute("NORMAL");
  const texture = primitive.getMaterial()?.getBaseColorTextureInfo();
  if (!position || !normal || !texture) throw new Error("게임기 앞면의 형상 또는 그림이 없습니다.");
  expect(texture.getExtension("KHR_texture_transform")).toBeNull();
  const uv = primitive.getAttribute("TEXCOORD_" + texture.getTexCoord());
  const array = uv?.getArray();
  if (!uv || !array?.length) throw new Error("게임기 앞면의 이미지 좌표가 없습니다.");
  const corners = new Set<number>();
  for (let i = 0; i < position.getCount(); i++) {
    const [x, y, z] = position.getElement(i, [0, 0, 0]);
    if (z >= 0 || normal.getElement(i, [0, 0, 0])[2] >= -0.999) continue;
    const corner = (x > 0 ? 0 : 1) + (y > 0 ? 0 : 2);
    expect(corners.has(corner)).toBe(false);
    corners.add(corner);
    const [u, v] = uv.getElement(i, [0, 0]);
    expect(u).toBeCloseTo(x > 0 ? left : right, 6);
    expect(v).toBeCloseTo(y > 0 ? top : bottom, 6);
  }
  expect(corners.size).toBe(4);
  return Array.from(array);
}

async function checkSceneGlb(file: Download, name: SceneName) {
  expect(file.suggestedFilename()).toBe(name + ".glb");
  expect(await file.failure()).toBeNull();
  const stream = await file.createReadStream();
  if (!stream) throw new Error("내보낸 장면 파일을 읽을 수 없어요.");
  const bytes = await buffer(stream);
  const declared = {
    byteSize: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex"), mimeType: STUDIO_BG3D_GLB_MIME_TYPE,
  };
  const budgets = DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES;
  async function verify(profile: "mobile" | "desktop") {
    const result = await validateStudioBg3dGlb(bytes, {
      declared, profile, budgets, supportedRequiredExtensions: STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS,
      cumulative: { usedBytes: 0, maximumBytes: budgets[profile].complexity.maxModelBytes },
    });
    if (!result.ok) throw new Error(name + ".glb " + profile + " 검증 실패 · " + result.code);
    expect(result.metrics.lights).toBe(2);
    return result.verifiedBytes;
  }
  await verify("mobile");
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const scene = (await io.readBinary(await verify("desktop"))).getRoot();
  const stage = scene.getDefaultScene();
  if (!stage) throw new Error("표시 장면 GLB에 기본 장면이 없습니다.");
  expect(scene.listCameras()).toHaveLength(1);
  const cameras = scene.listNodes().filter(node => node.getCamera());
  const lamps = scene.listNodes().filter(node => node.getExtension("KHR_lights_punctual"));
  expect(cameras).toHaveLength(1);
  expect(lamps).toHaveLength(2);
  const rig = stage.listChildren().slice(-3);
  expect(rig.map(node => node.getExtras().toonstudioScenePresentation)).toEqual(["camera", "key", "fill"]);
  expect(rig[0]).toBe(cameras[0]);
  expect(rig.slice(1).map(node => node.getExtension<Light>("KHR_lights_punctual")?.getType()))
    .toEqual(["directional", "directional"]);
  const surface = (part: string) => {
    const nodes = scene.listNodes().filter(node => node.getName() === part);
    expect(nodes, part).toHaveLength(1);
    const primitive = nodes[0].getMesh()?.listPrimitives()[0];
    const material = primitive?.getMaterial();
    if (!primitive || !material) throw new Error(part + "의 GLB 재질이 없습니다.");
    return { primitive, material };
  };
  const { primitive, material: crt } = surface("Arcade_CRTGlass");
  const defaultAtlas = name === "arcade-default" || name === "arcade-default-repeat";
  const uv = checkPanelUv(primitive, defaultAtlas
    ? [16.5 / 128, 0.5 / 96, 111.5 / 128, 67.5 / 96] : [0, 0, 1, 1]);
  const checked = {
    input: { name: file.suggestedFilename(), mimeType: declared.mimeType, buffer: bytes },
    hash: "sha256:" + declared.sha256, uv, metadata: stage.getExtras().toonstudioSceneExport,
  };
  const { primitive: sign, material: marquee } = surface("Arcade_LitMarquee");
  const button = surface("Arcade_ActionButton_1_1").material;
  expect(button).not.toBe(crt);
  expect(button.getBaseColorTexture()).toBeNull();
  expect(button.getEmissiveTexture()).toBeNull();
  const atlas = marquee.getBaseColorTexture();
  const night = atlas?.getImage();
  if (!night) throw new Error("게임기 간판의 밤 그림이 없습니다.");
  const lights = decodePng(night).convertColor("RGBA");
  expect([lights.width, lights.height]).toEqual([128, 96]);
  expect(lights.getPixel(62, 21)).toEqual([255, 247, 201, 255]); // 화면의 달
  expect(lights.getPixel(68, 75)).toEqual([150, 255, 250, 255]); // 간판의 ‘밤’
  checkPanelUv(sign, [3.5 / 128, 72.5 / 96, 124.5 / 128, 95.5 / 96]);
  for (const display of [crt, marquee]) {
    expect(display.getEmissiveTexture()).toBeNull();
    if (display === marquee || defaultAtlas || name === "arcade-repainted") {
      expect(display.getExtension("KHR_materials_unlit")).toBeTruthy();
      expect(display.getEmissiveFactor()).toEqual([0, 0, 0]);
    } else {
      const strength = display.getExtension<EmissiveStrength>("KHR_materials_emissive_strength")?.getEmissiveStrength() ?? 1;
      expect(display.getEmissiveFactor().map(channel => channel * strength)).toEqual([0, 0, 0]);
    }
    if (display === marquee || defaultAtlas) {
      for (const channel of display.getBaseColorFactor().slice(0, 3)) expect(channel).toBeCloseTo(0.865, 5);
    }
  }
  if (defaultAtlas) {
    expect(crt.getBaseColorTexture()).toBe(atlas);
    return checked;
  }
  const [r, g, b, alpha] = crt.getBaseColorFactor();
  expect("#" + new Color(r, g, b).getHexString()).toBe(color);
  expect(alpha).toBe(1);
  const image = crt.getBaseColorTexture()?.getImage();
  if (!image) throw new Error("게임기 화면에 교체한 이미지가 연결되지 않았어요.");
  const decoded = decodePng(image).convertColor("RGBA").getRawImage();
  expect([decoded.width, decoded.height]).toEqual([2, 2]);
  expect(Array.from(decoded.data)).toEqual(pixels);
  expect(marquee).not.toBe(crt);
  return checked;
}

async function exportScene(dialog: Locator, name: SceneName, activate: Activate) {
  await selectBg3dUiTask(dialog, "view");
  await activate(dialog.getByRole("button", { name: "공간 모델러 열기", exact: true }));
  const panel = dialog.getByRole("region", { name: "현재 장면 3D 파일 저장", exact: true });
  await panel.getByLabel("장면 파일 이름", { exact: true }).fill(name);
  const save = panel.getByRole("button", { name: "현재 표시 장면 GLB 저장", exact: true });
  await expect(save).toBeEnabled({ timeout: PREPARE });
  const [file] = await Promise.all([
    dialog.page().waitForEvent("download", { timeout: PREPARE }),
    (async () => {
      await activate(save);
      const response = panel.getByRole("status").or(panel.getByRole("alert"));
      await expect(response).toBeVisible({ timeout: PREPARE });
      const message = await response.innerText();
      expect(await response.getAttribute("role"), message).toBe("status");
      expect(message).toContain(name + ".glb");
    })(),
  ]);
  const checked = await checkSceneGlb(file, name);
  await activate(dialog.getByRole("button", { name: "공간 모델러 접기", exact: true }));
  await expect(panel).toBeHidden();
  return checked;
}

async function openProfessionalView(dialog: Locator, activate: Activate) {
  await openStudioBg3dProfessionalMode(dialog, PREPARE);
  await openBg3dUiCamera(dialog);
  const webgl = dialog.getByTestId("studio-bg3d-engine-preference-webgl2");
  if (await webgl.getAttribute("aria-pressed") !== "true") await activate(webgl);
  await expect(dialog.getByTestId("studio-bg3d-engine-active-backend")).toHaveText(/WebGL2 사용 중/u, { timeout: PREPARE });
}

async function selectScreen(dialog: Locator, id: string, activate: Activate) {
  await selectBg3dUiTask(dialog, "layers");
  const row = dialog.locator('[data-studio-bg3d-node-id="' + id + '"]').filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: PREPARE });
  await activate(row.locator("button:not([aria-label])").first());
  await expect(row).toHaveAttribute("aria-selected", "true");
  await selectBg3dUiTask(dialog, "models");
  return selectCrtSurface(dialog);
}

async function selectCrtSurface(dialog: Locator) {
  const panel = dialog.getByRole("region", { name: "모델 재질", exact: true });
  const picker = panel.getByRole("combobox", { name: "선택 물체의 재질 표면" });
  await expect(picker).toBeEnabled({ timeout: PREPARE });
  const crt = picker.locator("option").filter({ hasText: /^Arcade_CRTGlass ·/u });
  await expect(crt).toHaveCount(1, { timeout: PREPARE });
  const value = await crt.getAttribute("value");
  if (!value) throw new Error("게임기 화면의 재질 표면 식별자가 없습니다.");
  await picker.selectOption(value);
  await expect(picker.locator("option:checked")).toHaveText(/^Arcade_CRTGlass ·/u);
  return panel;
}

async function replaceScreen(panel: Locator, activate: Activate) {
  await activate(panel.getByRole("button", { name: "선택 표면 고유화", exact: true }));
  await expect(panel.getByRole("status").filter({ hasText: "선택한 표면만 별도 재질로" })).toBeVisible();
  await panel.getByRole("combobox", { name: "색상 방식", exact: true }).selectOption({ label: "색상 덮어쓰기" });
  await panel.getByLabel("재질 색상", { exact: true }).fill(color);
  await panel.getByLabel("색상 강도", { exact: true }).fill("1");
  await panel.getByLabel(/재질 이미지 교체/u).setInputFiles(await screenImage(panel.page()));
  await activate(panel.getByRole("button", { name: "공유 재질에 적용", exact: true }));
  await expect(panel.getByRole("status").filter({ hasText: "재질을 적용했어요" })).toBeVisible({ timeout: PREPARE });
  await expect(panel.getByRole("checkbox", { name: "교체 이미지 제거" })).toBeEnabled({ timeout: PREPARE });
  // 편집 기록이 바뀐 시점과 새 이미지가 풀려 화면에 그려지는 시점은 다르다.
  const dialog = panel.page().getByTestId("studio-bg3d-dialog").filter({ visible: true });
  await expect(dialog.getByRole("button", { name: "컬러 배경 추가", exact: true })).toBeEnabled({ timeout: PREPARE });
  await renderedStageSample(dialog.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first(), undefined, PREPARE);
}

async function importScene(dialog: Locator, input: Awaited<ReturnType<typeof exportScene>>["input"], activate: Activate) {
  await openProfessionalView(dialog, activate);
  await selectBg3dUiTask(dialog, "models");
  const viewport = dialog.getByTestId("studio-bg3d-viewport");
  await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", "", { timeout: PREPARE });
  const library = dialog.locator('section[aria-labelledby="bg3d-asset-library-title"]').filter({ visible: true });
  await expect(library).toHaveAttribute("aria-busy", "false", { timeout: PREPARE });
  const rights = library.locator("details").filter({
    has: dialog.page().locator('[role="radiogroup"][aria-label="가져올 3D 모델 이용 권리"]'),
  });
  await openBg3dUiDetails(rights);
  const owned = rights.getByRole("radio", { name: /직접 제작/u });
  await activate(owned);
  await expect(owned).toHaveAttribute("aria-checked", "true");
  const picker = library.getByLabel("3D 모델 및 연결 파일 선택", { exact: true });
  await expect(picker).toHaveAttribute("data-studio-bg3d-model-import", "ready", { timeout: PREPARE });
  await picker.setInputFiles(input);
  await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", /^[^,]+$/u, { timeout: PREPARE });
  await expect(library).toHaveAttribute("aria-busy", "false", { timeout: PREPARE });
  return selectCrtSurface(dialog);
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 게임기 화면 재질", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });

    test("게임기 화면만 바꾼 뒤 저장한 원고를 다시 열고 다른 원고로 GLB를 옮겨도 그림이 유지되고 카메라와 조명이 중복되지 않는다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(600_000);
      const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      let current = page;
      try {
        await prepare(page, "/studio/draft/arcade-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const id = await test.step("기본 소품에서 아케이드 게임기 한 대 놓기", async () => {
          const assistant = await waitForStageAssistant(dialog, activate);
          await openStageGoals(assistant, activate);
          await activate(assistant.locator('[data-scene-goal="props"]'));
          const shelf = assistant.getByTestId("webtoon-stage-library");
          await openStageFilters(shelf, activate);
          const search = shelf.getByRole("searchbox", { name: "건물과 소품 검색" });
          await search.fill("아케이드 게임기");
          await search.blur();
          await activate(shelf.getByTestId("webtoon-stage-add-original-3d-arcade-game-cabinet"));
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          if (await assistant.getAttribute("data-sheet-state") === "peek") {
            await activate(assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
          }
          const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
          const items = picker.locator("option:enabled");
          await expect(items).toHaveText([/아케이드 게임기/u], { timeout: PREPARE });
          const selected = await items.getAttribute("value");
          if (!selected) throw new Error("게임기의 장면 식별자가 없습니다.");
          await picker.selectOption(selected);
          const viewport = assistant.getByTestId("studio-bg3d-viewport");
          await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", selected, { timeout: PREPARE });
          await renderedStageSample(viewport.locator("canvas:visible").first(), undefined, PREPARE);
          return selected;
        });
        const original = await test.step("편집 전 표시 장면 GLB에서 화면과 간판의 밤 그림 확인", async () => {
          await openProfessionalView(dialog, activate);
          return exportScene(dialog, "arcade-default", activate);
        });
        await test.step("화면을 고유화하고 색상과 네 모서리 그림 교체", async () => {
          const panel = await selectScreen(dialog, id, activate);
          await replaceScreen(panel, activate);
          await page.screenshot({ path: info.outputPath("edited-screen.png") });
        });
        const saved = await test.step("원고에 적용하고 기기에 저장", async () => {
          const apply = dialog.getByRole("button", { name: "컬러 배경 추가", exact: true });
          await expect(apply).toBeEnabled({ timeout: PREPARE });
          await activate(apply);
          await expect(dialog).toBeHidden({ timeout: PREPARE });
          await saveDraft(page);
          const snapshot = await readStage(page, info, "arcade-scene");
          expect(snapshot.scene.nodes).toMatchObject([{ id, materialSlots: [{ surfaceId: expect.any(String) }] }]);
          return snapshot;
        });
        await current.close();
        current = await context.newPage();
        await prepare(current, url);
        await waitForStudioPageRestored(current, saved.sheet);
        await selectStudioLayerThroughNavigator(current, saved.layerId);
        const sheet = current.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
        if (await sheet.isVisible()) {
          await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
        }
        await openTool(current, "bg3d");
        const reopened = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        await test.step("새 탭에서 같은 게임기의 화면 설정 복원 확인", async () => {
          await openProfessionalView(reopened, activate);
          const panel = await selectScreen(reopened, id, activate);
          await expect(reopened.getByRole("button", { name: "3D 배경 업데이트", exact: true })).toBeVisible({ timeout: PREPARE });
          await expect(panel.getByRole("combobox", { name: "색상 방식", exact: true })).toHaveValue("replace");
          await expect(panel.getByLabel("재질 색상", { exact: true })).toHaveValue(color);
          await expect(panel.getByLabel("색상 강도", { exact: true })).toHaveValue("1");
          await expect(panel.getByRole("checkbox", { name: "교체 이미지 제거" })).toBeEnabled({ timeout: PREPARE });
          await current.screenshot({ path: info.outputPath("restored-screen.png") });
        });
        const edited = await test.step("공간 모델러의 표시 장면 GLB에서 화면·간판·버튼 대조", () =>
          exportScene(reopened, "arcade-scene", activate));
        await current.close();
        current = await context.newPage();
        await test.step("다른 빈 원고에서 직접 제작한 게임기 장면 파일 가져오기", async () => {
          await prepare(current, "/studio/draft/arcade-import-" + randomUUID() + "?workspace=draw");
          await openTool(current, "bg3d");
          const imported = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          await importScene(imported, edited.input, activate);
          await current.screenshot({ path: info.outputPath("reimported-screen.png") });
          const repeated = await exportScene(imported, "arcade-reimport", activate);
          expect(repeated.uv).toEqual(edited.uv);
          expect(repeated.metadata).toMatchObject({
            format: "toonstudio.bg3d-scene-glb",
            sceneDocument: {
              nodes: [{ kind: "model" }],
              attachments: [{ hash: edited.hash, rights: { status: "owned" } }],
            },
          });
        });
        await current.close();
        current = await context.newPage();
        const defaultRepeat = await test.step("기본 표시 GLB를 가져와 편집 없이 다시 내보내도 아틀라스 좌표 보존", async () => {
          await prepare(current, "/studio/draft/arcade-default-repeat-" + randomUUID() + "?workspace=draw");
          await openTool(current, "bg3d");
          const imported = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          await importScene(imported, original.input, activate);
          const repeated = await exportScene(imported, "arcade-default-repeat", activate);
          expect(repeated.uv).toEqual(original.uv);
          return repeated;
        });
        await current.close();
        current = await context.newPage();
        await test.step("두 번 내보낸 기본 GLB의 화면만 다시 칠해도 간판과 무조명 재질 유지", async () => {
          await prepare(current, "/studio/draft/arcade-repaint-" + randomUUID() + "?workspace=draw");
          await openTool(current, "bg3d");
          const imported = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          const panel = await importScene(imported, defaultRepeat.input, activate);
          await replaceScreen(panel, activate);
          await current.screenshot({ path: info.outputPath("repainted-screen.png") });
          const repainted = await exportScene(imported, "arcade-repainted", activate);
          expect(repainted.metadata).toMatchObject({
            sceneDocument: {
              nodes: [{ kind: "model", materialSlots: [{ surfaceId: expect.any(String) }] }],
              attachments: [{ hash: defaultRepeat.hash, rights: { status: "owned" } }],
            },
          });
        });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
        if (!current.isClosed()) await current.close();
      }
    });
  });
}
