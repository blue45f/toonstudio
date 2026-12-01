/**
 * 0원 초과과금 하드 차단 엔진.
 *
 * 1. Cloudflare Realtime TURN 1,000 GiB 무료 구간 중 850 GiB(85%) 5중 Fail-Closed 하드 방어기
 * 2. 카드 불필요 하드캡형(95%) vs 카드 연동형(85% 차단 게이트) 통합 멀티 프로바이더 과금 방어 원장
 */

import type { BillingSafetyTier } from "./commercial-free-infra-catalog";

export const TURN_FREE_MONTHLY_GIB = 1000;
export const TURN_HARD_CUTOFF_GIB = 850;
export const TURN_SOFT_ALERT_THRESHOLDS_PERCENT = Object.freeze([50, 75, 85] as const);
export const TURN_TICKET_TTL_SECONDS = 300;
export const TURN_MAX_OPUS_KBPS = 32;
export const CLOUDFLARE_STUN_URL = "stun:stun.cloudflare.com:3478";

export type TurnMediaProfile =
  | "opus-voice"
  | "crdt-delta"
  | "hd-screenshare"
  | "hd-video";

export interface TurnRelayTicketRequest {
  readonly authenticated: boolean;
  readonly stunDirectIceFailed: boolean;
  readonly mediaProfile: TurnMediaProfile;
  readonly requestedBitrateKbps?: number;
  readonly graphqlActualUsedGiB: number;
  readonly doReservedGiB: number;
  readonly projectedSessionGiB: number;
}

export interface TurnRelayDecision {
  readonly allowed: boolean;
  readonly statusCode: 200 | 401 | 403 | 429;
  readonly reasonCode:
    | "STUN_DIRECT_P2P_USED"
    | "TURN_TICKET_ISSUED"
    | "TURN_AUTH_REQUIRED"
    | "TURN_MEDIA_PROFILE_BLOCKED"
    | "TURN_BITRATE_EXCEEDED"
    | "TURN_FREE_QUOTA_EXHAUSTED";
  readonly iceServers: readonly string[];
  readonly ticketTtlSeconds: number;
  readonly effectiveUsedGiB: number;
  readonly utilizationPercent: number;
  readonly hardCutoffGiB: number;
  readonly overageChargeKrw: 0;
  readonly alertLevelPercent: 0 | 50 | 75 | 85;
  readonly triggerCredentialRevocation: boolean;
  readonly fallbackTransport: "stun-direct-p2p" | "stun-p2p-and-do-hibernation-crdt" | "turn-relay-scoped";
  readonly userNoticeKo: string;
}

function resolveTurnAlertLevel(utilizationPercent: number): 0 | 50 | 75 | 85 {
  if (utilizationPercent >= 85) return 85;
  if (utilizationPercent >= 75) return 75;
  if (utilizationPercent >= 50) return 50;
  return 0;
}

