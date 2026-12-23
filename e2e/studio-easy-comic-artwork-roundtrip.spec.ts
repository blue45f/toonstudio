import { randomUUID } from "node:crypto";

import { expect, type Download, type Locator, type Page, type TestInfo } from "@playwright/test";
import { z } from "zod";


import { easyComicHandoffSchema, savedEasyComicProjectSchema } from "../apps/web/src/domains/creator/easy-comic/easy-comic-project-model";
import { LAYERED_TEST_STATUS } from "../tests/fixtures/layered-stage";

import { test } from "./fixtures/studio-durable-test";

// 서버 상태와 인증만 fixture로 대체한다. 작품 생성, SVG/PNG, 브러시, SQLite·OPFS와 인계 저장소, 저장과 복귀는 실제 제품 코드다.
// WebKit 영속 컨텍스트끼리 같은 출처의 OPFS를 공유해도 모의 계정의 원고는 겹치지 않는다.
const ACTOR = { id: `comic-artwork-artist-${randomUUID()}`, name: "원고 인계 검증 작가", email: "comic-artwork@example.test", image: null, role: "creator" };
const EMPTY_LIBRARY = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
const DIALOGUE = "왕복인계대사보존검증";
const CAPTION = "원본메모보존";
const CHARACTER = "왕복주인공";
const SOURCE_PANEL_INDEX = 1;

interface Observations {
  readonly pageErrors: string[];
  readonly consoleErrors: string[];
  readonly forbiddenRequests: string[];
  readonly evidence: Record<string, unknown>;
}
const assetSchema = z.object({
  id: z.string(), mime: z.literal("image/png"), width: z.number().int(), height: z.number().int(),
  sha256: z.string(), byteLength: z.number().int().positive(), base64: z.string(),
});
const artworkSchema = z.object({
  documentId: z.string(), title: z.string(), storageRevision: z.string(), canvasWidth: z.number(), canvasHeight: z.number(),
  easyComicOrigin: easyComicHandoffSchema.shape.origin.optional(),
  layers: z.array(z.object({
    id: z.string(), kind: z.enum(["raster", "folder"]), parentId: z.string().nullable(), name: z.string(), stage: z.string(),
    sourceAssetId: z.string().optional(), visible: z.boolean(), opacity: z.number(), blendMode: z.string(),
    width: z.number().optional(), height: z.number().optional(),
    rgbaBytes: z.number(), rgbaSha256: z.string().nullable(), nontransparentPixels: z.number(),
  })),
});
interface Pixels { readonly width: number; readonly height: number; readonly rgbaBase64: string; }

async function installFixture(page: Page, observations: Observations): Promise<void> {
  await page.addInitScript((user) => sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user })), ACTOR);
  page.on("pageerror", (error) => observations.pageErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") observations.consoleErrors.push(message.text()); });
  await page.context().route("**/*", async (route) => {
    const request = route.request(); const url = new URL(request.url());
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    const modelFile = /\.(?:onnx|safetensors|tflite|gguf|bin)(?:$|\/)/u.test(url.pathname);
    const modelHost = /(?:^|\.)(?:huggingface\.co|hf\.co|replicate\.com|replicate\.delivery|fal\.ai|fal\.run|openai\.com|anthropic\.com)$/u.test(url.hostname);
    if (modelFile || modelHost || !local && !["GET", "HEAD"].includes(request.method())) {
      observations.forbiddenRequests.push(request.method() + " " + url.origin + url.pathname);
      await route.fulfill({ status: 403, contentType: "text/plain", body: "이 회귀에서는 외부 모델 실행을 허용하지 않습니다." }); return;
    }
    await route.continue();
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request(); const path = new URL(request.url()).pathname;
    if (/\/(?:studio-ai|ai|training|layered-stage|media-inference|inference|comfy|illustration|caption|vision)(?:\/|$)/u.test(path) && !["GET", "HEAD"].includes(request.method())) {
      observations.forbiddenRequests.push(request.method() + " " + path);
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "model_execution_disabled_in_test" }) }); return;
    }
    let body: unknown = { items: [], projects: [], models: [], assets: [], providers: [], hasMore: false, nextCursor: null };
    if (path.endsWith("/auth/session")) body = { authenticated: true, user: ACTOR };
    else if (path.endsWith("/me")) body = { ...EMPTY_LIBRARY, profile: { ...ACTOR, avatar: null, bio: null, regionSettings: null } };
    else if (path.endsWith("/me/merge")) body = { ...EMPTY_LIBRARY, collectionIdMap: {} };
    else if (path.endsWith("/production/inbox")) body = { items: [], counts: { dueToday: 0, inProgress: 0, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 } };
    else if (path.endsWith("/layered-stage/status")) body = { ...LAYERED_TEST_STATUS, configured: false, references: { ...LAYERED_TEST_STATUS.references, configured: false } };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  const onboarding = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }) });
  await page.addLocatorHandler(onboarding, async () => { await onboarding.locator('button[aria-label="나중에 설정"]').click(); });
}

