import type { IntegrationCategory, IntegrationProviderStatus } from "./integration-platform-types";

export const INTEGRATION_CATEGORY_LABELS: Readonly<Record<IntegrationCategory, string>> = {
  storage: "저장소",
  "work-management": "업무 관리",
  communication: "커뮤니케이션",
  creation: "제작",
  publishing: "게시·배포",
  trust: "권리·신뢰",
  data: "데이터",
  commerce: "결제·수익화",
  developer: "개발자",
};

export const INTEGRATION_PROVIDER_STATUS_LABELS: Readonly<Record<IntegrationProviderStatus["status"], string>> = {
  ready: "사용 가능",
  manual: "직접 업로드",
  "configuration-required": "운영 설정 필요",
  "approval-required": "공급자 승인 필요",
};

export const INTEGRATION_PROVIDER_STATUS_LABELS_EN: Readonly<Record<IntegrationProviderStatus["status"], string>> = {
  ready: "Ready",
  manual: "Manual upload",
  "configuration-required": "Setup required",
  "approval-required": "Approval required",
};

export const INTEGRATION_CONNECTION_MODE_LABELS: Readonly<Record<string, string>> = {
  existing: "기존 연동 사용",
  oauth: "계정 로그인 연결",
  "api-key": "전용 API 키 연결",
  webhook: "자동 알림 수신",
  manual: "직접 업로드",
  protocol: "공개 표준 연결",
  api: "API 연결",
};

export const INTEGRATION_CAPABILITY_LABELS: Readonly<Record<string, string>> = {
  "files.read": "파일 읽기",
  "files.write": "파일 저장",
  "tasks.read": "작업 조회",
  "tasks.write": "작업 등록",
  "messages.write": "알림 전송",
  "calendar.write": "일정 등록",
  "meetings.write": "회의 생성",
  "design.read": "디자인 불러오기",
  "design.write": "디자인 내보내기",
  translate: "초벌 번역",
  "assets.search": "소재 검색",
  "assets.import": "소재 가져오기",
  "publish.write": "자동 게시",
  "publish.manual": "직접 업로드 패키지",
  "identity.read": "계정 확인",
  "membership.read": "멤버십 확인",
  "payments.write": "결제 처리",
  "payouts.write": "정산 지급",
  "merch.write": "굿즈 제작",
  "sign.write": "전자 서명",
  "provenance.verify": "출처 검증",
  "trends.read": "트렌드 조회",
  "api.expose": "외부 API 제공",
  "webhooks.read": "웹훅 수신",
  "webhooks.write": "웹훅 발송",
  "feeds.write": "구독 피드 생성",
};

export const INTEGRATION_EVENT_LABELS: Readonly<Record<string, { ko: string; en: string }>> = {
  "project.created": { ko: "새 프로젝트가 만들어질 때", en: "When a project is created" },
  "episode.created": { ko: "새 회차가 만들어질 때", en: "When an episode is created" },
  "episode.approved": { ko: "회차 검수가 승인될 때", en: "When an episode is approved" },
  "episode.published": { ko: "회차가 공개될 때", en: "When an episode is published" },
  "review.requested": { ko: "검수 요청이 등록될 때", en: "When a review is requested" },
  "review.completed": { ko: "검수가 완료될 때", en: "When a review is completed" },
  "task.assigned": { ko: "작업이 담당자에게 배정될 때", en: "When a task is assigned" },
  "task.overdue": { ko: "마감 기한이 지날 때", en: "When a task is overdue" },
  "asset.updated": { ko: "소재가 수정될 때", en: "When an asset is updated" },
  "localization.ready": { ko: "번역·현지화 준비가 끝날 때", en: "When localization is ready" },
  "publication.ready": { ko: "연재 배포 패키지가 준비될 때", en: "When publication package is ready" },
  "publication.published": { ko: "회차가 외부 채널에 발행될 때", en: "When publication is published" },
  "payment.completed": { ko: "결제가 완료될 때", en: "When a payment completes" },
  "license.expiring": { ko: "소재 사용권 만료가 다가올 때", en: "When a license is expiring" },
  "member.joined": { ko: "새 멤버가 합류할 때", en: "When a member joins" },
};

export const INTEGRATION_ACTION_LABELS: Readonly<Record<string, { ko: string; en: string }>> = {
  "calendar.create": { ko: "캘린더 일정 만들기", en: "Create calendar event" },
  "meeting.create": { ko: "검수 회의실 열기", en: "Create review meeting" },
  "file.upload": { ko: "저장소에 파일 올리기", en: "Upload file to storage" },
  "task.upsert": { ko: "업무 보드 카드 업데이트", en: "Update task card" },
  "message.send": { ko: "팀 알림 메시지 보내기", en: "Send team notification" },
  "translation.draft": { ko: "번역 초안 생성", en: "Generate translation draft" },
  "signature.request": { ko: "전자 서명 요청 보내기", en: "Send signature request" },
  "publication.package": { ko: "배포 패키지 묶기", en: "Bundle publication package" },
  "publication.publish": { ko: "외부 채널 발행하기", en: "Publish to channel" },
  "feed.generate": { ko: "구독 피드 갱신하기", en: "Update subscription feed" },
  "webhook.emit": { ko: "서명 웹훅 신호 보내기", en: "Emit signed webhook" },
  "membership.sync": { ko: "후원자 등급 동기화", en: "Sync supporter tier" },
  "payment.reconcile": { ko: "결제·정산 대조하기", en: "Reconcile payment" },
  "merch.create": { ko: "굿즈 상품 등록하기", en: "Create merch item" },
};

export function formatIntegrationCapability(capability: string): string {
  return INTEGRATION_CAPABILITY_LABELS[capability] ?? capability;
}

export function formatIntegrationConnectionMode(mode: string): string {
  return INTEGRATION_CONNECTION_MODE_LABELS[mode.toLowerCase()] ?? mode;
}

export function formatIntegrationEvent(trigger: string, ko: boolean): string {
  const entry = INTEGRATION_EVENT_LABELS[trigger];
  return entry ? (ko ? entry.ko : entry.en) : trigger;
}

export function formatIntegrationAction(actionType: string, ko: boolean): string {
  const entry = INTEGRATION_ACTION_LABELS[actionType];
  return entry ? (ko ? entry.ko : entry.en) : actionType;
}

export function formatProviderStatus(status: IntegrationProviderStatus["status"], ko: boolean): string {
  return ko ? INTEGRATION_PROVIDER_STATUS_LABELS[status] : INTEGRATION_PROVIDER_STATUS_LABELS_EN[status];
}
