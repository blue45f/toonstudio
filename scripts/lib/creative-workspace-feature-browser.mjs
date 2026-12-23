import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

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

/** 제품의 분리된 출력 canvas가 실제로 인코딩한 Blob만 읽는다. 원래 callback은 지연하지 않는다. */
async function observeCreativeMaskPng(page, displayCanvas) {
  return page.evaluateHandle((display) => {
    const width = display.width, height = display.height;
    if (width !== 320 || height !== 160) throw new Error("마스크 검증 원본 크기가 다릅니다.");
    const prototype = HTMLCanvasElement.prototype, native = prototype.toBlob;
    const records = []; let step = "idle", source = null, restored = false;
    const sha256 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map((value) => value.toString(16).padStart(2, "0")).join("");
    const difference = (actual, expected) => {
      if (actual.length !== expected.length) throw new Error("비교할 전체 픽셀 길이가 다릅니다.");
      let changedBytes = 0; let firstDifference = null;
      for (let index = 0; index < actual.length; index += 1) {
        if (actual[index] === expected[index]) continue;
        changedBytes += 1;
        firstDifference ??= { pixel: Math.floor(index / 4), channel: index % 4, actual: actual[index], expected: expected[index] };
      }
      return { changedBytes, firstDifference };
    };
    const decode = async (blob) => {
      if (!(blob instanceof Blob) || blob.type !== "image/png") throw new Error("실제 PNG callback 결과가 없습니다.");
      const bitmap = await createImageBitmap(blob);
      const reader = document.createElement("canvas"); reader.width = bitmap.width; reader.height = bitmap.height;
      try {
        if (bitmap.width !== width || bitmap.height !== height) throw new Error("마스크 PNG가 원본 크기와 다릅니다.");
        // 제품 canvas의 렌더러 설정은 건드리지 않는다. 이 별도 canvas는 Blob을 읽는 용도뿐이다.
        const context = reader.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("실제 PNG의 전체 픽셀을 읽을 수 없습니다.");
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(0, 0, width, height).data;
        const pngBytes = new Uint8Array(await blob.arrayBuffer());
        return { pixels, pngBytes, width, height, rgbaSha256: await sha256(pixels), pngSha256: await sha256(pngBytes) };
      } finally { bitmap.close(); reader.width = 0; reader.height = 0; }
    };
    const outputFor = async (name) => {
      const matching = records.filter((record) => record.step === name);
      if (matching.length !== 1) throw new Error(`${name}: 실제 마스크 PNG 인코딩은 1회여야 합니다 (${matching.length}).`);
      const record = matching[0];
      if (record.callbackCount !== 1 || record.nativeThrew) throw new Error(`${name}: 원래 PNG callback이 정확히 한 번 완료되지 않았습니다.`);
      record.decoded ??= decode(record.blob);
      return record.decoded;
    };
    const observed = new Proxy(native, {
      apply(target, receiver, args) {
        if (!(receiver instanceof HTMLCanvasElement) || receiver === display || receiver.isConnected
          || receiver.width !== width || receiver.height !== height || args[1] !== "image/png" || typeof args[0] !== "function") {
          return Reflect.apply(target, receiver, args);
        }
        const record = { step, callbackCount: 0, blob: null, decoded: null, nativeThrew: false };
        records.push(record);
        const forwarded = [...args];
        forwarded[0] = new Proxy(args[0], {
          apply(callback, callbackThis, values) {
            record.callbackCount += 1; record.blob = values[0];
            // Blob을 보관한 즉시 동일 this/인수로 제품 callback을 호출한다. decode는 이후 검증에서만 한다.
            return Reflect.apply(callback, callbackThis, values);
          },
        });
        try { return Reflect.apply(target, receiver, forwarded); }
        catch (cause) { record.nativeThrew = true; throw cause; }
      },
    });
    prototype.toBlob = observed;
    return {
      mark(name) { step = name; },
      counts(name) {
        const matching = records.filter((record) => record.step === name);
        return { encodes: matching.length, callbacks: matching.reduce((count, record) => count + record.callbackCount, 0) };
      },
      async bindSource(dataUrl) {
        const content = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
        source = await decode(new Blob([Uint8Array.from(content, (character) => character.charCodeAt(0))], { type: "image/png" }));
        return { width, height, rgbaSha256: source.rgbaSha256, pngSha256: source.pngSha256 };
      },
      async originalView() {
        if (!source) throw new Error("원본 PNG를 먼저 확인해야 합니다.");
        const probe = document.createElement("canvas");
        probe.width = width; probe.height = height;
        const context = probe.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("표시 canvas를 읽을 수 없습니다.");
        context.drawImage(display, 0, 0);
        const pixels = context.getImageData(0, 0, width, height).data;
        return { ...difference(pixels, source.pixels), rgbaSha256: await sha256(pixels), expectedSha256: source.rgbaSha256 };
      },
      async mask(name, reference) {
        const decoded = await outputFor(name); let nonBinaryPixels = 0, nonOpaquePixels = 0, selectedPixels = 0, protectedPixels = 0;
        for (let index = 0; index < decoded.pixels.length; index += 4) {
          const value = decoded.pixels[index];
          if (decoded.pixels[index + 3] !== 255) nonOpaquePixels += 1;
          if (![0, 255].includes(value) || decoded.pixels[index + 1] !== value || decoded.pixels[index + 2] !== value) nonBinaryPixels += 1;
          else if (value === 255) selectedPixels += 1; else protectedPixels += 1;
        }
        const center = ((height / 2) * width + width / 2) * 4;
        const comparison = reference ? difference(decoded.pixels, (await outputFor(reference)).pixels) : null;
        return { width, height, rgbaSha256: decoded.rgbaSha256, pngSha256: decoded.pngSha256,
          nonBinaryPixels, nonOpaquePixels, selectedPixels, protectedPixels, comparison,
          center: [...decoded.pixels.slice(center, center + 4)], corner: [...decoded.pixels.slice(0, 4)] };
      },
      async pngBytes(name) { return [...(await outputFor(name)).pngBytes]; },
      restore() {
        if (restored) return;
        if (prototype.toBlob !== observed) throw new Error("마스크 PNG 관찰자의 소유권이 바뀌었습니다.");
        prototype.toBlob = native; restored = true; source = null; records.length = 0;
      },
    };
  }, displayCanvas);
}

