/**
 * 0원 초과과금 방어 원장 — 공급자별 무료 한도·경고·하드 차단 정책 정의.
 */

import type { BillingSafetyTier } from "./commercial-free-infra-catalog";

export const TURN_FREE_MONTHLY_GIB = 1000;
export const TURN_HARD_CUTOFF_GIB = 850;
export const TURN_SOFT_ALERT_THRESHOLDS_PERCENT = Object.freeze([50, 75, 85] as const);
export const TURN_TICKET_TTL_SECONDS = 300;
export const TURN_MAX_OPUS_KBPS = 32;
export const TURN_MAX_CRDT_DELTA_KBPS = 64;
export const CLOUDFLARE_STUN_URL = "stun:stun.cloudflare.com:3478";

export const ONPOD_TOTAL_CREDIT_POOL_KRW = 1_000_000;
export const ONPOD_MONTHLY_CREDIT_CAP_KRW = 150_000;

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

export const R2_PROVIDER_IDS: ReadonlySet<QuotaProviderId> = new Set<QuotaProviderId>([
  "cloudflare-r2-storage-gb",
  "cloudflare-r2-class-a-monthly",
  "cloudflare-r2-class-b-monthly",
]);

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

function freezePolicy(policy: ProviderQuotaPolicy): ProviderQuotaPolicy {
  return Object.freeze(policy);
}

export const ZERO_OVERAGE_PROVIDER_POLICIES: readonly ProviderQuotaPolicy[] = Object.freeze([
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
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
  freezePolicy({
    id: "onpod-monthly-credit-krw",
    labelKo: "Onpod GPU 버스트 크레딧 월 상한 (총 ₩1,000,000 풀)",
    billingSafetyTier: "credit-burst-only",
    unit: "KRW",
    freeLimit: ONPOD_MONTHLY_CREDIT_CAP_KRW,
    softWarnLimit: 120_000,
    hardBlockLimit: 142_500,
    resetWindow: "rolling-credit-pool",
    overageTrapNoteKo: "정기 운영비는 ₩0이며 보유 ₩1,000,000 크레딧은 3대 초고부하 GPU 배치 전용으로만 사용합니다.",
    fallbackActionKo: "월 ₩142,500(95%)에서 온디맨드 H100 버스트를 전면 차단하고 BYOK·로컬 WebGPU 모드로 안내합니다.",
  }),
]);
