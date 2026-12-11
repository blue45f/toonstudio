import { z } from "zod";

import type { EasyComicProject } from "./easy-comic-catalog";
import { parseEasyComicArtworkAsset, type EasyComicArtworkAsset } from "./easy-comic-artwork-assets";
import {
  readEasyComicLibrary, saveEasyComicProject, type EasyComicLibraryEntry, type EasyComicLibraryStorage,
} from "./easy-comic-project-library";
import { EasyComicLibraryError, validateEasyComicProject } from "./easy-comic-project-schema";
import {
  EasyComicConflictError, easyComicHandoffSchema, type EasyComicHandoff, type SavedEasyComicProject,
} from "./easy-comic-project-model";

// 프로젝트와 적용 영수증의 유일한 원장은 SQLite 보관함이다. IDB에는 그림 바이트와 전달 패킷만 둔다.
const DATABASE = "toonstudio-easy-comic-db";
const ASSETS = "assets";
const HANDOFFS = "handoffs";
const key = (actorId: string | null, id: string) => JSON.stringify([actorId, id]);
const assetIds = (project: EasyComicProject) => [...new Set(project.panels.flatMap((panel) => panel.artwork ? [panel.artwork.assetId] : []))];

async function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") throw new Error("이 브라우저에서 작품 저장소를 사용할 수 없어요. JSON으로 작업을 보관해 주세요.");
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      for (const name of [ASSETS, HANDOFFS]) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
    };
    request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
    request.onerror = () => reject(request.error ?? new Error("작품 저장소를 열지 못했어요."));
    request.onblocked = () => reject(new Error("다른 탭의 작품 저장소가 열려 있어요. 해당 탭을 닫고 다시 시도해 주세요."));
  });
}

async function transaction<T>(names: string[], mode: IDBTransactionMode, work: (
  tx: IDBTransaction, finish: (value: T) => void, fail: (error: unknown) => void,
) => void): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(names, mode, { durability: mode === "readwrite" ? "strict" : "default" });
      let result: { readonly value: T } | undefined;
      let failure: unknown;
      const fail = (error: unknown) => { failure = error; try { tx.abort(); } catch { reject(error); } };
      tx.oncomplete = () => result ? resolve(result.value) : reject(new Error("작품 저장 결과가 비어 있어요."));
      tx.onerror = () => { failure ??= tx.error; };
      tx.onabort = () => reject(failure ?? tx.error ?? new Error("작품 저장이 취소되었어요. 현재 작업은 유지돼요."));
      try { work(tx, (value) => { result = { value }; }, fail); } catch (error) { fail(error); }
    });
  } finally { db.close(); }
}

function readMany(tx: IDBTransaction, requests: readonly { readonly store: string; readonly key: string }[],
  done: (values: readonly unknown[]) => void, fail: (error: unknown) => void): void {
  if (requests.length === 0) { done([]); return; }
  const values: unknown[] = new Array(requests.length);
  let remaining = requests.length;
  requests.forEach((item, index) => {
    const request = tx.objectStore(item.store).get(item.key);
    request.onerror = () => fail(request.error);
    request.onsuccess = () => {
      values[index] = request.result;
      remaining -= 1;
      if (remaining === 0) { try { done(values); } catch (error) { fail(error); } }
    };
  });
}
async function readOne(store: string, recordKey: string): Promise<unknown> {
  return transaction([store], "readonly", (tx, finish, fail) => readMany(tx, [{ store, key: recordKey }], (rows) => finish(rows[0]), fail));
}
async function readAll(store: string): Promise<readonly unknown[]> {
  return transaction([store], "readonly", (tx, finish, fail) => {
    const request = tx.objectStore(store).getAll();
    request.onsuccess = () => finish(request.result);
    request.onerror = () => fail(request.error);
  });
}

export interface EasyComicArtworkAccess {
  readonly canAccess?: () => boolean;
  readonly storage?: EasyComicLibraryStorage;
}
const always = () => true;
function assertAccess(access: EasyComicArtworkAccess) {
  if (access.canAccess && !access.canAccess()) throw new EasyComicLibraryError("auth-changed");
}

