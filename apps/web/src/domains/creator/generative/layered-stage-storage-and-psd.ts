import { z } from "zod";

import {
  GENERATION_QUALITY_TIERS,
  LAYERED_DRAWING_STAGES,
  layeredStageCommercialRightsSchema,
  layeredStageGeneratedAssetSchema,
  type LayeredDrawingStage,
} from "@toonstudio/contracts/layered-stage-pipeline";
import {
  BLEND_TO_FOURCC,
  compositeLayeredDocumentRgba,
  decodeLayeredPsdOrPsb,
  encodeLayeredPsdOrPsb,
  type LayeredPsdBlendMode,
} from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import {
  MAX_WORKBENCH_NODES,
  validateWorkbenchDimensions,
  validateWorkbenchLayers,
  type WorkbenchDocumentState,
  type WorkbenchLayer,
} from "./layered-stage-canvas-engine";
import { validateCharacterImages } from "./layered-stage-document-memory";
import { workbenchLayersToPsdNodes } from "./layered-stage-layer-tree";

export function exportWorkbenchToLayeredPsd(
  state: WorkbenchDocumentState,
  format: "psd" | "psb" = "psd",
): Uint8Array {
  validateWorkbenchDimensions(state.canvasWidth, state.canvasHeight);
  return encodeLayeredPsdOrPsb({
    format, canvasWidth: state.canvasWidth, canvasHeight: state.canvasHeight,
    layers: workbenchLayersToPsdNodes(state.layers),
  });
}

function inferStage(name: string): LayeredDrawingStage {
  if (/배경|background|(^|\W)bg(\W|$)|^04/iu.test(name)) return "background";
  if (/채색|color|밑색|^03/iu.test(name)) return "coloring";
  if (/선화|line|펜|^02/iu.test(name)) return "lineart";
  return "sketch";
}

export function importLayeredPsdIntoWorkbench(
  previous: WorkbenchDocumentState,
  bytes: Uint8Array,
  fileName: string,
): WorkbenchDocumentState {
  const decoded = decodeLayeredPsdOrPsb(bytes);
  validateWorkbenchDimensions(decoded.canvasWidth, decoded.canvasHeight);
  const layers: WorkbenchLayer[] = decoded.layers.map((node): WorkbenchLayer => {
    const common = {
      id: node.id, parentId: node.parentId, name: node.name,
      stage: inferStage(node.name), visible: node.visible,
      opacity: node.opacity, blendMode: node.blendMode,
    };
    if (node.kind === "folder") return { ...common, kind: "folder" };
    // 픽셀이 없는 PSD 레이어는 투명 1픽셀로 편집 가능하게 유지한다.
    const empty = node.width === 0 || node.height === 0;
    return {
      ...common, kind: "raster", x: node.left, y: node.top,
      width: empty ? 1 : node.width, height: empty ? 1 : node.height,
      rgba: empty ? new Uint8Array(4) : node.rgba,
      characterId: null, commercialRights: null,
    };
  });
  let active: WorkbenchLayer | undefined = layers.find((layer) => layer.kind === "raster") ?? layers[0];
  if (layers.length === 0) {
    active = {
      kind: "raster", id: "imported-composite", parentId: null,
      name: "가져온 합성 원고", stage: "lineart", visible: true, opacity: 1,
      blendMode: "normal", x: 0, y: 0, width: decoded.canvasWidth,
      height: decoded.canvasHeight, rgba: decoded.compositeRgba,
      characterId: null, commercialRights: null,
    };
    layers.push(active);
  }
  validateWorkbenchLayers(layers);
  if (!active) throw new Error("가져올 레이어나 폴더가 없어요.");
  return {
    ...previous, title: fileName.replace(/\.(psd|psb)$/iu, ""),
    canvasWidth: decoded.canvasWidth, canvasHeight: decoded.canvasHeight,
    layers, activeLayerId: active.id, activeStage: active.stage,
    lastSavedAtIso: null,
  };
}

export function renderWorkbenchCompositeRgba(
  state: Pick<WorkbenchDocumentState, "canvasWidth" | "canvasHeight" | "layers">,
  options?: { readonly beforeSketchOnly?: boolean },
): Uint8Array {
  const layers = options?.beforeSketchOnly
    ? state.layers.map((layer) => layer.kind === "raster" && layer.stage !== "sketch"
      ? { ...layer, visible: false } : layer)
    : state.layers;
  return compositeLayeredDocumentRgba(
    state.canvasWidth, state.canvasHeight, workbenchLayersToPsdNodes(layers),
  );
}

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

