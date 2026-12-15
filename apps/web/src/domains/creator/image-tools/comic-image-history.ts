import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } from "../workspace/local-database-runtime";
import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { creativeReferenceBlob } from "../generative/creative-tools/creative-input";
import { checkedComicImage, comicReference, validateComicImageSize } from "./comic-image-io";

export interface ComicResult {
  id: string;
  title: string;
  createdAt: string;
  dataUrl: string;
  width: number;
  height: number;
  provenance?: StudioPublishAiProvenance | undefined;
}
const NS = "studio-comic-image-history";
export const COMIC_HISTORY_LIMIT = 8;
const docsLimit = 40 * 1024 * 1024;
const archiveLimit = docsLimit + 128;
const invalid = () => Error("기록 형식을 확인할 수 없습니다. 원래 기록은 보존했습니다.");
export const historyScope = (actor: string | null, session: string) => JSON.stringify([actor, session]);

function clean(r: ComicResult): ComicResult {
  if (!r || typeof r !== "object" || typeof r.id !== "string" || !r.id || r.id.length > 100 ||
    typeof r.title !== "string" || r.title.length > 200 || typeof r.dataUrl !== "string" ||
    typeof r.createdAt !== "string" || !Number.isFinite(Date.parse(r.createdAt))) throw invalid();
  validateComicImageSize(r.width, r.height);
  creativeReferenceBlob(comicReference(r.dataUrl));
  const p = r.provenance;
  if (p !== undefined && (!p || !["generated", "edited", "other", "translated"].includes(p.action) ||
    [p.provider, p.model, p.createdAt].some(v => v !== undefined && (typeof v !== "string" || v.length > 240)) ||
    (p.transport !== undefined && !["server", "byok"].includes(p.transport)))) throw invalid();
  return {
    id: r.id, title: r.title, createdAt: r.createdAt, dataUrl: r.dataUrl, width: r.width, height: r.height,
    provenance: p ? { action: p.action, provider: p.provider, model: p.model, createdAt: p.createdAt, transport: p.transport } : undefined,
  };
}

function entries(value: unknown): ComicResult[] {
  if (!Array.isArray(value) || value.length > COMIC_HISTORY_LIMIT) throw invalid();
  const results = value.map(clean);
  if (new Set(results.map(e => e.id)).size !== results.length) throw invalid();
  return results;
}

export function decodeHistory(raw: string | null): ComicResult[] {
  if (raw === null) return [];
  if (raw.length > docsLimit) throw invalid();
  return entries(JSON.parse(raw));
}

/** 원고와 계정 식별자, 작업 연결, 참조 파일은 백업에 포함하지 않는다. */
export function comicHistoryBackup(history: ComicResult[]): Blob {
  if (!history.length) throw invalid();
  const archive = new Blob([JSON.stringify({ format: NS, images: entries(history) })], { type: "application/json" });
  if (archive.size > archiveLimit) throw invalid();
  return archive;
}

export async function readComicHistoryBackup(file: Blob, signal: AbortSignal): Promise<ComicResult[]> {
  signal.throwIfAborted();
  if (!file.size || file.size > archiveLimit) throw invalid();
  const text = await file.text();
  signal.throwIfAborted();
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw invalid(); }
  if (!value || typeof value !== "object" || !("format" in value) || value.format !== NS || !("images" in value)) throw invalid();
  const images = entries(value.images);
  if (!images.length) throw invalid();
  for (const item of images) {
    signal.throwIfAborted();
    const actual = await checkedComicImage(item.dataUrl, signal);
    if (actual.width !== item.width || actual.height !== item.height) throw invalid();
  }
  return images;
}

function check(current: () => boolean) {
  if (!current()) throw Error("세션이 바뀌었습니다.");
}

type HistoryEdit = { add: ComicResult } | { remove: string } | { restore: ComicResult[] };
function update(list: ComicResult[], edit: HistoryEdit): ComicResult[] {
  if ("remove" in edit) return list.filter(r => r.id !== edit.remove);
  const incoming = "add" in edit ? [clean(edit.add)] : entries(edit.restore);
  const additions = incoming.filter(image => {
    const existing = list.find(r => r.id === image.id);
    if (!existing) return true;
    if (JSON.stringify(existing) !== JSON.stringify(image)) throw invalid();
    return false;
  });
  if (list.length + additions.length > COMIC_HISTORY_LIMIT) {
    throw Error("기록은 8개까지 저장됩니다. 보관할 결과를 내려받고 빈 자리를 만들어 주세요.");
  }
  return additions.length ? [...additions, ...list] : list;
}

export async function changeHistory(key: string, current: () => boolean, edit?: HistoryEdit) {
  check(current);
  await resetFailedStudioLocalDatabaseOwnership();
  const db = requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
  check(current);
  const previous = await db.kvGet(NS, key);
  check(current);
  const list = decodeHistory(previous);
  if (!edit) return list;
  const next = update(list, edit);
  if (next === list) return list;
  const raw = JSON.stringify(next);
  if (new TextEncoder().encode(raw).length > docsLimit) throw Error("그림 기록이 40 MiB를 넘습니다.");
  check(current);
  if (!await db.kvCompareAndSet(NS, key, previous, raw) || await db.kvGet(NS, key) !== raw) {
    throw Error("다른 창과 저장이 겹쳤습니다. 기록을 다시 불러오세요.");
  }
  check(current);
  return next;
}
