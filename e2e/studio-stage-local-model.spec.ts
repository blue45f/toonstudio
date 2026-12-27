import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  changedArea, checkStageAssistantLayout, createStudioStageJourney, openStageFilters, PREPARE,
  renderedStageSample, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width < 768;
  test.describe(width + "px 장면 속 내 모델", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      locale: "ko-KR", serviceWorkers: "block", reducedMotion: "reduce" });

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
      await editor.getByLabel("이 기기의 GLB 파일").setInputFiles("apps/web/public/assets/3d/webtoon-scenes/eunha-mobile.glb");
      const placement = editor.getByRole("group", { name: "무대에 놓을 크기" });
      await activate(placement.getByRole("button", { name: "인물", exact: true }));
      await placement.getByRole("spinbutton").fill("167");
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
      const local = scene.nodes.find(item => item.name.includes("eunha"));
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
