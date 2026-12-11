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

/** 실제 업로드·Canvas 합성·undo/redo를 검사한다. 공급자 요청은 실행하지 않는다. */
export async function verifyCreativeMaskControls(page, sourceBytes, capture, profileKey, result, output) {
  await page.getByRole("tab", { name: "제작 도구", exact: true }).click();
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
  try {
    await page.waitForFunction(node => node.width === 320 && node.height === 160, element);
    const original = await pixel();
    await canvas.focus(); await canvas.press("Space");
    await mask.getByRole("status").filter({ hasText: "선택 횟수 1" }).waitFor();
    const painted = await pixel(); assert.notDeepEqual(painted, original);
    await mask.getByRole("button", { name: "마스크 지우개", exact: true }).click();
    await canvas.focus(); await canvas.press("Space");
    await mask.getByRole("status").filter({ hasText: "선택한 수정 영역이 없어요" }).waitFor();
    assert.deepEqual(await pixel(), original);
    await mask.getByRole("button", { name: "마스크 실행 취소", exact: true }).click();
    await mask.getByRole("status").filter({ hasText: "선택 횟수 1" }).waitFor();
    assert.deepEqual(await pixel(), painted);
    await mask.getByRole("button", { name: "마스크 다시 실행", exact: true }).click();
    await mask.getByRole("status").filter({ hasText: "선택한 수정 영역이 없어요" }).waitFor();
    assert.deepEqual(await pixel(), original);
    await mask.getByRole("button", { name: "마스크 실행 취소", exact: true }).click();
    await mask.getByRole("status").filter({ hasText: "선택 횟수 1" }).waitFor();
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
      emptyMaskDetected: true, protectedPixel: raster.center, selectedPixel: raster.ring, sha256: createHash("sha256").update(bytes).digest("hex") });
  } finally { await element.dispose(); }
}
