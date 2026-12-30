import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";
import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { verifyStageArtwork } from "./helpers/studio-stage-artwork";
import { openStageFilters,
  changedArea, checkStageAssistantLayout, createStudioStageJourney, frameSample, PREPARE, renderedStageSample, settledStageFrame, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

// 시안의 얼굴 중앙을 덮던 작약은 48×32 표본 중 이 영역의 절반 이상을 차지했다.
// 촬영 각도에서 머리카락만 보이는 경우도 분리해 검사한다.
function faceAboveFlowers(frame: number[]) {
  let petals = 0, hair = 0, samples = 0;
  for (let y = 10; y < 24; y++) for (let x = 15; x < 33; x++) {
    const i = (y * 48 + x) * 4;
    const r = frame[i], g = frame[i + 1], b = frame[i + 2];
    if (r > 145 && r - g > 36 && g - b < 11) petals++;
    if (r < 115 && g < 91 && b < 89) hair++;
    samples++;
  }
  return petals < samples * 0.2 && hair < samples * 0.6;
}

async function expectPortrait(change: Locator, name: string) {
  await expect(change).toContainText(name, { timeout: PREPARE });
  await expect.poll(() => change.evaluate(button => {
    const image = button.querySelector("img");
    return !!image && image.complete && image.naturalWidth > 0 && image.currentSrc === image.src;
  }), { message: name + "의 현재 얼굴이 로드되어야 합니다.", timeout: PREPARE }).toBe(true);
}

async function selectActor(editor: Locator, count: number, name = "시안") {
  const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
  await expect(picker.locator("option:enabled")).toHaveCount(count, { timeout: PREPARE });
  const actor = picker.locator("option").filter({ hasText: name });
  const id = await actor.getAttribute("value");
  if (!id) throw new Error(name + " 배역을 찾지 못했습니다.");
  if (await picker.inputValue() !== id) await picker.selectOption(id);
  await expect(picker).toHaveValue(id);
  const panel = editor.getByTestId("stage-grip-tools");
  await expect(panel).toBeVisible({ timeout: PREPARE });
  await expectPortrait(editor.getByRole("button", { name: "배역 바꾸기", exact: true }), name);
  return { id, panel, picker };
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 손 소품 편집", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("양손에 소품을 든 채 포즈와 배역을 바꾸고 원고를 다시 열어 한 손만 분리한다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(600_000);
      const { prepare, openTool, saveDraft, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const open = async (current: Page) => {
        await openTool(current, "bg3d");
        const dialog = current.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        return waitForStageAssistant(dialog, activate);
      };
      const undo = (editor: Locator) => activate(editor.getByRole("button", { name: "장면 실행 취소" }));
      const redo = (editor: Locator) => activate(editor.getByRole("button", { name: "장면 다시 실행" }));
      const hand = (panel: Locator, side: "왼손" | "오른손") =>
        panel.getByRole("group", { name: "소품을 들 손" }).getByRole("button", { name: new RegExp("^" + side, "u") });
      try {
        await prepare(page, "/studio/draft/handheld-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        const editor = await open(page);
        const library = editor.getByTestId("webtoon-stage-library");
        await openStageFilters(library, activate);
        await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
        await activate(library.getByTestId("webtoon-stage-add-window-call"));
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const { id, panel, picker } = await selectActor(editor, 2);
        const tools = editor.getByRole("group", { name: "선택 인물 바로 가기" });
        const shortcut = (tool: string) => tools.getByRole("button", { name: tool + " 바로 가기", exact: true });
        const poses = editor.getByRole("region", { name: "선택 캐릭터 빠른 연기 포즈" });
        const talk = poses.getByRole("button", { name: "자연스러운 대화", exact: true });
        await test.step("선택한 배역의 전신 연기 여덟 가지를 같은 화면에서 확인", async () => {
          await expect(poses.getByRole("button")).toHaveCount(8);
          const frames = poses.locator('img[src$="/poses/sian.webp"]');
          await expect(frames).toHaveCount(8);
          await expect.poll(() => frames.evaluateAll(pictures => pictures.every(element =>
            element instanceof HTMLImageElement && element.complete && element.naturalWidth === 960 && element.naturalHeight === 162,
          ))).toBe(true);
          await expect(tools.getByRole("button")).toHaveCount(6);
          await expect(shortcut("표정")).toBeVisible();
          await activate(shortcut("포즈"));
          await expect(poses).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(shortcut("포즈")).toBeFocused();
          await expect(poses.getByRole("button").first()).toBeInViewport({ ratio: 0.98 });
          await expect(poses.getByRole("button").last()).toBeInViewport({ ratio: 0.98 });
          await expect(editor.getByTestId("studio-bg3d-viewport")).toHaveCSS("touch-action", "none");
          await checkStageAssistantLayout(page, info, "acting");
          await page.screenshot({ path: info.outputPath("acting.png") });
        });
        const right = hand(panel, "오른손");
        const left = hand(panel, "왼손");
        await test.step("왼손 프리셋을 따로 바꾸고 취소와 재실행으로 손 모양을 확인", async () => {
          const toggle = editor.getByRole("button", { name: "손 모양 양손·손가락" });
          await activate(shortcut("손"));
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          await activate(shortcut("손"));
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          const fingers = editor.getByTestId("unified-independent-hand-pose-panel");
          await activate(fingers.getByRole("button", { name: "왼손", exact: true }));
          const point = fingers.getByRole("button", { name: "가리키기" });
          await activate(point);
          await expect(point).toHaveAttribute("aria-pressed", "true");
          await checkStageAssistantLayout(page, info, "fingers");
          await page.screenshot({ path: info.outputPath("fingers.png") });
          await undo(editor);
          await expect(point).toHaveAttribute("aria-pressed", "false");
          await redo(editor);
          await expect(point).toHaveAttribute("aria-pressed", "true");
          const fineTune = fingers.locator("summary").filter({ hasText: "손가락 미세 조절" });
          await activate(fineTune);
          const index = fingers.getByRole("button", { name: "검지만 펴기", exact: true });
          const curl = fingers.getByRole("slider", { name: "손가락 쥐기", exact: true });
          // 손 전용 가리키기는 전신 지목 동작과 쥐기·벌림·엄지 값이 다르다. 재실행한 세 값을 함께 확인한다.
          await expect(curl).toHaveValue("90");
          await expect(fingers.getByRole("slider", { name: "손가락 벌림", exact: true })).toHaveValue("0");
          await expect(fingers.getByRole("slider", { name: "엄지 맞섬", exact: true })).toHaveValue("72");
          await expect(index).toHaveAttribute("aria-pressed", "true");
          await curl.press("Home");
          await expect(curl).toHaveValue("0");
          await expect(index).toBeDisabled();
          await expect(index).toHaveAttribute("aria-pressed", "true");
          await checkStageAssistantLayout(page, info, "index-open");
          await page.screenshot({ path: info.outputPath("index-open.png") });
          await activate(toggle);
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await activate(toggle);
          await activate(fineTune);
          await expect(index).toHaveAttribute("aria-pressed", "true");
          await curl.press("End");
          await expect(curl).toHaveValue("100");
          await expect(index).toBeEnabled();
          await expect(index).toHaveAttribute("aria-pressed", "true");
          await page.screenshot({ path: info.outputPath("index-curl.png") });
          await undo(editor);
          await expect(curl).toHaveValue("0");
          await redo(editor);
          await expect(curl).toHaveValue("100");
          await expect(index).toHaveAttribute("aria-pressed", "true");
          await activate(fineTune);
          await activate(point);
          await expect(point).toHaveAttribute("aria-pressed", "true");
          const canvas = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
          const original = await renderedStageSample(canvas);
          const closeUp = editor.getByRole("group", { name: "선택 인물 확대" }).getByRole("button", { name: "왼손 크게 보기" });
          await activate(closeUp);
          const pointed = await renderedStageSample(canvas, original);
          const victory = fingers.getByTestId("unified-hand-preset-victory");
          const spread = fingers.getByTestId("unified-hand-preset-open-spread");
          const presets = fingers.getByRole("group", { name: "손 모양 프리셋" });
          await presets.evaluate(group => group.scrollIntoView({ block: "center", inline: "nearest" }));
          await expect(presets).toBeInViewport({ ratio: 0.99 });
          await activate(victory);
          await expect(victory).toHaveAttribute("aria-pressed", "true");
          await expect(closeUp).toHaveAttribute("aria-pressed", "true");
          await expect(point).toHaveAttribute("aria-pressed", "false");
          const peace = await renderedStageSample(canvas);
          expect(changedArea(pointed, peace)).toBeGreaterThan(0.005);
          await page.screenshot({ path: info.outputPath("victory.png") });
          await activate(spread);
          await expect(spread).toHaveAttribute("aria-pressed", "true");
          const fullySpread = await settledStageFrame(canvas);
          expect(changedArea(peace, fullySpread.full)).toBeGreaterThan(0.01);
          // 왼손을 확대한 이 구도에서 손끝은 중앙 표본의 아래 1/4에 놓인다. 손바닥은 두 동작에서 거의 같다.
          const tips = (center: number[]) => center.slice(-center.length / 4);
          const spreadTips = tips(fullySpread.center);
          await page.screenshot({ path: info.outputPath("spread.png") });
          const flat = fingers.getByTestId("unified-hand-preset-flat");
          await activate(flat);
          await expect(flat).toHaveAttribute("aria-pressed", "true");
          await expect(spread).toHaveAttribute("aria-pressed", "false");
          await settledStageFrame(canvas, {
            timeout: PREPARE, matchesCenter: center => changedArea(spreadTips, tips(center)) > 0.12,
          });
          await page.screenshot({ path: info.outputPath("flat-palm.png") });
          await undo(editor);
          await expect(spread).toHaveAttribute("aria-pressed", "true");
          const restored = await settledStageFrame(canvas, {
            timeout: PREPARE, matchesCenter: center => changedArea(spreadTips, tips(center)) < 0.01,
          });
          expect(changedArea(fullySpread.full, restored.full)).toBeLessThan(0.01);
          await undo(editor);
          await expect(victory).toHaveAttribute("aria-pressed", "true");
          await undo(editor);
          await expect(point).toHaveAttribute("aria-pressed", "true");
          await activate(editor.getByRole("button", { name: "확대 전 구도로 돌아가기" }));
          await activate(toggle);
        });
        await test.step("휴대폰과 손동작을 한 번에 추가하고 취소와 복원을 확인", async () => {
          await expect(left).toHaveAttribute("aria-pressed", "true");
          await activate(right);
          await expect(right).toHaveAttribute("aria-pressed", "true");
          const phone = panel.getByTestId("stage-grip-meshy-prop-handheld-smartphone");
          await expect(phone).toBeEnabled({ timeout: PREPARE });
          const seeBoth = async () => {
            await activate(shortcut("소품"));
            for (const control of [
              left, right, phone, panel.getByTestId("stage-grip-meshy-prop-iced-coffee-cup"), panel.getByTestId("stage-grip-webtoon-peony-bouquet"),
              panel.getByTestId("stage-grip-webtoon-strawberry-gelato"),
            ]) {
              await expect(control).toBeInViewport({ ratio: 0.98 });
            }
          };
          if (mobile) {
            await page.setViewportSize({ width: 320, height });
            await seeBoth();
            const rows = await tools.getByRole("button").evaluateAll(buttons =>
              new Set(buttons.map(button => Math.round(button.getBoundingClientRect().top))).size,
            );
            expect(rows).toBe(1);
            await checkStageAssistantLayout(page, info, "compact");
            await page.screenshot({ path: info.outputPath("compact.png") });
            await page.setViewportSize({ width, height });
          }
          await seeBoth();
          await page.screenshot({ path: info.outputPath("pick.png") });
          await checkStageAssistantLayout(page, info, "pick");
          await activate(phone);
          await expect(right).toContainText("휴대폰", { timeout: PREPARE });
          await expect(picker).toHaveValue(id);
          await expect(picker.locator("option:enabled")).toHaveCount(3);
          await expect(editor.getByRole("button", { name: "손 모양 왼손" })).toBeVisible();
          await undo(editor);
          await selectActor(editor, 2);
          await expect(right).not.toContainText("휴대폰");
          await expect(editor.getByRole("button", { name: "손 모양 양손·손가락" })).toBeVisible();
          await redo(editor);
          await selectActor(editor, 3);
          await expect(right).toContainText("휴대폰");
          await expect(editor.getByRole("button", { name: "손 모양 왼손" })).toBeVisible();
        });
        await test.step("휴대폰만 따로 움직이지 않고 평면도에서 손과 소품을 함께 이동", async () => {
          const overhead = editor.getByRole("button", { name: "위에서 배치" });
          await activate(overhead);
          const plan = editor.getByRole("group", { name: "위에서 본 장면" });
          const move = plan.getByRole("button", { name: "화면 오른쪽으로 10 cm" });
          const device = plan.getByRole("button", { name: "평면에서 손 소품 스마트폰 1 선택" });
          await expect(device).toBeEnabled({ timeout: PREPARE });
          await activate(device);
          await expect(device).toHaveAttribute("aria-pressed", "true");
          await expect(move).toBeDisabled();
          await expect(plan.getByText(/손에서 분리/u)).toBeVisible();
          await activate(editor.getByRole("button", { name: "여러 개 선택" }));
          const list = editor.getByRole("group", { name: "함께 편집할 물체" });
          await activate(list.getByRole("checkbox", { name: /시안/u }));
          await activate(overhead);
          await expect(plan.getByRole("button", { name: /^평면에서/u, pressed: true })).toHaveCount(2);
          await expect(plan.getByText("2개 함께 · 10 cm씩")).toBeVisible();
          await expect(move).toBeEnabled();
          await activate(move);
          await expect(move).toBeInViewport({ ratio: 0.98 });
          await page.screenshot({ path: info.outputPath("move-grip.png") });
          await checkStageAssistantLayout(page, info, "move-grip");
          await undo(editor);
          await activate(overhead);
          await selectActor(editor, 3);
          await expect(right).toContainText("휴대폰");
        });
        await test.step("왼손으로 바꾸고 오른손에는 컵을 든 채 연기 포즈 적용", async () => {
          const view = editor.getByRole("group", { name: "선택 인물 확대" });
          const closeUp = view.getByRole("button", { name: "오른손 크게 보기" });
          const back = editor.getByRole("button", { name: "확대 전 구도로 돌아가기" });
          const viewport = editor.getByTestId("studio-bg3d-viewport");
          await activate(closeUp);
          await expect(closeUp).toHaveAttribute("aria-pressed", "true");
          await expect(viewport).toHaveAttribute("data-stage-actor-detail", "rightHand");
          await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-highlighted-ids", "");
          await activate(panel.getByRole("button", { name: "왼손으로 옮기기" }));
          await expect(left).toContainText("휴대폰");
          await expect(view.getByRole("button", { pressed: true })).toHaveCount(0);
          await expect(view.getByRole("button", { name: "왼손 크게 보기" })).toHaveAttribute("aria-current", "true");
          await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-highlighted-ids", id);
          await expect(back).toBeEnabled();
          await activate(back);
          await expect(back).toHaveCount(0);
          await expect(editor.getByRole("button", { name: "손 모양 오른손" })).toBeVisible();
          await expect(right).not.toContainText("휴대폰");
          await activate(right);
          await activate(panel.getByTestId("stage-grip-meshy-prop-iced-coffee-cup"));
          await expect(right).toContainText("아이스 커피", { timeout: PREPARE });
          await expect(left).toContainText("휴대폰");
          await expect(panel.getByRole("button", { name: "왼손으로 옮기기" })).toBeDisabled();
          await expect(picker).toHaveValue(id);
          await expect(picker.locator("option:enabled")).toHaveCount(4);
          await expect(editor.getByRole("button", { name: /^손 모양 /u })).toHaveCount(0);
          await activate(talk);
          await expect(talk).toHaveAttribute("aria-pressed", "true");
          await expect(editor.getByTestId("studio-bg3d-viewport")).toHaveCSS("touch-action", "none");
          await expect(poses.getByRole("status")).toHaveCount(0);
          await expect(shortcut("손")).toHaveCount(0);
          await activate(shortcut("소품"));
          await expect(left).toBeInViewport({ ratio: 0.98 });
          await expect(panel.getByRole("button", { name: "손에서 분리" })).toBeInViewport({ ratio: 0.98 });
          await checkStageAssistantLayout(page, info, "held");
          await page.screenshot({ path: info.outputPath("held.png") });
        });
        const replacement = mobile ? "은하" : "서윤";
        await test.step("배역만 교체하고 한 번에 되돌린 뒤 같은 자리와 양손 소품으로 다시 적용한다", async () => {
          const change = editor.getByRole("button", { name: "배역 바꾸기", exact: true });
          const choices = editor.getByRole("toolbar", { name: "새 배역 후보" });
          const expectCast = async (name: string) => {
            await expectPortrait(change, name);
            await expect(change).toBeEnabled({ timeout: PREPARE });
            await expect(picker).toHaveValue(id);
            await expect(picker.locator("option:checked")).toContainText(name);
            await expect(picker.locator("option:enabled")).toHaveCount(4);
            await expect(talk).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
            await expect(left).toContainText("휴대폰");
            await expect(right).toContainText("아이스 커피");
          };
          await expectCast("시안");
          await activate(shortcut("배역"));
          await expect(change).toHaveAttribute("aria-expanded", "true");
          await expect(choices.getByRole("button")).toHaveCount(21);
          await expect(choices.getByRole("button", { name: /^배역 교체 시안 /u })).toHaveCount(0);
          await expect(change).toBeInViewport({ ratio: 0.98 });
          await expect(editor.getByRole("searchbox", { name: "새 배역 검색" })).toBeInViewport({ ratio: 0.98 });
          await expect(choices.getByRole("button").first()).toBeInViewport({ ratio: 0.98 });
          await checkStageAssistantLayout(page, info, "recast");
          await page.screenshot({ path: info.outputPath("recast-choices.png") });
          await editor.getByRole("searchbox", { name: "새 배역 검색" }).fill(replacement);
          await expect(choices.getByRole("button")).toHaveCount(1);
          await activate(choices.getByRole("button", { name: new RegExp("^배역 교체 " + replacement, "u") }));
          await expectCast(replacement);
          await undo(editor);
          await expectCast("시안");
          await redo(editor);
          await expectCast(replacement);
          await change.evaluate(element => element.scrollIntoView({ block: "center" }));
          await checkStageAssistantLayout(page, info, "recast-result");
          await page.screenshot({ path: info.outputPath("recast-result.png") });
        });
        await test.step("양손의 소품을 그대로 두고 휴대폰을 본 뒤 고갯짓만 되돌렸다 다시 적용한다", async () => {
          await activate(shortcut("소품"));
          await activate(left);
          const phone = panel.getByRole("button", { name: "휴대폰 쪽으로 고개 돌리기" });
          await expect(phone).toBeEnabled({ timeout: PREPARE });
          await expect(phone).toBeInViewport({ ratio: 0.98 });
          await activate(phone);
          await expect(panel.getByRole("status").filter({ hasText: "휴대폰 쪽으로 고개를 돌렸어요" })).toBeVisible();
          await expect(left).toContainText("휴대폰");
          await expect(right).toContainText("아이스 커피");
          await checkStageAssistantLayout(page, info, "look-at-phone");
          await page.screenshot({ path: info.outputPath("look-at-phone.png") });
          await undo(editor);
          await expect(picker.locator("option:checked")).toContainText(replacement);
          await expect(left).toContainText("휴대폰");
          await expect(right).toContainText("아이스 커피");
          await redo(editor);
          await expect(phone).toBeEnabled();
          await activate(right);
          await expect(phone).toHaveCount(0);
          await activate(left);
          await expect(phone).toBeEnabled();
        });
        const primary = editor.locator(".scene-assistant__primary");
        await activate(primary);
        await expect(editor).toHaveAttribute("data-step", "frame");
        const ratio = editor.getByRole("combobox", { name: "삽입 비율" });
        await ratio.selectOption("4-5");
        await expect(ratio).toHaveValue("4-5");
        await activate(editor.getByRole("button", { name: "인물 전신 맞추기" }));
        await expect(editor.getByText("지금 보이는 인물을 전신으로 담았어요.")).toBeVisible();
        await checkStageAssistantLayout(page, info, "fit");
        await page.screenshot({ path: info.outputPath("full-figure.png") });
        const shots = editor.getByTestId("stage-portrait-shots");
        await activate(shots.getByRole("button", { name: /얼굴과 손 담기$/u }));
        await expect(shots.getByRole("status")).toHaveCount(0);
        await page.screenshot({ path: info.outputPath("portrait.png") });
        await activate(primary);
        await expect(editor).toHaveAttribute("data-step", "finish");
        await activate(primary);
        await waitForStageInsertion(page.getByTestId("studio-bg3d-dialog"), editor, info);
        const saved = await readStage(page, info, "grips");
        expect(saved.scene.output.exportAspectRatio).toBe(4 / 5);
        const src = saved.sheet.elements.find(layer => layer.id === saved.layerId)?.src;
        if (!src) throw new Error("원고에 삽입한 장면이 없습니다.");
        const png = await verifyStageArtwork(page, info, src, "held-portrait");
        expect(Math.abs(png.width - png.height * 4 / 5)).toBeLessThanOrEqual(1);
        expect(png).toEqual({ width: 1728, height: 2160 });
        expect(saved.scene.attachments).toHaveLength(4);
        expect(saved.scene.nodes).toHaveLength(4);
        const actor = saved.scene.nodes.find(node => node.name.startsWith(replacement));
        expect(actor?.id).toBe(id);
        expect(saved.scene.nodes.some(node => node.name.startsWith("시안"))).toBe(false);
        expect(actor?.pose?.enabled).toBe(true);
        expect(actor?.pose?.joints.length).toBeGreaterThanOrEqual(36);
        const items = saved.scene.nodes.filter(node => node.handGrip);
        expect(items.map(item => item.handGrip?.side).sort()).toEqual(["left", "right"]);
        for (const item of items) {
          expect(item.parentId).toBe(id);
          expect(item.handGrip?.before.length).toBeGreaterThan(0);
          expect(item.transform.position.every(Number.isFinite)).toBe(true);
        }
        await saveDraft(page);
        await page.close();
        const fresh = await context.newPage();
        await test.step("다시 연 원고에서 한 손만 분리하고 같은 소품을 다시 든다", async () => {
          await prepare(fresh, url);
          await waitForStudioPageRestored(fresh, saved.sheet);
          await selectStudioLayerThroughNavigator(fresh, saved.layerId);
          const sheet = fresh.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
          if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
          await expect(sheet).toBeHidden();
          const restored = await readStage(fresh, info, "restored-grips");
          expect(restored.scene).toEqual(saved.scene);
          const reopened = await open(fresh);
          const { panel: grips } = await selectActor(reopened, 4, replacement);
          await expect(reopened.getByRole("button", { name: "배역 바꾸기" })).toContainText(replacement);
          await activate(hand(grips, "왼손"));
          await activate(grips.getByRole("button", { name: "손에서 분리" }));
          await expect(hand(grips, "왼손")).not.toContainText("휴대폰");
          await expect(hand(grips, "오른손")).toContainText("아이스 커피");
          await undo(reopened);
          await expect(hand(grips, "왼손")).toContainText("휴대폰");
          await redo(reopened);
          await activate(grips.getByText("장면에 있는 소품 들기"));
          await activate(grips.locator("details").getByRole("button"));
          await expect(hand(grips, "왼손")).toContainText("휴대폰");
          await expect(hand(grips, "오른손")).toContainText("아이스 커피");
          await checkStageAssistantLayout(fresh, info, "restored");
          await fresh.screenshot({ path: info.outputPath("restored.png") });
        });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("벚꽃길에 두 배역과 반려동물을 놓고 젤라토를 반대 손으로 옮긴 채 원고를 다시 연다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(720_000);
      const { prepare, openTool, saveDraft, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const enter = async (target: Page) => {
        await openTool(target, "bg3d");
        return waitForStageAssistant(target.getByTestId("studio-bg3d-dialog").filter({ visible: true }), activate);
      };
      const held = (panel: Locator, left: boolean) => panel.getByRole("group", { name: "소품을 들 손" })
        .getByRole("button", { name: left ? /^왼손/u : /^오른손/u });
      try {
        await prepare(page, "/studio/draft/walk-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        const editor = await enter(page);
        const library = editor.getByTestId("webtoon-stage-library");
        await openStageFilters(library, activate);
        const profile = await library.getAttribute("data-profile");
        expect(["desktop", "mobile"]).toContain(profile);
        if (mobile) expect(profile).toBe("mobile");
        await library.getByRole("searchbox", { name: "장면 검색" }).fill("벚꽃길");
        const walk = library.getByTestId("webtoon-stage-add-river-friends");
        await expect(walk).toBeVisible();
        await expect(walk.locator("img").first()).toHaveJSProperty("naturalWidth", 480, { timeout: PREPARE });
        const preview = editor.locator(mobile ? "[data-stage-compact-preview] picture img" : "[data-stage-scene-preview] picture img");
        await expect(preview).toHaveJSProperty("naturalWidth", mobile ? 480 : 960, { timeout: PREPARE });
        expect(await preview.evaluate(img => new URL((img as HTMLImageElement).currentSrc).pathname))
          .toBe("/assets/3d/webtoon-scenes/" + (mobile ? "" : "previews/") + "river-friends.webp");
        await activate(walk);
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const { id, panel, picker } = await selectActor(editor, 5, "도진");
        for (const label of ["서윤", "별 리본 고양이", "빨간 스카프 코기"]) {
          await expect(picker.locator("option").filter({ hasText: label })).toHaveCount(1);
        }
        const primary = editor.locator(".scene-assistant__primary");
        await expect(editor).toHaveAttribute("data-assistant-readiness", "ready", { timeout: PREPARE });
        await expect(primary).toBeEnabled({ timeout: PREPARE });
        // 저동작 설정의 짧은 전환도 글자와 배경에 서로 다른 프레임의 색을 남길 수 있다.
        const colorTransitions = await primary.evaluate(button =>
          [button, ...button.querySelectorAll("span")].flatMap(node =>
            getComputedStyle(node).transitionProperty.split(/,\s*/u).filter(name =>
              ["all", "background", "background-color", "color"].includes(name))));
        expect(colorTransitions).toEqual([]);
        await checkStageAssistantLayout(page, info, "walk");
        await page.screenshot({ path: info.outputPath("walk.png") });
        await activate(editor.getByRole("group", { name: "선택 인물 바로 가기" }).getByRole("button", { name: "소품 바로 가기" }));
        await activate(held(panel, false));
        const cone = panel.getByTestId("stage-grip-webtoon-strawberry-gelato");
        await expect(cone.locator("img")).toHaveJSProperty("naturalWidth", 480, { timeout: PREPARE });
        await activate(cone);
        await expect(held(panel, false)).toContainText("토끼 젤라토", { timeout: PREPARE });
        await expect(picker.locator("option:enabled")).toHaveCount(6);
        const checkHand = async (left: boolean) => {
          await expect(picker).toHaveValue(id);
          await expect(held(panel, left)).toContainText("토끼 젤라토");
          await expect(held(panel, !left)).not.toContainText("토끼 젤라토");
          await expect(picker.locator("option:enabled")).toHaveCount(6);
        };
        await activate(panel.getByRole("button", { name: "왼손으로 옮기기" }));
        await checkHand(true);
        await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
        await checkHand(false);
        await activate(editor.getByRole("button", { name: "장면 다시 실행" }));
        await checkHand(true);
        const gelato = picker.locator("option:enabled").filter({ hasText: "토끼 젤라토" });
        const gelatoId = await gelato.getAttribute("value");
        const recipientId = await picker.locator("option:enabled").filter({ hasText: "서윤" }).getAttribute("value");
        if (!gelatoId || !recipientId) throw new Error("건넬 젤라토와 받을 배역을 찾지 못했어요.");
        await test.step("도진의 왼손에서 서윤의 오른손으로 같은 젤라토를 건네고 한 번에 되돌린다", async () => {
          const pass = panel.getByTestId("stage-pass-prop").getByRole("button", { name: /서윤.*의 오른손에 건네기$/u });
          await expect(pass).toBeEnabled();
          await pass.scrollIntoViewIfNeeded();
          await expect(pass).toBeInViewport({ ratio: 0.98 });
          await checkStageAssistantLayout(page, info, "gelato-pass");
          await page.screenshot({ path: info.outputPath("gelato-pass.png") });

          const emptyHands = async (actorId: string) => {
            await expect(picker).toHaveValue(actorId);
            await expect(held(panel, true)).toHaveText("왼손");
            await expect(held(panel, false)).toHaveText("오른손");
            await expect(picker.locator("option:enabled")).toHaveCount(6);
            await expect(gelato).toHaveAttribute("value", gelatoId);
          };
          const received = async () => {
            await emptyHands(id);
            const recipient = await selectActor(editor, 6, "서윤");
            expect(recipient.id).toBe(recipientId);
            await expect(held(recipient.panel, true)).toHaveText("왼손");
            await expect(held(recipient.panel, false)).toContainText("토끼 젤라토");
            await expect(gelato).toHaveAttribute("value", gelatoId);
          };
          const takeBack = async () => {
            await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
            await emptyHands(recipientId);
            const sender = await selectActor(editor, 6, "도진");
            expect(sender.id).toBe(id);
            await checkHand(true);
            await expect(gelato).toHaveAttribute("value", gelatoId);
          };
          await activate(pass);
          await received();
          await held(panel, false).scrollIntoViewIfNeeded();
          await page.screenshot({ path: info.outputPath("gelato-received.png") });
          await takeBack();
          await activate(editor.getByRole("button", { name: "장면 다시 실행" }));
          await received();
          await takeBack();
        });
        const view = editor.getByRole("group", { name: "선택 인물 확대" });
        await activate(view.getByRole("button", { name: "왼손 크게 보기" }));
        const back = editor.getByRole("button", { name: "확대 전 구도로 돌아가기" });
        await expect(back).toBeVisible();
        await checkStageAssistantLayout(page, info, "gelato");
        await page.screenshot({ path: info.outputPath("gelato.png") });
        await activate(back);
        await expect(back).toHaveCount(0);
        await activate(primary);
        await expect(editor).toHaveAttribute("data-step", "frame");
        await editor.getByRole("combobox", { name: "삽입 비율" }).selectOption("16-9");
        await activate(primary);
        await expect(editor).toHaveAttribute("data-step", "finish");
        const dialog = page.getByTestId("studio-bg3d-dialog");
        await activate(primary);
        const cancel = dialog.getByRole("button", { name: "원고 넣기 취소", exact: true });
        await expect(cancel).toBeFocused();
        await expect(dialog.getByTestId("bg3d-insert-progress")).toBeVisible();
        if (mobile) await activate(cancel);
        else await page.keyboard.down("Enter");
        await expect(editor.getByText(/원고 넣기를 취소했어요/u)).toBeVisible({ timeout: PREPARE });
        await expect(dialog.getByTestId("bg3d-insert-progress")).toHaveCount(0);
        await expect(primary).toBeEnabled();
        await expect(primary).toBeFocused();
        if (!mobile) {
          // 같은 키를 누르고 있어도 취소 후 되돌아간 삽입 버튼이 다시 동작하지 않는다.
          await page.keyboard.down("Enter");
          await page.keyboard.up("Enter");
          await expect(dialog.getByTestId("bg3d-insert-progress")).toHaveCount(0);
          await expect(primary).toBeFocused();
        }
        await expect(editor).toHaveAttribute("data-step", "finish");
        await activate(primary);
        await waitForStageInsertion(dialog, editor, info);
        const saved = await readStage(page, info, "walk-document");
        expect(saved.scene.output.exportAspectRatio).toBe(16 / 9);
        const inserted = saved.sheet.elements.find(layer => layer.id === saved.layerId);
        if (!inserted?.src) throw new Error("원고에 넣은 산책 장면을 찾지 못했어요.");
        const png = await verifyStageArtwork(page, info, inserted.src, "cherry-walk");
        expect(Math.abs(png.width - png.height * 16 / 9)).toBeLessThanOrEqual(1);
        // 모바일은 4,194,304픽셀을 넘지 않는 가장 큰 정수 높이로 맞춘다.
        const renderHeight = profile === "mobile" ? 1535 : 2160;
        expect(png).toEqual({ width: Math.round(renderHeight * 16 / 9), height: renderHeight });
        expect(saved.scene.attachments).toHaveLength(6);
        expect(saved.scene.nodes).toHaveLength(6);
        const props = saved.scene.nodes.filter(node => node.handGrip);
        expect(props).toHaveLength(1);
        expect(props[0].name).toContain("토끼 젤라토");
        expect(props[0].id).toBe(gelatoId);
        expect(props[0].parentId).toBe(id);
        expect(props[0].handGrip?.side).toBe("left");
        for (const name of ["별 리본 고양이", "빨간 스카프 코기"]) {
          const pet = saved.scene.nodes.find(node => node.name.startsWith(name));
          expect(pet?.parentId ?? null).toBeNull();
          expect(pet?.transform.position.every(Number.isFinite)).toBe(true);
        }
        await saveDraft(page);
        await page.close();
        const fresh = await context.newPage();
        await prepare(fresh, url);
        await waitForStudioPageRestored(fresh, saved.sheet);
        await selectStudioLayerThroughNavigator(fresh, saved.layerId);
        const sheet = fresh.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
        if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
        await expect(sheet).toBeHidden();
        const restored = await readStage(fresh, info, "walk-reopened");
        expect(restored.scene).toEqual(saved.scene);
        const reopened = await enter(fresh);
        const actor = await selectActor(reopened, 6, "도진");
        expect(actor.id).toBe(id);
        await expect(held(actor.panel, true)).toContainText("토끼 젤라토");
        await expect(actor.picker.locator("option:enabled").filter({ hasText: "토끼 젤라토" })).toHaveAttribute("value", gelatoId);
        await checkStageAssistantLayout(fresh, info, "walk-reopened");
        await fresh.screenshot({ path: info.outputPath("walk-reopened.png") });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("꽃다발을 쥔 손과 얼굴을 살펴본 뒤 소품을 유지하며 처음 구도로 돌아간다", async ({ page, baseURL }, info) => {
      test.setTimeout(600_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/portrait-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const editor = await waitForStageAssistant(dialog, activate);
        const library = editor.getByTestId("webtoon-stage-library");
        await openStageFilters(library, activate);
        await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
        await activate(library.getByTestId("webtoon-stage-add-window-call"));
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const { id, panel, picker } = await selectActor(editor, 2);
        const view = editor.getByRole("group", { name: "선택 인물 확대" });
        const canvas = editor.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const back = editor.getByRole("button", { name: "확대 전 구도로 돌아가기" });
        const frame = (name: string) => view.getByRole("button", { name: name + " 크게 보기" });
        const angle = editor.getByRole("button", { name: "손등 맞춤", exact: true });
        const expectCloseUp = async (part: "얼굴" | "왼손") => {
          await expect(view.getByRole("button", { pressed: true })).toHaveAccessibleName(part + " 크게 보기");
          if (mobile) {
            // 다시 스크롤하지 않고 방금 누른 도구와 나머지 구도까지 모두 볼 수 있어야 한다.
            const buttons = view.getByRole("button");
            await expect(buttons).toHaveCount(5);
            await Promise.all((await buttons.all()).map(button => expect(button).toBeInViewport({ ratio: 0.98 })));
          }
        };
        const lock = editor.getByRole("button", { name: "구도 고정", exact: true });
        await expect(view.getByRole("button")).toHaveCount(5);
        await expect(view.getByRole("button", { name: "옆모습 보기" })).toBeEnabled();
        await activate(lock);
        await expect(frame("왼손")).toBeDisabled();
        await expect(back).toHaveCount(0);
        await activate(lock);

        const tools = editor.getByRole("group", { name: "선택 인물 바로 가기" });
        await activate(tools.getByRole("button", { name: "소품 바로 가기" }));
        const left = panel.getByRole("group", { name: "소품을 들 손" }).getByRole("button", { name: /^왼손/u });
        await activate(left);
        const flowers = panel.getByTestId("stage-grip-webtoon-peony-bouquet");
        await expect(flowers).toBeInViewport({ ratio: 0.98 });
        await expect(flowers.locator("img")).toHaveJSProperty("naturalWidth", 480, { timeout: PREPARE });
        await activate(flowers);
        await expect(left).toContainText("작약 꽃다발", { timeout: PREPARE });
        await expect(picker.locator("option:enabled")).toHaveCount(3, { timeout: PREPARE });
        await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
        await expect(left).not.toContainText("작약 꽃다발");
        await expect(picker.locator("option:enabled")).toHaveCount(2);
        await activate(editor.getByRole("button", { name: "장면 다시 실행" }));
        await expect(left).toContainText("작약 꽃다발", { timeout: PREPARE });

        await expect(frame("얼굴")).toBeEnabled({ timeout: PREPARE });
        await activate(tools.getByRole("button", { name: "소품 바로 가기" }));
        await activate(left);
        const look = panel.getByRole("button", { name: "작약 꽃다발 쪽으로 고개 돌리기" });
        await expect(look).toBeEnabled({ timeout: PREPARE });
        await expect(look).toBeInViewport({ ratio: 0.98 });
        await activate(look);
        await expect(panel.getByRole("status").filter({ hasText: "꽃다발 쪽으로 고개를 돌렸어요" })).toBeVisible();
        await expect(left).toContainText("작약 꽃다발");
        await checkStageAssistantLayout(page, info, "look-at-flowers");
        await page.screenshot({ path: info.outputPath("look-at-flowers.png") });
        const zoom = tools.getByRole("button", { name: "확대 바로 가기" });
        await activate(zoom);
        await expect(editor.getByRole("region", { name: "자세 살펴보기" })).toBeFocused();
        await expect(view).toBeInViewport({ ratio: 0.98 });
        await page.keyboard.press("Escape");
        await expect(zoom).toBeFocused();
        const start = await frameSample(canvas);
        await activate(frame("얼굴"));
        await expect(back).toBeVisible();
        await expect.poll(async () => changedArea(start, await frameSample(canvas)), { timeout: PREPARE }).toBeGreaterThan(0.12);
        await expectCloseUp("얼굴");
        await expect(left).toHaveAttribute("aria-pressed", "true");
        await expect(frame("왼손")).toHaveAttribute("aria-current", "true");
        await expect(frame("왼손")).toHaveAttribute("aria-pressed", "false");
        await expect(angle).toHaveCount(0);
        const faceAngle = editor.getByRole("button", { name: "얼굴 정면", exact: true });
        await expect(faceAngle).toHaveAttribute("aria-pressed", "true");
        await expect(faceAngle).toBeInViewport({ ratio: 0.98 });
        await expect(faceAngle).toHaveAccessibleDescription(/표정을 볼 때만/u);
        await expect.poll(async () => faceAboveFlowers(await frameSample(canvas)), {
          message: "꽃과 머리카락이 얼굴 전체를 가리지 않아야 합니다.", timeout: PREPARE,
        }).toBe(true);
        const face = await frameSample(canvas);
        await page.screenshot({ path: info.outputPath("face.png") });
        const angles = editor.getByRole("group", { name: "얼굴과 헤어 각도 비교" });
        const bearing = angles.getByRole("combobox", { name: "인물 기준 보기 각도" });
        await expect(bearing).toHaveValue("0");
        for (const degree of [30, 45, 60, 90, 135, 180]) {
          await bearing.selectOption(String(degree));
          await expect(bearing).toHaveValue(String(degree));
          await expect.poll(async () => changedArea(face, await frameSample(canvas)), { timeout: PREPARE }).toBeGreaterThan(0.04);
          await expect(faceAngle).toHaveAttribute("aria-pressed", "false");
          await page.screenshot({ path: info.outputPath("face-left-" + degree + ".png") });
          if (degree === 180) break;
          const side = await frameSample(canvas);
          await activate(angles.getByRole("button", { name: "반대편 보기 · 오른쪽 " + degree + "°" }));
          await expect(bearing).toHaveValue(String(-degree));
          await expect.poll(async () => changedArea(side, await frameSample(canvas)), { timeout: PREPARE }).toBeGreaterThan(0.05);
          await page.screenshot({ path: info.outputPath("face-right-" + degree + ".png") });
        }
        await checkStageAssistantLayout(page, info, "face-angles");
        await activate(faceAngle);
        await expect(bearing).toHaveValue("0");
        await expect.poll(async () => changedArea(face, await frameSample(canvas)), { timeout: PREPARE }).toBeLessThan(0.045);
        await activate(faceAngle);
        await expect(faceAngle).toHaveAttribute("aria-pressed", "false");
        await expect(faceAngle).not.toHaveAccessibleDescription(/표정을 볼 때만/u);
        await expect.poll(async () => changedArea(face, await frameSample(canvas)), { timeout: PREPARE }).toBeGreaterThan(0.06);
        await page.screenshot({ path: info.outputPath("face-from-shot.png") });
        await activate(faceAngle);
        await expect(faceAngle).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(face, await frameSample(canvas)), { timeout: PREPARE }).toBeLessThan(0.045);
        await activate(frame("왼손"));
        await expect(faceAngle).toHaveCount(0);
        await expect.poll(async () => changedArea(face, await frameSample(canvas)), { timeout: PREPARE }).toBeGreaterThan(0.12);
        await expectCloseUp("왼손");
        await expect(angle).toHaveAttribute("aria-pressed", "true");
        if (mobile) await expect(angle).toBeInViewport({ ratio: 0.98 });
        await page.screenshot({ path: info.outputPath("flowers.png") });
        await checkStageAssistantLayout(page, info, "close-up");
        await openStudioBg3dProfessionalMode(dialog, PREPARE);
        await expect(editor).toHaveCount(0);
        await activate(dialog.getByRole("button", { name: mobile ? "간편" : "장면 도우미", exact: true }));
        await waitForStageAssistant(dialog, activate);
        await expect(back).toBeEnabled();
        await expect(picker).toHaveValue(id);
        await activate(back);
        await expect(back).toHaveCount(0);
        await expect.poll(async () => changedArea(start, await frameSample(canvas)), { timeout: PREPARE }).toBeLessThan(0.045);
        await expect(view.getByRole("button", { pressed: false })).toHaveCount(5);
        await expect(angle).toHaveCount(0);
        await expect(left).toHaveAttribute("aria-pressed", "true");
        await expect(left).toContainText("작약 꽃다발");
        await expect(picker).toHaveValue(id);
        await page.screenshot({ path: info.outputPath("restored-framing.png") });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
