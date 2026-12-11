import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decode } from "image-js";

/** 연결 선택 UI만 검사하며 AI 응답이나 생성 성공을 대신 만들지 않는다. */
export async function verifyCreativeComparisonControls(page, workspace, capture, profileKey, result) {
  await page.evaluate(async () => {
    const { EMPTY_AI_CONFIGURATION } = await import("/src/shared/ai/user-ai-types.ts");
    const { setUserAiConfiguration } = await import("/src/shared/ai/user-ai-store.ts");
    const id = "creative-browser-ui";
    const connection = {
      id, label: "브라우저 UI 검증 연결", baseUrl: "https://api.example.invalid/v1", apiKey: "fixture-not-a-real-key",
      textModel: "", imageModel: "gpt-image-1", imageGenerationPath: "/images/generations", imageEditPath: "/images/edits",
      chatCompletionsPath: "/chat/completions", costPolicy: "user-funded-byok", paidAutoUse: true, enabled: true, priority: 100,
      apiKeys: [{ id: "browser-key", label: "UI 검증용", apiKey: "fixture-not-a-real-key", enabled: true, priority: 100 }],
      models: [
        { id: "browser-image", label: "이미지 모델", model: "gpt-image-1", capability: "image", enabled: true, priority: 100 },
        { id: "browser-square", label: "정사각형 모델", model: "dall-e-2", capability: "image", enabled: true, priority: 200 },
      ],
    };
    setUserAiConfiguration({ ...EMPTY_AI_CONFIGURATION, connections: [connection],
      assignments: { ...EMPTY_AI_CONFIGURATION.assignments, image: id },
      routing: { ...EMPTY_AI_CONFIGURATION.routing, allowPaidFallback: true } });
  });
  try {
    await workspace.getByRole("radio", { name: "모델 비교", exact: true }).check();
    const choices = workspace.getByRole("group", { name: /비교할 모델 선택/u });
    const models = choices.getByRole("checkbox");
    assert.equal(await models.count(), 2);
    assert.equal(await models.nth(0).isChecked(), false);
    assert.equal(await models.nth(1).isChecked(), false);
    await workspace.getByLabel("만들 이미지 설명", { exact: true }).fill("브라우저 UI 검증용 장면");
    await models.nth(0).check();
    const size = workspace.getByLabel(/^크기/u);
    assert.equal(await size.count(), 1);
    await size.selectOption("portrait");
    await models.nth(1).check();
    const compare = workspace.getByRole("button", { name: "모델 비교 · 2회 요청", exact: true });
    assert.equal(await compare.isDisabled(), true);
    await workspace.getByRole("alert").filter({ hasText: "선택한 모델 모두가 지원하는 크기" }).waitFor();
    await size.selectOption("square");
    assert.equal(await compare.isEnabled(), true);
    await capture(page, profileKey, "model-comparison", result);
    result.actions.push({ action: "explicit-model-comparison-controls", selectedModels: 2, incompatibleSizeBlocked: true, aiRequestsExecuted: 0 });
  } finally {
    await page.evaluate(async () => {
      const { EMPTY_AI_CONFIGURATION } = await import("/src/shared/ai/user-ai-types.ts");
      const { setUserAiConfiguration } = await import("/src/shared/ai/user-ai-store.ts");
      setUserAiConfiguration(EMPTY_AI_CONFIGURATION);
    });
    await workspace.getByRole("radio", { name: "한 모델로 생성", exact: true }).check();
    await workspace.getByLabel("만들 이미지 설명", { exact: true }).fill("");
  }
}

export async function verifyRecipeCards(recipes, outputs, result) {
  const disclosure = recipes.locator("details").filter({ has: recipes.page().locator("summary", { hasText: /^완료한 중간 단계/u }) });
  const summary = disclosure.locator(":scope > summary");
  assert.equal(await disclosure.count(), 1);
  assert.equal(await disclosure.evaluate(node => node.open), false);
  const decodeCard = async (image) => {
    assert.equal(await image.count(), 1);
    await image.scrollIntoViewIfNeeded();
    const size = await image.evaluate(async (node) => {
      let timeout;
      try {
        await Promise.race([node.decode(), new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error("레시피 미리보기 해독 시간이 초과됐어요.")), 20000);
        })]);
        return [node.naturalWidth, node.naturalHeight];
      } finally { clearTimeout(timeout); }
    });
    assert.deepEqual(size, [320, 160]);
    return size;
  };
  const output = await decodeCard(outputs.locator("img"));
  await summary.click();
  assert.equal(await disclosure.evaluate(node => node.open), true);
  let intermediate;
  try { intermediate = await decodeCard(disclosure.locator("img")); }
  finally { await summary.click(); }
  assert.equal(await disclosure.evaluate(node => node.open), false);
  result.actions.push({ action: "recipe-preview-open-decode-close", output, intermediate, closed: true });
}

