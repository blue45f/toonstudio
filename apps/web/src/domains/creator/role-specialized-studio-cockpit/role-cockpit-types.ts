/**
 * 5대 비-메인작가 직군(글 작가 · 채색/선화 보조 · PD/편집자 · 식자/현지화 · 배경/3D)
 * 전용 협업·검수 콕핏 타입 계약과 Fable 5.2 Fail-Closed 입력 검증기.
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

export type TargetWebtoonPlatformId = "naver" | "kakao" | "global-scroll";
export type ScriptDialogueLocale = "ko" | "en" | "ja";
export type LocalizationTargetLocale = "en" | "de" | "th" | "ja";
export type CutBeatMood = "action" | "dialogue" | "reveal" | "silence";
export type ManuscriptColorSpace = "sRGB" | "Display-P3" | "CMYK";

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

const FORBIDDEN_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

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

/** 프로토타입 오염 키 및 제어 문자 여부를 검사한다. */
export function isSafeIdentifier(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 128) return false;
  if (FORBIDDEN_OBJECT_KEYS.has(trimmed)) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return true;
}

/** 안전한 식별자를 검증하고 공백이 제거된 문자열을 반환한다. */
export function assertSafeIdentifier(value: unknown, fieldName: string): string {
  if (!isSafeIdentifier(value)) {
    throw new RoleCockpitError(
      "INVALID_IDENTIFIER",
      `${fieldName} 값이 비어 있거나 허용되지 않은 식별자 형식입니다.`,
    );
  }
  return value.trim();
}

/** 모든 수치 입력에 Number.isFinite 및 경계 범위를 강제한다. */
export function assertFiniteInRange(
  value: unknown,
  fieldName: string,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new RoleCockpitError(
      "NON_FINITE_NUMBER",
      `${fieldName} 값은 유한한 숫자여야 합니다.`,
    );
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
    throw new RoleCockpitError(
      "OUT_OF_RANGE",
      `${fieldName} 값(${num})은 정수여야 합니다.`,
    );
  }
  return num;
}

/** OKLCH 색 좌표의 유한성과 물리 범위를 검증한다. */
export function assertValidOklchColor(color: OklchColor, fieldName: string): OklchColor {
  const l = assertFiniteInRange(color.l, `${fieldName}.l`, 0, 1);
  const c = assertFiniteInRange(color.c, `${fieldName}.c`, 0, 0.45);
  const h = assertFiniteInRange(color.h, `${fieldName}.h`, 0, 360);
  return { l, c, h };
}

/** OKLCH 객체를 순수 CSS oklch(...) 문자열로 직렬화한다. */
export function formatOklchColor(color: OklchColor, alpha?: number): string {
  const valid = assertValidOklchColor(color, "oklch");
  const base = `${valid.l.toFixed(3)} ${valid.c.toFixed(3)} ${valid.h.toFixed(1)}`;
  if (alpha === undefined) {
    return `oklch(${base})`;
  }
  const safeAlpha = assertFiniteInRange(alpha, "oklch.alpha", 0, 1);
  return `oklch(${base} / ${safeAlpha.toFixed(2)})`;
}

/** 지정 문자열이 5대 직군 ID에 속하는지 화이트리스트로 확인한다. */
export function isStudioSpecializedRoleId(value: unknown): value is StudioSpecializedRoleId {
  return (
    typeof value === "string" &&
    (STUDIO_SPECIALIZED_ROLE_IDS as readonly string[]).includes(value)
  );
}

/** Fail-Closed 역할·권한·배정 컷 접근 검사기. */
export function evaluateRoleCapabilityAccess(params: {
  readonly actorId: string;
  readonly roleId: string;
  readonly capability: RoleCapabilityId;
  readonly targetPanelId?: string;
  readonly assignedPanelIds?: readonly string[];
}): RoleAccessDecision {
  if (!isSafeIdentifier(params.actorId)) {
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
  const profile = STUDIO_ROLE_PROFILES[params.roleId];
  if (!profile.allowedCapabilities.includes(params.capability)) {
    return {
      allowed: false,
      roleId: params.roleId,
      capability: params.capability,
      reasonCode: "CAPABILITY_DENIED",
      reasonKo: `${profile.labelKo} 직군에는 해당 작업 권한이 없어 차단했습니다.`,
    };
  }
  if (params.targetPanelId !== undefined) {
    if (!isSafeIdentifier(params.targetPanelId)) {
      return {
        allowed: false,
        roleId: params.roleId,
        capability: params.capability,
        reasonCode: "PANEL_SCOPE_DENIED",
        reasonKo: "대상 컷 식별자가 유효하지 않아 편집을 차단했습니다.",
      };
    }
    if (params.roleId === "assistant-colorist") {
      const assigned = new Set(params.assignedPanelIds ?? []);
      if (!assigned.has(params.targetPanelId.trim())) {
        return {
          allowed: false,
          roleId: params.roleId,
          capability: params.capability,
          reasonCode: "PANEL_SCOPE_DENIED",
          reasonKo: `배정된 컷 목록에 없는 컷(${params.targetPanelId.trim()}) 편집을 차단했습니다.`,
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