export function serializeWorkbench(state: WorkbenchDocumentState, savedAt: string): unknown {
  validateWorkbenchDimensions(state.canvasWidth, state.canvasHeight);
  validateWorkbenchLayers(state.layers);
  validateCharacterImages(state.characters);
  return {
    ...state, version: 2, lastSavedAtIso: savedAt,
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
  return { ...data, layers };
}

const DATABASE_NAME = "toonstudio-layered-stage-db";
const DOCUMENT_STORE = "documents";

export function workbenchStorageKey(actorId: string | null, documentId = "local-layered-document"): string {
  return JSON.stringify(["scoped-document", actorId, documentId]);
}

function openWorkbenchDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("이 브라우저에서는 자동 저장을 사용할 수 없어요. PSD 또는 PNG로 원고를 저장해 주세요."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(DOCUMENT_STORE)) {
        request.result.createObjectStore(DOCUMENT_STORE);
      }
    };
    let blocked = false;
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(new Error("원고 저장소를 열지 못했어요."));
    request.onblocked = () => {
      blocked = true;
      reject(new Error("다른 탭이 원고 저장소를 사용 중이에요. 탭을 닫은 뒤 다시 시도해 주세요."));
    };
  });
}

export class WorkbenchStorageConflictError extends Error {
  constructor() {
    super("다른 탭에서 원고가 바뀌어 자동 저장을 멈췄어요. 이 원고를 PSD로 보관한 뒤 새로고침해 주세요.");
    this.name = "WorkbenchStorageConflictError";
  }
}

export async function saveWorkbenchToLocalDb(
  state: WorkbenchDocumentState,
  actorId: string | null,
  expectedRevision: string | null = state.storageRevision ?? null,
): Promise<{ readonly savedAtIso: string; readonly storageRevision: string }> {
  const savedAt = new Date().toISOString();
  const storageRevision = crypto.randomUUID();
  const payload = serializeWorkbench({ ...state, storageRevision }, savedAt);
  const db = await openWorkbenchDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(DOCUMENT_STORE, "readwrite");
      const store = transaction.objectStore(DOCUMENT_STORE);
      const key = workbenchStorageKey(actorId, state.documentId);
      let conflict = false;
      // 같은 readwrite transaction 안에서 비교·저장해 두 탭이 서로의 원고를 덮지 않는다.
      const check = store.get(key);
      check.onsuccess = () => {
        const previous: unknown = check.result;
        const previousRevision = previous && typeof previous === "object" && "storageRevision" in previous
          && typeof previous.storageRevision === "string" ? previous.storageRevision : null;
        if (previousRevision !== expectedRevision) { conflict = true; transaction.abort(); return; }
        try { store.put(payload, key); }
        catch (error) { reject(error); transaction.abort(); }
      };
      check.onerror = () => reject(new Error("원고 저장 상태를 확인하지 못했어요."));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(new Error("원고 자동 저장에 실패했어요. 저장 공간을 확인하고 PSD로 보관해 주세요."));
      transaction.onabort = () => reject(conflict ? new WorkbenchStorageConflictError() : new Error("원고 자동 저장이 취소되었어요."));
    });
    return { savedAtIso: savedAt, storageRevision };
  } finally {
    db.close();
  }
}

export async function loadWorkbenchFromLocalDb(
  actorId: string | null,
  documentId = "local-layered-document",
): Promise<WorkbenchDocumentState | null> {
  const db = await openWorkbenchDb();
  try {
    const raw = await new Promise<unknown>((resolve, reject) => {
      const transaction = db.transaction(DOCUMENT_STORE, "readonly");
      const request = transaction.objectStore(DOCUMENT_STORE).get(workbenchStorageKey(actorId, documentId));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("저장된 원고를 읽지 못했어요."));
      transaction.onabort = () => reject(new Error("원고 불러오기가 취소되었어요."));
    });
    return raw === undefined ? null : deserializeWorkbench(raw);
  } finally {
    db.close();
  }
}
