import type { LayeredDrawingStage } from "@toonstudio/contracts/layered-stage-pipeline";

import {
  validateComfyProvenanceRecipeSnapshot,
  type ComfyProvenanceRecipeSnapshot,
} from "../ai/studio-conti-layered-roundtrip-bridge";
import { acquireLayeredStageDatabase, captureLayeredStageStorageGuard, LAYERED_RECIPE_NAMESPACE, type LayeredStageStorageGuard } from "./layered-stage-storage-authority";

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
const MAX_RECIPE_CHARS = 512_000;

function buildScopeKey(
  actorId: string | null | undefined,
  documentId: string,
): string {
  if (!documentId || documentId.length > 200) throw new Error("레시피 문서 범위가 올바르지 않아요.");
  return JSON.stringify(["scoped-layer-recipes", actorId ?? null, documentId]);
}

function legacyScopeKey(
  actorId: string | null | undefined,
  documentId: string,
): string {
  const actor = actorId?.trim() ? actorId.trim().slice(0, 120) : "guest";
  const doc = documentId.trim().slice(0, 120) || "default-doc";
  return `${RECIPE_STORAGE_PREFIX}${encodeURIComponent(actor)}:${encodeURIComponent(doc)}`;
}

async function persistRecipeMap(
  actorId: string | null | undefined,
  documentId: string,
  next: LayerComfyRecipeMap,
  expectedRaw: string | null,
  guard: LayeredStageStorageGuard = {},
): Promise<LayerComfyRecipeMap> {
  const key = buildScopeKey(actorId, documentId);
  const serialized = JSON.stringify(next);
  if (serialized.length > MAX_RECIPE_CHARS) throw new Error("레시피 저장 크기 한도를 넘었어요.");
  const database = await acquireLayeredStageDatabase();
  guard.assertCurrent?.();
  if (!await database.kvCompareAndSet(LAYERED_RECIPE_NAMESPACE, key, expectedRaw, serialized)) {
    throw new Error("다른 탭에서 레시피가 바뀌었어요. 현재 결과를 보관한 뒤 다시 불러와 주세요.");
  }
  guard.assertCurrent?.();
  return next;
}

function sanitizeRecipeMap(raw: unknown): LayerComfyRecipeMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>);
  const out: Record<string, ComfyProvenanceRecipeSnapshot> = Object.create(null);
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

async function readRecipeSnapshot(actorId: string | null | undefined, documentId: string) {
  const database = await acquireLayeredStageDatabase();
  const raw = await database.kvGet(LAYERED_RECIPE_NAMESPACE, buildScopeKey(actorId, documentId));
  if (raw === null) return { raw, recipes: {} as LayerComfyRecipeMap };
  if (raw.length > MAX_RECIPE_CHARS) throw new Error("저장된 레시피 크기 한도를 넘었어요.");
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("저장된 레시피 형식이 올바르지 않아요.");
  const recipes = sanitizeRecipeMap(parsed);
  if (Object.keys(parsed).length > MAX_STORED_LAYERS || Object.keys(parsed).some((key) => !Object.hasOwn(recipes, key))) {
    throw new Error("저장된 레시피가 손상돼 원본을 보존했어요.");
  }
  return { raw, recipes };
}

export async function loadDocumentLayerRecipes(
  actorId: string | null | undefined,
  documentId: string,
): Promise<LayerComfyRecipeMap> {
  const guard = captureLayeredStageStorageGuard();
  const snapshot = await readRecipeSnapshot(actorId, documentId);
  guard.assertCurrent();
  return snapshot.recipes;
}