/** 제품 저장 함수를 호출하지 않고 실제 IDB transaction이 끝난 데이터를 직접 읽는다. */
async function readStored(page: Page, database: string, storeName: string, key?: string): Promise<unknown> {
  return page.evaluate(async ({ database, storeName, key }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(database);
      request.onupgradeneeded = () => { request.transaction?.abort(); reject(new Error("검증할 저장소가 아직 없어요: " + database)); };
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(storeName, "readonly"); const store = tx.objectStore(storeName);
        const request = key === undefined ? store.getAll() : store.get(key); let value: unknown;
        request.onsuccess = () => { value = request.result; };
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => resolve(value); tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, { database, storeName, key });
}
// 실제 브라우저에서 현재 SQLite 보관함을 다시 읽는다. 화면 상태나 예전 IDB 프로젝트에 의존하지 않는다.
async function projects(page: Page) {
  const rows: unknown = await page.evaluate(async (actorId) => {
    const url = "/src/domains/creator/easy-comic/easy-comic-project-storage.ts";
    const storage: typeof import("../apps/web/src/domains/creator/easy-comic/easy-comic-project-storage") = await import(url);
    return storage.listEasyComicProjects(actorId);
  }, ACTOR.id);
  return z.array(savedEasyComicProjectSchema).parse(rows).filter((saved) => saved.actorId === ACTOR.id);
}
async function project(page: Page, projectId: string) {
  const found = (await projects(page)).find((saved) => saved.project.id === projectId);
  if (!found) throw new Error("저장한 작품을 보관함에서 찾을 수 없어요.");
  return found;
}
async function handoff(page: Page, handoffId: string) {
  return easyComicHandoffSchema.parse(await readStored(page, "toonstudio-easy-comic-db", "handoffs", JSON.stringify([ACTOR.id, handoffId])));
}

async function asset(page: Page, assetId: string) {
  const value = await page.evaluate(async ({ actorId, assetId }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open("toonstudio-easy-comic-db"); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    try {
      const raw: unknown = await new Promise((resolve, reject) => { const request = db.transaction("assets").objectStore("assets").get(JSON.stringify([actorId, assetId])); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      if (!raw || typeof raw !== "object" || !("bytes" in raw) || !(raw.bytes instanceof ArrayBuffer)) throw new Error("이미지 bytes가 별도 store에 없어요.");
      const bytes = new Uint8Array(raw.bytes); let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      return { ...raw, bytes: undefined, byteLength: bytes.length, base64: btoa(binary) };
    } finally { db.close(); }
  }, { actorId: ACTOR.id, assetId });
  return assetSchema.parse(value);
}

async function artwork(page: Page, documentId = "local-layered-document") {
  const raw = await page.evaluate(async ({ actorId, documentId }) => {
    const record = (value: unknown): Record<string, unknown> => {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("원고 저장 레코드가 올바르지 않아요.");
      return Object.fromEntries(Object.entries(value));
    };
    const url = "/src/domains/creator/generative/layered-stage-storage-and-psd.ts";
    const storage: typeof import("../apps/web/src/domains/creator/generative/layered-stage-storage-and-psd") = await import(url);
    const loaded = await storage.loadWorkbenchFromLocalDb(actorId, documentId);
    if (!loaded) throw new Error("저장된 원고를 찾을 수 없어요.");
    const document = record(storage.serializeWorkbench(loaded, loaded.lastSavedAtIso ?? new Date().toISOString()));
    if (!Array.isArray(document.layers)) throw new Error("원고의 레이어 목록이 없어요.");
    const layers = await Promise.all(document.layers.map(async (item: unknown) => {
      const layer = record(item); const pixels = layer.rgbaBuffer instanceof ArrayBuffer ? new Uint8Array(layer.rgbaBuffer) : null;
      const digest = pixels ? await crypto.subtle.digest("SHA-256", pixels) : null;
      return { id: layer.id, kind: layer.kind, parentId: layer.parentId, name: layer.name, stage: layer.stage, sourceAssetId: layer.sourceAssetId,
        visible: layer.visible, opacity: layer.opacity, blendMode: layer.blendMode, width: layer.width, height: layer.height,
        rgbaBytes: pixels?.length ?? 0, rgbaSha256: digest ? Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("") : null,
        nontransparentPixels: pixels?.reduce((sum, value, index) => sum + (index % 4 === 3 && value > 0 ? 1 : 0), 0) ?? 0 };
    }));
    return { documentId: document.documentId, title: document.title, canvasWidth: document.canvasWidth, canvasHeight: document.canvasHeight,
      storageRevision: document.storageRevision, easyComicOrigin: document.easyComicOrigin, layers };
  }, { actorId: ACTOR.id, documentId });
  return artworkSchema.parse(raw);
}

async function pngPixels(page: Page, base64: string): Promise<Pixels> {
  return page.evaluate(async (encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    try {
      const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true }); if (!context) throw new Error("픽셀 확인용 캔버스가 없어요.");
      context.drawImage(bitmap, 0, 0); const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let binary = ""; for (let offset = 0; offset < rgba.length; offset += 8192) binary += String.fromCharCode(...rgba.subarray(offset, offset + 8192));
      return { width: canvas.width, height: canvas.height, rgbaBase64: btoa(binary) };
    } finally { bitmap.close(); }
  }, base64);
}
function difference(left: Pixels, right: Pixels) {
  expect([left.width, left.height]).toEqual([right.width, right.height]);
  const actual = Buffer.from(left.rgbaBase64, "base64"); const expected = Buffer.from(right.rgbaBase64, "base64");
  expect(actual.length).toBe(expected.length); let maximum = 0; let changedPixels = 0;
  for (let offset = 0; offset < actual.length; offset += 4) {
    let delta = Math.abs(actual[offset + 3] - expected[offset + 3]);
    for (let channel = 0; channel < 3; channel += 1) delta = Math.max(delta, Math.abs(actual[offset + channel] * actual[offset + 3] - expected[offset + channel] * expected[offset + 3]) / 255);
    maximum = Math.max(maximum, delta); if (delta > 1) changedPixels += 1;
  }
  return { maximum, changedPixels };
}

/** 화면에 실제 표시된 SVG에서 편집 가능한 lettering만 제거한 독립 기준 그림이다. 제품 sceneOnly 렌더러를 호출하지 않는다. */
async function expectedScene(page: Page, image: Locator, sfxText: string): Promise<Pixels> {
  const src = await image.getAttribute("src"); if (!src) throw new Error("화면의 원본 컷 SVG가 없어요.");
  const png = await page.evaluate(async ({ src, dialogue, caption, sfxText }) => {
    const svg = new DOMParser().parseFromString(decodeURIComponent(src.slice(src.indexOf(",") + 1)), "image/svg+xml");
    if (svg.querySelector("parsererror")) throw new Error("원본 컷 SVG를 읽지 못했어요.");
    if (!svg.documentElement.getAttribute("aria-label")?.includes(dialogue)) throw new Error("수정한 대사가 원본 미리보기에 반영되지 않았어요.");
    const bubbles = [...svg.querySelectorAll("[data-bubble-style]")]; if (bubbles.length !== 1) throw new Error("원본 말풍선이 한 개가 아니에요.");
    for (const bubble of bubbles) bubble.remove();
    let captions = 0; let effects = 0;
    for (const text of svg.querySelectorAll("text")) {
      if (text.textContent?.includes(caption)) { text.closest("g")?.remove(); captions += 1; }
      else if (sfxText.trim() && text.textContent === sfxText.trim()) { text.closest("g")?.remove(); effects += 1; }
    }
    if (captions !== 1 || sfxText.trim() && effects !== 1) throw new Error("장면 메모 또는 효과음 레이어를 구분하지 못했어요.");
    svg.documentElement.setAttribute("aria-label", "장면 그림 기준");
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }); const url = URL.createObjectURL(blob);
    try {
      const image = new Image(); await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("기준 SVG를 그리지 못했어요.")); image.src = url; });
      const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d"); if (!context) throw new Error("장면 기준 캔버스가 없어요.");
      context.drawImage(image, 0, 0); return canvas.toDataURL("image/png").split(",")[1];
    } finally { URL.revokeObjectURL(url); }
  }, { src, dialogue: DIALOGUE, caption: CAPTION, sfxText });
  return pngPixels(page, png);
}

