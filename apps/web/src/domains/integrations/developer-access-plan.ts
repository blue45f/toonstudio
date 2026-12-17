/**
 * API·MCP 개방 골격. 외부 개방 실행은 운영자 활성화 뒤 단계이며,
 * 여기서는 인증·과금·남용 방지 자리와 도구 목록만 세운다. 확정되지
 * 않은 한도나 단가는 숫자로 지어내지 않는다.
 */

export interface DeveloperToolSlot {
  readonly id: string;
  readonly labelKo: string;
  readonly scopeKo: string;
  readonly kind: "read" | "write" | "generation";
  /** 쓰기·생성 도구는 호출마다 사용자 승인이 필요하다. */
  readonly requiresApproval: boolean;
}

export const DEVELOPER_TOOL_SLOTS: readonly DeveloperToolSlot[] = [
  {
    id: "list-projects", labelKo: "프로젝트 목록 조회",
    scopeKo: "내 프로젝트 읽기", kind: "read", requiresApproval: false,
  },
  {
    id: "read-episode", labelKo: "회차·컷 조회",
    scopeKo: "승인한 프로젝트 읽기", kind: "read", requiresApproval: false,
  },
  {
    id: "export-package", labelKo: "출고 패키지 내보내기",
    scopeKo: "승인한 프로젝트 내보내기", kind: "write", requiresApproval: true,
  },
  {
    id: "request-generation", labelKo: "생성 요청",
    scopeKo: "견적 승인 뒤 생성", kind: "generation", requiresApproval: true,
  },
  {
    id: "read-review-status", labelKo: "검토·승인 상태 조회",
    scopeKo: "승인한 프로젝트 읽기", kind: "read", requiresApproval: false,
  },
];

export interface DeveloperAccessPlan {
  readonly status: "not-ready" | "ready-for-activation";
  readonly blockersKo: readonly string[];
  /** 분당 호출 한도. 정책 확정 전이면 null. */
  readonly rateLimitPerMinute: number | null;
  readonly abusePreventionKo: readonly string[];
  readonly summaryKo: string;
}

export function buildDeveloperAccessPlan(input: {
  readonly operatorActivated: boolean;
  readonly billingDecided: boolean;
  readonly abusePolicyReady: boolean;
  readonly rateLimitPerMinute?: number | null;
}): DeveloperAccessPlan {
  const blockersKo: string[] = [];
  if (!input.operatorActivated) blockersKo.push("운영자 활성화");
  if (!input.billingDecided) blockersKo.push("과금 방식 확정");
  if (!input.abusePolicyReady) blockersKo.push("남용 방지 정책");
  const rateLimit = input.rateLimitPerMinute != null
    && Number.isSafeInteger(input.rateLimitPerMinute)
    && input.rateLimitPerMinute > 0
    ? input.rateLimitPerMinute
    : null;
  if (rateLimit === null) blockersKo.push("호출 한도 확정");
  return {
    status: blockersKo.length === 0 ? "ready-for-activation" : "not-ready",
    blockersKo,
    rateLimitPerMinute: rateLimit,
    abusePreventionKo: [
      "최소 권한 범위(scope)만 발급",
      "키 회전과 즉시 폐기",
      "호출 감사 기록",
      "쓰기·생성 도구는 호출마다 사용자 승인",
    ],
    summaryKo: blockersKo.length === 0
      ? "개방 준비 항목이 갖춰졌어요. 실제 개방은 활성화 뒤 단계예요."
      : `아직 외부에 열지 않아요. 남은 것: ${blockersKo.join(", ")}`,
  };
}
