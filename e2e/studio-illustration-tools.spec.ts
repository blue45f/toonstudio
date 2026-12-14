/// <reference types="node" />

import { Buffer } from "node:buffer";

import { expect, test, type Download, type Locator, type Page, type TestInfo } from "@playwright/test";
import {
  compositeLayeredDocumentRgba,
  decodeLayeredPsdOrPsb,
  type DecodedLayeredPsdDocument,
  type DecodedLayeredPsdLayer,
  type LayeredPsdNodeInput,
} from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import { THEME_STORAGE_KEY } from "../apps/web/src/shared/lib/theme-presets";
import { LAYERED_TEST_STATUS } from "../tests/fixtures/layered-stage";

import { expectReadableControl } from "./helpers/expect-readable-control";

// 원본 코드의 바이트 복원이 아니라 현재 UI와 기존 layered-stage fixture에 맞춘 새 회귀 테스트다.
// 인증·서버 상태·캡션 HTTP 응답을 모킹한다. 파일 업로드, 로컬 분리, 원고 적용과 내보내기는 실제 앱 코드다.
const ACTOR = { id: "illustration-artist-a", name: "작화 검증 작가", email: "illustration@example.test", image: null, role: "creator" };
const EMPTY_LIBRARY = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
const CAPTION = "흰 배경 위 붉은색과 파란색 도형을 검은 윤곽선으로 나눈 그림.";
const EXPECTED_TOOLS = [
  ["assistant", "작화 도우미"], ["rough-color", "러프 채색"], ["image-edit", "이미지 편집"],
  ["text-image", "텍스트로 그리기"], ["lineart", "선화 만들기"], ["inking", "펜선 정리"],
  ["flat-color", "밑색 칠하기"], ["coloring", "채색 완성"], ["shading", "명암 넣기"],
  ["camera-angle", "시점 바꾸기"], ["pose-transfer", "포즈 옮기기"], ["photo-lineart", "사진을 선화로"],
  ["remove-background", "배경 지우기"], ["separate-layers", "레이어 나누기"], ["upscale", "해상도 높이기"],
] as const;
const SEPARATED_NAMES = ["선화", "하이라이트", "음영", "밑색"] as const;
const ARTWORK_REGION = { x: 64, y: 36, width: 384, height: 440 };

interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: readonly number[];
}

interface Observations {
  readonly pageErrors: string[];
  readonly consoleErrors: string[];
  readonly forbiddenRequests: string[];
  readonly layout: unknown[];
  readonly pixels: Record<string, number>;
}

interface CaptionRequest {
  readonly idempotencyKey: string | undefined;
  readonly body: unknown;
}

async function installFixture(page: Page, observations: Observations, captionRequests?: CaptionRequest[]): Promise<void> {
  await page.addInitScript((user) => {
    sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user }));
  }, ACTOR);
  page.on("pageerror", (error) => observations.pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") observations.consoleErrors.push(message.text());
  });
  // 실수로 분리 모델이나 외부 제공자를 호출해도 이 회귀에서는 실행되지 않는다.
  await page.context().route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    const modelFile = /\.(?:onnx|safetensors|tflite|gguf|bin)(?:$|\/)/u.test(url.pathname);
    const modelHost = /(?:^|\.)(?:huggingface\.co|hf\.co|replicate\.com|replicate\.delivery|fal\.ai|fal\.run|openai\.com|anthropic\.com)$/u.test(url.hostname);
    if (modelFile || modelHost || !local && !["GET", "HEAD"].includes(request.method())) {
      observations.forbiddenRequests.push(request.method() + " " + url.origin + url.pathname);
      await route.fulfill({ status: 403, contentType: "text/plain", body: "이 회귀에서는 외부 모델 실행을 허용하지 않습니다." });
      return;
    }
    await route.continue();
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    // 캡션 검증에서만 실제 UI가 만든 HTTP 요청을 받아 로컬 fixture로 응답한다. 제공자를 호출하지 않는다.
    if (captionRequests && request.method() === "POST" && path.endsWith("/studio-ai/messages")) {
      const body: unknown = request.postDataJSON();
      captionRequests.push({ idempotencyKey: request.headers()["idempotency-key"], body });
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        provider: "anthropic",
        message: {
          id: "illustration-caption-fixture", type: "message", role: "assistant", model: "fixture-vision",
          content: [{ type: "text", text: CAPTION }], stop_reason: "end_turn", stop_sequence: null,
          usage: { input_tokens: 120, output_tokens: 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
        },
      }) });
      return;
    }
    if (/\/(?:studio-ai|ai|training)(?:\/|$)/u.test(path) && !["GET", "HEAD"].includes(request.method())) {
      observations.forbiddenRequests.push(request.method() + " " + path);
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "model_execution_disabled_in_test" }) });
      return;
    }
    let body: unknown = { items: [], projects: [], models: [], assets: [], providers: [], hasMore: false, nextCursor: null };
    if (path.endsWith("/auth/session")) body = { authenticated: true, user: ACTOR };
    else if (path.endsWith("/me")) body = { ...EMPTY_LIBRARY, profile: { ...ACTOR, avatar: null, bio: null, regionSettings: null } };
    else if (path.endsWith("/me/merge")) body = { ...EMPTY_LIBRARY, collectionIdMap: {} };
    else if (path.endsWith("/production/inbox")) body = { items: [], counts: { dueToday: 0, inProgress: 0, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 } };
    else if (path.endsWith("/layered-stage/status")) body = {
      ...LAYERED_TEST_STATUS, configured: false,
      references: { ...LAYERED_TEST_STATUS.references, configured: false },
    };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  const onboarding = page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }),
  });
  await page.addLocatorHandler(onboarding, async () => {
    await onboarding.locator('button[aria-label="나중에 설정"]').click();
  });
}