async function drawStroke(page: Page, workbench: Locator): Promise<void> {
  const canvas = workbench.getByLabel("4단계 웹툰 레이어 작화 캔버스", { exact: true });
  await canvas.scrollIntoViewIfNeeded(); const bounds = await canvas.boundingBox(); if (!bounds) throw new Error("작화 캔버스가 없어요.");
  await page.mouse.move(bounds.x + bounds.width * 0.16, bounds.y + bounds.height * 0.12); await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.46, bounds.y + bounds.height * 0.12, { steps: 12 });
  await expect.poll(() => workbench.locator("[data-layered-stroke-preview]").evaluate((node) => node instanceof HTMLCanvasElement
    && (node.getContext("2d")?.getImageData(0, 0, node.width, node.height).data.some((value, index) => index % 4 === 3 && value > 0) ?? false))).toBe(true);
  await page.mouse.up();
  await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
}
// 저장 상태는 작품 보관함 판을 닫아도 만화 아래에 늘 보인다.
async function comicReady(page: Page) { await expect(page.locator("main p[role=status]").filter({ hasText: "이 기기에 저장됨" })).toBeVisible(); }
/** 저장·새 작품·작품 열기는 머리의 더보기에서 여는 작품 보관함 판에 있다. */
async function withLibrary(page: Page, work: (library: Locator) => Promise<unknown>) {
  await page.locator("main .scene-head__more").click();
  await page.locator(".more-menu__item").filter({ hasText: /^작품 보관함$/u }).click();
  const library = page.getByRole("dialog", { name: "작품 보관함", exact: true });
  await expect(library).toBeVisible();
  await work(library);
  await comicReady(page);
  // 작품을 바꾸면 새 작업 화면이 열리며 판도 함께 닫힌다.
  if (await library.count()) await page.keyboard.press("Escape");
  await expect(library).toHaveCount(0);
}
const saveNow = (page: Page) => withLibrary(page, (library) => library.getByRole("button", { name: "지금 저장", exact: true }).click());
async function imageReady(image: Locator) {
  await expect.poll(() => image.evaluate((node) => node instanceof HTMLImageElement && node.complete && node.naturalWidth > 0 && node.naturalHeight > 0)).toBe(true);
}
async function screenshot(page: Page, target: Locator, testInfo: TestInfo, name: string) {
  await target.scrollIntoViewIfNeeded(); const path = testInfo.outputPath(name + ".png");
  await page.screenshot({ path, fullPage: false }); await testInfo.attach(name, { path, contentType: "image/png" });
}
async function downloadBytes(download: Download) {
  const stream = await download.createReadStream(); if (!stream) throw new Error("JSON 다운로드를 읽지 못했어요.");
  const chunks: Buffer[] = []; for await (const chunk of stream) chunks.push(Buffer.from(chunk)); return Buffer.concat(chunks);
}

