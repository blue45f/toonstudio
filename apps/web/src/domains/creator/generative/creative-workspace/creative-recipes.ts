/** 명시적으로 실행하는 이미지 작업 그래프. 템플릿에는 이미지·주소·인증정보를 넣지 않는다. */
import type { CreativeRasterOperation } from "./creative-raster";
import type { CreativeGenerationCandidate, CreativeGenerationOutcome } from "./creative-generation";

export const CREATIVE_RECIPE_LIMITS = Object.freeze({
  nodes: 32, batch: 8, edge: 4096, pixels: 4_194_304,
  retainedPixels: 16_777_216, dataUrlCharacters: 24 * 1024 * 1024,
  retainedCharacters: 48 * 1024 * 1024, templateCharacters: 65_536,
  aiRequests: 8, promptCharacters: 4_000,
  // 기존 생성 경로는 base64 16MiB까지 반환한다. 전송 전에 한 후보의 보존 공간을 확보한다.
  generatedCharacters: 16 * 1024 * 1024 + 64,
});
export interface CreativeRecipeImage {
  readonly dataUrl: string; readonly name: string; readonly width: number; readonly height: number;
  readonly prompt?: string; readonly provider?: string; readonly model?: string;
}
export interface CreativeRecipeAsset extends CreativeRecipeImage { readonly id: string }
export type CreativeRecipeOperation =
  | { readonly kind: "rotate"; readonly direction: "clockwise" | "counterclockwise" }
  | { readonly kind: "flip"; readonly axis: "horizontal" | "vertical" }
  | { readonly kind: "resize"; readonly width: number; readonly height: number }
  | { readonly kind: "adjust"; readonly exposure: number; readonly contrast: number; readonly saturation: number };

/** 템플릿의 작업 종류와 래스터 엔진의 명령 형식을 한 경계에서 연결한다. */
export function toCreativeRasterOperation(operation: CreativeRecipeOperation): CreativeRasterOperation {
  switch (operation.kind) {
    case "rotate": return { type: "rotate", direction: operation.direction };
    case "flip": return { type: "flip", axis: operation.axis };
    case "resize": return { type: "resize", width: operation.width, height: operation.height };
    case "adjust": return { type: "adjust", exposure: operation.exposure, contrast: operation.contrast, saturation: operation.saturation };
  }
}

export type CreativeRecipeNode =
  | { readonly id: string; readonly kind: "input" }
  | { readonly id: string; readonly kind: "output"; readonly input: string }
  | { readonly id: string; readonly kind: "ai-image"; readonly input: string; readonly routeId: string; readonly prompt: string }
  | { readonly id: string; readonly kind: "transform"; readonly input: string; readonly operation: CreativeRecipeOperation };
export type CreativeRecipeAiNode = Extract<CreativeRecipeNode, { kind: "ai-image" }>;
export interface CreativeRecipe { readonly version: 1; readonly name: string; readonly nodes: readonly CreativeRecipeNode[] }
export type CreativeRecipeErrorCode = "invalid-template" | "invalid-node" | "invalid-operation" | "duplicate-node" | "missing-input" | "output-as-input" | "cycle" | "input-count" | "missing-output" | "invalid-asset" | "batch-limit" | "budget" | "invalid-result" | "invalid-ai-node" | "ai-request-limit" | "ai-unavailable" | "generation-failed" | "observer-failed";
export class CreativeRecipeError extends Error {
  constructor(readonly code: CreativeRecipeErrorCode) { super(code); this.name = "CreativeRecipeError"; }
}

function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function fail(code: CreativeRecipeErrorCode): never { throw new CreativeRecipeError(code); }
function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean { return Object.keys(value).every((key) => keys.includes(key)); }
function identifier(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/u.test(value); }
function bounded(value: unknown, min: number, max: number): value is number { return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max; }
function dimensions(width: unknown, height: unknown): width is number {
  return bounded(width, 1, CREATIVE_RECIPE_LIMITS.edge) && bounded(height, 1, CREATIVE_RECIPE_LIMITS.edge)
    && Number.isInteger(width) && Number.isInteger(height) && width * height <= CREATIVE_RECIPE_LIMITS.pixels;
}

