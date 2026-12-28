import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { readStageSnapshot } from "./helpers/studio-linked-stage";
import {
  changedArea, checkStageAssistantLayout, createStudioStageJourney, PREPARE,
  renderedStageSample, settledStageFrame, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";

// 앱의 프리셋으로 기대값을 계산하면 잘못 연결된 카드도 통과한다. 원고에 남아야 할 특징을 따로 검사한다.
const roles = [
  {
    id: "florist", label: "봄 꽃집 주인", build: "soft", headWidth: 0.99, hair: "bun", skin: "#f5d4bc", iris: "#6a4a34",
    garment: { outer: { itemId: "cardigan", color: "#d57670", regions: { trim: { color: "#aacad6" } } } },
    pants: "pants", shoes: "longboots", accessory: { propId: "petalHairClip", color: "#e35161" },
  },
  {
    id: "chestnut-vendor", label: "겨울 군밤 장수", build: "compact", headWidth: 1.07, hair: "short", skin: "#dbab89", iris: "#503628",
    garment: { top: { itemId: "sweater", color: "#b84c30", regions: { sleeve: { color: "#efdbb8" } } } },
    pants: "wide", shoes: "boots", accessory: { propId: "beanie", color: "#283752" },
  },
  {
    id: "rain-traveler", label: "노란 우비 여행자", build: "long-line", headWidth: 0.96, hair: "pixie", skin: "#f2c5a7", iris: "#34596a",
    garment: { outer: { itemId: "hoodie", color: "#f0bf36", regions: { hood: { color: "#ffda68" } } } },
    pants: "jeans", shoes: "sneakers", accessory: { propId: "backpack", color: "#345564" },
  },
] as const;
type Role = (typeof roles)[number];
type Activate = ReturnType<typeof createStudioStageJourney>["activate"];
const button = (root: Locator, name: string) => root.getByRole("button", { name, exact: true }).filter({ visible: true });
const room = (page: Page) => page.locator('[data-character-shaper="true"]');
const figure = (editor: Locator) => editor.locator("[data-character-shaper-stage] canvas").first();

/** 두 표정이 같은 무표정 사진으로 남지 않는지 픽셀로 확인한다. */
async function expressionPhoto(card: Locator) {
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeInViewport({ ratio: 0.75 });
  const image = card.locator("img[data-character-face-render]");
  await expect(image).toBeVisible({ timeout: PREPARE });
  const frame = await image.boundingBox();
  if (!frame) throw new Error("표정 미리보기가 화면에 없어요.");
  expect(frame.width).toBeLessThanOrEqual(frame.height + 1);
  return image.evaluate(async img => {
    if (!(img instanceof HTMLImageElement)) throw new Error("표정 미리보기를 확인하세요.");
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 120;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("표정 그림을 읽을 수 없어요.");
    ctx.drawImage(img, 0, 0, 96, 120);
    return Array.from(ctx.getImageData(0, 0, 96, 120).data);
  });
}

async function openRole(editor: Locator, role: Role, activate: Activate) {
  const dismiss = editor.locator("[data-character-gesture-guide]").getByRole("button", { name: "확인" });
  if (await dismiss.isVisible()) await activate(dismiss);
  await activate(editor.locator('[data-character-category="face"]'));
  await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="face-shape"]'));
  const presets = editor.getByRole("tablist", { name: "시트 내용" }).getByRole("tab", { name: "프리셋" });
  if (await presets.isVisible() && await presets.getAttribute("aria-selected") !== "true") await activate(presets);
  const styles = editor.getByRole("region", { name: "배역별 스타일", exact: true });
  const toggle = styles.getByRole("button", { name: /배역별 스타일/u });
  await expect(toggle).toBeVisible({ timeout: PREPARE });
  if (await toggle.getAttribute("aria-expanded") === "false") await activate(toggle);
  const list = styles.getByRole("group", { name: "배역별 스타일" });
  await expect(list.getByRole("button")).toHaveCount(roles.length);
  const query = { florist: "꽃집 산호색", "chestnut-vendor": "ㄱㅂㅈㅅ", "rain-traveler": "노란우비" }[role.id];
  const search = editor.getByRole("searchbox", { name: /프리셋 검색/u });
  await search.fill(query);
  await expect(list.getByRole("button")).toHaveCount(1);
  await expect(search).toBeFocused();
  await expect(editor.getByText("검색 결과가 없어요", { exact: true })).toHaveCount(0);
  const card = list.getByTestId("character-role-" + role.id);
  await expect(card).toHaveAccessibleName(role.label);
  await expect(card).toBeEnabled({ timeout: PREPARE });
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeInViewport({ ratio: 0.95 });
  const box = await card.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  return card;
}

