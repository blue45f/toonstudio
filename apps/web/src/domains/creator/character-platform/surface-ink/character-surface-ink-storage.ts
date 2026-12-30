import { useApp, type AppState } from "@/shared/lib/store";
import {
  CHARACTER_SURFACE_INK_MAX_ANCHORS,
  CHARACTER_SURFACE_INK_MAX_LAYERS,
  CHARACTER_SURFACE_INK_MAX_STROKES,
  createEmptyCharacterSurfaceInkDocument,
  validateCharacterSurfaceInkDocument,
  type CharacterSurfaceInkDocument,
} from "../../contracts/character-document/character-surface-ink-schema";

import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";

export const CHARACTER_SURFACE_INK_SQLITE_NAMESPACE = "studio-character-surface-ink-v12";
const pending = new Map<string, Promise<unknown>>();
const MAX_STORED_BYTES = 4 * 1024 * 1024;

export function isCurrentInkSession(session: Pick<AppState, "userId" | "authGeneration">): boolean {
  const live = useApp.getState();
  return live.userId === session.userId && live.authGeneration === session.authGeneration;
}

function enqueue<T>(
  modelKey: string,
  operation: (store: StudioAsyncKeyValueStore, check: () => void) => Promise<T>,
): Promise<T> {
  const { userId, authGeneration } = useApp.getState();
  // 소유자를 알 수 없는 공용 저장소는 열지 않는다. 재로그인 시 같은 계정의 저장분만 이어받는다.
  const namespace = CHARACTER_SURFACE_INK_SQLITE_NAMESPACE + "/" + JSON.stringify(userId);
  const key = JSON.stringify([namespace, modelKey]);
  const check = () => {
    if (!isCurrentInkSession({ userId, authGeneration })) throw new DOMException("계정이 바뀌어 펜선 처리를 멈췄어요.", "AbortError");
  };
  const execute = async () => {
    check();
    const { acquireStudioLocalDatabase } = await import("../../workspace/local-database-runtime");
    check();
    const database = await acquireStudioLocalDatabase();
    check();
    return operation(database.asAsyncKeyValueStore(namespace), check);
  };
  const result = (pending.get(key) ?? Promise.resolve()).then(execute, execute);
  pending.set(key, result);
  const retire = () => { if (pending.get(key) === result) pending.delete(key); };
  void result.then(retire, retire);
  return result;
}