function view(actorId: string | null, entry: EasyComicLibraryEntry): SavedEasyComicProject {
  return { actorId, schemaVersion: 1, project: entry.project, revision: String(entry.revision),
    savedAtIso: entry.updatedAt, appliedHandoffIds: entry.appliedHandoffIds ?? [] };
}
export async function listEasyComicProjects(actorId: string | null, access: EasyComicArtworkAccess = {}): Promise<readonly SavedEasyComicProject[]> {
  const library = await readEasyComicLibrary(actorId, access.canAccess ?? always, access.storage);
  return library.entries.map(entry => view(actorId, entry));
}
export async function loadEasyComicAsset(actorId: string | null, assetId: string): Promise<EasyComicArtworkAsset> {
  const raw = await readOne(ASSETS, key(actorId, assetId));
  if (raw === undefined) throw new Error("작품에 연결된 그림을 찾을 수 없어요. 원본 JSON이나 원고를 다시 확인해 주세요.");
  const asset = await parseEasyComicArtworkAsset(raw);
  if (asset.id !== assetId) throw new Error("저장된 그림의 식별자가 달라요.");
  return asset;
}

export async function loadEasyComicAssets(actorId: string | null, project: EasyComicProject, access: EasyComicArtworkAccess = {}) {
  const assets: EasyComicArtworkAsset[] = [];
  let total = 0;
  for (const id of assetIds(project)) {
    assertAccess(access);
    const asset = await loadEasyComicAsset(actorId, id);
    assertAccess(access);
    total += asset.bytes.byteLength;
    if (total > 48_000_000) throw new Error("작품의 전체 그림은 48MB 이하여야 해요.");
    assets.push(asset);
  }
  return assets;
}
export async function loadEasyComicProject(actorId: string | null, projectId?: string, access: EasyComicArtworkAccess = {}) {
  const entries = await listEasyComicProjects(actorId, access);
  const saved = projectId ? entries.find(item => item.project.id === projectId) : entries[0];
  return saved ? { saved, assets: await loadEasyComicAssets(actorId, saved.project, access) } : null;
}

function assertSameAsset(raw: unknown, asset: EasyComicArtworkAsset) {
  if (raw !== undefined && z.object({ id: z.literal(asset.id), sha256: z.literal(asset.sha256) }).safeParse(raw).success === false) {
    throw new Error("같은 식별자의 다른 그림을 덮어쓸 수 없어요.");
  }
}

/** 새 참조를 게시하기 전에 모든 바이트가 기록됐는지 확인한다. 저장 실패 시 원고는 바뀌지 않는다. */
export async function storeEasyComicImportAssets(actorId: string | null, input: readonly EasyComicArtworkAsset[], access: EasyComicArtworkAccess) {
  if (!input.length) return;
  const assets = await Promise.all(input.map(parseEasyComicArtworkAsset));
  if (new Set(assets.map(asset => asset.id)).size !== assets.length) throw new Error("가져온 그림 식별자가 중복돼요.");
  if (assets.reduce((sum, asset) => sum + asset.bytes.byteLength, 0) > 48_000_000) throw new Error("작품의 전체 그림은 48MB 이하여야 해요.");
  assertAccess(access);
  await transaction<void>([ASSETS], "readwrite", (tx, finish, fail) => {
    readMany(tx, assets.map(asset => ({ store: ASSETS, key: key(actorId, asset.id) })), rows => {
      assertAccess(access);
      assets.forEach((asset, index) => {
        assertSameAsset(rows[index], asset);
        if (rows[index] === undefined) tx.objectStore(ASSETS).put(asset, key(actorId, asset.id));
      });
      finish(undefined);
    }, fail);
  });
  for (const asset of assets) {
    assertAccess(access);
    if ((await loadEasyComicAsset(actorId, asset.id)).sha256 !== asset.sha256) throw new Error("가져온 그림의 저장을 확인하지 못했어요.");
  }
}

