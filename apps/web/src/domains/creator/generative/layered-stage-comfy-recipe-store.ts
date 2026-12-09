import type { LayeredDrawingStage } from "@toonstudio/contracts/layered-stage-pipeline";

import {
  validateComfyProvenanceRecipeSnapshot,
  type ComfyProvenanceRecipeSnapshot,
} from "../ai/studio-conti-layered-roundtrip-bridge";

export type LayerComfyRecipeMap = Readonly<
  Record<string, ComfyProvenanceRecipeSnapshot>
>;

export interface DocumentSidecarLayerDescriptor {
  readonly id: string;
  readonly name: string;
  readonly stage?: LayeredDrawingStage;
}

export interface DocumentComfyRecipeSidecarEntry {
  readonly layerId: string;
  readonly layerName: string;
  readonly stage?: LayeredDrawingStage;
  readonly recipe: ComfyProvenanceRecipeSnapshot;
}

export interface DocumentComfyRecipeSidecarManifest {
  readonly schema: "toonstudio.comfy-document-provenance-manifest/1";
  readonly exportedAtIso: string;
  readonly documentId: string;
  readonly documentTitle: string;
  readonly entries: readonly DocumentComfyRecipeSidecarEntry[];
  readonly integrityDigest: string;
}

export interface ImportedComfyRecipeSidecarResult {
  readonly nextRecipes: LayerComfyRecipeMap;
  readonly importedCount: number;
  readonly matchedByNameCount: number;
}

const RECIPE_STORAGE_PREFIX = "ts_layered_comfy_recipes:";
const MAX_STORED_LAYERS = 128;
const memoryRecipes = new Map<string, LayerComfyRecipeMap>();

function buildScopeKey(
  actorId: string | null | undefined,
  documentId: string,
): string {
  const actor = actorId?.trim() ? actorId.trim().slice(0, 120) : "guest";
  const doc = documentId.trim().slice(0, 120) || "default-doc";
  return `${RECIPE_STORAGE_PREFIX}${encodeURIComponent(actor)}:${encodeURIComponent(doc)}`;
}

function persistRecipeMap(
  actorId: string | null | undefined,
  documentId: string,
  next: LayerComfyRecipeMap,
): LayerComfyRecipeMap {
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
  documentId: string,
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
  recipe: ComfyProvenanceRecipeSnapshot,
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

  return persistRecipeMap(actorId, documentId, next);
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
    2,
  );
}

function fnv1aHex(text: string, seed = 0x811c9dc5): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function computeComfySidecarIntegrityDigest(
  documentId: string,
  entries: readonly DocumentComfyRecipeSidecarEntry[],
): string {
  const canonical = [...entries]
    .sort((a, b) => a.layerId.localeCompare(b.layerId, "en"))
    .map(
      (entry) =>
        `${entry.layerId}|${entry.layerName}|${entry.recipe.templateId}|${entry.recipe.seed}|${entry.recipe.checkpointName}|${entry.recipe.imageContentHash}`,
    )
    .join("\n");
  const payload = `${documentId.trim()}::${canonical}`;
  return `${fnv1aHex(payload, 0x811c9dc5)}${fnv1aHex(payload, 0x9e3779b9)}`;
}

export function serializeDocumentComfyRecipeSidecarJson(params: {
  readonly documentId: string;
  readonly documentTitle: string;
  readonly layers: readonly DocumentSidecarLayerDescriptor[];
  readonly recipes: LayerComfyRecipeMap;
  readonly exportedAtIso?: string;
}): string {
  const layerMap = new Map(params.layers.map((layer) => [layer.id, layer]));
  const entries: DocumentComfyRecipeSidecarEntry[] = [];
  for (const [layerId, recipe] of Object.entries(params.recipes)) {
    const validated = validateComfyProvenanceRecipeSnapshot(recipe);
    if (!validated) continue;
    const layer = layerMap.get(layerId);
    entries.push({
      layerId,
      layerName: layer?.name?.trim() || layerId,
      ...(layer?.stage ? { stage: layer.stage } : {}),
      recipe: validated,
    });
  }
  const docId = params.documentId.trim() || "default-doc";
  const manifest: DocumentComfyRecipeSidecarManifest = {
    schema: "toonstudio.comfy-document-provenance-manifest/1",
    exportedAtIso: params.exportedAtIso ?? new Date().toISOString(),
    documentId: docId,
    documentTitle: params.documentTitle.trim() || "웹툰 원고",
    entries,
    integrityDigest: computeComfySidecarIntegrityDigest(docId, entries),
  };
  return JSON.stringify(manifest, null, 2);
}

