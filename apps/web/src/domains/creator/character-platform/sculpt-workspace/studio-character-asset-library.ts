import { getCharacterDocumentV3Repository } from "../document/character-document-repository";
import { requireStudioAtomicKeyValueDatabase } from "../../storage/studio-local-conditional-writes";
import { isStudioLocalDatabaseCommitOutcomeUnknownError } from "../../workspace/local-database-commit-outcome";
import { useApp } from "@/shared/lib/store";

import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";
import type { StudioVrmSceneModel } from "../../vrm/studio-vrm-scene-document";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";

export interface StudioCharacterAsset {
  readonly documentId: string;
  readonly modelId: string;
  readonly name: string;
}

const NAMESPACE = "studio-character-asset-list-v1";
const INDEX = "characters";

function librarySession() {
  const { userId, authGeneration } = useApp.getState();
  const namespace = `${NAMESPACE}/${JSON.stringify(userId)}`;
  function current() {
    const live = useApp.getState();
    return live.userId === userId && live.authGeneration === authGeneration;
  }
  function check() {
    if (!current()) throw new Error("계정이 바뀌어 캐릭터 보관함 작업을 중단했어요.");
  }
  return { namespace, current, check };
}

async function storage(session: ReturnType<typeof librarySession>) {
  const { acquireStudioLocalDatabase } = await import("../../workspace/local-database-runtime");
  session.check();
  const database = await acquireStudioLocalDatabase();
  session.check();
  return { database, store: database.asAsyncKeyValueStore(session.namespace) };
}

function isEntry(value: unknown): value is StudioCharacterAsset {
  if (!value || typeof value !== "object") return false;
  return "documentId" in value && typeof value.documentId === "string" && /^character:[0-9a-f-]{36}$/u.test(value.documentId)
    && "modelId" in value && typeof value.modelId === "string" && value.modelId.length > 0
    && "name" in value && typeof value.name === "string" && value.name.trim().length > 0;
}

function parseEntries(raw: string | null): StudioCharacterAsset[] {
  if (raw === null) return [];
  const entries: unknown = JSON.parse(raw);
  if (!Array.isArray(entries) || !entries.every(isEntry)) throw new Error("캐릭터 목록을 읽지 못했어요.");
  return entries;
}

export async function readStudioCharacterAssets(store?: StudioAsyncKeyValueStore): Promise<StudioCharacterAsset[]> {
  const session = librarySession();
  const index = store ?? (await storage(session)).store;
  session.check();
  const raw = await index.get(INDEX);
  session.check();
  return parseEntries(raw);
}

export function sceneUsesCharacterModel(model: StudioVrmSceneModel, entry?: VrmLibraryEntry): boolean {
  return model.source === "bundled"
    ? entry?.source === "sample" && entry.id === model.id
    : entry?.contentHash === model.hash;
}

export function forkStudioCharacterDocument(source: CharacterDocumentV3, documentId: string, now: string): CharacterDocumentV3 {
  return { ...source, documentId, revision: 0, linkedLayers: [], createdAt: now, updatedAt: now };
}

interface AssetOperations {
  readonly store: StudioAsyncKeyValueStore;
  readonly save: (document: CharacterDocumentV3) => Promise<unknown>;
  readonly remove: (id: string) => Promise<void>;
}

const pending = new Map<string, Promise<unknown>>();

/** 응답을 잃은 뒤 같은 저장을 다시 눌러도 문서 ID와 생성 시각을 유지한다. */
export function prepareStudioCharacterAsset(source: CharacterDocumentV3, name: string) {
  const document = forkStudioCharacterDocument(source, `character:${crypto.randomUUID()}`, new Date().toISOString());
  return { source, name, document, session: librarySession() } as const;
}

