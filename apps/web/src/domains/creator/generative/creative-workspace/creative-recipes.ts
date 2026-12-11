/** 명시적으로 실행하는 이미지 작업 그래프. 템플릿에는 이미지·주소·인증정보를 넣지 않는다. */
import type { CreativeRasterOperation } from "./creative-raster";
import type { CreativeGenerationCandidate, CreativeGenerationOutcome } from "./creative-generation";

export const CREATIVE_RECIPE_LIMITS = Object.freeze({
  nodes: 32, batch: 8, edge: 4096, pixels: 4_194_304,
  retainedPixels: 16_777_216, dataUrlCharacters: 24 * 1024 * 1024,
  retainedCharacters: 48 * 1024 * 1024, templateCharacters: 65_536, templateBytes: 65_536 * 4,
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
export type CreativeRecipeErrorCode = "invalid-template" | "invalid-node" | "invalid-operation" | "duplicate-node" | "missing-input" | "output-as-input" | "cycle" | "input-count" | "missing-output" | "invalid-asset" | "batch-limit" | "budget" | "run-active" | "invalid-result" | "invalid-ai-node" | "ai-request-limit" | "ai-unavailable" | "generation-failed" | "observer-failed";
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

export type CreativeRecipeImageFootprint = Pick<CreativeRecipeImage, "dataUrl" | "width" | "height">;
export interface CreativeRecipeRetention {
  readonly retainedCharacters?: number;
  readonly retainedPixels?: number;
  readonly retainedImages?: readonly CreativeRecipeImageFootprint[];
  readonly retainedLimits?: { readonly characters: number; readonly pixels: number };
}
/** 출력 별칭·같은 후보의 원본/결과 카드는 같은 이미지 한 장으로 센다. */
export function creativeRecipeImageUsage(images: readonly CreativeRecipeImageFootprint[]) {
  const unique = new Map<string, CreativeRecipeImageFootprint>();
  for (const image of images) {
    const previous = unique.get(image.dataUrl);
    if (!previous || previous.width * previous.height < image.width * image.height) {
      unique.set(image.dataUrl, { dataUrl: previous?.dataUrl ?? image.dataUrl, width: image.width, height: image.height });
    }
  }
  const values = [...unique.values()];
  return { images: values, characters: values.reduce((total, image) => total + image.dataUrl.length, 0), pixels: values.reduce((total, image) => total + image.width * image.height, 0) };
}
function imageAccounting(input: number | CreativeRecipeRetention) {
  const retained: CreativeRecipeRetention = typeof input === "number" ? { retainedCharacters: input } : input;
  let characters = retained.retainedCharacters ?? 0; let pixels = retained.retainedPixels ?? 0;
  const limits = retained.retainedLimits ?? { characters: CREATIVE_RECIPE_LIMITS.retainedCharacters, pixels: CREATIVE_RECIPE_LIMITS.retainedPixels };
  if (![characters, pixels, limits.characters, limits.pixels].every((value) => Number.isSafeInteger(value) && value >= 0)
    || limits.characters > CREATIVE_RECIPE_LIMITS.retainedCharacters || limits.pixels > CREATIVE_RECIPE_LIMITS.retainedPixels) fail("budget");
  const known = creativeRecipeImageUsage(retained.retainedImages ?? []);
  if (known.characters > characters || known.pixels > pixels) fail("budget");
  const images = new Map(known.images.map((image) => [image.dataUrl, image.width * image.height]));
  return {
    limits, get characters() { return characters; }, get pixels() { return pixels; },
    remember(image: CreativeRecipeImageFootprint) {
      const previous = images.get(image.dataUrl); const next = image.width * image.height;
      if (previous === undefined) characters += image.dataUrl.length;
      pixels += Math.max(0, next - (previous ?? 0)); images.set(image.dataUrl, Math.max(previous ?? 0, next));
    },
  };
}

/** 지정한 원본 크기를 기준으로 실행할 중간 단계의 픽셀 수만 합한다. */
export function plannedCreativePixels(ordered: readonly CreativeRecipeNode[], width: number, height: number): number {
  let plannedPixels = 0;
  const sizes = new Map<string, { width: number; height: number }>();
  for (const node of ordered) {
    let size = { width, height };
    if (node.kind !== "input") { const source = sizes.get(node.input); if (!source) fail("missing-input"); size = source; }
    if (node.kind === "ai-image") size = { width: 1024, height: 1024 };
    if (node.kind === "transform") {
      if (node.operation.kind === "rotate") size = { width: size.height, height: size.width };
      if (node.operation.kind === "resize") size = { width: node.operation.width, height: node.operation.height };
    }
    if (node.kind !== "input" && node.kind !== "output") plannedPixels += size.width * size.height;
    sizes.set(node.id, size);
  }
  return plannedPixels;
}

/** 이전 실행의 고유 이미지와 이번 실행의 예상 중간 해상도를 첫 요청 전에 함께 검사한다. */
export function preflightCreativeRecipe(recipe: CreativeRecipe, assets: readonly CreativeRecipeAsset[], retained: number | CreativeRecipeRetention = 0): readonly CreativeRecipeNode[] {
  const validated = parseCreativeRecipe(recipe); const ordered = executableCreativeRecipeNodes(validated);
  if (!Array.isArray(assets) || assets.length < 1 || assets.length > CREATIVE_RECIPE_LIMITS.batch) fail("batch-limit");
  const usage = imageAccounting(retained);
  const requests = ordered.filter((node) => node.kind === "ai-image").length * assets.length;
  if (requests > CREATIVE_RECIPE_LIMITS.aiRequests) fail("ai-request-limit");
  const ids = new Set<string>(); let plannedPixels = 0;
  for (const asset of assets) {
    validateImage(asset, "invalid-asset");
    if (typeof asset.id !== "string" || !asset.id || asset.id.length > 240 || ids.has(asset.id)) fail("invalid-asset");
    ids.add(asset.id); usage.remember(asset);
    plannedPixels += plannedCreativePixels(ordered, asset.width, asset.height);
  }
  if (usage.pixels + plannedPixels > usage.limits.pixels
    || usage.characters + (requests ? CREATIVE_RECIPE_LIMITS.generatedCharacters : 0) > usage.limits.characters) fail("budget");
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
export interface CreativeRecipeExecutor extends CreativeRecipeRetention {
  readonly signal?: AbortSignal;
  readonly assertCurrent?: () => void;
  readonly transform: (image: CreativeRecipeImage, operation: CreativeRecipeOperation, signal?: AbortSignal) => Promise<CreativeRecipeImage>;
  readonly generate?: (image: CreativeRecipeImage, node: CreativeRecipeAiNode, retain: (candidate: CreativeGenerationCandidate) => void) => Promise<CreativeGenerationOutcome>;
  readonly onProgress?: (step: CreativeRecipeStep, finished: number, total: number) => void;
}

/** 로컬 가지는 독립 실행한다. 첫 실패 뒤 추가 AI 요청은 멈추며 받은 후보는 항상 보고한다. */
export async function runCreativeRecipe(recipe: CreativeRecipe, assets: readonly CreativeRecipeAsset[], executor: CreativeRecipeExecutor): Promise<CreativeRecipeReport> {
  const ordered = preflightCreativeRecipe(recipe, assets, executor);
  const inputs = assets.map((asset) => ({ ...asset }));
  const steps: CreativeRecipeStep[] = [];
  const usage = imageAccounting(executor);
  for (const asset of inputs) usage.remember(asset);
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
        paid.candidate = { ...received }; usage.remember(received);
      };
      try {
        // 동기 래스터 계산 사이에 브라우저가 취소·진행 상태를 처리할 시간을 준다.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (!current()) { publish({ ...base, status: "cancelled" }); continue; }
        const expected = node.kind === "ai-image" ? { width: 1024, height: 1024 }
          : node.operation.kind === "rotate" ? { width: source.height, height: source.width }
            : node.operation.kind === "resize" ? node.operation : source;
        if (usage.pixels + expected.width * expected.height > usage.limits.pixels || usage.characters > usage.limits.characters) fail("budget");
        let image: CreativeRecipeImage;
        if (node.kind === "ai-image") {
          if (!executor.generate) fail("ai-unavailable");
          if (usage.characters + CREATIVE_RECIPE_LIMITS.generatedCharacters > usage.limits.characters) fail("budget");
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
          if (image.width !== expected.width || image.height !== expected.height) fail("invalid-result");
          usage.remember(image);
        }
        if (usage.characters > usage.limits.characters || usage.pixels > usage.limits.pixels) fail("budget");
        const result = { ...image }; completed.set(node.id, result); step = { ...base, status: "completed", image: result, ...(paid.candidate ? { candidate: paid.candidate } : {}) };
      } catch (error) {
        step = { ...base, status: current() ? "failed" : "cancelled", error: error instanceof CreativeRecipeError ? error.code : node.kind === "ai-image" ? "generation-failed" : "transform-failed", ...(paid.candidate ? { candidate: paid.candidate } : {}) };
      }
      publish(step);
    }
  }
  return { steps, cancelled: !current(), failed: observerFailed || steps.some((step) => step.status === "failed" || step.status === "blocked"), ...(observerFailed ? { error: "observer-failed" as const } : {}) };
}

