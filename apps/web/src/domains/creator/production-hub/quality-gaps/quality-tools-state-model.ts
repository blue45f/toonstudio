/**
 * 품질 도구 상태 — 로컬 저장 모델.
 *
 * 댓글 트리아지 항목, 알림 정책, 소프트 락 설정을 한 덩어리로 묶어 브라우저
 * 로컬 저장소에 보관하기 위한 순수 모델이다. 각 조각의 판정 규칙은 원래
 * 모델(comment-triage-model, notification-policy-model,
 * soft-lock-presence-model)이 소유하고, 이 파일은 상태의 모양·직렬화·
 * 방어적 파싱·순수 전이만 책임진다.
 *
 * 방어적 파싱 정책은 하나로 일관되게 간다: 봉투(깨진 JSON, 객체가 아닌
 * 최상위, 알 수 없는 버전)가 깨지면 전체를 null로 돌려 호출자가 기본값으로
 * 시작하게 하고, 봉투 안의 개별 항목·필드가 깨지면 그 항목·필드만 버리고
 * 나머지는 살린다. 근거는 두 가지다. 버전이 다르면 필드의 의미를 신뢰할 수
 * 없어 부분 복원이 오히려 잘못된 상태(예: 꺼져 있어야 할 소프트 락이 켜진
 * 것으로 읽힘)를 만들 수 있고, 반대로 댓글 하나가 깨졌다고 트리아지 기록
 * 전체를 잃는 것은 더 큰 손실이기 때문이다. 설정 블록이 깨졌을 때 되돌리는
 * 기본값은 안전측(소프트 락·프레즌스 꺼짐, 조용한 시간대 없음)이라 부분
 * 복원이 위험을 만들지 않는다. 식별자·역할·시각 문자열은 앞뒤 공백을
 * 걷어 내고 읽는다. 공백만 다른 id를 별개 댓글로, 공백만 다른 역할을
 * 다른 사람으로 보면 중복 id와 자기 검증 금지를 우회할 수 있기 때문이다.
 */
import {
  COMMENT_SEVERITIES,
  COMMENT_TRIAGE_STATUSES,
  type CommentResolution,
  type CommentSeverity,
  type CommentTriageItem,
  type CommentTriageStatus,
  type CommentVerification,
} from "./comment-triage-model";
import {
  DEFAULT_NOTIFICATION_POLICY,
  isValidMinuteOfDay,
  type NotificationPolicy,
  type NotificationSeverity,
  type NotificationTier,
  type QuietHours,
} from "./notification-policy-model";
import {
  DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS,
  type SoftLockPresenceSettings,
} from "./soft-lock-presence-model";

export interface QualityToolsState {
  readonly commentTriageItems: readonly CommentTriageItem[];
  readonly notificationPolicy: NotificationPolicy;
  readonly softLockPresenceSettings: SoftLockPresenceSettings;
  /**
   * 마지막으로 고른 조용한 시간 구간. 조용한 시간을 꺼도 남겨 두어 새로고침
   * 뒤 다시 켤 때 같은 구간을 쓴다. 이 필드가 없던 기존 v1 파일도 그대로
   * 읽히며, 그때는 기억 구간이 없는 것으로 본다.
   */
  readonly rememberedQuietHours?: QuietHours;
}

/** 저장 봉투의 형식 버전. 필드 의미가 바뀌면 올리고, 옛 버전은 읽지 않는다. */
export const QUALITY_TOOLS_STATE_VERSION = 1;

/**
 * 저장 키 접두사. 실제 저장 키는 qualityToolsStateStorageKey가 계정별로 만든다.
 * 접두사 자체가 예전 고정 키였는데, 그 키의 데이터는 이관하지 않는다.
 * 공유 기기에서 누가 남긴 데이터인지 알 수 없어, 다음 계정으로 넘기면
 * 이전 사용자의 댓글이나 설정이 새어 나갈 수 있기 때문이다.
 */
