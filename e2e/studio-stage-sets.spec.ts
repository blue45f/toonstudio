import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";

import { selectBg3dUiTask } from "./helpers/studio-bg3d-editor-ui-journey.mjs";
import {
  changedArea, checkStageAssistantLayout, checkStudioToolLayout, createStudioStageJourney, frameSample, openStageFilters, PREPARE, renderedStageSample, waitForStageAssistant,
} from "./helpers/studio-stage-journey";

const sets = [
  { id: "palace-pets", name: "분수대의 작은 손님들", labels: ["고양이", "코기", "젤라토"] },
  { id: "modern-cafe-creator", name: "창가 카페에서 작업하기", labels: ["카페", "노트북", "아이스"], model: "coffeehouse" },
  { id: "rooftop-afterschool-breeze", name: "옥상 방과후 고백", labels: ["벤치", "랜턴", "자판기"], model: "rooftop" },
] as const;

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 장소와 소품 묶음", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });

    test("정밀 편집에서 배경 연출을 고르고 카페와 추천 소품을 함께 배치한다", async ({ page, baseURL }, info) => {
      test.setTimeout(240_000);
      const { prepare, openTool, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      await prepare(page, "/studio/draft/editable-set-" + randomUUID() + "?workspace=draw");
      await openTool(page, "bg3d");
      const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
      await openStudioBg3dProfessionalMode(dialog, PREPARE);
      const viewport = dialog.getByTestId("studio-bg3d-viewport");
      const fallback = viewport.getByRole("button", { name: "WebGL2로 계속", exact: true }).filter({ visible: true }).first();
      const canvas = viewport.locator("canvas:visible").first();
      await expect(fallback.or(canvas).first()).toBeVisible({ timeout: PREPARE });
      if (await fallback.isVisible()) {
        await page.screenshot({ path: info.outputPath("choose-engine.png") });
        await activate(fallback);
      }
      await expect(canvas).toBeVisible({ timeout: PREPARE });
      await selectBg3dUiTask(dialog, "templates");
      const toggle = dialog.getByTestId("bg3d-world-shaper-toggle");
      await expect(toggle).toBeEnabled({ timeout: PREPARE });
      if (await toggle.getAttribute("aria-expanded") !== "true") await activate(toggle);
      const picker = dialog.getByTestId("bg3d-world-shaper-section");
      const style = picker.getByTestId("bg3d-rea-competitor-select");
      const readout = picker.getByTestId("bg3d-rea-competitor-readout");
      const before = await readout.innerText();
      await style.selectOption({ index: await style.evaluate(select => (select as HTMLSelectElement).selectedIndex === 0 ? 1 : 0) });
      await expect(readout).not.toHaveText(before);
      await style.evaluate(select => select.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("set-style.png") });
      const scene = picker.getByTestId("bg3d-varco3d-diorama-select");
      await expect(scene.locator("option")).toHaveCount(22);
      await scene.selectOption("diorama_modern_cafe");
      const props = picker.getByRole("group", { name: "한국 웹툰 소품 선택" });
      await expect(props.getByRole("button")).toHaveCount(21);
      const table = props.getByTestId("bg3d-varco3d-prop-prop_cafe_table_set");
      await expect(table).toHaveAttribute("aria-pressed", "true");
      const card = picker.getByTestId("bg3d-varco3d-diorama-catalog-section");
      const preview = card.getByRole("group", { name: "배치 전 미리보기" });
      await expect(card.locator("canvas")).toHaveCount(0);
      await activate(card.getByRole("button", { name: "구조 미리보기" }));
      const drawing = preview.getByRole("img", { name: "배치 전 미리보기" });
      await expect(drawing).toBeVisible({ timeout: PREPARE });
      await drawing.evaluate(node => node.scrollIntoView({ block: "center" }));
      const diagonal = await frameSample(drawing);
      await page.screenshot({ path: info.outputPath("cafe-preview.png") });
      const angle = preview.getByRole("slider");
      await angle.press("Home");
      await expect(angle).toHaveValue("-180");
      await expect.poll(async () => changedArea(diagonal, await frameSample(drawing))).toBeGreaterThan(0.09);
      const opposite = await frameSample(drawing);
      const plan = preview.getByRole("button", { name: "평면 보기" });
      await activate(plan);
      await expect(plan).toHaveAttribute("aria-pressed", "true");
      await expect.poll(async () => changedArea(opposite, await frameSample(drawing))).toBeGreaterThan(0.09);
      await drawing.evaluate(node => node.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("cafe-plan.png") });
      await checkStudioToolLayout(page, info, "set-preview", '[data-testid="bg3d-varco3d-diorama-catalog-section"]');
      await activate(table);
      await expect(table).toHaveAttribute("aria-pressed", "false");
      await activate(card.getByRole("button", { name: "추천으로 되돌리기" }));
      await expect(table).toHaveAttribute("aria-pressed", "true");
      await activate(card.getByRole("button", { name: "미리보기 접기" }));
      await expect(card.locator("canvas")).toHaveCount(0);
      await table.scrollIntoViewIfNeeded();
      await card.evaluate(node => node.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("set-props.png") });
      await checkStudioToolLayout(page, info, "set-props", '[data-testid="bg3d-varco3d-diorama-catalog-section"]');
      const hit = await card.locator("select, button").evaluateAll(nodes =>
        nodes.map(node => Math.min(node.getBoundingClientRect().width, node.getBoundingClientRect().height)));
      expect(Math.min(...hit)).toBeGreaterThanOrEqual(44);
      expect(await card.evaluate(node => Math.max(0, node.scrollWidth - node.clientWidth, document.documentElement.scrollWidth - innerWidth))).toBe(0);
      const blank = await frameSample(canvas);
      await activate(picker.getByTestId("bg3d-varco3d-diorama-build-btn"));
      await expect(dialog.getByRole("status").filter({ hasText: "추가 완료" })).toBeVisible({ timeout: PREPARE });
      await renderedStageSample(canvas, blank, 45_000);
      await page.screenshot({ path: info.outputPath("placed-set.png") });
      assertClean();
    });

    test("정밀 편집을 거치지 않고 탐정 사무실에 인물을 추가한 뒤 배경만 남길 수 있다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/office-cast-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        const shelf = assistant.getByTestId("unified-stage-catalog");
        const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const objects = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
        const entries = objects.locator("option:enabled");
        const loaded = new Set<string>();
        page.on("request", request => {
          const path = new URL(request.url()).pathname;
          if (path.endsWith(".glb") && /detective|laptop|adventurer-goggles/u.test(path)) loaded.add(path);
        });
        const open = assistant.getByRole("button", { name: "공간과 소품", exact: true });
        await expect(open).toBeEnabled({ timeout: PREPARE });
        await page.screenshot({ path: info.outputPath("library.png") });
        await activate(open);
        const search = shelf.getByRole("searchbox", { name: "배경과 소품 검색" });
        const preview = assistant.locator(mobile ? "[data-stage-compact-preview]" : "[data-stage-scene-preview]");
        const firstTitle = await preview.locator("strong").innerText();
        await activate(assistant.getByRole("button", { name: "다음 장면 보기", exact: true }));
        await expect(preview.locator("strong")).not.toHaveText(firstTitle);
        // 제목이 먼저 바뀐다. 브라우저가 화면 폭에 맞는 picture 원본을 선택하고 표시한 뒤 검사한다.
        await expect.poll(() => preview.locator("picture img").evaluateAll(images =>
          images.length === 1 && images.every(img => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0)),
        { timeout: PREPARE }).toBe(true);
        await checkStageAssistantLayout(page, info, "choose-another");
        await page.screenshot({ path: info.outputPath("choose-another.png") });
        await activate(assistant.getByRole("button", { name: "이전 장면 보기", exact: true }));
        await expect(preview.locator("strong")).toHaveText(firstTitle);
        await search.fill("야간 수사");
        const card = shelf.getByTestId("unified-genre-bundle-noir-detective-nightshift");
        await expect(card).toBeVisible();
        await expect(card).toHaveAttribute("data-stage-previewing", "true");
        await expect(assistant.getByRole("button", { name: "다음 장면 보기", exact: true })).toHaveCount(0);
        expect(await card.evaluate(node => node.clientWidth / (node.parentElement?.clientWidth || Infinity))).toBeGreaterThan(0.85);
        await expect.poll(() => card.locator("img").evaluate(node => node instanceof HTMLImageElement && node.naturalWidth > 0)).toBe(true);
        await search.blur();
        const shot = assistant.locator(mobile ? "[data-stage-compact-preview] picture img" : "[data-stage-scene-preview] picture img");
        await expect(shot).toBeVisible();
        await expect(shot).toHaveJSProperty("naturalWidth", mobile ? 480 : 960, { timeout: PREPARE });
        expect(await shot.evaluate(node => new URL((node as HTMLImageElement).currentSrc).pathname))
          .toBe("/assets/3d/webtoon-scenes/" + (mobile ? "catalog/" : "previews/bundle-") + "noir-detective-nightshift.webp");
        await checkStageAssistantLayout(page, info, "office-choice");
        await page.screenshot({ path: info.outputPath("office-choice.png") });
        expect(loaded.size).toBe(0);
        await activate(assistant.getByRole("button", { name: /^이 장면으로 시작/u }));
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        await expect(entries).toHaveCount(3);
        const setNames = await entries.allTextContents();
        const noCast = await renderedStageSample(canvas);
        await activate(assistant.getByRole("button", { name: /^인물·포즈/u }));
        const library = assistant.getByTestId("webtoon-stage-library");
        await openStageFilters(library, activate);
        const action = library.getByRole("combobox", { name: "배치할 포즈", exact: true });
        await expect(action).toHaveValue("");
        await expect(action.locator("option")).toHaveCount(9);
        await action.selectOption("chair-seated");
        await expect(library.getByText(/의자는 따로 놓아 주세요/u)).toBeVisible();
        await action.selectOption("dramatic-point");
        const person = library.getByTestId("webtoon-stage-add-seoyun");
        await person.scrollIntoViewIfNeeded();
        const tile = person.locator('img[src$="/poses/seoyun.webp"]');
        await expect.poll(() => tile.evaluate((image: HTMLImageElement) =>
          [image.naturalWidth, image.naturalHeight, image.style.left])).toEqual([960, 162, "-700%"]);
        await checkStageAssistantLayout(page, info, "cast-pose-picker");
        await page.screenshot({ path: info.outputPath("cast-pose-picker.png") });
        // 데스크톱은 원래의 첫 등장 자세도 계속 확인한다.
        if (!mobile) await action.selectOption("");
        await activate(person);
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        await expect(entries).toHaveCount(4);
        await expect(assistant.locator("[data-stage-selected-object]")).toContainText("서윤");
        const placement = assistant.locator("[data-stage-placement-card]");
        const adjust = assistant.locator("[data-stage-transform-target]");
        const location = placement.locator("[data-stage-selection-position]");
        const floor = placement.getByRole("button", { name: "화면에서 발 위치 찍기", exact: true });
        const visibleSelection = async () => {
          await expect(floor).toBeEnabled({ timeout: PREPARE });
          await expect(floor).toBeInViewport({ ratio: 0.99 });
          await expect(objects).toBeInViewport({ ratio: 0.99 });
          await expect(placement.getByRole("button", { name: "선택 해제" })).toBeInViewport({ ratio: 0.99 });
          await expect(adjust).toContainText("서윤");
          await expect(location).toContainText(/가로 -?\d+ cm.*깊이 -?\d+ cm/u);
          expect(await placement.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        };
        await visibleSelection();
        if (mobile) {
          await page.setViewportSize({ width: 320, height });
          await visibleSelection();
          await checkStageAssistantLayout(page, info, "office-compact");
          await page.screenshot({ path: info.outputPath("office-compact.png") });
          await page.setViewportSize({ width, height });
          await visibleSelection();
        }
        const pointPose = assistant.getByTestId("unified-pose-preset-dramatic-point");
        await expect(pointPose).toHaveAttribute("aria-pressed", String(mobile), { timeout: PREPARE });
        const withCast = await renderedStageSample(canvas);
        expect(changedArea(noCast, withCast)).toBeGreaterThan(0.01);
        await checkStageAssistantLayout(page, info, "office-cast");
        await page.screenshot({ path: info.outputPath("office-cast.png") });
        await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
        await expect(entries).toHaveText(setNames);
        await activate(assistant.getByRole("button", { name: "장면 다시 실행" }));
        await expect(entries).toHaveCount(4);
        await test.step("탐정 책상을 10cm 옮기고 지운 노트북만 새 위치에 복원한 뒤 실행 취소한다", async () => {
          const fine = assistant.locator("details").filter({ has: page.locator("summary").filter({ hasText: "조금씩 이동" }) });
          const offset = fine.getByRole("group", { name: "가로", exact: true }).locator("strong");
          const readPosition = async () => {
            const summary = fine.locator("summary");
            await expect(summary).toBeVisible();
            if (!await fine.evaluate(node => node.hasAttribute("open"))) await activate(summary);
            await expect(offset).toHaveText(/^-?\d+ cm$/u);
            return Number.parseInt(await offset.innerText(), 10);
          };
          const laptop = entries.filter({ hasText: "노트북" });
          await expect(laptop).toHaveCount(1);
          const original = await laptop.getAttribute("value");
          if (!original) throw new Error("탐정 책상의 노트북이 없어요.");
          await objects.selectOption(original);
          await expect(assistant.locator("[data-stage-selected-object]")).toContainText("노트북");
          await expect(adjust).toContainText("노트북");
          const before = await readPosition();
          await expect(location).toContainText("가로 " + before + " cm");
          await activate(assistant.getByRole("button", { name: "삭제", exact: true }));
          await expect(entries).toHaveCount(3);
          await expect(laptop).toHaveCount(0);
          const remaining = await entries.allTextContents();
          const desk = await entries.filter({ hasText: "탐정 사무실" }).getAttribute("value");
          if (!desk) throw new Error("탐정 사무실 책상이 없어요.");
          await objects.selectOption(desk);
          await expect(assistant.locator("[data-stage-selected-object]")).toContainText("탐정 사무실");
          await expect(adjust).toContainText("탐정 사무실");
          const start = await readPosition();
          await activate(fine.getByRole("button", { name: "가로 -10 cm", exact: true }));
          await expect(offset).toHaveText((start - 10) + " cm");
          await expect(location).toContainText("가로 " + (start - 10) + " cm");
          await activate(assistant.getByRole("button", { name: /^소품\s*가구/u }));
          await activate(open);
          await search.fill("야간 수사");
          await expect(card).toContainText("1개만 추가");
          await activate(card);
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await expect(entries).toHaveCount(4);
          await expect(laptop).toHaveCount(1);
          const restored = await laptop.getAttribute("value");
          if (!restored) throw new Error("다시 놓은 노트북이 없어요.");
          expect(restored).not.toBe(original);
          await objects.selectOption(restored);
          await expect(assistant.locator("[data-stage-selected-object]")).toContainText("노트북");
          expect(await readPosition()).toBe(before - 10);
          await expect(adjust).toContainText("노트북");
          await expect(location).toContainText("가로 " + (before - 10) + " cm");
          await renderedStageSample(canvas);
          await checkStageAssistantLayout(page, info, "office-restored");
          await page.screenshot({ path: info.outputPath("office-restored.png") });
          await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
          await expect(entries).toHaveText(remaining);
          await expect(laptop).toHaveCount(0);
          await objects.selectOption(desk);
          expect(await readPosition()).toBe(start - 10);
        });
        await expect(assistant.getByTestId("studio-unified-stage-inspector")).toHaveCount(0);
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    for (const set of sets) test(set.name + " 묶음을 한 번에 배치하고 복원한다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/stage-set-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        await openStudioBg3dProfessionalMode(dialog, PREPARE);
        const inspector = dialog.getByTestId("studio-unified-stage-inspector");
        const shelf = inspector.getByTestId("unified-stage-catalog");
        if (!await shelf.isVisible()) await activate(inspector.getByTestId("unified-inspector-stage-build"));
        const search = shelf.getByRole("searchbox", { name: "배경과 소품 검색" });
        await search.fill(set.name);
        await expect(shelf).toHaveAttribute("data-profile", /^(desktop|mobile)$/u);
        const profile = await shelf.getAttribute("data-profile");
        if (mobile) expect(profile).toBe("mobile");
        const card = shelf.getByTestId("unified-genre-bundle-" + set.id);
        await card.scrollIntoViewIfNeeded();
        await expect(card).toBeInViewport();
        await expect(card.locator("img").first()).toHaveJSProperty("naturalWidth", 480, { timeout: PREPARE });
        await page.screenshot({ path: info.outputPath("set-choice.png") });
        const dimensions = await card.evaluate(button => {
          const rect = button.getBoundingClientRect();
          return { width: rect.width, height: rect.height, overflow: document.documentElement.scrollWidth - innerWidth,
            clipped: button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1 };
        });
        expect(dimensions.width).toBeGreaterThanOrEqual(44);
        expect(dimensions.height).toBeGreaterThanOrEqual(44);
        expect(dimensions.overflow).toBeLessThanOrEqual(0);
        expect(dimensions.clipped).toBe(false);
        const files = new Set<string>();
        page.on("response", response => {
          const { pathname } = new URL(response.url());
          if (response.ok() && pathname.endsWith(".glb")) files.add(pathname);
        });
        await activate(card);
        const notice = inspector.getByTestId("unified-stage-inspector-notice");
        await expect(notice).toContainText("추가한 모델 4개", { timeout: PREPARE });
        await expect(card).toContainText("모두 배치됨");
        if ("model" in set) {
          expect([...files].filter(url => url.includes("/" + set.model + "-"))).toEqual([
            "/assets/3d/webtoon-scenes/" + set.model + "-" + profile + ".glb",
          ]);
        }
        await activate(card);
        await expect(notice).toContainText("이 묶음의 소재가 모두 있어요.");
        const include = shelf.getByText("묶음에 이미 있는 소재도 추가", { exact: true });
        await activate(include);
        await expect(card).not.toContainText("모두 배치됨");
        await activate(include);
        await expect(card).toContainText("모두 배치됨");
        await activate(dialog.getByRole("button", { name: mobile ? "간편" : "장면 도우미", exact: true }));
        await waitForStageAssistant(dialog, activate);
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const options = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" }).locator("option:enabled");
        await expect(options).toHaveCount(4);
        const entries = await options.allTextContents();
        for (const label of set.labels) expect(entries.some(name => name.includes(label)), entries.join(" · ")).toBe(true);
        await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
        await expect(assistant).not.toHaveAttribute("data-assistant-has-scene", "true");
        await activate(assistant.getByRole("button", { name: "장면 다시 실행" }));
        await expect(options).toHaveText(entries, { timeout: PREPARE });
        await renderedStageSample(assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first());
        const fullName = assistant.locator("[data-stage-selected-object]");
        await expect(fullName).toHaveText(await options.evaluateAll(nodes =>
          nodes.find(item => item instanceof HTMLOptionElement && item.selected)?.textContent ?? ""));
        expect(await fullName.evaluate(label => label.scrollWidth - label.clientWidth)).toBeLessThanOrEqual(1);
        await checkStageAssistantLayout(page, info, "set-restored");
        await page.screenshot({ path: info.outputPath("set-restored.png") });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