export async function saveLayerComfyRecipe(
  actorId: string | null | undefined,
  documentId: string,
  layerId: string,
  recipe: ComfyProvenanceRecipeSnapshot,
  guard: LayeredStageStorageGuard = {},
): Promise<LayerComfyRecipeMap> {
  const scopedGuard = captureLayeredStageStorageGuard(guard.assertCurrent);
  const validated = validateComfyProvenanceRecipeSnapshot(recipe);
  if (!validated) throw new Error("저장할 레시피 스냅샷 검증에 실패했어요.");
  const cleanId = layerId.trim().slice(0, 140);
  if (!cleanId) throw new Error("레시피를 저장할 레이어 식별자가 비어 있어요.");
  const { raw, recipes: current } = await readRecipeSnapshot(actorId, documentId);
  scopedGuard.assertCurrent();

  const entries = Object.entries(current).filter(([id]) => id !== cleanId);
  const trimmedEntries = entries.slice(-(MAX_STORED_LAYERS - 1));
  const next: LayerComfyRecipeMap = Object.fromEntries([
    ...trimmedEntries,
    [cleanId, validated],
  ]);

  return persistRecipeMap(actorId, documentId, next, raw, scopedGuard);
}

/** 여러 레이어의 provenance를 부분 성공 없이 한 scoped CAS로 확정한다. */
export async function mergeDocumentLayerRecipes(actorId: string | null | undefined, documentId: string,
  incoming: LayerComfyRecipeMap, guard: LayeredStageStorageGuard = {}): Promise<LayerComfyRecipeMap> {
  const scopedGuard = captureLayeredStageStorageGuard(guard.assertCurrent);
  const { raw, recipes } = await readRecipeSnapshot(actorId, documentId);
  const validated = sanitizeRecipeMap(incoming);
  if (Object.keys(validated).length !== Object.keys(incoming).length) throw new Error("가져올 레시피 검증에 실패했어요.");
  const next = Object.fromEntries(Object.entries({ ...recipes, ...validated }).slice(-MAX_STORED_LAYERS));
  return persistRecipeMap(actorId, documentId, next, raw, scopedGuard);
}

/** 사용자 명시 가져오기만 호출한다. legacy 값은 읽기만 하고 쓰거나 삭제하지 않는다. */
export function readLegacyDocumentLayerRecipes(actorId: string | null | undefined, documentId: string): LayerComfyRecipeMap | null {
  if (typeof localStorage === "undefined") throw new Error("이전 기기 레시피 저장소를 읽을 수 없어요.");
  const raw = localStorage.getItem(legacyScopeKey(actorId, documentId));
  if (raw === null) return null;
  if (raw.length > MAX_RECIPE_CHARS) throw new Error("이전 레시피 크기가 허용 한도를 넘었어요.");
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("이전 레시피 형식이 올바르지 않아요.");
  const recipes = sanitizeRecipeMap(parsed);
  if (Object.keys(parsed).length > MAX_STORED_LAYERS || Object.keys(parsed).some((key) => !Object.hasOwn(recipes, key))) {
    throw new Error("이전 레시피가 손상돼 가져오기를 중단했어요. 원본은 보존돼요.");
  }
  return recipes;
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

export async function importDocumentComfyRecipeSidecarJson(params: {
  readonly actorId: string | null | undefined;
  readonly targetDocumentId: string;
  readonly targetLayers: readonly DocumentSidecarLayerDescriptor[];
  readonly rawJson: string;
  readonly assertCurrent?: () => void;
}): Promise<ImportedComfyRecipeSidecarResult> {
  const guard = captureLayeredStageStorageGuard(params.assertCurrent);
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

  const { raw: expectedRaw, recipes: current } = await readRecipeSnapshot(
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
    const nextRecipes = await saveLayerComfyRecipe(
      params.actorId,
      params.targetDocumentId,
      resolvedId,
      singleRecipe,
      guard,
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

  const merged: Record<string, ComfyProvenanceRecipeSnapshot> = Object.assign(Object.create(null), current);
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
  const nextRecipes = await persistRecipeMap(
    params.actorId,
    params.targetDocumentId,
    trimmed,
    expectedRaw,
    guard,
  );
  return { nextRecipes, importedCount, matchedByNameCount };
}