async function bytesFromDownload(download: Download): Promise<Uint8Array> {
  const stream = await download.createReadStream();
  if (!stream) throw new Error("다운로드한 파일의 바이트를 읽지 못했어요.");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return new Uint8Array(Buffer.concat(chunks));
}

async function downloadFrom(page: Page, button: Locator): Promise<Uint8Array> {
  await expect(button).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(await download.failure()).toBeNull();
  return bytesFromDownload(download);
}

async function openExports(workbench: Locator): Promise<void> {
  const summary = workbench.locator("summary").filter({ hasText: /^내보내기$/u });
  await expect(summary).toHaveCount(1);
  const isOpen = await summary.evaluate((node) => node.parentElement instanceof HTMLDetailsElement && node.parentElement.open);
  if (!isOpen) await summary.click();
  await expect(workbench.getByRole("button", { name: "레이어 PSD", exact: true })).toBeVisible();
}

async function exportPsd(page: Page, workbench: Locator): Promise<DecodedLayeredPsdDocument> {
  await openExports(workbench);
  return decodeLayeredPsdOrPsb(await downloadFrom(page, workbench.getByRole("button", { name: "레이어 PSD", exact: true })));
}

async function readPng(page: Page, bytes: Uint8Array): Promise<Pixels> {
  return page.evaluate(async (base64) => {
    const data = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data], { type: "image/png" }));
    try {
      const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("PNG 검증용 캔버스를 만들지 못했어요.");
      context.drawImage(bitmap, 0, 0);
      return { width: bitmap.width, height: bitmap.height, rgba: [...context.getImageData(0, 0, canvas.width, canvas.height).data] };
    } finally { bitmap.close(); }
  }, Buffer.from(bytes).toString("base64"));
}

async function syntheticPng(page: Page): Promise<Uint8Array> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 128; canvas.height = 128;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("업로드 fixture를 만들 캔버스가 없어요.");
    const image = context.createImageData(128, 128);
    for (let y = 4; y < 124; y += 1) for (let x = 4; x < 124; x += 1) {
      // 밝은 면·어두운 면·유색 면·검은 경계와 반투명 테두리를 모두 포함한다.
      const color = y < 64 ? (x < 64 ? [190, 150, 110] : [225, 225, 225])
        : (x < 64 ? [105, 65, 45] : [90, 140, 190]);
      const ink = x >= 62 && x <= 65 || y >= 62 && y <= 65;
      const alpha = x < 8 || y < 8 || x >= 120 || y >= 120 ? 128 : 255;
      image.data.set([...(ink ? [18, 18, 18] : color), alpha], (y * 128 + x) * 4);
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return new Uint8Array(Buffer.from(base64, "base64"));
}

function maximumDifference(actual: ArrayLike<number>, expected: ArrayLike<number>): number {
  expect(actual.length).toBe(expected.length);
  let maximum = 0;
  for (let index = 0; index < actual.length; index += 1) maximum = Math.max(maximum, Math.abs(actual[index] - expected[index]));
  return maximum;
}

function maximumPremultipliedDifference(actual: ArrayLike<number>, expected: ArrayLike<number>): number {
  expect(actual.length).toBe(expected.length);
  let maximum = 0;
  for (let offset = 0; offset < actual.length; offset += 4) {
    maximum = Math.max(maximum, Math.abs(actual[offset + 3] - expected[offset + 3]));
    for (let channel = 0; channel < 3; channel += 1) {
      maximum = Math.max(maximum, Math.abs(actual[offset + channel] * actual[offset + 3]
        - expected[offset + channel] * expected[offset + 3]) / 255);
    }
  }
  return maximum;
}

