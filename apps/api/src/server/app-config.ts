// 런타임 앱 설정(app_setting 테이블). 광고형 수익화 on/off 등 토글을 관리한다.
// 기본값은 전부 비활성(초반엔 전 기능 무료·광고 없음). 관리자만 켤 수 있다.
import { eq } from "drizzle-orm";
import type { PoolClient } from "pg";

import { appSettings, db, users } from "../platform/database";

import { isPersistedAdminRole } from "../modules/auth/admin-roles";
import { getSessionUserCached } from "./session";
import { createSchemaReadinessCheck } from "../modules/health/schema-readiness";
import {
  ensureUserLifecycleSchema,
  normalizeUserAccountStatus,
} from "./user-lifecycle";

// 관리자(admin/operator 역할) 여부 — admin-authed 라우트 공용.
// 세션 마이크로캐시(TTL 30초) 적용: admin-authed 요청마다 나가던 users SELECT 를 흡수한다.
// 역할 변경 경로는 invalidateSessionUser 로 즉시 무효화된다(admin.service·me 갱신 참조).
export async function isAdminUser(
  userId: string | null | undefined,
): Promise<boolean> {
  if (!userId) return false;
  try {
    await ensureUserLifecycleSchema();
    const user = await getSessionUserCached(userId, async (id) => {
      const [row] = await db
        .select({ role: users.role, email: users.email, status: users.status })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      return row ?? null;
    });
    if (!user) return false;
    if (normalizeUserAccountStatus(user.status) !== "active") return false;
    return isPersistedAdminRole(user.role);
  } catch {
    return false; // DB(Neon) 불가 시 관리자 아님으로 안전 폴백.
  }
}

// Installation and upgrades own DDL. Runtime only verifies that migrated columns resolve.
const ensureSettingsTable = createSchemaReadinessCheck([
  'SELECT "key", "value", "updatedAt" FROM "app_setting" WHERE FALSE',
]);

export type BillingMode = "free" | "paid";

export interface AppConfig {
  // 광고형 수익화(제휴 링크·스폰서 슬롯) 전역 스위치. 기본 false = 전 기능 무료·광고 없음.
  monetizationEnabled: boolean;
  // 구독 요금 모드. 기본 "free" = 전 기능 무료, 요금·한도를 적용하지 않는다.
  // "paid"로 바꾸면 팀 구독 티어 한도(저장용량·좌석)가 적용되고 월 이용료는
  // 장부로만 기록한다. 사업자 등록 전이라 실제 결제는 하지 않는다(Toss 제외).
  billingMode: BillingMode;
  // 카카오/네이버 로그인 노출. 기본 false(off) — 관리자가 켜야 로그인 모달에 표시된다.
  authKakao: boolean;
  authNaver: boolean;
  // 콘텐츠 노출 킬스위치 — 법적 리스크(저작권·크롤 성과도용) 있는 정보/기능을 관리자가 즉시 끈다.
  // 기본 true(노출) — 현재 동작 보존. 권리자 신고·정책 변화 시 콘솔에서 끄면 클라이언트가 즉시 숨긴다.
  // (표지는 COVER_IMAGE_POLICY 환경변수가 빌드·프록시 단의 하드 킬로 병행 존재한다.)
  showCovers: boolean; // 표지 이미지
  showPricing: boolean; // 플랫폼별 가격 비교(추정)
  showAvailability: boolean; // 플랫폼 유통·유료무료 "어디서 봐"
  showSynopsis: boolean; // 시놉시스 원문
  showRelatedInfo: boolean; // 관련 정보(크롤 링크: 유튜브·뉴스·위키)
  // 전역 비상 점검 모드 스위치.
  maintenanceModeEnabled: boolean;
  maintenanceMessage: string;
}

const DEFAULTS: AppConfig = {
  monetizationEnabled: false,
  billingMode: "free",
  authKakao: false,
  authNaver: false,
  showCovers: true,
  showPricing: true,
  showAvailability: true,
  showSynopsis: true,
  showRelatedInfo: true,
  maintenanceModeEnabled: false,
  maintenanceMessage: "시스템 점검 중이에요.",
};
const CONFIG_KEY = "config";
const MAX_MAINTENANCE_MESSAGE_LENGTH = 500;

