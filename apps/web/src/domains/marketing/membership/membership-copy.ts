import { defineBilingualText } from "@/shared/lib/i18n-bilingual-copy";

/**
 * 멤버십 정책 페이지의 한영 카피. 정적 정책 데이터(플랜 라벨·설명)는
 * packages/contracts의 정책 소스를 그대로 사용하고, UI 문구만 여기서 번역한다.
 */
export const COPY = {
  docTitle: defineBilingualText(
    "membershipPolicy",
    "docTitle",
    "멤버십 · 포인트 · 용량 정책",
    "Membership · points · storage policy",
  ),
  docDescription: defineBilingualText(
    "membershipPolicy",
    "docDescription",
    "ToonStudio의 활동 포인트, 멤버십 등급, 저장공간·업로드·협업 한도를 한곳에서 확인하세요.",
    "Check ToonStudio activity points, membership tiers, and storage, upload, and collaboration limits in one place.",
  ),
  heroTitle: defineBilingualText(
    "membershipPolicy",
    "heroTitle",
    "많이 쓰게 만들기보다,\n오래 창작할 수 있게.",
    "Not built to make you use more,\nbut to let you create longer.",
  ),
  heroLede: defineBilingualText(
    "membershipPolicy",
    "heroLede",
    "현재는 실제 결제를 받지 않아요(베타 ₩0). 활동 보상은 활동 포인트(Reward Point)로, 향후 툰스튜디오가 비용을 부담하는 AI·서버 렌더에는 스튜디오 크레딧(Studio Credit)을 사용해요. 개인 API 키·로컬 실행 환경(Creator Runtime)·브라우저 작업에는 크레딧을 차감하지 않아요.",
    "We do not accept payments yet (Beta ₩0). Activity rewards are paid in Reward Points, and Studio Credits will cover platform-funded AI and server rendering in the future. Your own API keys, Creator Runtime, and browser-local work never consume Credits.",
  ),
  chipNoPayment: defineBilingualText("membershipPolicy", "chipNoPayment", "결제 비활성", "No payments active"),
  chipNotCash: defineBilingualText("membershipPolicy", "chipNotCash", "현금성 포인트 아님", "Not cash-like points"),
  chipFairUse: defineBilingualText(
    "membershipPolicy",
    "chipFairUse",
    "베타도 공정 사용 한도 적용",
    "Fair-use limits apply in beta too",
  ),
  overviewAria: defineBilingualText("membershipPolicy", "overviewAria", "내 멤버십 현황", "My membership status"),
  summaryLabel: defineBilingualText("membershipPolicy", "summaryLabel", "정책 핵심 수치", "Policy at a glance"),
  summaryPlans: defineBilingualText("membershipPolicy", "summaryPlans", "멤버십 등급", "Membership tiers"),
  summaryActivities: defineBilingualText("membershipPolicy", "summaryActivities", "포인트 적립 활동", "Point-earning activities"),
  summaryExpiry: defineBilingualText("membershipPolicy", "summaryExpiry", "포인트 유효기간", "Point validity"),
  summaryExpiryDays: defineBilingualText("membershipPolicy", "summaryExpiryDays", "{days}일", "{days} days"),
  summaryExpiryIndefinite: defineBilingualText("membershipPolicy", "summaryExpiryIndefinite", "무기한", "No expiry"),
  currencyStripLabel: defineBilingualText("membershipPolicy", "currencyStripLabel", "베타 재화 구분", "Beta currency overview"),
  currencyPointTitle: defineBilingualText(
    "membershipPolicy",
    "currencyPointTitle",
    "베타 ₩0 · 활동 포인트 (현금 아님)",
    "Beta ₩0 · Activity points (not cash)",
  ),
  currencyPointDesc: defineBilingualText(
    "membershipPolicy",
    "currencyPointDesc",
    "작품·커뮤니티 활동으로 쌓이는 무료 보상이에요. 현금 충전이나 환전은 되지 않아요.",
    "Free rewards earned through creative and community activity. Cannot be bought or cashed out.",
  ),
  currencyCreditTitle: defineBilingualText(
    "membershipPolicy",
    "currencyCreditTitle",
    "AI 크레딧(C) · 서버 부담 작업용",
    "AI credits (C) · Platform-funded work",
  ),
  currencyCreditDesc: defineBilingualText(
    "membershipPolicy",
    "currencyCreditDesc",
    "플랫폼이 비용을 내는 AI·서버 렌더에만 써요. 기기 내·개인 키(BYOK) 작업은 항상 0C예요.",
    "Used only for platform-funded AI and server rendering. On-device and own-key (BYOK) work always uses 0C.",
  ),
  overviewPlan: defineBilingualText("membershipPolicy", "overviewPlan", "현재 멤버십", "Current membership"),
  overviewPoints: defineBilingualText("membershipPolicy", "overviewPoints", "사용 가능 포인트", "Available points"),
  overviewLifetime: defineBilingualText("membershipPolicy", "overviewLifetime", "누적 활동 포인트", "Lifetime activity points"),
  overviewCreditCycle: defineBilingualText(
    "membershipPolicy",
    "overviewCreditCycle",
    "월 {monthly} C · 오늘 잔여 {remaining} C",
    "{monthly} C per month · {remaining} C left today",
  ),
  overviewLoading: defineBilingualText(
    "membershipPolicy",
    "overviewLoading",
    "내 멤버십 정보를 불러오는 중이에요.",
    "Loading your membership info.",
  ),
  overviewError: defineBilingualText(
    "membershipPolicy",
    "overviewError",
    "내 멤버십 정보를 불러오지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.",
    "Couldn't load your membership info. Check your connection and try again.",
  ),
  retry: defineBilingualText("membershipPolicy", "retry", "다시 시도", "Retry"),
  ledgerTitle: defineBilingualText(
    "membershipPolicy",
    "ledgerTitle",
    "최근 포인트·크레딧 내역",
    "Recent point & Credit history",
  ),
  ledgerRecent: defineBilingualText("membershipPolicy", "ledgerRecent", "최근 {count}건", "Latest {count}"),
  assetPoint: defineBilingualText("membershipPolicy", "assetPoint", "활동 포인트 (Reward Point)", "Reward Point"),
  assetCredit: defineBilingualText("membershipPolicy", "assetCredit", "스튜디오 크레딧 (Studio Credit)", "Studio Credit"),
  creatorTitle: defineBilingualText(
    "membershipPolicy",
    "creatorTitle",
    "활동과 검증을 분리한 창작자 등급",
    "Creator levels that separate activity from verification",
  ),
  creatorDescription: defineBilingualText(
    "membershipPolicy",
    "creatorDescription",
    "결제 멤버십과 창작자 등급은 별개예요. Creator 인증, 공개 작품 수, 서버가 확인한 정상 활동 포인트로 자동 등급을 계산하고 Partner는 운영 검토로만 부여해요.",
    "Paid membership and creator levels are separate. Levels are calculated automatically from Creator verification, published works, and server-confirmed activity points; Partner is granted by operations review only.",
  ),
  metricVerified: defineBilingualText("membershipPolicy", "metricVerified", "Creator 인증", "Creator verification"),
  metricVerifiedDone: defineBilingualText("membershipPolicy", "metricVerifiedDone", "완료", "Done"),
  metricVerifiedNeeded: defineBilingualText("membershipPolicy", "metricVerifiedNeeded", "필요", "Required"),
  metricWorks: defineBilingualText("membershipPolicy", "metricWorks", "공개 작품", "Published works"),
  metricPoints: defineBilingualText(
    "membershipPolicy",
    "metricPoints",
    "등급 산정 활동 포인트",
    "Activity points counted for the level",
  ),
  countUnit: defineBilingualText("membershipPolicy", "countUnit", "{count}개", "{count}"),
  levelVerifiedRequired: defineBilingualText(
    "membershipPolicy",
    "levelVerifiedRequired",
    "Creator 인증 필수",
    "Creator verification required",
  ),
  levelVerifiedOptional: defineBilingualText(
    "membershipPolicy",
    "levelVerifiedOptional",
    "Creator 인증 선택",
    "Creator verification optional",
  ),
  levelWorks: defineBilingualText("membershipPolicy", "levelWorks", " · 공개 작품 {count}+", " · Published works {count}+"),
  levelPoints: defineBilingualText("membershipPolicy", "levelPoints", " · 활동 {points}P+", " · Activity {points}P+"),
  creatorFootnote: defineBilingualText(
    "membershipPolicy",
    "creatorFootnote",
    "신뢰 등급(Trust Level)과 판매자 등급(Seller Level)은 신고·저작권·판매자 검증 등 별도 운영 신호로 관리하며, 창작자 등급(Creator Level)과 합산하지 않아요. 관리자 수동 등급이 있으면 자동 계산이 덮어쓰지 않아요.",
    "Trust Level and Seller Level are managed with separate operations signals such as reports, copyright, and seller verification, and are not combined with the Creator Level. A manually assigned level is never overwritten by the automatic calculation.",
  ),
  resourceTitle: defineBilingualText(
    "membershipPolicy",
    "resourceTitle",
    "멤버십별 자원 한도",
    "Resource limits by membership",
  ),
  resourceDescription: defineBilingualText(
    "membershipPolicy",
    "resourceDescription",
    "한도는 과도한 저장·업로드로 전체 서비스가 느려지는 것을 막기 위한 공정 사용 기준이에요. 저장공간 80%부터 사전 경고하고, 100%를 넘는 새 저장은 차단해요.",
    "Limits are fair-use guardrails that keep the whole service fast when storage or uploads spike. We warn you from 80% of storage, and block new saves beyond 100%.",
  ),
  resourceLink: defineBilingualText(
    "membershipPolicy",
    "resourceLink",
    "요금제 페이지에서 Free·Pro 비교 보기",
    "Compare Free vs Pro on the pricing page",
  ),
  catalogLoading: defineBilingualText(
    "membershipPolicy",
    "catalogLoading",
    "멤버십 정책 정보를 불러오는 중이에요.",
    "Loading the membership policy info.",
  ),
  catalogError: defineBilingualText(
    "membershipPolicy",
    "catalogError",
    "최신 멤버십 정보를 불러오지 못했어요. 아래는 기본 정책으로 표시해요.",
    "Couldn't load the latest membership info. Showing the default policy below.",
  ),
  statStorage: defineBilingualText("membershipPolicy", "statStorage", "저장공간", "Storage"),
  statCreditMonthly: defineBilingualText("membershipPolicy", "statCreditMonthly", "월 스튜디오 크레딧", "Monthly Studio Credit"),
  statCreditDaily: defineBilingualText("membershipPolicy", "statCreditDaily", "일일 크레딧 한도", "Daily Credit limit"),
  statFileMax: defineBilingualText("membershipPolicy", "statFileMax", "파일 1개", "Max file size"),
  statUploadDaily: defineBilingualText("membershipPolicy", "statUploadDaily", "일일 업로드", "Daily upload"),
  statCollaborators: defineBilingualText("membershipPolicy", "statCollaborators", "협업 멤버", "Collaborators"),
  statCollaboratorsUnit: defineBilingualText("membershipPolicy", "statCollaboratorsUnit", "{count}명", "{count}"),
  statRetention: defineBilingualText("membershipPolicy", "statRetention", "버전 보관", "Version history"),
  statRetentionUnit: defineBilingualText("membershipPolicy", "statRetentionUnit", "{days}일", "{days} days"),
  statHighRes: defineBilingualText("membershipPolicy", "statHighRes", "고해상도 내보내기", "High-res export"),
  supported: defineBilingualText("membershipPolicy", "supported", "지원", "Supported"),
  unsupported: defineBilingualText("membershipPolicy", "unsupported", "미지원", "Not supported"),
  activityTitle: defineBilingualText(
    "membershipPolicy",
    "activityTitle",
    "활동하면 쌓이는 포인트",
    "Points you earn by being active",
  ),
  activityDescription: defineBilingualText(
    "membershipPolicy",
    "activityDescription",
    "포인트는 구매 재화나 현금과 같은 가치가 아니에요. 작품과 커뮤니티를 건강하게 사용하는 활동을 기록하기 위한 서비스 보상이며, 반복 자동화·도배를 막기 위해 활동별 일일 적립 횟수와 재적립 대기시간을 둬요.",
    "Points are not cash or a purchasable good. They are a service reward that records healthy creative and community activity, with per-activity daily caps and cooldowns to prevent automation and spam.",
  ),
  activityDaily: defineBilingualText("membershipPolicy", "activityDaily", "하루 최대 {limit}회", "Up to {limit} per day"),
  activityCooldown: defineBilingualText("membershipPolicy", "activityCooldown", "{seconds}초 간격", "{seconds}s interval"),
  activityNoCooldown: defineBilingualText("membershipPolicy", "activityNoCooldown", "별도 대기시간 없음", "No cooldown"),
  activityServer: defineBilingualText("membershipPolicy", "activityServer", "서버 확인", "Server-verified"),
  activityUsage: defineBilingualText("membershipPolicy", "activityUsage", "이용 확인", "Usage-verified"),
  creditTitle: defineBilingualText(
    "membershipPolicy",
    "creditTitle",
    "스튜디오 크레딧(Studio Credit)은 멤버십 포함분으로 운영해요",
    "Studio Credits come with your membership",
  ),
  creditDescription: defineBilingualText(
    "membershipPolicy",
    "creditDescription",
    "베타 혜택으로 매월 멤버십에 포함된 스튜디오 크레딧(Studio Credit)이 지급되며 다음 월로 이월되지 않아요. 정식 서비스 구독에 포함된 크레딧은 약관 확정 규정대로 90일 이월 후 만료돼요. 플랜 승급 시에는 해당 월 목표량과의 차액만 추가 지급돼요. 현재 운영 중인 개인 API 키·개인 로컬 실행 환경(Creator Runtime)·브라우저 로컬 작업에는 차감하지 않으며, 향후 플랫폼 비용형 AI·서버 렌더 기능이 활성화될 때만 사용해요. 추가 구매는 현재 비활성이에요.",
    "Studio Credits granted as a beta perk with your membership do not roll over. Credits included in a paid subscription after launch roll over for 90 days, as the terms state. When you move up a plan, only the difference to that month's target is added. Your own API keys, personal Creator Runtime, and browser-local work never consume Credits; they will only be used when platform-funded AI and server rendering go live. Additional purchases are currently inactive.",
  ),
  notProductTitle: defineBilingualText(
    "membershipPolicy",
    "notProductTitle",
    "멤버십은 현재 구매 상품이 아니에요",
    "Membership is not currently a paid product",
  ),
  notProductDescription: defineBilingualText(
    "membershipPolicy",
    "notProductDescription",
    "현재 멤버십은 베타 혜택, 창작자 지원, 운영상 권한 부여에 사용하는 등급이에요. 향후 결제를 도입하더라도 가격·환불·자동갱신 정책을 별도로 고지하기 전에는 유료 구독으로 취급하지 않아요.",
    "Membership is currently a tier used for beta perks, creator support, and operational permissions. Even if payments are introduced later, it will not be treated as a paid subscription until price, refund, and auto-renewal terms are announced separately.",
  ),
  opsTitle: defineBilingualText("membershipPolicy", "opsTitle", "세부 운영 원칙", "Operating principles in detail"),
  opsItem1: defineBilingualText(
    "membershipPolicy",
    "opsItem1",
    "베타 무료 이용 중에도 저장공간·파일 크기·동시 처리량 같은 안전 한도는 유지돼요.",
    "Safety limits on storage, file size, and concurrent processing stay in place even during free beta use.",
  ),
  opsItem2: defineBilingualText(
    "membershipPolicy",
    "opsItem2",
    "표시된 파일 한도는 계정의 상위 한도예요. PSD·3D·실시간 동기화 등 포맷별 안전 한도가 더 낮으면 해당 기능의 기술 한도가 우선해요.",
    "The shown file limits are your account ceiling. If a format's safety limit is lower — PSD, 3D, realtime sync — that feature's technical limit wins.",
  ),
  opsItem3: defineBilingualText(
    "membershipPolicy",
    "opsItem3",
    "활동 포인트는 지급일로부터 {days}일 동안 유효하며, 만료가 가까운 무료 재화부터 먼저 사용해요.",
    "Activity points are valid for {days} days from the grant date; the free currency expiring soonest is used first.",
  ),
  opsItem3Indefinite: defineBilingualText(
    "membershipPolicy",
    "opsItem3Indefinite",
    "활동 포인트는 지급일로부터 무기한 유효하며, 오래된 무료 재화부터 먼저 사용해요.",
    "Activity points never expire; the oldest free currency is used first.",
  ),
  opsItem4: defineBilingualText(
    "membershipPolicy",
    "opsItem4",
    "베타 혜택 멤버십 스튜디오 크레딧(Studio Credit)은 월별로 새로 지급되고 이월되지 않으며, 플랜별 일일 사용 한도도 함께 적용돼요. 정식 서비스 구독 포함분은 90일 이월 후 만료돼요.",
    "Beta-perk membership Studio Credits are granted fresh each month, never roll over, and are subject to each plan's daily usage cap. Paid-subscription credits after launch roll over for 90 days.",
  ),
  opsItem5: defineBilingualText(
    "membershipPolicy",
    "opsItem5",
    "같은 글·댓글·작품 ID는 중복 적립되지 않으며 활동별 하루 적립 횟수가 제한돼요.",
    "The same post, comment, or work ID never grants twice, and each activity has a daily grant cap.",
  ),
  opsItem6: defineBilingualText(
    "membershipPolicy",
    "opsItem6",
    "멤버십 상향은 포인트를 자동 소모하지 않으며, 현재는 베타·프로모션·운영 정책으로 별도 부여돼요.",
    "Moving up a membership never auto-spends points; it is currently granted through beta, promotion, or operations policy.",
  ),
  opsItem7: defineBilingualText(
    "membershipPolicy",
    "opsItem7",
    "AI 생성이 실패로 끝나면 차감된 스튜디오 크레딧(Studio Credit)을 자동으로 돌려주고 실패 이유를 작업 화면에 보여줘요. 다시 실행하면 새 작업으로 시작해요. 내 API 키로 실행한 작업과 기기 내 작업은 처음부터 차감하지 않아요.",
    "When an AI generation ends in failure, the charged Studio Credits are refunded automatically and the failure reason is shown on the job screen. Running again starts a new job. Work run with your own API key or on your device is never charged.",
  ),
  opsItem8: defineBilingualText(
    "membershipPolicy",
    "opsItem8",
    "마켓 소재 구매는 AI 생성과 달라요. 실결제가 열리기 전까지 구매 차감에 문제가 생기면 자동 환불이 아니라 운영자 조정으로 복구해요.",
    "Market asset purchases differ from AI generation. Until real payments open, a problem with a purchase charge is restored by operator adjustment, not by automatic refund.",
  ),
  linkSettings: defineBilingualText("membershipPolicy", "linkSettings", "내 설정 보기", "My settings"),
  linkEvents: defineBilingualText("membershipPolicy", "linkEvents", "이벤트 혜택 보기", "Event benefits"),
} as const;

