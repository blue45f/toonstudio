/**
 * 작가 뉴스레터 도메인 타입.
 *
 * 자체 창작자 구독은 서버 기록이 정본이고 로컬 항목은 그 미러다. 외부
 * 카탈로그 작가는 필명뿐이라 계정과 연결할 수 없어 로컬 기록으로만 남는다.
 * 필명 문자열 매칭으로 두 종류를 잇지 않는다(동명 사칭 방지).
 */

/** 발송 주기 — 설계 기본값은 주 1회 묶음 발송이다. */
export type NewsletterCadence = "weekly" | "instant";

export interface NewsletterSubscription {
  readonly readerId: string;
  readonly authorName: string;
  /**
   * 서버 구독 대상 작가 계정 id. 있으면 서버 구독의 로컬 미러이고,
   * 없으면(null/미기록) 이 기기에만 있는 필명 구독이다.
   */
  readonly authorId?: string | null;
  readonly cadence: NewsletterCadence;
  /** ISO 8601. */
  readonly subscribedAt: string;
}

/**
 * draft: 작성 중. recorded-local: 이 기기에만 기록됨(실발송 아님, 편집·
 * 실발송 가능). sent: 실제 메일 발송 완료(편집 잠금).
 */
export type NewsletterIssueStatus = "draft" | "recorded-local" | "sent";

export interface NewsletterIssue {
  readonly id: string;
  readonly authorName: string;
  /**
   * 소유 계정(actorId). 웨이브11 이전 데이터는 null(미귀속)이며, 작성 화면이
   * 현재 계정으로 귀속(claim)한 뒤부터는 계정이 다르면 목록·수정·발송에서 제외된다.
   */
  readonly ownerId: string | null;
  readonly title: string;
  readonly body: string;
  readonly status: NewsletterIssueStatus;
  /** ISO 8601. */
  readonly createdAt: string;
  /** ISO 8601. */
  readonly updatedAt: string;
  /** ISO 8601. 발송 전이면 null. */
  readonly sentAt: string | null;
}

/**
 * 발송 이력 1건. `recipientCount`는 메일 어댑터가 확정한 실제 수신자 수이고,
 * 화면 표시용 구독자 수(시드 기준 포함)와는 다를 수 있다.
 */
export interface NewsletterSendRecord {
  readonly id: string;
  readonly issueId: string;
  readonly authorName: string;
  /** 소유 계정(actorId). 이슈의 ownerId를 그대로 잇는다 (null = 미귀속 레거시). */
  readonly ownerId: string | null;
  readonly issueTitle: string;
  /** ISO 8601. */
  readonly sentAt: string;
  readonly recipientCount: number;
  /** 발송을 처리한 메일 어댑터 식별자. "local-log"(실제 발송 없음) 또는 "resend". */
  readonly adapterId: string;
  /**
   * 발송 실패 기록이면 true. 실패 기록은 recipientCount가 0이고 이슈는 초안으로
   * 남는다 — 성공 이력과 섞어 "보낸 것처럼" 보이지 않게 화면이 구분해 표시한다.
   * 구 persist 데이터에는 이 필드 자체가 없어 undefined = 성공 기록이다.
   */
  readonly failed?: boolean;
  /** 실패 사유 요약. 키·수신자 같은 민감 정보는 넣지 않는다. */
  readonly failureMessage?: string;
}

export interface SubscribeResult {
  readonly subscribed: boolean;
  /** 게스트라서 로그인 유도가 필요한 경우 true. 이때 상태는 바뀌지 않는다. */
  readonly needsLogin: boolean;
}

export type SendIssueFailureReason =
  | "not-found"
  | "already-sent"
  | "empty-title"
  | "empty-body"
  | "no-subscribers"
  /** 메일 어댑터가 발송에 실패했다(릴레이 부재·서비스 거부 등). 실패 이력이 함께 남는다. */
  | "delivery-failed";

export interface SendIssueResult {
  readonly sent: boolean;
  readonly reason?: SendIssueFailureReason;
  readonly record?: NewsletterSendRecord;
}

export type IssueDraftFailureReason = "empty-title" | "empty-body";
