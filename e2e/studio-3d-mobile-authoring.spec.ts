import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { characterEditCategory } from "../apps/web/src/domains/creator/character-platform/sculpt-workspace/character-sculpt-reference-model";
import { STUDIO_BETA_NOTICE_REVISION, STUDIO_BETA_NOTICE_STORAGE_KEY } from "../apps/web/src/domains/creator/workspace/beta-notice-storage";

import type { CharacterSlotKind } from "../apps/web/src/domains/creator/character-platform/sculpt-workspace/character-sculpt-contract";

const ROOT = '[data-character-shaper="true"]';
const SLOTS: readonly CharacterSlotKind[] = ["face-shape", "eyes", "irises", "nose", "mouth", "ears", "hair", "body", "top", "bottom", "shoes", "accessory", "expression", "pose", "hand-pose"];

async function activate(target: Locator, info: TestInfo): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  if (info.project.use.hasTouch) await target.tap();
  else await target.click();
}

async function selectSlot(root: Locator, slot: CharacterSlotKind, info: TestInfo): Promise<void> {
  const category = characterEditCategory(slot);
  const tab = root.locator(`[data-character-category="${category.id}"]`);
  await activate(tab, info);
  await expect(tab).toHaveAttribute("aria-current", "true");
  if (category.slots.length > 1) {
    const part = root.locator(`[data-character-subslot-tabs] [data-character-slot="${slot}"]`);
    await activate(part, info);
    await expect(part).toHaveAttribute("aria-current", "true");
  }
}

async function openCharacter(page: Page): Promise<Locator> {
  await page.addInitScript(({ key, revision }) => {
    localStorage.setItem(key, revision);
    localStorage.setItem("toonstudio-studio-quick-start-dismissed", "1");
    localStorage.setItem("toonstudio-studio-mobile-hint-dismissed", "1");
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, { key: STUDIO_BETA_NOTICE_STORAGE_KEY, revision: STUDIO_BETA_NOTICE_REVISION });
  // 인증 경계만 게스트로 고정한다. 캐릭터·셰이더·문서·저장소는 실제 제품 코드를 실행한다.
  await page.route("**/api/auth/session", (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: false, user: null }) })
    : route.fallback());
  await page.goto("/studio/character", { waitUntil: "domcontentloaded" });
  const root = page.locator(ROOT);
  await expect(root).toBeVisible({ timeout: 150_000 });
  await expect(root.getByRole("button", { name: "캔버스에 추가", exact: true })).toBeEnabled({ timeout: 120_000 });
  return root;
}

async function assertUsableControl(target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  await expect(target).toBeInViewport({ ratio: 1 });
  const box = await target.boundingBox();
  if (!box) throw new Error("조작할 컨트롤의 표시 영역이 없습니다.");
  expect(box.width).toBeGreaterThanOrEqual(43.5);
  expect(box.height).toBeGreaterThanOrEqual(43.5);
  await target.click({ trial: true });
}

async function capture(page: Page, info: TestInfo, label: string): Promise<void> {
  await info.attach(label, { body: await page.screenshot(), contentType: "image/png" });
}

async function assertGuideOutsideStage(stage: Locator, guide: Locator, landscape: boolean): Promise<void> {
  const stageBox = await stage.boundingBox();
  const guideBox = await guide.boundingBox();
  if (!stageBox || !guideBox) throw new Error("무대와 안내의 표시 영역이 필요합니다.");
  const intersectionWidth = Math.min(stageBox.x + stageBox.width, guideBox.x + guideBox.width) - Math.max(stageBox.x, guideBox.x);
  const intersectionHeight = Math.min(stageBox.y + stageBox.height, guideBox.y + guideBox.height) - Math.max(stageBox.y, guideBox.y);
  expect(Math.min(intersectionWidth, intersectionHeight)).toBeLessThanOrEqual(1);
  if (!landscape) expect(guideBox.y).toBeGreaterThanOrEqual(stageBox.y + stageBox.height - 1);
  expect(stageBox.width).toBeGreaterThanOrEqual(160);
  expect(stageBox.height).toBeGreaterThanOrEqual(landscape ? 120 : 180);
}

async function collapseMobile(root: Locator, info: TestInfo): Promise<void> {
  const control = root.getByRole("button", { name: "모델 크게 보기", exact: true });
  if (await control.count()) await activate(control, info);
}

