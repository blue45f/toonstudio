import { expect, test, type Download, type Locator, type Page } from "@playwright/test";
import { layeredStageCharacterSheetRequestSchema, regionGenerationRequestSchema } from "@toonstudio/contracts/layered-stage-pipeline";
import { decodeLayeredPsdOrPsb, encodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import { LAYERED_TEST_STATUS, layeredTestAsset, layeredTestResult } from "../tests/fixtures/layered-stage";

const actor = { id: "layered-artist-a", name: "레이어 작가", email: "layered@example.test", image: null, role: "creator" };
const emptyLibrary = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };

async function fixtureApi(page: Page, options?: { readonly configured?: boolean; readonly guest?: boolean }) {
  const requests: unknown[] = [];
  await page.addInitScript(({ user, guest }) => {
    if (!guest) sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user }));
  }, { user: actor, guest: options?.guest ?? false });
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = { items: [], projects: [], models: [], assets: [], providers: [], hasMore: false, nextCursor: null };
    if (path.endsWith("/auth/session")) body = options?.guest ? { authenticated: false, user: null } : { authenticated: true, user: actor };
    else if (path.endsWith("/me")) body = { ...emptyLibrary, profile: { ...actor, avatar: null, bio: null, regionSettings: null } };
    else if (path.endsWith("/me/merge")) body = { ...emptyLibrary, collectionIdMap: {} };
    else if (path.endsWith("/production/inbox")) body = { items: [], counts: { dueToday: 0, inProgress: 0, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 } };
    else if (path.endsWith("/layered-stage/status")) body = { ...LAYERED_TEST_STATUS, configured: options?.configured ?? true };
    else if (path.endsWith("/layered-stage/region-generate")) {
      const request = regionGenerationRequestSchema.parse(route.request().postDataJSON());
      expect(route.request().headers()["idempotency-key"]).toBe(request.requestId);
      expect(route.request().headers()["x-toonstudio-csrf"]).toBe("1");
      requests.push(request);
      body = layeredTestResult(request.requestId, request.targetStages.map((stage) =>
        layeredTestAsset({ id: "region-" + stage, stage })));
    } else if (path.endsWith("/layered-stage/character-sheet")) {
      const request = layeredStageCharacterSheetRequestSchema.parse(route.request().postDataJSON());
      requests.push(request);
      body = layeredTestResult(request.requestId, (["front", "side", "back"] as const).flatMap((view) =>
        (["lineart", "color"] as const).map((modality) => layeredTestAsset({
          id: "character-" + view + "-" + modality, view, modality, stage: modality === "color" ? "coloring" : "lineart",
        }))));
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  const onboarding = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }) });
  await page.addLocatorHandler(onboarding, async () => {
    await onboarding.locator('button[aria-label="나중에 설정"]').click();
  });
  return requests;
}
async function bytesFromDownload(download: Download): Promise<Uint8Array> {
  const stream = await download.createReadStream();
  if (!stream) throw new Error("The downloaded file has no data stream.");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return new Uint8Array(Buffer.concat(chunks));
}
async function showExportControls(workbench: Locator) {
  const button = workbench.getByRole("button", { name: "레이어 PSD", exact: true });
  if (!(await button.isVisible())) await workbench.getByText("내보내기", { exact: true }).click();
  await expect(button).toBeVisible();
}
async function overflow(page: Page) {
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
}

