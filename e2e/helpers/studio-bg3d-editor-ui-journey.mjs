import { expect } from "@playwright/test";

export const BG3D_DIALOG = '[data-testid="studio-bg3d-dialog"]';
export const BG3D_VIEWPORT = '[data-testid="studio-bg3d-viewport"]';
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("@playwright/test").Page} Page */

/** @param {Locator} root @param {string} name */
const button = (root, name) => root.getByRole("button", { name, exact: true }).filter({ visible: true });

const groups = { templates: "장면 만들기", shapes: "장면 만들기", models: "장면 만들기", view: "구도·작화", lt: "구도·작화", layers: "장면 레이어" };

/** @param {Locator} dialog @param {keyof typeof groups} name */
export async function selectBg3dUiTask(dialog, name) {
  if (!Object.hasOwn(groups, name)) throw new Error(`알 수 없는 배경 작업 탭: ${name}`);
  const advanced = dialog.getByTestId("unified-stage-open-full-pro-tabs").filter({ visible: true });
  if (await advanced.count()) {
    const stage = name === "view" ? "shot" : name === "lt" ? "ink" : name === "models" ? "pose" : "build";
    const stageButton = dialog.getByTestId(`unified-inspector-stage-${stage}`);
    if (await stageButton.getAttribute("aria-pressed") !== "true") await stageButton.click();
    await advanced.click();
    await expect(dialog.getByTestId("unified-stage-return-streamlined-btn")).toBeVisible();
  }
  let tab = dialog.locator(`#bg3d-tab-${name}`).filter({ visible: true });
  if (!(await tab.count())) await button(dialog.getByRole("group", { name: "3D 작업 선택", exact: true }), groups[name]).click();
  tab = dialog.locator(`#bg3d-tab-${name}`).filter({ visible: true });
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** @param {Locator} dialog */
export async function openBg3dUiCamera(dialog) {
  await selectBg3dUiTask(dialog, "view");
  const tab = dialog.locator("#bg3d-view-tab-camera").filter({ visible: true });
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
}

/** @param {Page} page @param {string | URL} baseUrl */
export async function openBg3dUiEditor(page, baseUrl, route = "/studio/bg3d") {
  await page.goto(new URL(route, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 300_000 });
  const dialog = page.locator(BG3D_DIALOG).filter({ visible: true });
  await dialog.waitFor({ state: "visible", timeout: 300_000 });
  const professional = dialog.getByRole("group", { name: "3D 편집 모드", exact: true })
    .getByRole("button", { name: /^정밀(?: 편집)?$/u }).filter({ visible: true });
  if (await professional.getAttribute("aria-pressed") !== "true") await professional.click();
  await expect(dialog).toHaveAttribute("data-studio-bg3d-experience", "pro");
  const recovery = dialog.getByTestId("studio-bg3d-recovery-webgl2").filter({ visible: true });
  if (await recovery.count()) await recovery.click();
  await openBg3dUiCamera(dialog);
  const preference = dialog.getByTestId("studio-bg3d-engine-preference-webgl2");
  if (await preference.getAttribute("aria-pressed") !== "true") await preference.click({ timeout: 60_000 });
  await expect(dialog.getByTestId("studio-bg3d-engine-active-backend")).toHaveText(/WebGL2 사용 중/u, { timeout: 120_000 });
  await expect(dialog.locator(`${BG3D_VIEWPORT} canvas`).first()).toBeVisible({ timeout: 120_000 });
  const cuts = dialog.getByTestId("scene3d-cut-panel").filter({ visible: true });
  if (await cuts.count() && await cuts.getAttribute("open") !== null) await cuts.locator(":scope > summary").click();
  return dialog;
}

/** @param {Locator} details */
export async function openBg3dUiDetails(details) {
  await expect(details).toBeVisible({ timeout: 30_000 });
  if (await details.getAttribute("open") === null) await details.locator(":scope > summary").click();
}

/** @param {Locator} dialog */
export async function addBg3dUiPrimitive(dialog) {
  await selectBg3dUiTask(dialog, "shapes");
  await button(dialog, "상자 추가").click();
  const viewport = dialog.getByTestId("studio-bg3d-viewport");
  await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", /.+/u);
  return viewport.getAttribute("data-studio-bg3d-viewport-selected-ids");
}

/** 테스트 자체가 만든 픽셀을 실제 file input에 전달한다. 제품의 import·CAS·GLB 코드는 모의하지 않는다.
 * @param {Page} page
 * @param {Locator} dialog
 */
export async function importBg3dUiImageCharacter(page, dialog) {
  await selectBg3dUiTask(dialog, "models");
  const rights = dialog.locator("details").filter({ has: page.locator('[role="radiogroup"][aria-label="가져올 3D 모델 이용 권리"]') }).filter({ visible: true });
  await openBg3dUiDetails(rights);
  await rights.getByRole("radio", { name: /직접 제작/u }).click();
  await rights.getByRole("checkbox", { name: "상업 작품에 사용할 수 있음", exact: true }).check();
  const panel = dialog.getByRole("region", { name: "이미지 캐릭터", exact: true });
  await button(panel, "이미지 열기").click();
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 64; canvas.height = 96;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("검증용 이미지를 만들 수 없어요.");
    context.fillStyle = "#e34b51"; context.fillRect(14, 10, 36, 50);
    context.fillStyle = "#276fcb"; context.fillRect(17, 58, 12, 30); context.fillRect(35, 58, 12, 30);
    context.clearRect(25, 25, 14, 14);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await panel.getByLabel("캐릭터 이미지", { exact: true }).setInputFiles({ name: "직접-그린-검증-캐릭터.png", mimeType: "image/png", buffer: Buffer.from(encoded, "base64") });
  await panel.getByLabel("키 (m)", { exact: true }).fill("1.7");
  await panel.getByRole("combobox", { name: "표시 방향", exact: true }).selectOption("upright");
  await button(panel, "이미지 캐릭터 가져오기").click();
  await expect(panel.getByRole("status")).toContainText("이미지 캐릭터를 모델 보관함과 장면에 추가했어요.", { timeout: 120_000 });
  const surfaces = dialog.getByRole("combobox", { name: "선택 물체의 재질 표면", exact: true });
  await expect(surfaces).toBeVisible({ timeout: 60_000 });
  return { imageName: "직접-그린-검증-캐릭터.png", surfaceCount: await surfaces.locator("option").count(),
    selectedIds: await dialog.getByTestId("studio-bg3d-viewport").getAttribute("data-studio-bg3d-viewport-selected-ids") };
}

/** @param {Locator} dialog */
export async function exerciseBg3dUiPersonalMaterials(dialog) {
  const panel = dialog.getByRole("region", { name: "모델 재질", exact: true });
  await button(panel, "목록에서 추출").click();
  await panel.getByRole("combobox", { name: "색상 방식", exact: true }).selectOption("replace");
  await panel.getByLabel("재질 색상", { exact: true }).fill("#1b9473");
  await button(panel, "공유 재질에 적용").click();
  await expect(panel.getByRole("status").filter({ hasText: "재질을 적용" })).toBeVisible();
  const library = panel.getByRole("region", { name: "개인 재질 보관함", exact: true });
  await button(library, "개인 재질 보관함").click();
  await library.getByLabel("새 개인 재질 이름", { exact: true }).fill("초록 캐릭터 표면");
  await button(library, "현재 표면 재질 저장").click();
  const saved = library.getByRole("list", { name: "저장한 개인 재질", exact: true }).getByRole("listitem");
  await expect(saved).toHaveCount(1, { timeout: 60_000 });
  await saved.getByLabel("저장 재질 이름", { exact: true }).fill("다른 컷에서도 쓰는 초록");
  await button(saved, "이름 저장").click();
  await expect(library.getByRole("status").filter({ hasText: "개인 재질 이름을 변경했어요." })).toBeVisible();
  await expect(library.getByRole("alert")).toHaveCount(0);
  await expect(saved.getByLabel("저장 재질 이름", { exact: true })).toHaveValue("다른 컷에서도 쓰는 초록");
  await button(saved, "선택 모델 전체에 적용").click();
  await expect(library.getByRole("status")).toContainText("적용", { timeout: 60_000 });
  await button(library, "재질함 새로고침").click();
  await expect(library.getByRole("status").filter({ hasText: "개인 재질 보관함을 불러왔어요." })).toBeVisible();
  await expect(library.getByRole("alert")).toHaveCount(0);
  await expect(saved.getByLabel("저장 재질 이름", { exact: true })).toHaveValue("다른 컷에서도 쓰는 초록");
  return { savedName: await saved.getByLabel("저장 재질 이름", { exact: true }).inputValue(), entries: await saved.count() };
}

/** @param {Locator} dialog */
export async function exerciseBg3dUiEffects(dialog) {
  await openBg3dUiCamera(dialog);
  const effects = dialog.getByTestId("bg3d-render-effects-panel");
  await openBg3dUiDetails(effects);
  await effects.getByRole("checkbox", { name: "아웃포커싱 켜기", exact: true }).check();
  const focus = effects.getByRole("spinbutton", { name: "초점 거리(m)", exact: true });
  await focus.fill(""); await focus.pressSequentially("0.5"); await focus.press("Enter");
  await expect(focus).toHaveValue("0.5");
  await effects.getByRole("checkbox", { name: "블룸 켜기", exact: true }).check();
  await effects.getByRole("checkbox", { name: "색 보정 켜기", exact: true }).check();
  const saturation = effects.getByRole("spinbutton", { name: "채도", exact: true });
  await saturation.fill("0.7"); await saturation.press("Enter"); await expect(saturation).toHaveValue("0.7");
  return { focusDistance: await focus.inputValue(), saturation: await saturation.inputValue() };
}

/** @param {Locator} dialog */
export async function exerciseBg3dUiSections(dialog) {
  await openBg3dUiCamera(dialog);
  const sections = dialog.getByTestId("bg3d-section-panel");
  await button(sections, "X 단면 추가").click();
  const plane = sections.locator("details").last(); await openBg3dUiDetails(plane);
  const fill = plane.getByRole("checkbox", { name: /단면 채우기$/u });
  await fill.check();
  const fillColor = plane.getByLabel(/채움 색$/u); await fillColor.fill("#de3a42"); await fillColor.press("Tab");
  await expect(fill).toBeChecked();
  return { storedPlanes: await sections.locator("details").count(), fillColor: await fillColor.inputValue() };
}