function assertMaskSnapshot(snapshot, reference) {
  assert.equal(snapshot.width, 320); assert.equal(snapshot.height, 160);
  assert.equal(snapshot.nonOpaquePixels, 0, "실제 출력 마스크의 alpha는 모든 픽셀에서 정확히 255여야 합니다.");
  assert.equal(snapshot.nonBinaryPixels, 0, "실제 출력은 alpha>=128을 흰색으로 고정하는 제품의 흑백 계약을 따라야 합니다.");
  assert.ok(snapshot.selectedPixels > 0 && snapshot.protectedPixels > 0);
  assert.equal(snapshot.selectedPixels + snapshot.protectedPixels, 320 * 160);
  assert.deepEqual(snapshot.center, [255, 255, 255, 255]); assert.deepEqual(snapshot.corner, [0, 0, 0, 255]);
  if (reference) {
    assert.equal(snapshot.comparison.changedBytes, 0, `undo의 전체 RGBA는 최초 마스크와 정확히 같아야 합니다: ${JSON.stringify(snapshot.comparison)}`);
    assert.equal(snapshot.rgbaSha256, reference.rgbaSha256);
  }
}

function assertOriginalMaskView(snapshot) {
  assert.equal(snapshot.changedBytes, 0, `선택을 지우면 원본 PNG의 전체 RGBA가 정확히 보여야 합니다: ${JSON.stringify(snapshot.firstDifference)}`);
  assert.equal(snapshot.rgbaSha256, snapshot.expectedSha256);
}

/** 표시용 60% 흰색 합성에만 8bit 반올림 1 LSB를 허용한다. 마스크·원본 비교에는 쓰지 않는다. */
function maskPresentationPixel(actual, original, previous) {
  assert.equal(actual.length, 4); assert.equal(original.length, 4);
  assert.equal(actual[3], 255); assert.equal(actual[3], original[3]);
  const expected = original.slice(0, 3).map((value) => Math.round(value * 0.4 + 255 * 0.6));
  const rgbDelta = actual.slice(0, 3).map((value, index) => Math.abs(value - expected[index]));
  assert.ok(rgbDelta.every((value) => value <= 1), `표시 합성 오차가 1 LSB를 넘습니다: ${JSON.stringify({ actual, expected, rgbDelta })}`);
  const previousDelta = previous ? actual.slice(0, 3).map((value, index) => Math.abs(value - previous[index])) : null;
  if (previous) {
    assert.equal(actual[3], previous[3]);
    assert.ok(previousDelta.every((value) => value <= 1), "paint/undo 사이의 표시 RGB 차이는 최대 1 LSB여야 합니다.");
  }
  return { actual, expectedRgb: expected, rgbDelta, previousDelta, maximumRgbError: 1, alphaExact: true };
}