test("실제 이미지 계약과 브러시·PSD·PNG·계정 저장을 데스크톱/모바일에서 검증한다", async ({ page }, testInfo) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  const requests = await fixtureApi(page);
  await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
  const workbench = page.locator("[data-layered-stage-workbench]");
  await expect(workbench).toBeVisible();
  await workbench.getByText("AI로 이어 그리기", { exact: true }).click();
  const generate = workbench.getByRole("button", { name: /선화\+채색 동시/u });
  await expect(generate).toBeEnabled();
  await overflow(page);
  const canvas = workbench.getByLabel("4단계 웹툰 레이어 작화 캔버스");
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("The drawing canvas is not visible.");
  await page.mouse.move(box.x + 8, box.y + box.height - 16);
  await page.mouse.down();
  await page.mouse.move(box.x + 24, box.y + box.height - 16, { steps: 6 });
  await expect.poll(() => workbench.locator("[data-layered-stroke-preview]").evaluate((node) => {
    if (!(node instanceof HTMLCanvasElement)) return false;
    const data = node.getContext("2d")?.getImageData(0, 0, node.width, node.height).data;
    return data?.some((value, index) => index % 4 === 3 && value > 0) ?? false;
  })).toBe(true);
  await page.mouse.up();
  await generate.click();
  await expect(workbench.getByText("레이어 (6)")).toBeVisible();
  expect(requests[0]).not.toHaveProperty("planAtGeneration");
  expect(requests[0]).not.toHaveProperty("userId");
  await workbench.getByText("새 캐릭터", { exact: true }).click();
  await workbench.getByLabel("새 캐릭터 이름").fill("엘리아");
  await workbench.getByLabel("새 캐릭터 외형과 성격 설명").fill("금빛 머리와 황실 기사단 제복");
  await workbench.getByRole("button", { name: "3구도 시트 생성", exact: true }).click();
  await expect(workbench.getByText("엘리아 · 6/6 이미지 전달")).toBeVisible();
  await expect(workbench.getByRole("img")).toHaveCount(6);
  await showExportControls(workbench);
  const [psdDownload] = await Promise.all([
    page.waitForEvent("download"), workbench.getByRole("button", { name: "레이어 PSD", exact: true }).click(),
  ]);
  const psd = decodeLayeredPsdOrPsb(await bytesFromDownload(psdDownload));
  expect(psd.canvasWidth).toBe(512);
  expect(psd.layers.filter((layer) => layer.kind === "raster")).toHaveLength(6);
  const sketch = psd.layers.find((layer) => layer.kind === "raster" && layer.name === "스케치");
  if (!sketch || sketch.kind !== "raster") throw new Error("저장된 스케치 레이어가 없어요.");
  const strokeBounds = {
    left: Math.max(0, Math.floor(8 * psd.canvasWidth / box.width) - 12),
    right: Math.ceil(24 * psd.canvasWidth / box.width) + 12,
    top: Math.floor((box.height - 16) * psd.canvasHeight / box.height) - 12,
    bottom: Math.ceil((box.height - 16) * psd.canvasHeight / box.height) + 12,
  };
  const storedInk: { readonly x: number; readonly y: number }[] = [];
  for (let pixel = 0; pixel < sketch.width * sketch.height; pixel += 1) {
    if ((sketch.rgba[pixel * 4 + 3] ?? 0) > 0) storedInk.push({ x: sketch.left + pixel % sketch.width, y: sketch.top + Math.floor(pixel / sketch.width) });
  }
  expect(storedInk.length).toBeGreaterThan(0);
  expect(storedInk.every((pixel) => pixel.x >= strokeBounds.left && pixel.x <= strokeBounds.right
    && pixel.y >= strokeBounds.top && pixel.y <= strokeBounds.bottom)).toBe(true);
  await workbench.getByRole("button", { name: "전후 비교", exact: true }).click();
  const [pngDownload] = await Promise.all([
    page.waitForEvent("download"), workbench.getByRole("button", { name: "PNG 저장", exact: true }).click(),
  ]);
  const pngBase64 = Buffer.from(await bytesFromDownload(pngDownload)).toString("base64");
  const pixels = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    try {
      const target = document.createElement("canvas"); target.width = image.width; target.height = image.height;
      const context = target.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      context.drawImage(image, 0, 0);
      return { border: [...context.getImageData(64, 36, 1, 1).data], finalArt: [...context.getImageData(128, 256, 1, 1).data] };
    } finally { image.close(); }
  }, pngBase64);
  expect(pixels.border[3]).toBe(0);
  expect(pixels.finalArt).toEqual([255, 0, 0, 255]);
  await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(workbench.getByText("레이어 (6)")).toBeVisible();
  await expect(workbench.getByText("엘리아 · 6/6 이미지 전달")).toBeVisible();
  await showExportControls(workbench);
  const [restoredDownload] = await Promise.all([
    page.waitForEvent("download"), workbench.getByRole("button", { name: "레이어 PSD", exact: true }).click(),
  ]);
  const restored = decodeLayeredPsdOrPsb(await bytesFromDownload(restoredDownload));
  const restoredSketch = restored.layers.find((layer) => layer.kind === "raster" && layer.name === "스케치");
  if (!restoredSketch || restoredSketch.kind !== "raster") throw new Error("다시 연 원고의 스케치 레이어가 없어요.");
  expect({ left: restoredSketch.left, top: restoredSketch.top, width: restoredSketch.width, height: restoredSketch.height })
    .toEqual({ left: sketch.left, top: sketch.top, width: sketch.width, height: sketch.height });
  expect(Buffer.from(restoredSketch.rgba).equals(Buffer.from(sketch.rgba))).toBe(true);
  await workbench.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("layered-desktop-1440.png") });
  await page.setViewportSize({ width: 375, height: 812 });
  await overflow(page);
  await workbench.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("layered-mobile-375.png") });
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("가져온 폴더·가시성·순서는 화면과 다시 저장한 PSD에서 같고 미설정 생성은 잠긴다", async ({ page }) => {
  await fixtureApi(page, { configured: false });
  await page.goto("/studio/generate");
  const workbench = page.locator("[data-layered-stage-workbench]");
  await workbench.getByText("AI로 이어 그리기", { exact: true }).click();
  await expect(workbench.getByRole("button", { name: /선화\+채색 동시/u })).toBeDisabled();
  await expect(workbench.getByRole("button", { name: "가져오기", exact: true })).toBeEnabled();
  const input = encodeLayeredPsdOrPsb({ format: "psd", canvasWidth: 3, canvasHeight: 2, layers: [
    { kind: "folder", id: "folder", name: "숨김 스케치", visible: false, opacity: 0.5, children: [
      { kind: "raster", id: "inside", name: "폴더 안 선화", visible: true, opacity: 1, x: 1, y: 0, width: 1, height: 1,
        rgba: Uint8Array.from([255, 0, 0, 255]) },
    ] },
    { kind: "raster", id: "outside", name: "배경 아래", visible: true, opacity: 1, x: 0, y: 1, width: 1, height: 1,
      rgba: Uint8Array.from([0, 0, 255, 255]) },
  ] });
  const [fileChooser] = await Promise.all([
    page.waitForEvent("filechooser"), workbench.getByRole("button", { name: "가져오기", exact: true }).click(),
  ]);
  await fileChooser.setFiles({ name: "폴더-원고.psd", mimeType: "application/octet-stream", buffer: Buffer.from(input) });
  await expect(workbench.getByText("레이어 (2)")).toBeVisible();
  await expect(workbench.getByRole("listitem")).toHaveCount(3);
  await showExportControls(workbench);
  const [download] = await Promise.all([
    page.waitForEvent("download"), workbench.getByRole("button", { name: "레이어 PSD", exact: true }).click(),
  ]);
  const result = decodeLayeredPsdOrPsb(await bytesFromDownload(download));
  expect(result.layers.map((layer) => layer.name)).toEqual(["숨김 스케치", "폴더 안 선화", "배경 아래"]);
  expect(result.layers[0]?.visible).toBe(false);
  expect(result.layers[0]?.opacity).toBeCloseTo(0.5, 2);
  expect(result.layers[1]?.parentId).toBe(result.layers[0]?.id);
  expect(result.canvasWidth).toBe(3);
  expect(result.canvasHeight).toBe(2);
});