function parseOperation(value: unknown): CreativeRecipeOperation {
  if (!record(value)) return fail("invalid-operation");
  if (value.kind === "rotate" && exactKeys(value, ["kind", "direction"]) && (value.direction === "clockwise" || value.direction === "counterclockwise")) return { kind: "rotate", direction: value.direction };
  if (value.kind === "flip" && exactKeys(value, ["kind", "axis"]) && (value.axis === "horizontal" || value.axis === "vertical")) return { kind: "flip", axis: value.axis };
  if (value.kind === "resize" && exactKeys(value, ["kind", "width", "height"]) && typeof value.height === "number" && dimensions(value.width, value.height)) return { kind: "resize", width: value.width, height: value.height };
  if (value.kind === "adjust" && exactKeys(value, ["kind", "exposure", "contrast", "saturation"]) && bounded(value.exposure, -3, 3) && bounded(value.contrast, 0, 2) && bounded(value.saturation, 0, 2)) return { kind: "adjust", exposure: value.exposure, contrast: value.contrast, saturation: value.saturation };
  return fail("invalid-operation");
}
function parseNode(value: unknown): CreativeRecipeNode {
  if (!record(value) || !identifier(value.id)) return fail("invalid-node");
  if (value.kind === "input" && exactKeys(value, ["id", "kind"])) return { id: value.id, kind: "input" };
  if (!identifier(value.input)) return fail("missing-input");
  if (value.kind === "output" && exactKeys(value, ["id", "kind", "input"])) return { id: value.id, kind: "output", input: value.input };
  if (value.kind === "ai-image") {
    if (!exactKeys(value, ["id", "kind", "input", "routeId", "prompt"])
      || typeof value.routeId !== "string" || !/^[A-Za-z0-9_:-]{1,242}$/u.test(value.routeId)
      || typeof value.prompt !== "string" || !value.prompt.trim() || value.prompt.length > CREATIVE_RECIPE_LIMITS.promptCharacters) return fail("invalid-ai-node");
    return { id: value.id, kind: "ai-image", input: value.input, routeId: value.routeId, prompt: value.prompt.trim() };
  }
  if (value.kind === "transform" && exactKeys(value, ["id", "kind", "input", "operation"])) return { id: value.id, kind: "transform", input: value.input, operation: parseOperation(value.operation) };
  return fail("invalid-node");
}

