import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { NodeIO } from "@gltf-transform/core";
import { getBounds } from "@gltf-transform/functions";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";
import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { verifyStageArtwork } from "./helpers/studio-stage-artwork";
import {
  checkStageAssistantLayout, checkStudioToolLayout, createStudioStageJourney, measureStudioTextContrast, openStageFilters, openStageGoals,
  PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage, type WebtoonScene } from "./helpers/studio-webtoon-scene";

test("배치도 번호는 SVG 채우기 색과 실제 바탕색으로 대비를 잰다", async ({ page }) => {
  await page.setContent(`
    <main><svg width="180" height="60" style="color:white;font:700 24px sans-serif">
      <rect width="180" height="60" fill="black" />
      <text x="20" y="36" fill="white">1</text>
      <text x="80" y="36" fill="black">2</text>
      <text x="140" y="36" fill="white" fill-opacity=".5">3</text>
    </svg></main>
  `);
  const samples = await measureStudioTextContrast(page, "main", ["main text"]);
  expect(samples.map(item => item.text)).toEqual(["1", "2", "3"]);
  expect(samples[0].ratio).toBe(21);
  expect(samples[1].ratio).toBe(1);
  expect(samples[2].ratio).toBeCloseTo(5.28, 1);
  await expect(page.locator("main text").first()).toHaveCSS("fill-opacity", "1");
});

const furniture = [
  { file: "blackboard", label: "칠판", xs: [0], z: -4, yaw: 0 },
  { file: "desk", label: "책상", xs: [-1.2, 1.2], z: -1, yaw: 0 },
  { file: "chair", label: "의자", xs: [-1.2, 1.2], z: -0.4, yaw: Math.PI },
] as const;

const hash = (bytes: Buffer) => "sha256:" + createHash("sha256").update(bytes).digest("hex");