export const QUALITY_TOOLS_STATE_STORAGE_KEY =
  "toonstudio:production-hub:quality-tools-state:v1";

/**
 * 계정별 저장 키. 로그인 계정은 userId로 나누고, 게스트는 guest 키를 쓴다.
 * 같은 기기를 여러 계정이 써도 서로의 상태를 읽지 않는다. userId는
 * 인코딩해 구분자와 겹쳐 다른 계정 키와 충돌하지 않게 한다.
 */
export function qualityToolsStateStorageKey(userId: string | null | undefined): string {
  const account = typeof userId === "string" ? userId.trim() : "";
  return account
    ? `${QUALITY_TOOLS_STATE_STORAGE_KEY}:user:${encodeURIComponent(account)}`
    : `${QUALITY_TOOLS_STATE_STORAGE_KEY}:guest`;
}

/**
 * 기본 상태: 댓글 없음, 기본 알림 정책, 소프트 락·프레즌스 모두 꺼짐.
 * 켜는 것은 작가의 명시적 선택이므로 기본값에서 절대 켜지지 않는다.
 * 공유 상수를 그대로 돌려주지 않고 복사해, 호출자가 바꿔도 기본값이 오염되지 않는다.
 */
export function createDefaultQualityToolsState(): QualityToolsState {
  return {
    commentTriageItems: [],
    notificationPolicy: copyNotificationPolicy(DEFAULT_NOTIFICATION_POLICY),
    softLockPresenceSettings: { ...DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS },
  };
}

function copyNotificationPolicy(policy: NotificationPolicy): NotificationPolicy {
  return {
    tierBySeverity: { ...policy.tierBySeverity },
    quietHours: policy.quietHours === null ? null : { ...policy.quietHours },
    quietHoursBypassSeverities: [...policy.quietHoursBypassSeverities],
    digestIntervalMs: policy.digestIntervalMs,
    digestMaxBatch: policy.digestMaxBatch,
  };
}

// ---------------------------------------------------------------------------
// 직렬화 / 역직렬화
// ---------------------------------------------------------------------------

/**
 * 상태를 버전 봉투 JSON 문자열로 만든다. 저장·내보내기 전에 파싱과 같은
 * 정규화를 거쳐, 파일에 적힌 값이 다시 읽을 때 조용히 바뀌지 않게 한다.
 * 모르는 추가 필드, 겹친 id, 불변 조건을 어긴 표시, 말이 안 되는 숫자는
 * 파일에 남기지 않는다. 기억 구간은 유효할 때만 선택 필드로 남긴다.
 * 없으면 기존 v1 파일과 같은 모양이다.
 */
export function serializeQualityToolsState(state: QualityToolsState): string {
  const rememberedQuietHours = parseQuietHours(state.rememberedQuietHours);
  return JSON.stringify({
    version: QUALITY_TOOLS_STATE_VERSION,
    commentTriageItems: parseCommentTriageItems(state.commentTriageItems).items,
    notificationPolicy: parseNotificationPolicy(state.notificationPolicy).value,
    softLockPresenceSettings: parseSoftLockPresenceSettings(state.softLockPresenceSettings)
      .value,
    ...(rememberedQuietHours === null ? {} : { rememberedQuietHours }),
  });
}

/**
 * 저장 문자열을 상태로 되돌린다. null·빈 문자열·깨진 JSON·객체가 아닌
 * 최상위·알 수 없는 버전은 전체 null이다(파일 머리말의 정책 참고).
 * 알려진 버전 안에서는 깨진 댓글 항목만 버리고, 깨진 설정 필드는 기본값으로
 * 되돌리며, 모르는 추가 필드는 무시한다.
 */
export function parseQualityToolsState(raw: string | null): QualityToolsState | null {
  return parseQualityToolsStateWithReport(raw)?.state ?? null;
}