/** 연결 순서로 정렬하며, 배열의 표시 순서는 실행 순서로 신뢰하지 않는다. */
export function sortCreativeRecipeNodes(recipe: CreativeRecipe): readonly CreativeRecipeNode[] {
  const nodes = new Map<string, CreativeRecipeNode>();
  for (const node of recipe.nodes) { if (nodes.has(node.id)) fail("duplicate-node"); nodes.set(node.id, node); }
  if (recipe.nodes.filter((node) => node.kind === "input").length !== 1) fail("input-count");
  if (!recipe.nodes.some((node) => node.kind === "output")) fail("missing-output");
  for (const node of nodes.values()) {
    if (node.kind === "input") continue;
    const source = nodes.get(node.input);
    if (!source) fail("missing-input");
    if (source.kind === "output") fail("output-as-input");
  }
  const ordered: CreativeRecipeNode[] = [];
  const visited = new Set<string>(); const visiting = new Set<string>();
  const visit = (node: CreativeRecipeNode) => {
    if (visited.has(node.id)) return;
    if (visiting.has(node.id)) fail("cycle");
    visiting.add(node.id);
    if (node.kind !== "input") { const dependency = nodes.get(node.input); if (!dependency) fail("missing-input"); visit(dependency); }
    visiting.delete(node.id); visited.add(node.id); ordered.push(node);
  };
  for (const node of recipe.nodes) visit(node);
  return ordered;
}
export function parseCreativeRecipe(value: unknown): CreativeRecipe {
  if (!record(value) || !exactKeys(value, ["version", "name", "nodes"]) || value.version !== 1 || typeof value.name !== "string" || !value.name.trim() || value.name.length > 120 || !Array.isArray(value.nodes) || value.nodes.length < 2 || value.nodes.length > CREATIVE_RECIPE_LIMITS.nodes) return fail("invalid-template");
  const recipe: CreativeRecipe = { version: 1, name: value.name.trim(), nodes: value.nodes.map(parseNode) };
  sortCreativeRecipeNodes(recipe);
  if (JSON.stringify(recipe).length > CREATIVE_RECIPE_LIMITS.templateCharacters) return fail("invalid-template");
  return recipe;
}
/** 전체 연결의 오류는 검증하되, 실제 출력의 조상만 실행한다. 숨은 AI 노드는 요청하지 않는다. */
export function executableCreativeRecipeNodes(recipe: CreativeRecipe): readonly CreativeRecipeNode[] {
  const ordered = sortCreativeRecipeNodes(recipe); const required = new Set<string>();
  const nodes = new Map(ordered.map((node) => [node.id, node]));
  const include = (node: CreativeRecipeNode) => {
    if (required.has(node.id)) return;
    required.add(node.id);
    if (node.kind !== "input") { const source = nodes.get(node.input); if (source) include(source); }
  };
  for (const node of ordered) if (node.kind === "output") include(node);
  return ordered.filter((node) => required.has(node.id));
}
export function creativeRecipeRequestCount(recipe: CreativeRecipe, sources: number): number {
  return executableCreativeRecipeNodes(recipe).filter((node) => node.kind === "ai-image").length * sources;
}
export function parseCreativeRecipeJson(text: string): CreativeRecipe {
  if (text.length > CREATIVE_RECIPE_LIMITS.templateCharacters) return fail("invalid-template");
  let value: unknown; try { value = JSON.parse(text); } catch { return fail("invalid-template"); }
  return parseCreativeRecipe(value);
}
export function serializeCreativeRecipe(recipe: CreativeRecipe): string {
  const text = JSON.stringify(parseCreativeRecipe(recipe), null, 2);
  if (text.length > CREATIVE_RECIPE_LIMITS.templateCharacters) return fail("invalid-template");
  return text;
}
export function createCreativeRecipe(): CreativeRecipe {
  return { version: 1, name: "Image recipe", nodes: [{ id: "source", kind: "input" }, { id: "output", kind: "output", input: "source" }] };
}

function validateImage(image: CreativeRecipeImage, error: CreativeRecipeErrorCode): void {
  if (!image || !dimensions(image.width, image.height) || typeof image.name !== "string" || !image.name.trim() || image.name.length > 240
    || typeof image.dataUrl !== "string" || image.dataUrl.length > CREATIVE_RECIPE_LIMITS.dataUrlCharacters) fail(error);
  const prefix = /^data:image\/(png|jpeg|webp);base64,/u.exec(image.dataUrl);
  if (!prefix) fail(error);
  const payload = image.dataUrl.slice(prefix[0].length);
  if (!payload || payload.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(payload)) fail(error);
}