async function psdPixelsForPng(page: Page, psd: DecodedLayeredPsdDocument): Promise<readonly number[]> {
  const roots: LayeredPsdNodeInput[] = [];
  const folders = new Map<string, LayeredPsdNodeInput[]>();
  for (const layer of psd.layers) {
    const common = { id: layer.id, name: layer.name, visible: layer.visible, opacity: layer.opacity, blendMode: layer.blendMode };
    let node: LayeredPsdNodeInput;
    if (layer.kind === "folder") {
      const children: LayeredPsdNodeInput[] = [];
      folders.set(layer.id, children); node = { ...common, kind: "folder", children };
    } else node = { ...common, kind: "raster", x: layer.left, y: layer.top, width: layer.width, height: layer.height, rgba: layer.rgba };
    const parent = layer.parentId === null ? roots : folders.get(layer.parentId);
    if (!parent) throw new Error("내보낸 PSD 레이어의 부모 폴더가 없어요.");
    parent.push(node);
  }
  const rgba = compositeLayeredDocumentRgba(psd.canvasWidth, psd.canvasHeight, roots);
  // 브라우저 PNG와 같은 8비트 premultiplied 저장 표현으로 한 번 정규화한다.
  return page.evaluate(({ base64, width, height }) => {
    const data = Uint8ClampedArray.from(atob(base64), (character) => character.charCodeAt(0));
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("PSD/PNG 합성 비교용 캔버스가 없어요.");
    context.putImageData(new ImageData(data, width, height), 0, 0);
    return [...context.getImageData(0, 0, width, height).data];
  }, { base64: Buffer.from(rgba).toString("base64"), width: psd.canvasWidth, height: psd.canvasHeight });
}

/** 제품 분리 알고리즘을 가져오지 않고, 내보낸 네 PNG를 독립적인 source-over 식으로 합성한다. */
function compositeNormal(layers: readonly {
  readonly width: number;
  readonly height: number;
  readonly rgba: ArrayLike<number>;
}[]): Uint8Array {
  const first = layers[0];
  if (!first) throw new Error("재합성할 PNG 레이어가 없어요.");
  for (const layer of layers) expect([layer.width, layer.height]).toEqual([first.width, first.height]);
  const output = new Uint8Array(first.width * first.height * 4);
  for (let offset = 0; offset < output.length; offset += 4) {
    let alpha = 0;
    const premultiplied = [0, 0, 0];
    for (let index = layers.length - 1; index >= 0; index -= 1) {
      const rgba = layers[index].rgba;
      const sourceAlpha = rgba[offset + 3] / 255;
      for (let channel = 0; channel < 3; channel += 1) {
        premultiplied[channel] = rgba[offset + channel] * sourceAlpha + premultiplied[channel] * (1 - sourceAlpha);
      }
      alpha = sourceAlpha + alpha * (1 - sourceAlpha);
    }
    output[offset + 3] = Math.round(alpha * 255);
    if (alpha > 0) for (let channel = 0; channel < 3; channel += 1) output[offset + channel] = Math.round(premultiplied[channel] / alpha);
  }
  return output;
}

function assertOriginalLayers(before: DecodedLayeredPsdDocument, after: DecodedLayeredPsdDocument): void {
  expect([after.canvasWidth, after.canvasHeight]).toEqual([before.canvasWidth, before.canvasHeight]);
  for (const previous of before.layers) {
    // 새 폴더 안에도 '선화'가 있으므로 이름만으로 원본 레이어를 찾으면 안 된다.
    expect(previous.parentId).toBeNull();
    const matches = after.layers.filter((layer) => layer.kind === previous.kind && layer.name === previous.name && layer.parentId === null);
    expect(matches, previous.name + " 원본 최상위 레이어").toHaveLength(1);
    const current = matches[0];
    expect({ kind: current.kind, name: current.name, depth: current.depth, visible: current.visible, opacity: current.opacity,
      blendMode: current.blendMode, left: current.left, top: current.top, width: current.width, height: current.height })
      .toEqual({ kind: previous.kind, name: previous.name, depth: previous.depth, visible: previous.visible, opacity: previous.opacity,
        blendMode: previous.blendMode, left: previous.left, top: previous.top, width: previous.width, height: previous.height });
    expect(Buffer.from(current.rgba).equals(Buffer.from(previous.rgba)), previous.name + " 원본 RGBA").toBe(true);
  }
}

async function assertPlacedLayer(page: Page, layer: DecodedLayeredPsdLayer, sourcePng: Uint8Array): Promise<number> {
  expect([layer.left, layer.top, layer.width, layer.height]).toEqual([
    ARTWORK_REGION.x, ARTWORK_REGION.y, ARTWORK_REGION.width, ARTWORK_REGION.height,
  ]);
  expect(layer.visible).toBe(true);
  expect(layer.opacity).toBe(1);
  expect(layer.blendMode).toBe("normal");
  const difference = await page.evaluate(async ({ png, actual, width, height }) => {
    const source = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
    const decoded = Uint8Array.from(atob(actual), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([source], { type: "image/png" }));
    try {
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("영역 배치 검증용 캔버스를 만들지 못했어요.");
      // 128×128 입력은 384×440 선택 영역 가운데에 384×384로 놓인다.
      context.imageSmoothingEnabled = false;
      context.drawImage(bitmap, 0, 28, 384, 384);
      const expected = context.getImageData(0, 0, width, height).data;
      if (decoded.length !== expected.length) throw new Error("PSD 레이어의 RGBA 길이가 달라요.");
      let maximum = 0;
      for (let index = 0; index < expected.length; index += 1) maximum = Math.max(maximum, Math.abs(expected[index] - decoded[index]));
      return maximum;
    } finally { bitmap.close(); }
  }, { png: Buffer.from(sourcePng).toString("base64"), actual: Buffer.from(layer.rgba).toString("base64"), width: layer.width, height: layer.height });
  expect(difference, layer.name + " PNG → 원고 PSD 픽셀").toBe(0);
  return difference;
}

