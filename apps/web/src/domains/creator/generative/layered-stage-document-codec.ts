import { z } from "zod";
import { GENERATION_QUALITY_TIERS, LAYERED_DRAWING_STAGES, layeredStageCommercialRightsSchema, layeredStageGeneratedAssetSchema } from "@toonstudio/contracts/layered-stage-pipeline";
import { BLEND_TO_FOURCC, type LayeredPsdBlendMode } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";
import { MAX_WORKBENCH_NODES, validateWorkbenchDimensions, validateWorkbenchLayers, type WorkbenchDocumentState, type WorkbenchLayer } from "./layered-stage-canvas-engine";
import { validateCharacterImages } from "./layered-stage-document-memory";
import { validateLayerComfyRecipeMap } from "./layered-stage-comfy-recipe-store";

const blendModeSchema = z.custom<LayeredPsdBlendMode>((value) =>
  typeof value === "string" && Object.hasOwn(BLEND_TO_FOURCC, value));
const layerBase = {
  id: z.string().min(1).max(200),
  parentId: z.string().min(1).max(200).nullable(),
  name: z.string().max(2000),
  stage: z.enum(LAYERED_DRAWING_STAGES),
  visible: z.boolean(),
  opacity: z.number().min(0).max(1),
  blendMode: blendModeSchema,
};
// IndexedDB·worker의 구조화 복사는 다른 realm의 실제 ArrayBuffer를 돌려줄 수 있다.
const arrayBufferSchema = z.custom<ArrayBuffer>((value) => {
  try {
    const bytes = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")?.get?.call(value);
    return typeof bytes === "number";
  } catch { return false; }
});
const serializedLayerSchema = z.discriminatedUnion("kind", [
  z.object({ ...layerBase, kind: z.literal("folder") }),
  z.object({
    ...layerBase, kind: z.literal("raster"),
    x: z.number().int().min(-300_000).max(300_000),
    y: z.number().int().min(-300_000).max(300_000),
    width: z.number().int().min(1).max(16_384),
    height: z.number().int().min(1).max(16_384),
    rgbaBuffer: arrayBufferSchema,
    characterId: z.string().max(200).nullable(),
    commercialRights: layeredStageCommercialRightsSchema.nullable(),
    sourceAssetId: z.string().max(200).optional(),
  }),
]);
const payloadSchema = z.object({
  version: z.literal(2),
  layerRecipes: z.unknown().optional(),
  storageRevision: z.string().uuid().optional(),
  documentId: z.string().min(1).max(100),
  title: z.string().max(2000),
  canvasWidth: z.number().int().min(1).max(16_384),
  canvasHeight: z.number().int().min(1).max(16_384),
  activeStage: z.enum(LAYERED_DRAWING_STAGES),
  activeLayerId: z.string().min(1).max(200),
  selectedCharacterId: z.string().max(200).nullable(),
  storedQuality: z.enum(GENERATION_QUALITY_TIERS),
  lastSavedAtIso: z.string().datetime(),
  characters: z.array(z.object({
    characterId: z.string().min(1).max(200),
    name: z.string().min(1).max(80),
    brief: z.string().max(1500),
    assets: z.array(layeredStageGeneratedAssetSchema).max(6),
    commercialRights: layeredStageCommercialRightsSchema,
    feedbackRevision: z.number().int().min(0).max(1_000_000),
  })).max(64),
  layers: z.array(serializedLayerSchema).min(1).max(MAX_WORKBENCH_NODES),
});

export function serializeWorkbench(state: WorkbenchDocumentState, savedAt: string) {
  validateWorkbenchDimensions(state.canvasWidth, state.canvasHeight);
  validateWorkbenchLayers(state.layers);
  validateCharacterImages(state.characters);
  return {
    ...state, version: 2 as const, lastSavedAtIso: savedAt,
    layerRecipes: validateLayerComfyRecipeMap(state.layerRecipes),
    layers: state.layers.map((layer) => {
      if (layer.kind === "folder") return layer;
      const { rgba, ...metadata } = layer;
      return { ...metadata, rgbaBuffer: rgba.slice().buffer };
    }),
  };
}

export function deserializeWorkbench(raw: unknown): WorkbenchDocumentState {
  const parsed = payloadSchema.safeParse(raw);
  if (!parsed.success) throw new Error("저장된 원고 형식이 올바르지 않아 불러오지 못했어요.");
  const data = parsed.data;
  validateWorkbenchDimensions(data.canvasWidth, data.canvasHeight);
  const layers: WorkbenchLayer[] = data.layers.map((layer) => {
    if (layer.kind === "folder") return layer;
    const { rgbaBuffer, ...metadata } = layer;
    return { ...metadata, rgba: new Uint8Array(rgbaBuffer) };
  });
  validateWorkbenchLayers(layers);
  validateCharacterImages(data.characters);
  const active = layers.find((layer) => layer.id === data.activeLayerId);
  if (!active) throw new Error("저장된 원고의 활성 레이어를 찾을 수 없어요.");
  if (data.selectedCharacterId !== null
    && !data.characters.some((character) => character.characterId === data.selectedCharacterId)) {
    throw new Error("저장된 원고의 캐릭터 연결이 올바르지 않아요.");
  }
  return { ...data, layers, layerRecipes: validateLayerComfyRecipeMap(data.layerRecipes) };
}