export async function stageEasyComicArtworkHandoff(input: EasyComicHandoff, inputAsset: EasyComicArtworkAsset,
  access: EasyComicArtworkAccess = {}): Promise<EasyComicHandoff> {
  const packet = easyComicHandoffSchema.parse(input);
  const asset = await parseEasyComicArtworkAsset(inputAsset);
  if (packet.assetId !== asset.id || packet.status !== "pending" || packet.documentId !== "easy-comic-cut-" + packet.origin.handoffId
    || packet.direction === "to-artwork" && packet.origin.handoffId !== packet.id) throw new Error("인계 그림의 식별자가 올바르지 않아요.");
  const library = await readEasyComicLibrary(packet.actorId, access.canAccess ?? always, access.storage);
  const source = library.entries.find(entry => entry.project.id === packet.origin.projectId);
  if (!source?.project.panels.some(panel => panel.id === packet.origin.panelId)) throw new Error("인계할 원본 컷을 찾을 수 없어요.");
  if (packet.direction === "to-artwork" && String(source.revision) !== packet.origin.projectRevision) throw new EasyComicConflictError();
  return transaction([ASSETS, HANDOFFS], "readwrite", (tx, finish, fail) => {
    readMany(tx, [{ store: HANDOFFS, key: key(packet.actorId, packet.id) },
      { store: ASSETS, key: key(packet.actorId, asset.id) }], rows => {
      assertAccess(access);
      assertSameAsset(rows[1], asset);
      if (rows[0] !== undefined) {
        const existing = easyComicHandoffSchema.parse(rows[0]);
        if (rows[1] === undefined || existing.actorId !== packet.actorId || existing.id !== packet.id || existing.direction !== packet.direction
          || existing.assetId !== packet.assetId || existing.documentId !== packet.documentId
          || JSON.stringify(existing.origin) !== JSON.stringify(packet.origin)) throw new Error("기존 인계의 출처와 일치하지 않아요.");
        finish(existing); return;
      }
      if (rows[1] === undefined) tx.objectStore(ASSETS).put(asset, key(packet.actorId, asset.id));
      tx.objectStore(HANDOFFS).put(packet, key(packet.actorId, packet.id));
      finish(packet);
    }, fail);
  });
}

async function readPacket(actorId: string | null, handoffId: string) {
  const packet = easyComicHandoffSchema.parse(await readOne(HANDOFFS, key(actorId, handoffId)));
  if (packet.actorId !== actorId || packet.id !== handoffId || packet.documentId !== "easy-comic-cut-" + packet.origin.handoffId) {
    throw new Error("현재 계정에서 이 그림 인계를 열 수 없어요.");
  }
  return packet;
}

export async function readEasyComicArtworkHandoff(actorId: string | null, handoffId: string, access: EasyComicArtworkAccess = {}): Promise<{
  readonly packet: EasyComicHandoff; readonly asset: EasyComicArtworkAsset;
}> {
  let packet = await readPacket(actorId, handoffId);
  if (packet.direction === "to-comic") {
    // SQLite 원고 반영 직후 화면이 닫혔더라도 전송 큐의 오래된 상태로 중복 삽입하지 않는다.
    const library = await readEasyComicLibrary(actorId, access.canAccess ?? always, access.storage);
    const entry = library.entries.find(item => item.project.id === packet.origin.projectId);
    if (!entry) throw new Error("현재 계정의 보관함에서 원본 작품을 찾을 수 없어요.");
    packet = { ...packet, status: entry.appliedHandoffIds?.includes(packet.id) ? "applied" : "pending" };
  }
  const asset = await loadEasyComicAsset(actorId, packet.assetId);
  assertAccess(access);
  return { packet, asset };
}

/** 작품 저장소가 없는 브라우저에서는 돌아온 그림을 찾지 않는다. 화면 컴포넌트는 저장소 API를 직접 확인하지 않는다. */
export function easyComicArtworkStorageAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

