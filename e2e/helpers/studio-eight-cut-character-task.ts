import { readFile, writeFile } from "node:fs/promises";
import { buffer } from "node:stream/consumers";

import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";

import { BLENDER_PROP_GLTF_URLS } from "../../apps/web/src/domains/creator/vrm/studio-vrm-prop-assets";
import { openStudioAllTools } from "../../scripts/lib/studio-bg3d-ui-interactions";
import { selectStudioLayerThroughNavigator } from "../../scripts/lib/studio-shell-interactions";

import { waitForStudioCanvasTools } from "./studio-canvas-entry";
import { revealStudioClarityMenuTrigger } from "./studio-clarity-menu";

import type { StudioVrmSceneDocument } from "../../apps/web/src/domains/creator/contracts/studio-vrm-scene-document-schema";

interface Cut {
  id: string; type: "image"; name: string; src: string; x: number; y: number;
  width: number; height: number; rotation: number; vrmScene: StudioVrmSceneDocument;
}
interface Manuscript {
  payload: { data: { title: string; pagesList: { elements: Cut[]; canvasH: number }[] } };
}

async function openManuscriptFileMenu(page: Page) {
  const trigger = await revealStudioClarityMenuTrigger(page, "file");
  await trigger.press("Enter");
  return page.getByRole("menu", { name: "파일", exact: true });
}

async function exportManuscript(page: Page): Promise<Manuscript> {
  const menu = await openManuscriptFileMenu(page);
  const [download] = await Promise.all([
    page.waitForEvent("download"), menu.locator('[data-studio-menu-item-id="export-json"]').click(),
  ]);
  const stream = await download.createReadStream();
  if (!stream) throw new Error("Studio did not export a readable manuscript");
  return JSON.parse((await buffer(stream)).toString("utf8"));
}

const shaperRoot = '[data-character-shaper="true"]';
const placed = (project: Manuscript) => project.payload.data.pagesList[0].elements;
async function saveShot(shaper: Locator) {
  const insert = shaper.locator('[data-character-dock-action="insert"]').filter({ visible: true }).first();
  // Move off the preset card as a user does before saving, to end hover audition.
  await insert.hover({ timeout: 120000 });
  await expect(insert).toBeEnabled({ timeout: 150000 });
  await insert.click({ timeout: 150000 });
  await expect(shaper).toBeHidden({ timeout: 120000 });
}

// Retain matching PNG/camera pairs from the real editor. A second look-alike character
// deliberately shares sample.vrm with the lead. None of this fixture startup is timed.
async function captureTemplate(page: Page, name: string, angle: string) {
  const catalog = await openStudioAllTools(page);
  await catalog.getByRole("searchbox", { name: "전체 도구 검색" }).fill("3D 캐릭터 작업실");
  await catalog.locator('button[data-studio-catalog-tool-id="vrm3d"]').click();
  const shaper = page.locator(shaperRoot).filter({ visible: true }).first();
  const camera = shaper.getByRole("group", { name: "카메라 프리셋", exact: true });
  await expect(camera).toBeVisible({ timeout: 150000 });
  const zoom = shaper.locator('[data-character-shaper-hud] button[aria-label="확대"]').filter({ visible: true }).first();
  await expect(zoom).toBeEnabled({ timeout: 150000 });
  const choice = camera.getByRole("button", { name: angle, exact: true });
  await expect(choice).toBeEnabled({ timeout: 150000 });
  await choice.click({ timeout: 120000 });
  await saveShot(shaper);
  const project = await exportManuscript(page);
  const cut = placed(project).at(-1);
  if (!cut?.vrmScene?.characterDocumentId || cut.vrmScene.model.source !== "bundled" || cut.vrmScene.model.id !== "sample-vrm") {
    throw new Error("No authored sample VRM shot after inserting " + name);
  }
  return { project, cut };
}

