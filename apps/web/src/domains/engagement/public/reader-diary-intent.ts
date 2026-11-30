import type { PlatformId } from "@/shared/lib/types";

import type { ReadingMood } from "../engagement-model";

export const READER_DIARY_HREF = "/library?tab=diary";
export const READER_DIARY_FOCUS_ID = "reader-diary-action";

export interface ReaderDiaryDraft {
  readonly titleChoice: string | undefined;
  readonly episode: string;
  readonly readAt: string;
  readonly mood: ReadingMood;
  readonly note: string;
  readonly spoiler: boolean;
  readonly reread: boolean;
  readonly platformId: PlatformId | "";
}

export interface ReaderDiarySource {
  readonly ownerId: string;
  readonly titleId: string;
  readonly slug: string;
  readonly confirmedEpisode: number | null;
  readonly readerHref: string;
}

export interface ReaderDiaryIntent extends ReaderDiarySource {
  readonly token: string;
}

interface ReaderDiaryVisit {
  readonly intent: ReaderDiaryIntent;
  readonly readerKey: string;
  returnPending: boolean;
  draft: ReaderDiaryDraft | undefined;
}

const visits = new Map<string, ReaderDiaryVisit>();
const maxVisits = 16;

function isSameSource(left: ReaderDiarySource, right: ReaderDiarySource): boolean {
  return left.ownerId === right.ownerId && left.titleId === right.titleId
    && left.slug === right.slug && left.readerHref === right.readerHref;
}

/** 이력에는 토큰만 전달하고 작품·작성 중 기록은 현재 문서의 메모리에 둔다. */
export function rememberReaderDiaryIntent(source: ReaderDiarySource, readerKey: string, previous?: ReaderDiaryIntent) {
  if (!source.ownerId || !source.titleId || source.titleId.length > 128
    || source.titleId.trim() !== source.titleId || /[,\p{Cc}]/u.test(source.titleId)
    || !source.readerHref.startsWith(`/title/${encodeURIComponent(source.slug)}/read/`)) return null;
  const old = previous && visits.get(previous.token);
  const reuse = old && old.intent === previous && isSameSource(old.intent, source) ? old : undefined;
  const token = reuse?.intent.token ?? globalThis.crypto?.randomUUID?.();
  if (!token) return null;
  const intent: ReaderDiaryIntent = { ...source, token };
  visits.delete(token);
  visits.set(token, { intent, readerKey, returnPending: true, draft: reuse?.draft });
  if (visits.size > maxVisits) {
    const oldest = visits.keys().next().value;
    if (oldest !== undefined) visits.delete(oldest);
  }
  return intent;
}

export function readReaderDiaryIntent(state: unknown, ownerId: string | null): ReaderDiaryIntent | null {
  if (!ownerId || !state || typeof state !== "object" || !("readerDiaryIntent" in state)
    || typeof state.readerDiaryIntent !== "string") return null;
  const visit = visits.get(state.readerDiaryIntent);
  return visit?.intent.ownerId === ownerId ? visit.intent : null;
}

export function findReaderDiaryReturn(readerKey: string, ownerId: string | null): ReaderDiaryIntent | null {
  if (!ownerId) return null;
  return [...visits.values()].reverse()
    .find((visit) => visit.returnPending && visit.readerKey === readerKey && visit.intent.ownerId === ownerId)?.intent ?? null;
}

export function setReaderDiaryReturnPending(intent: ReaderDiaryIntent, pending: boolean) {
  const visit = visits.get(intent.token);
  if (visit?.intent === intent) visit.returnPending = pending;
}

export function readReaderDiaryDraft(intent: ReaderDiaryIntent | null): ReaderDiaryDraft | undefined {
  const visit = intent && visits.get(intent.token);
  return visit && visit.intent === intent ? visit.draft : undefined;
}

export function rememberReaderDiaryDraft(intent: ReaderDiaryIntent, draft: ReaderDiaryDraft) {
  const visit = visits.get(intent.token);
  if (visit?.intent === intent) visit.draft = draft;
}