/** 실제 업로드·emit PNG 전체 픽셀·undo/redo를 검사한다. 공급자 요청은 실행하지 않는다. */
export async function verifyCreativeMaskControls(page, sourceBytes, capture, profileKey, result, output) {
  // 만들기 방식은 머리 그림의 이름표에서 고른다.
  await page.locator('[data-ai-hub="generate"] .scene-switch').click();
  await page.locator(".more-menu__item").filter({ hasText: /^제작 도구$/u }).click();
  await page.locator('[data-creative-tool="smart-edit"]').click();
  const composer = page.getByRole("region", { name: "부분 편집", exact: true });
  await composer.getByLabel(/^참조 파일/u).setInputFiles({ name: "mask-source.png", mimeType: "image/png", buffer: sourceBytes });
  const mask = composer.getByRole("region", { name: "부분 편집 마스크", exact: true });
  const canvas = mask.getByRole("img", { name: "마스크 그리기 캔버스", exact: true });
  await canvas.waitFor();
  const element = await canvas.elementHandle();
  assert.ok(element);
  // 미리보기 캔버스를 직접 반복해서 읽으면 Chromium이 합성 방식을 바꿀 수 있다.
  // 별도 1픽셀 캔버스로 원본을 복사해 실행 취소 전후의 RGBA를 같은 조건에서 비교한다.
  const pixel = () => canvas.evaluate((node) => {
    const probe = document.createElement("canvas");
    probe.width = 1; probe.height = 1;
    const context = probe.getContext("2d", { willReadFrequently: true });
    context.drawImage(node, 160, 80, 1, 1, 0, 0, 1, 1);
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  });
  const failures = []; let observation;
  try {
    await page.waitForFunction(node => node.width === 320 && node.height === 160, element);
    const sourceImage = composer.locator("li img"); assert.equal(await sourceImage.count(), 1);
    const sourceUrl = await sourceImage.getAttribute("src"); assert.ok(sourceUrl?.startsWith("data:image/png;base64,"));
    assert.deepEqual(Buffer.from(sourceUrl.split(",")[1], "base64"), sourceBytes, "업로드한 원본 PNG 바이트를 그대로 유지해야 합니다.");
    observation = await observeCreativeMaskPng(page, element);
    const source = await observation.evaluate((observer, url) => observer.bindSource(url), sourceUrl);
    const beforePaint = await observation.evaluate((observer) => observer.originalView()); assertOriginalMaskView(beforePaint);
    const original = await pixel();
    const brush = mask.getByRole("slider"); assert.equal(await brush.inputValue(), "48");
    await observation.evaluate((observer) => observer.mark("paint"));
    await canvas.focus(); await canvas.press("Space");
    await mask.getByRole("status").filter({ hasText: "선택 횟수 1" }).waitFor();
    const paintedMask = await observation.evaluate((observer) => observer.mask("paint")); assertMaskSnapshot(paintedMask);
    const painted = await pixel(); assert.notDeepEqual(painted, original);
    const paintDisplay = maskPresentationPixel(painted, original);
    await mask.getByRole("button", { name: "마스크 지우개", exact: true }).click();
    // 작은 paint의 반투명 경계까지 완전히 덮는다. 같은 크기의 AA 원끼리 지우면 경계 alpha가 남을 수 있다.
    await brush.press("End"); assert.equal(await brush.inputValue(), "256");
    await observation.evaluate((observer) => observer.mark("erase"));
    // 실제 포인터를 놓으면 제품이 cursor 없는 preview를 그린다. 원본 전체 픽셀과 비교할 수 있다.
    await canvas.scrollIntoViewIfNeeded();
    const bounds = await canvas.boundingBox(); assert.ok(bounds);
    await canvas.click({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
    await mask.getByRole("status").filter({ hasText: "선택한 수정 영역이 없어요" }).waitFor();
    assert.deepEqual(await observation.evaluate((observer) => observer.counts("erase")), { encodes: 0, callbacks: 0 });
    const afterErase = await observation.evaluate((observer) => observer.originalView()); assertOriginalMaskView(afterErase);
    assert.deepEqual(await pixel(), original); assert.equal(await sourceImage.getAttribute("src"), sourceUrl);
    await observation.evaluate((observer) => observer.mark("undo1"));
    await mask.getByRole("button", { name: "마스크 실행 취소", exact: true }).click();
    await mask.getByRole("status").filter({ hasText: "선택 횟수 1" }).waitFor();
    const undo1Mask = await observation.evaluate((observer) => observer.mask("undo1", "paint")); assertMaskSnapshot(undo1Mask, paintedMask);
    const undo1Pixel = await pixel(); const undo1Display = maskPresentationPixel(undo1Pixel, original, painted);
    await observation.evaluate((observer) => observer.mark("redo"));
    await mask.getByRole("button", { name: "마스크 다시 실행", exact: true }).click();
    await mask.getByRole("status").filter({ hasText: "선택한 수정 영역이 없어요" }).waitFor();
    assert.deepEqual(await observation.evaluate((observer) => observer.counts("redo")), { encodes: 0, callbacks: 0 });
    const afterRedo = await observation.evaluate((observer) => observer.originalView()); assertOriginalMaskView(afterRedo);
    assert.deepEqual(await pixel(), original); assert.equal(await sourceImage.getAttribute("src"), sourceUrl);
    await observation.evaluate((observer) => observer.mark("undo2"));
    await mask.getByRole("button", { name: "마스크 실행 취소", exact: true }).click();
    await mask.getByRole("status").filter({ hasText: "선택 횟수 1" }).waitFor();
    const undo2Mask = await observation.evaluate((observer) => observer.mask("undo2", "paint")); assertMaskSnapshot(undo2Mask, paintedMask);
    const undo2Pixel = await pixel(); const undo2Display = maskPresentationPixel(undo2Pixel, original, painted);
    assert.deepEqual(undo2Pixel, undo1Pixel, "두 undo의 같은 표시 경로는 정확히 같아야 합니다.");
    assert.equal(await sourceImage.getAttribute("src"), sourceUrl);
    const sourceArtifact = `${profileKey}-mask-source.png`;
    assert.equal(createHash("sha256").update(sourceBytes).digest("hex"), source.pngSha256);
    await writeFile(join(output, sourceArtifact), sourceBytes);
    const emittedArtifacts = {};
    for (const [step, snapshot] of [["paint", paintedMask], ["undo1", undo1Mask], ["undo2", undo2Mask]]) {
      const emitted = Buffer.from(await observation.evaluate((observer, name) => observer.pngBytes(name), step));
      assert.equal(createHash("sha256").update(emitted).digest("hex"), snapshot.pngSha256);
      emittedArtifacts[step] = `${profileKey}-mask-emitted-${step}.png`;
      await writeFile(join(output, emittedArtifacts[step]), emitted);
    }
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
    result.actions.push({ action: "mask-paint-erase-undo-redo-real-canvas", originalPixel: original, paintedPixel: painted,
      source, sourceArtifact, sourceBytesUnchanged: true, originalFullRgba: { beforePaint, afterErase, afterRedo },
      actualEmittedMasks: { paint: paintedMask, undo1: undo1Mask, undo2: undo2Mask }, emittedArtifacts,
      brushDiameters: { paint: 48, erase: 256 },
      fullMaskUndoExact: true, outputAlphaExact: true, emptyMaskEncoded: false,
      presentation: { oracle: "opaque source + 60% white; RGB rounding only, full mask RGBA remains exact", paint: paintDisplay, undo1: undo1Display, undo2: undo2Display },
      emptyMaskDetected: true, protectedPixel: raster.center, selectedPixel: raster.ring, rasterFixtureSha256: createHash("sha256").update(bytes).digest("hex") });
  } catch (cause) { failures.push(cause); }
  finally {
    if (observation) {
      try { await observation.evaluate((observer) => observer.restore()); } catch (cause) { failures.push(cause); }
      try { await observation.dispose(); } catch (cause) { failures.push(cause); }
    }
    try { await element.dispose(); } catch (cause) { failures.push(cause); }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "마스크 픽셀 검증과 native observer 정리가 모두 완료되어야 합니다.");
}