/** 원장 액션 코드 → 바이링구얼 키. */
export const LEDGER_ACTION_KEYS: Readonly<Record<string, string>> = {
  grant: defineBilingualText("membershipPolicy", "ledgerGrant", "지급", "Granted"),
  reserve: defineBilingualText("membershipPolicy", "ledgerReserve", "사용 예약", "Reserved"),
  capture: defineBilingualText("membershipPolicy", "ledgerCapture", "사용 확정", "Captured"),
  release: defineBilingualText("membershipPolicy", "ledgerRelease", "예약 해제", "Released"),
  refund: defineBilingualText("membershipPolicy", "ledgerRefund", "환불", "Refunded"),
  expire: defineBilingualText("membershipPolicy", "ledgerExpire", "만료", "Expired"),
  adjustment: defineBilingualText("membershipPolicy", "ledgerAdjustment", "조정", "Adjusted"),
  reversal: defineBilingualText("membershipPolicy", "ledgerReversal", "취소", "Reversed"),
};

export const creatorLevelLabels: Record<string, string> = {
  new: "New",
  verified: "Verified",
  active: "Active Creator",
  trusted: "Trusted Creator",
  professional: "Professional",
  partner: "Partner",
};

export type LoadStatus = "loading" | "ready" | "error";

export function formatBytes(bytes: number, number: Intl.NumberFormat): string {
  if (bytes >= 1_000_000_000) {
    return `${number.format(bytes / 1_000_000_000)} GB`;
  }
  return `${number.format(bytes / 1_000_000)} MB`;
}

