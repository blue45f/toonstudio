/**
 * 뉴스레터 순수 로직 — 초안 검증, 구독자 집계, 메일 미리보기 모델.
 * 스토어와 페이지가 공유하고, 단위 테스트는 이 모듈을 직접 검증한다.
 */

import type { ServerNewsletterSubscription } from "./newsletter-subscription-client";
import type {
  IssueDraftFailureReason,
  NewsletterCadence,
  NewsletterIssue,
  NewsletterSendRecord,
  NewsletterSubscription,
} from "./newsletter-types";

/**
 * 구독 해지 안내 경로. 메일 미리보기와 발송 요청이 같은 값을 쓴다.
 * 해지 토큰은 이 경로의 쿼리로 오며, 페이지가 확인 버튼을 받은 뒤에만
 * 서버에 확정한다(GET 프리페치로 해지되지 않게).
 */
export const NEWSLETTER_UNSUBSCRIBE_PATH = "/newsletter/unsubscribe";

export type IssueDraftValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: IssueDraftFailureReason };

/** 발송 직전 가드와 같은 규칙으로 초안을 검증한다(제목→본문 순서). */
export function validateNewsletterIssueDraft(input: {
  readonly title: string;
  readonly body: string;
}): IssueDraftValidation {
  if (input.title.trim().length === 0) return { ok: false, reason: "empty-title" };
  if (input.body.trim().length === 0) return { ok: false, reason: "empty-body" };
  return { ok: true };
}

/**
 * 이 브라우저의 로컬 필명 구독자 수(중복 제거). 서버 구독 미러(authorId
 * 있는 항목)와 시드 숫자는 세지 않는다 — 서버 집계는 별도로 표시하고
 * 로컬 기록과 합산하지 않는다.
 */
export function countNewsletterSubscribers(
  subscriptions: readonly NewsletterSubscription[],
  authorName: string,
): number {
  const localReaders = new Set(
    subscriptions
      .filter((sub) => sub.authorName === authorName && !sub.authorId)
      .map((sub) => sub.readerId),
  );
  return localReaders.size;
}

/** 실제로 발송 대상이 되는 로컬 구독자 ID 목록(중복 제거, 구독 순). */
export function listNewsletterRecipientIds(
  subscriptions: readonly NewsletterSubscription[],
  authorName: string,
): string[] {
  const seen = new Set<string>();
  const recipientIds: string[] = [];
  for (const sub of subscriptions) {
    // 서버 구독 미러는 로컬 발송 대상이 아니다(릴레이가 닫힌 동안 섞지 않는다).
    if (sub.authorName !== authorName || sub.authorId || seen.has(sub.readerId)) continue;
    seen.add(sub.readerId);
    recipientIds.push(sub.readerId);
  }
  return recipientIds;
}

export function findNewsletterSubscription(
  subscriptions: readonly NewsletterSubscription[],
  readerId: string,
  authorName: string,
  authorId?: string | null,
): NewsletterSubscription | undefined {
  if (authorId) {
    return subscriptions.find((sub) => sub.readerId === readerId && sub.authorId === authorId);
  }
  // 필명 전용 조회는 서버 미러를 잡지 않는다 — 동명 계정 구독과 섞이면 안 된다.
  return subscriptions.find(
    (sub) => sub.readerId === readerId && sub.authorName === authorName && !sub.authorId,
  );
}

/** 구독 관리 화면의 병합 행 — 서버 구독과 로컬 필명 구독을 출처와 함께 둔다. */
export interface MergedNewsletterSubscription {
  readonly key: string;
  readonly authorName: string;
  readonly authorId: string | null;
  readonly cadence: NewsletterCadence;
  readonly subscribedAt: string;
  readonly source: "server" | "local";
}

/**
 * 서버 목록과 로컬 목록 병합. 서버 구독의 로컬 미러(authorId 일치)는
 * 서버 행 하나로 접고, 필명 전용 로컬 구독은 출처를 표시해 따로 둔다.
 * `server`가 null이면 서버 목록을 확인하지 못한 상태라 미러를 그대로
 * 보여주고, 목록을 받았으면 서버에 없는 미러는 낡은 기록으로 접는다.
 */
export function mergeNewsletterSubscriptions(
  local: readonly NewsletterSubscription[],
  server: readonly ServerNewsletterSubscription[] | null,
): MergedNewsletterSubscription[] {
  const serverAuthorIds = new Set((server ?? []).map((sub) => sub.authorId));
  const rows: MergedNewsletterSubscription[] = [
    ...(server ?? []).map((sub) => ({
      key: `server:${sub.authorId}`,
      authorName: sub.authorDisplayName ?? "",
      authorId: sub.authorId,
      cadence: sub.cadence,
      subscribedAt: sub.createdAt ?? "",
      source: "server" as const,
    })),
    ...local
      .filter(
        (sub) =>
          !sub.authorId
          || (server === null && !serverAuthorIds.has(sub.authorId)),
      )
      .map((sub) => ({
        key: sub.authorId ? `server:${sub.authorId}` : `local:${sub.authorName}`,
        authorName: sub.authorName,
        authorId: sub.authorId ?? null,
        cadence: sub.cadence,
        subscribedAt: sub.subscribedAt,
        source: sub.authorId ? ("server" as const) : ("local" as const),
      })),
  ];
  return rows.sort((a, b) => b.subscribedAt.localeCompare(a.subscribedAt));
}

/** 내 구독 목록 — 최근 구독 순. */
export function listMyNewsletterSubscriptions(
  subscriptions: readonly NewsletterSubscription[],
  readerId: string,
): NewsletterSubscription[] {
  return subscriptions
    .filter((sub) => sub.readerId === readerId)
    .sort((a, b) => b.subscribedAt.localeCompare(a.subscribedAt));
}

/** 작가의 글 목록 — 최근 수정 순. ownerId를 주면 그 계정 소유(미귀속 제외)만 남긴다. */
export function listAuthorNewsletterIssues(
  issues: readonly NewsletterIssue[],
  authorName: string,
  ownerId?: string,
): NewsletterIssue[] {
  return issues
    .filter((issue) => issue.authorName === authorName)
    .filter((issue) => ownerId === undefined || issue.ownerId === ownerId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** 작가의 발송 이력 — 최근 발송 순. ownerId를 주면 그 계정 소유만 남긴다. */
export function listAuthorNewsletterSendHistory(
  sendHistory: readonly NewsletterSendRecord[],
  authorName: string,
  ownerId?: string,
): NewsletterSendRecord[] {
  return sendHistory
    .filter((record) => record.authorName === authorName)
    .filter((record) => ownerId === undefined || record.ownerId === ownerId)
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

export interface NewsletterPreview {
  readonly fromName: string;
  readonly subject: string;
  /** 빈 줄로 나눈 본문 단락. 단락 안의 줄바꿈은 그대로 유지한다. */
  readonly paragraphs: readonly string[];
  readonly unsubscribePath: string;
}

/** 메일 미리보기 모델 — 작성 화면과 (향후) 발송 템플릿이 같은 구조를 쓴다. */
export function buildNewsletterPreview(issue: {
  readonly authorName: string;
  readonly title: string;
  readonly body: string;
}): NewsletterPreview {
  const paragraphs = issue.body
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
  return {
    fromName: issue.authorName,
    subject: issue.title.trim(),
    paragraphs,
    unsubscribePath: NEWSLETTER_UNSUBSCRIBE_PATH,
  };
}
