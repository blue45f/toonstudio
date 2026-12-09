import { validateAttachmentImages } from "@toonstudio/contracts/image-attach";

export type CreationShareSource = "comic" | "conversation" | "image";
export interface CreationShareInput {
  readonly source: CreationShareSource;
  readonly title: string;
  readonly text: string;
  readonly images?: readonly string[];
}
export interface CreationShareDraft extends CreationShareInput {
  readonly version: 1;
  readonly id: string;
  readonly ownerId: string | null;
  readonly createdAt: string;
  readonly images: readonly string[];
}
export interface CreationShareStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export class CreationShareError extends Error {
  constructor(readonly code: "invalid" | "too-large" | "storage-unavailable" | "account-changed") {
    super(code);
    this.name = "CreationShareError";
  }
}
export const CREATION_SHARE_TITLE_LIMIT = 100;
export const CREATION_SHARE_TEXT_LIMIT = 10_000;
const DOCUMENT_LIMIT = 9_000_000;
const ID_PATTERN = /^[a-zA-Z0-9-]{12,80}$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function assertCurrent(canAccess: () => boolean): void {
  if (!canAccess()) throw new CreationShareError("account-changed");
}
function shareKey(id: string, ownerId: string | null): string {
  if (!ID_PATTERN.test(id)) throw new CreationShareError("invalid");
  const owner = ownerId === null ? "guest" : "actor:" + encodeURIComponent(ownerId);
  return "toonstudio:creation-share:v1:" + owner + ":" + id;
}
function storageOrThrow(storage?: CreationShareStorage): CreationShareStorage {
  try {
    const target = storage ?? globalThis.sessionStorage;
    if (!target) throw new Error("missing storage");
    return target;
  } catch { throw new CreationShareError("storage-unavailable"); }
}

/** 게시 전 초안은 이 탭 안에서 보관한다. URL에는 본문과 이미지가 들어가지 않는다. */
export function validateCreationShareInput(input: unknown): CreationShareInput & { readonly images: readonly string[] } {
  if (!isRecord(input) || (input.source !== "comic" && input.source !== "conversation" && input.source !== "image")
    || typeof input.title !== "string" || !input.title.trim()
    || typeof input.text !== "string" || !input.text.trim()) throw new CreationShareError("invalid");
  if (input.title.length > CREATION_SHARE_TITLE_LIMIT || input.text.length > CREATION_SHARE_TEXT_LIMIT) {
    throw new CreationShareError("too-large");
  }
  const attachments = validateAttachmentImages(input.images);
  if (attachments.error || !attachments.images) throw new CreationShareError("invalid");
  return { source: input.source, title: input.title, text: input.text, images: attachments.images };
}

export function stageCreationShareDraft(
  input: CreationShareInput, ownerId: string | null, canAccess: () => boolean, storage?: CreationShareStorage,
): { readonly id: string; readonly url: string } {
  assertCurrent(canAccess);
  const validated = validateCreationShareInput(input);
  const target = storageOrThrow(storage);
  let id: string;
  try { id = globalThis.crypto.randomUUID(); }
  catch { throw new CreationShareError("storage-unavailable"); }
  const key = shareKey(id, ownerId);
  const draft: CreationShareDraft = { ...validated, version: 1, id, ownerId, createdAt: new Date().toISOString() };
  const serialized = JSON.stringify(draft);
  if (serialized.length > DOCUMENT_LIMIT) throw new CreationShareError("too-large");
  assertCurrent(canAccess);
  try {
    target.setItem(key, serialized);
    if (target.getItem(key) !== serialized) throw new Error("readback failed");
  } catch { throw new CreationShareError("storage-unavailable"); }
  assertCurrent(canAccess);
  return { id, url: "/community/share?draft=" + encodeURIComponent(id) };
}

export function readCreationShareDraft(
  id: string, ownerId: string | null, canAccess: () => boolean, storage?: CreationShareStorage,
): CreationShareDraft | null {
  assertCurrent(canAccess);
  let raw: string | null;
  const key = shareKey(id, ownerId);
  try { raw = storageOrThrow(storage).getItem(key); }
  catch { throw new CreationShareError("storage-unavailable"); }
  if (raw === null) return null;
  if (raw.length > DOCUMENT_LIMIT) throw new CreationShareError("too-large");
  let value: unknown;
  try { value = JSON.parse(raw); }
  catch { throw new CreationShareError("invalid"); }
  if (!isRecord(value) || value.version !== 1 || value.id !== id || value.ownerId !== ownerId
    || typeof value.createdAt !== "string" || value.createdAt.length > 40 || !Number.isFinite(Date.parse(value.createdAt))) {
    throw new CreationShareError("invalid");
  }
  const input = validateCreationShareInput(value);
  assertCurrent(canAccess);
  return { ...input, id, ownerId, version: 1, createdAt: value.createdAt };
}

/** 서버가 게시물 생성을 확인한 뒤 호출한다. 실패한 게시의 초안은 남겨 둔다. */
export function clearPostedCreationShareDraft(
  id: string, ownerId: string | null, canAccess: () => boolean, storage?: CreationShareStorage,
): void {
  assertCurrent(canAccess);
  const key = shareKey(id, ownerId);
  try { storageOrThrow(storage).removeItem(key); }
  catch { throw new CreationShareError("storage-unavailable"); }
}