test("실제 캐릭터와 핵심 조작이 화면 안에서 겹치지 않고 도달 가능하다", async ({ page }, info) => {
  const root = await openCharacter(page);
  const stage = root.locator('[data-character-shaper-stage="true"]');
  await expect(stage.locator("canvas").first()).toBeVisible();
  const box = await stage.boundingBox();
  if (!box) throw new Error("실제 3D 뷰포트가 없습니다.");
  expect(box.width).toBeGreaterThanOrEqual(160);
  expect(box.height).toBeGreaterThanOrEqual(info.project.name === "landscape" ? 120 : 180);
  for (const label of ["닫기", "캔버스에 추가"]) {
    await assertUsableControl(root.getByRole("button", { name: label, exact: true }));
  }
  const more = root.getByRole("button", { name: "내보내기 더 보기", exact: true });
  if (await more.count()) await assertUsableControl(more);
  if (await root.getAttribute("data-character-shaper-landscape") === "true") {
    await activate(root.getByRole("button", { name: "편집 도구 펼치기", exact: true }), info);
    await activate(root.getByRole("tab", { name: "보기", exact: true }), info);
  }
  const guide = root.getByRole("region", { name: "화면 조작 안내", exact: true });
  if (await guide.isVisible()) {
    const confirm = guide.getByRole("button", { name: "확인", exact: true });
    await assertGuideOutsideStage(stage, guide, info.project.name === "landscape");
    if (info.project.name === "small-phone" || info.project.name === "phone" || info.project.name === "tablet") {
      await capture(page, info, "첫-화면-모델과-조작-안내");
    }
    await activate(confirm, info);
    if (info.project.name === "small-phone") {
      await activate(root.getByRole("button", { name: "화면 조작 안내 보기", exact: true }), info);
      await confirm.focus();
      await page.setViewportSize({ width: 844, height: 390 });
      await expect(root).toHaveAttribute("data-character-shaper-landscape", "true");
      await expect(confirm).toBeFocused();
      await assertGuideOutsideStage(stage, guide, true);
      await capture(page, info, "가로-회전-모델과-조작-안내");
      await page.setViewportSize({ width: 768, height: 1024 });
      await expect(root).not.toHaveAttribute("data-character-shaper-landscape", "true");
      await expect(confirm).toBeFocused();
      await assertGuideOutsideStage(stage, guide, false);
      await page.setViewportSize({ width: 320, height: 568 });
      await expect(confirm).toBeFocused();
      await activate(confirm, info);
    }
  }
  await activate(root.getByRole("button", { name: "전신", exact: true }), info);
  await expect(root.getByRole("button", { name: "전신", exact: true })).toHaveAttribute("aria-pressed", "true");
  const showViewTools = root.getByRole("button", { name: "보기 도구 펼치기", exact: true });
  if (await showViewTools.isVisible()) await activate(showViewTools, info);
  await activate(root.getByRole("button", { name: "확대", exact: true }), info);
  await activate(root.getByRole("button", { name: "축소", exact: true }), info);
  await activate(root.getByRole("button", { name: "시점 초기화", exact: true }), info);
  await capture(page, info, "모델과-핵심-조작");
});

test("15개 슬롯에서 프리셋 적용과 지원 제한을 실제 런타임으로 확인한다", async ({ page }, info) => {
  const root = await openCharacter(page);
  const coverage: { slot: string; available: number; unavailable: number; applied: boolean }[] = [];
  for (const slot of SLOTS) {
    await selectSlot(root, slot, info);
    // 선택 표시만으로 런타임 적용 성공을 주장하지 않는다. 실제 출력 가능 상태도 확인한다.
    await expect(root.getByRole("button", { name: "캔버스에 추가", exact: true })).toBeEnabled();
    const available = root.locator('[data-character-slot-card]:not([aria-disabled="true"])');
    const candidate = root.locator('[data-character-slot-card-availability="available"]:not([aria-pressed="true"])').first();
    const canApply = await candidate.count() > 0;
    coverage.push({ slot, available: await available.count(),
      unavailable: await root.locator('[data-character-slot-card-availability="unavailable"]').count(), applied: canApply });
    if (canApply) {
      const entryId = await candidate.getAttribute("data-character-slot-card");
      if (!entryId) throw new Error("실행할 프리셋의 고정 ID가 없습니다.");
      await activate(candidate, info);
      // 선택 직후 :not([aria-pressed=true])는 다음 카드로 바뀌므로 같은 원본 ID를 검증한다.
      await expect(root.locator(`[data-character-slot-card="${entryId}"]`)).toHaveAttribute("aria-pressed", "true");
      await page.mouse.move(0, 0);
      await expect(root.getByRole("button", { name: "캔버스에 추가", exact: true })).toBeEnabled();
    }
  }
  expect(coverage).toHaveLength(15);
  expect(coverage.filter((entry) => entry.applied).length).toBeGreaterThan(0);
  await info.attach("슬롯별-실행-범위", { body: JSON.stringify(coverage, null, 2), contentType: "application/json" });
  await collapseMobile(root, info);
  await capture(page, info, "프리셋-적용-결과");
});

