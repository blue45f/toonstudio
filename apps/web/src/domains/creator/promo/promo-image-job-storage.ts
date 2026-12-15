import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { inspectStudioUploadSourceImage } from "../studio-upload-image-safety";
import { parsePromoProject, type PromoProject } from "./promo-model";
import {
  PROMO_JOB_LIMITS, parsePromoJobReceipt, promoImageRequest, promoJobActive, PromoJobError,
  type PromoJobAsset, type PromoJobReceipt,
} from "./promo-image-job-contract";

const NAMESPACE = "studio-promo-image-jobs-v1";
type Database = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">;
export interface PromoJobAssetStore {
  put(bytes: Uint8Array, options: { mime: string }): Promise<{ ref: { hash: string; bytes: number } }>;
  get(hash: string, options: { verify: true }): Promise<Uint8Array | null>;
  setOwnerRefs(owner: string, hashes: readonly string[]): Promise<readonly string[]>;
  ownerRefs(owner: string): Promise<readonly string[]>;
}
export interface PromoJobStorageOptions {
  database?: () => Promise<Database>;
  assets?: () => Promise<PromoJobAssetStore>;
}
async function database(): Promise<Database> {
  const { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } = await import("../workspace/local-database-runtime");
  const { requireStudioAtomicKeyValueDatabase } = await import("../storage/studio-local-conditional-writes");
  await resetFailedStudioLocalDatabaseOwnership();
  return requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
}
async function assets(): Promise<StudioOpfsAssetStore> {
  const { acquireProductStudioAssetCasStore } = await import("../assets/asset-library-sqlite-opfs-repository");
  return acquireProductStudioAssetCasStore();
}

export async function promoBytesHash(bytes: Uint8Array): Promise<string> {
  const buffer = bytes.buffer instanceof ArrayBuffer && !bytes.byteOffset && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
  return "sha256:" + Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)), (value) => value.toString(16).padStart(2, "0")).join("");
}
export function promoProjectBytes(project: PromoProject): Uint8Array {
  const canonical = parsePromoProject(project);
  const bytes = new TextEncoder().encode(JSON.stringify(canonical));
  if (bytes.byteLength > PROMO_JOB_LIMITS.project) throw new PromoJobError("limit");
  return bytes;
}
async function validateSources(project: PromoProject, signal: AbortSignal) {
  for (const panel of project.panels) for (const src of [panel.src, panel.foregroundSrc]) {
    if (!src) continue;
    signal.throwIfAborted();
    const data = atob(src.slice(src.indexOf(",") + 1)); const bytes = Uint8Array.from(data, (char) => char.charCodeAt(0));
    await inspectStudioUploadSourceImage({ name: "panel", size: bytes.length, type: src.slice(5, src.indexOf(";")), arrayBuffer: async () => bytes.buffer }, 16_777_216);
  }
  signal.throwIfAborted();
}
function parse(raw: string | null, scope: string): PromoJobReceipt[] {
  if (raw === null) return [];
  try {
    if (raw.length > PROMO_JOB_LIMITS.metadata) throw new PromoJobError("limit");
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values) || values.length > PROMO_JOB_LIMITS.jobs) throw new PromoJobError("corrupt");
    const rows = values.map((item) => parsePromoJobReceipt(item, scope));
    if (new Set(rows.map((entry) => entry.id)).size !== rows.length) throw new PromoJobError("corrupt");
    return rows;
  } catch (cause) { throw new PromoJobError("corrupt", { cause }); }
}
function owner(value: PromoJobReceipt) { return [NAMESPACE, value.scope, value.id, value.pin].join(":"); }
function hashes(value: PromoJobReceipt) { return [...new Set([value.project.hash, ...value.files.map((file) => file.asset.hash)])].sort(); }
function immutable(value: PromoJobReceipt) {
  return JSON.stringify([value.scope, value.id, value.createdAt, value.title, value.request, value.scenes, value.project]);
}