export function importDocumentComfyRecipeSidecarJson(params: {
  readonly actorId: string | null | undefined;
  readonly targetDocumentId: string;
  readonly targetLayers: readonly DocumentSidecarLayerDescriptor[];
  readonly rawJson: string;
}): ImportedComfyRecipeSidecarResult {
  if (!params.rawJson || params.rawJson.length > 512_000) {
    throw new Error("레시피 매니페스트 크기가 허용 한도를 초과했거나 비어 있어요.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.rawJson);
  } catch {
    throw new Error("유효한 JSON 형식의 레시피 매니페스트가 아니에요.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("레시피 매니페스트 구조를 읽을 수 없어요.");
  }
  const obj = parsed as Record<string, unknown>;

  const current = loadDocumentLayerRecipes(
    params.actorId,
    params.targetDocumentId,
  );
  const targetById = new Set(params.targetLayers.map((layer) => layer.id));
  const targetIdByName = new Map<string, string>();
  for (const layer of params.targetLayers) {
    const normalized = layer.name.trim();
    if (normalized && !targetIdByName.has(normalized)) {
      targetIdByName.set(normalized, layer.id);
    }
  }

  // 단건 레이어 매니페스트(toonstudio.comfy-layer-provenance/1)도 호환 복원
  if (obj.schema === "toonstudio.comfy-layer-provenance/1") {
    const singleRecipe = validateComfyProvenanceRecipeSnapshot(obj.recipe);
    if (!singleRecipe || typeof obj.layerId !== "string") {
      throw new Error("단건 레이어 레시피 스냅샷 검증에 실패했어요.");
    }
    const rawId = obj.layerId.trim();
    const rawName = typeof obj.layerName === "string" ? obj.layerName.trim() : "";
    const resolvedId = targetById.has(rawId)
      ? rawId
      : (targetIdByName.get(rawName) ?? rawId);
    const matchedByNameCount = resolvedId !== rawId ? 1 : 0;
    const nextRecipes = saveLayerComfyRecipe(
      params.actorId,
      params.targetDocumentId,
      resolvedId,
      singleRecipe,
    );
    return { nextRecipes, importedCount: 1, matchedByNameCount };
  }

  if (obj.schema !== "toonstudio.comfy-document-provenance-manifest/1") {
    throw new Error("지원하지 않는 레시피 사이드카 스키마예요.");
  }
  if (typeof obj.documentId !== "string" || !Array.isArray(obj.entries)) {
    throw new Error("사이드카 매니페스트의 문서 식별자 또는 항목 배열이 누락됐어요.");
  }

  const verifiedEntries: DocumentComfyRecipeSidecarEntry[] = [];
  for (const item of obj.entries) {
    if (!item || typeof item !== "object") {
      throw new Error("사이드카 레시피 항목 형식이 손상됐어요.");
    }
    const rec = item as Record<string, unknown>;
    const validated = validateComfyProvenanceRecipeSnapshot(rec.recipe);
    if (
      !validated ||
      typeof rec.layerId !== "string" ||
      typeof rec.layerName !== "string"
    ) {
      throw new Error("사이드카 레시피 항목의 시드·체크포인트 무결성 검증에 실패했어요.");
    }
    verifiedEntries.push({
      layerId: rec.layerId.trim(),
      layerName: rec.layerName.trim(),
      recipe: validated,
    });
  }

  const expectedDigest = computeComfySidecarIntegrityDigest(
    obj.documentId.trim() || "default-doc",
    verifiedEntries,
  );
  if (typeof obj.integrityDigest !== "string" || obj.integrityDigest !== expectedDigest) {
    throw new Error(
      "사이드카 매니페스트 무결성 해시가 일치하지 않아 변조된 레시피 복원을 차단했어요.",
    );
  }

  const merged: Record<string, ComfyProvenanceRecipeSnapshot> = { ...current };
  let importedCount = 0;
  let matchedByNameCount = 0;
  for (const entry of verifiedEntries.slice(0, MAX_STORED_LAYERS)) {
    let resolvedId = entry.layerId;
    if (!targetById.has(resolvedId)) {
      const byName = targetIdByName.get(entry.layerName);
      if (byName) {
        resolvedId = byName;
        matchedByNameCount += 1;
      }
    }
    merged[resolvedId] = entry.recipe;
    importedCount += 1;
  }

  const trimmed = Object.fromEntries(
    Object.entries(merged).slice(-MAX_STORED_LAYERS),
  );
  const nextRecipes = persistRecipeMap(
    params.actorId,
    params.targetDocumentId,
    trimmed,
  );
  return { nextRecipes, importedCount, matchedByNameCount };
}
