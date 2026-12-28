import { createHash, randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { verifyStageArtwork, withRestoredStageArchive } from "./helpers/studio-stage-artwork";
import { openStageFilters, changedArea, checkStageAssistantLayout, createStudioStageJourney, frameSample, PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion } from "./helpers/studio-stage-journey";
import { readStage, type WebtoonScene } from "./helpers/studio-webtoon-scene";

async function dialogueShots(
  assistant: Locator, info: TestInfo, activate: (target: Locator) => Promise<void>,
) {
  const page = assistant.page();
  const group = assistant.getByTestId("stage-dialogue-shots");
  const buttons = group.getByRole("button", { name: /담기$/u });
  await expect(group.getByRole("button", { name: "대화 3컷 저장" })).toBeEnabled();
  await expect(buttons).toHaveCount(5);
  await expect(group.getByRole("button", { name: /얼굴과 손 담기$/u })).toHaveCount(2);
  await group.scrollIntoViewIfNeeded();
  await checkStageAssistantLayout(page, info, "dialogue");
  const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
  if (page.viewportSize()?.width === 375) {
    const bar = assistant.getByRole("group", { name: "장면 편집 기록" });
    const rect = await bar.boundingBox();
    const image = await canvas.boundingBox();
    if (!rect || !image) throw new Error("조작 막대와 카메라 영역을 모두 확인할 수 있어야 합니다.");
    expect(rect.y + rect.height).toBeLessThanOrEqual(image.y);
  }
  const original = await frameSample(canvas);
  const shots: number[][] = [];
  for (const [index, name] of ["left", "both", "right", "gesture-left", "gesture-right"].entries()) {
    await activate(buttons.nth(index));
    await expect(group.getByRole("status")).toHaveCount(0);
    const before = shots.at(-1) ?? original;
    await expect.poll(async () => changedArea(before, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.12);
    shots.push(await frameSample(canvas));
    await page.screenshot({ path: info.outputPath("shot-" + name + ".png") });
  }
  expect(changedArea(shots[0], shots[2])).toBeGreaterThan(0.12);
  expect(changedArea(shots[3], shots[4])).toBeGreaterThan(0.12);
  for (const previous of [original, ...shots.slice(0, -1)].reverse()) {
    await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
    await expect.poll(async () => changedArea(previous, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
  }
}

async function replaceSet(
  editor: Locator, saved: Awaited<ReturnType<typeof readStage>>, info: TestInfo, activate: (target: Locator) => Promise<void>,
  mode: "station" | "setting",
) {
  const page = editor.page();
  const select = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
  const station = saved.scene.nodes.find(node => node.name.startsWith("노을 정류장"));
  if (!station) throw new Error("교체할 정류장을 찾지 못했습니다.");
  const vending = saved.scene.nodes.find(node => node.name.startsWith("달빛 자판기"));
  if (!vending) throw new Error("장면에서 자판기를 찾지 못했습니다.");
  const grouped = mode === "setting";
  const label = grouped ? "setting-replaced" : "replaced";
  await select.selectOption(station.id);
  await expect(select).toHaveValue(station.id);
  await activate(editor.getByRole("button", { name: "이전", exact: true }));
  const library = editor.getByTestId("webtoon-stage-library");
  const card = library.getByTestId("webtoon-stage-add-coffee-break");
  if (grouped) {
    await activate(library.getByRole("button", { name: "배경만", exact: true }));
    await activate(library.getByRole("button", { name: "장소 교체", exact: true }));
    await expect(library.getByRole("checkbox")).toHaveCount(2);
    await expect(card).toBeDisabled();
    for (const model of [station, vending]) {
      const choice = library.getByRole("checkbox", { name: new RegExp(model.name) });
      await activate(choice);
      await expect(choice).toBeChecked();
    }
    await expect(library.getByRole("status")).toContainText("교체할 물체 2개");
    await expect(card).toHaveAttribute("aria-label", /2개 교체/u);
    await checkStageAssistantLayout(page, info, "setting-choices");
    await page.screenshot({ path: info.outputPath("setting-choices.png") });
  } else {
    const replace = library.getByRole("button", { name: "선택 교체" });
    await expect(replace).toHaveAttribute("aria-pressed", "false");
    await activate(replace);
    await expect(library.getByRole("status")).toContainText(station.name);
    await expect(card).toHaveAttribute("aria-label", /정류장.+교체/u);
  }
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("choose-" + label + ".png") });
  await activate(card);
  await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
  const primary = editor.locator(".scene-assistant__primary");
  await expect(primary).toBeEnabled({ timeout: PREPARE });
  const coffee = select.locator("option").filter({ hasText: "창가의 카페" });
  const old = select.locator("option").filter({ hasText: station.name });
  const machine = select.locator("option").filter({ hasText: vending.name });
  await expect(coffee).toHaveCount(1);
  await expect(old).toHaveCount(0);
  await expect(machine).toHaveCount(grouped ? 0 : 1);
  await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
  await expect(old).toHaveCount(1);
  await expect(machine).toHaveCount(1);
  await expect(coffee).toHaveCount(0);
  await activate(editor.getByRole("button", { name: "장면 다시 실행" }));
  await expect(old).toHaveCount(0);
  await expect(coffee).toHaveCount(1);
  await expect(primary).toBeEnabled({ timeout: PREPARE });
  await expect(machine).toHaveCount(grouped ? 0 : 1);
  await checkStageAssistantLayout(page, info, label);
  await page.screenshot({ path: info.outputPath(label + ".png") });
  for (const step of ["frame", "finish"]) {
    await activate(primary);
    await expect(editor).toHaveAttribute("data-step", step);
    await expect(primary).toBeEnabled({ timeout: PREPARE });
  }
  await activate(primary);
  await expect(editor).toBeHidden({ timeout: PREPARE });
  const updated = await readStage(page, info, label);
  expect(updated.layerId).toBe(saved.layerId);
  const replaced = new Set(grouped ? [station.id, vending.id] : [station.id]);
  expect(updated.scene.nodes).toHaveLength(saved.scene.nodes.length - replaced.size + 1);
  if (grouped) expect(updated.scene.nodes.find(node => node.id === vending.id)).toBeUndefined();
  expect(updated.scene.nodes.find(node => node.id === station.id)).toBeUndefined();
  expect(updated.scene.nodes.map(node => node.name)).toContainEqual(expect.stringContaining("창가의 카페"));
  for (const retained of saved.scene.nodes.filter(node => !replaced.has(node.id))) {
    expect(updated.scene.nodes.find(node => node.id === retained.id)).toEqual(retained);
  }
  expect(updated.scene.shots).toEqual(saved.scene.shots);
  expect(updated.scene.background).toEqual(saved.scene.background);
  expect(updated.scene.lighting).toEqual(saved.scene.lighting);
  expect(updated.scene.camera.fovDegrees).toBeCloseTo(saved.scene.camera.fovDegrees, 4);
  saved.scene.camera.target.forEach((coord, index) => expect(updated.scene.camera.target[index]).toBeCloseTo(coord, 4));
  await page.screenshot({ path: info.outputPath("manuscript-" + label + ".png") });
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 웹툰 장면", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("카페와 교실을 왕복하며 두 배우와 직접 놓은 소품·내 GLB를 보존하고 원고를 다시 연다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(900_000);
      const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const open = async (current: Page) => {
        await openTool(current, "bg3d");
        const dialog = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        return { dialog, editor: await waitForStageAssistant(dialog, activate) };
      };
      const picker = (editor: Locator) => editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
      const objects = async (editor: Locator, count: number) => {
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        await expect(editor.locator(".scene-assistant__primary")).toBeEnabled({ timeout: PREPARE });
        const select = picker(editor);
        await expect(select).toBeEnabled({ timeout: PREPARE });
        const options = select.locator("option:enabled");
        await expect(options).toHaveCount(count, { timeout: PREPARE });
        const rows = await options.evaluateAll(items => items.map(item => {
          if (!(item instanceof HTMLOptionElement) || !item.value) throw new Error("장면 물체에 식별자가 없습니다.");
          return { id: item.value, name: item.text };
        }));
        expect(new Set(rows.map(row => row.id)).size).toBe(count);
        return rows.sort((a, b) => a.id.localeCompare(b.id));
      };
      let current = page;
      try {
        await prepare(page, "/studio/draft/venue-" + randomUUID() + "?workspace=draw");
        const manuscriptUrl = page.url();
        const { dialog, editor } = await open(page);
        const library = editor.getByTestId("webtoon-stage-library");
        const search = library.getByRole("searchbox", { name: "장면 검색" });
        const coffee = library.getByTestId("webtoon-stage-add-coffee-break");
        const props = editor.getByRole("button", { name: /^소품.*가구·물건 선택/u });
        const switchPlace = editor.getByRole("button", { name: /배경 바꾸기/u });
        const canvas = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const checkHistory = async (before: Awaited<ReturnType<typeof objects>>, after: typeof before) => {
          await activate(editor.getByRole("button", { name: "장면 실행 취소", exact: true }));
          expect(await objects(editor, before.length)).toEqual(before);
          await activate(editor.getByRole("button", { name: "장면 다시 실행", exact: true }));
          expect(await objects(editor, after.length)).toEqual(after);
        };

        const cafe = await test.step("은하와 태오가 있는 카페에 공방 창가 소품과 기기의 책상을 따로 놓는다", async () => {
          await openStageFilters(library, activate);
          await activate(library.getByRole("button", { name: "인물과 함께", exact: true }));
          await search.fill("오후의 커피");
          await activate(coffee);
          const cast = await objects(editor, 3);
          for (const name of ["창가의 카페", "은하", "태오"]) expect(cast.filter(row => row.name.includes(name))).toHaveLength(1);
          await activate(props);
          await library.getByRole("searchbox", { name: "건물과 소품 검색" }).fill("도예 공방 창가");
          const windowProp = library.getByTestId("webtoon-stage-add-ceramic-workshop");
          await expect(windowProp).toHaveAccessibleName(/^도예 공방 창가 추가/u);
          await activate(windowProp);
          const furnished = await objects(editor, 4);
          expect(furnished).toEqual(expect.arrayContaining(cast));
          expect(furnished.some(row => row.name.includes("도예 공방 창가"))).toBe(true);
          await activate(props);
          await activate(editor.getByRole("button", { name: "내 GLB", exact: true }));
          await editor.getByLabel("이 기기의 GLB 파일").setInputFiles("apps/web/public/assets/3d/toonstudio-props/reviewed-v1/study-desk-mobile.glb");
          const placement = editor.getByRole("group", { name: "무대에 놓을 크기" });
          await activate(placement.getByRole("button", { name: "소품", exact: true }));
          await expect(placement.getByRole("spinbutton")).toHaveValue("75");
          await activate(placement.getByRole("button", { name: "이 컷의 무대에 놓기" }));
          const all = await objects(editor, 5);
          expect(all).toEqual(expect.arrayContaining(furnished));
          const desk = all.find(row => !furnished.some(item => item.id === row.id));
          if (!desk) throw new Error("내 GLB로 추가한 책상이 없습니다.");
          return { all, desk, kept: all.filter(row => !row.name.includes("창가의 카페")) };
        });
        const original = await renderedStageSample(canvas, undefined, PREPARE);
        const classroom = await test.step("교실로 교체하고 취소·다시 실행 한 번씩으로 카페와 교실을 복원한다", async () => {
          await activate(switchPlace);
          const room = editor.getByRole("region", { name: "장면 프리셋" }).getByRole("button", { name: /창가 교실/u });
          await room.scrollIntoViewIfNeeded();
          await expect(room).toBeInViewport({ ratio: 0.98 });
          const clipped = await editor.locator(".scene-assistant__scene-card").evaluateAll(cards =>
            cards.filter(card => {
              const box = card.getBoundingClientRect();
              return Array.from(card.querySelectorAll("strong, small, .scene-assistant__badge")).some(label => {
                const rect = label.getBoundingClientRect();
                return rect.width === 0 || rect.height === 0 || rect.top < box.top || rect.bottom > box.bottom
                  || rect.left < box.left || rect.right > box.right;
              });
            }).map(card => card.textContent));
          expect(clipped).toEqual([]);
          await page.screenshot({ path: info.outputPath("classroom-choice.png") });
          await checkStageAssistantLayout(page, info, "classroom-choice");
          const [question] = await Promise.all([
            page.waitForEvent("dialog", { timeout: PREPARE }).then(async prompt => {
              const result = { type: prompt.type(), message: prompt.message() };
              await prompt.accept();
              return result;
            }),
            activate(room),
          ]);
          expect(question).toEqual({ type: "confirm", message: expect.stringMatching(/교실.*인물과 소품은 유지/u) });
          const all = await objects(editor, cafe.kept.length + 111);
          expect(all).toEqual(expect.arrayContaining(cafe.kept));
          expect(all.some(row => row.name.includes("창가의 카페"))).toBe(false);
          const frame = await renderedStageSample(canvas, original, PREPARE);
          await page.screenshot({ path: info.outputPath("classroom.png") });
          await checkHistory(cafe.all, all);
          return { all, frame };
        });

        const updated = await test.step("교실에서 배경만 카페로 되돌리고 교실 도형 111개를 한 번에 취소·복원한다", async () => {
          await activate(switchPlace);
          await expect(search).toBeVisible();
          await expect(library.getByRole("button", { name: "배경만", exact: true })).toHaveAttribute("aria-pressed", "true");
          await search.fill("오후의 커피");
          await expect(coffee).toHaveAccessibleName("현재 배경 교체 · 오후의 커피 · 창가의 카페");
          await coffee.scrollIntoViewIfNeeded();
          await checkStageAssistantLayout(page, info, "cafe-replacement");
          await activate(coffee);
          const all = await objects(editor, cafe.all.length);
          expect(all.filter(row => !row.name.includes("창가의 카페"))).toEqual(cafe.kept);
          await renderedStageSample(canvas, classroom.frame, PREPARE);
          await page.screenshot({ path: info.outputPath("cafe-return.png") });
          await checkHistory(classroom.all, all);
          return all;
        });

        await test.step("원고를 저장하고 새 탭에서 같은 두 배우와 소품, 카페만 남았는지 확인한다", async () => {
          const next = editor.locator(".scene-assistant__primary");
          for (const step of ["frame", "finish"]) {
            await activate(next);
            await expect(editor).toHaveAttribute("data-step", step);
            await expect(next).toBeEnabled({ timeout: PREPARE });
          }
          await activate(next);
          await waitForStageInsertion(dialog, editor, info);
          await saveDraft(page);
          const saved = await readStage(page, info, "cafe-saved");
          expect(saved.scene.nodes.map(node => node.id).sort()).toEqual(updated.map(row => row.id).sort());
          expect(saved.scene.nodes.every(node => node.kind === "model")).toBe(true);
          for (const name of ["은하", "태오"]) {
            const actor = saved.scene.nodes.find(node => node.name.includes(name));
            expect(actor?.pose?.enabled, name).toBe(true);
            expect(actor?.pose?.joints.length, name).toBeGreaterThan(6);
          }
          expect(saved.scene.attachments).toHaveLength(5);
          const desk = saved.scene.nodes.find(node => node.id === cafe.desk.id);
          expect(saved.scene.attachments.find(file => file.id === desk?.attachmentId)?.rights)
            .toMatchObject({ status: "unknown", commercialUse: false });
          await page.close();
          current = await context.newPage();
          await prepare(current, manuscriptUrl);
          await waitForStudioPageRestored(current, saved.sheet);
          await selectStudioLayerThroughNavigator(current, saved.layerId);
          const sheet = current.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          const restored = await readStage(current, info, "cafe-reopened");
          expect(restored.layerId).toBe(saved.layerId);
          expect(restored.scene).toEqual(saved.scene);
          const { editor: reopened } = await open(current);
          expect(await objects(reopened, updated.length)).toEqual(updated);
        });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
        if (!current.isClosed()) await current.close();
      }
    });

    for (const blocked of [false, true]) {
      test(blocked ? "높은 발판이 사라지면 원래 장면과 선택을 남긴다" : "카페에서 제과점으로 인물에 맞춰 장소만 바꾸고 취소와 재실행을 검증한다",
        async ({ page, baseURL }, info) => {
          test.setTimeout(240_000);
          const { prepare, openTool, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
          await prepare(page, "/studio/draft/stage-setting-" + randomUUID() + "?workspace=draw");
          await openTool(page, "bg3d");
          const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          const assistant = await waitForStageAssistant(dialog, activate);
          const library = assistant.getByTestId("webtoon-stage-library");
          const primary = assistant.locator(".scene-assistant__primary");
          const pick = async (name: string, id: string) => {
            await library.getByRole("searchbox").fill(name);
            const card = library.getByTestId("webtoon-stage-add-" + id);
            await expect(card).toBeEnabled();
            await card.scrollIntoViewIfNeeded();
            await activate(card);
          };
          await openStageFilters(library, activate);
          await activate(library.getByRole("button", { name: "인물과 함께", exact: true }));
          await pick(blocked ? "첫차가 오기 전" : "오후의 커피", blocked ? "before-sunrise" : "coffee-break");
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await expect(primary).toBeEnabled({ timeout: PREPARE });
          const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
          const options = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" }).locator("option:enabled");
          await expect(options).toHaveCount(3);
          const subjects = await options.allTextContents();
          const original = await renderedStageSample(canvas);
          await activate(assistant.getByRole("button", { name: "이전", exact: true }));
          await activate(library.getByRole("button", { name: "배경만", exact: true }));
          await activate(library.getByRole("button", { name: "장소 교체", exact: true }));
          const target = library.getByRole("checkbox");
          await expect(target).toHaveCount(1);
          await activate(target);
          await expect(target).toBeChecked();
          const fit = library.getByRole("button", { name: "인물에 배경 맞춤" });
          await activate(fit);
          await expect(fit).toHaveAttribute("aria-pressed", "true");
          await checkStageAssistantLayout(page, info, "fit");
          await pick("제과점 앞에서", "bakery");
          if (blocked) {
            await expect(assistant.getByText(/인물의 발이나 얼굴을 가릴 수 있어/u).first()).toBeVisible({ timeout: PREPARE });
            await expect(assistant).toHaveAttribute("data-step", "choose");
            await expect(target).toBeChecked();
            await checkStageAssistantLayout(page, info, "protected");
            await activate(library.getByRole("button", { name: "장소 교체 취소" }));
            await activate(assistant.getByRole("button", { name: "2. 배치·포즈", exact: true }));
            expect(await options.allTextContents()).toEqual(subjects);
            await expect.poll(async () => changedArea(original, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
          } else {
            await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
            await expect(primary).toBeEnabled({ timeout: PREPARE });
            const replaced = await renderedStageSample(canvas, original);
            const after = await options.allTextContents();
            expect(after).toHaveLength(3);
            expect(after.filter(name => subjects.includes(name))).toHaveLength(2);
            await expect(options.filter({ hasText: "제과점" })).toHaveCount(1);
            await checkStageAssistantLayout(page, info, "replaced");
            await activate(assistant.getByRole("button", { name: "장면 실행 취소", exact: true }));
            await expect.poll(async () => changedArea(original, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
            expect(await options.allTextContents()).toEqual(subjects);
            await activate(assistant.getByRole("button", { name: "장면 다시 실행", exact: true }));
            await expect.poll(async () => changedArea(replaced, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.06);
            expect(await options.allTextContents()).toEqual(after);
          }
          assertClean();
        });
    }

    test("인물과 배경을 한 번에 되돌리고 같은 구도와 포즈로 원고를 다시 연다", async ({ page, context, browser, baseURL }, info) => {
      test.setTimeout(mobile ? 540_000 : 720_000);
      const { prepare, diagnostics, openTool, saveDraft, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      const open = async (current: Page) => {
        await openTool(current, "bg3d");
        const dialog = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        return waitForStageAssistant(dialog, activate);
      };
      try {
        await prepare(page, "/studio/draft/webtoon-stage-" + randomUUID() + "?workspace=draw");
        const manuscriptUrl = page.url();
        const models = ["station", "mint", ...(mobile ? ["hajun", "eunha"] : ["seoyun", "dojin"])];
        const requests: string[] = [];
        page.on("request", request => {
          const path = new URL(request.url()).pathname;
          if (path.startsWith("/assets/3d/webtoon-scenes/") && path.endsWith(".glb")) requests.push(path);
        });
        const assistant = await open(page);
        const hashes = await test.step("선택 전에는 모델을 받지 않고 고른 장면의 네 파일만 내려받기", async () => {
          await expect(assistant).toHaveAttribute("data-step", "choose");
          const library = assistant.getByTestId("webtoon-stage-library");
          await expect(library).toHaveAttribute("data-profile", /^(desktop|mobile)$/u);
          const profile = await library.getAttribute("data-profile");
          if (mobile) expect(profile).toBe("mobile");
          const preview = assistant.locator("[data-stage-scene-preview]");
          if (mobile) await activate(assistant.getByRole("button", { name: "장면 크게 보기" }));
          await expect(preview).toBeVisible();
          await activate(preview.getByRole("button", { name: "다음 장면 보기" }));
          const image = preview.getByRole("img", { name: "유리 온실의 비밀" });
          await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
          for (const action of await preview.getByRole("button").all()) {
            await expect(action).toBeInViewport({ ratio: 1 });
            expect(await action.evaluate(element => {
              const rect = element.getBoundingClientRect();
              return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
            })).toBe(true);
          }
          await page.screenshot({ path: info.outputPath("preview.png") });
          await checkStageAssistantLayout(page, info, "preview");
          await activate(preview.getByRole("button", { name: "이전 장면 보기" }));
          await expect(preview.getByRole("img", { name: "막차를 기다리며" })).toBeVisible();
          await activate(preview.getByRole("button", { name: "빈 무대 보기" }));
          await expect(preview).toBeHidden();
          await activate(assistant.getByRole("button", { name: "미리보기 열기", exact: true }));
          await expect(preview).toBeVisible();
          if (mobile) {
            await activate(assistant.getByRole("button", { name: "도구 패널 펼치기" }));
            await activate(assistant.getByRole("button", { name: "도구 패널 펼치기" }));
            await expect(preview).toBeHidden();
          }
          await openStageFilters(library, activate);
          const cast = library.getByRole("button", { name: "출연 인물 바꾸기" });
          await activate(cast);
          const left = library.getByRole("combobox", { name: "왼쪽 인물" });
          const right = library.getByRole("combobox", { name: "오른쪽 인물" });
          await left.selectOption("eunha");
          await right.selectOption("hajun");
          await expect(left).toHaveValue("eunha");
          await expect(right).toHaveValue("hajun");
          await activate(library.getByRole("button", { name: "자리 바꾸기" }));
          await expect(left).toHaveValue("hajun");
          await expect(right).toHaveValue("eunha");
          const illustration = mobile ? assistant.locator("[data-stage-compact-preview]") : preview;
          const layers = illustration.locator("[data-stage-cast-layer]");
          await expect(layers).toHaveCount(2);
          await expect(layers.nth(0)).toHaveAttribute("src", /last-bus-left-hajun\.webp$/u);
          await expect(layers.nth(1)).toHaveAttribute("src", /last-bus-right-eunha\.webp$/u);
          await layers.evaluateAll(images => Promise.all(images.map(img => (img as HTMLImageElement).decode())));
          await page.screenshot({ path: info.outputPath("cast.png") });
          await checkStageAssistantLayout(page, info, "cast");
          await activate(library.getByRole("button", { name: "추천으로 복원" }));
          await expect(left).toHaveValue("");
          await expect(right).toHaveValue("");
          await expect(layers).toHaveCount(0);
          if (mobile) {
            await left.selectOption("hajun");
            await right.selectOption("eunha");
            await expect(layers).toHaveCount(2);
          }
          await activate(cast);
          await expect(cast).toHaveAttribute("aria-expanded", "false");
          const files = models.map(name => "/assets/3d/webtoon-scenes/" + name + "-" + profile + ".glb");
          const add = library.getByTestId("webtoon-stage-add-last-bus");
          await add.scrollIntoViewIfNeeded();
          await expect(add).toBeInViewport({ ratio: 0.9, timeout: 10_000 });
          await expect(add.locator("img")).toHaveCount(mobile ? 3 : 1);
          await add.locator("img").evaluateAll(images => Promise.all(images.map(img => (img as HTMLImageElement).decode())));
          await page.screenshot({ path: info.outputPath("choose.png") });
          await checkStageAssistantLayout(page, info, "choose");
          expect(requests).toEqual([]);
          const waiting = Promise.all(files.map(path =>
            page.waitForResponse(response => new URL(response.url()).pathname === path, { timeout: PREPARE }),
          ));
          const [responses] = await Promise.all([waiting, activate(add)]);
          const digests = await Promise.all(responses.map(async response => {
            expect(response.ok()).toBe(true);
            return "sha256:" + createHash("sha256").update(await response.body()).digest("hex");
          }));
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          expect([...requests].sort()).toEqual([...files].sort());
          return digests;
        });
        const hasScene = "data-assistant-has-scene";
        const primary = assistant.locator(".scene-assistant__primary");
        await test.step("인물 둘과 정류장, 자판기를 한 번에 취소한 뒤 복구", async () => {
          await expect(assistant).toHaveAttribute(hasScene, "true");
          await expect(primary).toBeEnabled({ timeout: PREPARE });
          await expect(assistant.locator('[data-bg3d-placement-tools-hidden="true"]')).toHaveCount(0);
          await renderedStageSample(assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first());
          await page.screenshot({ path: info.outputPath("arrange.png") });
          await checkStageAssistantLayout(page, info, "arrange");
          await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
          await expect(assistant).not.toHaveAttribute(hasScene, "true");
          await activate(assistant.getByRole("button", { name: "장면 다시 실행" }));
          await expect(assistant).toHaveAttribute(hasScene, "true");
          await expect(primary).toBeEnabled({ timeout: PREPARE });
        });
        const captured = await test.step("배치와 구도를 유지한 채 원고에 넣고 실제 파일과 비교", async () => {
          for (const step of ["frame", "finish"]) {
            await activate(primary);
            await expect(assistant).toHaveAttribute("data-step", step);
            await expect(primary).toBeEnabled({ timeout: PREPARE });
            await expect(assistant.locator('[data-bg3d-placement-tools-hidden="true"]')).toBeVisible();
            if (step === "finish") await expect(assistant.getByTestId("bg3d-composition-overlay")).toHaveCount(0);
            if (step === "frame") {
              const lock = assistant.getByRole("button", { name: "구도 고정", exact: true });
              await activate(lock);
              await expect(lock).toHaveAttribute("aria-pressed", "true");
              await expect(assistant.locator('[data-bg3d-camera-frame-locked="true"]')).toBeVisible();
              await test.step("구도를 고정한 채 대화와 몸짓 다섯 컷을 전환하고 한 컷씩 취소", async () => {
                await dialogueShots(assistant, info, activate);
              });
              const frames = assistant.getByTestId("stage-saved-framing");
              await activate(frames.getByRole("button", { name: "현재 구도 저장" }));
              const recall = frames.getByRole("button", { name: /구도 불러오기/u });
              await expect(recall).toHaveCount(1);
              const preview = recall.locator('img[src^="blob:"]');
              await expect(preview).toBeVisible({ timeout: 15_000 });
              const size = await preview.evaluate(async (image: HTMLImageElement) => {
                await image.decode();
                const sample = new OffscreenCanvas(24, 16).getContext("2d");
                if (!sample) throw new Error("구도 미리보기를 읽을 수 없어요.");
                sample.drawImage(image, 0, 0, 24, 16);
                return {
                  edge: Math.max(image.naturalWidth, image.naturalHeight),
                  colors: new Set(new Uint32Array(sample.getImageData(0, 0, 24, 16).data.buffer)).size,
                };
              });
              expect(size.edge).toBeLessThanOrEqual(256);
              expect(size.colors).toBeGreaterThan(32);
              await info.attach("framing-preview", { body: JSON.stringify(size), contentType: "application/json" });
              const guide = assistant.getByRole("button", { name: "3분할 격자", exact: true });
              await activate(guide);
              await expect(assistant.getByTestId("bg3d-composition-overlay")).toHaveAttribute("data-guide-mode", "ruleOfThirds");
              await checkStageAssistantLayout(page, info, "guides");
              await page.screenshot({ path: info.outputPath("guides.png") });
              const sky = assistant.getByTestId("studio-stage-backdrop");
              const evening = sky.locator('[data-sky="apricot"]');
              const dawn = sky.locator('[data-sky="lilac"]');
              await expect(evening).toHaveAttribute("aria-pressed", "true");
              const street = sky.locator('[data-scenery="street"]');
              const plain = sky.locator('[data-scenery="plain"]');
              await expect(street).toHaveAttribute("aria-pressed", "true");
              const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
              const withStreet = await frameSample(canvas);
              await activate(plain);
              await expect(plain).toHaveAttribute("aria-pressed", "true");
              await expect(evening).toHaveAttribute("aria-pressed", "true");
              await expect.poll(async () => changedArea(withStreet, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.04);
              await page.screenshot({ path: info.outputPath("plain.png") });
              await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
              await expect(street).toHaveAttribute("aria-pressed", "true");
              await expect.poll(async () => changedArea(withStreet, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.03);
              await activate(dawn);
              await expect(street).toHaveAttribute("aria-pressed", "true");
              await expect(dawn).toHaveAttribute("aria-pressed", "true");
              await checkStageAssistantLayout(page, info, "sky");
              await page.screenshot({ path: info.outputPath("sky.png") });
              await test.step("저장한 컷의 카메라만 불러오고 방금 고른 여명은 유지", async () => {
                await expect.poll(async () => changedArea(withStreet, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.04);
                const wide = await frameSample(canvas);
                await activate(assistant.getByTestId("stage-dialogue-shots").getByRole("button").first());
                await expect.poll(async () => changedArea(wide, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.12);
                const close = await frameSample(canvas);
                await activate(recall);
                const undo = assistant.getByRole("button", { name: "장면 실행 취소" });
                const redo = assistant.getByRole("button", { name: "장면 다시 실행" });
                const verifyView = async (reference: number[]) => {
                  await expect(dawn).toHaveAttribute("aria-pressed", "true");
                  await expect.poll(async () => changedArea(reference, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.04);
                };
                await verifyView(wide);
                await checkStageAssistantLayout(page, info, "recall");
                await page.screenshot({ path: info.outputPath("recall.png") });
                for (const [control, expected] of [[undo, close], [redo, wide], [undo, close], [undo, wide]] as const) {
                  await activate(control);
                  await verifyView(expected);
                }
              });
              await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
              await expect(evening).toHaveAttribute("aria-pressed", "true");
            }
            await page.screenshot({ path: info.outputPath(step + ".png") });
            await checkStageAssistantLayout(page, info, step);
          }
          await activate(primary);
          await waitForStageInsertion(page.getByTestId("studio-bg3d-dialog"), assistant, info);
          const saved = await readStage(page, info, "captured");
          const { nodes, camera, attachments } = saved.scene;
          expect(attachments.map(item => item.hash).sort()).toEqual([...hashes].sort());
          expect(nodes).toHaveLength(4);
          expect(nodes.every(node => node.kind === "model")).toBe(true);
          // 파일 원점과 바닥 중심 사이의 차이를 회전·크기에 맞춰 보정한 모델 좌표다.
          const positions = [[-0.392377, -0.8981], [2.4205, -0.7823], [-0.57, 0.42], [0.71, 0.51]];
          for (const [idx, hash] of hashes.entries()) {
            const attachment = attachments.find(item => item.hash === hash);
            expect(attachment?.rights).toBeTruthy();
            const actor = nodes.find(node => node.attachmentId === attachment?.id);
            expect(actor?.transform.position[0]).toBeCloseTo(positions[idx][0], 3);
            expect(actor?.transform.position[2]).toBeCloseTo(positions[idx][1], 3);
            if (idx >= 2) {
              expect(actor?.pose?.enabled).toBe(true);
              expect(actor?.pose?.joints.length).toBeGreaterThan(6);
            }
          }
          expect(saved.scene.background).toMatchObject({ skyPresetId: "apricot", stageScenery: "street", fogEnabled: true });
          expect(saved.scene.lighting).toMatchObject({
            ambientIntensity: 1.25, key: { intensity: 1.8 }, environment: { source: "procedural", intensity: 0.2 },
          });
          expect(saved.scene.shots).toHaveLength(1);
          expect(Object.keys(saved.scene.shots?.[0] ?? {}).sort()).toEqual(["camera", "id", "name", "output"]);
          // 비율을 따로 고르지 않은 구도는 '자동'을 기록한다. 다른 출력값은 구도에 끼어들지 않는다.
          expect(saved.scene.shots?.[0].output).toEqual({ exportAspectRatio: null });
          expect(saved.scene.shots?.[0].camera.fovDegrees).toBeCloseTo(camera.fovDegrees);
          expect(saved.scene.shots?.[0].camera.target).toEqual(camera.target);
          expect(camera.fovDegrees).toBeCloseTo(31);
          [0.075, 1.24, 0.02].forEach((coord, index) => expect(camera.target[index]).toBeCloseTo(coord, 4));
          await page.screenshot({ path: info.outputPath("manuscript.png") });
          await saveDraft(page);
          if (!mobile) {
            const source = saved.sheet.elements.find(layer => layer.id === saved.layerId)?.src;
            if (!source) throw new Error("대화 장면이 원고에 없어요.");
            await verifyStageArtwork(page, info, source, "dialogue");
          }
          return saved;
        });
        await page.close();
        const reopened = await context.newPage();
        await test.step("저장한 장면을 새 탭에서 다시 편집", async () => {
          await prepare(reopened, manuscriptUrl);
          await waitForStudioPageRestored(reopened, captured.sheet);
          await selectStudioLayerThroughNavigator(reopened, captured.layerId);
          const sheet = reopened.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
          const restored = await readStage(reopened, info, "restored");
          expect(restored.layerId).toBe(captured.layerId);
          expect(restored.scene).toEqual(captured.scene);
          const editor = await open(reopened);
          await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          await expect(editor).toHaveAttribute(hasScene, "true");
          await expect(editor.locator(".scene-assistant__primary")).toBeEnabled({ timeout: PREPARE });
          await expect(editor.getByRole("button", { name: "구도 고정", exact: true })).toHaveAttribute("aria-pressed", "false");
          await expect(editor.getByTestId("bg3d-composition-overlay")).toHaveCount(0);
          await reopened.screenshot({ path: info.outputPath("restored.png") });
          await test.step("다시 연 구도 사진을 현재 배경에서 만들고 작업 중인 화면은 유지", async () => {
            await activate(editor.locator(".scene-assistant__primary"));
            await expect(editor).toHaveAttribute("data-step", "frame");
            const frames = editor.getByTestId("stage-saved-framing");
            const make = frames.getByRole("button", { name: "구도 사진 만들기", exact: true });
            const card = frames.getByRole("button", { name: /구도 불러오기/u });
            const viewport = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
            await expect(make).toBeEnabled({ timeout: PREPARE });
            await expect(card).toHaveCount(1);
            await expect(card.locator("img")).toHaveCount(0);
            // 저장한 구도와 다른 카메라로 옮겨 두고, 촬영 뒤에 이 시점을 다시 확인한다.
            const wide = await renderedStageSample(viewport);
            await activate(editor.getByTestId("stage-dialogue-shots").getByRole("button").first());
            const close = await renderedStageSample(viewport, wide);
            expect(changedArea(wide, close)).toBeGreaterThan(0.12);
            await make.scrollIntoViewIfNeeded();
            await checkStageAssistantLayout(reopened, info, "framing-missing");
            expect(changedArea(close, await frameSample(viewport))).toBeLessThan(0.04);
            await activate(make);
            const image = card.locator('img[src^="blob:"]');
            await expect(image).toBeVisible({ timeout: 30_000 });
            await expect(frames.getByTestId("stage-framing-photos")).toHaveCount(0);
            const size = await image.evaluate(async (photo: HTMLImageElement) => {
              await photo.decode();
              return Math.max(photo.naturalWidth, photo.naturalHeight);
            });
            expect(size).toBeGreaterThan(0);
            expect(size).toBeLessThanOrEqual(256);
            await expect.poll(async () => changedArea(close, await frameSample(viewport)), { timeout: 25_000 }).toBeLessThan(0.04);
            await card.scrollIntoViewIfNeeded();
            await reopened.screenshot({ path: info.outputPath("framing-ready.png") });
            await checkStageAssistantLayout(reopened, info, "framing-ready");
            await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
            await expect.poll(async () => changedArea(wide, await frameSample(viewport)), { timeout: 25_000 }).toBeLessThan(0.04);
            const firstPhoto = await image.getAttribute("src");
            expect(firstPhoto).toMatch(/^blob:/u);
            await activate(card);
            await expect(card).toHaveAttribute("aria-current", "true");
            const retake = frames.getByTestId("stage-framing-retake");
            await expect(retake).toHaveAccessibleName(/ 사진 다시 찍기$/u);
            await activate(retake);
            await expect(frames.getByText("현재 장면으로 사진을 바꿨어요.")).toBeVisible({ timeout: PREPARE });
            await expect.poll(() => image.getAttribute("src")).not.toBe(firstPhoto);
            await image.evaluate((photo: HTMLImageElement) => photo.decode());
            await expect.poll(async () => changedArea(wide, await frameSample(viewport)), { timeout: 25_000 }).toBeLessThan(0.04);
            await retake.scrollIntoViewIfNeeded();
            await reopened.screenshot({ path: info.outputPath("framing-retake.png") });
            await checkStageAssistantLayout(reopened, info, "framing-retake");
            await activate(editor.getByRole("button", { name: "배치로 돌아가기" }));
            await expect(editor).toHaveAttribute("data-step", "arrange");
          });
          await test.step("지목한 정류장만 카페로 교체하고 기존 두 인물과 자판기, 조명, 구도는 보존", async () => {
            await replaceSet(editor, restored, info, activate, "station");
          });
        });
        if (!mobile) {
          await reopened.close();
          await test.step("빈 작업실에서 프로젝트 백업만으로 장면을 다시 편집", async () => {
            await withRestoredStageArchive(browser, info, "dialogue", baseURL, prepare, captured.sheet, captured.layerId, async fresh => {
              const imported = await readStage(fresh, info, "portable");
              const parts = ({ camera, background, lighting, shots, nodes }: WebtoonScene) => ({
                camera, background, lighting, shots,
                nodes: nodes.map(({ name, transform, pose }) => ({ name, transform, pose })),
              });
              expect(parts(imported.scene)).toEqual(parts(captured.scene));
              const editor = await open(fresh);
              await expect(editor.locator(".scene-assistant__primary")).toBeEnabled({ timeout: PREPARE });
              const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
              await expect(picker.locator("option:enabled")).toHaveCount(4);
              await test.step("복원한 정류장과 자판기를 함께 교체하고 실행 취소와 다시 실행을 확인", async () => {
                await replaceSet(editor, imported, info, activate, "setting");
              });
            });
          });
        }
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