test("기기 작화의 분리·명암 결과를 명시 적용한 뒤 개별 PNG·원고 PSD·실행 취소를 확인한다", async ({ page, baseURL }, testInfo) => {
  test.setTimeout(180_000);
  await page.route(url => /^https?:$/u.test(url.protocol) && url.origin !== baseURL, route => route.abort());
  const requests = await fixtureApi(page, { configured: false });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
  const workbench = page.locator("[data-layered-stage-workbench]");
  const saved = workbench.getByRole("status", { name: "원고 저장 상태" });
  const panel = workbench.getByRole("group", { name: "기기에서 작화", exact: true });
  const preview = panel.getByRole("button", { name: "결과 미리보기", exact: true });
  const apply = panel.getByRole("button", { name: "원고에 새 레이어로 적용", exact: true });
  const source = panel.getByRole("combobox", { name: "입력", exact: true });
  const exportArtwork = async (format: "PSD" | "PNG") => {
    const menu = workbench.locator("summary").filter({ hasText: /^내보내기$/u });
    if (await menu.locator("..").getAttribute("open") === null) await menu.click();
    const button = workbench.getByRole("button", { name: format === "PSD" ? /^레이어 PSD/u : "PNG 저장" });
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    return bytesFromDownload(download);
  };
  const width = 128, height = 96;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const subject = (x - 64) ** 2 + (y - 48) ** 2 < 29 ** 2;
      rgba.set(x < 8 ? [0, 0, 0, 0] : subject ? [144, 64, 36, 255] : [221, 218, 176, 255], (y * width + x) * 4);
    }
  }
  const input = encodeLayeredPsdOrPsb({ format: "psd", canvasWidth: width, canvasHeight: height, layers: [
    { kind: "raster", id: "source", name: "작화 원본", visible: true, opacity: 1, x: 0, y: 0, width, height, rgba },
  ] });
  const [fileChooser] = await Promise.all([
    page.waitForEvent("filechooser"), workbench.getByRole("button", { name: /^(원고·PSD 가져오기|가져오기)$/u }).click(),
  ]);
  await fileChooser.setFiles({ name: "작화-원본.psd", mimeType: "application/octet-stream", buffer: Buffer.from(input) });
  await expect(workbench.getByRole("heading", { name: "레이어 (1)", exact: true })).toBeVisible();
  await expect(saved).toContainText("자동 저장됨");
  const originalPng = await exportArtwork("PNG");
  await workbench.getByRole("button", { name: "기기에서 작화", exact: true }).click();
  const split = panel.getByRole("checkbox", { name: "인물·배경 함께 분리" });
  await expect(split).not.toBeChecked();
  await preview.click();
  await expect(panel.getByText(/4개 레이어/u)).toBeVisible();
  await expect(panel.getByText("적용 위치 (64, 36) · 64 × 60 px")).toBeVisible();
  await split.check();
  await expect(apply).toBeHidden();
  await source.selectOption("canvas");
  await preview.click();
  await expect(panel.getByText(/8개 레이어/u)).toBeVisible();
  await expect(panel.getByText("적용 위치 (0, 0) · 128 × 96 px")).toBeVisible();
  await expect(workbench.getByRole("heading", { name: "레이어 (1)", exact: true })).toBeVisible();
  await panel.getByText("레이어별 PNG 저장", { exact: true }).click();
  await expect(panel.getByRole("link", { name: / PNG$/u })).toHaveCount(8);
  const [layerDownload] = await Promise.all([
    page.waitForEvent("download"), panel.getByRole("link", { name: "전경 · 밑색 PNG", exact: true }).click(),
  ]);
  const individual = Buffer.from(await bytesFromDownload(layerDownload));
  expect(individual.toString("ascii", 12, 16)).toBe("IHDR");
  expect([individual.readUInt32BE(16), individual.readUInt32BE(20)]).toEqual([width, height]);
  await overflow(page);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("illustration-layer-options-desktop.png") });
  await page.setViewportSize({ width: 375, height: 812 });
  await overflow(page);
  await expect(split).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("illustration-layer-options-mobile.png") });

  await apply.click();
  await expect(workbench.getByRole("heading", { name: "레이어 (9)", exact: true })).toBeVisible();
  await expect(saved).toContainText("자동 저장됨");
  const separated = decodeLayeredPsdOrPsb(await exportArtwork("PSD"));
  const group = separated.layers.find(layer => layer.kind === "folder" && layer.name === "레이어 분리");
  expect(group).toBeDefined();
  const splitLayers = separated.layers.filter(layer => layer.parentId === group?.id);
  expect(splitLayers.map(layer => layer.name)).toEqual(["전경", "배경"].flatMap(part =>
    ["선화", "하이라이트", "음영", "밑색"].map(tone => part + " · " + tone)));
  expect(separated.layers.find(layer => layer.name === "작화 원본")).toMatchObject({ kind: "raster", rgba });
  const appliedPng = await exportArtwork("PNG");
  const samples = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("PNG를 검사할 캔버스가 없어요.");
      context.drawImage(bitmap, 0, 0);
      return [[0, 0], [12, 12], [64, 48]].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
    } finally { bitmap.close(); }
  }, Buffer.from(appliedPng).toString("base64"));
  expect(samples).toEqual([[0, 0, 0, 0], [221, 218, 176, 255], [144, 64, 36, 255]]);
  const undo = workbench.getByRole("button", { name: "실행 취소", exact: true });
  await undo.click();
  await expect(workbench.getByRole("heading", { name: "레이어 (1)", exact: true })).toBeVisible();
  await expect(saved).toContainText("자동 저장됨");
  expect(await exportArtwork("PNG")).toEqual(originalPng);

  await panel.getByRole("combobox", { name: "도구", exact: true }).selectOption("shading");
  await source.selectOption("canvas");
  await preview.click();
  await expect(panel.getByRole("img", { name: "명암 넣기" })).toBeVisible();
  const softPreview = await panel.getByRole("img", { name: "명암 넣기" }).getAttribute("src");
  await panel.getByRole("slider", { name: "광원 방향" }).fill("180");
  await panel.getByRole("combobox", { name: "그림자 표현", exact: true }).selectOption("cel");
  await expect(apply).toBeHidden();
  await preview.click();
  await expect(panel.getByRole("img", { name: "명암 넣기" })).not.toHaveAttribute("src", softPreview ?? "");
  await apply.click();
  await expect(workbench.getByRole("heading", { name: "레이어 (4)", exact: true })).toBeVisible();
  await expect(saved).toContainText("자동 저장됨");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(workbench.getByRole("heading", { name: "레이어 (4)", exact: true })).toBeVisible();
  const shaded = decodeLayeredPsdOrPsb(await exportArtwork("PSD"));
  expect(shaded.layers.filter(layer => layer.name === "빛" || layer.name === "그림자")
    .map(layer => [layer.name, layer.blendMode])).toEqual([["빛", "screen"], ["그림자", "multiply"]]);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test("같은 계정의 두 탭은 서로의 편집을 덮지 않고 충돌 원고도 PSD로 보관한다", async ({ page }) => {
  test.setTimeout(240_000);
  await fixtureApi(page);
  await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
  const first = page.locator("[data-layered-stage-workbench]");
  // 개발 모듈을 처음 불러오는 시간과 실제 자동 저장 확인 시간을 분리한다.
  await expect(first).toBeVisible({ timeout: 120_000 });
  await expect(first.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
  const secondPage = await page.context().newPage();
  try {
    await fixtureApi(secondPage);
    await secondPage.goto("/studio/generate", { waitUntil: "domcontentloaded" });
    const second = secondPage.locator("[data-layered-stage-workbench]");
    await expect(second).toBeVisible({ timeout: 120_000 });
    // OPFS는 한 탭만 소유한다. 두 번째 탭이 락을 빼앗거나 빈 원고를 저장해서는 안 된다.
    await expect(second.getByText(/다른 탭이 원고 저장소를 사용 중이에요/u)).toBeVisible();
    await expect(first.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    // 첫 편집본을 열어 둔 채 실제 세션 종료 경로로 저장소만 양도해, 이후의 오래된 편집본도 검증한다.
    await page.evaluate(async () => {
      const url = "/src/domains/creator/workspace/local-database-runtime.ts";
      const runtime: typeof import("../apps/web/src/domains/creator/workspace/local-database-runtime") = await import(url);
      await runtime.closeStudioLocalDatabaseRuntime();
    });
    await second.getByRole("button", { name: "저장소 다시 확인", exact: true }).click();
    await expect(second.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    await second.getByRole("button", { name: "새 레이어", exact: true }).click();
    await second.getByRole("button", { name: "새 레이어", exact: true }).click();
    await expect(second.getByText("레이어 (6)")).toBeVisible();
    await expect(second.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    await secondPage.close();
    await first.getByRole("button", { name: "새 레이어", exact: true }).click();
    await expect(first.getByText(/다른 탭에서 원고가 바뀌어 자동 저장을 멈췄어요/u)).toBeVisible();
    await expect(first.getByText("레이어 (5)")).toBeVisible();
    await expect(first.getByRole("button", { name: "저장소 다시 확인", exact: true })).toBeDisabled();
    await showExportControls(first);
    const [download] = await Promise.all([
      page.waitForEvent("download"), first.getByRole("button", { name: "레이어 PSD", exact: true }).click(),
    ]);
    expect(decodeLayeredPsdOrPsb(await bytesFromDownload(download)).layers).toHaveLength(5);
    await page.reload();
    await expect(first.getByText("레이어 (6)")).toBeVisible();
  } finally { if (!secondPage.isClosed()) await secondPage.close(); }
});