/** 같은 파일을 쓰는 두 자리는 물체 ID로 구분하고, 회전한 모델의 바닥 중심을 실제 GLB에서 다시 계산한다. */
async function checkClassroom(scene: WebtoonScene, actorId: string, profile: string) {
  expect(scene.nodes).toHaveLength(6);
  expect(scene.attachments).toHaveLength(4);
  const actor = scene.nodes.find(node => node.id === actorId);
  expect(actor?.name).toContain("서윤");
  const actorFile = await readFile("apps/web/public/assets/3d/webtoon-scenes/seoyun-" + profile + ".glb");
  expect(scene.attachments.find(file => file.id === actor?.attachmentId)?.hash).toBe(hash(actorFile));
  const io = new NodeIO();
  for (const { file, label, xs, z, yaw } of furniture) {
    const bytes = await readFile("apps/web/public/assets/3d/refined-v8/" + file + ".glb");
    const digest = hash(bytes);
    const source = scene.attachments.find(entry => entry.hash === digest);
    if (!source) throw new Error(label + " 원본이 원고에 없습니다.");
    const room = (await io.readBinary(bytes)).getRoot().getDefaultScene();
    if (!room) throw new Error(label + "의 바닥을 잴 수 없습니다.");
    const { min, max } = getBounds(room);
    const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
    const objects = scene.nodes.filter(node => node.attachmentId === source.id)
      .sort((a, b) => a.transform.position[0] - b.transform.position[0]);
    expect(objects, label).toHaveLength(xs.length);
    for (const [i, node] of objects.entries()) {
      expect(node.kind).toBe("model");
      expect(node.name).toContain(label);
      expect(node.parentId ?? null).toBeNull();
      const { transform } = node;
      if (!("rotation" in transform) || !Array.isArray(transform.rotation) || typeof transform.rotation[1] !== "number") {
        throw new Error(label + " 회전이 없습니다.");
      }
      const [x, y, depth] = transform.position;
      const angle = transform.rotation[1];
      expect(Math.cos(angle - yaw), label).toBeCloseTo(1, 6);
      expect(x + Math.cos(angle) * cx + Math.sin(angle) * cz, label).toBeCloseTo(xs[i], 4);
      expect(y + min[1], label).toBeCloseTo(0, 4);
      expect(depth + Math.cos(angle) * cz - Math.sin(angle) * cx, label).toBeCloseTo(z, 4);
    }
  }
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 교실 다중 배치", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce", acceptDownloads: true,
    });

    test("서윤 옆에 교실 가구 다섯 개를 한 번에 배치하고 취소·재실행한 뒤 원고에서 다시 편집한다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(600_000);
      const { prepare, openTool, saveDraft, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const open = async (current: Page) => {
        await openTool(current, "bg3d");
        const dialog = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        return { dialog, editor: await waitForStageAssistant(dialog, activate) };
      };
      const inventory = async (editor: Locator, count: 1 | 6) => {
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        if (mobile && await editor.getAttribute("data-sheet-state") === "peek") {
          await activate(editor.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
        }
        const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
        await expect(picker).toBeEnabled({ timeout: PREPARE });
        const options = picker.locator("option:enabled");
        await expect(options).toHaveCount(count, { timeout: PREPARE });
        const rows = await options.evaluateAll(items => items.map(item => ({
          id: item.getAttribute("value") ?? "", label: item.textContent ?? "",
        })));
        expect(new Set(rows.map(row => row.id).filter(Boolean)).size).toBe(count);
        expect(rows.filter(row => row.label.includes("서윤"))).toHaveLength(1);
        for (const { label, xs } of furniture) {
          expect(rows.filter(row => row.label.includes(label)), label).toHaveLength(count === 1 ? 0 : xs.length);
        }
        const result = [];
        for (const { id, label } of rows) {
          await picker.selectOption({ value: id });
          await expect(picker).toHaveValue(id);
          await expect(editor.getByTestId("studio-bg3d-viewport"))
            .toHaveAttribute("data-studio-bg3d-viewport-selected-ids", id, { timeout: PREPARE });
          await expect(editor.locator("[data-stage-selected-object]")).toHaveText(label);
          const coords = editor.locator("[data-stage-selection-position]");
          await expect(coords).toContainText(/가로 -?\d+ cm.*깊이 -?\d+ cm/u);
          const cm = (await coords.innerText()).match(/-?\d+/gu) ?? [];
          expect(cm).toHaveLength(2);
          result.push({ id, label, cm });
        }
        return result.sort((a, b) => a.id.localeCompare(b.id));
      };
      try {
        await prepare(page, "/studio/draft/classroom-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        const { dialog, editor } = await open(page);
        const library = editor.getByTestId("webtoon-stage-library");
        await openStageGoals(editor, activate);
        await activate(editor.locator('[data-scene-goal="character"]'));
        await openStageFilters(library, activate);
        const profile = await library.getAttribute("data-profile");
        if (profile !== "mobile" && profile !== "desktop") throw new Error("배역의 모델 해상도가 없습니다.");
        if (mobile) expect(profile).toBe("mobile");
        await activate(library.getByTestId("webtoon-stage-add-seoyun"));
        const cast = await inventory(editor, 1);

        await test.step(mobile ? "장면 도우미의 소품에서 교실 세트 추가" : "정밀 편집의 연출 도구에서 교실 세트 추가", async () => {
          const drawer = dialog.getByTestId("studio-bg3d-pro-staging-drawer");
          if (mobile) {
            await activate(editor.getByRole("button", { name: /소품\s*가구·물건 선택/u }));
            await expect(editor).toHaveAttribute("data-step", "choose");
            await expect(drawer).toBeHidden();
          } else {
            await openStudioBg3dProfessionalMode(dialog, PREPARE);
            await activate(dialog.getByTestId("studio-bg3d-pro-staging-btn"));
          }
          const layout = (mobile ? editor : drawer).getByTestId("stage-room-layout");
          const summary = layout.locator(":scope > summary");
          await expect(summary).toContainText(mobile ? "가구 세트 추가" : "장면별 소품 배치", { timeout: PREPARE });
          await activate(summary);
          const classroom = layout.getByTestId("stage-room-preset-classroom");
          await activate(classroom);
          const list = layout.getByTestId("stage-layout-objects");
          for (const { label } of furniture) await expect(list).toContainText(label);
          await activate(list.getByRole("button", { name: "칠판 위치 조절", exact: true }));
          const plan = layout.getByTestId("stage-layout-plan");
          const marker = plan.locator('g[data-selected="true"][data-object-id]');
          if (mobile) {
            await expect(plan).toBeHidden();
          } else {
            await expect(plan).toBeVisible();
            await expect(plan.getByRole("img", { name: "위에서 본 소품의 위치와 방향" })).toBeVisible();
            await expect(plan.locator("g[data-object-id]")).toHaveCount(5);
            await expect(marker).toHaveCount(1);
            await expect(plan.locator("figcaption")).toContainText("칠판");
          }
          const start = mobile ? null : await marker.getAttribute("transform");
          const x = list.getByRole("slider", { name: "칠판 X 좌우", exact: true });
          await x.press("ArrowRight");
          await expect(x).toHaveValue("0.01");
          if (start) await expect(marker).not.toHaveAttribute("transform", start);
          const moved = mobile ? null : await marker.getAttribute("transform");
          const search = layout.getByRole("searchbox", { name: "소품 검색", exact: true });
          await search.fill("머그컵");
          await expect(search).toHaveValue("머그컵");
          await search.press("Escape");
          await expect(search).toHaveValue("");
          await expect(search).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(summary).toBeFocused();
          await expect(list).toBeHidden();
          await expect(plan).toBeHidden();
          await activate(summary);
          await expect(list).toBeVisible({ timeout: PREPARE });
          await expect(x).toHaveValue("0.01");
          if (moved) {
            await expect(plan).toBeVisible();
            await expect(marker).toHaveAttribute("transform", moved);
          }
          // 이어지는 자동 배치·원고 복원은 세트의 원래 좌표로 검증한다.
          await activate(classroom);
          if (!mobile) await expect(marker).toHaveCount(0);
          const apply = layout.getByTestId("stage-layout-apply");
          await expect(apply).toContainText("5개");
          await expect(apply).toBeEnabled({ timeout: PREPARE });
          await apply.scrollIntoViewIfNeeded();
          await checkStudioToolLayout(page, info, "classroom-plan", '[data-testid="stage-room-layout"]');
          await page.screenshot({ path: info.outputPath("classroom-plan.png") });
          await activate(apply);
          await expect(drawer).toBeHidden({ timeout: PREPARE });
          if (mobile) {
            await expect(dialog).toHaveAttribute("data-studio-bg3d-experience", "simple");
            await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
            await expect(editor.getByText(/장면에 소품 5개를 추가했습니다/u)).toBeVisible();
          } else {
            await expect(dialog).toHaveAttribute("data-studio-bg3d-experience", "pro");
            await activate(dialog.getByRole("button", { name: "장면 도우미", exact: true }));
            await waitForStageAssistant(dialog, activate);
          }
        });

        const selected = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
        const expectSelection = async (id: string) => {
          await expect(selected).toHaveValue(id, { timeout: PREPARE });
          const viewport = editor.getByTestId("studio-bg3d-viewport");
          for (const key of ["selected", "highlighted"]) {
            await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-" + key + "-ids", id);
          }
          await expect(editor.getByText(/장면이 바뀌었어요.*다시 선택/u)).toHaveCount(0);
        };
        // 목록을 순회해 선택 상태를 덮어쓰기 전에 배치 명령이 고른 물체를 먼저 확인한다.
        await expect(selected.locator("option:enabled")).toHaveCount(6, { timeout: PREPARE });
        const added = await selected.inputValue();
        expect(added).toBeTruthy();
        expect(added).not.toBe(cast[0].id);
        await expectSelection(added);
        const placed = await inventory(editor, 6);
        expect(placed).toContainEqual(cast[0]);
        expect(placed.some(item => item.id === added)).toBe(true);
        await selected.selectOption({ value: added });
        await expectSelection(added);
        await activate(editor.getByRole("button", { name: "장면 실행 취소", exact: true }));
        await expectSelection(cast[0].id);
        await expect(editor.getByText(/장면에 소품 5개를 추가했습니다/u)).toHaveCount(0);
        expect(await inventory(editor, 1)).toEqual(cast);
        await activate(editor.getByRole("button", { name: "장면 다시 실행", exact: true }));
        await expectSelection(added);
        expect(await inventory(editor, 6)).toEqual(placed);
        await activate(editor.getByRole("button", { name: "장면 전체 보기", exact: true }));
        await renderedStageSample(editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first(), undefined, PREPARE);
        await checkStageAssistantLayout(page, info, "classroom-placed");
        await page.screenshot({ path: info.outputPath("classroom-placed.png") });

        const next = editor.locator(".scene-assistant__primary");
        for (const step of ["frame", "finish"]) {
          await expect(next).toBeEnabled({ timeout: PREPARE });
          await activate(next);
          await expect(editor).toHaveAttribute("data-step", step, { timeout: PREPARE });
        }
        await expect(next).toBeEnabled({ timeout: PREPARE });
        await activate(next);
        await waitForStageInsertion(dialog, editor, info);
        const saved = await readStage(page, info, "classroom-saved");
        await checkClassroom(saved.scene, cast[0].id, profile);
        for (const { id, cm } of placed) {
          const node = saved.scene.nodes.find(item => item.id === id);
          if (!node) throw new Error("선택했던 물체가 원고에 없습니다. " + id);
          const [x, , z] = node.transform.position;
          expect([x, z].map(value => String(Math.round(value * 100)))).toEqual(cm);
        }
        const layer = saved.sheet.elements.find(item => item.id === saved.layerId);
        if (!layer?.src) throw new Error("교실이 들어 있는 원고 레이어가 없습니다.");
        await verifyStageArtwork(page, info, layer.src, "classroom-artwork");
        await saveDraft(page);
        await page.close();
        const fresh = await context.newPage();
        try {
          await prepare(fresh, url);
          await waitForStudioPageRestored(fresh, saved.sheet);
          await selectStudioLayerThroughNavigator(fresh, saved.layerId);
          const sheet = fresh.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
          const restored = await readStage(fresh, info, "classroom-reopened");
          expect(restored.scene).toEqual(saved.scene);
          const { editor: reopened } = await open(fresh);
          expect(await inventory(reopened, 6)).toEqual(placed);
          await renderedStageSample(reopened.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first(), undefined, PREPARE);
          await checkStageAssistantLayout(fresh, info, "classroom-reopened");
          await fresh.screenshot({ path: info.outputPath("classroom-reopened.png") });
        } finally {
          await fresh.close();
        }
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
