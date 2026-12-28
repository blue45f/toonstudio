import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { changedArea, openStageGoals,
  checkStageAssistantLayout, createStudioStageJourney, PREPARE, renderedStageSample, waitForStageAssistant,
} from "./helpers/studio-stage-journey";

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 두 인물 시선", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("대화 상대에게 고개를 돌리고 다시 적용해도 한 번에 취소·재실행한다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/dialogue-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const editor = await waitForStageAssistant(dialog, activate);
        const library = editor.getByTestId("webtoon-stage-library");
        await activate(library.getByTestId("webtoon-stage-add-last-bus"));
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });

        const pair = editor.getByRole("region", { name: "대화 배치" });
        const gaze = pair.getByRole("button", { name: "두 사람 시선 맞추기", exact: true });
        const ready = "자세는 유지하고 고개만 상대 얼굴 쪽으로 돌려요.";
        const unchanged = "이미 서로를 바라보고 있어요.";
        await expect(gaze).toBeEnabled({ timeout: PREPARE });
        await expect(gaze).toHaveAccessibleDescription(ready);
        await gaze.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("before.png") });
        await activate(gaze);
        await expect(gaze).toHaveAccessibleDescription("두 사람의 고개를 서로에게 돌렸어요.");
        await checkStageAssistantLayout(page, info, "looking");
        await page.screenshot({ path: info.outputPath("looking.png") });

        await activate(gaze);
        await expect(gaze).toHaveAccessibleDescription(unchanged);
        await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
        await expect(gaze).toHaveAccessibleDescription(ready);
        const redo = editor.getByRole("button", { name: "장면 다시 실행" });
        await expect(redo).toBeEnabled();
        await activate(redo);
        await activate(gaze);
        await expect(gaze).toHaveAccessibleDescription(unchanged);
        await checkStageAssistantLayout(page, info, "restored");
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("서윤과 모찌를 함께 배치해 무릎과 점프를 전환하고 두 손을 한 번에 되돌린다", async ({ page, baseURL }, info) => {
      test.setTimeout(420_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/height-pair-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const editor = await waitForStageAssistant(dialog, activate);
        await openStageGoals(editor, activate);
        await activate(editor.locator('[data-scene-goal="character"]'));
        const shelf = editor.getByTestId("scene-assistant-unified-stage-cast");
        const duo = shelf.getByRole("button", { name: "서윤 · 모찌 함께 놓기" });
        await duo.scrollIntoViewIfNeeded();
        await checkStageAssistantLayout(page, info, "pair-shelf");
        await page.screenshot({ path: info.outputPath("pair-shelf.png") });
        await activate(duo);
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
        const cast = picker.locator("option:enabled");
        await expect(cast).toHaveCount(2, { timeout: PREPARE });
        await expect(cast.filter({ hasText: "모찌" })).toHaveCount(1);
        const first = await cast.filter({ hasText: "서윤" }).getAttribute("value");
        if (!first) throw new Error("손을 맞댈 서윤을 찾지 못했습니다.");
        await picker.selectOption(first);
        const canvas = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const hands = editor.locator("[data-stage-high-five]");
        const match = hands.getByRole("button", { name: "하이파이브", exact: true });
        const jump = hands.getByRole("button", { name: "점프", exact: true });
        const kneel = hands.getByRole("button", { name: "무릎 낮추기" });
        await expect(match).toBeEnabled({ timeout: PREPARE });
        await expect(kneel).toHaveAttribute("aria-pressed", "true");
        await activate(match);
        await expect(hands.getByRole("status")).toHaveText("두 인물이 손바닥을 맞댔어요.");
        const low = await renderedStageSample(canvas, undefined, PREPARE);
        await checkStageAssistantLayout(page, info, "pair-kneel");
        await page.screenshot({ path: info.outputPath("pair-kneel.png") });
        await activate(jump);
        await expect(jump).toHaveAttribute("aria-pressed", "true");
        await expect(hands.getByRole("status")).toBeEmpty();
        await activate(match);
        await expect(hands.getByRole("status")).toHaveText("두 인물이 손바닥을 맞댔어요.");
        const high = await renderedStageSample(canvas, undefined, PREPARE);
        expect(changedArea(low, high)).toBeGreaterThan(0.01);
        await expect(jump).toHaveAttribute("aria-pressed", "true");
        await checkStageAssistantLayout(page, info, "pair-jump");
        await page.screenshot({ path: info.outputPath("pair-jump.png") });
        await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
        await expect(kneel).toHaveAttribute("aria-pressed", "true");
        await activate(editor.getByRole("button", { name: "장면 다시 실행" }));
        await expect(jump).toHaveAttribute("aria-pressed", "true");
        await expect(cast).toHaveCount(2);
        await renderedStageSample(canvas, undefined, PREPARE);
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
        if (!page.isClosed()) await page.screenshot({ path: info.outputPath("last-height.png") });
      }
    });

    test("하이파이브 중 새 배역의 손과 상대 손을 함께 맞추고 한 번에 되돌린다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/matched-palms-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const editor = await waitForStageAssistant(dialog, activate);
        await openStageGoals(editor, activate);
        await activate(editor.locator('[data-scene-goal="character"]'));
        await activate(editor.getByRole("button", { name: /2인 대화 투샷 바로 배치/u }));
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
        const items = picker.locator("option:enabled");
        await expect(items).toHaveCount(2, { timeout: PREPARE });
        const cast = items.filter({ hasText: "서연" });
        const first = await cast.getAttribute("value");
        if (!first) throw new Error("대화 배역이 장면에 없어요.");
        await picker.selectOption(first);
        const canvas = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const hands = editor.locator("[data-stage-high-five]");
        const match = hands.getByRole("button", { name: "하이파이브", exact: true });
        await expect(match).toBeEnabled({ timeout: PREPARE });
        await activate(hands.locator("summary"));
        for (const name of ["서연", "도윤"]) {
          const actor = hands.getByRole("group", { name: new RegExp(name, "u") });
          await expect(actor.getByRole("button", { name: "자동", exact: true })).toHaveAttribute("aria-pressed", "true");
        }
        await activate(match);
        await expect(hands.getByRole("status")).toHaveText("두 인물이 손바닥을 맞댔어요.");
        await renderedStageSample(canvas, undefined, PREPARE);
        await checkStageAssistantLayout(page, info, "paired-palms");
        await page.screenshot({ path: info.outputPath("paired-palms.png") });
        const change = editor.getByRole("button", { name: "배역 바꾸기", exact: true });
        await activate(change);
        await expect(editor.getByText(/하이파이브에 맞춰 두 사람/u)).toBeVisible({ timeout: PREPARE });
        const candidate = mobile ? "은하" : "시안";
        const search = editor.getByRole("searchbox", { name: "새 배역 검색" });
        await search.fill(candidate);
        await search.blur();
        const choose = editor.getByRole("toolbar", { name: "새 배역 후보" })
          .getByRole("button", { name: new RegExp("^배역 교체 " + candidate, "u") });
        await choose.scrollIntoViewIfNeeded();
        await checkStageAssistantLayout(page, info, "cast-while-touching");
        await page.screenshot({ path: info.outputPath("cast-while-touching.png") });
        const verify = async (name: string) => {
          await expect(picker.locator("option:checked")).toContainText(name, { timeout: PREPARE });
          await expect(picker).toHaveValue(first);
          await expect(items).toHaveCount(2);
          await expect(items.filter({ hasText: "도윤" })).toHaveCount(1);
          await expect(match).toBeEnabled({ timeout: PREPARE });
          await renderedStageSample(canvas, undefined, PREPARE);
        };
        await activate(choose);
        await verify(candidate);
        await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
        await verify("서연");
        await activate(editor.getByRole("button", { name: "장면 다시 실행" }));
        await verify(candidate);
        if (await change.getAttribute("aria-expanded") !== "true") await activate(change);
        await expect(editor.getByText(/하이파이브에 맞춰 두 사람/u)).toBeVisible();
        await activate(change);
        await activate(editor.getByRole("button", { name: "장면 전체 보기", exact: true }));
        await renderedStageSample(canvas, undefined, PREPARE);
        await checkStageAssistantLayout(page, info, "changed-pair");
        await page.screenshot({ path: info.outputPath("changed-pair.png") });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
        if (!page.isClosed()) await page.screenshot({ path: info.outputPath("last-pair.png") });
      }
    });

    test("말하는 사람을 개별로 고르고 대화 역할을 한 번에 되돌린다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/acting-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const editor = await waitForStageAssistant(dialog, activate);
        await openStageGoals(editor, activate);
        await activate(editor.locator('[data-scene-goal="character"]'));
        await activate(editor.getByRole("button", { name: /2인 대화 투샷 바로 배치/u }));
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const group = editor.getByRole("group", { name: "대화 연기", exact: true });
        const lead = group.getByRole("button", { name: "서연 말하기", exact: true });
        const other = group.getByRole("button", { name: "도윤 말하기", exact: true });
        const applied = "두 사람의 손짓과 시선을 맞췄어요.";
        const same = "이미 같은 대화 자세예요.";
        await expect(lead).toBeEnabled({ timeout: PREPARE });
        await lead.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("standing.png") });
        await activate(lead);
        await expect(lead).toHaveAccessibleDescription(applied);
        await checkStageAssistantLayout(page, info, "explaining");
        await page.screenshot({ path: info.outputPath("explaining.png") });
        await activate(other);
        await expect(other).toHaveAccessibleDescription(applied);
        await activate(other);
        await expect(other).toHaveAccessibleDescription(same);
        await page.screenshot({ path: info.outputPath("listening.png") });
        await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
        await activate(lead);
        await expect(lead).toHaveAccessibleDescription(same);
        await activate(editor.getByRole("button", { name: "장면 다시 실행" }));
        await activate(other);
        await expect(other).toHaveAccessibleDescription(same);
        await checkStageAssistantLayout(page, info, "dialogue");
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
