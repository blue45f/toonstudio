import { STORY_COLOR_ERROR_KEYS, STORY_COLOR_LAYER_KEYS } from "./story-color-errors";
import type { UnderpaintingImageLike } from "../../fill/studio-underpainting-three-layer-engine";
import { DEFAULT_SHADING_ASSIST_OPTIONS, buildStudioShadingAssistDraft } from "../../studio-shading-assist";
import { finishStudioShadingGeometry, prepareStudioShadingGeometry, resampleStudioShadingImage, STUDIO_SHADING_SHAPE_DEFAULTS } from "../../shading/studio-shading-depth-geometry";
import { resolveShadingLayerOutput } from "../../shading/studio-shading-assist-presets";
import { planStudioDepthInput } from "../../onnx-depth/studio-onnx-depth-anything";
import { STORY_COLOR_LIMITS, type StoryColorSnapshot } from "./story-color-model";
import { storyColorAiOutput, storyColorNeedsDepth } from "./story-color-output";
import type { StoryColorDepth } from "./story-color-worker-protocol";
import type { StoryColorPixelLayer } from "./story-color-composite";

/** 실제 기본색과 실제 깊이 필드로 계산한다. RGB 문턱값으로 완성 이미지를 세 층으로 쪼개지 않는다. */
export function buildStoryColorAiLayers(lineart: UnderpaintingImageLike, color: UnderpaintingImageLike, snapshot: StoryColorSnapshot, depth?: StoryColorDepth): readonly StoryColorPixelLayer[] {
  const output = storyColorAiOutput(snapshot.settings), needsDepth = storyColorNeedsDepth(output);
  if (lineart.width !== color.width || lineart.height !== color.height || lineart.data.length !== color.data.length) throw new Error(STORY_COLOR_ERROR_KEYS.colorGeometry);
  if (needsDepth !== Boolean(depth)) throw new Error(STORY_COLOR_ERROR_KEYS.depthRequired);
  const original: StoryColorPixelLayer = { role: "lineart", name: "원본 선화 · 잠금", blendMode: "multiply", opacity: 1, locked: true, clipping: false, imageData: lineart };
  const base: StoryColorPixelLayer = { role: output === "composite" ? "ai-color" : "base", name: output === "composite" ? "AI 완성 채색 · 밑색/명암 미분리" : STORY_COLOR_LAYER_KEYS.base, blendMode: "normal", opacity: 1, locked: false, clipping: false, imageData: color };
  if (!depth) return [original, base];
  const plan = planStudioDepthInput(color.width, color.height, "constrained", STORY_COLOR_LIMITS.maxPixels);
  if (!plan.ok) throw new Error(STORY_COLOR_ERROR_KEYS.depthPlan);
  const work = resampleStudioShadingImage(color, plan.workWidth, plan.workHeight);
  const geometry = finishStudioShadingGeometry(prepareStudioShadingGeometry(work, { data: depth.data, size: depth.size }), STUDIO_SHADING_SHAPE_DEFAULTS);
  const includeLight = output === "base-shadow-highlight";
  const draft = buildStudioShadingAssistDraft(color, {
    ...DEFAULT_SHADING_ASSIST_OPTIONS, shadingModel: "depth", blendMode: "multiply", elevationDeg: 45,
    lightLayer: includeLight, lightStrength: 60, rimLightStrength: includeLight ? 40 : 0,
    rimLightWidthPx: 3, rimLightColor: [255, 248, 220],
  }, geometry);
  if (draft.status !== "created") throw new Error(STORY_COLOR_ERROR_KEYS.shadingFailed);
  const resolved = resolveShadingLayerOutput(draft, color, { shadow: STORY_COLOR_LAYER_KEYS.shadow, light: STORY_COLOR_LAYER_KEYS.highlight }, includeLight);
  const shadow: StoryColorPixelLayer = { role: "shadow", name: resolved.shadow.name, blendMode: "multiply", opacity: 1, locked: false, clipping: true, imageData: resolved.shadow.imageData };
  if (!includeLight) return [original, shadow, base];
  // 광원이 닿는 픽셀이 없으면 실제 계산의 빈 빛층을 보관한다. 빛 픽셀을 임의로 더하지 않는다.
  const light: StoryColorPixelLayer = { role: "highlight", name: STORY_COLOR_LAYER_KEYS.highlight, blendMode: "screen", opacity: 1, locked: false, clipping: true, imageData: resolved.light?.imageData ?? { width: color.width, height: color.height, data: new Uint8ClampedArray(color.data.length) } };
  return [original, light, shadow, base];
}
