/**
 * API·MCP 개방 골격. 외부 개방 실행은 운영자 활성화 뒤 단계이며,
 * 여기서는 인증·과금·남용 방지 자리와 도구 목록만 세운다. 확정되지
 * 않은 한도나 단가는 숫자로 지어내지 않는다.
 */

export interface DeveloperToolSlot {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly scopeKo: string;
  readonly scopeEn: string;
  readonly kind: "read" | "write" | "generation";
  /** 쓰기·생성 도구는 호출마다 사용자 승인이 필요하다. */
  readonly requiresApproval: boolean;
}

export const DEVELOPER_TOOL_SLOTS: readonly DeveloperToolSlot[] = [
  {
    id: "list-projects", labelKo: "프로젝트 목록 조회", labelEn: "List projects",
    scopeKo: "내 프로젝트 읽기", scopeEn: "Read my projects", kind: "read", requiresApproval: false,
  },
  {
    id: "read-episode", labelKo: "회차·컷 조회", labelEn: "Read episodes and panels",
    scopeKo: "승인한 프로젝트 읽기", scopeEn: "Read approved projects", kind: "read", requiresApproval: false,
  },
  {
    id: "export-package", labelKo: "출고 패키지 내보내기", labelEn: "Export a delivery package",
    scopeKo: "승인한 프로젝트 내보내기", scopeEn: "Export approved projects", kind: "write", requiresApproval: true,
  },
  {
    id: "request-generation", labelKo: "생성 요청", labelEn: "Request generation",
    scopeKo: "견적 승인 뒤 생성", scopeEn: "Generate after the quote is approved", kind: "generation", requiresApproval: true,
  },
  {
    id: "read-review-status", labelKo: "검토·승인 상태 조회", labelEn: "Read review and approval status",
    scopeKo: "승인한 프로젝트 읽기", scopeEn: "Read approved projects", kind: "read", requiresApproval: false,
  },
];

export interface DeveloperAccessPlan {
  readonly status: "not-ready" | "ready-for-activation";
  readonly blockersKo: readonly string[];
  readonly blockersEn: readonly string[];
  /** 분당 호출 한도. 정책 확정 전이면 null. */
  readonly rateLimitPerMinute: number | null;
  readonly abusePreventionKo: readonly string[];
  readonly abusePreventionEn: readonly string[];
  readonly summaryKo: string;
  readonly summaryEn: string;
}

export function buildDeveloperAccessPlan(input: {
  readonly operatorActivated: boolean;
  readonly billingDecided: boolean;
  readonly abusePolicyReady: boolean;
  readonly rateLimitPerMinute?: number | null;
}): DeveloperAccessPlan {
  const blockers: { readonly ko: string; readonly en: string }[] = [];
  if (!input.operatorActivated) blockers.push({ ko: "운영자 활성화", en: "operator activation" });
  if (!input.billingDecided) blockers.push({ ko: "과금 방식 확정", en: "a billing model" });
  if (!input.abusePolicyReady) blockers.push({ ko: "남용 방지 정책", en: "an abuse policy" });
  const rateLimit = input.rateLimitPerMinute != null
    && Number.isSafeInteger(input.rateLimitPerMinute)
    && input.rateLimitPerMinute > 0
    ? input.rateLimitPerMinute
    : null;
  if (rateLimit === null) blockers.push({ ko: "호출 한도 확정", en: "a rate limit" });
  const blockersKo = blockers.map((item) => item.ko);
  const blockersEn = blockers.map((item) => item.en);
  return {
    status: blockers.length === 0 ? "ready-for-activation" : "not-ready",
    blockersKo,
    blockersEn,
    rateLimitPerMinute: rateLimit,
    abusePreventionKo: [
      "최소 권한 범위(scope)만 발급",
      "키 회전과 즉시 폐기",
      "호출 감사 기록",
      "쓰기·생성 도구는 호출마다 사용자 승인",
    ],
    abusePreventionEn: [
      "Only the minimum scopes are issued",
      "Key rotation and instant revocation",
      "Audit log of every call",
      "Write and generation tools need your approval on every call",
    ],
    summaryKo: blockers.length === 0
      ? "개방 준비 항목이 갖춰졌어요. 실제 개방은 활성화 뒤 단계예요."
      : `아직 외부에 열지 않아요. 남은 것: ${blockersKo.join(", ")}`,
    summaryEn: blockers.length === 0
      ? "Everything needed is in place. Opening still waits for activation."
      : `Not open to the public yet. Still needed: ${blockersEn.join(", ")}`,
  };
}