/** 모든 원본과 예상 중간 해상도를 실행 전에 검사한다. 한 번에 보존할 원본·변환 픽셀도 제한한다. */
export function preflightCreativeRecipe(recipe: CreativeRecipe, assets: readonly CreativeRecipeAsset[], retainedCharacters = 0): readonly CreativeRecipeNode[] {
  const validated = parseCreativeRecipe(recipe); const ordered = executableCreativeRecipeNodes(validated);
  if (!Array.isArray(assets) || assets.length < 1 || assets.length > CREATIVE_RECIPE_LIMITS.batch) fail("batch-limit");
  if (!Number.isSafeInteger(retainedCharacters) || retainedCharacters < 0) fail("budget");
  const requests = ordered.filter((node) => node.kind === "ai-image").length * assets.length;
  if (requests > CREATIVE_RECIPE_LIMITS.aiRequests) fail("ai-request-limit");
  const ids = new Set<string>(); let totalPixels = 0; let totalCharacters = retainedCharacters;
  for (const asset of assets) {
    validateImage(asset, "invalid-asset");
    if (typeof asset.id !== "string" || !asset.id || asset.id.length > 240 || ids.has(asset.id)) fail("invalid-asset");
    ids.add(asset.id); totalCharacters += asset.dataUrl.length;
    const sizes = new Map<string, { width: number; height: number }>();
    for (const node of ordered) {
      let size = { width: asset.width, height: asset.height };
      if (node.kind !== "input") { const source = sizes.get(node.input); if (!source) fail("missing-input"); size = source; }
      if (node.kind === "ai-image") size = { width: 1024, height: 1024 };
      if (node.kind === "transform") {
        if (node.operation.kind === "rotate") size = { width: size.height, height: size.width };
        if (node.operation.kind === "resize") size = { width: node.operation.width, height: node.operation.height };
      }
      if (node.kind !== "output") totalPixels += size.width * size.height;
      sizes.set(node.id, size);
    }
  }
  if (requests) totalCharacters += CREATIVE_RECIPE_LIMITS.generatedCharacters;
  if (totalPixels > CREATIVE_RECIPE_LIMITS.retainedPixels || totalCharacters > CREATIVE_RECIPE_LIMITS.retainedCharacters) fail("budget");
  return ordered;
}

export type CreativeRecipeStepStatus = "completed" | "failed" | "blocked" | "cancelled";
export interface CreativeRecipeStep {
  readonly assetId: string; readonly nodeId: string; readonly nodeKind: CreativeRecipeNode["kind"];
  readonly status: CreativeRecipeStepStatus; readonly image?: CreativeRecipeImage;
  readonly error?: CreativeRecipeErrorCode | "transform-failed";
  /** 이미 받은 유료 원본은 후속 예산·취소·실패와 별도로 보존한다. */
  readonly candidate?: CreativeGenerationCandidate;
}
export interface CreativeRecipeReport { readonly steps: readonly CreativeRecipeStep[]; readonly cancelled: boolean; readonly failed: boolean; readonly error?: "observer-failed" }
export interface CreativeRecipeExecutor {
  readonly signal?: AbortSignal;
  readonly retainedCharacters?: number;
  readonly assertCurrent?: () => void;
  readonly transform: (image: CreativeRecipeImage, operation: CreativeRecipeOperation, signal?: AbortSignal) => Promise<CreativeRecipeImage>;
  readonly generate?: (image: CreativeRecipeImage, node: CreativeRecipeAiNode, retain: (candidate: CreativeGenerationCandidate) => void) => Promise<CreativeGenerationOutcome>;
  readonly onProgress?: (step: CreativeRecipeStep, finished: number, total: number) => void;
}