test("프리셋 편집의 실행 취소와 다시 실행이 실제 선택을 복원한다", async ({ page }, info) => {
  const root = await openCharacter(page);
  await selectSlot(root, "face-shape", info);
  const egg = root.locator('[data-character-slot-card="face-shape:oval"]');
  await activate(egg, info);
  await expect(egg).toHaveAttribute("aria-pressed", "true");
  const summary = root.locator('[data-character-shaper-summary="true"]');
  await activate(summary.getByRole("button", { name: "실행 취소", exact: true }), info);
  await expect(egg).toHaveAttribute("aria-pressed", "false");
  await activate(summary.getByRole("button", { name: "다시 실행", exact: true }), info);
  await expect(egg).toHaveAttribute("aria-pressed", "true");
  await collapseMobile(root, info);
  await capture(page, info, "실행-취소-다시-실행");
});

test("실제 PNG 파일을 생성하고 이미지 서명과 해상도를 검증한다", async ({ page }, info) => {
  const root = await openCharacter(page);
  const more = root.getByRole("button", { name: "내보내기 더 보기", exact: true });
  if (await more.count()) await activate(more, info);
  else await activate(root.getByRole("button", { name: "출력 설정", exact: true }), info);
  await root.getByRole("combobox", { name: "파일 내보내기 해상도" }).selectOption("1024");
  const pending = page.waitForEvent("download", { timeout: 120_000 });
  await activate(root.getByRole("group", { name: "내보내기", exact: true }).getByRole("button", { name: "PNG 저장", exact: true }), info);
  const download = await pending;
  expect(await download.failure()).toBeNull();
  const file = info.outputPath("character-export.png");
  await download.saveAs(file);
  const bytes = await readFile(file);
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20))).toBe(1024);
  const pixels = await page.evaluate(async (base64) => {
    const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const drawing = canvas.getContext("2d");
    if (!drawing) throw new Error("출력 이미지의 픽셀을 읽을 수 없습니다.");
    drawing.drawImage(bitmap, 0, 0);
    bitmap.close();
    const data = drawing.getImageData(0, 0, canvas.width, canvas.height).data;
    let visible = 0;
    const colors = new Set<number>();
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] === 0) continue;
      visible += 1;
      colors.add((data[index] << 16) | (data[index + 1] << 8) | data[index + 2]);
    }
    return { visible, colors: colors.size };
  }, bytes.toString("base64"));
  expect(pixels.visible).toBeGreaterThan(100);
  expect(pixels.colors).toBeGreaterThan(16);
  await info.attach("실제-PNG-출력", { path: file, contentType: "image/png" });
});

async function openAuthoringTools(root: Locator, page: Page, info: TestInfo): Promise<Locator> {
  const launcher = root.getByRole("button", { name: "캐릭터 세부 편집 열기", exact: true });
  if (!(await launcher.isVisible())) await activate(root.getByRole("button", { name: "편집 도구 펼치기", exact: true }), info);
  await activate(launcher, info);
  const panel = page.locator('[data-character-authoring-workbench="true"]');
  await expect(panel).toBeVisible();
  return panel;
}

async function downloadAuthoringDocument(page: Page, panel: Locator, info: TestInfo, name: string) {
  await activate(panel.getByRole("tab", { name: "환경 검사", exact: true }), info);
  const pending = page.waitForEvent("download");
  await activate(panel.getByRole("button", { name: "편집 파일 내보내기", exact: true }), info);
  const download = await pending;
  const path = info.outputPath(name);
  await download.saveAs(path);
  const value = JSON.parse(await readFile(path, "utf8")) as {
    schemaVersion: number; documentId: string; revision: number;
    groom: { groups: { name: string; guides: unknown[] }[] };
  };
  expect(value.schemaVersion).toBe(3);
  await info.attach(name, { path, contentType: "application/json" });
  return value;
}

