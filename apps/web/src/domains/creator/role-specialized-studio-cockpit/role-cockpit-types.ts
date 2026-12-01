/**
 * 5대 비-메인작가 직군(글 작가 · 채색/선화 보조 · PD/편집자 · 식자/현지화 · 배경/3D)
 * 전용 협업·검수 콕핏 타입 계약과 Fable 5.2 Fail-Closed 입력·권한 검증기.
 */

export const ROLE_COCKPIT_SCHEMA_VERSION = "role-cockpit-v1" as const;

export const STUDIO_SPECIALIZED_ROLE_IDS = [
  "script-writer",
  "assistant-colorist",
  "studio-pd",
  "letterer-localizer",
  "bg3d-artist",
] as const;

export type StudioSpecializedRoleId = (typeof STUDIO_SPECIALIZED_ROLE_IDS)[number];

export const PRODUCTION_CREDIT_ROLE_IDS = [
  "planning",
  "writing",
  "line-art",
  "coloring",
  "background",
  "lettering",
  "pd",
] as const;

export type ProductionCreditRoleId = (typeof PRODUCTION_CREDIT_ROLE_IDS)[number];

export const ROLE_CAPABILITY_IDS = [
  "edit-script-dialogue",
  "manage-foreshadow-graph",
  "paint-assigned-panels",
  "adjust-cel-shading",
  "review-multi-title-dashboard",
  "reassign-team-workload",
  "issue-watermark-review-token",
  "approve-production-credits",
  "edit-localized-lettering",
  "adjust-balloon-safe-box",
  "edit-bg3d-camera-lighting",
  "export-source-manuscript",
] as const;

export type RoleCapabilityId = (typeof ROLE_CAPABILITY_IDS)[number];

export const CUT_BEAT_MOODS = ["action", "dialogue", "reveal", "silence"] as const;
export const MANUSCRIPT_COLOR_SPACES = ["sRGB", "Display-P3", "CMYK"] as const;
export const FORESHADOW_NODE_KINDS = ["plant", "clue", "payoff"] as const;
export const ASSISTANT_STYLE_ROLE_SLOTS = ["skin", "hair", "accent"] as const;
export const SCRIPT_DIALOGUE_LOCALES = ["ko", "en", "ja"] as const;
export const LOCALIZATION_TARGET_LOCALES = ["en", "de", "th", "ja"] as const;

export type TargetWebtoonPlatformId = "naver" | "kakao" | "global-scroll";
export type ScriptDialogueLocale = (typeof SCRIPT_DIALOGUE_LOCALES)[number];
export type LocalizationTargetLocale = (typeof LOCALIZATION_TARGET_LOCALES)[number];
export type CutBeatMood = (typeof CUT_BEAT_MOODS)[number];
export type ManuscriptColorSpace = (typeof MANUSCRIPT_COLOR_SPACES)[number];
export type ForeshadowNodeKind = (typeof FORESHADOW_NODE_KINDS)[number];
export type AssistantStyleRoleSlot = (typeof ASSISTANT_STYLE_ROLE_SLOTS)[number];

export type RoleCockpitErrorCode =
  | "NON_FINITE_NUMBER"
  | "OUT_OF_RANGE"
  | "INVALID_IDENTIFIER"
  | "UNAUTHORIZED_ROLE_ACTION"
  | "PANEL_SCOPE_VIOLATION"
  | "WATERMARK_POLICY_VIOLATION"
  | "CREDIT_NORMALIZATION_FAILED"
  | "INVALID_INPUT";

export class RoleCockpitError extends Error {
  readonly code: RoleCockpitErrorCode;

  constructor(code: RoleCockpitErrorCode, message: string) {
    super(message);
    this.name = "RoleCockpitError";
    this.code = code;
  }
}