/** 기본값으로 되돌릴 수 있는 설정 블록. 가져오기 확인 문구가 이 값으로 블록을 가리킨다. */
export type QualityToolsSettingsBlock = "notificationPolicy" | "softLockPresenceSettings";

/** 파싱 결과와 함께, 버려진 항목·표시와 기본값으로 되돌린 설정을 알려 주는 확장 결과. */
export interface QualityToolsStateParseReport {
  readonly state: QualityToolsState;
  /**
   * 깨졌거나 id가 겹쳐 버린 댓글 항목 수. 댓글 목록 자체가 배열이 아니면
   * 목록 하나로 세고, 목록이 아예 없으면 버린 것으로 세지 않는다.
   * 항목 안에서 해결·검증 표시만 버린 경우는 아래 표시 수로 따로 센다.
   */
  readonly discardedCommentItemCount: number;
  /**
   * 살린 댓글에서 버린 해결 표시 수. 수락 상태가 아니거나 표시 자체가
   * 깨졌을 때 센다. 표시가 아예 없던 경우와, 항목째 버린 경우의 표시는
   * 세지 않는다(후자는 discardedCommentItemCount에 이미 들어 있다).
   */
  readonly discardedResolutionCount: number;
  /**
   * 살린 댓글에서 버린 검증 표시 수. 해결 표시가 없거나 버려졌거나,
   * 검증자가 해결 표시자와 같거나, 표시 자체가 깨졌을 때 센다.
   * 표시가 아예 없던 경우와 항목째 버린 경우의 표시는 세지 않는다.
   */
  readonly discardedVerificationCount: number;
  /**
   * 읽지 못해 일부나 전체를 기본값으로 되돌린 설정 블록. 블록이 없거나
   * 깨진 경우뿐 아니라, 블록 안 필드 하나라도 기본값으로 되돌렸으면
   * 그 블록을 넣는다. 파일 값 그대로 읽힌 블록은 넣지 않는다.
   */
  readonly defaultedSettingsBlocks: readonly QualityToolsSettingsBlock[];
}

/**
 * parseQualityToolsState와 같은 규칙으로 읽되, 가져오기 확인처럼 버려진
 * 항목 수를 사용자에게 보여 줘야 할 때 쓰는 확장 API다.
 */