async function linkedActor(page: Page, activate: Activate) {
  const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
  const assistant = await waitForStageAssistant(dialog, activate);
  // 바닥만 그려진 첫 프레임에서 다음 단계로 넘어가지 않는다.
  await expect(assistant.locator('[data-stage-character-capture="included"] [role="status"]'))
    .toHaveText("원고 인물 1명 포함", { timeout: PREPARE });
  return { dialog, assistant };
}

async function selectActor(assistant: Locator) {
  await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
  const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
  await expect(picker.locator("option:enabled")).toHaveCount(2, { timeout: PREPARE });
  const actor = picker.locator('option[value^="linked:"]');
  await expect(actor).toHaveCount(1);
  const key = await actor.getAttribute("value");
  if (!key) throw new Error("원고와 연결된 인물을 찾지 못했어요.");
  if (await picker.inputValue() !== key) await picker.selectOption(key);
  await expect(picker).toHaveValue(key);
  await expect(button(assistant.getByTestId("linked-cast-position"), "가로 +10 cm")).toBeEnabled({ timeout: PREPARE });
  return key;
}

async function closeSheet(page: Page, activate: Activate) {
  const sheet = page.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
  if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
  await expect(sheet).toBeHidden();
}

async function readRole(page: Page, info: TestInfo, role: Role, label: string) {
  // 백업 도우미가 원본 인물의 숨김, 배경 묶음, 합성 대상과 연결 수까지 확인한다.
  const result = await readStageSnapshot(page, info, label);
  expect(result.snapshot.background.nodes).toHaveLength(1);
  expect(result.snapshot.background.nodes[0].name).toContain("유리온실");
  expect(result.snapshot.character).toMatchObject({
    model: { source: "bundled" }, characterDocumentId: expect.stringMatching(/^character:/u),
    characterDrawing: { irisColor: role.iris },
    appearance: {
      customColors: { body: role.skin },
      avatarForge: {
        bodyPresetId: role.build, face: { headWidth: role.headWidth }, hair: { style: role.hair, replaceOriginal: true },
      },
      wardrobe: {
        slots: { ...role.garment, bottom: { itemId: role.pants }, shoes: { itemId: role.shoes } },
      },
    },
    props: { items: [role.accessory] },
  });
  return result;
}