export interface OklchColor {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

export interface SpecializedRoleProfile {
  readonly id: StudioSpecializedRoleId;
  readonly labelKo: string;
  readonly shortLabelKo: string;
  readonly summaryKo: string;
  readonly primaryGoalKo: string;
  readonly accentOklch: OklchColor;
  readonly surfaceTintOklch: OklchColor;
  readonly allowedCapabilities: readonly RoleCapabilityId[];
  readonly maxVisibleActions: number;
}

/** 서버 권한 원장에서 조회하는 작업자 권위 권한 그랜트. */
export interface ActorAuthorizationGrant {
  readonly actorId: string;
  readonly roleId: StudioSpecializedRoleId;
  readonly assignedPanelIds?: readonly string[];
}

export type ResolveActorGrantFn = (
  actorId: string,
) => ActorAuthorizationGrant | null | undefined;

const FORBIDDEN_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MACHINE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;
const PANEL_SCOPED_CAPABILITIES = new Set<RoleCapabilityId>([
  "paint-assigned-panels",
  "adjust-cel-shading",
]);

/** 5대 직군 메타데이터와 허용 권한 매트릭스(화이트리스트 기반 Fail-Closed). */
export const STUDIO_ROLE_PROFILES: Readonly<Record<StudioSpecializedRoleId, SpecializedRoleProfile>> =
  Object.freeze({
    "script-writer": Object.freeze({
      id: "script-writer",
      labelKo: "글 작가",
      shortLabelKo: "글 작가",
      summaryKo: "대사 수정 즉시 말풍선 수용량과 모바일 스크롤 호흡, 복선 회수 모순을 검증합니다.",
      primaryGoalKo: "컷별 대사 호흡과 회차 간 복선 정합성 관리",
      accentOklch: Object.freeze({ l: 0.41, c: 0.085, h: 158 }),
      surfaceTintOklch: Object.freeze({ l: 0.955, c: 0.016, h: 152 }),
      allowedCapabilities: Object.freeze(["edit-script-dialogue", "manage-foreshadow-graph"] as const),
      maxVisibleActions: 6,
    }),
    "assistant-colorist": Object.freeze({
      id: "assistant-colorist",
      labelKo: "보조 작가",
      shortLabelKo: "보조 작가",
      summaryKo: "메인 작가의 OKLCH 팔레트·셀 명암·선 굵기 기준과 배정 컷 범위 안에서 채색합니다.",
      primaryGoalKo: "메인 화풍 ΔE 편차 최소화 및 배정 컷 안전 편집",
      accentOklch: Object.freeze({ l: 0.49, c: 0.115, h: 48 }),
      surfaceTintOklch: Object.freeze({ l: 0.96, c: 0.018, h: 68 }),
      allowedCapabilities: Object.freeze(["paint-assigned-panels", "adjust-cel-shading"] as const),
      maxVisibleActions: 6,
    }),
    "studio-pd": Object.freeze({
      id: "studio-pd",
      labelKo: "PD · 편집자",
      shortLabelKo: "PD·편집",
      summaryKo: "멀티-타이틀 마감 번다운, 외부 워터마크 스트리밍 검수, 기여도 정산을 총괄합니다.",
      primaryGoalKo: "전 작품 마감·규격 통제 및 보안 검수·정산 확정",
      accentOklch: Object.freeze({ l: 0.42, c: 0.095, h: 214 }),
      surfaceTintOklch: Object.freeze({ l: 0.955, c: 0.016, h: 214 }),
      allowedCapabilities: Object.freeze([
        "edit-script-dialogue",
        "manage-foreshadow-graph",
        "review-multi-title-dashboard",
        "reassign-team-workload",
        "issue-watermark-review-token",
        "approve-production-credits",
      ] as const),
      maxVisibleActions: 7,
    }),
    "letterer-localizer": Object.freeze({
      id: "letterer-localizer",
      labelKo: "식자 · 현지화",
      shortLabelKo: "식자·번역",
      summaryKo: "한국어 원문 대비 영어·독일어·태국어 팽창률을 계산해 말풍선 안전 박스를 검증합니다.",
      primaryGoalKo: "다국어 식자 오버플로 사전 차단 및 폰트 크기 보정",
      accentOklch: Object.freeze({ l: 0.46, c: 0.105, h: 28 }),
      surfaceTintOklch: Object.freeze({ l: 0.96, c: 0.016, h: 40 }),
      allowedCapabilities: Object.freeze(["edit-localized-lettering", "adjust-balloon-safe-box"] as const),
      maxVisibleActions: 6,
    }),
    "bg3d-artist": Object.freeze({
      id: "bg3d-artist",
      labelKo: "배경 · 3D",
      shortLabelKo: "배경·3D",
      summaryKo: "컷별 카메라 화각(FOV), 지평선 높이, 광원 방위각 일관성을 기준 씬과 대조합니다.",
      primaryGoalKo: "연속 컷 카메라·지평선·광원 이탈 탐지 및 스냅 보정",
      accentOklch: Object.freeze({ l: 0.43, c: 0.09, h: 186 }),
      surfaceTintOklch: Object.freeze({ l: 0.955, c: 0.015, h: 186 }),
      allowedCapabilities: Object.freeze(["edit-bg3d-camera-lighting"] as const),
      maxVisibleActions: 6,
    }),
  });

export const PRODUCTION_CREDIT_ROLE_LABELS_KO: Readonly<Record<ProductionCreditRoleId, string>> =
  Object.freeze({
    planning: "기획",
    writing: "글",
    "line-art": "선화",
    coloring: "채색",
    background: "배경",
    lettering: "식자",
    pd: "PD",
  });

export interface PlatformDeliverySpec {
  readonly platformId: TargetWebtoonPlatformId;
  readonly labelKo: string;
  readonly standardWidthPx: number;
  readonly minWidthPx: number;
  readonly maxWidthPx: number;
  readonly minRecommendedPanels: number;
  readonly maxRecommendedPanels: number;
  readonly requiredColorSpace: ManuscriptColorSpace;
}

export const PLATFORM_DELIVERY_SPECS: Readonly<Record<TargetWebtoonPlatformId, PlatformDeliverySpec>> =
  Object.freeze({
    naver: Object.freeze({
      platformId: "naver",
      labelKo: "네이버 웹툰",
      standardWidthPx: 800,
      minWidthPx: 690,
      maxWidthPx: 1600,
      minRecommendedPanels: 50,
      maxRecommendedPanels: 90,
      requiredColorSpace: "sRGB",
    }),
    kakao: Object.freeze({
      platformId: "kakao",
      labelKo: "카카오 웹툰",
      standardWidthPx: 1280,
      minWidthPx: 720,
      maxWidthPx: 1600,
      minRecommendedPanels: 45,
      maxRecommendedPanels: 85,
      requiredColorSpace: "sRGB",
    }),
    "global-scroll": Object.freeze({
      platformId: "global-scroll",
      labelKo: "글로벌 세로 스크롤",
      standardWidthPx: 800,
      minWidthPx: 800,
      maxWidthPx: 1600,
      minRecommendedPanels: 40,
      maxRecommendedPanels: 80,
      requiredColorSpace: "sRGB",
    }),
  });

export interface RoleAccessDecision {
  readonly allowed: boolean;
  readonly roleId: string;
  readonly capability: RoleCapabilityId;
  readonly reasonCode:
    | "AUTHORIZED"
    | "ROLE_UNSUPPORTED"
    | "CAPABILITY_DENIED"
    | "PANEL_SCOPE_DENIED"
    | "INVALID_ACTOR";
  readonly reasonKo: string;
}

function isDisallowedFormatOrControlCode(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x00ad ||
    code === 0x061c ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    code === 0xfeff
  );
}