async function seedManuscript(page: Page) {
  console.log("[studio-eight-cut] Capturing front template");
  const front = await captureTemplate(page, "front", "전신");
  console.log("[studio-eight-cut] Capturing oblique template");
  const angle = await captureTemplate(page, "oblique", "사선");
  expect(placed(angle.project).map(cut => cut.id)).toEqual([front.cut.id, angle.cut.id]);
  expect(angle.cut.id).not.toBe(front.cut.id);
  expect(front.cut.vrmScene.camera).not.toEqual(angle.cut.vrmScene.camera);
  const lead = front.cut.vrmScene.characterDocumentId!;
  let control = angle.cut.vrmScene.characterDocumentId!;
  // A local profile can remember the current actor when a fresh Shaper opens. Create an
  // explicitly distinct source with the same production library API used by "Create character".
  if (control === lead) {
    control = await page.evaluate(async ({ id, documentModule, libraryModule }) => {
      const { getCharacterDocumentV3Repository } = await import(/* @vite-ignore */ documentModule);
      const { createStudioCharacterAsset } = await import(/* @vite-ignore */ libraryModule);
      const original = await getCharacterDocumentV3Repository().load(id);
      if (!original) throw new Error("Authored template not saved");
      const result = await createStudioCharacterAsset(original, "다른 등장인물");
      return String(result.asset.documentId);
    }, { id: lead, documentModule: "/src/domains/creator/character-platform/document/character-document-repository.ts",
      libraryModule: "/src/domains/creator/character-platform/sculpt-workspace/studio-character-asset-library.ts" });
  }
  expect(control).not.toBe(lead);
  const project = angle.project;
  const data = project.payload.data;
  data.title = "연속 여덟 컷";
  const cuts = Array.from({ length: 8 }, (_, index) => {
    const source = index % 2 === 0 ? front.cut : angle.cut;
    return { ...source, id: "eight-cut-" + (index + 1), name: "원고 컷 " + (index + 1),
      x: 90 + (index % 4) * 130, y: 110 + Math.floor(index / 4) * 155, width: 116, height: 137, rotation: 0,
      vrmScene: { ...source.vrmScene, characterDocumentId: index < 6 ? lead : control } };
  });
  data.pagesList[0].elements = cuts;
  const file = await openManuscriptFileMenu(page);
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"), file.locator('[data-studio-menu-item-id="import-json"]').click(),
  ]);
  await chooser.setFiles({ name: "연속여덟컷.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await expect(page.getByRole("heading", { name: data.title, exact: true }).first()).toBeVisible({ timeout: 90000 });
  const imported = placed(await exportManuscript(page));
  expect(imported).toHaveLength(8);
  expect(imported.map(layer => layer.id)).toEqual(cuts.map(layer => layer.id));
  return imported;
}

// Select and focus the real image through Studio before aiming the pointer. The page may
// open scrolled or clipped at its saved zoom, so the canvas container is not a world origin.
async function cutMenu(page: Page, cut: Cut) {
  console.log("[studio-eight-cut] Selecting layer", cut.id);
  await page.keyboard.press("v");
  try {
    await selectStudioLayerThroughNavigator(page, cut.id);
  } catch (cause) {
    const rows = await page.locator("[data-studio-layer-row]").evaluateAll(nodes =>
      nodes.map(node => [node.id, node.getAttribute("aria-selected")]));
    throw new Error("Studio layer navigator did not select " + cut.id + "; rows=" + JSON.stringify(rows), { cause });
  }
  console.log("[studio-eight-cut] Layer selected; focusing viewport", cut.id);
  await page.keyboard.press("Shift+f");
  let target: { x: number; y: number } | null = null;
  let diagnostics = "";
  try {
    await expect.poll(async () => {
      const attempt = await page.evaluate(({ id, x, y, width, height }) => {
        type Point = { x: number; y: number };
        type Shape = { attrs?: { studioElementId?: string }; getClassName(): string; getParent(): Shape | null };
        type Stage = { container(): HTMLElement; getAbsoluteTransform(): { point(p: Point): Point };
          getIntersection(p: Point): Shape | null };
        const stages = (window as Window & { Konva?: { stages?: Stage[] } }).Konva?.stages ?? [];
        const samples: string[] = [];
        for (const stage of stages) {
          const content = stage.container().querySelector<HTMLElement>(".konvajs-content");
          if (!content?.isConnected) continue;
          const bounds = content.getBoundingClientRect();
          for (const fy of [.5, .3, .7]) for (const fx of [.5, .3, .7]) {
            const local = stage.getAbsoluteTransform().point({ x: x + fx * width, y: y + fy * height });
            const client = { x: bounds.left + local.x, y: bounds.top + local.y };
            let hit = stage.getIntersection(local);
            const ancestry: string[] = [];
            while (hit && hit.attrs?.studioElementId !== id) {
              ancestry.push(hit.attrs?.studioElementId ?? hit.getClassName());
              hit = hit.getParent();
            }
            const visible = document.elementFromPoint(client.x, client.y);
            if (hit && visible && content.contains(visible)) return { point: client, diagnostics: "" };
            if (fx === .5 && fy === .5) samples.push(JSON.stringify({ client, local, ancestry,
              element: visible?.tagName, content: [bounds.left, bounds.top, bounds.width, bounds.height] }));
          }
        }
        return { point: null, diagnostics: "Stages=" + stages.length + " " + samples.join(" ") };
      }, { id: cut.id, x: cut.x, y: cut.y, width: cut.width, height: cut.height });
      target = attempt.point;
      diagnostics = attempt.diagnostics;
      return target !== null;
    }, { timeout: 25000, intervals: [250, 500, 1000] }).toBe(true);
  } catch (cause) {
    throw new Error("No visible canvas hit for " + cut.id + ": " + diagnostics, { cause });
  }
  if (!target) throw new Error("Missing Studio pointer target");
  const { x, y } = target as { x: number; y: number };
  console.log("[studio-eight-cut] Canvas hit verified", cut.id, { x, y });
  await page.mouse.click(x, y, { button: "right" });
  const menu = page.getByRole("menu").filter({ visible: true }).last();
  await expect(menu).toBeVisible({ timeout: 30000 });
  console.log("[studio-eight-cut] Canvas menu opened", cut.id, await menu.getByRole("menuitem").allTextContents());
  return menu;
}

async function activateGpuEditorSelection(button: Locator, selection: string) {
  await expect(button).toBeVisible({ timeout: 30000 });
  await expect(button).toBeEnabled({ timeout: 30000 });
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  const started = performance.now();
  // A mounted shelf may preview or rebuild the real GPU model before input is delivered.
  // Keep that full elapsed time in the task while bounding missing controls separately.
  await button.click({ timeout: 120000 });
  await expect(button).toHaveAttribute("aria-pressed", "true", { timeout: 120000 });
  console.log("[studio-eight-cut] Editor selection applied", selection, Math.round(performance.now() - started), "ms");
}

async function selectDesktopShelf(shaper: Locator, category: string, slot: string) {
  console.log("[studio-eight-cut] Choosing desktop category and slot", category, slot);
  const categoryButton = shaper.locator('[data-character-category-rail="desktop"] [data-character-category="' + category + '"]');
  await activateGpuEditorSelection(categoryButton, category);
  // Hair and props have one shelf each. Pose has separate body and hand subslots.
  if (slot === "hand-pose") {
    const tab = shaper.locator('[data-character-subslot-tabs="pose"] [data-character-slot="hand-pose"]');
    await activateGpuEditorSelection(tab, slot);
  }
  const shelf = shaper.locator('[data-character-shaper-shelf="' + slot + '"]');
  await expect(shelf).toBeVisible({ timeout: 120000 });
  return shelf;
}

async function chooseCard(shelf: Locator, id: string) {
  console.log("[studio-eight-cut] Waiting for preset card", id);
  const card = shelf.locator('[data-character-slot-card="' + id + '"]');
  await activateGpuEditorSelection(card, id);
}

async function pixels(page: Page, src: string) {
  return page.evaluate(async url => {
    const image = await createImageBitmap(await (await fetch(url)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not decode saved cut");
    ctx.drawImage(image, 0, 0);
    const bytes = ctx.getImageData(0, 0, image.width, image.height).data;
    const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer);
    const visible = bytes.some((value, i) => i % 4 === 3 && value > 0);
    if (!visible) throw new Error("Empty cut raster");
    const result = { width:image.width, height:image.height, sha256:Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,"0")).join("") };
    image.close();
    return result;
  }, src);
}

