import { z } from "zod";

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { isStoryRasterDataUrl, MAX_STORY_IMAGE_BYTES } from "../planning/story-beats/story-image-model";
import { STORY_PROMPT_MAX_CUTS, STORY_PROMPT_STYLE_LIMIT } from "./story-scene-prompts";

const namespace = "studio-story-image-gallery";
const idPattern = /^\d{16}-[a-f0-9-]{36}$/u;
const metaSchema = z.object({
  id: z.string().regex(idPattern),
  source: z.enum(["generated", "capture"]).default("generated"),
  owner: z.string().regex(/^[a-f0-9]{64}$/u),
  createdAt: z.number().int().nonnegative().max(8640000000000000),
  cut: z.number().int().min(1).max(STORY_PROMPT_MAX_CUTS),
  style: z.string().max(STORY_PROMPT_STYLE_LIMIT),
  prompt: z.string().min(1).max(2000),
  favorite: z.boolean(), trashed: z.boolean(),
  hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  bytes: z.number().int().min(1).max(MAX_STORY_IMAGE_BYTES),
  mime: z.enum(["image/png", "image/jpeg", "image/webp"]),
}).strict();
type Metadata = z.infer<typeof metaSchema>;

export interface StoryGalleryEntry {
  readonly id: string;
  readonly source: "generated" | "capture";
  readonly createdAt: number;
  readonly cut: number;
  readonly style: string;
  readonly prompt: string;
  readonly dataUrl: string;
  readonly favorite: boolean;
  readonly trashed: boolean;
}
export type StoryGalleryView = "active" | "favorites" | "trash";
interface GalleryQuery {
  readonly view?: StoryGalleryView;
  readonly query?: string;
  readonly offset?: number;
  readonly limit?: number;
  readonly signal?: AbortSignal;
}

const listeners = new Set<() => void>();
let revision = 0;
export function galleryRevision(): number { return revision; }
export function subscribeStoryGallery(refresh: () => void): () => void {
  listeners.add(refresh);
  return () => { listeners.delete(refresh); };
}
function changed() {
  revision += 1;
  listeners.forEach((listener) => listener());
}

export function hasStoryGalleryAccount(owner: string | null | undefined): owner is string {
  return !!owner && owner === owner.trim() && owner !== "guest";
}

async function openGallery(signal?: AbortSignal) {
  const scope = captureStudioComicAuthScope();
  if (!hasStoryGalleryAccount(scope.userId)) throw new Error("로그인이 필요합니다.");
  const owner = sha256HexPortable(new TextEncoder().encode(scope.userId));
  const current = () => {
    if (signal?.aborted || !studioComicAuthScopeIsCurrent(scope)) throw new DOMException("보관함 접근이 중단됐습니다.", "AbortError");
  };
  const [{ acquireStudioLocalDatabase }, { acquireProductStudioAssetCasStore }, db] = await Promise.all([
    import("../workspace/local-database-runtime"),
    import("../assets/asset-library-sqlite-opfs-repository"),
    import("../storage/studio-local-conditional-writes"),
  ]);
  current();
  const [database, store] = await Promise.all([acquireStudioLocalDatabase(), acquireProductStudioAssetCasStore()]);
  current();
  const atomic = db.requireStudioAtomicKeyValueDatabase(database);
  const enumerable = db.requireStudioEnumerableKeyValueDatabase(database);
  const prefix = owner + ":";
  function key(id: string) {
    if (!idPattern.test(id)) throw new Error("올바르지 않은 이미지 ID입니다.");
    return prefix + id;
  }
  function parse(rowKey: string, raw: string) {
    const row = metaSchema.parse(JSON.parse(raw));
    if (row.owner !== owner || rowKey !== key(row.id)) throw new Error("이미지의 계정 또는 식별자가 다릅니다.");
    return row;
  }
  async function commit(id: string, expected: string | null, next: string) {
    current();
    const rowKey = key(id);
    try {
      const applied = await atomic.kvCompareAndSet(namespace, rowKey, expected, next);
      if (!applied) throw new Error("다른 화면에서 이미지를 변경했습니다.");
    } catch (cause) {
      // 응답이 유실된 경우에도 실제 저장된 원문과 일치할 때만 성공을 인정한다.
      current();
      if (await database.kvGet(namespace, rowKey) !== next) throw cause;
    }
    current();
    if (await database.kvGet(namespace, rowKey) !== next) throw new Error("이미지 보관을 확인하지 못했습니다.");
    current();
    changed();
  }
  return { owner, prefix, current, store, key, parse, commit, database, enumerable };
}
type Gallery = Awaited<ReturnType<typeof openGallery>>;

function publicEntry(row: Metadata, dataUrl: string): StoryGalleryEntry {
  const { id, source, createdAt, cut, style, prompt, favorite, trashed } = row;
  return { id, source, createdAt, cut, style, prompt, favorite, trashed, dataUrl };
}

async function loadImage(context: Gallery, row: Metadata): Promise<StoryGalleryEntry> {
  context.current();
  const bytes = await context.store.get(row.hash, { verify: true });
  context.current();
  if (!bytes || bytes.byteLength !== row.bytes) throw new Error("이미지 원본을 확인하지 못했습니다.");
  let dataUrl = "data:" + row.mime + ";base64,";
  // 중간 블록 끝에 패딩 문자가 붙지 않도록 3의 배수로 나눠 인코딩한다.
  const size = 3 * 8192;
  for (let pos = 0; pos < bytes.length; pos += size) {
    dataUrl += btoa(String.fromCharCode(...bytes.subarray(pos, pos + size)));
  }
  if (!isStoryRasterDataUrl(dataUrl)) throw new Error("지원되지 않는 이미지입니다.");
  return publicEntry(row, dataUrl);
}

