import { Buffer } from "node:buffer";
import { deflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import {
  CREATIVE_RECIPE_LIMITS, CreativeRecipeError, createCreativeRecipe, parseCreativeRecipe,
  parseCreativeRecipeJson, preflightCreativeRecipe, runCreativeRecipe, serializeCreativeRecipe,
  sortCreativeRecipeNodes, toCreativeRasterOperation, creativeRecipeRequestCount, executableCreativeRecipeNodes, type CreativeRecipe, type CreativeRecipeAsset,
  type CreativeRecipeExecutor, type CreativeRecipeImage, type CreativeRecipeOperation, type CreativeRecipeStep,
} from "./creative-recipes";
import { applyCreativeRasterOperation, type CreativeRaster } from "./creative-raster";
import type { CreativeGenerationCandidate } from "./creative-generation";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
function asset(id = "image", width = 2, height = 1): CreativeRecipeAsset { return { id, name: id + ".png", dataUrl: PNG, width, height }; }
function recipe(nodes: CreativeRecipe["nodes"]): CreativeRecipe { return { version: 1, name: "검증 레시피", nodes }; }
function chain(): CreativeRecipe {
  return recipe([{ id: "input", kind: "input" }, { id: "rotate", kind: "transform", input: "input", operation: { kind: "rotate", direction: "clockwise" } },
    { id: "resize", kind: "transform", input: "rotate", operation: { kind: "resize", width: 4, height: 3 } },
    { id: "output", kind: "output", input: "resize" }]);
}
const transform: CreativeRecipeExecutor["transform"] = async (image, operation) => ({
  ...image, ...(operation.kind === "rotate" ? { width: image.height, height: image.width }
    : operation.kind === "resize" ? { width: operation.width, height: operation.height } : {}),
});

describe("명시적인 AI 이미지 노드의 실행과 원본 보존", () => {
  const ai = (id = "ai", input = "input") => ({ id, kind: "ai-image" as const, input, routeId: "image-route", prompt: "구도를 참고해 수채화로 그려 주세요" });
  const graph = () => recipe([{ id: "input", kind: "input" }, ai(), { id: "output", kind: "output", input: "ai" }]);
  const candidate = (overrides: Partial<CreativeGenerationCandidate> = {}): CreativeGenerationCandidate => ({
    ...asset(), id: "paid-candidate", ordinal: 1, prompt: "수채화", provider: "images.example.test", model: "actual-image-model", ...overrides,
  });
  const generate = (result = candidate()): NonNullable<CreativeRecipeExecutor["generate"]> => async (_image, _node, retain) => {
    retain(result); return { status: "completed", candidates: [result] };
  };

  it("출력에 도달하지 않는 AI·로컬 노드는 실행하지 않고 공유된 AI 조상은 한 번만 센다", async () => {
    const value = recipe([{ id: "input", kind: "input" }, ai(), ai("unused"),
      { id: "unused-local", kind: "transform", input: "input", operation: { kind: "resize", width: 2048, height: 2048 } },
      { id: "out-one", kind: "output", input: "ai" }, { id: "out-two", kind: "output", input: "ai" }]);
    const execute = vi.fn(generate()); const local = vi.fn(transform);
    expect(creativeRecipeRequestCount(value, 2)).toBe(2);
    expect(executableCreativeRecipeNodes(value).map((node) => node.id)).toEqual(["input", "ai", "out-one", "out-two"]);
    const report = await runCreativeRecipe(value, [asset()], { transform: local, generate: execute });
    expect(execute).toHaveBeenCalledOnce(); expect(local).not.toHaveBeenCalled();
    expect(report.steps.filter((step) => step.nodeKind === "output")).toHaveLength(2);
    expect(report.steps.find((step) => step.nodeId === "ai")?.candidate).toMatchObject({ model: "actual-image-model", provider: "images.example.test" });
  });

  it("AI 템플릿은 지시문과 모델 선택만 왕복하며 후보 수·키·주소를 추가할 수 없다", () => {
    expect(parseCreativeRecipeJson(serializeCreativeRecipe(graph()))).toEqual(graph());
    for (const extra of [{ count: 2 }, { apiKey: "fixture-only" }, { url: "https://example.invalid" }]) {
      expectCode(() => parseCreativeRecipe(recipe([{ id: "input", kind: "input" }, { ...ai(), ...extra }, { id: "out", kind: "output", input: "ai" }])), "invalid-ai-node");
    }
    expectCode(() => parseCreativeRecipe(recipe([{ id: "input", kind: "input" }, { ...ai(), prompt: "x".repeat(CREATIVE_RECIPE_LIMITS.promptCharacters + 1) }, { id: "out", kind: "output", input: "ai" }])), "invalid-ai-node");
    expectCode(() => parseCreativeRecipe(recipe([{ id: "input", kind: "input" }, { ...ai(), routeId: "https://example.invalid" }, { id: "out", kind: "output", input: "ai" }])), "invalid-ai-node");
  });

  it("AI 요청 수와 첫 원본을 보존할 용량을 전송 전에 제한한다", async () => {
    const value = recipe([{ id: "input", kind: "input" }, ai(), ai("second", "ai"), { id: "out", kind: "output", input: "second" }]);
    const execute = vi.fn(generate());
    await expect(runCreativeRecipe(value, Array.from({ length: 5 }, (_, index) => asset(String(index))), { transform, generate: execute })).rejects.toMatchObject({ code: "ai-request-limit" });
    await expect(runCreativeRecipe(graph(), [asset()], { transform, generate: execute,
      retainedCharacters: CREATIVE_RECIPE_LIMITS.retainedCharacters - CREATIVE_RECIPE_LIMITS.generatedCharacters,
    })).rejects.toMatchObject({ code: "budget" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("받은 원본이 그래프 픽셀 한도를 넘으면 원본·출처를 남기고 다음 AI를 호출하지 않는다", async () => {
    const result = candidate({ width: 4096, height: 2048 }); const execute = vi.fn(generate(result));
    const value = recipe([{ id: "input", kind: "input" }, ai(), { id: "out", kind: "output", input: "ai" }, ai("independent"), { id: "second-out", kind: "output", input: "independent" }]);
    const report = await runCreativeRecipe(value, [asset()], { transform, generate: execute });
    expect(execute).toHaveBeenCalledOnce();
    expect(report.steps.find((step) => step.nodeId === "ai")).toMatchObject({ status: "failed", error: "invalid-result", candidate: result });
    expect(report.steps.find((step) => step.nodeId === "independent")?.status).toBe("blocked");
    expect(report.steps.filter((step) => step.nodeKind === "output").every((step) => !step.image)).toBe(true);
  });

  it("첫 후보 보존 뒤 다음 후보의 최대 용량이 부족하면 새 과금 전에 중단한다", async () => {
    const value = recipe([{ id: "input", kind: "input" }, ai(), ai("later", "ai"), { id: "out", kind: "output", input: "later" }]);
    const generatedUrl = "data:image/png;base64,AQIDBA==";
    const execute = vi.fn(generate(candidate({ dataUrl: generatedUrl })));
    const report = await runCreativeRecipe(value, [asset()], { transform, generate: execute,
      retainedCharacters: CREATIVE_RECIPE_LIMITS.retainedCharacters - CREATIVE_RECIPE_LIMITS.generatedCharacters - PNG.length - generatedUrl.length + 1,
    });
    expect(execute).toHaveBeenCalledOnce();
    expect(report.steps.find((step) => step.nodeId === "ai")?.candidate?.dataUrl).toBe(generatedUrl);
    expect(report.steps.find((step) => step.nodeId === "later")).toMatchObject({ status: "failed", error: "budget" });
  });

  it("과대 유료 후보의 실제 픽셀을 즉시 계상해 뒤의 독립 로컬 변환도 추가 할당 전에 막는다", async () => {
    const result = candidate({ width: 8192, height: 4096 });
    const local = vi.fn(transform); const execute = vi.fn(generate(result));
    const value = recipe([{ id: "input", kind: "input" }, ai(), { id: "ai-out", kind: "output", input: "ai" },
      { id: "local", kind: "transform", input: "input", operation: { kind: "flip", axis: "horizontal" } }, { id: "local-out", kind: "output", input: "local" }]);
    const report = await runCreativeRecipe(value, [asset()], { transform: local, generate: execute });
    expect(report.steps.find((step) => step.nodeId === "ai")?.candidate).toEqual(result);
    expect(report.steps.find((step) => step.nodeId === "local")).toMatchObject({ status: "failed", error: "budget" });
    expect(local).not.toHaveBeenCalled(); expect(execute).toHaveBeenCalledOnce();
  });

  it("응답을 받은 뒤 취소되어도 후보를 남기고 하위 변환·다음 요청을 실행하지 않는다", async () => {
    const controller = new AbortController(); const result = candidate();
    const execute = vi.fn<NonNullable<CreativeRecipeExecutor["generate"]>>(async (_image, _node, retain) => {
      retain(result); controller.abort(); return { status: "cancelled", candidates: [result] };
    });
    const local = vi.fn(transform);
    const report = await runCreativeRecipe(graph(), [asset("one"), asset("two")], { signal: controller.signal, transform: local, generate: execute });
    expect(execute).toHaveBeenCalledOnce(); expect(local).not.toHaveBeenCalled(); expect(report.cancelled).toBe(true);
    expect(report.steps.find((step) => step.nodeKind === "ai-image")).toMatchObject({ status: "cancelled", candidate: result });
  });

  it("후속 로컬 변환 실패에서도 앞선 유료 원본을 남기고 독립 AI 요청까지 멈춘다", async () => {
    const value = recipe([{ id: "input", kind: "input" }, ai(),
      { id: "bad", kind: "transform", input: "ai", operation: { kind: "flip", axis: "horizontal" } },
      { id: "out", kind: "output", input: "bad" }, ai("independent"), { id: "next", kind: "output", input: "independent" }]);
    const execute = vi.fn(generate()); const local = vi.fn().mockRejectedValue(new Error("local transform failed"));
    const report = await runCreativeRecipe(value, [asset()], { transform: local, generate: execute });
    expect(report.failed).toBe(true); expect(execute).toHaveBeenCalledOnce();
    expect(report.steps.find((step) => step.nodeId === "ai")?.candidate?.dataUrl).toBe(PNG);
    expect(report.steps.find((step) => step.nodeId === "independent")?.status).toBe("blocked");
  });

  it("앞선 로컬 실패 이후 유료 노드만 막고 독립 로컬 가지는 계속 실행한다", async () => {
    const value = recipe([{ id: "input", kind: "input" },
      { id: "bad", kind: "transform", input: "input", operation: { kind: "flip", axis: "horizontal" } }, { id: "bad-out", kind: "output", input: "bad" },
      ai(), { id: "ai-out", kind: "output", input: "ai" }, { id: "good", kind: "transform", input: "input", operation: { kind: "rotate", direction: "clockwise" } }, { id: "out", kind: "output", input: "good" }]);
    const execute = vi.fn(generate());
    const report = await runCreativeRecipe(value, [asset()], { generate: execute, transform: async (image, operation) => {
      if (operation.kind === "flip") throw new Error("failed"); return transform(image, operation);
    } });
    expect(execute).not.toHaveBeenCalled(); expect(report.steps.at(-1)?.status).toBe("completed");
  });

  it.each(["input", "ai", "output"])("%s 진행 콜백 실패는 다시 호출하지 않고 이미 받은 원본을 보고한다", async (when) => {
    const execute = vi.fn(generate()); const observer = vi.fn((step: CreativeRecipeStep) => { if (step.nodeId === when) throw new Error("observer failed"); });
    const report = await runCreativeRecipe(graph(), [asset("one"), asset("two")], { transform, generate: execute, onProgress: observer });
    const failureIndex = observer.mock.calls.findIndex(([step]) => step.nodeId === when);
    expect(observer).toHaveBeenCalledTimes(failureIndex + 1); expect(report).toMatchObject({ failed: true, error: "observer-failed" });
    expect(execute).toHaveBeenCalledTimes(when === "input" ? 0 : 1);
    if (when !== "input") expect(report.steps.find((step) => step.nodeId === "ai")?.candidate).toMatchObject({ model: "actual-image-model" });
  });

  it("후보 전달 후 생성 실행기가 예외를 던져도 원본은 실패 단계에 남는다", async () => {
    const result = candidate();
    const report = await runCreativeRecipe(graph(), [asset()], { transform, generate: async (_image, _node, retain) => {
      retain(result); throw new Error("after candidate");
    } });
    expect(report.steps.find((step) => step.nodeId === "ai")).toMatchObject({ status: "failed", candidate: result });
  });
});
function expectCode(action: () => unknown, code: string) {
  try { action(); throw new Error("검증 오류가 필요합니다."); }
  catch (error) { expect(error).toBeInstanceOf(CreativeRecipeError); expect(error).toMatchObject({ code }); }
}

describe("로컬 작업 그래프의 입력과 실행 경계", () => {
  it("표시 순서가 뒤집혀도 실제 연결을 따라 실행하고 서로 다른 이미지의 결과를 분리한다", async () => {
    const graph = chain(); const original = serializeCreativeRecipe(graph);
    const unordered = recipe([...graph.nodes].reverse()); const execute = vi.fn(transform);
    const report = await runCreativeRecipe(unordered, [asset("one"), asset("two", 3, 2)], { transform: execute });
    expect(sortCreativeRecipeNodes(unordered).map((node) => node.id)).toEqual(["input", "rotate", "resize", "output"]);
    expect(execute.mock.calls.map(([image, operation]) => [image.name, operation.kind, image.width, image.height])).toEqual([
      ["one.png", "rotate", 2, 1], ["one.png", "resize", 1, 2], ["two.png", "rotate", 3, 2], ["two.png", "resize", 2, 3],
    ]);
    expect(report.failed).toBe(false); expect(report.cancelled).toBe(false);
    expect(report.steps.filter((step) => step.nodeKind === "output").map((step) => step.image?.width)).toEqual([4, 4]);
    expect(serializeCreativeRecipe(graph)).toBe(original);
  });
  it("중복 ID·누락 입력·출력 노드를 입력으로 쓰는 연결을 실행 전에 거절한다", () => {
    expectCode(() => parseCreativeRecipe(recipe([{ id: "source", kind: "input" }, { id: "source", kind: "output", input: "source" }])), "duplicate-node");
    expectCode(() => parseCreativeRecipe(recipe([{ id: "source", kind: "input" }, { id: "result", kind: "output", input: "absent" }])), "missing-input");
    expectCode(() => parseCreativeRecipe(recipe([{ id: "source", kind: "input" }, { id: "out", kind: "output", input: "source" },
      { id: "flip", kind: "transform", input: "out", operation: { kind: "flip", axis: "horizontal" } }])), "output-as-input");
  });
  it("자기 참조와 여러 노드의 순환을 거절한다", () => {
    expectCode(() => parseCreativeRecipe(recipe([{ id: "input", kind: "input" }, { id: "a", kind: "transform", input: "a", operation: { kind: "flip", axis: "horizontal" } },
      { id: "out", kind: "output", input: "a" }])), "cycle");
    expectCode(() => parseCreativeRecipe(recipe([{ id: "input", kind: "input" }, { id: "a", kind: "transform", input: "b", operation: { kind: "flip", axis: "horizontal" } },
      { id: "b", kind: "transform", input: "a", operation: { kind: "flip", axis: "vertical" } }, { id: "out", kind: "output", input: "b" }])), "cycle");
  });
  it("입력 노드는 정확히 하나이고 출력은 한 개 이상이어야 한다", () => {
    expectCode(() => parseCreativeRecipe(recipe([{ id: "a", kind: "input" }, { id: "b", kind: "input" }, { id: "out", kind: "output", input: "a" }])), "input-count");
    expectCode(() => parseCreativeRecipe(recipe([{ id: "a", kind: "input" }, { id: "b", kind: "transform", input: "a", operation: { kind: "flip", axis: "horizontal" } }])), "missing-output");
  });
  it("외부 URL·추가 필드·알 수 없는 작업·범위 밖 색보정 값을 템플릿에 허용하지 않는다", () => {
    for (const operation of [{ kind: "fetch", url: "https://example.invalid/image.png" }, { kind: "adjust", exposure: Infinity, contrast: 1, saturation: 1 },
      { kind: "adjust", exposure: 0, contrast: -1, saturation: 1 }, { kind: "resize", width: 4096, height: 4096 }, { kind: "rotate", direction: "clockwise", url: "https://example.invalid" }]) {
      expectCode(() => parseCreativeRecipe({ version: 1, name: "invalid", nodes: [{ id: "in", kind: "input" }, { id: "op", kind: "transform", input: "in", operation }, { id: "out", kind: "output", input: "op" }] }), "invalid-operation");
    }
    expectCode(() => parseCreativeRecipe({ ...createCreativeRecipe(), accessToken: "not-a-secret" }), "invalid-template");
  });
  it("노드 상한과 JSON 길이·버전을 검사하고 정상 템플릿만 왕복한다", () => {
    expectCode(() => parseCreativeRecipe({ ...createCreativeRecipe(), version: 2 }), "invalid-template");
    expectCode(() => parseCreativeRecipeJson("[".repeat(CREATIVE_RECIPE_LIMITS.templateCharacters + 1)), "invalid-template");
    expectCode(() => parseCreativeRecipeJson("{"), "invalid-template");
    expectCode(() => parseCreativeRecipe({ ...createCreativeRecipe(), nodes: Array.from({ length: 33 }, (_, i) => ({ kind: "input", id: "in" + i })) }), "invalid-template");
    expect(parseCreativeRecipeJson(serializeCreativeRecipe(chain()))).toEqual(chain());
    expect(serializeCreativeRecipe(chain())).not.toContain("data:image");
  });
  it("1~8개 원본·중복 ID·이미지 형식·픽셀 예산을 실행 전에 검사한다", () => {
    expectCode(() => preflightCreativeRecipe(chain(), []), "batch-limit");
    expectCode(() => preflightCreativeRecipe(chain(), Array.from({ length: 9 }, (_, i) => asset(String(i)))), "batch-limit");
    expectCode(() => preflightCreativeRecipe(chain(), [asset(), asset()]), "invalid-asset");
    expectCode(() => preflightCreativeRecipe(chain(), [{ ...asset(), dataUrl: "https://example.invalid/a.png" }]), "invalid-asset");
    expectCode(() => preflightCreativeRecipe(chain(), [{ ...asset(), dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }]), "invalid-asset");
    expectCode(() => preflightCreativeRecipe(chain(), [asset("big", 4096, 4096)]), "invalid-asset");
    expectCode(() => preflightCreativeRecipe(chain(), [asset("one", 2048, 2048), asset("two", 2048, 2048), asset("three", 2048, 2048)]), "budget");
    expect(preflightCreativeRecipe(createCreativeRecipe(), Array.from({ length: 8 }, (_, i) => asset(String(i))))).toHaveLength(2);
  });
  it("예산 오류에서는 실제 변환을 한 번도 호출하지 않는다", async () => {
    const execute = vi.fn(transform);
    await expect(runCreativeRecipe(chain(), [asset("one", 2048, 2048), asset("two", 2048, 2048), asset("three", 2048, 2048)], { transform: execute })).rejects.toMatchObject({ code: "budget" });
    expect(execute).not.toHaveBeenCalled();
  });
  it("실패한 가지의 하위 출력만 막고 독립 가지와 먼저 완성한 이미지는 보존한다", async () => {
    const graph = recipe([{ id: "in", kind: "input" }, { id: "bad", kind: "transform", input: "in", operation: { kind: "flip", axis: "horizontal" } },
      { id: "bad-out", kind: "output", input: "bad" }, { id: "good", kind: "transform", input: "in", operation: { kind: "rotate", direction: "clockwise" } },
      { id: "good-out", kind: "output", input: "good" }]);
    const execute: CreativeRecipeExecutor["transform"] = async (image, operation) => {
      if (operation.kind === "flip") throw new Error("decode failed"); return transform(image, operation);
    };
    const report = await runCreativeRecipe(graph, [asset()], { transform: execute });
    expect(report.steps.map((step) => [step.nodeId, step.status])).toEqual([["in", "completed"], ["bad", "failed"], ["bad-out", "blocked"], ["good", "completed"], ["good-out", "completed"]]);
    expect(report.failed).toBe(true); expect(report.steps.at(-1)?.image).toMatchObject({ width: 1, height: 2 });
  });
  it("변환기가 잘못된 크기나 외부 URL을 반환하면 성공 결과로 보관하지 않는다", async () => {
    for (const execute of [async () => asset(), async () => ({ ...asset(), width: 1, height: 2, dataUrl: "https://example.invalid" })]) {
      const report = await runCreativeRecipe(chain(), [asset()], { transform: execute });
      expect(report.steps.find((step) => step.nodeId === "rotate")).toMatchObject({ status: "failed", error: "invalid-result" });
      expect(report.steps.filter((step) => step.nodeKind === "output").every((step) => !step.image)).toBe(true);
    }
  });
  it("미리 취소된 배치는 변환하지 않고 모든 노드를 취소로 남긴다", async () => {
    const controller = new AbortController(); controller.abort(); const execute = vi.fn(transform);
    const report = await runCreativeRecipe(chain(), [asset()], { transform: execute, signal: controller.signal });
    expect(execute).not.toHaveBeenCalled(); expect(report.cancelled).toBe(true);
    expect(report.steps.every((step) => step.status === "cancelled")).toBe(true);
  });
  it("변환 도중 취소하면 늦은 결과를 적용하지 않고 이전 원본과 완료 노드는 남긴다", async () => {
    const controller = new AbortController();
    const execute = vi.fn<CreativeRecipeExecutor["transform"]>(async (image, operation) => {
      if (operation.kind === "resize") controller.abort(); return transform(image, operation);
    });
    const report = await runCreativeRecipe(chain(), [asset("one"), asset("two")], { transform: execute, signal: controller.signal });
    expect(execute).toHaveBeenCalledTimes(2); expect(report.cancelled).toBe(true);
    expect(report.steps.slice(0, 4).map((step) => step.status)).toEqual(["completed", "completed", "cancelled", "cancelled"]);
    expect(report.steps[1]?.image).toMatchObject({ width: 1, height: 2 });
    expect(report.steps.slice(4).every((step) => step.status === "cancelled")).toBe(true);
  });
  it("호출 후 원본 선택과 표시 순서가 바뀌어도 캡처한 입력으로 실행한다", async () => {
    const first = { ...asset() }; const graph = chain(); const execute = vi.fn(transform);
    const running = runCreativeRecipe(graph, [first], { transform: execute });
    first.width = 32; first.name = "changed.png";
    const report = await running;
    expect(execute.mock.calls[0]?.[0]).toMatchObject({ name: "image.png", width: 2 });
    expect(report.steps.at(-1)?.image).toMatchObject({ name: "image.png", width: 4, height: 3 });
  });
  it("진행 이벤트는 모든 배치 노드의 완료 상태를 한 번씩 보고한다", async () => {
    const progress = vi.fn(); const report = await runCreativeRecipe(chain(), [asset("one"), asset("two")], { transform, onProgress: progress });
    expect(progress).toHaveBeenCalledTimes(8); expect(progress.mock.calls.map((call) => call[1])).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(progress.mock.calls.every((call) => call[2] === 8)).toBe(true);
    expect(report.steps).toHaveLength(8);
  });
});

function rasterFixtureUrl(source: CreativeRaster): string {
  const chunk = (name: string, bytes: Uint8Array) => {
    const result = Buffer.alloc(bytes.length + 12);
    result.writeUInt32BE(bytes.length, 0);
    result.write(name, 4, 4, "ascii");
    result.set(bytes, 8);
    let crc = 0xffffffff;
    for (const byte of result.subarray(4, 8 + bytes.length)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, bytes.length + 8);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(source.width, 0);
  header.writeUInt32BE(source.height, 4);
  header[8] = 8; header[9] = 6;
  const stride = source.width * 4;
  const rows = Buffer.alloc((stride + 1) * source.height);
  for (let y = 0; y < source.height; y += 1) rows.set(source.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  return "data:image/png;base64," + Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)), chunk("IEND", new Uint8Array()),
  ]).toString("base64");
}

/** 브라우저 이미지 I/O만 메모리로 연결하며 실행기와 픽셀 변환은 실제 제품 구현을 사용한다. */
function rasterExecutor(sources: readonly { readonly id: string; readonly raster: CreativeRaster }[]) {
  const pixels = new Map<string, CreativeRaster>();
  const image = (name: string, raster: CreativeRaster): CreativeRecipeImage => {
    const dataUrl = rasterFixtureUrl(raster); pixels.set(dataUrl, raster);
    return { dataUrl, name, width: raster.width, height: raster.height };
  };
  const read = (value: CreativeRecipeImage | undefined): CreativeRaster => {
    const raster = value && pixels.get(value.dataUrl);
    if (!raster) throw new Error("래스터 fixture 원본 누락");
    return raster;
  };
  const assets = sources.map((source) => ({ id: source.id, ...image(source.id + ".png", source.raster) }));
  const transform: CreativeRecipeExecutor["transform"] = async (value, operation) => {
    const result = applyCreativeRasterOperation(read(value), toCreativeRasterOperation(operation));
    return image(value.name, result);
  };
  return { assets, transform, read };
}

describe("작업 그래프와 실제 래스터 엔진의 연결", () => {
  const spatialCases: {
    name: string; operation: CreativeRecipeOperation; width: number; height: number; labels: number[];
  }[] = [
    { name: "오른쪽 회전", operation: { kind: "rotate", direction: "clockwise" }, width: 3, height: 2, labels: [5, 3, 1, 6, 4, 2] },
    { name: "왼쪽 회전", operation: { kind: "rotate", direction: "counterclockwise" }, width: 3, height: 2, labels: [2, 4, 6, 1, 3, 5] },
    { name: "수평 반전", operation: { kind: "flip", axis: "horizontal" }, width: 2, height: 3, labels: [2, 1, 4, 3, 6, 5] },
    { name: "수직 반전", operation: { kind: "flip", axis: "vertical" }, width: 2, height: 3, labels: [5, 6, 3, 4, 1, 2] },
  ];
  it.each(spatialCases)("$name 템플릿이 올바른 명령과 RGBA 결과로 실행된다", async (testCase) => {
    const original: CreativeRaster = {
      width: 2, height: 3,
      data: new Uint8ClampedArray([1, 2, 3, 4, 5, 6].flatMap((label) => [label, label + 10, label + 20, 256 - label])),
    };
    const before = original.data.slice();
    const io = rasterExecutor([{ id: "original", raster: original }]);
    const graph = parseCreativeRecipeJson(serializeCreativeRecipe(recipe([
      { id: "input", kind: "input" },
      { id: "transform", kind: "transform", input: "input", operation: testCase.operation },
      { id: "output", kind: "output", input: "transform" },
    ])));
    const report = await runCreativeRecipe(graph, io.assets, { transform: io.transform });
    expect(report).toMatchObject({ failed: false, cancelled: false });
    expect(report.steps.map((step) => step.status)).toEqual(["completed", "completed", "completed"]);
    const output = report.steps.find((step) => step.nodeId === "output")?.image;
    expect(output).toMatchObject({ name: "original.png", width: testCase.width, height: testCase.height });
    expect(Array.from(io.read(output).data)).toEqual(testCase.labels.flatMap((label) => [label, label + 10, label + 20, 256 - label]));
    expect(original.data).toEqual(before);
  });

  it("회전·반전·리사이즈·색보정 배치가 중간 픽셀을 다음 단계로 전달하고 원본을 보존한다", async () => {
    const originals: CreativeRaster[] = [
      { width: 2, height: 1, data: new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]) },
      { width: 2, height: 1, data: new Uint8ClampedArray([20, 40, 60, 255, 60, 80, 100, 255]) },
    ];
    const before = originals.map((original) => original.data.slice());
    const io = rasterExecutor(originals.map((raster, index) => ({ id: "source-" + index, raster })));
    const nodes: CreativeRecipe["nodes"] = [
      { id: "input", kind: "input" },
      { id: "rotate", kind: "transform", input: "input", operation: { kind: "rotate", direction: "clockwise" } },
      { id: "flip", kind: "transform", input: "rotate", operation: { kind: "flip", axis: "vertical" } },
      { id: "resize", kind: "transform", input: "flip", operation: { kind: "resize", width: 1, height: 3 } },
      { id: "adjust", kind: "transform", input: "resize", operation: { kind: "adjust", exposure: 1, contrast: 0.5, saturation: 0 } },
      { id: "preview", kind: "output", input: "rotate" },
      { id: "final", kind: "output", input: "adjust" },
    ];
    const graph = parseCreativeRecipeJson(serializeCreativeRecipe(recipe([...nodes].reverse())));
    const report = await runCreativeRecipe(graph, io.assets, { transform: io.transform });
    expect(report).toMatchObject({ failed: false, cancelled: false });
    expect(report.steps).toHaveLength(14);
    expect(report.steps.every((step) => step.status === "completed")).toBe(true);
    for (const [index, shades] of [[0, [113, 98, 83]], [1, [141, 121, 101]]] as const) {
      const output = report.steps.find((step) => step.assetId === "source-" + index && step.nodeId === "final")?.image;
      expect(output).toMatchObject({ name: "source-" + index + ".png", width: 1, height: 3 });
      expect(Array.from(io.read(output).data)).toEqual(shades.flatMap((shade) => [shade, shade, shade, 255]));
      const preview = report.steps.find((step) => step.assetId === "source-" + index && step.nodeId === "preview")?.image;
      expect(preview).toMatchObject({ width: 1, height: 2 });
      expect(io.read(preview).data).toEqual(before[index]);
      expect(originals[index].data).toEqual(before[index]);
    }
  });
});