test("실제 헤어 메시 미리보기·확정·V3 저장·재열기를 끝까지 연결한다", async ({ page }, info) => {
  let root = await openCharacter(page);
  let panel = await openAuthoringTools(root, page, info);
  await activate(panel.getByRole("tab", { name: "헤어 가닥", exact: true }), info);
  const groom = panel.getByRole("region", { name: "헤어 가이드 편집", exact: true });
  const preview = groom.getByRole("button", { name: "헤어 미리보기", exact: true });
  const apply = groom.getByRole("button", { name: "헤어 적용", exact: true });
  const groupName = groom.getByLabel("그룹 이름", { exact: true });
  const draftName = "모바일 브라우저 검증 헤어";
  async function createDraft() {
    await activate(groom.getByRole("button", { name: "그룹 추가", exact: true }), info);
    await groupName.fill(draftName);
    await activate(groom.getByRole("button", { name: "가이드 추가", exact: true }), info);
  }
  async function previewDraft() {
    await activate(preview, info);
    await expect(apply).toBeEnabled({ timeout: 60_000 });
  }
  await expect(groom.getByRole("button", { name: "그룹 추가", exact: true })).toBeEnabled();
  await createDraft();
  await previewDraft();
  if (info.project.name === "small-phone" || info.project.name === "phone") {
    await expect(panel).toHaveAttribute("data-groom-preview", "true");
    const stage = root.locator("[data-character-shaper-stage]");
    const stageBox = await stage.boundingBox();
    const panelBox = await panel.boundingBox();
    if (!stageBox || !panelBox) throw new Error("헤어 미리보기의 모델과 조작 시트가 모두 보여야 합니다.");
    expect(stageBox.height).toBeGreaterThanOrEqual(120);
    expect(panelBox.y).toBeGreaterThanOrEqual(stageBox.y + stageBox.height - 1);
    await stage.locator("canvas").first().click({ trial: true, position: { x: stageBox.width / 2, y: stageBox.height / 4 } });
    const edit = groom.getByRole("button", { name: "헤어 가이드 편집", exact: true });
    const cancel = groom.getByRole("button", { name: "헤어 취소", exact: true });
    for (const control of [apply, edit, cancel]) await assertUsableControl(control);
    const camera = root.locator('[data-groom-camera="true"]');
    const front = camera.getByRole("button", { name: "헤어 정면", exact: true });
    const profile = camera.getByRole("button", { name: "헤어 측면", exact: true });
    const back = camera.getByRole("button", { name: "헤어 후면", exact: true });
    const restore = camera.locator('[data-character-detail-view="return"]');
    await expect(restore).toBeVisible();
    const controls = [front, profile, back, restore,
      camera.getByRole("button", { name: "정면 조명 고정", exact: true }),
      camera.getByRole("button", { name: "세부 카메라 설정 펼치기", exact: true })];
    for (const control of controls) {
      await expect(control).toBeInViewport({ ratio: 1 });
      await assertUsableControl(control);
    }
    await capture(page, info, "모바일-모델과-헤어-미리보기-시트");
    for (const [angle, label] of [[profile, "측면"], [back, "후면"], [front, "정면"]] as const) {
      await activate(angle, info);
      await expect(angle).toHaveAttribute("aria-pressed", "true");
      await capture(page, info, "가이드-" + label);
    }
    await activate(restore, info);
    await expect(camera.locator('[data-character-detail-view="inspect"]')).toBeVisible();
    await activate(edit, info);
    await expect(groupName).toHaveValue(draftName);
    await previewDraft();
    await activate(cancel, info);
    await expect(groupName).toHaveCount(0);
    await createDraft();
    await previewDraft();
  }
  await capture(page, info, "실제-헤어-Worker-미리보기");
  await activate(apply, info);
  const saved = await downloadAuthoringDocument(page, panel, info, "character-with-groom.json");
  expect(saved.groom.groups).toHaveLength(1);
  expect(saved.groom.groups[0]?.name).toBe(draftName);
  expect(saved.groom.groups[0]?.guides.length).toBeGreaterThan(0);
  await activate(panel.getByRole("button", { name: "지금 저장", exact: true }), info);
  await expect(panel.locator("dd").filter({ hasText: "저장 완료" }).first()).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  root = page.locator(ROOT);
  await expect(root.getByRole("button", { name: "캔버스에 추가", exact: true })).toBeEnabled({ timeout: 120_000 });
  panel = await openAuthoringTools(root, page, info);
  const restored = await downloadAuthoringDocument(page, panel, info, "character-restored-groom.json");
  expect(restored.documentId).toBe(saved.documentId);
  expect(restored.groom).toEqual(saved.groom);
});