/** Cloudflare Realtime TURN 5중 Fail-Closed 하드 방어 판정기. */
export function evaluateTurnRelayGuard(request: TurnRelayTicketRequest): TurnRelayDecision {
  const actualGiB = Math.max(0, request.graphqlActualUsedGiB);
  const reservedGiB = Math.max(0, request.doReservedGiB);
  const projectedGiB = Math.max(0, request.projectedSessionGiB);
  const effectiveUsedGiB = Number((actualGiB + reservedGiB).toFixed(3));
  const projectedTotalGiB = Number((effectiveUsedGiB + projectedGiB).toFixed(3));
  const utilizationPercent = Number(
    ((effectiveUsedGiB / TURN_FREE_MONTHLY_GIB) * 100).toFixed(2),
  );
  const projectedPercent = Number(
    ((projectedTotalGiB / TURN_FREE_MONTHLY_GIB) * 100).toFixed(2),
  );
  const alertLevelPercent = resolveTurnAlertLevel(Math.max(utilizationPercent, projectedPercent));

  if (!request.stunDirectIceFailed) {
    return {
      allowed: true,
      statusCode: 200,
      reasonCode: "STUN_DIRECT_P2P_USED",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      effectiveUsedGiB,
      utilizationPercent,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent,
      triggerCredentialRevocation: false,
      fallbackTransport: "stun-direct-p2p",
      userNoticeKo: "Cloudflare STUN 직접 P2P 연결을 사용합니다. 무료 릴레이 쿼터를 소모하지 않습니다.",
    };
  }

  if (!request.authenticated) {
    return {
      allowed: false,
      statusCode: 401,
      reasonCode: "TURN_AUTH_REQUIRED",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      effectiveUsedGiB,
      utilizationPercent,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent,
      triggerCredentialRevocation: false,
      fallbackTransport: "stun-p2p-and-do-hibernation-crdt",
      userNoticeKo: "NAT 우회 TURN 릴레이 티켓은 로그인한 협업 참여자에게만 300초 단위로 발급됩니다.",
    };
  }

  if (request.mediaProfile === "hd-screenshare" || request.mediaProfile === "hd-video") {
    return {
      allowed: false,
      statusCode: 403,
      reasonCode: "TURN_MEDIA_PROFILE_BLOCKED",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      effectiveUsedGiB,
      utilizationPercent,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent,
      triggerCredentialRevocation: false,
      fallbackTransport: "stun-direct-p2p",
      userNoticeKo:
        "HD 화면 공유와 영상 스트림은 과금 방어를 위해 STUN 직접 P2P 연결에서만 지원합니다. TURN 릴레이는 Opus 음성(32kbps 이하)과 CRDT 동기화 전용입니다.",
    };
  }

  if (
    request.mediaProfile === "opus-voice"
    && request.requestedBitrateKbps !== undefined
    && request.requestedBitrateKbps > TURN_MAX_OPUS_KBPS
  ) {
    return {
      allowed: false,
      statusCode: 403,
      reasonCode: "TURN_BITRATE_EXCEEDED",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      effectiveUsedGiB,
      utilizationPercent,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent,
      triggerCredentialRevocation: false,
      fallbackTransport: "stun-p2p-and-do-hibernation-crdt",
      userNoticeKo:
        `TURN 음성 릴레이 비트레이트는 최대 ${TURN_MAX_OPUS_KBPS}kbps(Opus)로 제한됩니다. 오디오 품질 설정을 낮추거나 직접 P2P 연결을 사용해 주세요.`,
    };
  }

  if (projectedTotalGiB >= TURN_HARD_CUTOFF_GIB) {
    return {
      allowed: false,
      statusCode: 429,
      reasonCode: "TURN_FREE_QUOTA_EXHAUSTED",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      effectiveUsedGiB,
      utilizationPercent,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent: 85,
      triggerCredentialRevocation: true,
      fallbackTransport: "stun-p2p-and-do-hibernation-crdt",
      userNoticeKo:
        "이번 달 무료 TURN 릴레이 안전 한도(850 GiB / 1,000 GiB)에 도달해 추가 과금을 막기 위해 릴레이 발급을 자동 차단했습니다. STUN 직접 P2P와 Durable Objects CRDT 텍스트·캔버스 동기화는 중단 없이 계속 이용할 수 있습니다.",
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    reasonCode: "TURN_TICKET_ISSUED",
    iceServers: [CLOUDFLARE_STUN_URL, "turn:turn.cloudflare.com:3478?transport=udp"],
    ticketTtlSeconds: TURN_TICKET_TTL_SECONDS,
    effectiveUsedGiB: projectedTotalGiB,
    utilizationPercent: projectedPercent,
    hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
    overageChargeKrw: 0,
    alertLevelPercent,
    triggerCredentialRevocation: false,
    fallbackTransport: "turn-relay-scoped",
    userNoticeKo:
      "직접 P2P 연결이 막힌 방화벽 환경에서 300초 단기 TURN 릴레이(Opus 음성·CRDT 전용)를 연결했습니다.",
  };
}

export type QuotaProviderId =
  | "cloudflare-workers-daily"
  | "cloudflare-r2-storage-gb"
  | "cloudflare-r2-class-a-monthly"
  | "cloudflare-r2-class-b-monthly"
  | "cloudflare-d1-rows-read-daily"
  | "cloudflare-d1-rows-written-daily"
  | "cloudflare-realtime-turn-gib"
  | "tidb-starter-ru-monthly"
  | "turso-rows-read-monthly"
  | "backblaze-b2-storage-gb"
  | "tigris-storage-gb"
  | "storj-storage-gb"
  | "imagekit-bandwidth-gb-monthly"
  | "aws-lambda-requests-monthly"
  | "gcp-cloud-run-requests-monthly"
  | "azure-functions-requests-monthly"
  | "upstash-redis-commands-monthly"
  | "onpod-monthly-credit-krw";

export interface ProviderQuotaPolicy {
  readonly id: QuotaProviderId;
  readonly labelKo: string;
  readonly billingSafetyTier: BillingSafetyTier;
  readonly unit: string;
  readonly freeLimit: number;
  readonly softWarnLimit: number;
  readonly hardBlockLimit: number;
  readonly resetWindow: "daily" | "monthly" | "rolling-credit-pool";
  readonly overageTrapNoteKo: string;
  readonly fallbackActionKo: string;
}

export const ZERO_OVERAGE_PROVIDER_POLICIES: readonly ProviderQuotaPolicy[] = Object.freeze([
  Object.freeze({
    id: "cloudflare-workers-daily",
    labelKo: "Cloudflare Workers 일일 호출",
    billingSafetyTier: "hard-cap-free",
    unit: "requests",
    freeLimit: 100_000,
    softWarnLimit: 85_000,
    hardBlockLimit: 95_000,
    resetWindow: "daily",
    overageTrapNoteKo: "일반 페이지가 run_worker_first에 묶이면 100k 무료 한도가 빠르게 소진됩니다.",
    fallbackActionKo: "Static Assets 정적 스냅샷(/data/api-read-model) 및 클라이언트 캐시로 즉시 전환합니다.",
  }),
  Object.freeze({
    id: "cloudflare-r2-storage-gb",
    labelKo: "Cloudflare R2 Standard 저장 용량",
    billingSafetyTier: "card-guarded-free",
    unit: "GB",
    freeLimit: 10,
    softWarnLimit: 8.5,
    hardBlockLimit: 9.2,
    resetWindow: "monthly",
    overageTrapNoteKo: "10.01 GB는 11 GB로 올림 과금되며 Infrequent Access 클래스는 무료 구간에서 제외됩니다.",
    fallbackActionKo: "9.2 GB에서 신규 업로드를 차단하고 7일 Export·30일 Derived 수명주기 정리 및 B2/Storj로 이관합니다.",
  }),
  Object.freeze({
    id: "cloudflare-r2-class-a-monthly",
    labelKo: "Cloudflare R2 Class A 쓰기",
    billingSafetyTier: "card-guarded-free",
    unit: "ops",
    freeLimit: 1_000_000,
    softWarnLimit: 750_000,
    hardBlockLimit: 850_000,
    resetWindow: "monthly",
    overageTrapNoteKo: "작은 조각을 매 스트로크마다 PUT하면 카드 연동형 Class A 무료 한도를 초과할 수 있습니다.",
    fallbackActionKo: "브라우저 OPFS SQLite에 누적 저장하고 FastCDC 64KB 델타 배치 업로드를 유예합니다.",
  }),
  Object.freeze({
    id: "cloudflare-r2-class-b-monthly",
    labelKo: "Cloudflare R2 Class B 읽기",
    billingSafetyTier: "card-guarded-free",
    unit: "ops",
    freeLimit: 10_000_000,
    softWarnLimit: 7_500_000,
    hardBlockLimit: 8_500_000,
    resetWindow: "monthly",
    overageTrapNoteKo: "Worker에서 캐시 없이 직접 R2를 읽으면 Class B가 매 요청마다 차감됩니다.",
    fallbackActionKo: "R2 Custom Domain + Smart Tiered Cache와 브라우저 OPFS 로컬 캐시에서 우선 응답합니다.",
  }),
  Object.freeze({
    id: "cloudflare-d1-rows-read-daily",
    labelKo: "Cloudflare D1 일일 행 읽기",
    billingSafetyTier: "hard-cap-free",
    unit: "rows",
    freeLimit: 5_000_000,
    softWarnLimit: 4_250_000,
    hardBlockLimit: 4_750_000,
    resetWindow: "daily",
    overageTrapNoteKo: "인덱스 없는 풀스캔은 단발 쿼리로 일일 행 읽기 한도를 소진합니다.",
    fallbackActionKo: "Static Assets JSON 샤드와 TiDB/Turso 복제본으로 공개 읽기를 전환합니다.",
  }),
  Object.freeze({
    id: "cloudflare-d1-rows-written-daily",
    labelKo: "Cloudflare D1 일일 행 쓰기",
    billingSafetyTier: "hard-cap-free",
    unit: "rows",
    freeLimit: 100_000,
    softWarnLimit: 85_000,
    hardBlockLimit: 95_000,
    resetWindow: "daily",
    overageTrapNoteKo: "분석 로그를 단건 INSERT로 쓰면 일일 쓰기 한도에 금방 닿습니다.",
    fallbackActionKo: "배치 롤업 집계로 전환하고 초과 시 비필수 텔레메트리를 드롭합니다.",
  }),
  Object.freeze({
    id: "cloudflare-realtime-turn-gib",
    labelKo: "Cloudflare Realtime TURN 송신",
    billingSafetyTier: "card-guarded-free",
    unit: "GiB",
    freeLimit: TURN_FREE_MONTHLY_GIB,
    softWarnLimit: 750,
    hardBlockLimit: TURN_HARD_CUTOFF_GIB,
    resetWindow: "monthly",
    overageTrapNoteKo: "Cloudflare TURN은 기본 지출 상한이 없어 1,000 GiB 초과 시 $0.05/GB가 자동 과금됩니다.",
    fallbackActionKo: "850 GiB(85%)에서 TURN 티켓 발급을 차단하고 STUN P2P·DO Hibernation CRDT만 유지합니다.",
  }),
  Object.freeze({
    id: "tidb-starter-ru-monthly",
    labelKo: "TiDB Cloud Starter 월간 RU (인스턴스당)",
    billingSafetyTier: "hard-cap-free",
    unit: "RU",
    freeLimit: 250_000_000,
    softWarnLimit: 212_500_000,
    hardBlockLimit: 237_500_000,
    resetWindow: "monthly",
    overageTrapNoteKo: "복잡한 조인 풀스캔이 반복되면 월 2.5억 RU 무료 한도가 빠르게 소모됩니다.",
    fallbackActionKo: "다른 TiDB Starter 샤드(최대 5인스턴스) 또는 Static JSON 샤드로 즉시 라우팅합니다.",
  }),
  Object.freeze({
    id: "turso-rows-read-monthly",
    labelKo: "Turso libSQL 월간 행 읽기",
    billingSafetyTier: "hard-cap-free",
    unit: "rows",
    freeLimit: 500_000_000,
    softWarnLimit: 425_000_000,
    hardBlockLimit: 475_000_000,
    resetWindow: "monthly",
    overageTrapNoteKo: "캐시 미스 폭주 시 복제본 읽기 쿼터가 빠르게 소모됩니다.",
    fallbackActionKo: "정적 JSON 읽기 샤드와 Edge SWR 캐시로 즉시 전환합니다.",
  }),
  Object.freeze({
    id: "backblaze-b2-storage-gb",
    labelKo: "Backblaze B2 무료 스토리지 (카드 불필요)",
    billingSafetyTier: "hard-cap-free",
    unit: "GB",
    freeLimit: 10,
    softWarnLimit: 8.5,
    hardBlockLimit: 9.5,
    resetWindow: "monthly",
    overageTrapNoteKo: "10 GB 초과 저장을 막기 위해 9.5 GB에서 선제 차단합니다.",
    fallbackActionKo: "Storj 25 GB 무료 아카이브 링으로 콜드 백업을 전환합니다.",
  }),
  Object.freeze({
    id: "tigris-storage-gb",
    labelKo: "Tigris 객체 스토리지 (카드 연동형)",
    billingSafetyTier: "card-guarded-free",
    unit: "GB",
    freeLimit: 5,
    softWarnLimit: 3.75,
    hardBlockLimit: 4.25,
    resetWindow: "monthly",
    overageTrapNoteKo: "카드 연동형 5 GB 무료 초과 시 종량 과금되므로 85%(4.25 GB)에서 차단합니다.",
    fallbackActionKo: "Backblaze B2 및 Storj 하드캡 링으로 신규 저장을 우회합니다.",
  }),
  Object.freeze({
    id: "storj-storage-gb",
    labelKo: "Storj 무료 아카이브 (25 GB)",
    billingSafetyTier: "hard-cap-free",
    unit: "GB",
    freeLimit: 25,
    softWarnLimit: 21.25,
    hardBlockLimit: 23.75,
    resetWindow: "monthly",
    overageTrapNoteKo: "장기 백업 누적 시 25 GB 무료 한도에 도달할 수 있습니다.",
    fallbackActionKo: "오래된 중복 스냅샷을 FastCDC 가비지 컬렉션으로 회수합니다.",
  }),
  Object.freeze({
    id: "imagekit-bandwidth-gb-monthly",
    labelKo: "ImageKit Forever Free 월간 대역폭",
    billingSafetyTier: "hard-cap-free",
    unit: "GB",
    freeLimit: 20,
    softWarnLimit: 17,
    hardBlockLimit: 19,
    resetWindow: "monthly",
    overageTrapNoteKo: "월 20 GB 하드스톱 도달 전 19 GB에서 선제 전환해 이미지 깨짐을 막습니다.",
    fallbackActionKo: "Cloudflare R2 Custom Domain 및 Static Assets 원본 이미지 경로로 무중단 폴백합니다.",
  }),
  Object.freeze({
    id: "aws-lambda-requests-monthly",
    labelKo: "AWS Lambda Always Free (서울·카드 연동형)",
    billingSafetyTier: "card-guarded-free",
    unit: "requests",
    freeLimit: 1_000_000,
    softWarnLimit: 750_000,
    hardBlockLimit: 850_000,
    resetWindow: "monthly",
    overageTrapNoteKo: "카드 연동형 Always Free는 100만 건 초과 시 자동 청구되므로 85%(85만 건) 하드컷을 강제합니다.",
    fallbackActionKo: "Deno Deploy Free(하드캡) 또는 Cloudflare Workers 캐시 응답으로 우회합니다.",
  }),
  Object.freeze({
    id: "gcp-cloud-run-requests-monthly",
    labelKo: "GCP Cloud Run Always Free (카드 연동형)",
    billingSafetyTier: "card-guarded-free",
    unit: "requests",
    freeLimit: 2_000_000,
    softWarnLimit: 1_500_000,
    hardBlockLimit: 1_700_000,
    resetWindow: "monthly",
    overageTrapNoteKo: "카드 연동형 Always Free는 200만 건·무료 송신 초과 시 청구되므로 85%(170만 건) 하드컷을 강제합니다.",
    fallbackActionKo: "Koyeb Eco Free(하드캡) 또는 정적 샤드 서빙으로 우회합니다.",
  }),
  Object.freeze({
    id: "azure-functions-requests-monthly",
    labelKo: "Azure Functions Always Free (카드 연동형)",
    billingSafetyTier: "card-guarded-free",
    unit: "requests",
    freeLimit: 1_000_000,
    softWarnLimit: 750_000,
    hardBlockLimit: 850_000,
    resetWindow: "monthly",
    overageTrapNoteKo: "카드 연동형 Always Free는 100만 건 초과 시 자동 청구되므로 85%(85만 건) 하드컷을 강제합니다.",
    fallbackActionKo: "Deno Deploy Free 또는 Koyeb Eco Free 하드캡 레인으로 우회합니다.",
  }),
  Object.freeze({
    id: "upstash-redis-commands-monthly",
    labelKo: "Upstash Redis 월간 명령",
    billingSafetyTier: "hard-cap-free",
    unit: "commands",
    freeLimit: 500_000,
    softWarnLimit: 425_000,
    hardBlockLimit: 475_000,
    resetWindow: "monthly",
    overageTrapNoteKo: "폴링 기반 실시간 조회는 Redis 명령 쿼터를 급격히 소모합니다.",
    fallbackActionKo: "Worker 인메모리 캐시 및 DO Hibernation 로컬 상태로 강등합니다.",
  }),
  Object.freeze({
    id: "onpod-monthly-credit-krw",
    labelKo: "Onpod GPU 버스트 크레딧 월 상한 (총 ₩1,000,000 풀)",
    billingSafetyTier: "credit-burst-only",
    unit: "KRW",
    freeLimit: 150_000,
    softWarnLimit: 120_000,
    hardBlockLimit: 142_500,
    resetWindow: "rolling-credit-pool",
    overageTrapNoteKo: "정기 운영비는 ₩0이며 보유 ₩1,000,000 크레딧은 3대 초고부하 GPU 배치 전용으로만 사용합니다.",
    fallbackActionKo: "월 ₩142,500(95%)에서 온디맨드 H100 버스트를 전면 차단하고 BYOK·로컬 WebGPU 모드로 안내합니다.",
  }),
]);

export const ONPOD_TOTAL_CREDIT_POOL_KRW = 1_000_000;
export const ONPOD_MONTHLY_CREDIT_CAP_KRW = 150_000;

export interface ProviderQuotaUsageSample {
  readonly providerId: QuotaProviderId;
  readonly currentUsed: number;
  readonly requestedDelta?: number;
  readonly storageClass?: "standard" | "infrequent-access";
}

export interface ProviderQuotaGuardDecision {
  readonly providerId: QuotaProviderId;
  readonly labelKo: string;
  readonly billingSafetyTier: BillingSafetyTier;
  readonly decision: "allow" | "degrade-warn" | "hard-block";
  readonly currentUsed: number;
  readonly projectedUsed: number;
  readonly freeLimit: number;
  readonly hardBlockLimit: number;
  readonly utilizationPercent: number;
  readonly overageChargeKrw: 0;
  readonly reasonKo: string;
  readonly fallbackActionKo: string;
}

export function getProviderQuotaPolicy(providerId: QuotaProviderId): ProviderQuotaPolicy {
  const policy = ZERO_OVERAGE_PROVIDER_POLICIES.find((entry) => entry.id === providerId);
  if (!policy) {
    throw new Error(`알 수 없는 쿼터 정책 공급자입니다: ${providerId}`);
  }
  return policy;
}

export function evaluateProviderQuotaGuard(
  sample: ProviderQuotaUsageSample,
): ProviderQuotaGuardDecision {
  const policy = getProviderQuotaPolicy(sample.providerId);
  const currentUsed = Math.max(0, sample.currentUsed);
  const delta = Math.max(0, sample.requestedDelta ?? 0);
  const projectedUsed = Number((currentUsed + delta).toFixed(4));
  const utilizationPercent = Number(((projectedUsed / policy.freeLimit) * 100).toFixed(2));

  if (
    sample.providerId === "cloudflare-r2-storage-gb"
    && sample.storageClass === "infrequent-access"
  ) {
    return {
      providerId: policy.id,
      labelKo: policy.labelKo,
      billingSafetyTier: policy.billingSafetyTier,
      decision: "hard-block",
      currentUsed,
      projectedUsed,
      freeLimit: policy.freeLimit,
      hardBlockLimit: policy.hardBlockLimit,
      utilizationPercent,
      overageChargeKrw: 0,
      reasonKo:
        "Cloudflare R2 Infrequent Access 스토리지 클래스는 무료 구간에서 제외되어 즉시 과금이 발생하므로 차단했습니다. Standard 클래스만 허용합니다.",
      fallbackActionKo: policy.fallbackActionKo,
    };
  }

  if (projectedUsed >= policy.hardBlockLimit) {
    return {
      providerId: policy.id,
      labelKo: policy.labelKo,
      billingSafetyTier: policy.billingSafetyTier,
      decision: "hard-block",
      currentUsed,
      projectedUsed,
      freeLimit: policy.freeLimit,
      hardBlockLimit: policy.hardBlockLimit,
      utilizationPercent,
      overageChargeKrw: 0,
      reasonKo: `${policy.labelKo} 사용량이 안전 상한(${policy.hardBlockLimit.toLocaleString("en-US")} ${policy.unit} / 무료 ${policy.freeLimit.toLocaleString("en-US")} ${policy.unit})에 도달해 추가 과금을 막기 위해 자동 차단했습니다.`,
      fallbackActionKo: policy.fallbackActionKo,
    };
  }

  if (projectedUsed >= policy.softWarnLimit) {
    return {
      providerId: policy.id,
      labelKo: policy.labelKo,
      billingSafetyTier: policy.billingSafetyTier,
      decision: "degrade-warn",
      currentUsed,
      projectedUsed,
      freeLimit: policy.freeLimit,
      hardBlockLimit: policy.hardBlockLimit,
      utilizationPercent,
      overageChargeKrw: 0,
      reasonKo: `${policy.labelKo} 사용량이 경고 기준(${utilizationPercent}%)에 도달했습니다. 캐시 우선·압축 강등 모드로 전환합니다.`,
      fallbackActionKo: policy.fallbackActionKo,
    };
  }

  return {
    providerId: policy.id,
    labelKo: policy.labelKo,
    billingSafetyTier: policy.billingSafetyTier,
    decision: "allow",
    currentUsed,
    projectedUsed,
    freeLimit: policy.freeLimit,
    hardBlockLimit: policy.hardBlockLimit,
    utilizationPercent,
    overageChargeKrw: 0,
    reasonKo: `${policy.labelKo} 무료 안전 범위(${utilizationPercent}%) 안에서 정상 처리합니다.`,
    fallbackActionKo: policy.fallbackActionKo,
  };
}

export interface ZeroOverageLedgerSummary {
  readonly decisions: readonly ProviderQuotaGuardDecision[];
  readonly blockedCount: number;
  readonly warnedCount: number;
  readonly guaranteedOverageKrw: 0;
  readonly highestUtilizationPercent: number;
}

export function evaluateZeroOverageLedger(
  samples: readonly ProviderQuotaUsageSample[],
): ZeroOverageLedgerSummary {
  const decisions = samples.map((sample) => evaluateProviderQuotaGuard(sample));
  const blockedCount = decisions.filter((item) => item.decision === "hard-block").length;
  const warnedCount = decisions.filter((item) => item.decision === "degrade-warn").length;
  const highestUtilizationPercent = decisions.reduce(
    (max, item) => Math.max(max, item.utilizationPercent),
    0,
  );

  return {
    decisions,
    blockedCount,
    warnedCount,
    guaranteedOverageKrw: 0,
    highestUtilizationPercent,
  };
}