// 큰 재질 변화만 구분한다. 붉은 머리나 피부는 파랑이 초록보다 약해 셔츠 표본에 들어오지 않는다.
function garmentPixels(center: number[]) {
  let burgundy = 0, black = 0;
  for (let y = 5; y <= 22; y++) for (let x = 8; x <= 39; x++) {
    const i = (48 * y + x) * 4;
    const r = center[i], g = center[i + 1], b = center[i + 2];
    if (r > g + 22 && r > b + 8 && b >= g + 3) burgundy++;
    if (r < 46 && g < 48 && b < 62) black++;
  }
  return { burgundy, black };
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 배역별 스타일", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("안옷 색을 보존하며 겉옷만 벗고 실행 취소와 다시 실행으로 복원한다", async ({ page, baseURL }, info) => {
      test.setTimeout(420_000);
      const { prepare, diagnostics, openTool, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      const editor = room(page);
      const ready = editor.locator('[data-character-dock-action="place-bg3d"]');
      const sample = async (matchesCenter: (center: number[]) => boolean) => {
        await expect(ready).toBeEnabled({ timeout: PREPARE });
        return (await settledStageFrame(figure(editor), { matchesCenter, timeout: PREPARE })).center;
      };
      try {
        await prepare(page, "/studio/draft/outfit-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        await expect(ready).toBeEnabled({ timeout: PREPARE });
        await activate(editor.locator('[data-character-category="outfit"]'));
        await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="top"]'));
        const detail = editor.getByRole("tablist", { name: "시트 내용" }).getByRole("tab", { name: "정밀 조절" });
        if (await detail.isVisible()) await activate(detail);
        const section = editor.getByText("겹쳐 입기", { exact: true });
        await section.scrollIntoViewIfNeeded();
        await activate(section);
        const layers = editor.getByTestId("shaper-layered-outfit-overlay");
        const tabs = layers.getByRole("tablist", { name: "의상 층" });
        const top = tabs.getByRole("tab", { name: /상의/u });
        const outer = tabs.getByRole("tab", { name: /겉옷/u });
        const shirt = button(layers, "셔츠"), cardigan = button(layers, "가디건");
        const wine = button(layers, "상의 버건디 색 적용"), ink = button(layers, "겉옷 블랙 색 적용");
        await expect(top).toHaveAttribute("aria-selected", "true");
        await activate(shirt);
        await expect(shirt).toHaveAttribute("aria-pressed", "true");
        await activate(wine);
        await expect(wine).toHaveAttribute("aria-pressed", "true");
        const before = await sample(pixels => garmentPixels(pixels).burgundy >= 11);
        const base = garmentPixels(before);
        if (mobile) await activate(outer);
        else {
          await top.focus();
          await top.press("ArrowRight");
          await expect(outer).toBeFocused();
        }
        await expect(outer).toHaveAttribute("aria-selected", "true");
        await activate(cardigan);
        await expect(cardigan).toHaveAttribute("aria-pressed", "true");
        await activate(ink);
        await expect(ink).toHaveAttribute("aria-pressed", "true");
        const twoLayers = (pixels: number[]) => {
          const painted = garmentPixels(pixels);
          return painted.burgundy < base.burgundy * 0.75 && painted.black > base.black + 6;
        };
        const after = await sample(twoLayers);
        const shirtOnly = (pixels: number[]) => garmentPixels(pixels).burgundy >= base.burgundy * 0.85
          && changedArea(before, pixels) < changedArea(after, pixels);
        for (const control of await layers.getByRole("button").all()) {
          const box = await control.boundingBox();
          expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
        }
        await ink.scrollIntoViewIfNeeded();
        await checkStageAssistantLayout(page, info, "wardrobe", "character");
        await page.screenshot({ path: info.outputPath("cardigan.png") });
        await activate(cardigan);
        await expect(cardigan).toHaveAttribute("aria-pressed", "false");
        await sample(shirtOnly);
        await activate(top);
        await expect(shirt).toHaveAttribute("aria-pressed", "true");
        await expect(wine).toHaveAttribute("aria-pressed", "true");
        await activate(button(editor, "실행 취소"));
        await activate(outer);
        await expect(cardigan).toHaveAttribute("aria-pressed", "true");
        await expect(ink).toHaveAttribute("aria-pressed", "true");
        await sample(pixels => twoLayers(pixels) && changedArea(after, pixels) < changedArea(before, pixels));
        await activate(button(editor, "다시 실행"));
        await expect(cardigan).toHaveAttribute("aria-pressed", "false");
        await sample(shirtOnly);
        assertClean();
      } finally {
        await info.attach("wardrobe-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    for (const role of roles) {
      test(role.label + " 스타일을 입히고 장면에 반영한 뒤 저장한 원본을 다시 연다", async ({ page, context, baseURL }, info) => {
        test.setTimeout(480_000);
        const { prepare, openTool, activate, saveDraft, assertClean, diagnostics } = createStudioStageJourney(baseURL, mobile);
        const prefix = role.id + "-" + width + "-";
        let current = page;
        const capture = async (step: string) => {
          const name = prefix + step;
          const path = info.outputPath(name + ".png");
          await current.screenshot({ path });
          await info.attach(name, { path, contentType: "image/png" });
        };
        try {
          await prepare(page, "/studio/draft/role-" + randomUUID() + "?workspace=draw");
          const url = page.url();
          await openTool(page, "vrm3d");
          const editor = room(page);
          const place = editor.locator('[data-character-stage-placement="' + (mobile ? "dock" : "header") + '"]');
          await expect(place).toBeEnabled({ timeout: PREPARE });

          await test.step("카드 하나로 외형을 바꾸고 한 번에 취소한 뒤 다시 입힌다", async () => {
            const card = await openRole(editor, role, activate);
            const full = button(editor.getByRole("group", { name: "카메라 프리셋" }), "전신");
            await activate(full);
            await expect(full).toHaveAttribute("aria-pressed", "true");
            const canvas = figure(editor);
            const sample = async (matchesCenter?: (pixels: number[]) => boolean) => {
              await expect(place).toBeEnabled({ timeout: PREPARE });
              const frame = await settledStageFrame(canvas, { timeout: PREPARE, matchesCenter });
              return frame.center;
            };
            await expect(card).toHaveAttribute("aria-pressed", "false");
            const before = await sample();
            await activate(card);
            await expect(card).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
            // 선택 표시가 없는 캔버스 가운데만 같은 구도로 비교한다.
            const dressed = await sample(frame => changedArea(before, frame) > 0.035);
            expect(changedArea(before, dressed)).toBeGreaterThan(0.035);
            const expectAppearance = async (expected: number[], other: number[]) => {
              const settled = await sample(frame => changedArea(expected, frame) < changedArea(other, frame));
              expect(changedArea(expected, settled)).toBeLessThan(changedArea(other, settled));
            };
            await activate(button(editor, "실행 취소"));
            await expect(card).toHaveAttribute("aria-pressed", "false", { timeout: PREPARE });
            await expectAppearance(before, dressed);
            await activate(button(editor, "다시 실행"));
            await expect(card).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
            await expectAppearance(dressed, before);
            await card.scrollIntoViewIfNeeded();
            await expect(card).toBeInViewport({ ratio: 0.95 });
            if (!mobile) {
              const joy = editor.locator('[data-character-performance-entry="expression:xf_joy"]');
              await expect(joy).toHaveAccessibleName("기쁨");
              await expect(joy).toHaveAttribute("data-character-performance-source", "actor", { timeout: PREPARE });
            }
            await capture("editor");
            await checkStageAssistantLayout(page, info, prefix + "editor", "character");
          });

          const original = await test.step("원고 인물의 키에 맞춰 배경을 놓고 전신을 촬영한다", async () => {
            await activate(place);
            await expect(editor).toBeHidden({ timeout: PREPARE });
            const { dialog, assistant } = await linkedActor(page, activate);
            await activate(button(assistant, "장소 찾기"));
            await expect(button(assistant, "인물에 맞춤")).toHaveAttribute("aria-pressed", "true");
            await assistant.getByRole("searchbox", { name: "배경 모델 검색" }).fill("유리온실");
            const garden = assistant.getByTestId("scene-assistant-env-asset-grid")
              .getByRole("button", { name: /햇살 드는 유리온실.*인물에 맞춰 배치/u });
            await expect(garden).toBeEnabled({ timeout: PREPARE });
            await activate(garden);
            await selectActor(assistant);
            await activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
            const shot = assistant.getByTestId("stage-portrait-shots").getByRole("button", { name: /전신 담기$/u });
            await expect(shot).toBeEnabled({ timeout: PREPARE });
            await activate(shot);
            const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
            await renderedStageSample(canvas, undefined, PREPARE);
            await capture("scene");
            await checkStageAssistantLayout(page, info, prefix + "scene");
            const primary = assistant.locator(".scene-assistant__primary");
            await activate(primary);
            await expect(assistant).toHaveAttribute("data-step", "finish");
            await expect(primary).toBeEnabled({ timeout: PREPARE });
            await activate(primary);
            await waitForStageInsertion(dialog, assistant, info);
            const saved = await readRole(page, info, role, prefix + "placed");
            await capture("manuscript");
            await saveDraft(page);
            return saved;
          });

          await test.step("새 페이지에서 원고를 복원하고 연결된 원본의 배역과 장식을 확인한다", async () => {
            current = await context.newPage();
            await page.close();
            await prepare(current, url);
            await waitForStudioPageRestored(current, original.sheet);
            await closeSheet(current, activate);
            const restored = await readRole(current, info, role, prefix + "restored");
            expect(restored.snapshot).toEqual(original.snapshot);
            await selectStudioLayerThroughNavigator(current, restored.snapshot.backgroundId);
            await closeSheet(current, activate);
            await openTool(current, "bg3d");
            const { assistant } = await linkedActor(current, activate);
            await activate(button(assistant, "2. 배치·포즈"));
            expect(await selectActor(assistant)).toBe("linked:" + original.snapshot.actorId);
            const edit = button(assistant, "원본 캐릭터 편집");
            await expect(edit).toBeEnabled({ timeout: PREPARE });
            await activate(edit);
            const source = room(current);
            await expect(button(source, "저장하고 장면으로 돌아가기")).toBeEnabled({ timeout: PREPARE });
            // 카드를 다시 누르지 않아도 저장된 배역과 세부 항목이 선택된 상태여야 한다.
            const card = await openRole(source, role, activate);
            await expect(card).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
            await renderedStageSample(figure(source), undefined, PREPARE);
            await capture("reopened");
            await test.step("다시 연 배역에서 기쁨과 슬픔을 다른 3D 얼굴로 표시한다", async () => {
              if (mobile) {
                await source.getByRole("searchbox", { name: /프리셋 검색/u }).clear();
                // 검색창이 접히는 동안 마지막 탭을 밀어내면 터치가 캐릭터 목록으로 샌다.
                const tabs = source.locator("[data-character-subslot-tabs]");
                const widthBefore = await tabs.evaluate(node => node.clientWidth);
                const expressions = tabs.locator('[data-character-slot="expression"]');
                await activate(expressions);
                await expect(expressions).toHaveAttribute("aria-pressed", "true");
                await expect(expressions).toBeInViewport({ ratio: 0.98 });
                expect(await tabs.evaluate(node => node.clientWidth)).toBe(widthBefore);
              }
              const attr = mobile ? "data-character-slot-card" : "data-character-performance-entry";
              const joy = await expressionPhoto(source.locator(`[${attr}="expression:xf_joy"]`));
              const sad = await expressionPhoto(source.locator(`[${attr}="expression:xf_sad"]`));
              expect(changedArea(joy, sad)).toBeGreaterThan(0.01);
              await capture("expressions");
            });
            await activate(source.locator('[data-character-category="props"]'));
            const accessory = source.locator('[data-character-slot-card="accessory:' + role.accessory.propId + '"]');
            await expect(accessory).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
          });
          assertClean();
        } catch (error) {
          if (!current.isClosed()) await capture("failure");
          throw error;
        } finally {
          await info.attach(prefix + "diagnostics", {
            body: JSON.stringify(diagnostics, null, 2), contentType: "application/json",
          });
        }
      });
    }
  });
}
