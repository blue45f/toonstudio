import { randomUUID } from "node:crypto";

import { expect, test, type Locator } from "@playwright/test";

import { GREETING_POSE, readLinkedScene } from "./helpers/studio-linked-stage";
import { verifyStageArtwork, withRestoredStageArchive } from "./helpers/studio-stage-artwork";
import { checkStageAssistantLayout, createStudioStageJourney, PREPARE, waitForStageAssistant } from "./helpers/studio-stage-journey";

async function names(picker: Locator) {
  await expect(picker).toBeEnabled({ timeout: PREPARE });
  await expect.poll(() => picker.locator("option").evaluateAll(options =>
    options.filter(option => option instanceof HTMLOptionElement && option.value && option.value !== "auto").length,
  ), { timeout: PREPARE }).toBe(3);
  return picker.locator("option").evaluateAll(options => options
    .filter((option): option is HTMLOptionElement => option instanceof HTMLOptionElement && !!option.value && option.value !== "auto")
    .map(option => ({ key: option.value, label: option.label })));
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 주연과 두 상대역", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("포즈에서 세 명을 배치하고 배경을 더해 두 사람의 세로 컷을 원고에 넣는다", async ({ page, browser, baseURL }, info) => {
      test.setTimeout(750_000);
      const { prepare, diagnostics, openTool, saveDraft, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/ensemble-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        const shaper = page.locator('[data-character-shaper="true"]');
        const place = shaper.locator('[data-character-dock-action="place-bg3d"]');
        await expect(shaper.locator("[data-character-shaper-stage] canvas").first()).toBeVisible({ timeout: PREPARE });
        await expect(place).toBeEnabled({ timeout: PREPARE });
        for (const [category, slot, preset] of [["face", "face-shape", "oval"], ["pose", "pose", GREETING_POSE]]) {
          await activate(shaper.locator('[data-character-category="' + category + '"]'));
          await activate(shaper.locator('[data-character-subslot-tabs] [data-character-slot="' + slot + '"]'));
          const card = shaper.locator('[data-character-slot-card="' + slot + ":" + preset + '"]');
          await activate(card);
          await expect(card).toHaveAttribute("aria-pressed", "true");
          await expect(place).toBeEnabled({ timeout: PREPARE });
        }
        const cast = shaper.locator("[data-character-cast-trigger]");
        await expect(cast).toHaveAccessibleName("상대역 추가");
        await checkStageAssistantLayout(page, info, "before-cast", "character");
        await activate(cast);
        const editor = shaper.getByTestId("shaper-duo-scene-panel");
        await expect(editor.locator("[data-character-cast-toggle]")).toBeFocused();
        await expect(place).toHaveAccessibleName("2인 새 장면 만들기");
        await activate(editor.getByRole("button", { name: "세 사람" }));
        await editor.getByRole("combobox", { name: /조연/u }).selectOption("ts-vrm-hero-v1-academy-male");
        await activate(editor.getByRole("button", { name: "자리 바꾸기" }));
        await expect(place).toHaveAccessibleName("3인 새 장면 만들기");
        await editor.getByRole("button", { name: "자리 바꾸기" }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("cast.png") });
        await checkStageAssistantLayout(page, info, "cast", "character");
        if (mobile) {
          // 첫 요청을 끊어도 편집기에서 키보드와 터치로 같은 배역을 다시 불러올 수 있다.
          await page.route("**/vrm/toonstudio-hero-v1/academy-male.vrm", route => route.fulfill({
            status: 200, contentType: "model/gltf-binary", body: "incomplete",
          }), { times: 1 });
        }
        await activate(place);
        await expect(shaper).toBeHidden({ timeout: PREPARE });
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        const arrival = page.getByRole("dialog", { name: "출연진 배치" });
        if (mobile) {
          await expect(arrival.getByRole("alert")).toContainText("상대역", { timeout: PREPARE });
          await page.keyboard.press("Tab");
          await expect.poll(() => arrival.evaluate(element => element.contains(document.activeElement))).toBe(true);
          await activate(arrival.getByRole("button", { name: "다시 시도" }));
        }
        await expect(arrival).toBeHidden({ timeout: PREPARE });
        await expect(assistant).toHaveAttribute("data-step", "choose");
        const primary = assistant.locator(".scene-assistant__primary");
        const library = assistant.getByTestId("webtoon-stage-library");
        await expect(library.getByRole("button", { name: "배경만", exact: true })).toHaveAttribute("aria-pressed", "true");
        await page.screenshot({ path: info.outputPath("arrived.png") });
        await activate(library.getByTestId("webtoon-stage-add-last-bus"));
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const first = assistant.getByRole("combobox", { name: "첫 번째 대화 인물" });
        const second = assistant.getByRole("combobox", { name: "두 번째 대화 인물" });
        const options = await names(first);
        const linked = options.find(actor => actor.label.includes("원고"));
        const guest = options.find(actor => actor.key !== linked?.key && actor.key !== options[0]?.key);
        if (!linked || !guest) throw new Error("원고 인물과 상대역을 구분할 수 없습니다.");
        if (await second.inputValue() === linked.key) {
          const third = options.find(actor => actor.key !== linked.key && actor.key !== guest.key);
          if (!third) throw new Error("세 번째 인물이 없습니다.");
          await second.selectOption(await first.inputValue() === guest.key ? third.key : guest.key);
        }
        await first.selectOption(linked.key);
        await second.selectOption(guest.key);
        const turn = assistant.getByRole("button", { name: /비스듬히/u });
        await activate(turn);
        await expect(assistant.getByText("비스듬히 배치를 적용했어요.")).toHaveCount(1);
        await expect(first).toHaveValue(linked.key);
        await expect(second).toHaveValue(guest.key);
        await turn.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("actors.png") });
        await checkStageAssistantLayout(page, info, "actors");
        await activate(primary);
        await expect(assistant).toHaveAttribute("data-step", "frame");
        await expect(first).toHaveValue(linked.key);
        await expect(second).toHaveValue(guest.key);
        const both = assistant.getByRole("button", { name: "두 사람 함께 담기" });
        await expect(both).toBeEnabled({ timeout: PREPARE });
        await activate(both);
        const ratio = assistant.getByRole("combobox", { name: "삽입 비율" });
        await ratio.selectOption("9-16");
        const refit = assistant.getByRole("button", { name: "이 비율에 다시 맞추기" });
        await expect(refit).toBeEnabled({ timeout: PREPARE });
        await activate(refit);
        await expect(refit).toBeHidden();
        await expect(ratio).toHaveValue("9-16");
        await activate(assistant.getByRole("button", { name: "대화 3컷 저장" }));
        const shots = assistant.getByTestId("stage-saved-framing").getByRole("button", { name: /구도 불러오기$/u });
        await expect(shots).toHaveCount(3);
        await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
        await expect(shots).toHaveCount(0);
        await activate(assistant.getByRole("button", { name: "장면 다시 실행" }));
        await expect(shots).toHaveCount(3);
        await expect(shots.first().locator("svg[data-framing]")).toHaveAttribute("data-framing", "both");
        await expect(shots.nth(1)).toContainText("9:16");
        const sides = await shots.locator("svg[data-framing]").evaluateAll(items => items.map(item => item.getAttribute("data-framing")));
        expect(sides.slice(1).sort()).toEqual(["left", "right"]);
        await activate(shots.nth(1));
        await expect(shots.nth(1).locator("img")).toHaveJSProperty("naturalWidth", 144, { timeout: PREPARE });
        await expect(shots.nth(1).locator("img")).toHaveJSProperty("naturalHeight", 256);
        await page.screenshot({ path: info.outputPath("speaker.png") });
        await activate(shots.first());
        await expect(shots.first().locator("img")).toHaveJSProperty("naturalWidth", 144, { timeout: PREPARE });
        await expect(ratio).toHaveValue("9-16");
        await page.screenshot({ path: info.outputPath("portrait.png") });
        await checkStageAssistantLayout(page, info, "portrait");
        await activate(primary);
        await expect(assistant).toHaveAttribute("data-step", "finish");
        await expect(ratio).toHaveValue("9-16");
        await activate(primary);
        await expect(dialog).toBeHidden({ timeout: PREPARE });
        const saved = await readLinkedScene(page, info, "ensemble", 0);
        const nodes = saved.snapshot.background.nodes;
        expect(nodes).toHaveLength(4);
        for (const x of [-0.95, 0.95]) {
          expect(nodes.some(node => Math.abs(node.transform.position[0] - x) < 0.001
            && Math.abs(node.transform.position[2] + 0.25) < 0.001)).toBe(true);
        }
        const dialogue = { shots: [
          { name: "1. 두 사람", camera: { fovDegrees: 40 }, dialogue: { subject: "both", actorKeys: [linked.key, guest.key] } },
          { camera: { fovDegrees: 30 }, dialogue: { subject: "first" } },
          { camera: { fovDegrees: 30 }, dialogue: { subject: "second" } },
        ] };
        expect(saved.snapshot.background).toMatchObject({ ...dialogue, output: { exportAspectRatio: 9 / 16 } });
        const scene = saved.sheet.elements.find(layer => layer.id === saved.snapshot.backgroundId);
        if (!scene?.src) throw new Error("저장한 세로 컷이 없습니다.");
        await verifyStageArtwork(page, info, scene.src, "ensemble");
        await saveDraft(page);
        await page.screenshot({ path: info.outputPath("manuscript.png") });
        if (!mobile) {
          await page.close();
          await withRestoredStageArchive(browser, info, "ensemble", baseURL, prepare, saved.sheet, saved.snapshot.backgroundId, async fresh => {
            const restored = await readLinkedScene(fresh, info, "imported-ensemble", 0);
            expect(restored.snapshot.background.nodes).toEqual(nodes);
            expect(restored.snapshot.background).toMatchObject(dialogue);
            expect(restored.snapshot.links).toEqual(saved.snapshot.links);
            await openTool(fresh, "bg3d");
            const frame = await waitForStageAssistant(fresh.getByTestId("studio-bg3d-dialog"), activate);
            const restoredPicker = frame.getByRole("combobox", { name: "첫 번째 대화 인물" });
            await names(restoredPicker);
            const ratioAfterImport = frame.getByRole("combobox", { name: "삽입 비율" });
            await ratioAfterImport.selectOption("16-9");
            await activate(frame.getByRole("button", { name: /^2\. .* 구도 불러오기$/u }));
            await expect(restoredPicker).toHaveValue(linked.key);
            await expect(frame.getByRole("combobox", { name: "두 번째 대화 인물" })).toHaveValue(guest.key);
            await activate(frame.getByRole("button", { name: "이 비율에 다시 맞추기" }));
            await expect(ratioAfterImport).toHaveValue("16-9");
            await fresh.screenshot({ path: info.outputPath("restored.png") });
          });
        }
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