/** 분리된 PNG를 쓰지 않고 원본 전체를 한 번만 배치하여 그룹 합성의 독립 기준을 만든다. */
async function placedOriginalRgba(page: Page, sourcePng: Uint8Array): Promise<readonly number[]> {
  return page.evaluate(async ({ png, width, height }) => {
    const source = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([source], { type: "image/png" }));
    let canvas: HTMLCanvasElement | undefined;
    try {
      if (bitmap.width !== 128 || bitmap.height !== 128) throw new Error("원본 배치 fixture는 128×128이어야 해요.");
      canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("원본 배치 비교용 캔버스를 만들지 못했어요.");
      context.imageSmoothingEnabled = false;
      context.drawImage(bitmap, 0, 28, 384, 384);
      return [...context.getImageData(0, 0, width, height).data];
    } finally {
      bitmap.close();
      if (canvas) { canvas.width = 0; canvas.height = 0; }
    }
  }, { png: Buffer.from(sourcePng).toString("base64"), width: ARTWORK_REGION.width, height: ARTWORK_REGION.height });
}

async function assertLayout(page: Page, panel: Locator, width: number, height: number, observations: Observations): Promise<void> {
  expect(page.viewportSize()).toEqual({ width, height });
  const pageOverflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
  const measured = await panel.evaluate((root) => {
    const controls = [...root.querySelectorAll("button, a[href], select, textarea, input:not([type=file])")].flatMap((node) => {
      const target = node instanceof HTMLInputElement && node.type === "checkbox" ? node.closest("label") ?? node : node;
      const box = target.getBoundingClientRect();
      const style = getComputedStyle(target);
      if (!target.getClientRects().length || style.visibility === "hidden" || style.display === "none") return [];
      return [{ label: node.getAttribute("aria-label") ?? node.textContent?.trim().slice(0, 80) ?? node.tagName,
        width: box.width, height: box.height, horizontalOverflow: Math.max(0, -box.left, box.right - innerWidth) }];
    });
    return { panelOverflow: Math.max(0, root.scrollWidth - root.clientWidth), controls };
  });
  observations.layout.push({ width, height, pageOverflow, ...measured });
  expect(pageOverflow, width + "px 문서 가로 넘침").toBe(0);
  expect(measured.panelOverflow, width + "px 작화 패널 가로 넘침").toBe(0);
  expect(measured.controls.length).toBeGreaterThan(5);
  expect(measured.controls.filter((control) => control.width < 44 || control.height < 44), "44px 미만 조작 대상").toEqual([]);
  expect(measured.controls.filter((control) => control.horizontalOverflow > 0), "화면 밖 가로 조작 대상").toEqual([]);
}