export function parseQualityToolsStateWithReport(
  raw: string | null,
): QualityToolsStateParseReport | null {
  if (raw === null) return null;
  // 파일 편집기가 붙인 BOM 하나는 내용의 일부가 아니다. 내보낸 파일을
  // 다른 편집기로 저장해 BOM이 붙어도 같은 상태로 읽는다.
  const text = raw.replace(/^\uFEFF/, "");
  if (text.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.version !== QUALITY_TOOLS_STATE_VERSION) return null;
  const comments = parseCommentTriageItems(parsed.commentTriageItems);
  const notificationPolicy = parseNotificationPolicy(parsed.notificationPolicy);
  const softLockPresenceSettings = parseSoftLockPresenceSettings(parsed.softLockPresenceSettings);
  // 기억 구간이 없거나 깨졌으면 그 필드만 버린다. 기존 v1 파일은 이 필드가
  // 없어도 나머지 상태가 그대로 살아난다.
  const rememberedQuietHours = parseQuietHours(parsed.rememberedQuietHours);
  return {
    state: {
      commentTriageItems: comments.items,
      notificationPolicy: notificationPolicy.value,
      softLockPresenceSettings: softLockPresenceSettings.value,
      ...(rememberedQuietHours === null ? {} : { rememberedQuietHours }),
    },
    discardedCommentItemCount: comments.discardedCount,
    discardedResolutionCount: comments.discardedResolutionCount,
    discardedVerificationCount: comments.discardedVerificationCount,
    defaultedSettingsBlocks: [
      ...(notificationPolicy.defaulted ? (["notificationPolicy"] as const) : []),
      ...(softLockPresenceSettings.defaulted ? (["softLockPresenceSettings"] as const) : []),
    ],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 앞뒤 공백을 걷어 낸 문자열. 공백뿐이면 값이 없는 것으로 본다. */
function parseTrimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

// --- 댓글 트리아지 항목 -----------------------------------------------------

function parseCommentTriageItems(value: unknown): {
  readonly items: readonly CommentTriageItem[];
  readonly discardedCount: number;
  readonly discardedResolutionCount: number;
  readonly discardedVerificationCount: number;
} {
  if (!Array.isArray(value)) {
    return {
      items: [],
      discardedCount: value === undefined ? 0 : 1,
      discardedResolutionCount: 0,
      discardedVerificationCount: 0,
    };
  }
  const items: CommentTriageItem[] = [];
  const seenIds = new Set<string>();
  let discardedCount = 0;
  let discardedResolutionCount = 0;
  let discardedVerificationCount = 0;
  for (const entry of value) {
    const parsed = parseCommentTriageItem(entry);
    // id가 겹치면 먼저 온 항목만 살린다. 전이 함수가 id 하나로 항목을
    // 특정하므로 중복 id는 상태의 불변 조건을 깬다. 항목째 버린 경우의
    // 표시는 표시 수에 겹쳐 세지 않는다.
    if (parsed === null || seenIds.has(parsed.item.id)) {
      discardedCount += 1;
      continue;
    }
    seenIds.add(parsed.item.id);
    items.push(parsed.item);
    discardedResolutionCount += parsed.discardedResolutionCount;
    discardedVerificationCount += parsed.discardedVerificationCount;
  }
  return { items, discardedCount, discardedResolutionCount, discardedVerificationCount };
}

function parseCommentTriageItem(value: unknown): {
  readonly item: CommentTriageItem;
  readonly discardedResolutionCount: number;
  readonly discardedVerificationCount: number;
} | null {
  if (!isRecord(value)) return null;
  const { severity, status } = value;
  const id = parseTrimmedString(value.id);
  const authorId = parseTrimmedString(value.authorId);
  const createdAt = parseTrimmedString(value.createdAt);
  if (id === null || authorId === null || createdAt === null) return null;
  if (!isCommentSeverity(severity) || !isCommentTriageStatus(status)) return null;

  // 해결·검증 표시는 comment-triage-model의 불변 조건을 지킬 때만 살린다:
  // 해결 표시는 수락 상태에서만, 검증은 해결 표시가 있고 검증자가 해결
  // 표시자와 다를 때만(자기 검증 금지). 어긋난 표시는 항목째 버리지 않고
  // 표시만 버려 열린 댓글로 되돌린다. 파일에 있던 표시를 버렸을 때만
  // 세고, 표시가 아예 없던 경우는 버린 것으로 세지 않는다.
  const resolution = status === "accepted" ? parseCommentResolution(value.resolution) : null;
  const verification =
    resolution === null ? null : parseCommentVerification(value.verification, resolution);

  const title = typeof value.title === "string" ? value.title.trim() : "";
  const cutId = parseTrimmedString(value.cutId);
  const triagedBy = parseTrimmedString(value.triagedBy);
  const triagedAt = parseTrimmedString(value.triagedAt);
  return {
    item: {
      id,
      ...(title ? { title } : {}),
      ...(cutId !== null ? { cutId } : {}),
      authorId,
      severity,
      status,
      createdAt,
      ...(triagedBy !== null ? { triagedBy } : {}),
      ...(triagedAt !== null ? { triagedAt } : {}),
      ...(resolution !== null ? { resolution } : {}),
      ...(verification !== null ? { verification } : {}),
    },
    discardedResolutionCount:
      value.resolution !== undefined && resolution === null ? 1 : 0,
    discardedVerificationCount:
      value.verification !== undefined && verification === null ? 1 : 0,
  };
}

function isCommentSeverity(value: unknown): value is CommentSeverity {
  return typeof value === "string" && (COMMENT_SEVERITIES as readonly string[]).includes(value);
}

function isCommentTriageStatus(value: unknown): value is CommentTriageStatus {
  return (
    typeof value === "string" && (COMMENT_TRIAGE_STATUSES as readonly string[]).includes(value)
  );
}

function parseCommentResolution(value: unknown): CommentResolution | null {
  if (!isRecord(value)) return null;
  const resolvedBy = parseTrimmedString(value.resolvedBy);
  const resolvedAt = parseTrimmedString(value.resolvedAt);
  if (resolvedBy === null || resolvedAt === null) return null;
  return {
    resolvedBy,
    resolvedAt,
    ...(typeof value.note === "string" ? { note: value.note } : {}),
  };
}

function parseCommentVerification(
  value: unknown,
  resolution: CommentResolution,
): CommentVerification | null {
  if (!isRecord(value)) return null;
  const verifiedBy = parseTrimmedString(value.verifiedBy);
  const verifiedAt = parseTrimmedString(value.verifiedAt);
  if (verifiedBy === null || verifiedAt === null) return null;
  if (verifiedBy === resolution.resolvedBy) return null;
  return {
    verifiedBy,
    verifiedAt,
    ...(typeof value.note === "string" ? { note: value.note } : {}),
  };
}

// --- 알림 정책 --------------------------------------------------------------

const NOTIFICATION_SEVERITIES: readonly NotificationSeverity[] = [
  "critical",
  "high",
  "normal",
  "low",
];

const NOTIFICATION_TIERS: readonly NotificationTier[] = ["immediate", "digest", "quiet"];

function parseNotificationPolicy(value: unknown): {
  readonly value: NotificationPolicy;
  readonly defaulted: boolean;
} {
  const fallback = DEFAULT_NOTIFICATION_POLICY;
  if (!isRecord(value)) return { value: copyNotificationPolicy(fallback), defaulted: true };

  const storedTiers = isRecord(value.tierBySeverity) ? value.tierBySeverity : {};
  const tierBySeverity = Object.fromEntries(
    NOTIFICATION_SEVERITIES.map((severity) => {
      const tier = storedTiers[severity];
      return [severity, isNotificationTier(tier) ? tier : fallback.tierBySeverity[severity]];
    }),
  ) as Record<NotificationSeverity, NotificationTier>;
  const quietHours = parseQuietHours(value.quietHours);
  const digestIntervalValid = isPositiveFiniteNumber(value.digestIntervalMs);
  const digestMaxBatchValid =
    typeof value.digestMaxBatch === "number" &&
    Number.isInteger(value.digestMaxBatch) &&
    value.digestMaxBatch >= 1;
  const digestIntervalMs = isPositiveFiniteNumber(value.digestIntervalMs)
    ? value.digestIntervalMs
    : fallback.digestIntervalMs;
  const digestMaxBatch =
    typeof value.digestMaxBatch === "number" &&
    Number.isInteger(value.digestMaxBatch) &&
    value.digestMaxBatch >= 1
      ? value.digestMaxBatch
      : fallback.digestMaxBatch;

  return {
    value: {
      tierBySeverity,
      quietHours,
      quietHoursBypassSeverities: parseBypassSeverities(value.quietHoursBypassSeverities),
      digestIntervalMs,
      digestMaxBatch,
    },
    // 필드 하나라도 기본값으로 되돌렸으면 블록 전체를 보고에 넣는다.
    // 조용한 시간 null은 꺼짐이라는 유효한 값이라 되돌린 것으로 세지 않고,
    // 예외 심각도 목록 안의 깨진 값만 걸러낸 경우도 기본값이 아니다.
    defaulted:
      !isRecord(value.tierBySeverity) ||
      NOTIFICATION_SEVERITIES.some((severity) => !isNotificationTier(storedTiers[severity])) ||
      (value.quietHours !== null && quietHours === null) ||
      !Array.isArray(value.quietHoursBypassSeverities) ||
      !digestIntervalValid ||
      !digestMaxBatchValid,
  };
}

function isNotificationTier(value: unknown): value is NotificationTier {
  return typeof value === "string" && (NOTIFICATION_TIERS as readonly string[]).includes(value);
}

function isNotificationSeverity(value: unknown): value is NotificationSeverity {
  return (
    typeof value === "string" && (NOTIFICATION_SEVERITIES as readonly string[]).includes(value)
  );
}

function parseQuietHours(value: unknown): QuietHours | null {
  if (!isRecord(value)) return null;
  const { startMinuteOfDay, endMinuteOfDay } = value;
  if (
    typeof startMinuteOfDay !== "number" ||
    typeof endMinuteOfDay !== "number" ||
    !isValidMinuteOfDay(startMinuteOfDay) ||
    !isValidMinuteOfDay(endMinuteOfDay)
  ) {
    return null;
  }
  // 시작과 끝이 같은 빈 구간은 "사용 안 함"으로 정규화한다.
  if (startMinuteOfDay === endMinuteOfDay) return null;
  return { startMinuteOfDay, endMinuteOfDay };
}

function parseBypassSeverities(value: unknown): readonly NotificationSeverity[] {
  if (!Array.isArray(value)) return [...DEFAULT_NOTIFICATION_POLICY.quietHoursBypassSeverities];
  return [...new Set(value.filter(isNotificationSeverity))];
}

// --- 소프트 락 설정 ----------------------------------------------------------

function parseSoftLockPresenceSettings(value: unknown): {
  readonly value: SoftLockPresenceSettings;
  readonly defaulted: boolean;
} {
  const fallback = DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS;
  if (!isRecord(value)) return { value: { ...fallback }, defaulted: true };
  return {
    value: {
      // boolean이 아닌 값은 켜진 것으로 읽지 않는다. 기본 꺼짐 유지가 원칙이다.
      presenceEnabled: value.presenceEnabled === true,
      softLockEnabled: value.softLockEnabled === true,
      lockTtlMs: isPositiveFiniteNumber(value.lockTtlMs) ? value.lockTtlMs : fallback.lockTtlMs,
      presenceStaleAfterMs: isPositiveFiniteNumber(value.presenceStaleAfterMs)
        ? value.presenceStaleAfterMs
        : fallback.presenceStaleAfterMs,
    },
    // boolean false는 꺼짐이라는 유효한 값이라 되돌린 것으로 세지 않는다.
    defaulted:
      typeof value.presenceEnabled !== "boolean" ||
      typeof value.softLockEnabled !== "boolean" ||
      !isPositiveFiniteNumber(value.lockTtlMs) ||
      !isPositiveFiniteNumber(value.presenceStaleAfterMs),
  };
}

// ---------------------------------------------------------------------------
// 순수 전이
// ---------------------------------------------------------------------------

/**
 * 댓글 항목을 끝에 추가한다. 같은 id가 이미 있으면 아무것도 바꾸지 않고
 * 입력 상태를 그대로 돌려준다(교체는 replaceCommentTriageItem 몫이다).
 * 참조가 같으면 호출자가 "변경 없음"을 알 수 있다.
 */
export function addCommentTriageItem(
  state: QualityToolsState,
  item: CommentTriageItem,
): QualityToolsState {
  if (state.commentTriageItems.some((entry) => entry.id === item.id)) return state;
  return { ...state, commentTriageItems: [...state.commentTriageItems, item] };
}

/** 같은 id의 댓글 항목을 교체한다. 없는 id면 입력 상태를 그대로 돌려준다. */
export function replaceCommentTriageItem(
  state: QualityToolsState,
  item: CommentTriageItem,
): QualityToolsState {
  if (!state.commentTriageItems.some((entry) => entry.id === item.id)) return state;
  return {
    ...state,
    commentTriageItems: state.commentTriageItems.map((entry) =>
      entry.id === item.id ? item : entry,
    ),
  };
}

/** id로 댓글 항목을 지운다. 없는 id면 입력 상태를 그대로 돌려준다. */
export function removeCommentTriageItem(
  state: QualityToolsState,
  itemId: string,
): QualityToolsState {
  if (!state.commentTriageItems.some((entry) => entry.id === itemId)) return state;
  return {
    ...state,
    commentTriageItems: state.commentTriageItems.filter((entry) => entry.id !== itemId),
  };
}

/** 알림 정책을 통째로 바꾼다. 정책 값의 타당성 검사는 notification-policy-model 몫이다. */
export function setNotificationPolicy(
  state: QualityToolsState,
  notificationPolicy: NotificationPolicy,
): QualityToolsState {
  return { ...state, notificationPolicy };
}

/**
 * 기억해 둔 조용한 시간 구간을 바꾼다. null이거나 유효하지 않은 구간이면
 * 필드를 지워 기억이 없는 상태로 되돌린다. 실제 조용한 시간 켜짐 여부는
 * notificationPolicy.quietHours가 정하므로 이 전이는 정책을 건드리지 않는다.
 */
export function setRememberedQuietHours(
  state: QualityToolsState,
  rememberedQuietHours: QuietHours | null,
): QualityToolsState {
  const next = parseQuietHours(rememberedQuietHours);
  if (next === null) {
    if (state.rememberedQuietHours === undefined) return state;
    const nextState = { ...state };
    delete nextState.rememberedQuietHours;
    return nextState;
  }
  return { ...state, rememberedQuietHours: next };
}

/** 소프트 락 설정을 통째로 바꾼다. 켜고 끄는 결정은 호출자(작가)가 한다. */
export function setSoftLockPresenceSettings(
  state: QualityToolsState,
  softLockPresenceSettings: SoftLockPresenceSettings,
): QualityToolsState {
  return { ...state, softLockPresenceSettings };
}

// ---------------------------------------------------------------------------
// 저장 어댑터
// ---------------------------------------------------------------------------

/**
 * 저장소 인터페이스. 웹 Storage의 부분집합이라 localStorage를 그대로 넘길 수
 * 있고, 테스트에서는 메모리 구현으로 바꿔 끼울 수 있다.
 */
export interface QualityToolsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * 저장값 로드 결과. "없음"(아직 저장한 적 없음)과 "읽을 수 없음"(손상됐거나
 * 버전이 달라 해석할 수 없음)을 구분해, 호출자가 후자일 때만 사용자에게
 * 알릴 수 있게 한다. 접근 자체가 실패한 경우(사생활 모드 등)도 읽을 수
 * 없음으로 본다. 원본 문자열은 결과에 담지 않는다. 백업은 저장 시점에
 * saveQualityToolsState가 백업 키로 남긴다.
 */
export type QualityToolsStateLoadResult =
  | { readonly kind: "empty" }
  | { readonly kind: "loaded"; readonly state: QualityToolsState }
  | { readonly kind: "unreadable" };

/** 읽을 수 없는 원본을 덮어쓰기 전에 남기는 백업 키. 계정별 키 뒤에 붙는다. */
export function qualityToolsStateBackupStorageKey(key: string): string {
  return `${key}:unreadable-backup`;
}

/**
 * 마지막으로 확인한 저장 원본 문자열과 읽을 수 있는지 여부. 저장할 때마다
 * 기존 값을 통째로 다시 파싱해 손상 여부를 가리는 비용을 줄인다. 원본이
 * 캐시와 글자 그대로 같으면 판정도 같으므로 파싱을 건너뛴다. 계정이
 * 달라도 문자열이 같으면 판정은 같아 키를 나눌 필요가 없다. 마지막
 * 하나만 들고 있어, 다른 탭이나 계정의 값으로 바뀌면 다시 파싱한다.
 */
let lastCheckedRaw: { readonly raw: string; readonly readable: boolean } | null = null;

function isReadableStoredRaw(raw: string): boolean {
  if (lastCheckedRaw?.raw === raw) return lastCheckedRaw.readable;
  const readable = parseQualityToolsState(raw) !== null;
  lastCheckedRaw = { raw, readable };
  return readable;
}

/**
 * 저장소에서 상태를 읽어 없음·읽음·읽을 수 없음을 구분해 돌려준다.
 * key는 qualityToolsStateStorageKey로 만든 계정별 키를 넘긴다.
 */
export function loadQualityToolsStateResult(
  storage: QualityToolsStorage,
  key: string,
): QualityToolsStateLoadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { kind: "unreadable" };
  }
  if (raw === null) return { kind: "empty" };
  const state = parseQualityToolsState(raw);
  // 방금 확인한 원본을 남겨, 곧이어 저장할 때 같은 문자열을 다시 파싱하지 않는다.
  lastCheckedRaw = { raw, readable: state !== null };
  return state === null ? { kind: "unreadable" } : { kind: "loaded", state };
}