export async function listEasyComicPendingResults(actorId: string | null, projectId: string,
  access: EasyComicArtworkAccess = {}): Promise<readonly EasyComicHandoff[]> {
  assertAccess(access);
  const rows = (await readAll(HANDOFFS)).filter(row => row && typeof row === "object" && "actorId" in row && row.actorId === actorId)
    .map(row => easyComicHandoffSchema.parse(row)).filter(packet => packet.origin.projectId === projectId && packet.direction === "to-comic");
  if (!rows.length) return [];
  const library = await readEasyComicLibrary(actorId, access.canAccess ?? always, access.storage);
  const applied = new Set(library.entries.find(entry => entry.project.id === projectId)?.appliedHandoffIds);
  return rows.filter(packet => !applied.has(packet.id)).sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

async function markPacketApplied(expected: EasyComicHandoff, access: EasyComicArtworkAccess): Promise<void> {
  const packetKey = key(expected.actorId, expected.id);
  return transaction([HANDOFFS], "readwrite", (tx, finish, fail) => readMany(tx, [{ store: HANDOFFS, key: packetKey }], rows => {
    const packet = easyComicHandoffSchema.parse(rows[0]);
    assertAccess(access);
    if (JSON.stringify({ ...packet, status: expected.status }) !== JSON.stringify(expected)) throw new Error("저장 중 인계 정보가 바뀌었어요.");
    if (packet.status !== "applied") tx.objectStore(HANDOFFS).put({ ...packet, status: "applied" }, packetKey);
    finish(undefined);
  }, fail));
}

export async function acknowledgeEasyComicArtwork(actorId: string | null, handoffId: string, documentId: string,
  access: EasyComicArtworkAccess = {}): Promise<void> {
  const packet = await readPacket(actorId, handoffId);
  if (packet.direction !== "to-artwork" || packet.documentId !== documentId) throw new Error("저장된 원고와 인계 대상이 달라요.");
  await markPacketApplied(packet, access);
}

/** SQLite의 같은 쓰기에 적용 영수증을 보존한다. 별도 전달 큐에 반영하지 못해도 영수증이 정본이다. */
export async function applyEasyComicArtworkResult(actorId: string | null, projectId: string, handoffId: string,
  expectedRevision: string, access: EasyComicArtworkAccess = {}) {
  const { packet, asset } = await readEasyComicArtworkHandoff(actorId, handoffId, access);
  if (packet.direction !== "to-comic" || packet.origin.projectId !== projectId) throw new Error("이 작품으로 돌아오는 그림이 아니에요.");
  const current = access.canAccess ?? always;
  const library = await readEasyComicLibrary(actorId, current, access.storage);
  const previous = library.entries.find(item => item.project.id === projectId);
  if (!previous) throw new Error("원본 작품이 보관함에 없어요.");
  if (previous.appliedHandoffIds?.includes(handoffId)) return { library, entry: previous, acknowledged: true };
  if (String(previous.revision) !== expectedRevision || expectedRevision !== packet.origin.projectRevision) throw new EasyComicConflictError();
  if (!previous.project.panels.some(panel => panel.id === packet.origin.panelId)) throw new Error("원본 컷이 삭제되어 그림을 적용하지 않았어요.");
  const project = validateEasyComicProject({ ...previous.project, panels: previous.project.panels.map(panel => panel.id === packet.origin.panelId
    ? { ...panel, artwork: { assetId: asset.id, sourceDocumentId: packet.documentId, handoffId } } : panel) });
  const verified = await loadEasyComicAssets(actorId, project, access);
  if (!verified.some(item => item.id === asset.id && item.sha256 === asset.sha256)) throw new Error("그림 검증 후 저장 내용이 바뀌었어요.");
  const result = await saveEasyComicProject(actorId, project, previous.folder, previous.revision, current, access.storage, handoffId);
  try { await markPacketApplied(packet, access); }
  catch { return { ...result, acknowledged: false }; }
  return { ...result, acknowledged: true };
}