// 제품 페이지에서는 마스크를 다운로드할 수 없다. 별도 문서에서 공개 onMaskChange로만 PNG를 받는다.
const maskPath = "/__creative-mask-output";
const maskModule = "\0creative-mask-output";
export const maskOutputPlugin = {
  name: "creative-mask-output",
  resolveId(id) { if (id === maskModule) return maskModule; },
  load(id) {
    if (id !== maskModule) return;
    return `
      import { createElement } from "react";
      import { createRoot } from "react-dom/client";
      import { CreativeMaskEditor } from "/src/domains/creator/generative/creative-tools/CreativeMaskEditor.tsx";
      const root = createRoot(document.querySelector("main"));
      const output = document.querySelector("output");
      let count = 0;
      const onMaskChange = (mask) => {
        if (mask) count++;
        output.dataset.count = String(count);
        output.value = JSON.stringify(mask);
      };
      document.querySelector("input").addEventListener("change", ({ target }) => {
        const file = target.files[0];
        const reader = new FileReader();
        reader.onload = () => {
          const source = { id: "mask-test", name: file.name, kind: "image", role: "source",
            dataUrl: reader.result, width: 320, height: 160 };
          root.render(createElement(CreativeMaskEditor, { source, onMaskChange }));
        };
        reader.readAsDataURL(file);
      });
    `;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url !== maskPath) return next();
      try {
        const html = await server.transformIndexHtml(maskPath, `<!doctype html><html lang="ko"><head>
          <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
          <link rel="icon" href="data:,"><title>마스크 PNG 검증</title></head>
          <body><input type="file" aria-label="원본"><main></main><output hidden></output>
          <script type="module" src="/@id/__x00__creative-mask-output"></script></body></html>`);
        res.setHeader("Content-Type", "text/html"); res.end(html);
      } catch (error) { next(error); }
    });
  },
};

async function exerciseMask(page, mask, observeOutput) {
  const canvas = mask.getByRole("img", { name: "마스크 그리기 캔버스", exact: true });
  await canvas.waitFor();
  const element = await canvas.elementHandle();
  assert.ok(element);
  const pixel = () => canvas.evaluate(node => Array.from(node.getContext("2d").getImageData(160, 80, 1, 1).data));
  const button = name => mask.getByRole("button", { name, exact: true });
  const paintedSamples = [];
  try {
    await page.waitForFunction(node => node.width === 320 && node.height === 160, element);
    const original = await pixel();
    assert.deepEqual(original, [246, 199, 68, 255]);
    const expected = original.slice(0, 3).map(value => Math.round(value * 0.4 + 255 * 0.6));
    const expectPaint = async (step) => {
      await mask.getByRole("status").filter({ hasText: "선택 횟수 1" }).waitFor();
      assert.equal(await mask.getByRole("alert").count(), 0);
      const actual = await pixel();
      assert.equal(actual[3], 255);
      // 반투명 흰색 60%를 합성한 중앙 RGB만 8비트 반올림 차이를 허용한다.
      for (const [channel, value] of expected.entries()) {
        assert.ok(Math.abs(actual[channel] - value) <= 1, `${step} 미리보기 합성 오류 (${actual})`);
        if (paintedSamples.length) assert.ok(Math.abs(actual[channel] - paintedSamples[0][channel]) <= 1, `${step} 복원 오류 (${actual})`);
      }
      paintedSamples.push(actual);
      await observeOutput?.(step, paintedSamples.length, true);
    };
    const expectEmpty = async (step) => {
      await mask.getByRole("status").filter({ hasText: "선택한 수정 영역이 없어요" }).waitFor();
      assert.deepEqual(await pixel(), original);
      await observeOutput?.(step, paintedSamples.length, false);
    };
    await canvas.focus(); await canvas.press("Space");
    await expectPaint("paint");
    await button("마스크 지우개").click();
    await canvas.focus(); await canvas.press("Space");
    await expectEmpty("erase");
    await button("마스크 실행 취소").click(); await expectPaint("undo");
    await button("마스크 다시 실행").click(); await expectEmpty("redo");
    await button("마스크 실행 취소").click(); await expectPaint("undo-again");
    return { original, painted: paintedSamples[0], undoPixels: paintedSamples.slice(1) };
  } finally { await element.dispose(); }
}

// 모든 픽셀의 RGB가 같고 알파가 불투명해야 하므로 한 채널로도 전체 선택 영역을 정확히 비교할 수 있다.
function binaryMask(bytes) {
  const image = decode(bytes);
  assert.deepEqual([image.width, image.height, image.bitDepth], [320, 160, 8]);
  const pixels = Buffer.alloc(image.width * image.height);
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const [r, g, b, a = 255] = image.getPixel(x, y);
    assert.ok((r === 0 || r === 255) && g === r && b === r && a === 255, `이진 마스크 오류 (${x}, ${y})`);
    // 기본 지름 48px. 가장자리의 안티앨리어싱과 무관한 내부 및 외부를 확인한다.
    const distance = Math.hypot(x + 0.5 - 160, y + 0.5 - 80);
    if (distance <= 23) assert.equal(r, 255);
    if (distance >= 25) assert.equal(r, 0);
    pixels[y * image.width + x] = r;
  }
  return pixels;
}

