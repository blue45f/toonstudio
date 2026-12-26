import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  checkStageAssistantLayout, createStudioStageJourney, PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 가구와 소품", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });

    test("포차 탁자와 랜턴을 함께 움직인 뒤 접지해도 상판 높이와 거리를 유지한다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/pocha-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        const shelf = assistant.getByTestId("unified-stage-catalog");
        await activate(assistant.getByRole("button", { name: "공간과 소품", exact: true }));
        const search = shelf.getByRole("searchbox", { name: "배경과 소품 검색" });
        await search.fill("포장마차 골목");
        const card = shelf.getByTestId("unified-genre-bundle-korean-pocha-night");
        await expect(card).toHaveAttribute("data-stage-previewing", "true");
        await search.blur();
        await activate(assistant.getByRole("button", { name: /^이 장면으로 시작/u }));
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
        const options = picker.locator("option:enabled");
        await expect(options).toHaveCount(4, { timeout: PREPARE });
        const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        await renderedStageSample(canvas);
        const table = await options.filter({ hasText: "원형 테이블" }).getAttribute("value");
        const lantern = await options.filter({ hasText: "랜턴" }).getAttribute("value");
        if (!table || !lantern) throw new Error("포장마차의 테이블과 랜턴을 모두 확인해야 해요.");
        const selected = assistant.locator("[data-stage-selected-object]");
        const fine = assistant.locator("details").filter({ has: page.locator("summary").filter({ hasText: "조금씩 이동" }) });
        const openFine = async () => {
          await expect(fine).toBeVisible();
          if (!await fine.evaluate(node => node.hasAttribute("open"))) await activate(fine.locator("summary"));
        };
        const read = async (id: string, name: string) => {
          await picker.selectOption(id);
          await expect(picker).toHaveValue(id);
          await openFine();
          return Number.parseInt(await fine.getByRole("group", { name, exact: true }).locator("strong").innerText(), 10);
        };
        const together = async () => {
          await picker.selectOption(table);
          await expect(selected).toContainText("원형 테이블");
          const join = assistant.getByRole("button", { name: "상판 소품 함께 선택" });
          await expect(join).toBeEnabled({ timeout: PREPARE });
          await join.scrollIntoViewIfNeeded();
          await checkStageAssistantLayout(page, info, "tabletop");
          await page.screenshot({ path: info.outputPath("tabletop.png") });
          await activate(join);
          await expect(selected).toHaveText("2개 선택");
          await openFine();
        };
        const start = new Map<string, number>();
        for (const id of [lantern, table]) start.set(id, await read(id, "가로"));
        await together();
        await activate(fine.getByRole("button", { name: "가로 -10 cm", exact: true }));
        const undo = assistant.getByRole("button", { name: "장면 실행 취소" });
        const redo = assistant.getByRole("button", { name: "장면 다시 실행" });
        for (const step of ["이동", "취소", "다시 실행"]) {
          if (step !== "이동") await activate(step === "취소" ? undo : redo);
          for (const [id, original] of start) expect(await read(id, "가로")).toBe(original - (step === "취소" ? 0 : 10));
        }
        const yaw = await read(table, "회전");
        await together();
        await activate(fine.getByRole("button", { name: "회전 +15°", exact: true }));
        await expect(selected).toHaveText("2개 선택");
        const ground = assistant.getByRole("button", { name: "바닥에 놓기", exact: true });
        await activate(ground);
        await renderedStageSample(canvas);
        await checkStageAssistantLayout(page, info, "placed");
        await page.screenshot({ path: info.outputPath("placed.png") });
        expect(await read(table, "회전")).toBe(yaw + 15);
        const next = assistant.locator(".scene-assistant__primary");
        for (const step of ["frame", "finish"]) {
          await activate(next);
          await expect(assistant).toHaveAttribute("data-step", step);
          await expect(next).toBeEnabled({ timeout: PREPARE });
        }
        await activate(next);
        await waitForStageInsertion(dialog, assistant, info);
        const { scene } = await readStage(page, info, "table-scene");
        expect(scene.nodes).toHaveLength(4);
        const desk = scene.nodes.find(node => node.id === table);
        const lamp = scene.nodes.find(node => node.id === lantern);
        if (!desk || !lamp) throw new Error("원고에 테이블과 랜턴이 남지 않았어요.");
        expect(Boolean(desk.parentId || lamp.parentId)).toBe(false);
        const [x, y, z] = desk.transform.position;
        const [lx, ly, lz] = lamp.transform.position;
        expect(ly - y).toBeCloseTo(0.72, 3);
        expect(Math.hypot(lx - x, lz - z)).toBeCloseTo(Math.hypot(0.001, 0.053), 3);
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