/** 짝이 맞지 않는 UTF-16 서로게이트 코드 유닛이 존재하는지 검사한다. */
export function hasUnpairedSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= text.length) return true;
      const low = text.charCodeAt(i + 1);
      if (low < 0xdc00 || low > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

/**
 * 사람 판독용 레이블/식별자 안전성 검사(F8):
 * NFC 정규화 후 제어·비가시·양방향 제어·줄 구분자·BOM·단독 서로게이트·오염 키를 차단한다.
 */
export function isSafeIdentifier(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (hasUnpairedSurrogate(value)) return false;
  const normalized = value.normalize("NFC").trim();
  if (normalized.length === 0 || normalized.length > 128) return false;
  if (FORBIDDEN_OBJECT_KEYS.has(normalized)) return false;
  for (let i = 0; i < normalized.length; i += 1) {
    if (isDisallowedFormatOrControlCode(normalized.charCodeAt(i))) return false;
  }
  return true;
}

/** 안전한 표시 이름/식별자를 검증하고 NFC 정규화된 문자열을 반환한다. */
export function assertSafeIdentifier(value: unknown, fieldName: string): string {
  if (!isSafeIdentifier(value)) {
    throw new RoleCockpitError(
      "INVALID_IDENTIFIER",
      `${fieldName} 값이 비어 있거나 허용되지 않은 제어·비가시·오염 문자입니다.`,
    );
  }
  return value.normalize("NFC").trim();
}

/** 기계용 식별자(sessionId·titleId·recipientId·memberId·nonce 등) 엄격 검증(F8). */
export function isSafeMachineId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !FORBIDDEN_OBJECT_KEYS.has(value) &&
    MACHINE_ID_PATTERN.test(value)
  );
}

