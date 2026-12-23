import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { openStudioAllTools, openStudioBg3dProfessionalMode, selectStudioBg3dTaskTab, studioBg3dSceneHistoryControl } from "../scripts/lib/studio-bg3d-ui-interactions";
import { openStudioLayerNavigator, openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { createStudioStageJourney } from "./helpers/studio-stage-journey";

const shots = [
  { model: "hangang_riverside_pavilion", label: "웹툰 한강 공원 쉼터", subject: "쉼터 벤치와 물결 처마", wide: 34, detail: 44 },
  { model: "coastal_signal_station", label: "붉은 등대와 방파제", subject: "부두 난간", wide: 39, detail: 40 },
  { model: "harbor_boat_repair_shed", label: "항구 목선 수리소", subject: "선체 이음부", wide: 40, detail: 45 },
  { model: "botanical_illustration_room", label: "식물 세밀화 작업실", subject: "표본 작업대", wide: 37, detail: 30 },
  { model: "botanical_glasshouse", label: "햇살 드는 유리온실", subject: "모종 작업대", wide: 39, detail: 37 },
  { model: "fantasy_ruin_courtyard", label: "판타지 유적 안뜰", subject: "룬 분수", wide: 44, detail: 17.6 },
  { model: "kr_modern_apartment_living", label: "한국 현대 원룸·아파트 거실 · 재질 복원", subject: "소파 대화 35mm", wide: 65, detail: 54 },
  { model: "kr_atelier_cafe_interior", label: "감성 아틀리에 카페 실내 · 재질 복원", subject: "에스프레소 바 주문 35mm", wide: 74, detail: 54 },
  { model: "kr_highschool_classroom_corridor", label: "한국 고등학교 교실·복도 · 재질 복원", subject: "교실 정면 칠판 시점", wide: 55, detail: 58 },
  { model: "kr_school_rooftop_hero", label: "학교 옥상 히어로 세트 · 재질 복원", subject: "펜스 옆 투샷 35mm", wide: 73, detail: 54 },
  { model: "kr_seoul_alley_street_hero", label: "서울 도심 골목·거리 · 재질 복원", subject: "가로등 대치 35mm", wide: 73, detail: 54 },
  { model: "rofan_imperial_palace_hall_balcony", label: "로판 황궁 대연회장·발코니 · 재질 복원", subject: "발코니 대화 구도", wide: 65, detail: 60 },
  { model: "classroom_art_studio", label: "미술 교실 스튜디오", subject: "이젤 사이", wide: 44, detail: 38 },
  { model: "fantasy_alchemist_workshop_library", label: "판타지 연금술 공방 · 서재", subject: "물약 진열대", wide: 46, detail: 32.7 },
  { model: "hanok_market_courtyard", label: "한옥 장터 안마당", subject: "등불 아래 마당", wide: 46, detail: 43 },
  { model: "hospital_emergency_nurse_station", label: "병원 응급실 · 간호 스테이션", subject: "응급실 접수대", wide: 46, detail: 42.6 },
  { model: "korean_convenience_store_night", label: "한국 편의점 · 야간", subject: "음료 냉장고 앞", wide: 43, detail: 38.2 },
  { model: "scifi_command_corridor", label: "SF 커맨드 복도", subject: "지휘실 중앙 통로", wide: 44, detail: 44.6 },
  { model: "seoul_subway_platform", label: "서울 지하철 승강장", subject: "승강장 대기석", wide: 38, detail: 37.5 },
  { model: "stylized_cafe_interior", label: "스타일라이즈드 카페", subject: "카페 카운터", wide: 44, detail: 36.6 },
  { model: "urban_neon_alley", label: "어반 네온 골목", subject: "벽돌 골목", wide: 44, detail: 44.6 },
] as const;
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const angle = (value: number) => value.toFixed(1) + "°";
const button = (root: Page | Locator, name: string) => root.getByRole("button", { name, exact: true }).filter({ visible: true });
const desktop = { width: 1440, height: 960 };

async function openEditor(page: Page, dialog: Locator) {
  const close = button(page, "프로젝트 도구 닫기");
  if (await close.isVisible()) await close.click();
  const catalog = await openStudioAllTools(page);
  await catalog.locator('[data-studio-catalog-tool-id="bg3d"]').click({ timeout: 120_000 });
  await openStudioBg3dProfessionalMode(dialog, 60_000);
}
async function openLens(dialog: Locator) {
  await selectStudioBg3dTaskTab(dialog, "view", 60_000);
  await dialog.locator("#bg3d-view-tab-prosuite").press("Enter");
  return dialog.locator("#bg3d-view-section-prosuite").getByRole("tabpanel", { name: "구도", exact: true }).getByLabel("현재 화각");
}
interface Layer {
  id: string;
  src: string;
  bg3dScene?: { camera: { fovDegrees: number }; nodes: { kind: string; name: string }[]; attachments: { hash: string }[] };
}
async function readSavedLayer(page: Page, imagePath?: string) {
  const menu = await openStudioMainMenu(page, "file");
  const [file] = await Promise.all([page.waitForEvent("download"), menu.locator('[data-studio-menu-item-id="export-json"]').press("Enter")]);
  const path = await file.path();
  if (!path) throw new Error("원고 백업 파일을 읽을 수 없습니다.");
  const doc = JSON.parse(await readFile(path, "utf8")) as { payload: { data: { pagesList: { id: string; elements: Layer[] }[] } } };
  const manuscript = doc.payload.data.pagesList[0];
  if (!manuscript) throw new Error("저장한 페이지가 없습니다.");
  const layer = manuscript.elements.find(element => element.bg3dScene);
  if (!layer?.bg3dScene) throw new Error("원고에 삽입된 3D 배경 레이어가 없습니다.");
  expect(layer.src).toMatch(/^data:image\/png;base64,/u);
  if (imagePath) await writeFile(imagePath, Buffer.from(layer.src.slice(layer.src.indexOf(",") + 1), "base64"));
  const expectedPage = { id: manuscript.id, elements: manuscript.elements.map(({ id }) => ({ id })) };
  return { id: layer.id, imageHash: sha(layer.src), scene: layer.bg3dScene, expectedPage };
}

test.use({ hasTouch: true, viewport: desktop, locale: "ko-KR" });
for (const shot of shots) {
  test(`${shot.label} 세부 구도를 배치하고 같은 원고에서 원본을 다시 연다`, async ({ page, baseURL }, info) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const { prepare, assertClean } = createStudioStageJourney(baseURL, false);
    await prepare(page, `/studio/draft/environment-detail-${shot.model}?workspace=draw`);
    const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
    const viewport = dialog.getByTestId("studio-bg3d-viewport");
    await openEditor(page, dialog);
    await selectStudioBg3dTaskTab(dialog, "models", 60_000);
    await dialog.getByLabel("3D 모델 라이브러리 검색").fill(shot.label);
    const addModel = button(dialog, shot.label + " 장면에 추가");
    await expect(addModel).toBeEnabled();
    await addModel.focus();
    await expect(addModel).toBeFocused();
    const [model] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/" + shot.model + ".glb")),
      page.keyboard.press("Enter"),
    ]);
    expect(model.status()).toBe(200);
    // 큰 GLB는 DevTools 응답 버퍼에서 제거될 수 있다. 작업 화면이 받은 바로 그 URL의 원본과 저장된 첨부 해시를 대조한다.
    const source = await page.request.get(model.url());
    expect(source.status()).toBe(200);
    const assetHash = "sha256:" + sha(await source.body());
    await source.dispose();
    const canvas = viewport.locator("canvas:visible").first();
    await expect(canvas).toBeVisible();
    const bounds = await canvas.boundingBox();
    if (!bounds) throw new Error("3D 캔버스가 열리지 않았습니다.");
    await expect(dialog.getByText(/포인터.*배치|클릭.*배치|클릭.*놓|배치 미리보기/).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await viewport.click({ position: { x: Math.round(bounds.width * .50), y: Math.round(bounds.height * .58) } });
    await expect(viewport).toHaveAttribute("data-studio-bg3d-viewport-selected-ids", /.+/u, { timeout: 60_000 });
    await expect(viewport.getByRole("button", { name: "선택한 공간의 추천 구도 적용", exact: true })).toBeVisible({ timeout: 30_000 });
    const lens = await openLens(dialog);
    const suggested = viewport.getByRole("button", { name: "선택한 공간의 추천 구도 적용", exact: true });
    await expect(suggested).toBeInViewport({ ratio: 1, timeout: 30_000 });
    await expect(lens).toHaveText(angle(shot.wide));
    await page.screenshot({ path: info.outputPath("wide.png") });
    await suggested.click();
    await expect(lens).toHaveText(angle(shot.wide));
    const detail = button(dialog, "세부 구도 적용 · " + shot.subject);
    if (shot.model === "coastal_signal_station") await page.setViewportSize({ width: 390, height: 844 });
    await expect(detail).toBeVisible();
    await detail.scrollIntoViewIfNeeded();
    await expect(detail).toBeInViewport({ ratio: 1 });
    const hit = await detail.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { width, height, atCenter: el.contains(document.elementFromPoint(x + width / 2, y + height / 2)) };
    });
    expect(hit.width).toBeGreaterThanOrEqual(44);
    expect(hit.height).toBeGreaterThanOrEqual(44);
    expect(hit.atCenter).toBe(true);
    await page.screenshot({ path: info.outputPath("detail-tools.png") });
    await detail.tap();
    if (shot.model === "coastal_signal_station") await page.setViewportSize(desktop);
    await expect(lens).toHaveText(angle(shot.detail));
    await (await studioBg3dSceneHistoryControl(dialog, "undo")).click();
    await expect(lens).toHaveText(angle(shot.wide));
    await (await studioBg3dSceneHistoryControl(dialog, "redo")).click();
    await expect(lens).toHaveText(angle(shot.detail));
    const engine = await canvas.getAttribute("data-engine");
    await viewport.screenshot({ path: info.outputPath("detail.png") });
    await button(dialog, "컬러 배경 추가").press("Enter");
    await dialog.waitFor({ state: "hidden", timeout: 120_000 });
    const saved = await readSavedLayer(page, info.outputPath("inserted.png"));
    expect(saved.scene.camera.fovDegrees).toBe(shot.detail);
    expect(saved.scene.attachments.map(asset => asset.hash)).toEqual([assetHash]);
    expect(saved.scene.nodes.filter(node => node.kind === "model").map(node => node.name)).toEqual([shot.label + " 1"]);
    await page.keyboard.press("ControlOrMeta+s");
    await page.locator('[data-studio-save-dot-state="saved"]').first().waitFor({ state: "attached", timeout: 60_000 });
    await page.reload({ waitUntil: "commit" });
    await page.locator('[data-studio-canvas-input-state="ready"]:visible').first().waitFor({ timeout: 120_000 });
    await waitForStudioPageRestored(page, saved.expectedPage);
    expect(await readSavedLayer(page)).toEqual(saved);
    await openStudioLayerNavigator(page, 50_000);
    const row = page.getByRole("tree", { name: "레이어 트리" }).locator(`[id="studio-layer-${saved.id}"]`);
    // 좁은 행은 왼쪽 끝이 순서 바꾸기 손잡이라서, 사람이 고르듯 레이어 이름을 누른다.
    await row.locator("[data-studio-layer-name-cell]").click();
    if (!await row.isVisible()) await openStudioLayerNavigator(page, 50_000);
    await expect(row).toHaveAttribute("aria-selected", "true");
    await openEditor(page, dialog);
    await expect(button(dialog, "3D 배경 업데이트")).toBeVisible();
    await expect(await openLens(dialog)).toHaveText(angle(shot.detail));
    await viewport.screenshot({ path: info.outputPath("reopened.png") });
    await writeFile(info.outputPath("verified.json"), JSON.stringify({ ...shot, hit, engine, saved, errors }, null, 2));
    expect(errors).toEqual([]);
    assertClean();
  });
}