/**
 * 저장소에서 상태를 읽는다. 저장된 값이 없거나 읽을 수 없으면 null이다.
 * 둘을 구분해야 하면 loadQualityToolsStateResult를 쓴다.
 */
export function loadQualityToolsState(
  storage: QualityToolsStorage,
  key: string,
): QualityToolsState | null {
  const result = loadQualityToolsStateResult(storage, key);
  return result.kind === "loaded" ? result.state : null;
}

/**
 * 상태를 저장한다. 용량 초과 등으로 실패하면 false를 돌려주고 던지지 않는다.
 * 기존 값이 읽을 수 없는 원본(손상·버전 불일치)이면 덮어쓰기 전에 백업
 * 키에 그대로 남긴다. 백업에 실패하면 원본을 지키려고 저장 자체를 하지
 * 않고 false를 돌려준다. 기존 값을 확인할 수 없어도 마찬가지다.
 */
export function saveQualityToolsState(
  storage: QualityToolsStorage,
  state: QualityToolsState,
  key: string,
): boolean {
  try {
    const existing = storage.getItem(key);
    // 기존 값이 마지막으로 확인한 원본과 같으면 전체 파싱을 건너뛴다.
    if (existing !== null && !isReadableStoredRaw(existing)) {
      storage.setItem(qualityToolsStateBackupStorageKey(key), existing);
    }
    const serialized = serializeQualityToolsState(state);
    storage.setItem(key, serialized);
    // 방금 쓴 문자열은 읽을 수 있는 원본이다. 다음 저장에서 다시 파싱하지 않는다.
    lastCheckedRaw = { raw: serialized, readable: true };
    return true;
  } catch {
    return false;
  }
}

/**
 * 저장된 상태와 손상 원본 백업을 함께 지운다. 백업만 남으면 지운 줄 알았던
 * 옛 댓글이나 설정이 기기에 계속 남기 때문이다. 한쪽 지우기가 실패해도
 * 다른 쪽은 지우려 시도하고, 둘 다 지워졌을 때만 true를 돌려준다.
 */
export function clearQualityToolsState(
  storage: QualityToolsStorage,
  key: string,
): boolean {
  // 지운 원본 문자열을 캐시에 남기지 않는다. 다음 저장은 다시 파싱한다.
  lastCheckedRaw = null;
  let cleared = true;
  for (const targetKey of [key, qualityToolsStateBackupStorageKey(key)]) {
    try {
      storage.removeItem(targetKey);
    } catch {
      cleared = false;
    }
  }
  return cleared;
}

/**
 * 실제 localStorage를 어댑터로 돌려주는 얇은 함수. 서버 렌더링처럼
 * localStorage가 없거나 접근이 막힌 환경에서는 null이다.
 */
export function createLocalStorageQualityToolsStorage(): QualityToolsStorage | null {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}
