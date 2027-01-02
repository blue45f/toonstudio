import { z } from "zod";

import { databaseRuntimeRoleModeStartupFinding } from "./database-role-mode";
import { edgeOriginAuthStartupFinding } from "./edge-origin-auth";

/**
 * 백엔드 env 검증(NON-FATAL).
 *
 * boot 시 process.env 를 Zod 스키마로 safeParse 한다. 실패해도 절대 throw/exit 하지 않고
 * 경고만 남긴다 — 라이브 부팅을 깨지 않기 위함이다. 기존 process.env 읽기(apps/api/src/platform/database, session 등)는
 * 각자 폴백을 가지므로 그대로 두고, 여기서는 검증과 경고만 ADD 한다.
 *
 * production 에서 알려진 안전하지 않은 기본값(개발용 폴백 시크릿)을 발견하면 큰 경고를 출력한다.
 */

const boundedPositiveInteger = (
  key: string,
  minimum: number,
  maximum: number
) =>
  z
    .string()
    .regex(/^[1-9]\d*$/u, `${key} must be a positive integer`)
    .refine((value) => {
      const parsed = Number(value);
      return (
        Number.isSafeInteger(parsed) &&
        parsed >= minimum &&
        parsed <= maximum
      );
    }, `${key} must be between ${minimum} and ${maximum}`);

const boundedNonNegativeInteger = (
  key: string,
  minimum: number,
  maximum: number
) =>
  z
    .string()
    .regex(/^(?:0|[1-9]\d*)$/u, `${key} must be a non-negative integer`)
    .refine((value) => {
      const parsed = Number(value);
      return (
        Number.isSafeInteger(parsed) &&
        parsed >= minimum &&
        parsed <= maximum
      );
    }, `${key} must be between ${minimum} and ${maximum}`);

const boundedPath = (key: string) =>
  z
    .string()
    .min(1)
    .max(4_096)
    .refine((value) => value === value.trim(), `${key} cannot have surrounding whitespace`)
    .refine((value) => !value.includes("\0"), `${key} cannot contain NUL`);

const privateBucketName = z
  .string()
  .min(3)
  .max(63)
  .regex(/^[a-z0-9](?:[a-z0-9_-]{1,61}[a-z0-9])$/u);

