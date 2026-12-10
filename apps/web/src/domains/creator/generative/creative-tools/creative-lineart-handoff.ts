import type { CreativeLineartTrace } from "./creative-lineart-trace";

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PENDING = 2;
const LIFETIME_MS = 10 * 60_000;
export interface StudioLineartPending {
  readonly id: string;
  readonly ownerId: string;
  readonly sourceProjectId: string;
  readonly name: string;
  readonly blob: Blob;
  readonly expiresAt: number;
  readonly binding: string | null;
  readonly result: CreativeLineartTrace | null;
  readonly applied: boolean;
}
type RecordEntry = { value: StudioLineartPending; lease: symbol | null };
export interface StudioLineartLease { readonly id: string; readonly token: symbol }

/** 같은 탭의 명시적 전달만 보관한다. 문서 저장소가 아니며 새로고침·만료 시 사라진다. */
export function createStudioLineartHandoffStore(now: () => number = Date.now) {
  const entries = new Map<string, RecordEntry>();
  const prune = () => { for (const [id, record] of entries) if (record.value.expiresAt <= now()) entries.delete(id); };
  const get = (id: string, owner: string | null): StudioLineartPending | null => {
    prune(); const value = entries.get(id)?.value;
    return value && value.ownerId === owner ? value : null;
  };
  const matches = (lease: StudioLineartLease): RecordEntry | null => {
    const record = entries.get(lease.id);
    return record?.lease === lease.token && !record.value.applied ? record : null;
  };
  return {
    prepare(input: { ownerId: string; sourceProjectId: string; blob: Blob; name: string }): StudioLineartPending {
      prune();
      if (!input.ownerId.trim() || input.ownerId === "local" || !input.sourceProjectId.trim()
        || !["image/png", "image/jpeg", "image/webp"].includes(input.blob.type)
        || !input.blob.size || input.blob.size > MAX_BYTES) throw new Error("로그인한 계정과 8MiB 이내의 PNG·JPEG·WebP 이미지가 필요해요.");
      // 새 전달 선택은 같은 계정의 이전 대기를 대체한다. 원본 작업·파일은 건드리지 않는다.
      for (const [id, record] of entries) if (record.value.ownerId === input.ownerId) entries.delete(id);
      if (entries.size >= MAX_PENDING) throw new Error("대기 중인 선화 전달을 먼저 마치거나 닫아 주세요.");
      const value: StudioLineartPending = { ...input, name: input.name.slice(0, 160), id: crypto.randomUUID(),
        expiresAt: now() + LIFETIME_MS, binding: null, result: null, applied: false };
      entries.set(value.id, { value, lease: null }); return value;
    },
    get,
    pending(owner: string | null): StudioLineartPending | null {
      prune(); return [...entries.values()].find(({ value }) => value.ownerId === owner && !value.applied)?.value ?? null;
    },
    visible(owner: string | null): StudioLineartPending | null {
      prune(); return [...entries.values()].find(({ value }) => value.ownerId === owner)?.value ?? null;
    },
    claim(id: string, owner: string, binding: string): StudioLineartLease | null {
      const value = get(id, owner); const record = entries.get(id);
      if (!value || !record || value.applied || record.lease || (value.binding !== null && value.binding !== binding)) return null;
      record.value = { ...value, binding }; record.lease = Symbol(id);
      return { id, token: record.lease };
    },
    current(lease: StudioLineartLease): boolean { prune(); return matches(lease) !== null; },
    retain(lease: StudioLineartLease, result: CreativeLineartTrace): void {
      const record = matches(lease); if (record) record.value = { ...record.value, result };
    },
    finish(lease: StudioLineartLease): void {
      // 동기 commit 성공 뒤에는 신호 취소·시간 경과를 이유로 완료를 실패로 되돌리지 않는다.
      const record = matches(lease); if (record) { record.value = { ...record.value, applied: true }; record.lease = null; }
    },
    release(lease: StudioLineartLease): void { const record = matches(lease); if (record) record.lease = null; },
    discard(id: string, owner: string | null): void { if (get(id, owner)) entries.delete(id); },
  };
}

export const studioLineartHandoffs = createStudioLineartHandoffStore();