export async function verifyMaskOutput(page, base, sourceBytes, profileKey, result, output) {
  await page.goto(base + maskPath, { waitUntil: "load", timeout: 120000 });
  await page.getByLabel("원본", { exact: true }).setInputFiles({ name: "mask-source.png", mimeType: "image/png", buffer: sourceBytes });
  const mask = page.getByRole("region", { name: "부분 편집 마스크", exact: true });
  const receipts = [];
  let painted;
  const preview = await exerciseMask(page, mask, async (step, count, selected) => {
    const signal = await page.locator("output").evaluate(node => ({ count: Number(node.dataset.count), mask: JSON.parse(node.value) }));
    assert.equal(signal.count, count);
    if (!selected) { assert.equal(signal.mask, null); return; }
    const { dataUrl, width, height, role, kind } = signal.mask;
    assert.deepEqual([width, height, role, kind], [320, 160, "mask", "image"]);
    assert.ok(dataUrl.startsWith("data:image/png;base64,"));
    const bytes = Buffer.from(dataUrl.split(",")[1], "base64");
    assert.ok(bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")));
    const file = `${profileKey}-mask-output-${step}.png`;
    await writeFile(join(output, file), bytes);
    const pixels = binaryMask(bytes);
    if (!painted) painted = pixels;
    assert.ok(pixels.equals(painted), `${step} 마스크 PNG의 선택 영역이 최초 결과와 달라졌어요.`);
    receipts.push({ step, file, selected: pixels.reduce((sum, value) => sum + Number(value === 255), 0),
      pngSha256: createHash("sha256").update(bytes).digest("hex"), pixelSha256: createHash("sha256").update(pixels).digest("hex") });
  });
  assert.equal(receipts.length, 3);
  result.actions.push({ action: "creative-mask-editor-public-callback", ...preview, receipts, comparedPixels: 320 * 160 });
}

/** 실제 업로드·Canvas 합성·undo/redo를 검사한다. 공급자 요청은 실행하지 않는다. */
export async function verifyCreativeMaskControls(page, sourceBytes, capture, profileKey, result, output) {
  await page.getByRole("tab", { name: "제작 도구", exact: true }).click();
  await page.locator('[data-creative-tool="smart-edit"]').click();
  const composer = page.getByRole("region", { name: "부분 편집", exact: true });
  await composer.getByLabel(/^참조 파일/u).setInputFiles({ name: "mask-source.png", mimeType: "image/png", buffer: sourceBytes });
  const mask = composer.getByRole("region", { name: "부분 편집 마스크", exact: true });
  const { original, painted, undoPixels } = await exerciseMask(page, mask);
  await capture(page, profileKey, "mask-edit", result, '[data-testid="creative-media-workbench"]');
  const raster = await page.evaluate(async () => {
    const { drawCreativeMaskLayer, copyCreativeMaskToOutput } = await import("/src/domains/creator/generative/creative-tools/creative-mask-raster.ts");
    const layer = document.createElement("canvas"); layer.width = 128; layer.height = 128;
    const png = document.createElement("canvas"); png.width = 128; png.height = 128;
    const selection = layer.getContext("2d"); const target = png.getContext("2d");
    const paint = { mode: "paint", diameter: 80, points: [{ x: 64, y: 64 }] };
    drawCreativeMaskLayer(selection, 128, 128, [paint, { mode: "erase", diameter: 20, points: [{ x: 64, y: 64 }] }]);
    const selected = copyCreativeMaskToOutput(selection, target, 128, 128);
    const center = Array.from(target.getImageData(64, 64, 1, 1).data);
    const ring = Array.from(target.getImageData(88, 64, 1, 1).data);
    const dataUrl = png.toDataURL("image/png");
    drawCreativeMaskLayer(selection, 128, 128, [paint, { ...paint, mode: "erase" }]);
    const empty = !copyCreativeMaskToOutput(selection, target, 128, 128);
    return { selected, center, ring, empty, dataUrl };
  });
  assert.equal(raster.selected, true); assert.equal(raster.empty, true);
  assert.deepEqual(raster.center, [0, 0, 0, 255]); assert.deepEqual(raster.ring, [255, 255, 255, 255]);
  const bytes = Buffer.from(raster.dataUrl.split(",")[1], "base64");
  await writeFile(join(output, `${profileKey}-mask.png`), bytes);
  result.actions.push({ action: "mask-paint-erase-undo-redo-real-canvas", originalPixel: original, paintedPixel: painted, undoPixels,
    emptyMaskDetected: true, protectedPixel: raster.center, selectedPixel: raster.ring, sha256: createHash("sha256").update(bytes).digest("hex") });
}