async function capture(page: Page, target: Locator, testInfo: TestInfo, name: string): Promise<void> {
  await target.evaluate((node) => node.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" }));
  const path = testInfo.outputPath(name + ".png");
  await page.screenshot({ path, fullPage: false });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test("작화 도구 15종과 로컬 분리·명시적 적용·PSD/PNG·실행 취소를 실제 UI로 검증한다", async ({ page }, testInfo) => {
  // 개발 서버 첫 모듈 준비(최대 120초)와 파일·픽셀 왕복을 함께 검사한다. 개별 동작 제한은 20초로 유지한다.
  test.setTimeout(240_000);
  const observations: Observations = { pageErrors: [], consoleErrors: [], forbiddenRequests: [], layout: [], pixels: {} };
  const captionRequests: CaptionRequest[] = [];
  await installFixture(page, observations, captionRequests);
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
    const workbench = page.locator("[data-layered-stage-workbench]");
    const layerHeading = workbench.getByRole("heading", { name: /^레이어 \(\d+\)$/u });
    // 개발 서버의 지연 경로 준비와 원고 저장을 분리해서 기다린다.
    await expect(workbench).toBeVisible({ timeout: 120_000 });
    await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    await expect(layerHeading).toHaveText("레이어 (4)");

    // 빈 원고만 비교하지 않도록 실제 브러시로 원본 스케치에 획을 남긴다.
    const canvas = workbench.getByLabel("4단계 웹툰 레이어 작화 캔버스");
    await canvas.scrollIntoViewIfNeeded();
    const bounds = await canvas.boundingBox();
    if (!bounds) throw new Error("작화 캔버스가 화면에 없어요.");
    await page.mouse.move(bounds.x + 8, bounds.y + bounds.height - 16);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 24, bounds.y + bounds.height - 16, { steps: 6 });
    await expect.poll(() => workbench.locator("[data-layered-stroke-preview]").evaluate((node) => {
      if (!(node instanceof HTMLCanvasElement)) return false;
      return node.getContext("2d")?.getImageData(0, 0, node.width, node.height).data.some((value, index) => index % 4 === 3 && value > 0) ?? false;
    })).toBe(true);
    await page.mouse.up();
    const before = await exportPsd(page, workbench);
    expect(before.layers.map((layer) => layer.name)).toEqual(["선화", "스케치", "채색", "배경"]);
    const sketch = before.layers.find((layer) => layer.name === "스케치" && layer.parentId === null);
    expect(sketch?.rgba.some((value, index) => index % 4 === 3 && value > 0)).toBe(true);

    await workbench.getByRole("button", { name: "작화 도구 15종", exact: true }).click();
    const panel = workbench.locator("[data-illustration-tools]");
    await expect(panel).toBeVisible();
    const tools = panel.getByRole("combobox", { name: "사용할 작화 도구", exact: true });
    expect(await tools.locator("option").evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("value"), node.textContent]))).toEqual(EXPECTED_TOOLS);

    await tools.selectOption("text-image");
    await expect(panel.getByRole("textbox", { name: /그림 설명/u })).toHaveAttribute("maxlength", "2000");
    await panel.getByRole("textbox", { name: /그림 설명/u }).fill("푸른 하늘 아래 작은 만화 마을");
    await expect(panel.getByRole("combobox", { name: "그림 스타일", exact: true }).locator("option")).toHaveCount(7);
    const seed = panel.getByRole("spinbutton", { name: "생성 시드", exact: true });
    await seed.fill("0"); await expect(seed).toHaveValue("0");
    await seed.fill(""); await expect(seed).toHaveValue("");
    await expect(panel.getByRole("button", { name: "작화 실행", exact: true })).toBeDisabled();

    await tools.selectOption("image-edit");
    const inputBytes = await syntheticPng(page);
    const input = await readPng(page, inputBytes);
    expect(input.rgba.some((value, index) => index % 4 === 3 && value === 0)).toBe(true);
    expect(input.rgba.some((value, index) => index % 4 === 3 && value === 128)).toBe(true);
    await panel.getByLabel("원본 이미지 올리기", { exact: true }).setInputFiles({
      name: "illustration-reference.png", mimeType: "image/png", buffer: Buffer.from(inputBytes),
    });
    await expect(panel.getByRole("img", { name: "선택한 원본", exact: true })).toBeVisible();
    // 새 브라우저 문맥의 첫 캡션 요청이 실제 이미지를 HTTP 본문으로 보내고 편집 가능한 설명을 채워야 한다.
    expect(captionRequests).toHaveLength(0);
    const describe = panel.getByRole("button", { name: "이미지를 설명으로", exact: true });
    await expect(describe).toBeEnabled();
    await describe.click();
    await expect(panel.getByRole("textbox", { name: /그림 설명/u })).toHaveValue(CAPTION);
    await expect(describe).toBeEnabled();
    expect(captionRequests).toHaveLength(1);
    const caption = captionRequests[0];
    if (!caption) throw new Error("첫 캡션 HTTP 요청을 기록하지 못했어요.");
    expect(caption.idempotencyKey).toMatch(/\S/u);
    expect(caption.body).toMatchObject({ messages: [{
      role: "user", content: [
        { type: "image", source: { type: "base64", data: expect.stringMatching(/^[A-Za-z0-9+/]+={0,2}$/u) } },
        { type: "text", text: expect.stringMatching(/\S/u) },
      ],
    }] });
    await expect(panel.getByRole("alert")).toHaveCount(0);

    await tools.selectOption("separate-layers");
    await panel.getByRole("checkbox", { name: "배경 따로 나누기", exact: true }).uncheck();
    await expect(panel.getByRole("button", { name: "작화 실행", exact: true })).toBeEnabled();
    await panel.getByRole("button", { name: "작화 실행", exact: true }).click();
    const preview = panel.getByRole("region", { name: "작화 결과 미리보기", exact: true });
    await expect(preview).toBeVisible();
    await expect(preview.getByText("4개 레이어 · tonal separation", { exact: true })).toBeVisible();
    await expect(panel.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => preview.getByRole("img", { name: "처리된 작화 결과", exact: true }).evaluate((node) =>
      node instanceof HTMLImageElement && node.complete ? [node.naturalWidth, node.naturalHeight] : [])).toEqual([128, 128]);
    await expect(layerHeading).toHaveText("레이어 (4)");
    const notApplied = await exportPsd(page, workbench);
    assertOriginalLayers(before, notApplied);
    expect(notApplied.layers).toHaveLength(4);
    expect(maximumDifference(notApplied.compositeRgba, before.compositeRgba)).toBe(0);

    const previewPng = await readPng(page, await downloadFrom(page, preview.getByRole("button", { name: "결과 PNG 저장", exact: true })));
    expect([previewPng.width, previewPng.height]).toEqual([128, 128]);
    observations.pixels.previewDifference = maximumDifference(previewPng.rgba, input.rgba);
    expect(observations.pixels.previewDifference).toBeLessThanOrEqual(1);
    const pngLayers: Uint8Array[] = [];
    const pixelLayers: Pixels[] = [];
    for (const name of SEPARATED_NAMES) {
      const bytes = await downloadFrom(page, preview.getByRole("button", { name: name + " PNG", exact: true }));
      const pixels = await readPng(page, bytes);
      expect([pixels.width, pixels.height]).toEqual([128, 128]);
      expect(pixels.rgba.some((value, index) => index % 4 === 3 && value > 0), name + "에 편집할 픽셀이 있음").toBe(true);
      pngLayers.push(bytes); pixelLayers.push(pixels);
    }
    observations.pixels.recomposedDifference = maximumDifference(compositeNormal(pixelLayers), input.rgba);
    expect(observations.pixels.recomposedDifference).toBeLessThanOrEqual(1);
    const compare = preview.getByRole("button", { name: "원본과 비교", exact: true });
    await compare.click();
    await expect(compare).toHaveAttribute("aria-pressed", "true");
    await expect(preview.getByRole("img", { name: "처리 전 원본", exact: true })).toBeVisible();
    const slider = preview.getByRole("slider", { name: /^원본 비율/u });
    await slider.focus(); await slider.press("ArrowRight");
    await expect(slider).toHaveValue("51");
    await compare.click();

    await assertLayout(page, panel, 1440, 900, observations);
    await capture(page, panel, testInfo, "illustration-desktop-1440x900");
    await page.setViewportSize({ width: 375, height: 812 });
    await assertLayout(page, panel, 375, 812, observations);
    await capture(page, panel, testInfo, "illustration-mobile-375x812");
    await capture(page, preview, testInfo, "illustration-mobile-preview-375x812");
    // 모바일에서도 실제 적용 조작이 가능하고 한 번의 원고 편집으로 기록돼야 한다.
    await preview.getByRole("button", { name: "원고에 레이어로 적용", exact: true }).click();
    await expect(preview.getByRole("button", { name: "레이어에 적용됨", exact: true })).toBeDisabled();
    await expect(layerHeading).toHaveText("레이어 (8)");
    await expect(workbench.getByRole("complementary", { name: "레이어와 영역 생성", exact: true }).getByRole("listitem")).toHaveCount(9);
    const applied = await exportPsd(page, workbench);
    assertOriginalLayers(before, applied);
    const folders = applied.layers.filter((layer) => layer.kind === "folder");
    expect(folders).toHaveLength(1);
    const folder = folders[0];
    expect({ name: folder.name, parentId: folder.parentId, visible: folder.visible, opacity: folder.opacity })
      .toEqual({ name: "레이어 나누기", parentId: null, visible: true, opacity: 1 });
    const children = applied.layers.filter((layer) => layer.parentId === folder.id);
    expect(children.map((layer) => layer.name)).toEqual(SEPARATED_NAMES);
    expect(applied.layers).toHaveLength(9);
    for (let index = 0; index < children.length; index += 1) {
      expect(children[index].kind).toBe("raster");
      observations.pixels["placed:" + children[index].name] = await assertPlacedLayer(page, children[index], pngLayers[index]);
    }
    const placedGroup = compositeNormal(children.map((layer) => ({
      width: layer.width, height: layer.height, rgba: layer.rgba,
    })));
    observations.pixels.placedGroupDifference = maximumDifference(placedGroup, await placedOriginalRgba(page, inputBytes));
    expect(observations.pixels.placedGroupDifference, "적용된 분리 레이어 그룹과 원본 전체의 최근접 배치 RGBA").toBeLessThanOrEqual(1);
    const appliedPng = await readPng(page, await downloadFrom(page, workbench.getByRole("button", { name: "PNG 저장", exact: true })));
    expect([appliedPng.width, appliedPng.height]).toEqual([512, 512]);
    observations.pixels.artworkPngDifference = maximumDifference(appliedPng.rgba, await psdPixelsForPng(page, applied));
    expect(observations.pixels.artworkPngDifference).toBeLessThanOrEqual(1);
    // PSD의 merged RGB는 흰 매트로 저장되므로 낮은 알파에서 역산한 straight RGB를 직접 비교하지 않는다.
    observations.pixels.psdMergedPremultipliedDifference = maximumPremultipliedDifference(appliedPng.rgba, applied.compositeRgba);
    expect(observations.pixels.psdMergedPremultipliedDifference).toBeLessThanOrEqual(1);
    await assertLayout(page, panel, 375, 812, observations);

    await workbench.getByRole("button", { name: "실행 취소", exact: true }).click();
    await expect(layerHeading).toHaveText("레이어 (4)");
    const undone = await exportPsd(page, workbench);
    expect(undone.layers).toHaveLength(4);
    assertOriginalLayers(before, undone);
    observations.pixels.undoDifference = maximumDifference(undone.compositeRgba, before.compositeRgba);
    expect(observations.pixels.undoDifference).toBe(0);
    await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    expect(captionRequests).toHaveLength(1);
    expect(observations.forbiddenRequests, "캡션 fixture 외 모델·생성·비전·학습 호출 없음").toEqual([]);
    expect(observations.pageErrors).toEqual([]);
    expect(observations.consoleErrors).toEqual([]);
  } finally {
    await testInfo.attach("illustration-observations", { body: JSON.stringify({ ...observations, captionRequests }, null, 2), contentType: "application/json" });
  }
});


