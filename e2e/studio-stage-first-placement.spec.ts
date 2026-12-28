import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";

import { expect, test, type Locator } from "@playwright/test";

import { checkStageAssistantLayout, createStudioStageJourney, openStageFilters, openStageGoals,
  PREPARE, renderedStageSample, waitForStageAssistant } from "./helpers/studio-stage-journey";

async function floorPosition(assistant: Locator, label: string) {
  await expect(assistant.locator("[data-stage-selected-object]")).toContainText(label, { timeout: PREPARE });
  const values = assistant.locator("[data-stage-selection-position]");
  await expect(values).toContainText(/가로 -?\d+ cm.*깊이 -?\d+ cm/u);
  const [x, z] = (await values.textContent())?.match(/-?\d+/gu)?.map(Number) ?? [];
  if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error("바닥 좌표를 확인할 수 없어요.");
  return { x, z };
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 빈 장면에서 인물과 가구 배치", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });

    for (const actorFirst of [true, false]) {
      const first = actorFirst ? "서윤" : "원목 서랍 책상";
      const second = actorFirst ? "원목 서랍 책상" : "서윤";
      test(first + " 먼저 놓고 " + second + " 추가 시 첫 위치, 전체 보기, 되돌리기를 보존한다", async ({ page, baseURL }, info) => {
        test.setTimeout(360_000);
        const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
        try {
          await prepare(page, "/studio/draft/cast-workspace-" + randomUUID() + "?workspace=draw");
          await openTool(page, "bg3d");
          const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          const assistant = await waitForStageAssistant(dialog, activate);
          const viewport = assistant.getByTestId("studio-bg3d-viewport");
          const canvas = viewport.locator("canvas:visible").first();
          const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
          const items = picker.locator("option:enabled");
          const addPerson = async () => {
            const library = assistant.getByTestId("webtoon-stage-library");
            await openStageFilters(library, activate);
            await activate(library.getByTestId("webtoon-stage-add-seoyun"));
          };
          const addDesk = async () => {
            await activate(assistant.getByRole("button", { name: "기본 소품", exact: true }));
            const search = assistant.getByRole("searchbox", { name: "소품 모델 검색" });
            await search.fill("원목 서랍 책상");
            await search.blur();
            const grid = assistant.getByTestId("scene-assistant-private-asset-grid");
            await activate(grid.getByRole("button", { name: /원목 서랍 책상/u }));
            const confirm = dialog.getByRole("button", { name: "이 위치에 배치", exact: true });
            await expect(confirm).toBeEnabled({ timeout: PREPARE });
            // 뷰포트 위를 마우스로 가로지르지 않고 최초 제안 위치 자체를 확정한다.
            if (mobile) await activate(confirm);
            else await confirm.press("Enter");
            await expect(confirm).toBeHidden({ timeout: PREPARE });
          };
          const reveal = async () => {
            if (mobile && await assistant.getAttribute("data-sheet-state") === "peek") {
              await activate(assistant.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
            }
          };
          await openStageGoals(assistant, activate);
          await activate(assistant.locator(actorFirst ? '[data-scene-goal="character"]' : '[data-scene-goal="props"]'));
          await (actorFirst ? addPerson() : addDesk());
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await reveal();
          await expect(items).toHaveCount(1, { timeout: PREPARE });
          const start = await floorPosition(assistant, first);
          await renderedStageSample(canvas, undefined, PREPARE);
          await checkStageAssistantLayout(page, info, "first-placement");
          await page.screenshot({ path: info.outputPath("first-placement.png") });
          await activate(assistant.getByRole("button", { name: actorFirst ? /^소품\s*가구/u : /^인물·포즈/u }));
          await (actorFirst ? addDesk() : addPerson());
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await reveal();
          await expect(items).toHaveCount(2, { timeout: PREPARE });
          const addition = await floorPosition(assistant, second);
          // 112.5×65.9cm 상판의 바닥 투영에서 발 중심까지의 여유를 잰다. 표시 좌표는 cm 단위다.
          const dx = Math.max(0, Math.abs(start.x - addition.x) - 56.25);
          const dz = Math.max(0, Math.abs(start.z - addition.z) - 32.95);
          expect(Math.hypot(dx, dz), "발이 서랍 책상과 겹쳐요.").toBeGreaterThan(12);
          const before = await picker.inputValue();
          expect(before).toBeTruthy();
          await activate(assistant.getByRole("button", { name: "장면 전체 보기", exact: true }));
          await renderedStageSample(canvas, undefined, PREPARE);
          await expect(picker).toHaveValue(before);
          expect(await floorPosition(assistant, second)).toEqual(addition);
          await checkStageAssistantLayout(page, info, "desk-and-cast");
          await page.screenshot({ path: info.outputPath("desk-and-cast.png") });
          await writeFile(info.outputPath("positions.json"), JSON.stringify({ first, start, second, addition }));
          const undo = assistant.getByRole("button", { name: "장면 실행 취소", exact: true });
          const redo = assistant.getByRole("button", { name: "장면 다시 실행", exact: true });
          // 전체 보기는 카메라 기록 한 건이다. 두 번째로 되돌릴 때만 나중에 놓은 항목이 빠진다.
          await activate(undo);
          await expect(redo).toBeEnabled();
          await expect(items).toHaveCount(2);
          await activate(undo);
          await expect(items).toHaveCount(1);
          await expect(items).toContainText(first);
          const original = await items.getAttribute("value");
          if (!original) throw new Error("처음 놓은 항목을 찾지 못했어요.");
          await picker.selectOption(original);
          expect(await floorPosition(assistant, first)).toEqual(start);
          await activate(redo);
          await expect(items).toHaveCount(2);
          await activate(redo);
          await expect(redo).toBeDisabled();
          await picker.selectOption(before);
          expect(await floorPosition(assistant, second)).toEqual(addition);
          assertClean();
        } finally {
          await writeFile(info.outputPath("diagnostics.json"), JSON.stringify(diagnostics, null, 2));
          if (!page.isClosed()) await page.screenshot({ path: info.outputPath("last-placement.png") });
        }
      });
    }
  });
}