/** 기계용 식별자를 검증하고 원문을 반환한다(점`.`·공백·제어문자 불허). */
export function assertSafeMachineId(value: unknown, fieldName: string): string {
  if (!isSafeMachineId(value)) {
    throw new RoleCockpitError(
      "INVALID_IDENTIFIER",
      `${fieldName} 값은 영문·숫자·밑줄·하이픈(1~128자) 형식의 기계 식별자여야 합니다.`,
    );
  }
  return value;
}

/** 프로토타입 체인 키(__proto__·constructor·toString) 우회를 차단하는 열거형 테이블 조회(F4). */
export function assertOwnEnum<T>(
  table: Readonly<Record<string, T>>,
  key: unknown,
  fieldName: string,
): T {
  if (typeof key !== "string" || !Object.prototype.hasOwnProperty.call(table, key)) {
    throw new RoleCockpitError("INVALID_INPUT", `${fieldName} 값이 허용된 열거형 목록에 없습니다.`);
  }
  return table[key];
}

/** 문자열 리터럴 화이트리스트 검증(F4). */
export function assertAllowedLiteral<T extends string>(
  allowed: readonly T[],
  value: unknown,
  fieldName: string,
): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new RoleCockpitError("INVALID_INPUT", `${fieldName} 값이 허용 목록에 없습니다.`);
  }
  return value as T;
}

/** 모든 수치 입력에 Number.isFinite 및 경계 범위를 강제한다. */
export function assertFiniteInRange(
  value: unknown,
  fieldName: string,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new RoleCockpitError("NON_FINITE_NUMBER", `${fieldName} 값은 유한한 숫자여야 합니다.`);
  }
  if (value < min || value > max) {
    throw new RoleCockpitError(
      "OUT_OF_RANGE",
      `${fieldName} 값(${value})이 허용 범위(${min}~${max})를 벗어났습니다.`,
    );
  }
  return value;
}

/** 정수 입력에 Number.isInteger 및 경계 범위를 강제한다. */
export function assertIntegerInRange(
  value: unknown,
  fieldName: string,
  min: number,
  max: number,
): number {
  const num = assertFiniteInRange(value, fieldName, min, max);
  if (!Number.isInteger(num)) {
    throw new RoleCockpitError("OUT_OF_RANGE", `${fieldName} 값(${num})은 정수여야 합니다.`);
  }
  return num;
}

/** OKLCH 색 좌표의 유한성과 물리 범위를 검증한다. */
export function assertValidOklchColor(color: OklchColor, fieldName: string): OklchColor {
  if (!color || typeof color !== "object") {
    throw new RoleCockpitError("INVALID_INPUT", `${fieldName} OKLCH 색 객체가 비어 있습니다.`);
  }
  const l = assertFiniteInRange(color.l, `${fieldName}.l`, 0, 1);
  const c = assertFiniteInRange(color.c, `${fieldName}.c`, 0, 0.45);
  const h = assertFiniteInRange(color.h, `${fieldName}.h`, 0, 360);
  return { l, c, h };
}

/** OKLCH 객체를 순수 CSS oklch(...) 문자열로 직렬화한다. */
export function formatOklchColor(color: OklchColor, alpha?: number): string {
  const valid = assertValidOklchColor(color, "oklch");
  const base = `${valid.l.toFixed(3)} ${valid.c.toFixed(3)} ${valid.h.toFixed(1)}`;
  if (alpha === undefined) return `oklch(${base})`;
  const safeAlpha = assertFiniteInRange(alpha, "oklch.alpha", 0, 1);
  return `oklch(${base} / ${safeAlpha.toFixed(2)})`;
}