test("쉬운 웹툰의 저장·컷 원고 왕복·재열기에서 픽셀과 원본 편집 정보를 보존한다", async ({ page }, testInfo) => {
  const observations: Observations = { pageErrors: [], consoleErrors: [], forbiddenRequests: [], evidence: {} };
  await installFixture(page, observations);
  try {
    // 기본 원고에도 실제 획을 남겨 컷 전용 문서가 기존 작업을 덮지 않았음을 확인한다.
    await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
    const workbench = page.locator("[data-layered-stage-workbench]");
    // 첫 개발 모듈 준비를 기다린 뒤 원고 저장은 기존 20초 제한으로 검사한다.
    await expect(workbench).toBeVisible({ timeout: 120_000 });
    await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    await drawStroke(page, workbench);
    await expect.poll(async () => (await artwork(page)).layers.find((layer) => layer.id === "layer-sketch")?.nontransparentPixels ?? 0).toBeGreaterThan(0);
    const untouchedDefault = await artwork(page);

    await page.goto("/studio/easy-comic", { waitUntil: "domcontentloaded" });
    await saveNow(page);
    const initiallySaved = await projects(page); expect(initiallySaved).toHaveLength(1);
    const projectId = initiallySaved[0].project.id; expect(projectId).toMatch(/^[a-f0-9-]{36}$/u);
    await page.getByLabel("한 줄 이야기 입력", { exact: true }).fill("마감 직전 새 그림을 완성하고 친구에게 보여 주는 이야기");
    await page.getByTestId("easy-comic-assemble-btn").click();
    await page.getByTestId("easy-comic-panel-2").getByRole("button", { name: "2번 컷 선택", exact: true }).click();
    await page.getByLabel("선택한 컷 대사 입력", { exact: true }).fill(DIALOGUE);
    // 편집 판은 대사·인물·배경·효과·점검 가운데 하나씩 보여 준다.
    await page.getByRole("button", { name: "효과", exact: true }).click();
    const effects = page.getByTestId("easy-comic-effects-disclosure"); await effects.locator("summary").click();
    await effects.getByLabel("컷 하단 장면 메모", { exact: true }).fill(CAPTION);
    await page.getByRole("button", { name: "인물", exact: true }).click();
    const cast = page.getByTestId("easy-comic-character-customizer"); await cast.locator("summary").click();
    await cast.getByLabel("캐릭터 이름", { exact: true }).fill(CHARACTER);
    await saveNow(page);
    await expect.poll(async () => (await project(page, projectId)).project.panels[SOURCE_PANEL_INDEX].bubble.text).toBe(DIALOGUE);
    const before = await project(page, projectId);
    expect(before.project.panels[SOURCE_PANEL_INDEX].bubble.text).toBe(DIALOGUE);
    expect(before.project.panels[SOURCE_PANEL_INDEX].caption).toBe(CAPTION);
    expect(before.project.characters.some((character) => character.name === CHARACTER)).toBe(true);
    expect(before.project.panels.every((panel) => !panel.artwork)).toBe(true);
    const sourcePanel = before.project.panels[SOURCE_PANEL_INDEX];

    // 두 번째 작품을 실제 UI로 만들고 원작을 다시 열어 ID 충돌과 덮어쓰기를 확인한다.
    await withLibrary(page, (library) => library.getByRole("button", { name: "새 작품", exact: true }).click());
    await expect.poll(async () => (await projects(page)).length).toBe(2);
    await expect(page).toHaveURL(/\/studio\/easy-comic\?project=[a-f0-9-]{36}$/u);
    const secondId = new URL(page.url()).searchParams.get("project"); expect(secondId).toBeTruthy(); expect(secondId).not.toBe(projectId);
    const openSaved = (id: string) => withLibrary(page, async (library) => {
      await library.getByRole("combobox", { name: "저장한 작품 열기", exact: true }).selectOption(id);
      await expect(page).toHaveURL(new RegExp("[?&]project=" + id + "(?:&|$)", "u"));
    });
    await openSaved(projectId);
    await comicReady(page);
    await expect(page).toHaveURL(new RegExp("[?&]project=" + projectId + "(?:&|$)", "u"));
    await page.reload({ waitUntil: "domcontentloaded" }); await comicReady(page);
    expect((await project(page, projectId)).project).toEqual(before.project);
    await page.getByTestId("easy-comic-panel-2").getByRole("button", { name: "2번 컷 선택", exact: true }).click();
    await expect(page.getByLabel("선택한 컷 대사 입력", { exact: true })).toHaveValue(DIALOGUE);
    const originalPreview = page.getByTestId("easy-comic-panel-2").getByRole("img");
    await imageReady(originalPreview);
    const expected = await expectedScene(page, originalPreview, sourcePanel.sfxText);
    await screenshot(page, page.getByTestId("easy-comic-panel-2"), testInfo, "comic-source-saved");

    const outgoing = await project(page, projectId);
    expect(outgoing.revision).toBe(before.revision);
    await page.getByTestId("easy-comic-open-artwork").click();
    await expect(page).toHaveURL(/\/studio\/generate\?.*comicHandoff=/u);
    const url = new URL(page.url()); const documentId = url.searchParams.get("document"); const incomingId = url.searchParams.get("comicHandoff");
    if (!documentId || !incomingId) throw new Error("전용 원고와 인계 식별자가 URL에 없어요.");
    expect(documentId).toMatch(/^easy-comic-cut-[a-f0-9-]{36}$/u);
    const incoming = await handoff(page, incomingId); expect(incoming.status).toBe("pending");
    expect(incoming.origin).toEqual({ handoffId: incomingId, projectId, panelId: sourcePanel.id, projectRevision: outgoing.revision });
    const sourceAsset = await asset(page, incoming.assetId); const sourcePixels = await pngPixels(page, sourceAsset.base64);
    observations.evidence.sceneOnly = difference(sourcePixels, expected);
    expect(difference(sourcePixels, expected).maximum, "말풍선·캡션·SFX를 제거한 독립 SVG 기준과 작화 입력 PNG").toBeLessThanOrEqual(1);
    await expect(page.getByTestId("layered-easy-comic-incoming")).toBeVisible();
    await imageReady(page.getByTestId("layered-easy-comic-incoming").getByRole("img"));
    await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    const beforeApply = await artwork(page, documentId); expect(beforeApply.layers).toHaveLength(4);
    expect(beforeApply.layers.every((layer) => layer.nontransparentPixels === 0)).toBe(true); expect(beforeApply.easyComicOrigin).toBeUndefined();
    expect(await artwork(page)).toEqual(untouchedDefault);

    await page.getByTestId("layered-easy-comic-apply").click();
    await expect(page.getByTestId("layered-easy-comic-incoming")).toHaveCount(0);
    await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    const imported = await artwork(page, documentId); expect(imported.layers).toHaveLength(5);
    expect(imported.easyComicOrigin).toEqual(incoming.origin);
    expect(imported.layers.filter((layer) => layer.sourceAssetId === `easy-comic-${incomingId}`)).toHaveLength(1);
    expect((await handoff(page, incomingId)).status).toBe("applied");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    expect(await artwork(page, documentId)).toEqual(imported);
    await expect(page.getByTestId("layered-easy-comic-apply")).toHaveCount(0);
    await expect(workbench.getByRole("heading", { name: "레이어 (5)", exact: true })).toBeVisible();

    // 선화 레이어에서 실제 포인터 획을 그린다. source 레이어의 바이트는 바뀌면 안 된다.
    await drawStroke(page, workbench);
    await expect.poll(async () => (await artwork(page, documentId)).layers.find((layer) => layer.id === "layer-lineart")?.nontransparentPixels ?? 0).toBeGreaterThan(0);
    const edited = await artwork(page, documentId); expect(edited.layers).toHaveLength(5);
    expect(edited.layers.filter((layer) => layer.id !== "layer-lineart")).toEqual(imported.layers.filter((layer) => layer.id !== "layer-lineart"));
    const displayedPng = await workbench.getByLabel("4단계 웹툰 레이어 작화 캔버스", { exact: true }).evaluate((node) => {
      if (!(node instanceof HTMLCanvasElement)) throw new Error("원고 캔버스가 아니에요."); return node.toDataURL("image/png").split(",")[1];
    });
    const displayed = await pngPixels(page, displayedPng); expect(difference(displayed, sourcePixels).changedPixels).toBeGreaterThan(0);
    await page.getByTestId("layered-easy-comic-prepare-return").click();
    const preview = page.getByTestId("layered-easy-comic-return-preview"); await expect(preview).toBeVisible();
    await imageReady(preview.getByRole("img"));
    const resultUrl = await preview.getByRole("img").getAttribute("src"); if (!resultUrl?.startsWith("data:image/png;base64,")) throw new Error("실제 반환 PNG 미리보기가 없어요.");
    const returnedPixels = await pngPixels(page, resultUrl.split(",")[1]);
    observations.evidence.returnedCanvas = difference(returnedPixels, displayed);
    expect(difference(returnedPixels, displayed).maximum, "원고에 보이는 그림과 반환 PNG").toBeLessThanOrEqual(1);
    expect((await project(page, projectId)).project).toEqual(before.project);
    await screenshot(page, preview, testInfo, "artwork-return-preview");

    await page.getByTestId("layered-easy-comic-return").click(); await comicReady(page);
    await expect(page).toHaveURL(/\/studio\/easy-comic\?.*result=/u);
    const resultId = new URL(page.url()).searchParams.get("result"); if (!resultId) throw new Error("반환 인계 식별자가 없어요.");
    const result = await handoff(page, resultId); expect(result.direction).toBe("to-comic"); expect(result.status).toBe("pending");
    const returnedAsset = await asset(page, result.assetId); expect(returnedAsset.base64).toBe(resultUrl.split(",")[1]);
    await expect(page.getByTestId("easy-comic-incoming-artwork")).toBeVisible();
    expect((await project(page, projectId)).project).toEqual(before.project);
    // 반환 직후 다른 작품을 둘러봐도 첫 작품의 그림과 원래 판본을 잃지 않아야 한다.
    if (!secondId) throw new Error("다른 작품을 찾을 수 없어요.");
    await openSaved(secondId);
    await expect(page).toHaveURL(new RegExp("[?&]project=" + secondId + "(?:&|$)", "u"));
    await comicReady(page);
    await expect(page.getByTestId("easy-comic-incoming-artwork")).toHaveCount(0);
    await openSaved(projectId);
    await expect(page).toHaveURL(new RegExp("[?&]project=" + projectId + "(?:&|$)", "u"));
    await comicReady(page);
    await expect(page.getByTestId("easy-comic-incoming-artwork")).toBeVisible();
    expect((await project(page, projectId)).revision).toBe(outgoing.revision);
    expect((await handoff(page, resultId)).status).toBe("pending");
    await page.getByTestId("easy-comic-apply-artwork").click();
    await expect(page.getByTestId("easy-comic-incoming-artwork")).toHaveCount(0); await comicReady(page);
    await expect.poll(() => new URL(page.url()).searchParams.get("panel")).toBe(sourcePanel.id);
    const applied = await project(page, projectId);
    expect(applied.appliedHandoffIds).toEqual([resultId]); expect((await handoff(page, resultId)).status).toBe("applied");
    expect(applied.project.characters).toEqual(before.project.characters);
    expect(applied.project.panels.filter((_, index) => index !== SOURCE_PANEL_INDEX)).toEqual(before.project.panels.filter((_, index) => index !== SOURCE_PANEL_INDEX));
    const { artwork: appliedArtwork, ...samePanel } = applied.project.panels[SOURCE_PANEL_INDEX];
    expect(samePanel).toEqual(sourcePanel);
    expect(appliedArtwork).toEqual({ assetId: returnedAsset.id, sourceDocumentId: documentId, handoffId: resultId });
    await page.reload({ waitUntil: "domcontentloaded" }); await comicReady(page);
    const reopened = await project(page, projectId);
    expect(reopened.project).toEqual(applied.project);
    expect(reopened.appliedHandoffIds).toEqual(applied.appliedHandoffIds);
    expect(Number(reopened.revision)).toBeGreaterThanOrEqual(Number(applied.revision));
    expect((await asset(page, returnedAsset.id)).base64).toBe(returnedAsset.base64);
    expect(await artwork(page, documentId)).toEqual(edited); expect(await artwork(page)).toEqual(untouchedDefault);
    await expect(page.getByTestId("easy-comic-apply-artwork")).toHaveCount(0);
    await page.getByTestId("easy-comic-panel-2").getByRole("button", { name: "2번 컷 선택", exact: true }).click();
    await expect(page.getByLabel("선택한 컷 대사 입력", { exact: true })).toHaveValue(DIALOGUE);

    await imageReady(page.getByTestId("easy-comic-panel-2").getByRole("img"));
    const rendered = await page.getByTestId("easy-comic-panel-2").getByRole("img").evaluate((node) => {
      if (!(node instanceof HTMLImageElement) || !node.complete || node.naturalWidth === 0) throw new Error("반환된 컷 미리보기 이미지가 깨졌어요.");
      const svg = new DOMParser().parseFromString(decodeURIComponent(node.src.slice(node.src.indexOf(",") + 1)), "image/svg+xml");
      return { images: [...svg.querySelectorAll("image")].map((image) => image.getAttribute("href")), bubbles: svg.querySelectorAll("[data-bubble-style]").length,
        dialogue: [...svg.querySelectorAll("[data-bubble-style] text")].map((text) => text.textContent).join("") };
    });
    expect(rendered.images).toEqual([resultUrl]); expect(rendered.bubbles).toBe(1); expect(rendered.dialogue).toBe(DIALOGUE);

    // 실제 다운로드에도 bytes가 포함돼 재열기만 가능한 참조 JSON으로 축소되지 않는다.
    await page.locator("main .scene-head__more").click();
    await page.locator(".more-menu__item").filter({ hasText: /^내보내기$/u }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("dialog").getByRole("button", { name: "JSON 저장", exact: true }).click()]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await download.failure()).toBeNull();
    const portable = z.object({ schema: z.literal("toonstudio.easy-comic"), schemaVersion: z.literal(2), project: savedEasyComicProjectSchema.shape.project,
      assets: z.array(z.object({ id: z.string(), dataUrl: z.string() })) }).parse(JSON.parse((await downloadBytes(download)).toString("utf8")));
    expect(portable.project).toEqual(applied.project); expect(portable.assets).toEqual([{ id: returnedAsset.id, dataUrl: resultUrl }]);
    await screenshot(page, page.getByTestId("easy-comic-panel-2"), testInfo, "comic-returned-and-reopened");
    await page.setViewportSize({ width: 375, height: 812 });
    await expect.poll(() => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
    await screenshot(page, page.getByTestId("easy-comic-panel-2"), testInfo, "comic-returned-mobile-375x812");
    observations.evidence.projectIds = [projectId, secondId]; observations.evidence.handoffs = [incomingId, resultId];
    observations.evidence.documentId = documentId; observations.evidence.layerCount = edited.layers.length;
    observations.evidence.appliedReceiptCount = applied.appliedHandoffIds.length;
    expect(observations.forbiddenRequests, "모델·생성·학습 제공자 호출 없이 UI 원고 왕복").toEqual([]);
    expect(observations.pageErrors).toEqual([]); expect(observations.consoleErrors).toEqual([]);
  } finally {
    await testInfo.attach("easy-comic-artwork-observations", { body: JSON.stringify(observations, null, 2), contentType: "application/json" });
  }
});
