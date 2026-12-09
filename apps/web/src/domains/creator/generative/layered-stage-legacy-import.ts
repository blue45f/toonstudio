import { deserializeWorkbench } from "./layered-stage-document-codec";
import { validateLayerComfyRecipeMap } from "./layered-stage-comfy-recipe-store";
import { workbenchStorageKey } from "./layered-stage-storage-scope";
import type { WorkbenchDocumentState } from "./layered-stage-canvas-engine";

const DATABASE_NAME = "toonstudio-layered-stage-db";
const DOCUMENT_STORE = "documents";

/** 이전 기기 원고 가져오기 버튼에서만 호출한다. 저장소 생성·쓰기·삭제·자동 발견은 하지 않는다. */
export async function readLegacyWorkbenchForImport(actorId: string | null, documentId: string): Promise<WorkbenchDocumentState | null> {
  if (typeof indexedDB === "undefined") throw new Error("이 브라우저에서는 이전 기기 원고를 읽을 수 없어요.");
  const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME);
    let absent = false;
    let settled = false;
    const timer = globalThis.setTimeout(() => { settled = true; reject(new Error("이전 원고를 여는 시간이 초과됐어요. 다른 탭을 확인해 주세요.")); }, 10_000);
    request.onupgradeneeded = () => { absent = true; request.transaction?.abort(); };
    request.onsuccess = () => { globalThis.clearTimeout(timer); if (settled) request.result.close(); else { settled = true; resolve(request.result); } };
    request.onerror = () => { globalThis.clearTimeout(timer); if (settled) return; settled = true; if (absent) resolve(null); else reject(new Error("이전 원고 저장소를 읽지 못했어요. 이전 원본은 보존했어요.")); };
    request.onblocked = () => { globalThis.clearTimeout(timer); settled = true; reject(new Error("이전 원고가 다른 탭에서 열려 있어요. 탭을 닫고 다시 가져와 주세요.")); };
  });
  if (!db) return null;
  try {
    if (!db.objectStoreNames.contains(DOCUMENT_STORE)) return null;
    const raw = await new Promise<unknown>((resolve, reject) => {
      const transaction = db.transaction(DOCUMENT_STORE, "readonly");
      const request = transaction.objectStore(DOCUMENT_STORE).get(workbenchStorageKey(actorId, documentId));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(new Error("이전 원고를 읽지 못했어요. 이전 원본은 보존했어요."));
      transaction.onerror = () => reject(new Error("이전 원고를 읽는 중 오류가 났어요."));
    });
    if (raw === undefined) return null;
    const document = deserializeWorkbench(raw);
    if (document.documentId !== documentId) throw new Error("요청한 원고와 이전 원고의 식별자가 달라 가져오지 않았어요.");
    const actor = actorId?.trim() ? actorId.trim().slice(0, 120) : "guest";
    const key = `ts_layered_comfy_recipes:${encodeURIComponent(actor)}:${encodeURIComponent(documentId.trim().slice(0, 120) || "default-doc")}`;
    const recipes = typeof localStorage === "undefined" ? null : localStorage.getItem(key);
    if (recipes && recipes.length > 250_000) throw new Error("이전 레시피가 크기 한도를 넘어 원고 가져오기를 멈췄어요.");
    return { ...document, layerRecipes: recipes ? validateLayerComfyRecipeMap(JSON.parse(recipes)) : document.layerRecipes, storageRevision: undefined, lastSavedAtIso: null };
  } finally { db.close(); }
}