const CONTENT_FLAGS = [
  "showCovers",
  "showPricing",
  "showAvailability",
  "showSynopsis",
  "showRelatedInfo",
] as const;

function sanitize(patch: Partial<AppConfig>): Partial<AppConfig> {
  const output: Partial<AppConfig> = {};
  if (typeof patch.monetizationEnabled === "boolean") {
    output.monetizationEnabled = patch.monetizationEnabled;
  }
  if (patch.billingMode === "free" || patch.billingMode === "paid") {
    output.billingMode = patch.billingMode;
  }
  if (typeof patch.authKakao === "boolean") output.authKakao = patch.authKakao;
  if (typeof patch.authNaver === "boolean") output.authNaver = patch.authNaver;
  for (const key of CONTENT_FLAGS) {
    if (typeof patch[key] === "boolean") output[key] = patch[key];
  }
  if (typeof patch.maintenanceModeEnabled === "boolean") {
    output.maintenanceModeEnabled = patch.maintenanceModeEnabled;
  }
  if (typeof patch.maintenanceMessage === "string") {
    const message = patch.maintenanceMessage
      .trim()
      .slice(0, MAX_MAINTENANCE_MESSAGE_LENGTH);
    if (message) output.maintenanceMessage = message;
  }
  return output;
}

export type AppConfigQueryable = Pick<PoolClient, "query">;

const MISSING_SCHEMA_PG_CODES = new Set(["42P01", "42703", "3F000"]);

async function readAppConfigFromQueryable(
  queryable: AppConfigQueryable,
): Promise<AppConfig> {
  let savepointActive = false;
  try {
    try {
      await queryable.query("SAVEPOINT sp_app_config");
      savepointActive = true;
    } catch (savepointError: unknown) {
      if ((savepointError as { code?: string })?.code !== "25P01") {
        throw savepointError;
      }
    }
    const result = await queryable.query<{ value?: unknown }>(
      'SELECT "value" FROM "app_setting" WHERE "key" = $1 LIMIT 1',
      [CONFIG_KEY],
    );
    if (savepointActive) {
      await queryable.query("RELEASE SAVEPOINT sp_app_config");
      savepointActive = false;
    }
    const value = result.rows[0]?.value;
    const raw =
      value && typeof value === "object" && !Array.isArray(value)
        ? (value as Partial<AppConfig>)
        : {};
    return { ...DEFAULTS, ...sanitize(raw) };
  } catch (error: unknown) {
    if (savepointActive) {
      try {
        await queryable.query("ROLLBACK TO SAVEPOINT sp_app_config");
        await queryable.query("RELEASE SAVEPOINT sp_app_config");
      } catch {
        // 트랜잭션이 이미 종료되었거나 연결이 끊긴 경우 정리 오류는 무시한다.
      }
    }
    const code = (error as { code?: string })?.code;
    if (typeof code === "string" && MISSING_SCHEMA_PG_CODES.has(code)) {
      return { ...DEFAULTS };
    }
    throw error;
  }
}

export async function getAppConfig(
  queryable?: AppConfigQueryable,
): Promise<AppConfig> {
  if (queryable) {
    return readAppConfigFromQueryable(queryable);
  }
  try {
    await ensureSettingsTable();
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, CONFIG_KEY))
      .limit(1);
    const raw = (rows[0]?.value ?? {}) as Partial<AppConfig>;
    return { ...DEFAULTS, ...sanitize(raw) };
  } catch {
    // DB(Neon) 불가(쿼터/장애) 시 기본값(전 기능 무료·광고 없음)으로 폴백 — 설정 조회가 페이지를 깨지 않게.
    return { ...DEFAULTS };
  }
}

export async function setAppConfig(
  patch: Partial<AppConfig>,
): Promise<AppConfig> {
  await ensureSettingsTable();
  const next: AppConfig = { ...(await getAppConfig()), ...sanitize(patch) };
  const updatedAt = new Date();
  await db
    .insert(appSettings)
    .values({ key: CONFIG_KEY, value: next, updatedAt })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: next, updatedAt },
    });
  return next;
}