export async function createStudioCharacterAsset(
  source: CharacterDocumentV3, name: string, ops?: AssetOperations,
  attempt = prepareStudioCharacterAsset(source, name), current: () => boolean = () => true,
): Promise<{
  readonly asset: StudioCharacterAsset;
  readonly entries: readonly StudioCharacterAsset[];
}> {
  const baseName = Array.from(name.trim()).slice(0, 80).join("");
  if (!baseName) throw new Error("캐릭터 이름을 입력하세요.");
  const { document, session } = attempt;
  const { documentId } = document;
  const check = () => {
    session.check();
    if (!current() || attempt.source !== source || attempt.name !== name) throw new Error("저장할 캐릭터가 바뀌었어요.");
  };
  const write = async () => {
    check();
    const repository = getCharacterDocumentV3Repository();
    const port = ops ?? await storage(session);
    check();
    const raw = await port.store.get(INDEX);
    check();
    const entries = parseEntries(raw);
    const registered = entries.find(asset => asset.documentId === documentId);
    if (registered) {
      if (registered.modelId !== source.model.assetId) throw new Error("등록된 캐릭터의 모델이 달라요.");
      if (!ops) {
        const saved = await repository.load(documentId);
        check();
        if (saved?.model.assetId !== registered.modelId) throw new Error("등록된 캐릭터 문서를 확인할 수 없어요.");
      }
      return { asset: registered, entries };
    }
    const names = new Set(entries.map((asset) => asset.name));
    let displayName = baseName;
    for (let i = 2; names.has(displayName); i++) displayName = `${baseName} (${i})`;
    const asset = { documentId, modelId: source.model.assetId, name: displayName };
    const atomic = "database" in port ? requireStudioAtomicKeyValueDatabase(port.database) : null;
    const receipt = await (ops ? ops.save(document) : repository.save(document, { expectedStoredRevision: null }));
    check();
    const next = [...entries, asset];
    try {
      if (atomic) {
        if (!await atomic.kvCompareAndSet(session.namespace, INDEX, raw, JSON.stringify(next))) {
          throw new Error("캐릭터 목록이 바뀌었어요. 목록을 다시 읽고 저장해 주세요.");
        }
      } else await port.store.set(INDEX, JSON.stringify(next));
    } catch (error) {
      // 목록이 이미 기록됐을 수 있다. 이전 저장에서 확인된 문서도 삭제하지 않는다.
      const unchanged = typeof receipt === "object" && receipt !== null && "status" in receipt && receipt.status === "unchanged";
      if (session.current() && current() && !unchanged && !isStudioLocalDatabaseCommitOutcomeUnknownError(error)) {
        await (ops ? ops.remove(documentId) : repository.remove(documentId));
      }
      throw error;
    }
    check();
    return { asset, entries: next };
  };
  // SQLite에 목록을 쓰기 전에 다른 탭이 같은 이름/목록으로 저장하는 경우도 직렬화한다.
  const lockedWrite = () => globalThis.navigator?.locks
    ? globalThis.navigator.locks.request(session.namespace, write)
    : write();
  const result = (pending.get(session.namespace) ?? Promise.resolve()).then(lockedWrite, lockedWrite);
  pending.set(session.namespace, result);
  const retire = () => { if (pending.get(session.namespace) === result) pending.delete(session.namespace); };
  void result.then(retire, retire);
  return result;
}

const thumbnails = new EventTarget();

export function subscribeStudioCharacterPreview(id: string, notify: () => void): () => void {
  thumbnails.addEventListener(id, notify);
  return () => thumbnails.removeEventListener(id, notify);
}

export async function readStudioCharacterPreview(id: string): Promise<string | null> {
  const session = librarySession();
  const { store } = await storage(session);
  if (!session.current()) return null;
  const value = await store.get(`preview/${id}`);
  if (!session.current()) return null;
  return value?.startsWith("data:image/png;base64,") ? value : null;
}

export async function saveStudioCharacterPreview(id: string, blob: Blob, current: () => boolean): Promise<void> {
  if (blob.type !== "image/png" || blob.size > 512 * 1024) return;
  const session = librarySession();
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("PNG 읽기 실패"));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  if (!current() || !session.current()) return;
  const { store } = await storage(session);
  if (!current() || !session.current()) return;
  await store.set(`preview/${id}`, url);
  if (!current() || !session.current()) return;
  thumbnails.dispatchEvent(new Event(id));
}