async function openEightCutCanvas(page: Page, draft: string) {
  // A cold software GPU can block even a visible preset button during the untimed fixture.
  page.setDefaultTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/studio/draft/${draft}?language=ko`, { waitUntil: "domcontentloaded" });
  const canvas = page.locator("[data-studio-canvas-viewport]").first();
  await waitForStudioCanvasTools(page, canvas, 180_000);
  await expect(canvas).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 180_000 });
}

async function chooseRightFist(shaper: Locator) {
  const handPoses = await selectDesktopShelf(shaper, "pose", "hand-pose");
  const rightHand = handPoses.getByRole("group", { name: "적용할 손", exact: true })
    .getByRole("button", { name: "오른손", exact: true });
  await rightHand.click();
  await expect(rightHand).toHaveAttribute("aria-pressed", "true");
  await chooseCard(handPoses, "hand-pose:fist");
}

export async function runStudioEightCutTask(page: Page, info: TestInfo) {
  await openEightCutCanvas(page, "eight-cut-task");
  const glassesUrl = BLENDER_PROP_GLTF_URLS.glasses;
  const glasses = await page.request.get(new URL(glassesUrl, page.url()).href);
  expect(glasses.ok(), "The public Studio glasses GLB must be served").toBe(true);
  const served = await glasses.body();
  const tracked = await readFile("apps/web/public" + glassesUrl);
  expect(served.subarray(0, 4).toString("ascii")).toBe("glTF");
  expect(served.readUInt32LE(4)).toBe(2);
  expect(served.readUInt32LE(8)).toBe(served.length);
  expect(served.equals(tracked), "The browser URL must return the checked-out GLB bytes").toBe(true);
  console.log("[studio-eight-cut] Verified public glasses GLB", glassesUrl, served.length);
  const before = await seedManuscript(page);
  console.log("[studio-eight-cut] Eight cuts imported and exported");
  const local = before[2];
  const beforePixels: Awaited<ReturnType<typeof pixels>>[] = [];
  for (const cut of before) beforePixels.push(await pixels(page, cut.src));
  console.log("[studio-eight-cut] Decoded eight baseline rasters");
  // User-task navigation stays bounded independently from actual GPU capture and batch work.
  page.setDefaultTimeout(30_000);
  const individuallyOpened: string[] = [];
  const start = performance.now();
  const tools = await cutMenu(page, local);
  await tools.getByRole("menuitem", {name:"3D 캐릭터 편집", exact:true}).click();
  individuallyOpened.push(local.id);
  const shaper = page.locator(shaperRoot).filter({visible:true}).first();
  await expect(shaper).toBeVisible({ timeout: 120000 });
  console.log("[studio-eight-cut] Selected cut editor opened", local.id);
  const hair = await selectDesktopShelf(shaper, "hair", "hair");
  await chooseCard(hair, "hair:ponytail");
  console.log("[studio-eight-cut] Hairstyle applied");
  const accessories = await selectDesktopShelf(shaper, "props", "accessory");
  await chooseCard(accessories, "accessory:glasses");
  console.log("[studio-eight-cut] Glasses applied");
  await chooseRightFist(shaper);
  console.log("[studio-eight-cut] Right-hand pose applied");
  await saveShot(shaper);
  const editMs = performance.now() - start;
  console.log("[studio-eight-cut] Individual cut saved", local.id, editMs);
  // A different cut of the same actor is a stable refresh entry even if the edited shot was selected.
  const refresh = await cutMenu(page, before[0]);
  await refresh.getByRole("menuitem", { name:"이 페이지의 같은 캐릭터 컷 갱신", exact:true }).click();
  const receipt = page.getByRole("dialog", { name:"캐릭터 컷 갱신", exact:true });
  await expect(receipt).toBeVisible({ timeout: 30000 });
  console.log("[studio-eight-cut] Page refresh started");
  await expect(receipt.getByRole("button", { name:"닫기", exact:true })).toBeVisible({ timeout: 480000 });
  const settledMs = performance.now() - start;
  const summary = await receipt.innerText();
  console.log("[studio-eight-cut-summary]", summary);
  const counts = /갱신\s+(\d+)\s*·\s*건너뜀\s+(\d+)\s*·\s*실패\s+(\d+)/u.exec(summary);
  if (!counts) throw new Error("Missing Studio refresh counts: " + summary);
  const batch = { updated: Number(counts[1]), skipped: Number(counts[2]), failed: Number(counts[3]) };
  // The individually saved cut may already match its batch render. The decoded
  // images below still have to change from the original on every one of the six cuts.
  expect.soft(batch.failed, "failed refreshes").toBe(0);
  expect.soft(batch.updated + batch.skipped, "linked refresh candidates").toBe(6);
  expect.soft(batch.skipped, "already-current cuts").toBeLessThanOrEqual(1);
  await receipt.getByRole("button", {name:"닫기", exact:true}).click();
  const after = placed(await exportManuscript(page));
  expect(after.map(c => c.id)).toEqual(before.map(c => c.id));
  const report = [];
  for (const [i, cut] of after.entries()) {
    const original = before[i], a = cut.vrmScene, b = original.vrmScene;
    expect.soft(a.model, cut.id + " base model").toEqual(b.model);
    expect.soft(a.characterDocumentId, cut.id + " authored identity").toBe(b.characterDocumentId);
    expect.soft(a.camera, cut.id + " camera").toEqual(b.camera);
    expect.soft(a.expressions, cut.id + " expressions").toEqual(b.expressions);
    expect.soft([cut.x,cut.y,cut.width,cut.height,cut.rotation], cut.id + " canvas placement").toEqual([original.x,original.y,original.width,original.height,original.rotation]);
    const output = await pixels(page, cut.src);
    expect.soft([output.width, output.height], cut.id + " PNG dimensions").toEqual([beforePixels[i].width, beforePixels[i].height]);
    if (i >= 6) {
      expect.soft(cut, cut.id + " full control-cut document").toEqual(original);
      expect.soft(output, cut.id + " unchanged control pixels").toEqual(beforePixels[i]);
    } else {
      expect.soft(JSON.stringify(a.appearance.avatarForge), cut.id + " ponytail").toContain('"style":"ponytail"');
      expect.soft(JSON.stringify(a.props), cut.id + " glasses").toContain('"propId":"glasses"');
      expect.soft(output.sha256, cut.id + " updated pixels").not.toBe(beforePixels[i].sha256);
      if (cut.id !== local.id) expect.soft(a.pose, cut.id + " original pose").toEqual(b.pose);
      else {
        const { fingerOverrides: oldFingers, ...oldBody } = b.pose, { fingerOverrides: newFingers, ...newBody } = a.pose;
        expect.soft(newBody, cut.id + " body outside edited fingers").toEqual(oldBody);
        const keys = [...new Set([...Object.keys(oldFingers),...Object.keys(newFingers)])] as (keyof typeof oldFingers)[];
        const changed = keys.filter(key => JSON.stringify(oldFingers[key]) !== JSON.stringify(newFingers[key]));
        expect.soft(changed.filter(key => key.startsWith("right")), cut.id + " edited right fingers").not.toHaveLength(0);
        const unintended = changed.filter(key => !key.startsWith("right")).map(key => ({
          joint: key, before: oldFingers[key] ?? null, after: newFingers[key] ?? null,
        }));
        expect.soft(unintended, cut.id + " unchanged opposite fingers").toEqual([]);
      }
    }
    report.push({ id:cut.id, authoredId:a.characterDocumentId, camera:a.camera, before:beforePixels[i], after:output });
  }
  const changedRasters = report.filter(cut => cut.before.sha256 !== cut.after.sha256);
  const controlId = before[6].vrmScene.characterDocumentId;
  const verified = info.errors.length === 0;
  const recorded = { verified, scope:"automated Studio task from context-menu entry to completed user-visible refresh receipt; fixture setup and postcondition export excluded",
    browser:page.context().browser()?.version(), viewport:page.viewportSize(), editMs, settledMs, batch,
    individualEdits:individuallyOpened, additionalIndividualRepairs:Math.max(0,individuallyOpened.length - 1),
    changedCharacterCuts:changedRasters.length, unaffectedControls:report.filter(cut=>cut.authoredId===controlId && cut.before.sha256===cut.after.sha256).length,
    unintendedRasterChanges:changedRasters.filter(cut=>cut.authoredId===controlId).length, cuts:report };
  await writeFile(info.outputPath("eight-cut-task.json"), JSON.stringify(recorded,null,2));
  await writeFile(info.outputPath("hero-before.png"),Buffer.from(local.src.split(",")[1],"base64"));
  await writeFile(info.outputPath("hero-after.png"),Buffer.from(after[2].src.split(",")[1],"base64"));
  console.log(verified ? "[studio-eight-cut-task]" : "[studio-eight-cut-unverified]", JSON.stringify(recorded));
}

const partTitle = { hair: "머리 모양·색만 갱신", outfit: "의상·신발만 갱신" } as const;
type Part = keyof typeof partTitle;
type Raster = Awaited<ReturnType<typeof pixels>>;
const roseHair = { hair: { style: "ponytail", baseColor: "#9d174d", tipColor: "#fbcfe8" } };

async function editPartSource(page: Page, cut: Cut) {
  const menu = await cutMenu(page, cut);
  await menu.getByRole("menuitem", { name: "3D 캐릭터 편집", exact: true }).click();
  const shaper = page.locator(shaperRoot).filter({ visible: true }).first();
  await expect(shaper).toBeVisible({ timeout: 120_000 });
  const tabs = shaper.getByRole("tablist", { name: "시트 내용", exact: true });
  const section = async (name: string) => {
    await tabs.getByRole("tab", { name: "정밀 조절", exact: true }).click({ timeout: 120_000 });
    const details = shaper.locator(`[data-character-inspector-section="${name}"]`);
    await details.locator("summary").click({ timeout: 120_000 });
    return details;
  };
  await chooseCard(await selectDesktopShelf(shaper, "hair", "hair"), "hair:ponytail");
  const palette = await section("헤어 팔레트");
  await palette.getByRole("button", { name: "로즈 핑크", exact: true }).click({ timeout: 120_000 });
  await expect(palette.getByLabel("모발 끝 색 HEX 값")).toHaveValue("#FBCFE8", { timeout: 30_000 });
  await activateGpuEditorSelection(shaper.locator('[data-character-category-rail="desktop"] [data-character-category="outfit"]'), "outfit");
  await activateGpuEditorSelection(shaper.locator('[data-character-subslot-tabs="outfit"] [data-character-slot="top"]'), "top");
  const layers = (await section("겹쳐 입기")).getByTestId("shaper-layered-outfit-overlay");
  const wear = (name: string) => activateGpuEditorSelection(layers.getByRole("button", { name, exact: true }), name);
  await wear("셔츠");
  await wear("상의 버건디 색 적용");
  await layers.getByRole("tab", { name: "신발", exact: true }).click();
  await wear("앵클부츠");
  await tabs.getByRole("tab", { name: "프리셋", exact: true }).click({ timeout: 120_000 });
  await chooseRightFist(shaper);
  await saveShot(shaper);
}

async function refreshPart(page: Page, cut: Cut, part: Part) {
  const title = partTitle[part];
  const menu = await cutMenu(page, cut);
  await menu.getByRole("menuitem", { name: "이 페이지의 같은 캐릭터 " + title, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  const close = dialog.getByRole("button", { name: "닫기", exact: true });
  await expect(close).toBeVisible({ timeout: 480_000 });
  const text = await dialog.innerText();
  const counts = /갱신\s+(\d+)\s*·\s*건너뜀\s+(\d+)\s*·\s*실패\s+(\d+)/u.exec(text);
  if (!counts) throw new Error(title + " 결과를 확인할 수 없습니다. " + text);
  const batch = { updated: Number(counts[1]), skipped: Number(counts[2]), failed: Number(counts[3]) };
  expect(batch.failed, text).toBe(0);
  expect(batch.updated + batch.skipped, text).toBe(6);
  expect(batch.skipped, text).toBeLessThanOrEqual(1);
  await close.click();
  await expect(dialog).toBeHidden();
  return batch;
}

// 바뀔 수 있는 필드만 제외한다. 손·포즈·표정·펜선·카메라와 반대쪽 외형은 컷마다 다를 수 있다.
function fixedScene(scene: StudioVrmSceneDocument, part: Part) {
  const { appearance, characterDrawing, ...context } = scene;
  const { customColors, wardrobe, costume, avatarForge, ...body } = appearance;
  if (part === "outfit") {
    const { tops: _tops, bottoms: _bottoms, ...colors } = customColors;
    return { context, body, colors, avatarForge, characterDrawing };
  }
  const { hair: _hair, ...colors } = customColors;
  const { groom: _groom, hairBase: _base, originalHair: _original, materials: _materials, ...drawing } = characterDrawing ?? {};
  const shape = Object.fromEntries(Object.entries(avatarForge ?? {}).filter(([key]) => key !== "hair"));
  return { context, body, colors, shape, drawing, wardrobe, costume };
}

function expectSameCut(cut: Cut, expected: Cut, step: string) {
  const { src, ...document } = cut;
  const { src: original, ...saved } = expected;
  expect(document, step + " " + cut.id).toEqual(saved);
  // 디코딩을 마친 원고로 되돌릴 때는 재인코딩까지 잡도록 PNG 전체를 비교한다.
  expect(src === original, step + " " + cut.id + " PNG").toBe(true);
}

function expectPartSource(cut: Cut, original: Cut) {
  const scene = cut.vrmScene, saved = original.vrmScene;
  expect(scene.characterDocumentId).toBe(saved.characterDocumentId);
  expect(scene.camera).toEqual(saved.camera);
  expect(scene.expressions).toEqual(saved.expressions);
  expect(scene.characterDrawing?.ink).toEqual(saved.characterDrawing?.ink);
  expect(scene.appearance.avatarForge).toMatchObject(roseHair);
  expect(scene.appearance.wardrobe).toMatchObject({
    slots: { top: { itemId: "shirt", color: "#6e2434" }, shoes: { itemId: "boots" } },
  });
  const { fingerOverrides: oldFingers, ...oldPose } = saved.pose;
  const { fingerOverrides: newFingers, ...newPose } = scene.pose;
  const outsideRightHand = (fingers: typeof oldFingers) =>
    Object.fromEntries(Object.entries(fingers).filter(([key]) => !key.startsWith("right")));
  expect(newPose).toEqual(oldPose);
  expect(newFingers).not.toEqual(oldFingers);
  expect(outsideRightHand(newFingers)).toEqual(outsideRightHand(oldFingers));
}

// 전신 컷의 위아래를 따로 본다. 투명 여백을 뺀 정수리와 발끝이 서로 다른 시점에 바뀌어야 한다.
async function checkPartPixels(original: Cut, hair: Cut, outfit: Cut) {
  const { decodePng } = await import("image-js");
  const decode = (cut: Cut) => decodePng(Buffer.from(cut.src.split(",")[1], "base64")).convertColor("RGBA").getRawImage();
  const { data, width, height } = decode(original);
  const stride = width * 4;
  const visible = (value: number, index: number) => index % 4 === 3 && value > 32;
  const start = Math.floor(data.findIndex(visible) / stride) * stride;
  const end = (1 + Math.floor(data.findLastIndex(visible) / stride)) * stride;
  expect(end - start).toBeGreaterThan(stride * height / 2);
  const band = Math.ceil((end - start) / stride * 0.08) * stride;
  const parts = (bytes: typeof data) => ({
    head: Buffer.from(bytes.subarray(start, start + band)),
    feet: Buffer.from(bytes.subarray(end - band, end)),
  });
  const a = parts(data), b = parts(decode(hair).data), c = parts(decode(outfit).data);
  expect(b.head.equals(a.head), "머리 갱신 후 정수리").toBe(false);
  expect(b.feet.equals(a.feet), "머리 갱신 후 발끝").toBe(true);
  expect(c.head.equals(b.head), "의상 갱신 후 정수리").toBe(true);
  expect(c.feet.equals(b.feet), "의상 갱신 후 발끝").toBe(false);
}

export async function runStudioEightCutParts(page: Page, info: TestInfo) {
  await openEightCutCanvas(page, "eight-cut-parts");
  const before = await seedManuscript(page);
  const local = 2;
  const readCuts = async () => {
    const cuts = placed(await exportManuscript(page));
    expect(cuts.map(cut => cut.id)).toEqual(before.map(cut => cut.id));
    return cuts;
  };
  await editPartSource(page, before[local]);
  const edited = await readCuts();
  for (const [i, cut] of edited.entries()) {
    if (i === local) expectPartSource(cut, before[i]);
    else expectSameCut(cut, before[i], "한 컷만 수정");
  }

  // 같은 구도와 원본 PNG가 반복되는 컷은 한 번만 디코딩한다.
  const cache = new Map<string, ReturnType<typeof pixels>>();
  const raster = (cut: Cut) => {
    const value = cache.get(cut.src) ?? pixels(page, cut.src);
    cache.set(cut.src, value);
    return value;
  };
  const report: { id: string; initial: Raster; saved: Raster; refresh: Partial<Record<Part, Raster>> }[] = [];
  for (const [i, cut] of edited.entries()) {
    const initial = await raster(before[i]), saved = await raster(cut);
    expect(initial.sha256 !== saved.sha256, cut.id + " 개별 수정 픽셀").toBe(i === local);
    expect([saved.width, saved.height], cut.id).toEqual([initial.width, initial.height]);
    report.push({ id: cut.id, initial, saved, refresh: {} });
  }
  const refresh = async (previous: Cut[], part: Part) => {
    const batch = await refreshPart(page, previous[0], part);
    const next = await readCuts();
    for (const [i, cut] of next.entries()) {
      const prior = previous[i], scene = cut.vrmScene;
      const label = partTitle[part] + " " + cut.id;
      const input = await raster(prior), output = await raster(cut);
      report[i].refresh[part] = output;
      if (i >= 6) {
        expectSameCut(cut, before[i], label);
        expect(output, label).toEqual(report[i].initial);
        continue;
      }
      const { src: _previous, vrmScene: oldScene, ...placement } = prior;
      const { src: _next, vrmScene: _scene, ...current } = cut;
      expect(current, label).toEqual(placement);
      expect(fixedScene(scene, part), label).toEqual(fixedScene(oldScene, part));
      const source = edited[local].vrmScene.appearance;
      if (part === "hair") {
        expect(scene.appearance.avatarForge, label).toMatchObject(roseHair);
        expect(scene.appearance.customColors.hair, label).toBe(source.customColors.hair);
      } else {
        expect(scene.appearance.wardrobe, label).toEqual(source.wardrobe);
        expect(scene.appearance.costume, label).toEqual(source.costume);
        expect(scene.appearance.customColors.tops, label).toBe(source.customColors.tops);
        expect(scene.appearance.customColors.bottoms, label).toBe(source.customColors.bottoms);
      }
      expect([output.width, output.height], label).toEqual([input.width, input.height]);
      expect(output.sha256, label).not.toBe(report[i].initial.sha256);
      if (i !== local) expect(output.sha256, label).not.toBe(input.sha256);
    }
    return { cuts: next, batch };
  };
  const hair = await refresh(edited, "hair");
  const outfit = await refresh(hair.cuts, "outfit");
  await info.attach("eight-cut-parts.json", {
    contentType: "application/json",
    body: JSON.stringify({ hair: hair.batch, outfit: outfit.batch, cuts: report }, null, 2),
  });
  await checkPartPixels(edited[0], hair.cuts[0], outfit.cuts[0]);

  const undo = "되돌리기 · 실행취소", redo = "다시 · 다시실행";
  for (const [name, snapshot] of [[undo, hair.cuts], [undo, edited], [redo, hair.cuts], [redo, outfit.cuts]] as const) {
    await page.getByRole("button", { name, exact: true }).filter({ visible: true }).click();
    const cuts = await readCuts();
    for (const [i, cut] of cuts.entries()) expectSameCut(cut, snapshot[i], name);
  }
}
