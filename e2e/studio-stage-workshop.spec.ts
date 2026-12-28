import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { verifyStageArtwork, withRestoredStageArchive } from "./helpers/studio-stage-artwork";
import {
  changedArea, checkStageAssistantLayout, checkStagePanelEdges, createStudioStageJourney, openStageGoals,
  PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage, type WebtoonScene } from "./helpers/studio-webtoon-scene";

const directory = "/assets/3d/toonstudio-props/workshop";
const models = [
  { id: "ceramic-workshop", name: "도예 공방 창가", title: "Ceramic Studio Shelves" },
  { id: "pottery-mentor", name: "도예 선생님", title: "Pottery Teacher" },
  { id: "gallery-runner", name: "전시 기획자", title: "Gallery Curator" },
] as const;
const renderTimeout = 240_000;

/** 가져온 순서와 관계없이 각 물체에 연결된 원본과 저작자 표시를 확인한다. */
async function checkWorkshop(scene: WebtoonScene, mentorId: string) {
  expect(scene.nodes).toHaveLength(3);
  expect(scene.attachments).toHaveLength(3);
  for (const { id, name, title } of models) {
    const node = scene.nodes.find(item => item.kind === "model" && item.name.includes(name));
    if (!node) throw new Error("원고에 저장되지 않은 물체가 있어요. " + name);
    if (id === "pottery-mentor") expect(node.id).toBe(mentorId);
    if (id !== "ceramic-workshop") {
      expect(node.pose?.enabled, name).toBe(true);
      expect(node.pose?.joints.length, name).toBeGreaterThan(0);
    }
    const file = await readFile("apps/web/public" + directory + "/" + id + ".glb");
    const source = scene.attachments.find(item => item.id === node.attachmentId);
    expect(source, name).toMatchObject({
      source: "bundled", byteSize: file.length, hash: "sha256:" + createHash("sha256").update(file).digest("hex"),
      rights: { status: "licensed", commercialUse: true, licenseName: "CC BY 4.0", attributionRequired: true },
    });
    expect(source?.rights.attribution).toContain(title + " · blue45f · VARCO 3D · CC BY 4.0");
  }
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 도예 공방", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce", acceptDownloads: true,
    });

    test("공방과 두 인물을 한 번에 배치하고 연기 포즈와 출처를 원고에서 다시 연다", async ({ page, browser, context, baseURL }, info) => {
      test.setTimeout(1_200_000);
      const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const open = async (current: Page) => {
        await openTool(current, "bg3d");
        const dialog = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const editor = await waitForStageAssistant(dialog, activate);
        return { dialog, editor };
      };
      const expand = async (editor: Locator) => {
        const toggle = editor.getByRole("button", { name: "도구 패널 펼치기", exact: true });
        if (mobile && await toggle.isVisible()) await activate(toggle);
      };
      const captureStage = async (editor: Locator, label: string) => {
        if (mobile) {
          await expand(editor);
          await activate(editor.getByRole("button", { name: "도구 패널 접기", exact: true }));
          await expect(editor).toHaveAttribute("data-sheet-state", "peek");
        }
        const canvas = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const sample = await renderedStageSample(canvas, undefined, renderTimeout);
        await canvas.screenshot({ path: info.outputPath(label + ".png") });
        await expand(editor);
        return sample;
      };
      const picker = (editor: Locator) => editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
      const checkObjects = async (editor: Locator) => {
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: renderTimeout });
        await expect(editor).toHaveAttribute("data-assistant-has-scene", "true");
        await expect(editor.locator(".scene-assistant__primary")).toBeEnabled({ timeout: renderTimeout });
        await expand(editor);
        await expect(editor).toHaveAttribute("data-assistant-readiness", "ready", { timeout: PREPARE });
        const select = picker(editor);
        await expect(select).toBeEnabled({ timeout: PREPARE });
        // 모바일에서 패널이 전환돼도 같은 시점의 목록으로 이름과 ID를 대조한다.
        let ids: string[] = [];
        await expect.poll(async () => {
          const rows = await select.evaluateAll(elements => {
            const menu = elements[0];
            if (elements.length !== 1 || !(menu instanceof HTMLSelectElement) || menu.disabled) return [];
            return Array.from(menu.options).filter(item => !item.disabled).map(item => ({ id: item.value, label: item.text }));
          });
          ids = rows.map(row => row.id).sort();
          return {
            size: rows.length, unique: new Set(ids.filter(Boolean)).size,
            counts: models.map(model => rows.filter(row => row.label.includes(model.name)).length),
          };
        }, { timeout: PREPARE }).toEqual({ size: 3, unique: 3, counts: [1, 1, 1] });
        return ids;
      };
      const selectMentor = async (editor: Locator) => {
        await expand(editor);
        const select = picker(editor);
        await expect(select).toBeEnabled({ timeout: PREPARE });
        const id = await select.locator("option:enabled").filter({ hasText: "도예 선생님" }).getAttribute("value");
        if (!id) throw new Error("도예 선생님을 선택할 수 없어요.");
        await select.selectOption({ value: id });
        await expect(select).toHaveValue(id);
        await expect(editor.getByTestId("studio-bg3d-viewport"))
          .toHaveAttribute("data-studio-bg3d-viewport-selected-ids", id, { timeout: PREPARE });
        await expect(editor.getByTestId("studio-bg3d-viewport"))
          .toHaveAttribute("data-studio-bg3d-viewport-highlighted-ids", id, { timeout: PREPARE });
        const pose = editor.getByTestId("unified-pose-preset-dramatic-point");
        await expect(pose).toBeEnabled({ timeout: PREPARE });
        await expect(pose).toHaveAccessibleName("정면 지목·선언");
        await pose.scrollIntoViewIfNeeded();
        const sheet = pose.locator("img");
        await expect(sheet).toHaveAttribute("src", "/assets/3d/webtoon-scenes/poses/pottery-mentor.webp");
        await expect.poll(() => sheet.evaluate(img => img instanceof HTMLImageElement && img.naturalWidth === 960
          && img.naturalHeight === 162 && img.style.left === "-700%")).toBe(true);
        return { id, pose };
      };

      let current = page;
      try {
        await prepare(page, "/studio/draft/workshop-" + randomUUID() + "?workspace=draw");
        const manuscriptUrl = page.url();
        const { dialog, editor } = await open(page);
        const ids = await test.step("배경에서 공방 사진과 출처를 확인하고 장면 한 컷 추가", async () => {
          await openStageGoals(editor, activate);
          await activate(editor.getByRole("button", { name: "배경·구도", exact: true }));
          const library = editor.getByTestId("webtoon-stage-library");
          const card = library.getByTestId("studio-workshop-scene");
          await expect(card).toBeEnabled({ timeout: PREPARE });
          await expect(card).toHaveAccessibleName(/^공방에서 나눈 첫인사 추가 · 공방과 두 인물/u);
          await expect(card).toContainText("도예 선생님 · 전시 기획자 · blue45f · CC BY 4.0");
          await card.scrollIntoViewIfNeeded();
          await expect(card).toBeInViewport({ ratio: 0.98 });
          const image = card.locator("img");
          await expect(image).toHaveAttribute("src", directory + "/workshop-greeting.png");
          await expect.poll(() => image.evaluate(img => img instanceof HTMLImageElement && img.naturalWidth > 0)).toBe(true);
          await checkStageAssistantLayout(page, info, "workshop-library");
          expect(await card.evaluate(button => {
            const rect = button.getBoundingClientRect();
            return getComputedStyle(button).wordBreak === "keep-all"
              && button.scrollWidth <= button.clientWidth + 1 && button.scrollHeight <= button.clientHeight + 1
              && button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          })).toBe(true);
          await page.screenshot({ path: info.outputPath("workshop-library.png") });
          await activate(card);
          return checkObjects(editor);
        });

        await test.step("실행 취소 한 번으로 세 물체를 지우고 다시 실행 한 번으로 복구", async () => {
          await captureStage(editor, "workshop-placed");
          await activate(editor.getByRole("button", { name: "장면 실행 취소", exact: true }));
          await expect(editor).not.toHaveAttribute("data-assistant-has-scene", "true");
          await expect(picker(editor).locator("option:enabled")).toHaveCount(0);
          const redo = editor.getByRole("button", { name: "장면 다시 실행", exact: true });
          await expect(redo).toBeEnabled();
          await activate(redo);
          expect(await checkObjects(editor)).toEqual(ids);
        });

        const mentorId = await test.step("도예 선생님의 오른팔로 정면을 가리키게 연출", async () => {
          const { id, pose } = await selectMentor(editor);
          await expect(pose).toHaveAttribute("aria-pressed", "false");
          const before = await captureStage(editor, "workshop-before-acting");
          await activate(pose);
          await expect(pose).toHaveAttribute("aria-pressed", "true");
          await checkStagePanelEdges(editor);
          await checkStageAssistantLayout(page, info, "workshop-acting");
          await page.screenshot({ path: info.outputPath("workshop-acting.png") });
          const after = await captureStage(editor, "workshop-posed");
          expect(changedArea(before, after), "정면을 가리키는 동작이 화면에 반영됩니다.").toBeGreaterThan(0.002);
          return id;
        });

        const saved = await test.step("장면을 원고에 넣고 각 모델의 배포 파일과 저작자 표시 확인", async () => {
          const next = editor.locator(".scene-assistant__primary");
          for (const step of ["frame", "finish"]) {
            await expect(next).toBeEnabled({ timeout: renderTimeout });
            await activate(next);
            await expect(editor).toHaveAttribute("data-step", step);
          }
          await expand(editor);
          await expect(next).toBeEnabled({ timeout: renderTimeout });
          await activate(next);
          await waitForStageInsertion(dialog, editor, info);
          await saveDraft(page);
          const manuscript = await readStage(page, info, "workshop-saved");
          await checkWorkshop(manuscript.scene, mentorId);
          await page.screenshot({ path: info.outputPath("workshop-manuscript.png") });
          if (!mobile) {
            const source = manuscript.sheet.elements.find(layer => layer.id === manuscript.layerId)?.src;
            if (!source) throw new Error("원고에 삽입한 도예 공방 컷을 찾을 수 없어요.");
            await verifyStageArtwork(page, info, source, "workshop");
          }
          return manuscript;
        });

        await test.step("새 탭에서 원고를 다시 열고 같은 구도와 인물의 포즈 확인", async () => {
          await page.close();
          current = await context.newPage();
          await prepare(current, manuscriptUrl);
          await waitForStudioPageRestored(current, saved.sheet);
          await selectStudioLayerThroughNavigator(current, saved.layerId);
          const sheet = current.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          const restored = await readStage(current, info, "workshop-restored");
          expect(restored.layerId).toBe(saved.layerId);
          expect(restored.scene).toEqual(saved.scene);
          const { editor: reopened } = await open(current);
          expect(await checkObjects(reopened)).toEqual(ids);
          const { id, pose } = await selectMentor(reopened);
          expect(id).toBe(mentorId);
          await expect(pose).toHaveAttribute("aria-pressed", "true");
          await captureStage(reopened, "workshop-reopened");
        });
        if (!mobile) {
          await current.close();
          await test.step("빈 작업실에서 공방 프로젝트만으로 원본과 손동작을 복구", async () => {
            await withRestoredStageArchive(browser, info, "workshop", baseURL, prepare, saved.sheet, saved.layerId, async fresh => {
              const imported = await readStage(fresh, info, "workshop-portable");
              // 보관함의 키가 달라져도 각 배역에 같은 파일과 출처가 연결돼야 한다.
              const composition = (scene: WebtoonScene) => ({
                camera: scene.camera, lighting: scene.lighting, background: scene.background, output: scene.output,
                nodes: scene.nodes.map(({ name, transform, pose, attachmentId }) => {
                  const file = scene.attachments.find(item => item.id === attachmentId);
                  return { name, transform, pose, hash: file?.hash, rights: file?.rights };
                }),
              });
              expect(composition(imported.scene)).toEqual(composition(saved.scene));
              const { editor: portable } = await open(fresh);
              await checkObjects(portable);
              const { pose } = await selectMentor(portable);
              await expect(pose).toHaveAttribute("aria-pressed", "true");
              await captureStage(portable, "workshop-portable");
            });
          });
        }
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
        if (!current.isClosed()) await current.close();
      }
    });
  });
}