/** 실제 패널 색을 검사한다. 해석할 수 없는 이미지·그라데이션은 기존 검사기가 실패시킨다. */
async function assertIllustrationReadability(panel: Locator, scope: string): Promise<void> {
  await expect(panel).toHaveCSS("word-break", "keep-all");
  const groups = [
    { name: "활성 버튼", nodes: panel.locator("button:enabled:visible") },
    { name: "설명", nodes: panel.locator("p:visible").filter({ hasText: /\S/u }) },
    { name: "라벨", nodes: panel.locator("label:visible, legend:not(.sr-only):visible").filter({ hasText: /\S/u }) },
  ];
  for (const group of groups) {
    const count = await group.nodes.count();
    expect(count, `${scope} ${group.name} 검사 대상`).toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
      const node = group.nodes.nth(index);
      const label = await node.getAttribute("aria-label") ?? (await node.innerText()).trim().slice(0, 80);
      await test.step(`${scope} ${group.name} ${index + 1}: ${label}`, async () => {
        await expectReadableControl(node);
        await expect(node).toHaveCSS("word-break", "keep-all");
      });
    }
  }
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
  test(`작화 패널 ${viewport.width}×${viewport.height}의 세 테마에서 활성 버튼·설명·라벨을 읽을 수 있다`, async ({ page }, testInfo) => {
    const observations: Observations = { pageErrors: [], consoleErrors: [], forbiddenRequests: [], layout: [], pixels: {} };
    await installFixture(page, observations);
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "none", contrast: "no-preference" });
    await page.addInitScript((key) => {
      localStorage.setItem(key, JSON.stringify({ state: { preference: "dark", studioPreference: "inherit" }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    }, THEME_STORAGE_KEY);
    await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
    const workbench = page.locator("[data-layered-stage-workbench]");
    // 초기 지연 로딩에만 여유를 주고 아래 저장·UI 검사는 정식 config의 기본 대기를 유지한다.
    await expect(workbench).toBeVisible({ timeout: 120_000 });
    await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
    await workbench.getByRole("button", { name: "작화 도구 15종", exact: true }).click();
    const panel = workbench.locator("[data-illustration-tools]");
    await expect(panel).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const tools = panel.getByRole("combobox", { name: "사용할 작화 도구", exact: true });
    const palettes = new Set<string>();
    for (const mode of ["dark", "light", "contrast"] as const) {
      await page.evaluate(({ key, mode }) => {
        const oldValue = localStorage.getItem(key);
        const newValue = JSON.stringify({ state: { preference: mode, studioPreference: "inherit" }, version: 0 });
        localStorage.setItem(key, newValue);
        window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue, storageArea: localStorage }));
      }, { key: THEME_STORAGE_KEY, mode });
      await expect(page.locator("html")).toHaveAttribute("data-design-theme", mode);
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode === "light" ? "light" : "dark");
      await expect(page.locator("html")).toHaveAttribute("data-contrast", mode === "contrast" ? "more" : "standard");
      // 실제 테마 전환이 끝난 뒤 측정한다. 애니메이션 중간색이나 고정 sleep에 의존하지 않는다.
      await expect.poll(() => page.evaluate(() => document.getAnimations().filter((animation) =>
        animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity)).length)).toBe(0);
      for (const tool of ["assistant", "separate-layers"]) {
        await tools.selectOption(tool);
        // 생성·파일 처리는 기존 기능 회귀가 담당한다. 여기서는 활성 실행 버튼의 실제 표시만 확인한다.
        if (tool === "separate-layers") await expect(panel.getByRole("button", { name: "작화 실행", exact: true })).toBeEnabled();
        await assertIllustrationReadability(panel, `${mode} ${viewport.width}×${viewport.height} ${tool}`);
      }
      palettes.add(await panel.evaluate((node) => JSON.stringify([
        getComputedStyle(node).backgroundColor, getComputedStyle(node).color,
      ])));
      await capture(page, panel, testInfo, `illustration-readable-${mode}-${viewport.width}x${viewport.height}`);
    }
    expect(palettes.size, "세 테마가 서로 다른 실제 패널 팔레트를 사용함").toBe(3);
  });
}