/** 지정 문자열이 5대 직군 ID에 속하는지 화이트리스트로 확인한다. */
export function isStudioSpecializedRoleId(value: unknown): value is StudioSpecializedRoleId {
  return (
    typeof value === "string" &&
    (STUDIO_SPECIALIZED_ROLE_IDS as readonly string[]).includes(value) &&
    Object.prototype.hasOwnProperty.call(STUDIO_ROLE_PROFILES, value)
  );
}

/** 서버 권위 그랜트 리졸버가 주입된 경우 역할·배정 컷을 서버 사실로 바인딩한다(F2). */
export function resolveAuthoritativeActorGrant(params: {
  readonly actorId: unknown;
  readonly claimedRole?: unknown;
  readonly claimedAssignedPanelIds?: unknown;
  readonly resolveActorGrant?: ResolveActorGrantFn;
}): {
  readonly actorId: string;
  readonly roleId: StudioSpecializedRoleId;
  readonly assignedPanelIds?: readonly string[];
} {
  const actorId = assertSafeMachineId(params.actorId, "actorId");
  if (typeof params.resolveActorGrant === "function") {
    const grant = params.resolveActorGrant(actorId);
    if (!grant || grant.actorId !== actorId || !isStudioSpecializedRoleId(grant.roleId)) {
      throw new RoleCockpitError(
        "UNAUTHORIZED_ROLE_ACTION",
        "서버 권한 원장에서 유효한 작업자 그랜트를 확인할 수 없어 차단했습니다.",
      );
    }
    if (params.claimedRole !== undefined && params.claimedRole !== grant.roleId) {
      throw new RoleCockpitError(
        "UNAUTHORIZED_ROLE_ACTION",
        "요청 직군이 서버 권한 원장과 일치하지 않아 요청을 차단했습니다.",
      );
    }
    if (grant.assignedPanelIds !== undefined) {
      if (!Array.isArray(grant.assignedPanelIds)) {
        throw new RoleCockpitError("PANEL_SCOPE_VIOLATION", "서버 배정 컷 목록 형식이 올바르지 않습니다.");
      }
      const authoritativePanels = grant.assignedPanelIds.map((panelId, idx) =>
        assertSafeMachineId(panelId, `grant.assignedPanelIds[${idx}]`),
      );
      if (params.claimedAssignedPanelIds !== undefined) {
        if (!Array.isArray(params.claimedAssignedPanelIds)) {
          throw new RoleCockpitError("PANEL_SCOPE_VIOLATION", "배정 컷 목록은 배열이어야 합니다.");
        }
        const authSet = new Set(authoritativePanels);
        for (const claimed of params.claimedAssignedPanelIds) {
          if (!isSafeMachineId(claimed) || !authSet.has(claimed)) {
            throw new RoleCockpitError(
              "PANEL_SCOPE_VIOLATION",
              "클라이언트가 요청한 배정 컷 범위가 서버 권한 원장을 초과하여 차단했습니다.",
            );
          }
        }
      }
      return { actorId, roleId: grant.roleId, assignedPanelIds: authoritativePanels };
    }
    return { actorId, roleId: grant.roleId };
  }

  if (!isStudioSpecializedRoleId(params.claimedRole)) {
    throw new RoleCockpitError("UNAUTHORIZED_ROLE_ACTION", "등록되지 않은 직군 역할이므로 요청을 차단했습니다.");
  }
  let assignedPanelIds: readonly string[] | undefined;
  if (params.claimedAssignedPanelIds !== undefined) {
    if (!Array.isArray(params.claimedAssignedPanelIds)) {
      throw new RoleCockpitError("PANEL_SCOPE_VIOLATION", "배정 컷 목록은 문자열 배열이어야 합니다.");
    }
    assignedPanelIds = params.claimedAssignedPanelIds.map((panelId, idx) =>
      assertSafeMachineId(panelId, `assignedPanelIds[${idx}]`),
    );
  }
  return { actorId, roleId: params.claimedRole, assignedPanelIds };
}