/** 로컬 가지는 독립 실행한다. 첫 실패 뒤 추가 AI 요청은 멈추며 받은 후보는 항상 보고한다. */
export async function runCreativeRecipe(recipe: CreativeRecipe, assets: readonly CreativeRecipeAsset[], executor: CreativeRecipeExecutor): Promise<CreativeRecipeReport> {
  const ordered = preflightCreativeRecipe(recipe, assets, executor.retainedCharacters);
  const inputs = assets.map((asset) => ({ ...asset }));
  const steps: CreativeRecipeStep[] = [];
  let retainedCharacters = inputs.reduce((total, asset) => total + asset.dataUrl.length, executor.retainedCharacters ?? 0);
  let retainedPixels = inputs.reduce((total, asset) => total + asset.width * asset.height, 0);
  let paidStopped = false; let cancelled = false; let observerFailed = false; let observer = executor.onProgress;
  const current = () => {
    try { executor.assertCurrent?.(); } catch { cancelled = true; }
    if (executor.signal?.aborted) cancelled = true;
    return !cancelled;
  };
  const publish = (step: CreativeRecipeStep) => {
    steps.push(step);
    if (step.status === "failed" || step.status === "cancelled") paidStopped = true;
    try { observer?.(step, steps.length, ordered.length * inputs.length); }
    catch { observer = undefined; observerFailed = true; paidStopped = true; }
  };
  for (const asset of inputs) {
    const completed = new Map<string, CreativeRecipeImage>();
    for (const node of ordered) {
      const base = { assetId: asset.id, nodeId: node.id, nodeKind: node.kind };
      if (!current()) { publish({ ...base, status: "cancelled" }); continue; }
      if (observerFailed || (node.kind === "ai-image" && paidStopped)) { publish({ ...base, status: "blocked" }); continue; }
      if (node.kind === "input") { completed.set(node.id, asset); publish({ ...base, status: "completed", image: asset }); continue; }
      const source = completed.get(node.input);
      if (!source) { publish({ ...base, status: "blocked" }); continue; }
      if (node.kind === "output") { completed.set(node.id, source); publish({ ...base, status: "completed", image: source }); continue; }
      let step: CreativeRecipeStep;
      const paid: { candidate?: CreativeGenerationCandidate } = {};
      const retain = (received: CreativeGenerationCandidate) => {
        if (paid.candidate) return;
        paid.candidate = { ...received }; retainedCharacters += received.dataUrl.length;
      };
      try {
        // 동기 래스터 계산 사이에 브라우저가 취소·진행 상태를 처리할 시간을 준다.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (!current()) { publish({ ...base, status: "cancelled" }); continue; }
        let image: CreativeRecipeImage;
        if (node.kind === "ai-image") {
          if (!executor.generate) fail("ai-unavailable");
          if (retainedCharacters + CREATIVE_RECIPE_LIMITS.generatedCharacters > CREATIVE_RECIPE_LIMITS.retainedCharacters) fail("budget");
          const outcome = await executor.generate({ ...source }, node, retain);
          for (const received of outcome.candidates) retain(received);
          const candidate = paid.candidate;
          // 받은 원본은 취소·후속 검증보다 먼저 candidate에 보존한다.
          if (!current() || outcome.status === "cancelled") { cancelled = true; publish({ ...base, status: "cancelled", ...(candidate ? { candidate } : {}) }); continue; }
          if (outcome.status !== "completed" || !candidate) fail("generation-failed");
          image = { dataUrl: candidate.dataUrl, name: candidate.name, width: candidate.width, height: candidate.height,
            prompt: candidate.prompt, provider: candidate.provider, model: candidate.model };
        } else {
          image = await executor.transform({ ...source }, { ...node.operation }, executor.signal);
          if (!current()) { publish({ ...base, status: "cancelled" }); continue; }
        }
        validateImage(image, "invalid-result");
        if (node.kind === "transform") {
          const expected = node.operation.kind === "rotate" ? { width: source.height, height: source.width }
            : node.operation.kind === "resize" ? node.operation : source;
          if (image.width !== expected.width || image.height !== expected.height) fail("invalid-result");
          if (retainedCharacters + image.dataUrl.length > CREATIVE_RECIPE_LIMITS.retainedCharacters) fail("budget");
          retainedCharacters += image.dataUrl.length;
        }
        if (retainedCharacters > CREATIVE_RECIPE_LIMITS.retainedCharacters || retainedPixels + image.width * image.height > CREATIVE_RECIPE_LIMITS.retainedPixels) fail("budget");
        retainedPixels += image.width * image.height;
        const result = { ...image }; completed.set(node.id, result); step = { ...base, status: "completed", image: result, ...(paid.candidate ? { candidate: paid.candidate } : {}) };
      } catch (error) {
        step = { ...base, status: current() ? "failed" : "cancelled", error: error instanceof CreativeRecipeError ? error.code : node.kind === "ai-image" ? "generation-failed" : "transform-failed", ...(paid.candidate ? { candidate: paid.candidate } : {}) };
      }
      publish(step);
    }
  }
  return { steps, cancelled: !current(), failed: observerFailed || steps.some((step) => step.status === "failed" || step.status === "blocked"), ...(observerFailed ? { error: "observer-failed" as const } : {}) };
}