// 모든 키가 선택(optional) — 폴백을 가진 값이 많고, 검증 실패가 부팅을 막아선 안 된다.
const envSchema = z.object({
  APITALLY_WRITE_TOKEN: z.string().optional(),
  APITALLY_DISABLED: z.string().optional(),
  NODE_ENV: z.enum(["development", "test", "production"]).optional(),
  API_RUNTIME_ROLE: z
    .enum(["full", "studio-live", "capability-worker"])
    .optional(),
  BACKEND_CAPABILITY_WORKER_ENABLED: z.enum(["true", "false"]).optional(),
  BACKEND_THUMBNAIL_WORKER_MAXIMUM_SOURCE_BYTES: boundedPositiveInteger(
    "BACKEND_THUMBNAIL_WORKER_MAXIMUM_SOURCE_BYTES",
    1_024,
    67_108_864,
  ).optional(),
  BACKEND_THUMBNAIL_WORKER_MAXIMUM_SOURCE_PIXELS: boundedPositiveInteger(
    "BACKEND_THUMBNAIL_WORKER_MAXIMUM_SOURCE_PIXELS",
    1,
    268_435_456,
  ).optional(),
  BACKEND_THUMBNAIL_WORKER_MAXIMUM_OUTPUT_PIXELS: boundedPositiveInteger(
    "BACKEND_THUMBNAIL_WORKER_MAXIMUM_OUTPUT_PIXELS",
    1,
    67_108_864,
  ).optional(),
  BACKEND_THUMBNAIL_WORKER_MAXIMUM_OUTPUT_BYTES: boundedPositiveInteger(
    "BACKEND_THUMBNAIL_WORKER_MAXIMUM_OUTPUT_BYTES",
    1_024,
    67_108_864,
  ).optional(),
  BACKEND_THUMBNAIL_WORKER_SIGNED_URL_TTL_SECONDS: boundedPositiveInteger(
    "BACKEND_THUMBNAIL_WORKER_SIGNED_URL_TTL_SECONDS",
    30,
    300,
  ).optional(),
  CI: z.enum(["true", "false", "1", "0"]).optional(),
  TZ: z.preprocess(
    (value) =>
      // 일부 호스트 런타임이 POSIX 형식의 `:UTC`를 주입한다. 선행 콜론을
      // 벗긴 뒤 검증해 콜드스타트마다 거짓 경고가 찍히지 않게 한다.
      typeof value === "string" ? value.replace(/^:/u, "") : value,
    z
      .string()
      .min(1)
      .max(128)
      .regex(/^(?:UTC|[A-Za-z_+-]+\/[A-Za-z0-9_+:-]+)$/u)
      .optional(),
  ),
  // 포트 류: 숫자 문자열만 경고 대상(빈 값/미설정은 폴백 허용).
  PORT: z.string().regex(/^\d+$/, "PORT must be numeric").optional(),
  NEST_API_HOST: z.string().min(1).max(253).optional(),
  NEST_API_PORT: z.string().regex(/^\d+$/, "NEST_API_PORT must be numeric").optional(),
  API_LOCAL_ENV_FILE_ENABLED: z.enum(["true", "false"]).optional(),
  // 허용할 브라우저 Origin(쉼표 구분, 선택).
  API_CORS_ALLOWED_ORIGINS: z.string().optional(),
  CLOUDFLARE_EDGE_ORIGIN_SECRET: z.string().min(32).optional(),
  // 인증/요청 경계: production은 topology를 명시하고, development/test만 Upstash 유무에
  // 따라 자동 선택합니다. 신뢰 프록시는 항상 별도로 명시해야 합니다.
  AUTH_RATE_LIMIT_MODE: z
    .enum(["distributed", "single-instance-local"])
    .optional(),
  AUTH_DISTRIBUTED_RATE_LIMIT_ENABLED: z.enum(["true", "false"]).optional(),
  AUTH_TRUSTED_PROXY_ENABLED: z.enum(["true", "false"]).optional(),
  // 에지 게이트웨이가 전용 헤더(x-toonstudio-client-ip)에 실은 접속자 IP 를 신뢰한다. 요청이 에지 출처 인증
  // 비밀(CLOUDFLARE_EDGE_ORIGIN_SECRET)을 증명할 때만 인정하며, 켜려면 그 비밀이 반드시 있어야 한다.
  AUTH_EDGE_CLIENT_IP_ENABLED: z.enum(["true", "false"]).optional(),
  AUTH_TRUSTED_PROXY_IPS: z.string().min(1).optional(),
  AUTH_TRUSTED_CLIENT_IP_HEADER: z
    .enum([
      "x-forwarded-for",
      "x-real-ip",
      "cf-connecting-ip",
    ])
    .optional(),
  AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS: boundedPositiveInteger(
    "AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS",
    1,
    32,
  ).optional(),
  // 정본 웹/OG/OAuth 도메인. CANONICAL_HOST는 scheme 없는 hostname만 사용한다.
  CANONICAL_HOST: z
    .string()
    .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/iu)
    .optional(),
  OAUTH_REDIRECT_BASE_URL: z.url().optional(),
  WEB_APP_BASE_URL: z.url().optional(),
  // 계정·권한·작품 저장의 트랜잭션 원장. 독립 분석 저장소와 별도로 사용한다.
  DATABASE_URL: z.string().min(1).optional(),
  // 런타임 DB 역할 구조. 기본 separated(마이그레이터와 런타임 역할 분리). 별도 로그인 역할을 만들 수 없는 관리형 DB(예: onpod
  // dev 티어)만 single-owner 로 명시한다. 이 값이면 마켓플레이스 ACL 준비성 6개 검사를 건너뛴다(config/database-role-mode.ts).
  DATABASE_RUNTIME_ROLE_MODE: z.enum(["separated", "single-owner"]).optional(),
  TRAFFIC_ANALYTICS_STORE: z.enum(["postgres", "d1"]).optional(),
  TRAFFIC_ANALYTICS_D1_RPC_URL: z.url().optional(),
  TRAFFIC_ANALYTICS_D1_RPC_TOKEN: z.string().min(32).max(4_096).optional(),
  TRAFFIC_ANALYTICS_D1_TIMEOUT_MS: boundedPositiveInteger(
    "TRAFFIC_ANALYTICS_D1_TIMEOUT_MS", 100, 30_000,
  ).optional(),
  // 후보 공급자 배치 계획만 계산한다. 실제 데이터 repository 활성화 설정과 구분한다.
  FEDERATED_DATA_PLANE_ENABLED: z.enum(["true", "false"]).optional(),
  FEDERATED_DATA_PLANE_QUOTA_SNAPSHOTS_JSON: z.string().min(2).max(262_144).optional(),
  WEBDEX_PG_POOL_MAX: boundedPositiveInteger(
    "WEBDEX_PG_POOL_MAX",
    1,
    50
  ).optional(),
  WEBDEX_PG_IDLE_MS: boundedPositiveInteger(
    "WEBDEX_PG_IDLE_MS",
    1_000,
    600_000
  ).optional(),
  // 통합 테스트 전용 direct PostgreSQL URL. 운영 경로에서 소비되지는 않지만,
  // 진단 메시지와 production unsafe-default 감사에서는 비밀값으로 취급한다.
  STUDIO_LIVE_POSTGRES_INTEGRATION_URL: z.string().min(1).optional(),
  STUDIO_TEAM_COMMENT_POSTGRES_INTEGRATION_URL: z.string().min(1).optional(),
  // 배포 시 번들된 정적 카탈로그 파일 경로. 런타임 수집·쓰기 기능은 없다.
  WEBDEX_CATALOG_FILE: boundedPath("WEBDEX_CATALOG_FILE").optional(),
  WEBDEX_CATALOG_GZ: boundedPath("WEBDEX_CATALOG_GZ").optional(),
  CATALOG_LOAD_MODE: z.enum(["eager", "lazy"]).optional(),
  CATALOG_EAGER_INIT: z.enum(["true", "false"]).optional(),
  COVER_IMAGE_POLICY: z.enum(["proxy", "off"]).optional(),
  // 서버 표지 픽셀 변환(image-js, 메인 스레드 동기 실행). 미설정=끔 — 0.1 CPU 무료 플랜에서
  // 표지 한 장이 이벤트 루프를 약 8초 막아 헬스체크가 끊긴 2026-10-16 사고 때문이다.
  // 정책(`coverServerTranscodeEnabled`)이 공백·대소문자를 무시하므로 스키마도 같은 규칙으로 읽는다 — 아니면 "ON" 이 경고만
  // 남기고 켜져 버린다. 빈 값은 미설정과 같다(끔).
  COVER_SERVER_TRANSCODE: z.preprocess(
    (value) => {
      if (typeof value !== "string") return value;
      const normalized = value.trim().toLowerCase();
      return normalized === "" ? undefined : normalized;
    },
    z.enum(["on", "off"]).optional(),
  ),
  // 서버 표지 바이트 최적화(폭 변환 대상이 아닌 표지의 재인코딩 축소). 미설정=끔 —
  // 폭 변환과 같은 CPU 비용(메인 스레드 동기 디코드)이라 별도 opt-in으로 분리했다.
  // 정책(`coverTranscodeByteOptimizeEnabled`)과 같은 규칙(공백·대소문자 무시, 빈 값=미설정)으로 읽는다.
  COVER_SERVER_TRANSCODE_OPTIMIZE: z.preprocess(
    (value) => {
      if (typeof value !== "string") return value;
      const normalized = value.trim().toLowerCase();
      return normalized === "" ? undefined : normalized;
    },
    z.enum(["on", "off"]).optional(),
  ),
  // 장기 실행 Nest API의 Socket.IO 다중 인스턴스 adapter. postgres 모드는 LISTEN 가능한
  // direct PostgreSQL URL과 listener + publisher를 위한 최소 2개 연결을 사용한다.
  STUDIO_LIVE_CLUSTER_ADAPTER: z.enum(["memory", "postgres"]).optional(),
  STUDIO_LIVE_POSTGRES_URL: z.string().min(1).optional(),
  STUDIO_LIVE_POSTGRES_POOL_MAX: z
    .string()
    .regex(/^(?:[2-9]|10)$/u, "STUDIO_LIVE_POSTGRES_POOL_MAX must be between 2 and 10")
    .optional(),
  STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED: z.enum(["true", "false"]).optional(),
  // 기능별 실시간 data plane 입장권. 활성화는 명시적이며, 실제 bootstrap factory가
  // 전체 필수값과 TTL 상호 관계를 다시 fail-closed로 검증한다.
  STUDIO_REALTIME_TICKET_ENABLED: z.enum(["true", "false"]).optional(),
  STUDIO_REALTIME_CLOUDFLARE_PROVIDER_ID: z
    .string()
    .min(1)
    .max(160)
    .refine((value) => value === value.trim())
    .optional(),
  STUDIO_REALTIME_CLOUDFLARE_TICKET_ISSUER: z
    .string()
    .min(1)
    .max(160)
    .refine((value) => value === value.trim())
    .optional(),
  STUDIO_REALTIME_CLOUDFLARE_TICKET_AUDIENCE: z
    .string()
    .min(1)
    .max(160)
    .refine((value) => value === value.trim())
    .optional(),
  STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET: z
    .string()
    .min(32)
    .max(4_096)
    .refine((value) => value === value.trim())
    .optional(),
  STUDIO_REALTIME_CLOUDFLARE_TICKET_TTL_SECONDS: z
    .string()
    .regex(/^[1-9]\d*$/u)
    .refine((value) => Number(value) <= 120)
    .optional(),
  STUDIO_REALTIME_CLOUDFLARE_SESSION_TTL_SECONDS: z
    .string()
    .regex(/^[1-9]\d*$/u)
    .refine((value) => Number(value) <= 300)
    .optional(),
  // 인증/ACL 폐기를 realtime edge에 즉시 전달하는 별도 HMAC control plane.
  // 실제 module factory가 exact path, secret 분리, 부분 설정을 fail-closed 검증한다.
  STUDIO_REALTIME_REVOCATION_ENABLED: z.enum(["true", "false"]).optional(),
  STUDIO_REALTIME_CLOUDFLARE_CONTROL_URL: z
    .url({ protocol: /^https$/u })
    .max(2_048)
    .optional(),
  STUDIO_REALTIME_CLOUDFLARE_CONTROL_SECRET: z
    .string()
    .min(32)
    .max(4_096)
    .refine((value) => value === value.trim())
    .optional(),
  STUDIO_REALTIME_CLOUDFLARE_CONTROL_TIMEOUT_MS: boundedPositiveInteger(
    "STUDIO_REALTIME_CLOUDFLARE_CONTROL_TIMEOUT_MS",
    500,
    10_000,
  ).optional(),
  // 원본·파생물·내보내기를 목적별 private bucket으로 분리한 정본 저장소.
  // 실제 모듈 factory는 활성화 시 필수값·서로 다른 bucket 조건을 fail-closed로 재검증한다.
  SUPABASE_OBJECT_STORAGE_ENABLED: z.enum(["true", "false"]).optional(),
  SUPABASE_OBJECT_STORAGE_URL: z
    .url({ protocol: /^https$/u })
    .optional(),
  SUPABASE_OBJECT_STORAGE_SERVICE_ROLE_KEY: z
    .string()
    .min(32)
    .max(16_384)
    .optional(),
  SUPABASE_OBJECT_STORAGE_SOURCE_BUCKET: privateBucketName.optional(),
  SUPABASE_OBJECT_STORAGE_DERIVED_BUCKET: privateBucketName.optional(),
  SUPABASE_OBJECT_STORAGE_EXPORT_BUCKET: privateBucketName.optional(),
  SUPABASE_OBJECT_STORAGE_TIMEOUT_MS: boundedPositiveInteger(
    "SUPABASE_OBJECT_STORAGE_TIMEOUT_MS",
    100,
    120_000
  ).optional(),
  SUPABASE_OBJECT_STORAGE_MAXIMUM_ASSET_BYTES: boundedPositiveInteger(
    "SUPABASE_OBJECT_STORAGE_MAXIMUM_ASSET_BYTES",
    1,
    5 * 1_024 * 1_024 * 1_024
  ).optional(),
  SUPABASE_OBJECT_STORAGE_MAXIMUM_CONTROL_METADATA_BYTES:
    boundedPositiveInteger(
      "SUPABASE_OBJECT_STORAGE_MAXIMUM_CONTROL_METADATA_BYTES",
      512,
      16 * 1_024
    ).optional(),
  SUPABASE_OBJECT_STORAGE_MAXIMUM_RESPONSE_BYTES:
    boundedPositiveInteger(
      "SUPABASE_OBJECT_STORAGE_MAXIMUM_RESPONSE_BYTES",
      1_024,
      256 * 1_024
    ).optional(),
  // Upstash는 공급자 lease·중복 방지 영수증·회로 차단기·비용 예약·인증 rate-limit만 담당한다.
  // 비활성 상태에서는 단일 프로세스 조정 경계를 유지하고, 잘못된 명시 설정은 factory에서 거부한다.
  UPSTASH_COORDINATION_ENABLED: z.enum(["true", "false"]).optional(),
  UPSTASH_COORDINATION_REST_URL: z
    .url({ protocol: /^https$/u })
    .optional(),
  UPSTASH_COORDINATION_REST_TOKEN: z
    .string()
    .min(16)
    .max(4_096)
    .optional(),
  UPSTASH_COORDINATION_KEY_HASH_SECRET: z
    .string()
    .min(32)
    .max(4_096)
    .optional(),
  UPSTASH_COORDINATION_NAMESPACE: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u)
    .optional(),
  UPSTASH_COORDINATION_TIMEOUT_MS: boundedPositiveInteger(
    "UPSTASH_COORDINATION_TIMEOUT_MS",
    100,
    30_000
  ).optional(),
  UPSTASH_COORDINATION_MAX_REQUEST_BYTES: boundedPositiveInteger(
    "UPSTASH_COORDINATION_MAX_REQUEST_BYTES",
    1_024,
    128 * 1_024
  ).optional(),
  UPSTASH_COORDINATION_MAX_RESPONSE_BYTES: boundedPositiveInteger(
    "UPSTASH_COORDINATION_MAX_RESPONSE_BYTES",
    1_024,
    256 * 1_024
  ).optional(),
  // The QStash REST API origin/publish credentials are distinct from the ToonStudio provider
  // facade BASE_URL/admission token. The provider module enforces the official API-host boundary.
  BACKEND_UPSTASH_QSTASH_API_BASE_URL: z
    .url({ protocol: /^https$/u })
    .optional(),
  BACKEND_UPSTASH_QSTASH_PUBLISH_TOKEN: z
    .string()
    .min(16)
    .max(4_096)
    .optional(),
  BACKEND_UPSTASH_QSTASH_URL_GROUP: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u)
    .optional(),
  BACKEND_UPSTASH_QSTASH_TIMEOUT_MS: boundedPositiveInteger(
    "BACKEND_UPSTASH_QSTASH_TIMEOUT_MS",
    100,
    30_000
  ).optional(),
  BACKEND_UPSTASH_QSTASH_DELIVERY_TIMEOUT_SECONDS: boundedPositiveInteger(
    "BACKEND_UPSTASH_QSTASH_DELIVERY_TIMEOUT_SECONDS",
    1,
    120
  ).optional(),
  BACKEND_UPSTASH_QSTASH_RETRIES: boundedNonNegativeInteger(
    "BACKEND_UPSTASH_QSTASH_RETRIES",
    0,
    10
  ).optional(),
  BACKEND_UPSTASH_QSTASH_MAXIMUM_REQUEST_BYTES: boundedPositiveInteger(
    "BACKEND_UPSTASH_QSTASH_MAXIMUM_REQUEST_BYTES",
    1_024,
    1_024 * 1_024
  ).optional(),
  BACKEND_UPSTASH_QSTASH_MAXIMUM_RESPONSE_BYTES: boundedPositiveInteger(
    "BACKEND_UPSTASH_QSTASH_MAXIMUM_RESPONSE_BYTES",
    1_024,
    256 * 1_024
  ).optional(),
  STUDIO_LIVE_VOICE_ENABLED: z.enum(["true", "false"]).optional(),
  // TURN은 비용 발생 리스크로 사용하지 않는다(2026-10-11 결정). 음성·화면 ICE
  // 정책은 STUN 전용이며, 과거 STUDIO_VOICE_TURN_* 변수는 더 이상 선언하지
  // 않는다(배포 환경에 남아 있어도 스키마가 버리고 서비스가 읽지 않는다).
  STUDIO_VOICE_STUN_URLS: z.string().optional(),
  // 세션/OAuth state HMAC 비밀. 운영에서는 실제 소비 경계와 validateEnv가
  // 공백 없는 32 UTF-8 바이트 이상을 fail-closed로 강제한다.
  AUTH_SESSION_SECRET: z.string().min(1).optional(),
  AUTH_STATE_SECRET: z.string().min(1).optional(),
  STUDIO_RASTER_ASSET_ADMISSION: z
    .literal("verified-renderer-handoff-v1")
    .optional(),
  STUDIO_WORK_ASSET_ADMISSION: z
    .literal("enable-immutable-readonly-work-assets-v1")
    .optional(),
  // 관리자 화이트리스트(콤마 구분 이메일).
  ADMIN_EMAILS: z.string().optional(),
  // 창작 스튜디오 LLM 키(선택 — 미설정 시 해당 기능만 비활성).
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_MODEL: z.enum(["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1-nano", "gpt-4o"]).optional(),
  OPENAI_ORG_ID: z.string().regex(/^org-[A-Za-z0-9_-]{4,80}$/u, "OPENAI_ORG_ID must match org-*").optional(),
  OPENAI_PROJECT_ID: z.string().regex(/^proj_[A-Za-z0-9_-]{4,80}$/u, "OPENAI_PROJECT_ID must match proj_*").optional(),
  STUDIO_OPENAI_TIMEOUT_MS: boundedPositiveInteger("STUDIO_OPENAI_TIMEOUT_MS", 5_000, 60_000).optional(),
  STUDIO_OPENAI_HOURLY_REQUEST_LIMIT: boundedPositiveInteger("STUDIO_OPENAI_HOURLY_REQUEST_LIMIT", 1, 500).optional(),
  STUDIO_OPENAI_DAILY_REQUEST_LIMIT: boundedPositiveInteger("STUDIO_OPENAI_DAILY_REQUEST_LIMIT", 1, 2_000).optional(),
  STUDIO_OPENAI_GLOBAL_DAILY_REQUEST_LIMIT: boundedPositiveInteger("STUDIO_OPENAI_GLOBAL_DAILY_REQUEST_LIMIT", 1, 20_000).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  CREATOR_INTELLIGENCE_VOICE_ENABLED: z.enum(["true", "false"]).optional(),
  GEMINI_TTS_API_KEY: z.string().min(1).optional(),
  GEMINI_TTS_MODEL: z
    .enum(["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"])
    .optional(),
  DEEPGRAM_API_KEY: z.string().min(1).optional(),
  DEEPGRAM_TTS_MODEL: z
    .string()
    .regex(/^aura(?:-2)?-[a-z0-9-]{2,100}$/u, "DEEPGRAM_TTS_MODEL must be an Aura model ID")
    .optional(),
  CREATOR_IMAGE_AI_ENABLED: z.enum(["true", "false"]).optional(),
  // Text-only shared free pool. Each provider must be explicitly confirmed as
  // billing-disabled/free-tier before it can become configured.
  STUDIO_AI_FREE_POOL_ENABLED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_FREE_PROVIDER_ORDER: z
    .string()
    .regex(/^(gemini|qwen|groq|sambanova|zai|mistral|cloudflare|openrouter|siliconflow)(,(gemini|qwen|groq|sambanova|zai|mistral|cloudflare|openrouter|siliconflow))*$/u, "STUDIO_AI_FREE_PROVIDER_ORDER must be a free provider CSV")
    .optional(),
  STUDIO_AI_FREE_GEMINI_API_KEY: z.string().min(1).optional(),
  STUDIO_AI_FREE_GEMINI_MODEL: z.string().min(1).max(200).optional(),
  STUDIO_AI_FREE_GEMINI_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_FREE_GEMINI_TIMEOUT_MS: z.string().regex(/^\d+$/u, "STUDIO_AI_FREE_GEMINI_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_FREE_QWEN_WORKSPACE_ID: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{5,127}$/u, "STUDIO_AI_FREE_QWEN_WORKSPACE_ID must be a valid Beijing workspace ID").optional(),
  STUDIO_AI_FREE_QWEN_API_KEY: z.string().min(1).optional(),
  STUDIO_AI_FREE_QWEN_MODEL: z.string().min(1).max(200).optional(),
  STUDIO_AI_FREE_QWEN_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_FREE_QWEN_TIMEOUT_MS: z.string().regex(/^\d+$/u, "STUDIO_AI_FREE_QWEN_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_FREE_GROQ_API_KEY: z.string().min(1).optional(),
  STUDIO_AI_FREE_GROQ_MODEL: z.string().min(1).max(200).optional(),
  STUDIO_AI_FREE_GROQ_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_FREE_GROQ_TIMEOUT_MS: z.string().regex(/^\d+$/u, "STUDIO_AI_FREE_GROQ_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_FREE_SAMBANOVA_API_KEY: z.string().min(1).optional(),
  STUDIO_AI_FREE_SAMBANOVA_MODEL: z.string().min(1).max(200).optional(),
  STUDIO_AI_FREE_SAMBANOVA_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_FREE_SAMBANOVA_TIMEOUT_MS: z.string().regex(/^\d+$/u, "STUDIO_AI_FREE_SAMBANOVA_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_FREE_ZAI_API_KEY: z.string().min(1).optional(),
  STUDIO_AI_FREE_ZAI_MODEL: z.string().min(1).max(200).optional(),
  STUDIO_AI_FREE_ZAI_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_FREE_ZAI_TIMEOUT_MS: z.string().regex(/^\d+$/u, "STUDIO_AI_FREE_ZAI_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_FREE_MISTRAL_API_KEY: z.string().min(1).optional(),
  STUDIO_AI_FREE_MISTRAL_MODEL: z.string().min(1).max(200).optional(),
  STUDIO_AI_FREE_MISTRAL_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_FREE_MISTRAL_TIMEOUT_MS: z.string().regex(/^\d+$/u, "STUDIO_AI_FREE_MISTRAL_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID: z.string().regex(/^[0-9a-f]{32}$/u, "STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID must be a 32-character lowercase hex account ID").optional(),
  STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN: z.string().min(1).optional(),
  STUDIO_AI_FREE_CLOUDFLARE_MODEL: z.string().min(1).max(200).optional(),
  STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_FREE_CLOUDFLARE_TIMEOUT_MS: z.string().regex(/^\d+$/u, "STUDIO_AI_FREE_CLOUDFLARE_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_FREE_OPENROUTER_API_KEY: z.string().min(1).optional(),
  STUDIO_AI_FREE_OPENROUTER_MODEL: z.string().min(1).max(200).optional(),
  STUDIO_AI_FREE_OPENROUTER_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_OPENROUTER_POLICY_VERSION: z.string().max(32).optional(),
  STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS: z.string().max(2_000).optional(),
  STUDIO_AI_OPENROUTER_REGION: z.enum(["global", "europe", "us"]).optional(),
  STUDIO_AI_FREE_OPENROUTER_TIMEOUT_MS: z.string().regex(/^\d+$/u, "STUDIO_AI_FREE_OPENROUTER_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_FREE_SILICONFLOW_API_KEY: z.string().min(1).optional(),
  STUDIO_AI_FREE_SILICONFLOW_MODEL: z.string().min(1).max(200).optional(),
  STUDIO_AI_FREE_SILICONFLOW_CONFIRMED: z.enum(["true", "false"]).optional(),
  STUDIO_AI_FREE_SILICONFLOW_TIMEOUT_MS: z.string().regex(/^\d+$/u, "STUDIO_AI_FREE_SILICONFLOW_TIMEOUT_MS must be numeric").optional(),
  DEEPSEEK_API_KEY: z.string().min(1).optional(),
  DEEPSEEK_MODEL: z.string().min(1).max(200).optional(),
  DEEPSEEK_TIMEOUT_MS: z.string().regex(/^\d+$/, "DEEPSEEK_TIMEOUT_MS must be numeric").optional(),
  DEEPSEEK_USER_ID_SALT: z.string().min(32).optional(),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  OPENROUTER_MODEL: z.string().min(1).max(200).optional(),
  OPENROUTER_TIMEOUT_MS: z.string().regex(/^\d+$/, "OPENROUTER_TIMEOUT_MS must be numeric").optional(),
  ZAI_API_KEY: z.string().min(1).optional(),
  ZAI_MODEL: z.string().min(1).max(200).optional(),
  ZAI_TIMEOUT_MS: z.string().regex(/^\d+$/, "ZAI_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_TIMEOUT_MS: z.string().regex(/^\d+$/, "STUDIO_AI_TIMEOUT_MS must be numeric").optional(),
  STUDIO_AI_PROVIDER_ORDER: z
    .string()
    .regex(/^(zai|deepseek|openrouter)(,(zai|deepseek|openrouter))*$/, "STUDIO_AI_PROVIDER_ORDER must be a provider CSV")
    .optional(),
  STUDIO_AI_DAILY_REQUEST_LIMIT: z
    .string()
    .regex(/^[1-9]\d*$/, "STUDIO_AI_DAILY_REQUEST_LIMIT must be a positive integer")
    .optional(),
  STUDIO_AI_DAILY_TOKEN_LIMIT: z
    .string()
    .regex(/^[1-9]\d*$/, "STUDIO_AI_DAILY_TOKEN_LIMIT must be a positive integer")
    .optional(),
  STUDIO_AI_GLOBAL_DAILY_REQUEST_LIMIT: z
    .string()
    .regex(/^[1-9]\d*$/, "STUDIO_AI_GLOBAL_DAILY_REQUEST_LIMIT must be a positive integer")
    .optional(),
  STUDIO_AI_GLOBAL_DAILY_TOKEN_LIMIT: z
    .string()
    .regex(/^[1-9]\d*$/, "STUDIO_AI_GLOBAL_DAILY_TOKEN_LIMIT must be a positive integer")
    .optional(),
  // 소셜 데모 로그인은 로컬 개발자가 명시적으로 opt-in한 경우에만 허용한다.
  // providerMode()가 production에서는 이 값을 무시해 운영 데모 계정 발급을 막는다.
  AUTH_SOCIAL_DEMO_ENABLED: z.enum(["true", "false"]).optional(),
  // Google GIS(ID 토큰)는 client ID만 필요하다. client secret은 레거시
  // authorization-code 폴백에서만 사용하며, 그 경우 AUTH_STATE_SECRET도 필수다.
  GOOGLE_OAUTH_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().min(1).optional(),
  KAKAO_REST_API_KEY: z.string().min(1).max(4_096).optional(),
  BIZINFO_API_KEY: z.string().min(1).max(4_096).optional(),
  GOOGLE_BOOKS_API_KEY: z.string().min(1).max(4_096).optional(),
  GOOGLE_FONTS_API_KEY: z.string().min(1).max(4_096).optional(),
  NEIS_API_KEY: z.string().min(1).max(4_096).optional(),
  TOUR_API_SERVICE_KEY: z.string().min(1).max(4_096).optional(),
  TOUR_API_KEY: z.string().min(1).max(4_096).optional(),
  KOREAN_DICTIONARY_API_KEY: z.string().min(1).max(4_096).optional(),
  SMITHSONIAN_API_KEY: z.string().min(1).max(4_096).optional(),
  EUROPEANA_API_KEY: z.string().min(1).max(4_096).optional(),
  DPLA_API_KEY: z.string().min(1).max(4_096).optional(),
  KAKAO_CLIENT_SECRET: z.string().min(1).max(4_096).optional(),
  KAKAO_OAUTH_CLIENT_ID: z.string().min(1).max(4_096).optional(),
  KAKAO_OAUTH_CLIENT_SECRET: z.string().min(1).max(4_096).optional(),
  KAKAO_ACCOUNT_EMAIL_SCOPE_ENABLED: z.enum(["true", "false"]).optional(),
  KAKAO_APP_ID: z.string().regex(/^\d{1,20}$/u).optional(),
  KAKAO_ADMIN_KEY: z.string().min(1).max(4_096).optional(),
  NAVER_OAUTH_CLIENT_ID: z.string().min(1).max(4_096).optional(),
  NAVER_OAUTH_CLIENT_SECRET: z.string().min(1).max(4_096).optional(),
  NAVER_CLIENT_ID: z.string().min(1).max(4_096).optional(),
  NAVER_CLIENT_SECRET: z.string().min(1).max(4_096).optional(),
  GITHUB_OAUTH_CLIENT_ID: z.string().min(1).max(4_096).optional(),
  GITHUB_OAUTH_CLIENT_SECRET: z.string().min(1).max(4_096).optional(),
  // Sign in with Apple web: Services ID + Team/Key identifiers + downloaded ES256 private key.
  APPLE_SERVICE_ID: z.string().min(3).max(255).regex(/^[A-Za-z0-9.-]+$/u).optional(),
  APPLE_CLIENT_ID: z.string().min(3).max(255).regex(/^[A-Za-z0-9.-]+$/u).optional(),
  APPLE_TEAM_ID: z.string().regex(/^[A-Z0-9]{10}$/u).optional(),
  APPLE_KEY_ID: z.string().regex(/^[A-Z0-9]{10}$/u).optional(),
  APPLE_PRIVATE_KEY: z.string().min(100).max(20_000).optional(),
  // Apple refresh token 봉투 암호화 키(base64 32바이트). 없으면 저장하지 않는다.
  APPLE_REFRESH_TOKEN_ENCRYPTION_KEY: z.string().min(1).max(256).optional(),
  // 만화규장각 서버 보강. 인증키는 URL query에 들어가므로 반드시 서버 secret으로만 보관한다.
  KMAS_PRV_KEY: z.string().min(1).max(4_096).optional(),
  KMAS_BASE_URL: z.url({ protocol: /^https$/u }).optional(),
  KMAS_MERGE_ON_ACCESS: z.enum(["0", "1"]).optional(),
  KMAS_MERGE_ON_ACCESS_LIMIT: boundedPositiveInteger(
    "KMAS_MERGE_ON_ACCESS_LIMIT",
    1,
    1_000
  ).optional(),
  KMAS_MERGE_ON_ACCESS_TTL_MS: boundedNonNegativeInteger(
    "KMAS_MERGE_ON_ACCESS_TTL_MS",
    0,
    24 * 60 * 60 * 1_000
  ).optional(),
  KMAS_LOOKUP_CONCURRENCY: boundedPositiveInteger(
    "KMAS_LOOKUP_CONCURRENCY",
    1,
    8
  ).optional(),
  KMAS_LOOKUP_CACHE_TTL_MS: boundedNonNegativeInteger(
    "KMAS_LOOKUP_CACHE_TTL_MS",
    0,
    24 * 60 * 60 * 1_000
  ).optional(),
  KMAS_LIVE_SEARCH: z.enum(["0", "1"]).optional(),
  KMAS_CATALOG_SOURCE: z.enum(["snapshot", "live"]).optional(),
  KMAS_RESPONSE_ENRICH_LIMIT: boundedPositiveInteger(
    "KMAS_RESPONSE_ENRICH_LIMIT",
    1,
    80
  ).optional(),
  KMAS_RESPONSE_IMAGE_LIMIT: boundedPositiveInteger(
    "KMAS_RESPONSE_IMAGE_LIMIT",
    1,
    80
  ).optional(),
});

export type ValidatedEnv = z.infer<typeof envSchema>;

// 코드베이스 곳곳의 개발용 폴백/플레이스홀더 시크릿 — production 에서 쓰이면 안 된다.
const UNSAFE_DEFAULTS: ReadonlyArray<string> = [
  "toonstudio-insecure-dev-session-secret",
  "dev-only-change-me-please",
  "dev-secret-change-me",
  "change-me-in-production",
  "mypassword",
];

const SECRET_KEYS: ReadonlyArray<keyof ValidatedEnv> = [
  "APITALLY_WRITE_TOKEN",
  "AUTH_SESSION_SECRET",
  "AUTH_STATE_SECRET",
  "CLOUDFLARE_EDGE_ORIGIN_SECRET",
  "DATABASE_URL",
  "TRAFFIC_ANALYTICS_D1_RPC_TOKEN",
  "FEDERATED_DATA_PLANE_QUOTA_SNAPSHOTS_JSON",
  "STUDIO_LIVE_POSTGRES_URL",
  "STUDIO_LIVE_POSTGRES_INTEGRATION_URL",
  "STUDIO_TEAM_COMMENT_POSTGRES_INTEGRATION_URL",
  "STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET", // gitleaks:allow -- environment variable identifier only
  "STUDIO_REALTIME_CLOUDFLARE_CONTROL_SECRET", // gitleaks:allow -- environment variable identifier only
  "SUPABASE_OBJECT_STORAGE_SERVICE_ROLE_KEY",
  "UPSTASH_COORDINATION_REST_TOKEN",
  "UPSTASH_COORDINATION_KEY_HASH_SECRET",
  "BACKEND_UPSTASH_QSTASH_PUBLISH_TOKEN",
  "OPENAI_API_KEY",
  "OPENROUTER_API_KEY",
  "GEMINI_API_KEY",
  "GEMINI_TTS_API_KEY",
  "DEEPGRAM_API_KEY",
  "STUDIO_AI_FREE_GEMINI_API_KEY",
  "STUDIO_AI_FREE_QWEN_API_KEY",
  "STUDIO_AI_FREE_GROQ_API_KEY",
  "STUDIO_AI_FREE_SAMBANOVA_API_KEY",
  "STUDIO_AI_FREE_ZAI_API_KEY",
  "STUDIO_AI_FREE_MISTRAL_API_KEY",
  "STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN",
  "STUDIO_AI_FREE_OPENROUTER_API_KEY",
  "STUDIO_AI_FREE_SILICONFLOW_API_KEY",
  "DEEPSEEK_API_KEY",
  "DEEPSEEK_USER_ID_SALT",
  "ZAI_API_KEY",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "KAKAO_REST_API_KEY",
  "BIZINFO_API_KEY",
  "GOOGLE_BOOKS_API_KEY",
  "GOOGLE_FONTS_API_KEY",
  "NEIS_API_KEY",
  "TOUR_API_SERVICE_KEY",
  "TOUR_API_KEY",
  "KOREAN_DICTIONARY_API_KEY",
  "SMITHSONIAN_API_KEY",
  "EUROPEANA_API_KEY",
  "DPLA_API_KEY",
  "KAKAO_CLIENT_SECRET",
  "KAKAO_OAUTH_CLIENT_ID",
  "KAKAO_OAUTH_CLIENT_SECRET",
  "KAKAO_ADMIN_KEY",
  "NAVER_OAUTH_CLIENT_ID",
  "NAVER_OAUTH_CLIENT_SECRET",
  "NAVER_CLIENT_ID",
  "NAVER_CLIENT_SECRET",
  "GITHUB_OAUTH_CLIENT_ID",
  "GITHUB_OAUTH_CLIENT_SECRET",
  "APPLE_PRIVATE_KEY",
  "APPLE_REFRESH_TOKEN_ENCRYPTION_KEY",
  "KMAS_PRV_KEY",
];

type Logger = Pick<Console, "warn" | "error">;

const PRODUCTION_HMAC_SECRET_MIN_BYTES = 32;

function normalizedConfiguredSecret(
  value: string | undefined,
): { readonly raw: string; readonly normalized: string } | null {
  if (value === undefined) return null;
  const normalized = value.trim();
  return normalized
    ? { raw: value, normalized }
    : null;
}

function assertStrongProductionHmacSecret(
  key: string,
  configured: { readonly raw: string; readonly normalized: string } | null,
): void {
  if (
    configured === null ||
    configured.raw !== configured.normalized ||
    new TextEncoder().encode(configured.normalized).byteLength <
      PRODUCTION_HMAC_SECRET_MIN_BYTES
  ) {
    throw new Error(
      `${key} must be an unpadded secret of at least ${PRODUCTION_HMAC_SECRET_MIN_BYTES} UTF-8 bytes in production`,
    );
  }
}

function assertProductionAuthSecrets(source: NodeJS.ProcessEnv): void {
  if (
    source.NODE_ENV !== "production"
    || source.API_RUNTIME_ROLE === "capability-worker"
  ) return;

  const sessionSecret =
    normalizedConfiguredSecret(source.AUTH_SESSION_SECRET) ??
    normalizedConfiguredSecret(source.AUTH_STATE_SECRET);
  assertStrongProductionHmacSecret(
    "AUTH_SESSION_SECRET (or AUTH_STATE_SECRET)",
    sessionSecret,
  );

  const stateSecret = normalizedConfiguredSecret(
    source.AUTH_STATE_SECRET,
  );
  const authorizationCodeFlowConfigured = [
    source.GOOGLE_OAUTH_CLIENT_SECRET,
    source.KAKAO_REST_API_KEY,
    source.KAKAO_CLIENT_SECRET,
    source.KAKAO_OAUTH_CLIENT_ID,
    source.KAKAO_OAUTH_CLIENT_SECRET,
    source.NAVER_OAUTH_CLIENT_ID,
    source.NAVER_OAUTH_CLIENT_SECRET,
    source.NAVER_CLIENT_ID,
    source.NAVER_CLIENT_SECRET,
    source.GITHUB_OAUTH_CLIENT_ID,
    source.GITHUB_OAUTH_CLIENT_SECRET,
    source.APPLE_SERVICE_ID,
    source.APPLE_CLIENT_ID,
    source.APPLE_TEAM_ID,
    source.APPLE_KEY_ID,
    source.APPLE_PRIVATE_KEY,
  ].some((value) => Boolean(value?.trim()));
  if (stateSecret !== null || authorizationCodeFlowConfigured) {
    assertStrongProductionHmacSecret(
      "AUTH_STATE_SECRET",
      stateSecret,
    );
  }
}

/**
 * env 를 검증하고 경고를 출력한다. 절대 throw 하지 않는다.
 * @returns safeParse 성공 시 파싱된 env, 실패 시 null(검증만, 동작 변경 없음).
 */
export function validateEnv(
  source: NodeJS.ProcessEnv = process.env,
  logger: Logger = console,
): ValidatedEnv | null {
  assertProductionAuthSecrets(source);
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    logger.warn(`[env] 검증 경고(부팅은 계속 진행):\n${issues}`);
  }

  const isProduction = source.NODE_ENV === "production";
  if (isProduction) {
    const dbUrl = source.DATABASE_URL?.trim();
    if (dbUrl && (dbUrl.includes("webdex:webdex") || dbUrl.includes("127.0.0.1:55432") || dbUrl.includes("localhost:55432"))) {
      logger.error(
        `\n${"!".repeat(72)}\n` +
          `[env] 보안 경고: production 인데 DATABASE_URL 이 안전하지 않은 개발용 기본값입니다.\n` +
          `      실제 비밀 값으로 교체하세요(현재 값은 공개/추측 가능).\n` +
          `${"!".repeat(72)}\n`,
      );
    }
    for (const key of SECRET_KEYS) {
      const value = source[key]?.trim();
      if (value && UNSAFE_DEFAULTS.includes(value)) {
        logger.error(
          `\n${"!".repeat(72)}\n` +
            `[env] 보안 경고: production 인데 ${key} 가 안전하지 않은 개발용 기본값입니다.\n` +
            `      실제 비밀 값으로 교체하세요(현재 값은 공개/추측 가능).\n` +
            `${"!".repeat(72)}\n`,
        );
      }
    }
    // 세션 비밀이 둘 다 비어 있으면 폴백(insecure) 사용 — production 에서 위험.
    if (
      source.API_RUNTIME_ROLE !== "capability-worker"
      && !source.AUTH_SESSION_SECRET?.trim()
      && !source.AUTH_STATE_SECRET?.trim()
    ) {
      logger.error(
        `\n${"!".repeat(72)}\n` +
          `[env] 보안 경고: production 인데 AUTH_SESSION_SECRET/AUTH_STATE_SECRET 미설정 —\n` +
          `      세션 서명이 공개된 개발용 폴백 비밀로 동작합니다(토큰 위조 가능).\n` +
          `${"!".repeat(72)}\n`,
      );
    }
    // 에지 출처 인증 비밀은 선택 사항이라 부팅은 막지 않고, 없으면 눈에 띄게 알린다.
    const edgeFinding = edgeOriginAuthStartupFinding(source);
    if (edgeFinding) {
      logger.error(
        `\n${"!".repeat(72)}\n[env] 보안 경고: ${edgeFinding}\n${"!".repeat(72)}\n`,
      );
    }
  }

  // 단일 소유자 DB 옵트인은 환경(production 여부)과 무관하게 켠 사실을 눈에 띄게 남긴다.
  const roleModeFinding = databaseRuntimeRoleModeStartupFinding(source);
  if (roleModeFinding) {
    logger.warn(`[env] 보안 경고: ${roleModeFinding}`);
  }

  return result.success ? result.data : null;
}
