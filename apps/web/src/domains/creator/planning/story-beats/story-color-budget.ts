import { STORY_COLOR_LIMITS, storyColorJobInputSources, storyColorResultReservation, storyColorSourcesBytes, type StoryColorInput, type StoryColorJob, type StoryColorSource } from "./story-color-model";
import { storyColorAiOutput, storyColorNeedsDepth } from "./story-color-output";
import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";

const MIB = 1024 * 1024;
/** 기존 512MiB는 원본·결과·작업 픽셀 예산이다. 깊이 WASM은 별도 예약이며 브라우저 전체 사용량 보장이 아니다. */
export const STORY_COLOR_MEMORY_POLICY = Object.freeze({
  pixelBytes: STORY_COLOR_LIMITS.maxWorkingBytes,
  depthBytes: 1536 * MIB,
  combinedBytes: STORY_COLOR_LIMITS.maxWorkingBytes + 1536 * MIB,
  deviceHeadroom: .5,
  depthInputSize: 392 as const,
  depthWorkMaxSide: 768,
  depthMaxAspect: 2,
});
export interface StoryColorBudgetInput extends StoryColorInput { readonly firstAiReference?: StoryColorSource }
export interface StoryColorBudget { readonly pixelBytes: number; readonly depthBytes: number; readonly totalBytes: number; readonly resultBytes: number }
const activeBudgets = new Map<symbol, StoryColorBudget>();

export function storyColorDeviceMemoryGiB(): number | null {
  const value: unknown = typeof navigator === "undefined" ? undefined : Reflect.get(navigator, "deviceMemory");
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}
export function storyColorInputNeedsDepth(input: StoryColorInput): boolean { return input.settings.mode === "ai" && storyColorNeedsDepth(storyColorAiOutput(input.settings)); }
export function assertStoryColorDepthSource(input: StoryColorInput): void {
  if (!storyColorInputNeedsDepth(input)) return;
  if (Math.max(input.source.width, input.source.height) / Math.min(input.source.width, input.source.height) > STORY_COLOR_MEMORY_POLICY.depthMaxAspect) {
    throw new Error(STORY_COLOR_ERROR_KEYS.depthAspect);
  }
}
export function storyColorRasterWorkingBytes(input: StoryColorInput): number {
  const pixels = input.source.width * input.source.height;
  if (input.settings.mode === "local") return pixels * 96;
  return storyColorInputNeedsDepth(input)
    ? pixels * 64 + STORY_COLOR_MEMORY_POLICY.depthWorkMaxSide ** 2 * 64 + STORY_COLOR_MEMORY_POLICY.depthInputSize ** 2 * 24 + MIB
    : pixels * 40 + MIB;
}
function futureResultBytes(input: StoryColorInput): number {
  return storyColorResultReservation(input.source, input.settings.mode, storyColorAiOutput(input.settings)) + (input.settings.mode === "ai" ? STORY_COLOR_LIMITS.maxSourceBytes : 0);
}
/** 첫 persist·POST보다 먼저 전체 묶음의 미래 결과까지 예약한다. 작은 첫 장만 통과시킨 뒤 큰 후속 장에서 실패하지 않는다. */
export function planStoryColorBudget(inputs: readonly StoryColorBudgetInput[], jobs: readonly StoryColorJob[], deviceMemoryGiB: number | null = storyColorDeviceMemoryGiB(), workspaceSources: readonly StoryColorSource[] = []): StoryColorBudget {
  for (const input of inputs) assertStoryColorDepthSource(input);
  const sources = [...workspaceSources, ...jobs.flatMap(job => storyColorJobInputSources(job.snapshot)), ...inputs.flatMap(input => [input.source, ...input.palettes.flatMap(palette => palette.reference ? [palette.reference] : []), ...(input.firstAiReference ? [input.firstAiReference] : [])])];
  const carryBytes = inputs.length > 1 && inputs.some(input => input.settings.mode === "ai" && input.settings.carryFirstAi) ? STORY_COLOR_LIMITS.maxSourceBytes : 0;
  const sourceBytes = storyColorSourcesBytes(sources) + carryBytes;
  if (sourceBytes > STORY_COLOR_LIMITS.maxSourceTotalBytes) throw new RangeError(STORY_COLOR_ERROR_KEYS.sourceBudget);
  const resultBytes = jobs.reduce((sum, job) => sum + (job.result ? job.result.bytes + (job.artifact?.blob.size ?? 0) : futureResultBytes(job.snapshot)), 0) + inputs.reduce((sum, input) => sum + futureResultBytes(input), 0);
  if (resultBytes > STORY_COLOR_LIMITS.maxResultBytes) throw new RangeError(STORY_COLOR_ERROR_KEYS.resultBudget);
  const requestBytes = jobs.reduce((sum, job) => sum + (job.request ? new TextEncoder().encode(JSON.stringify(job.request)).byteLength * 2 : job.snapshot.settings.mode === "ai" && !job.result ? STORY_COLOR_LIMITS.maxRequestBytes * 2 : 0), 0)
    + inputs.filter(input => input.settings.mode === "ai").length * STORY_COLOR_LIMITS.maxRequestBytes * 2;
  const working = Math.max(0, ...inputs.map(storyColorRasterWorkingBytes));
  const pixelBytes = sourceBytes + resultBytes + requestBytes + working;
  const depthBytes = inputs.some(storyColorInputNeedsDepth) ? STORY_COLOR_MEMORY_POLICY.depthBytes : 0;
  const totalBytes = pixelBytes + depthBytes;
  if (pixelBytes > STORY_COLOR_MEMORY_POLICY.pixelBytes || totalBytes > STORY_COLOR_MEMORY_POLICY.combinedBytes) throw new RangeError(STORY_COLOR_ERROR_KEYS.pixelBudget);
  if (depthBytes && deviceMemoryGiB !== null && totalBytes > deviceMemoryGiB * 1024 * MIB * STORY_COLOR_MEMORY_POLICY.deviceHeadroom) throw new RangeError(STORY_COLOR_ERROR_KEYS.memoryAdmission);
  return { pixelBytes, depthBytes, totalBytes, resultBytes };
}
export function reserveStoryColorBudget(plan: StoryColorBudget): () => void {
  const active = [...activeBudgets.values()];
  if (active.reduce((sum, value) => sum + value.pixelBytes, plan.pixelBytes) > STORY_COLOR_MEMORY_POLICY.pixelBytes || active.reduce((sum, value) => sum + value.totalBytes, plan.totalBytes) > STORY_COLOR_MEMORY_POLICY.combinedBytes || plan.depthBytes && active.some(value => value.depthBytes)) throw new Error(STORY_COLOR_ERROR_KEYS.memoryBusy);
  const token = Symbol("story-color-budget"); activeBudgets.set(token, plan); return () => { activeBudgets.delete(token); };
}
export function assertStoryColorDepthBrowser(): void {
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function" || typeof WebAssembly !== "object") throw new Error(STORY_COLOR_ERROR_KEYS.depthBrowser);
}