test("검증된 학습 모델 선택과 키 변경·삭제·재열기 경계를 실제 UI로 검증한다", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const observations: Observations = { pageErrors: [], consoleErrors: [], forbiddenRequests: [], layout: [], pixels: {} };
  await installFixture(page, observations);
  await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
  const workbench = page.locator("[data-layered-stage-workbench]");
  await expect(workbench).toBeVisible({ timeout: 120_000 });
  await workbench.getByRole("button", { name: "작화 도구 15종", exact: true }).click();
  const panel = page.locator("[data-illustration-tools]");
  await panel.getByRole("combobox", { name: "사용할 작화 도구", exact: true }).selectOption("text-image", { timeout: 20_000 });
  await panel.getByRole("textbox", { name: /^그림 설명/u }).fill("달빛 아래 서 있는 인물");
  const run = panel.getByRole("button", { name: "작화 실행", exact: true });
  await expect(run).toBeDisabled();

  const ledger = await page.evaluate(async (actorId) => {
    // 테스트 전용 키·완료 기록이며 네트워크 실행은 installFixture에서 차단한다.
    const apiKey = "test-only-illustration-key-one";
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([actorId, apiKey])));
    const scope = "fal:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const key = "toonstudio-studio-lora-jobs-v1:" + scope;
    const now = new Date().toISOString();
    const raw = JSON.stringify([{
      id: "illustration-verified-fixture", characterId: "fixture-character", characterLabel: "검증된 테스트 화풍",
      triggerWord: "TEST_ARTIST", kind: "style", provider: "fal", accountScope: scope,
      providerModelId: "fal-ai/flux-lora-fast-training", providerRequestId: "verified-fixture-request",
      status: "completed", lifecycle: null, loraFileUrl: "https://v3.fal.media/files/test-model.safetensors",
      configFileUrl: null, trainingImageCount: 8, createdAt: now, updatedAt: now, resultVerifiedAt: now,
      statusUrl: null, responseUrl: null, lastError: null,
    }]);
    // 실제 인증정보가 없는 테스트 전용 fixture임을 저장 지점에 명시한다.
    sessionStorage.setItem("toonstudio_fal_api_key", "test-only-illustration-key-one");
    localStorage.setItem(key, raw);
    window.dispatchEvent(new Event("toonstudio:fal-key-changed"));
    window.dispatchEvent(new Event("toonstudio:lora-jobs-changed"));
    return { key, raw };
  }, ACTOR.id);
  const selector = panel.getByLabel("기본 모델 또는 내 학습 모델", { exact: true });
  await expect(selector.locator('option[value="illustration-verified-fixture"]')).toHaveCount(1);
  await selector.selectOption("illustration-verified-fixture");
  await expect(run).toBeEnabled();

  await page.evaluate(({ key }) => {
    localStorage.setItem(key, "[]");
    window.dispatchEvent(new Event("toonstudio:lora-jobs-changed"));
  }, ledger);
  await expect(run).toBeDisabled();
  await expect(selector).toHaveValue("illustration-verified-fixture");
  await page.evaluate(({ key, raw }) => {
    localStorage.setItem(key, raw);
    window.dispatchEvent(new Event("toonstudio:lora-jobs-changed"));
  }, ledger);
  await expect(run).toBeEnabled();
  await page.evaluate(() => {
    sessionStorage.setItem("toonstudio_fal_api_key", "test-only-illustration-key-two");
    window.dispatchEvent(new Event("toonstudio:fal-key-changed"));
  });
  await expect(run).toBeDisabled();
  await expect(selector).toHaveValue("illustration-verified-fixture");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(workbench).toBeVisible({ timeout: 120_000 });
  await workbench.getByRole("button", { name: "작화 도구 15종", exact: true }).click();
  await expect(selector).toHaveValue("illustration-verified-fixture");
  await panel.getByRole("textbox", { name: /^그림 설명/u }).fill("키 변경 뒤 확인");
  await expect(run).toBeDisabled();

  await panel.getByRole("button", { name: "내 그림으로 모델 학습", exact: true }).click();
  const training = panel.getByTestId("studio-lora-training-panel");
  await training.getByLabel("캐릭터(또는 화풍) 이름", { exact: true }).fill("이전 연결의 입력");
  await expect(training.getByLabel("캐릭터(또는 화풍) 이름", { exact: true })).toHaveValue("이전 연결의 입력");
  await page.evaluate(() => {
    sessionStorage.setItem("toonstudio_fal_api_key", "test-only-illustration-key-one");
    window.dispatchEvent(new Event("toonstudio:fal-key-changed"));
  });
  await expect(training.getByLabel("캐릭터(또는 화풍) 이름", { exact: true })).toHaveValue("");
  await expect(training.getByText("검증된 테스트 화풍", { exact: true })).toBeVisible();
  await expect(training).toContainText("완료한 모델은 위 생성 모델에서 선택한 뒤 작화 실행으로 사용할 수 있어요.");
  await expect(training.getByRole("button", { name: "이 모델로 생성", exact: true })).toHaveCount(0);
  await expect(training.getByRole("button", { name: "학습 모델로 생성 (fal 과금)", exact: true })).toHaveCount(0);
  await assertLayout(page, panel, 1440, 900, observations);
  await page.setViewportSize({ width: 375, height: 812 });
  await assertLayout(page, panel, 375, 812, observations);
  await capture(page, training, testInfo, "illustration-training-scope-mobile");
  await page.evaluate(() => {
    sessionStorage.removeItem("toonstudio_fal_api_key");
    window.dispatchEvent(new Event("toonstudio:fal-key-changed"));
  });
  await expect(training).toContainText("fal.ai 키가 없어 학습 기능이 꺼져 있어요.");
  expect(observations.forbiddenRequests).toEqual([]);
  expect(observations.pageErrors).toEqual([]);
  expect(observations.consoleErrors).toEqual([]);
  await testInfo.attach("illustration-training-scope-observations", { body: JSON.stringify(observations, null, 2), contentType: "application/json" });
});