function isFiniteTuple(value: unknown, length: number): boolean {
  return Array.isArray(value)
    && value.length === length
    && value.every((item) => typeof item === "number" && Number.isFinite(item));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isUnit(value: unknown): boolean {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

function isIndex(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isStyle(value: unknown): boolean {
  return isRecord(value)
    && isText(value.color)
    && (value.widthMode === "surface" || value.widthMode === "screen")
    && isFiniteNumber(value.baseWidth) && value.baseWidth > 0
    && [value.opacity, value.taperStart, value.taperEnd, value.pressureWidth,
      value.pressureOpacity, value.smoothing].every(isUnit)
    && isFiniteNumber(value.surfaceOffset)
    && (value.cap === "round" || value.cap === "square")
    && (value.join === "round" || value.join === "bevel")
    && typeof value.frontFacesOnly === "boolean";
}

/**
 * 저장소에서 읽은 JSON 이 문서 모양인지 먼저 확인한다(빠진 필드를 구체적인 문구로 알린다). 통과한 값은 문서 검증
 * 함수가 한 번 더 정리해(색 출처·대칭 짝 정리, 식별자 중복 거절) 저장소 읽기와 문서 검증 결과가 같아진다.
 */
export function parseCharacterSurfaceInkDocument(raw: string | null): CharacterSurfaceInkDocument {
  if (!raw) return createEmptyCharacterSurfaceInkDocument();
  if (new TextEncoder().encode(raw).byteLength > MAX_STORED_BYTES) {
    throw new Error("저장된 3D 펜선 데이터가 허용 크기를 넘었어요.");
  }
  const value: unknown = JSON.parse(raw);
  assertStoredCharacterSurfaceInkDocument(value);
  return validateCharacterSurfaceInkDocument(value);
}

function assertStoredCharacterSurfaceInkDocument(value: unknown): asserts value is CharacterSurfaceInkDocument {
  if (!isRecord(value)) throw new Error("3D 펜선 문서가 올바르지 않아요.");
  const document = value;
  if (document.version !== 1 || !Array.isArray(document.layers)
    || document.layers.length > CHARACTER_SURFACE_INK_MAX_LAYERS) {
    throw new Error("3D 펜선 문서 버전을 읽을 수 없어요.");
  }
  let strokes = 0;
  let anchors = 0;
  for (const layer of document.layers) {
    if (!isRecord(layer) || !isText(layer.layerId) || !isText(layer.name)
      || typeof layer.visible !== "boolean" || typeof layer.locked !== "boolean"
      || !isUnit(layer.opacity) || (layer.blendMode !== "normal" && layer.blendMode !== "multiply")
      || !Array.isArray(layer.strokes)) throw new Error("3D 펜선 레이어가 올바르지 않아요.");
    strokes += layer.strokes.length;
    if (strokes > CHARACTER_SURFACE_INK_MAX_STROKES) throw new Error("3D 펜선 데이터가 안전 한도를 넘었어요.");
    for (const stroke of layer.strokes) {
      if (!isRecord(stroke) || !isText(stroke.strokeId) || !isText(stroke.meshAssetId)
        || !isText(stroke.topologyRevision) || !isStyle(stroke.style)
        || !["valid", "needs-reprojection", "orphaned"].includes(String(stroke.status))
        || !Array.isArray(stroke.anchors) || stroke.anchors.length < 2) throw new Error("3D 펜선 획이 올바르지 않아요.");
      anchors += stroke.anchors.length;
      if (anchors > CHARACTER_SURFACE_INK_MAX_ANCHORS) throw new Error("3D 펜선 데이터가 안전 한도를 넘었어요.");
      for (const anchor of stroke.anchors) {
        if (!isRecord(anchor) || anchor.meshAssetId !== stroke.meshAssetId
          || anchor.topologyRevision !== stroke.topologyRevision
          || !isIndex(anchor.primitiveIndex) || !isIndex(anchor.triangleIndex)
          || !isUnit(anchor.pressure) || !isFiniteNumber(anchor.width) || anchor.width <= 0) {
          throw new Error("3D 펜선 표면점이 올바르지 않아요.");
        }
        if (!isFiniteTuple(anchor.barycentric, 3)
          || !isFiniteTuple(anchor.localNormal, 3)
          || !isFiniteTuple(anchor.localTangent, 3)
          || !isFiniteTuple(anchor.skinIndices, 4)
          || !(anchor.skinIndices as number[]).every((index) => isIndex(index) && index <= 65535)
          || !isFiniteTuple(anchor.skinWeights, 4)
          || !(anchor.skinWeights as number[]).every(isUnit)) {
          throw new Error("3D 펜선 표면점 좌표가 올바르지 않아요.");
        }
      }
    }
  }
  if (strokes > CHARACTER_SURFACE_INK_MAX_STROKES || anchors > CHARACTER_SURFACE_INK_MAX_ANCHORS) {
    throw new Error("3D 펜선 데이터가 안전 한도를 넘었어요.");
  }
}

export function loadCharacterSurfaceInkDocument(modelKey: string): Promise<CharacterSurfaceInkDocument> {
  return enqueue(modelKey, async (store, check) => {
    const raw = await store.get(modelKey);
    check();
    return parseCharacterSurfaceInkDocument(raw);
  });
}

export async function saveCharacterSurfaceInkDocument(modelKey: string, document: CharacterSurfaceInkDocument): Promise<void> {
  const serialized = JSON.stringify(document);
  if (new TextEncoder().encode(serialized).byteLength > MAX_STORED_BYTES) {
    return Promise.reject(new Error("3D 펜선 저장 공간이 가득 찼어요."));
  }
  parseCharacterSurfaceInkDocument(serialized);
  return enqueue(modelKey, async (store, check) => {
    await store.set(modelKey, serialized);
    check();
  });
}
