import {
  validateComfyProvenanceRecipeSnapshot,
  type ComfyProvenanceRecipeSnapshot,
} from "../ai/studio-conti-layered-roundtrip-bridge";

export type LayerComfyRecipeMap = Readonly<
  Record<string, ComfyProvenanceRecipeSnapshot>
>;

const RECIPE_STORAGE_PREFIX = "ts_layered_comfy_recipes:";
const MAX_STORED_LAYERS = 128;
const memoryRecipes = new Map<string, LayerComfyRecipeMap>();

function buildScopeKey(
  actorId: string | null | undefined,
  documentId: string
): string {
  const actor = actorId?.trim() ? actorId.trim().slice(0, 120) : "guest";
  const doc = documentId.trim().slice(0, 120) || "default-doc";
  return `${RECIPE_STORAGE_PREFIX}${encodeURIComponent(actor)}:${encodeURIComponent(doc)}`;
}

function sanitizeRecipeMap(raw: unknown): LayerComfyRecipeMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>);
  const out: Record<string, ComfyProvenanceRecipeSnapshot> = {};
  let count = 0;
  for (const [layerId, candidate] of entries) {
    if (count >= MAX_STORED_LAYERS) break;
    const cleanId = layerId.trim().slice(0, 140);
    if (!cleanId) continue;
    const validated = validateComfyProvenanceRecipeSnapshot(candidate);
    if (validated) {
      out[cleanId] = validated;
      count += 1;
    }
  }
  return out;
}

export function loadDocumentLayerRecipes(
  actorId: string | null | undefined,
  documentId: string
): LayerComfyRecipeMap {
  const key = buildScopeKey(actorId, documentId);
  const inMemory = memoryRecipes.get(key);
  if (inMemory) return inMemory;
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 250_000) return {};
    const parsed = sanitizeRecipeMap(JSON.parse(raw));
    memoryRecipes.set(key, parsed);
    return parsed;
  } catch {
    return {};
  }
}

export function saveLayerComfyRecipe(
  actorId: string | null | undefined,
  documentId: string,
  layerId: string,
  recipe: ComfyProvenanceRecipeSnapshot
): LayerComfyRecipeMap {
  const validated = validateComfyProvenanceRecipeSnapshot(recipe);
  const current = loadDocumentLayerRecipes(actorId, documentId);
  if (!validated) return current;
  const cleanId = layerId.trim().slice(0, 140);
  if (!cleanId) return current;

  const entries = Object.entries(current).filter(([id]) => id !== cleanId);
  const trimmedEntries = entries.slice(-(MAX_STORED_LAYERS - 1));
  const next: LayerComfyRecipeMap = Object.fromEntries([
    ...trimmedEntries,
    [cleanId, validated],
  ]);

  const key = buildScopeKey(actorId, documentId);
  memoryRecipes.set(key, next);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // localStorage 용량 초과 시 메모리 맵으로 유지
    }
  }
  return next;
}

export function serializeLayerComfyRecipeManifestJson(params: {
  readonly documentId: string;
  readonly documentTitle: string;
  readonly layerId: string;
  readonly layerName: string;
  readonly recipe: ComfyProvenanceRecipeSnapshot;
}): string {
  return JSON.stringify(
    {
      schema: "toonstudio.comfy-layer-provenance/1",
      documentId: params.documentId,
      documentTitle: params.documentTitle,
      layerId: params.layerId,
      layerName: params.layerName,
      recipe: params.recipe,
    },
    null,
    2
  );
}