/** 동일한 바이트를 공유해도 편집·휴지통 상태는 생성 시점별로 독립적으로 유지한다. */
export async function saveStoryGalleryImage(
  { cut, style, prompt, dataUrl, source = "generated" }: Pick<StoryGalleryEntry, "cut" | "style" | "prompt" | "dataUrl">
    & { readonly source?: StoryGalleryEntry["source"] },
  signal?: AbortSignal,
): Promise<StoryGalleryEntry> {
  if (!isStoryRasterDataUrl(dataUrl)) throw new Error("이미지 형식이나 용량을 확인해 주세요.");
  const context = await openGallery(signal);
  const { decodeStudioAssetDataUrl } = await import("../assets/asset-library");
  context.current();
  const { bytes, mimeType } = decodeStudioAssetDataUrl(dataUrl);
  const createdAt = Date.now();
  const id = String(Number.MAX_SAFE_INTEGER - createdAt).padStart(16, "0") + "-" + createSecureRandomUuid();
  const put = await context.store.put(bytes, { mime: mimeType });
  context.current();
  if (put.ref.mime !== mimeType || put.ref.bytes !== bytes.length) throw new Error("이미지 저장 결과가 원본과 다릅니다.");
  const row = metaSchema.parse({
    owner: context.owner, id, source, createdAt, cut, style, prompt, favorite: false, trashed: false,
    mime: mimeType, bytes: bytes.length, hash: put.ref.hash,
  });
  const verified = await context.store.get(row.hash, { verify: true });
  context.current();
  if (!verified || verified.length !== bytes.length || !verified.every((value, index) => value === bytes[index])) {
    throw new Error("저장한 이미지와 원본이 다릅니다.");
  }
  // SQLite에 목록을 공개하기 전에 원본을 보호한다. 다른 작업의 같은 파일 참조는 바꾸지 않는다.
  const holder = namespace + ":" + context.key(id);
  await context.store.setOwnerRefs(holder, [row.hash]);
  try {
    await context.commit(id, null, JSON.stringify(row));
  } catch (cause) {
    // 저장소 자체를 읽지 못할 때는 이미 확정됐을 가능성이 있어 참조를 해제하지 않는다.
    const raw = await context.database.kvGet(namespace, context.key(id));
    if (raw === null) await context.store.setOwnerRefs(holder, []);
    throw cause;
  }
  context.current();
  return publicEntry(row, dataUrl);
}

export async function readStoryGalleryImage(id: string): Promise<StoryGalleryEntry | null> {
  const context = await openGallery();
  const key = context.key(id);
  const raw = await context.database.kvGet(namespace, key);
  context.current();
  if (!raw) return null;
  const row = context.parse(key, raw);
  if (row.trashed) return null;
  const image = await loadImage(context, row);
  const fresh = await context.database.kvGet(namespace, key);
  context.current();
  return fresh === raw ? image : null;
}

export async function listStoryGallery({
  view = "active", query = "", offset = 0, limit = 6, signal,
}: GalleryQuery = {}): Promise<StoryGalleryEntry[]> {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 12) {
    throw new RangeError("이미지 조회 범위를 확인해 주세요.");
  }
  const context = await openGallery(signal);
  const term = query.normalize("NFKC").trim().toLowerCase();
  const matches: Metadata[] = [];
  let skipped = 0;
  let afterKey: string | undefined;
  do {
    const rows = await context.enumerable.kvList(namespace, { prefix: context.prefix, limit: 50, ...(afterKey ? { afterKey } : {}) });
    context.current();
    for (const { key, value } of rows) {
      if (afterKey && key <= afterKey) throw new Error("보관함 페이지 순서가 올바르지 않습니다.");
      const row = context.parse(key, value);
      if (row.trashed !== (view === "trash") || (view === "favorites" && !row.favorite)) continue;
      const label = row.cut + "컷 Cut " + row.cut + " " + row.style + " " + row.prompt;
      if (term && !label.normalize("NFKC").toLowerCase().includes(term)) continue;
      if (skipped < offset) { skipped += 1; continue; }
      matches.push(row);
      if (matches.length === limit) break;
    }
    afterKey = rows.length === 50 ? rows.at(-1)?.key : undefined;
  } while (afterKey && matches.length < limit);
  // 메타데이터 페이지만 순회하고 선택된 결과의 바이트만 순차 해독한다.
  const images: StoryGalleryEntry[] = [];
  for (const row of matches) images.push(await loadImage(context, row));
  context.current();
  return images;
}

export async function changeStoryGalleryImage(
  entry: StoryGalleryEntry,
  field: "favorite" | "trashed",
): Promise<void> {
  const context = await openGallery();
  const key = context.key(entry.id);
  const raw = await context.database.kvGet(namespace, key);
  context.current();
  if (!raw) throw new Error("이미지를 찾을 수 없습니다.");
  const row = context.parse(key, raw);
  if (row.favorite !== entry.favorite || row.trashed !== entry.trashed || (row.trashed && field === "favorite")) {
    throw new Error("다른 화면에서 이미지가 변경됐습니다.");
  }
  await context.commit(entry.id, raw, JSON.stringify({ ...row, [field]: !row[field] }));
}