/** Fail-Closed 역할·권한·배정 컷 접근 검사기(F1·F4·F8). */
export function evaluateRoleCapabilityAccess(params: {
  readonly actorId: string;
  readonly roleId: string;
  readonly capability: RoleCapabilityId;
  readonly targetPanelId?: string;
  readonly assignedPanelIds?: readonly string[];
  readonly scopeCheck?: "enforce" | "role-only";
}): RoleAccessDecision {
  if (!isSafeMachineId(params.actorId)) {
    return {
      allowed: false,
      roleId: String(params.roleId),
      capability: params.capability,
      reasonCode: "INVALID_ACTOR",
      reasonKo: "작업자 식별자가 유효하지 않아 요청을 차단했습니다.",
    };
  }
  if (!isStudioSpecializedRoleId(params.roleId)) {
    return {
      allowed: false,
      roleId: String(params.roleId),
      capability: params.capability,
      reasonCode: "ROLE_UNSUPPORTED",
      reasonKo: "등록되지 않은 직군 역할이므로 요청을 차단했습니다.",
    };
  }
  const profile = assertOwnEnum(STUDIO_ROLE_PROFILES, params.roleId, "roleId");
  if (!profile.allowedCapabilities.includes(params.capability)) {
    return {
      allowed: false,
      roleId: params.roleId,
      capability: params.capability,
      reasonCode: "CAPABILITY_DENIED",
      reasonKo: `${profile.labelKo} 직군에는 해당 작업 권한이 없어 차단했습니다.`,
    };
  }

  const requiresPanelScope =
    PANEL_SCOPED_CAPABILITIES.has(params.capability) && params.scopeCheck !== "role-only";
  if (requiresPanelScope || params.targetPanelId !== undefined) {
    if (params.targetPanelId === undefined || !isSafeMachineId(params.targetPanelId)) {
      return {
        allowed: false,
        roleId: params.roleId,
        capability: params.capability,
        reasonCode: "PANEL_SCOPE_DENIED",
        reasonKo: "컷 단위 권한 검사에 유효한 대상 컷 ID가 누락되어 편집을 차단했습니다.",
      };
    }
    if (requiresPanelScope || params.roleId === "assistant-colorist") {
      if (!Array.isArray(params.assignedPanelIds)) {
        return {
          allowed: false,
          roleId: params.roleId,
          capability: params.capability,
          reasonCode: "PANEL_SCOPE_DENIED",
          reasonKo: "배정 컷 목록이 배열 형식이 아니므로 편집을 차단했습니다.",
        };
      }
      const assigned = new Set(
        params.assignedPanelIds.filter((item): item is string => isSafeMachineId(item)),
      );
      if (!assigned.has(params.targetPanelId)) {
        return {
          allowed: false,
          roleId: params.roleId,
          capability: params.capability,
          reasonCode: "PANEL_SCOPE_DENIED",
          reasonKo: `배정된 컷 목록에 없는 컷(${params.targetPanelId}) 편집을 차단했습니다.`,
        };
      }
    }
  }
  return {
    allowed: true,
    roleId: params.roleId,
    capability: params.capability,
    reasonCode: "AUTHORIZED",
    reasonKo: `${profile.labelKo} 권한 검증을 통과했습니다.`,
  };
}

/** Fail-Closed 권한 검증 실패 시 예외를 발생시킨다. */
export function assertRoleCapabilityAuthorized(params: {
  readonly actorId: string;
  readonly roleId: string;
  readonly capability: RoleCapabilityId;
  readonly targetPanelId?: string;
  readonly assignedPanelIds?: readonly string[];
  readonly scopeCheck?: "enforce" | "role-only";
}): void {
  const decision = evaluateRoleCapabilityAccess(params);
  if (!decision.allowed) {
    const code: RoleCockpitErrorCode =
      decision.reasonCode === "PANEL_SCOPE_DENIED"
        ? "PANEL_SCOPE_VIOLATION"
        : "UNAUTHORIZED_ROLE_ACTION";
    throw new RoleCockpitError(code, decision.reasonKo);
  }
}

export function roundTo(value: number, decimals: number): number {
  const safeValue = assertFiniteInRange(value, "roundTo.value", -1e12, 1e12);
  const factor = 10 ** assertIntegerInRange(decimals, "roundTo.decimals", 0, 6);
  return Math.round(safeValue * factor) / factor;
}