export function formatLimit(
  value: number | boolean,
  t: (key: string) => string,
  number: Intl.NumberFormat,
  unit?: (count: number) => string,
): string {
  if (typeof value === "boolean") return value ? t(COPY.supported) : t(COPY.unsupported);
  return unit ? unit(Number(value)) : number.format(Number(value));
}

/** 2차 단순화에서 더한 탭·행동 문구. 기존 정책 문구(COPY)는 그대로 두고 같은 네임스페이스에 이어서 정의한다. */
export const TAB_COPY = {
  tabsLabel: defineBilingualText("membershipPolicy", "tabsLabel", "멤버십 정책 묶음", "Membership policy sections"),
  tabMine: defineBilingualText("membershipPolicy", "tabMine", "내 현황", "My status"),
  tabLimits: defineBilingualText("membershipPolicy", "tabLimits", "등급별 한도", "Limits by tier"),
  tabPoints: defineBilingualText("membershipPolicy", "tabPoints", "활동 포인트", "Activity points"),
  tabRules: defineBilingualText("membershipPolicy", "tabRules", "운영 원칙", "Operating rules"),
  heroPrimary: defineBilingualText("membershipPolicy", "heroPrimary", "요금제 비교 보기", "Compare plans"),
  tableCaption: defineBilingualText("membershipPolicy", "tableCaption", "멤버십 등급별 자원 한도 비교", "Resource limits compared by membership tier"),
  showMore: defineBilingualText("membershipPolicy", "showMore", "더 보기 · {count}개 남음", "Show more · {count} left"),
  policyNotes: defineBilingualText("membershipPolicy", "policyNotes", "크레딧·구매 정책 자세히", "Credit and purchase policy details"),
} as const;
