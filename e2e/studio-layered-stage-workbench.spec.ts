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
async function overflow(page: Page) {
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
}

async function openWorkbenchSection(workbench: Locator, title: string) {
  const summary = workbench.getByText(title, { exact: true });
  if (!await summary.evaluate((node) => node.closest("details")?.open === true)) await summary.click();
}

test("실제 이미지 계약과 브러시·PSD·PNG·계정 저장을 데스크톱/모바일에서 검증한다", async ({ page }, testInfo) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  const requests = await fixtureApi(page);
  await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
  const workbench = page.locator("[data-layered-stage-workbench]");
  await expect(workbench).toBeVisible();
  await openWorkbenchSection(workbench, "AI로 이어 그리기");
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
  await openWorkbenchSection(workbench, "새 캐릭터");
  await workbench.getByLabel("새 캐릭터 이름").fill("엘리아");
  await workbench.getByLabel("새 캐릭터 외형과 성격 설명").fill("금빛 머리와 황실 기사단 제복");
  await workbench.getByRole("button", { name: "3구도 시트 생성", exact: true }).click();
  await expect(workbench.getByText("엘리아 · 6/6 이미지 전달")).toBeVisible();
  await expect(workbench.getByRole("img")).toHaveCount(6);
  await openWorkbenchSection(workbench, "내보내기");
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
  const storage = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    for await (const name of root.keys()) names.push(name);
    return { opfs: names, indexedDb: (await indexedDB.databases()).map((entry) => entry.name) };
  });
  expect(storage.opfs).toEqual(expect.arrayContaining(["toonstudio-studio-assets", "toonstudio-studio-sqlite"]));
  expect(storage.indexedDb).not.toContain("toonstudio-layered-stage-db");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(workbench.getByText("레이어 (6)")).toBeVisible();
  await expect(workbench.getByText("엘리아 · 6/6 이미지 전달")).toBeVisible();
  await openWorkbenchSection(workbench, "내보내기");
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
  await openWorkbenchSection(workbench, "AI로 이어 그리기");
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
  await openWorkbenchSection(workbench, "내보내기");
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

for (const edited of [false, true]) {
  test(`다른 탭의 저장소 사용 중 ${edited ? "미저장 PSD를 보관하고 다시 열어 원본을 복원한다" : "소유권 해제 뒤 명시적으로 재시도한다"}`, async ({ page }) => {
    await fixtureApi(page);
    await page.goto("/studio/generate");
    const first = page.locator("[data-layered-stage-workbench]");
    await expect(first.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    await first.getByRole("button", { name: "새 레이어", exact: true }).click();
    await first.getByRole("button", { name: "새 레이어", exact: true }).click();
    await expect(first.getByText("레이어 (6)")).toBeVisible();
    await expect(first.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    const secondPage = await page.context().newPage();
    try {
      await fixtureApi(secondPage);
      await secondPage.goto("/studio/generate");
      const second = secondPage.locator("[data-layered-stage-workbench]");
      await expect(second.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장 확인 필요");
      await expect(second.getByRole("alert")).toContainText("다른 Studio 탭이 로컬 저장소를 사용 중이에요");
      await expect(second.getByRole("alert")).not.toContainText("DedicatedWorker");
      if (edited) {
        await second.getByRole("button", { name: "새 레이어", exact: true }).click();
        await expect(second.getByText("레이어 (5)")).toBeVisible();
        await expect(second.getByRole("button", { name: "저장소 다시 확인", exact: true })).toBeDisabled();
        await openWorkbenchSection(second, "내보내기");
        const [download] = await Promise.all([
          secondPage.waitForEvent("download"), second.getByRole("button", { name: "레이어 PSD", exact: true }).click(),
        ]);
        expect(decodeLayeredPsdOrPsb(await bytesFromDownload(download)).layers).toHaveLength(5);
        await expect(second.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장 확인 필요");
      } else {
        await expect(second.getByRole("button", { name: "저장소 다시 확인", exact: true })).toBeEnabled();
      }
      await expect(first.getByText("레이어 (6)")).toBeVisible();
      await expect(first.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
      await page.close();
      if (edited) await secondPage.reload();
      else await second.getByRole("button", { name: "저장소 다시 확인", exact: true }).click();
      await expect(second.getByText("레이어 (6)")).toBeVisible();
      await expect(second.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
      await expect(second.getByRole("alert")).toHaveCount(0);
    } finally { await secondPage.close(); }
  });
}

test("이전 기기 원고는 명시적 가져오기 뒤 공통 저장소에 기록하고 원본 DB를 보존한다", async ({ page }) => {
  await fixtureApi(page);
  await page.goto("/studio/generate");
  const workbench = page.locator("[data-layered-stage-workbench]");
  await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
  await page.evaluate(async (actorId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("toonstudio-layered-stage-db", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("documents");
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("documents", "readwrite");
        tx.objectStore("documents").put({
          version: 2, documentId: "local-layered-document", storageRevision: crypto.randomUUID(), title: "이전 원고 복구 검사",
          canvasWidth: 1, canvasHeight: 1, activeStage: "lineart", activeLayerId: "legacy-ink", selectedCharacterId: null,
          storedQuality: "high", lastSavedAtIso: "2026-12-08T00:00:00.000Z", characters: [],
          layers: [{ kind: "raster", id: "legacy-ink", parentId: null, name: "보존할 이전 픽셀", stage: "lineart", visible: true,
            opacity: 1, blendMode: "normal", x: 0, y: 0, width: 1, height: 1, rgbaBuffer: Uint8Array.of(17, 34, 51, 255).buffer,
            characterId: null, commercialRights: null }],
        }, JSON.stringify(["scoped-document", actorId, "local-layered-document"]));
        tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, actor.id);
  await page.reload();
  await expect(workbench.getByText("레이어 (4)")).toBeVisible();
  await workbench.getByRole("button", { name: "이전 기기 원고 가져오기", exact: true }).click();
  await expect(workbench.getByText("레이어 (1)")).toBeVisible();
  await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
  const originalTitle = await page.evaluate(async (actorId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("toonstudio-layered-stage-db"); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<string>((resolve, reject) => {
        const request = db.transaction("documents", "readonly").objectStore("documents").get(JSON.stringify(["scoped-document", actorId, "local-layered-document"]));
        request.onsuccess = () => resolve(request.result.title); request.onerror = () => reject(request.error);
      });
    } finally { db.close(); }
  }, actor.id);
  expect(originalTitle).toBe("이전 원고 복구 검사");
  await page.reload();
  await expect(workbench.getByText("레이어 (1)")).toBeVisible();
  await openWorkbenchSection(workbench, "내보내기");
  const [download] = await Promise.all([page.waitForEvent("download"), workbench.getByRole("button", { name: "레이어 PSD", exact: true }).click()]);
  const restored = decodeLayeredPsdOrPsb(await bytesFromDownload(download));
  expect([...restored.compositeRgba]).toEqual([17, 34, 51, 255]);
});