export function createPromoJobStorage(scope: string, options: PromoJobStorageOptions = {}) {
  if (!/^[a-f0-9]{64}$/u.test(scope)) throw new PromoJobError("changed");
  const db = options.database ?? database; const cas = options.assets ?? assets;
  async function read(signal: AbortSignal): Promise<PromoJobReceipt[]> {
    signal.throwIfAborted();
    const raw = await (await db()).kvGet(NAMESPACE, scope); signal.throwIfAborted();
    return parse(raw, scope);
  }
  async function bytes(asset: PromoJobAsset, signal: AbortSignal): Promise<Uint8Array> {
    signal.throwIfAborted();
    const content = await (await cas()).get(asset.hash, { verify: true }); signal.throwIfAborted();
    if (!content || content.byteLength !== asset.bytes || await promoBytesHash(content) !== asset.hash) throw new PromoJobError("corrupt");
    signal.throwIfAborted(); return content;
  }
  async function stage(content: Uint8Array, mime: PromoJobAsset["mime"], signal: AbortSignal, expected?: string): Promise<PromoJobAsset> {
    if (!content.length || content.length > (mime === "image/png" ? PROMO_JOB_LIMITS.image : PROMO_JOB_LIMITS.project)) throw new PromoJobError("limit");
    signal.throwIfAborted();
    const hash = await promoBytesHash(content);
    if (expected && expected !== hash) throw new PromoJobError("result");
    signal.throwIfAborted();
    const { ref } = await (await cas()).put(content, { mime });
    if (ref.hash !== hash || ref.bytes !== content.byteLength) throw new PromoJobError("storage");
    const asset = { hash, bytes: ref.bytes, mime };
    await bytes(asset, signal);
    return asset;
  }
  async function project(receipt: PromoJobReceipt, signal: AbortSignal): Promise<PromoProject> {
    const checked = parsePromoJobReceipt(receipt, scope);
    const raw = await bytes(checked.project, signal);
    const saved = parsePromoProject(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)));
    if (saved.title !== checked.title || JSON.stringify(promoImageRequest(saved, checked.scenes, checked.request.seed)) !== JSON.stringify(checked.request)) {
      throw new PromoJobError("corrupt");
    }
    await validateSources(saved, signal); return saved;
  }
  async function commit(before: PromoJobReceipt | null, input: PromoJobReceipt | null, signal: AbortSignal): Promise<PromoJobReceipt[]> {
    signal.throwIfAborted();
    const store = await db(); const raw = await store.kvGet(NAMESPACE, scope); const rows = parse(raw, scope);
    const id = before?.id ?? input?.id; const existing = rows.find((entry) => entry.id === id);
    if (!id || (existing?.revision ?? null) !== (before?.revision ?? null) || before && JSON.stringify(existing) !== JSON.stringify(parsePromoJobReceipt(before, scope))) {
      throw new PromoJobError("conflict");
    }
    const sameAssets = existing && input && JSON.stringify(hashes(existing)) === JSON.stringify(hashes(input));
    const next = input ? parsePromoJobReceipt({ ...input, revision: crypto.randomUUID(), pin: sameAssets && existing ? existing.pin : crypto.randomUUID() }, scope) : null;
    if (!existing && (!next || rows.length >= PROMO_JOB_LIMITS.jobs || rows.some(promoJobActive))) throw new PromoJobError("blocked");
    if (existing && !next && promoJobActive(existing)) throw new PromoJobError("blocked");
    if (existing && next && (immutable(existing) !== immutable(next) || existing.job && existing.job.id !== next.job?.id
      || existing.files.some((file, index) => JSON.stringify(file) !== JSON.stringify(next.files[index]))
      || existing.job && !promoJobActive(existing) && JSON.stringify(existing.job) !== JSON.stringify(next.job))) throw new PromoJobError("conflict");
    const remaining = rows.filter((row) => row.id !== id);
    if (next?.submission === "prepared" && remaining.some(promoJobActive)) throw new PromoJobError("blocked");
    const serialized = JSON.stringify(next ? [next, ...remaining] : remaining);
    parse(serialized, scope); signal.throwIfAborted();
    const storage = await cas();
    // 원본 집합이 바뀔 때만 새 소유자에 먼저 고정한다. 진행률만 갱신할 때 기존 소유자를 재사용한다.
    let attempted = false; let committed = false;
    try {
      if (next) {
        const required = hashes(next);
        if (!sameAssets) await storage.setOwnerRefs(owner(next), required);
        const pinned = [...await storage.ownerRefs(owner(next))].sort();
        if (JSON.stringify(required) !== JSON.stringify(pinned)) throw new PromoJobError("storage");
      }
      signal.throwIfAborted();
      attempted = true;
      const won = await store.kvCompareAndSet(NAMESPACE, scope, raw, serialized);
      if (!won) { attempted = false; throw new PromoJobError("conflict"); }
      committed = true;
      if (await store.kvGet(NAMESPACE, scope) !== serialized) throw new PromoJobError("conflict");
      if (existing && !sameAssets) await storage.setOwnerRefs(owner(existing), []).catch(() => undefined);
      signal.throwIfAborted();
      return parse(serialized, scope);
    } finally {
      // 커밋 응답을 잃었다면 검증 전까지 고정 상태를 보존한다.
      if (!committed && !attempted && next && !sameAssets) await storage.setOwnerRefs(owner(next), []).catch(() => undefined);
    }
  }
  return { read, stage, bytes, project, commit };
}
export type PromoJobStorage = ReturnType<typeof createPromoJobStorage>;
