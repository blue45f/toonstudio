import { z } from "zod";
import type { StoryColorLayer, StoryColorResult, StoryColorSettings } from "./story-color-model";
import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";

export const STORY_COLOR_AI_OUTPUTS = ["composite", "base", "base-shadow", "base-shadow-highlight"] as const;
export const storyColorAiOutputSchema = z.enum(STORY_COLOR_AI_OUTPUTS);
export type StoryColorAiOutput = z.infer<typeof storyColorAiOutputSchema>;
export const storyColorEditableRoleSchema = z.enum(["base", "shadow", "highlight", "ai-color"]);
export const storyColorLayerViewSchema = z.object({
  role: storyColorEditableRoleSchema, visible: z.boolean(), opacity: z.number().finite().min(0).max(1),
}).strict();
export const storyColorLayerViewsSchema = z.array(storyColorLayerViewSchema).min(1).max(3);
export type StoryColorLayerView = Readonly<z.infer<typeof storyColorLayerViewSchema>>;
/** 공급자 원본과 기기에서 실제 사용한 깊이 모델을 함께 기록한다. 모델 출력 자체를 공급자 생성층으로 부르지 않는다. */
export const storyColorDepthReceiptSchema = z.object({
  provider: z.literal("toonstudio-on-device"), model: z.string().min(1).max(160),
  modelSha256: z.string().regex(/^sha256:[a-f0-9]{64}$/u), artifactSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  inputSize: z.literal(392), elapsedMs: z.number().finite().nonnegative(),
}).strict();
export type StoryColorDepthReceipt = Readonly<z.infer<typeof storyColorDepthReceiptSchema>>;

/** 이전 설정·완료 기록에는 이 필드가 없다. 기존 완성 채색을 분리 기본색으로 재해석하지 않는다. */
export function storyColorAiOutput(settings: Pick<StoryColorSettings, "aiOutput">): StoryColorAiOutput {
  return settings.aiOutput ?? "composite";
}
export function storyColorNeedsDepth(output: StoryColorAiOutput): boolean {
  return output === "base-shadow" || output === "base-shadow-highlight";
}
export function storyColorExpectedRoles(mode: "local" | "ai", knownAi: boolean, output: StoryColorAiOutput = "composite"): readonly StoryColorLayer["role"][] {
  const roles: StoryColorLayer["role"][] = mode === "local"
    ? ["lineart", "highlight", "shadow", "base"]
    : output === "composite" ? ["lineart", "ai-color"]
      : output === "base" ? ["lineart", "base"]
        : output === "base-shadow" ? ["lineart", "shadow", "base"]
          : ["lineart", "highlight", "shadow", "base"];
  return knownAi ? ["disclosure", ...roles] : roles;
}
export function storyColorLayerBlend(role: StoryColorLayer["role"]): StoryColorLayer["blendMode"] {
  return role === "lineart" || role === "shadow" ? "multiply" : role === "highlight" ? "screen" : "normal";
}
/** Worker·SQLite·백업에서 동일한 순서, 혼합, 원본 잠금과 AI 표기 위치를 확인한다. */
export function hasStoryColorLayerContract(value: {
  readonly mode: "local" | "ai"; readonly provenance: { readonly origin: string };
  readonly aiOutput?: StoryColorAiOutput; readonly depth?: StoryColorDepthReceipt;
  readonly layers: readonly Pick<StoryColorLayer, "role" | "blendMode" | "opacity" | "locked" | "clipping">[];
  readonly view?: { readonly layers: readonly StoryColorLayerView[] };
}): boolean {
  const output = value.aiOutput ?? "composite", knownAi = value.provenance.origin === "ai-generated";
  if (value.mode === "ai" ? !knownAi || storyColorNeedsDepth(output) !== Boolean(value.depth) : value.aiOutput !== undefined || value.depth !== undefined) return false;
  const roles = storyColorExpectedRoles(value.mode, knownAi, output);
  if (value.layers.length !== roles.length || value.layers.some((layer, index) => {
    const effect = layer.role === "shadow" || layer.role === "highlight";
    const fixed = layer.role === "lineart" || layer.role === "disclosure";
    return layer.role !== roles[index] || layer.blendMode !== storyColorLayerBlend(layer.role)
      || layer.locked !== (layer.role === "lineart") || layer.clipping !== effect
      || !Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1 || fixed && layer.opacity !== 1;
  })) return false;
  if (value.view) { try { validateStoryColorLayerViews(value.layers, value.view.layers); } catch { return false; } }
  return true;
}
export function storyColorLayerViews(result: Pick<StoryColorResult, "layers" | "view">): readonly StoryColorLayerView[] {
  return result.view?.layers ?? result.layers.flatMap(layer => {
    const role = storyColorEditableRoleSchema.safeParse(layer.role);
    return role.success ? [{ role: role.data, visible: true, opacity: layer.opacity }] : [];
  });
}
export function validateStoryColorLayerViews(layers: readonly Pick<StoryColorLayer, "role">[], views: readonly StoryColorLayerView[]): void {
  storyColorLayerViewsSchema.parse(views);
  const roles = layers.flatMap(layer => storyColorEditableRoleSchema.safeParse(layer.role).success ? [layer.role] : []);
  if (roles.length !== views.length || roles.some((role, index) => views[index]?.role !== role)) {
    throw new Error(STORY_COLOR_ERROR_KEYS.layerContract);
  }
}
export function storyColorDisplayedComposite(result: StoryColorResult): Blob { return result.view?.composite ?? result.composite; }
export function storyColorResultBytes(result: Pick<StoryColorResult, "composite" | "layers" | "view">): number {
  return result.composite.size + result.layers.reduce((sum, layer) => sum + layer.png.size, 0) + (result.view?.composite.size ?? 0);
}
export function storyColorRenderedLayers(result: StoryColorResult): readonly (StoryColorLayer & { readonly visible: boolean })[] {
  if (result.view) validateStoryColorLayerViews(result.layers, result.view.layers);
  return result.layers.map(layer => {
    const view = result.view?.layers.find(value => value.role === layer.role);
    return { ...layer, visible: view?.visible ?? true, opacity: view?.opacity ?? layer.opacity };
  });
}

/** PSD opacity의 8비트 표현과 PNG 합성을 같은 값으로 맞춘다. */
export function normalizeStoryColorLayerViews(views: readonly StoryColorLayerView[]): readonly StoryColorLayerView[] {
  return storyColorLayerViewsSchema.parse(views).map(view => ({ ...view, opacity: Math.round(view.opacity * 255) / 255 }));
}

export function storyColorAiReferenceCount(snapshot: { readonly marks: readonly unknown[]; readonly firstAiJobId?: string; readonly firstAiReference?: unknown }): number {
  return 2 + (snapshot.marks.length ? 1 : 0) + (snapshot.firstAiJobId || snapshot.firstAiReference ? 1 : 0);
}
