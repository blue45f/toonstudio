/**
 * 보조 작가 화풍 보정(OKLCH ΔE · 2/3단 셀 명암 · 선 굵기 · 배정 컷 가드) 및
 * 식자/현지화(다국어 팽창 안전 박스) · 배경/3D(카메라 FOV · 지평선 · 광원 방위각) 핸드오프 검수 엔진.
 */

import {
  RoleCockpitError,
  assertFiniteInRange,
  assertIntegerInRange,
  assertOwnEnum,
  assertSafeIdentifier,
  assertSafeMachineId,
  assertValidOklchColor,
  evaluateRoleCapabilityAccess,
  formatOklchColor,
  resolveAuthoritativeActorGrant,
  roundTo,
  type AssistantStyleRoleSlot,
  type LocalizationTargetLocale,
  type OklchColor,
  type ResolveActorGrantFn,
  type StudioSpecializedRoleId,
} from "./role-cockpit-types";

export interface MainArtistStyleAnchor {
  readonly paletteName: string;
  readonly skinBase: OklchColor;
  readonly hairBase: OklchColor;
  readonly accentBase: OklchColor;
  readonly celShadowStops: 2 | 3;
  readonly shadowLuminanceDropRatio: number;
  readonly shadowChromaShift: number;
  readonly lineWidthPx: number;
  readonly maxAllowedDeltaE: number;
  readonly maxAllowedLineWidthDriftPx?: number;
}

export interface AssistantPanelStyleSubmission {
  readonly panelId: string;
  readonly roleSlot: AssistantStyleRoleSlot;
  readonly appliedBaseColor: OklchColor;
  readonly appliedShadowColor: OklchColor;
  readonly observedCelStops: number;
  readonly observedLineWidthPx: number;
}

export interface AssistantStyleAssistInput {
  readonly assistantActorId: string;
  readonly actorRole: StudioSpecializedRoleId | string;
  readonly assignedPanelIds: readonly string[];
  readonly resolveActorGrant?: ResolveActorGrantFn;
  readonly mainArtistAnchor: MainArtistStyleAnchor;
  readonly submissions: readonly AssistantPanelStyleSubmission[];
}

export interface AssistantCorrectionCommand {
  readonly kind:
    | "shift-base-oklch"
    | "rebalance-cel-shadow"
    | "normalize-cel-stops"
    | "rescale-line-weight";
  readonly panelId: string;
  readonly summaryKo: string;
  readonly targetOklch?: OklchColor;
  readonly targetOklchCss?: string;
  readonly targetNumber?: number;
}

export interface AssistantPanelStyleAudit {
  readonly panelId: string;
  readonly accessStatus: "authorized" | "blocked-out-of-scope";
  readonly accessReasonKo: string;
  readonly roleSlot: AssistantStyleRoleSlot;
  readonly deltaEOk: number;
  readonly deltaE100: number;
  readonly shadowDropError: number;
  readonly celStopsMatched: boolean;
  readonly lineWidthDriftPx: number;
  readonly status: "matched" | "needs-correction" | "blocked";
  readonly correctionCommands: readonly AssistantCorrectionCommand[];
}

export interface AssistantStyleAssistResult {
  readonly assistantActorId: string;
  readonly paletteName: string;
  readonly assignedPanelCount: number;
  readonly authorizedPanelCount: number;
  readonly blockedPanelIds: readonly string[];
  readonly hasUnauthorizedPanelAttempt: boolean;
  readonly canApplyBatch: boolean;
  readonly averageDeltaEOk: number;
  readonly panelAudits: readonly AssistantPanelStyleAudit[];
  readonly totalCorrectionCommands: number;
}

export interface LetteringExpansionCheckInput {
  readonly cutId: string;
  readonly balloonId: string;
  readonly sourceKoreanText: string;
  readonly boxWidthPx: number;
  readonly boxHeightPx: number;
  readonly fontSizePx: number;
  readonly lineHeightRatio: number;
  readonly paddingPx: number;
  readonly targetLocales: readonly LocalizationTargetLocale[];
}

export interface Bg3dSceneConsistencyAnchor {
  readonly sceneId: string;
  readonly referenceFovDeg: number;
  readonly referenceHorizonRatio: number;
  readonly referenceLightAzimuthDeg: number;
  readonly maxFovDriftDeg?: number;
  readonly maxHorizonDriftRatio?: number;
  readonly maxLightAzimuthDriftDeg?: number;
}

export interface Bg3dCutShotInput {
  readonly cutId: string;
  readonly shotLabel: string;
  readonly cameraFovDeg: number;
  readonly horizonRatio: number;
  readonly lightAzimuthDeg: number;
  readonly focalPlaneMeters: number;
}

export interface LetteringAndBg3dHandoffInput {
  readonly actorId: string;
  readonly actorRole: StudioSpecializedRoleId | string;
  readonly resolveActorGrant?: ResolveActorGrantFn;
  readonly letteringChecks: readonly LetteringExpansionCheckInput[];
  readonly bg3dSceneAnchor: Bg3dSceneConsistencyAnchor;
  readonly bg3dCutShots: readonly Bg3dCutShotInput[];
}

export interface LocalizedSafeBoxProjection {
  readonly locale: LocalizationTargetLocale;
  readonly expansionRatio: number;
  readonly projectedLines: number;
  readonly requiredHeightPx: number;
  readonly overflowPx: number;
  readonly status: "safe" | "tight" | "overflow";
  readonly recommendedBoxHeightPx: number;
  readonly recommendedFontSizePx: number;
}

export interface LetteringBalloonAudit {
  readonly cutId: string;
  readonly balloonId: string;
  readonly sourceCharCount: number;
  readonly hasLocaleOverflow: boolean;
  readonly projections: readonly LocalizedSafeBoxProjection[];
}

export interface Bg3dCutConsistencyAudit {
  readonly cutId: string;
  readonly shotLabel: string;
  readonly fovDriftDeg: number;
  readonly horizonDriftRatio: number;
  readonly lightAzimuthDriftDeg: number;
  readonly status: "aligned" | "minor-drift" | "mismatch";
  readonly issuesKo: readonly string[];
  readonly snapCorrection: {
    readonly targetFovDeg: number;
    readonly targetHorizonRatio: number;
    readonly targetLightAzimuthDeg: number;
  };
}

export interface LetteringAndBg3dHandoffResult {
  readonly sceneId: string;
  readonly letteringAudits: readonly LetteringBalloonAudit[];
  readonly totalLetteringOverflows: number;
  readonly bg3dAudits: readonly Bg3dCutConsistencyAudit[];
  readonly totalBg3dMismatches: number;
  readonly handoffReady: boolean;
}

const LOCALIZATION_EXPANSION_TABLE: Readonly<
  Record<LocalizationTargetLocale, { readonly widthFactor: number; readonly verticalLineBoost: number }>
> = Object.freeze({
  en: Object.freeze({ widthFactor: 1.28, verticalLineBoost: 1.0 }),
  de: Object.freeze({ widthFactor: 1.44, verticalLineBoost: 1.02 }),
  th: Object.freeze({ widthFactor: 1.34, verticalLineBoost: 1.18 }),
  ja: Object.freeze({ widthFactor: 1.12, verticalLineBoost: 1.04 }),
});

/** 문자 코드 포인트별 시각적 폭 계수를 계산한다. */
export function measureCodePointWidthFactor(code: number): number {
  if (code === 0x20 || code === 0x09) return 0.3;
  if (
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x3130 && code <= 0x318f)
  ) {
    return 1.0;
  }
  if (
    (code >= 0x3040 && code <= 0x30ff) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xff00 && code <= 0xffef)
  ) {
    return 1.02;
  }
  if (code >= 0x0e31 && code <= 0x0e4e && code !== 0x0e32 && code !== 0x0e33) return 0.08;
  if (code >= 0x0e00 && code <= 0x0e7f) return 0.66;
  if (code >= 0x41 && code <= 0x5a) return 0.64;
  if ((code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39)) return 0.54;
  return 0.44;
}

/** 말풍선 유효 폭 기준 문단 개행을 보존하며 줄 수와 가중 글자 단위를 계산한다. */
export function estimateWrappedLinesAndGlyphUnits(
  text: string,
  usableWidthPx: number,
  fontSizePx: number,
  localeScale: number,
): { readonly lines: number; readonly weightedGlyphUnits: number; readonly charCount: number } {
  const paragraphs = text.replace(/\r\n/gu, "\n").split("\n");
  let totalLines = 0;
  let weightedGlyphUnits = 0;
  let charCount = 0;

  for (const paragraph of paragraphs) {
    if (paragraph.length === 0) {
      totalLines += 1;
      continue;
    }
    let currentLinePx = 0;
    let paragraphLines = 1;
    for (let i = 0; i < paragraph.length; i += 1) {
      const factor = measureCodePointWidthFactor(paragraph.charCodeAt(i)) * localeScale;
      const charPx = factor * fontSizePx;
      weightedGlyphUnits += factor;
      charCount += 1;
      if (currentLinePx + charPx > usableWidthPx && currentLinePx > 0) {
        paragraphLines += 1;
        currentLinePx = charPx;
      } else {
        currentLinePx += charPx;
      }
    }
    totalLines += paragraphLines;
  }

  return {
    lines: Math.max(1, totalLines),
    weightedGlyphUnits: roundTo(weightedGlyphUnits, 2),
    charCount,
  };
}

/** 두 OKLCH 색상의 지각적 OKLab 유클리드 거리(ΔE_OK)를 계산한다. */
export function computeOklchDeltaE(left: OklchColor, right: OklchColor): number {
  const a = assertValidOklchColor(left, "deltaE.left");
  const b = assertValidOklchColor(right, "deltaE.right");
  const radA = (a.h * Math.PI) / 180;
  const radB = (b.h * Math.PI) / 180;
  const dL = a.l - b.l;
  const dA = a.c * Math.cos(radA) - b.c * Math.cos(radB);
  const dB = a.c * Math.sin(radA) - b.c * Math.sin(radB);
  return roundTo(Math.sqrt(dL * dL + dA * dA + dB * dB), 4);
}

/** 원형 각도(0~360°) 사이의 최단 각도 오차(0~180°)를 계산한다. */
export function computeCircularAngleDriftDeg(angleA: number, angleB: number): number {
  const a = assertFiniteInRange(angleA, "angleA", -360, 720);
  const b = assertFiniteInRange(angleB, "angleB", -360, 720);
  const raw = ((((a - b) % 360) + 540) % 360) - 180;
  return roundTo(Math.abs(raw), 2);
}

/** 메인 작가 OKLCH 앵커 기준 밑색/명암 이탈 ΔE와 즉시 보정 명령을 생성하고 미배정 컷 편집을 차단한다. */
export function buildAssistantStyleAssistPlan(
  input: AssistantStyleAssistInput,
): AssistantStyleAssistResult {
  const grant = resolveAuthoritativeActorGrant({
    actorId: input.assistantActorId,
    claimedRole: input.actorRole,
    claimedAssignedPanelIds: input.assignedPanelIds,
    resolveActorGrant: input.resolveActorGrant,
  });
  const assistantActorId = grant.actorId;
  const paletteName = assertSafeIdentifier(input.mainArtistAnchor.paletteName, "paletteName");
  const skinBase = assertValidOklchColor(input.mainArtistAnchor.skinBase, "anchor.skinBase");
  const hairBase = assertValidOklchColor(input.mainArtistAnchor.hairBase, "anchor.hairBase");
  const accentBase = assertValidOklchColor(input.mainArtistAnchor.accentBase, "anchor.accentBase");
  const shadowDropRatio = assertFiniteInRange(input.mainArtistAnchor.shadowLuminanceDropRatio, "anchor.shadowLuminanceDropRatio", 0.05, 0.55);
  const shadowChromaShift = assertFiniteInRange(input.mainArtistAnchor.shadowChromaShift, "anchor.shadowChromaShift", -0.2, 0.2);
  const anchorLineWidthPx = assertFiniteInRange(input.mainArtistAnchor.lineWidthPx, "anchor.lineWidthPx", 0.4, 24);
  const maxAllowedDeltaE = assertFiniteInRange(input.mainArtistAnchor.maxAllowedDeltaE, "anchor.maxAllowedDeltaE", 0.005, 0.5);
  const maxLineDriftPx = assertFiniteInRange(input.mainArtistAnchor.maxAllowedLineWidthDriftPx ?? 0.35, "anchor.maxAllowedLineWidthDriftPx", 0.05, 4);

  if (input.mainArtistAnchor.celShadowStops !== 2 && input.mainArtistAnchor.celShadowStops !== 3) {
    throw new RoleCockpitError("OUT_OF_RANGE", "셀 명암 단수는 2단 또는 3단만 허용됩니다.");
  }

  const assignedPanelList = [...new Set(grant.assignedPanelIds ?? [])];

  // 역할 수준 사전 검증은 scopeCheck: "role-only"를 명시한다(F1).
  const baseAccess = evaluateRoleCapabilityAccess({
    actorId: assistantActorId,
    roleId: grant.roleId,
    capability: "paint-assigned-panels",
    scopeCheck: "role-only",
  });
  if (!baseAccess.allowed) {
    throw new RoleCockpitError("UNAUTHORIZED_ROLE_ACTION", baseAccess.reasonKo);
  }

  const anchorBySlot: Readonly<Record<AssistantStyleRoleSlot, OklchColor>> = {
    skin: skinBase,
    hair: hairBase,
    accent: accentBase,
  };

  const panelAudits: AssistantPanelStyleAudit[] = [];
  const blockedPanelIds: string[] = [];
  let deltaSum = 0;
  let authorizedPanelCount = 0;
  let totalCorrectionCommands = 0;

  for (const sub of input.submissions) {
    const panelId = assertSafeMachineId(sub.panelId, "submission.panelId");
    const anchorColor = assertOwnEnum(anchorBySlot, sub.roleSlot, `${panelId}.roleSlot`);
    const appliedBase = assertValidOklchColor(sub.appliedBaseColor, `${panelId}.appliedBaseColor`);
    const appliedShadow = assertValidOklchColor(sub.appliedShadowColor, `${panelId}.appliedShadowColor`);
    const observedCelStops = assertIntegerInRange(sub.observedCelStops, `${panelId}.observedCelStops`, 1, 6);
    const observedLineWidthPx = assertFiniteInRange(sub.observedLineWidthPx, `${panelId}.observedLineWidthPx`, 0.2, 36);

    const panelAccess = evaluateRoleCapabilityAccess({
      actorId: assistantActorId,
      roleId: grant.roleId,
      capability: "paint-assigned-panels",
      targetPanelId: panelId,
      assignedPanelIds: assignedPanelList,
    });

    if (!panelAccess.allowed) {
      blockedPanelIds.push(panelId);
      panelAudits.push({
        panelId,
        accessStatus: "blocked-out-of-scope",
        accessReasonKo: panelAccess.reasonKo,
        roleSlot: sub.roleSlot,
        deltaEOk: 0,
        deltaE100: 0,
        shadowDropError: 0,
        celStopsMatched: false,
        lineWidthDriftPx: 0,
        status: "blocked",
        correctionCommands: [],
      });
      continue;
    }

    authorizedPanelCount += 1;
    const deltaEOk = computeOklchDeltaE(anchorColor, appliedBase);
    const deltaE100 = roundTo(deltaEOk * 100, 2);
    deltaSum += deltaEOk;

    const expectedShadow: OklchColor = {
      l: roundTo(Math.max(0.05, anchorColor.l - shadowDropRatio), 3),
      c: roundTo(Math.min(0.4, Math.max(0, anchorColor.c + shadowChromaShift)), 3),
      h: anchorColor.h,
    };
    const shadowDropError = roundTo(Math.abs(appliedBase.l - appliedShadow.l - shadowDropRatio), 3);
    const celStopsMatched = observedCelStops === input.mainArtistAnchor.celShadowStops;
    const lineWidthDriftPx = roundTo(Math.abs(observedLineWidthPx - anchorLineWidthPx), 2);

    const commands: AssistantCorrectionCommand[] = [];
    if (deltaEOk > maxAllowedDeltaE) {
      commands.push({
        kind: "shift-base-oklch",
        panelId,
        summaryKo: `밑색 ΔE ${deltaE100} 이탈 → 메인 기준 ${formatOklchColor(anchorColor)}로 즉시 보정`,
        targetOklch: anchorColor,
        targetOklchCss: formatOklchColor(anchorColor),
      });
    }
    if (shadowDropError > 0.045) {
      commands.push({
        kind: "rebalance-cel-shadow",
        panelId,
        summaryKo: `셀 명암 낙차 오차 ${shadowDropError} → 그림자 톤 ${formatOklchColor(expectedShadow)} 적용`,
        targetOklch: expectedShadow,
        targetOklchCss: formatOklchColor(expectedShadow),
      });
    }
    if (!celStopsMatched) {
      commands.push({
        kind: "normalize-cel-stops",
        panelId,
        summaryKo: `셀 명암 ${observedCelStops}단 → 작품 기준 ${input.mainArtistAnchor.celShadowStops}단으로 통일`,
        targetNumber: input.mainArtistAnchor.celShadowStops,
      });
    }
    if (lineWidthDriftPx > maxLineDriftPx) {
      commands.push({
        kind: "rescale-line-weight",
        panelId,
        summaryKo: `선화 굵기 ${observedLineWidthPx}px → 메인 기준 ${anchorLineWidthPx}px로 보정`,
        targetNumber: anchorLineWidthPx,
      });
    }

    totalCorrectionCommands += commands.length;
    panelAudits.push({
      panelId,
      accessStatus: "authorized",
      accessReasonKo: panelAccess.reasonKo,
      roleSlot: sub.roleSlot,
      deltaEOk,
      deltaE100,
      shadowDropError,
      celStopsMatched,
      lineWidthDriftPx,
      status: commands.length === 0 ? "matched" : "needs-correction",
      correctionCommands: commands,
    });
  }

  return {
    assistantActorId,
    paletteName,
    assignedPanelCount: assignedPanelList.length,
    authorizedPanelCount,
    blockedPanelIds,
    hasUnauthorizedPanelAttempt: blockedPanelIds.length > 0,
    canApplyBatch: blockedPanelIds.length === 0 && authorizedPanelCount > 0,
    averageDeltaEOk: authorizedPanelCount === 0 ? 0 : roundTo(deltaSum / authorizedPanelCount, 4),
    panelAudits,
    totalCorrectionCommands,
  };
}

/** 식자·번역 다국어 텍스트 팽창 안전 박스와 배경·3D 카메라/지평선/광원 일관성을 검수한다(F4·F5·F11). */
export function auditLetteringAndBg3dHandoff(
  input: LetteringAndBg3dHandoffInput,
): LetteringAndBg3dHandoffResult {
  const grant = resolveAuthoritativeActorGrant({
    actorId: input.actorId,
    claimedRole: input.actorRole,
    resolveActorGrant: input.resolveActorGrant,
  });
  const canLetter = evaluateRoleCapabilityAccess({
    actorId: grant.actorId,
    roleId: grant.roleId,
    capability: "edit-localized-lettering",
  }).allowed;
  const canBg3d = evaluateRoleCapabilityAccess({
    actorId: grant.actorId,
    roleId: grant.roleId,
    capability: "edit-bg3d-camera-lighting",
  }).allowed;
  const isPd = evaluateRoleCapabilityAccess({
    actorId: grant.actorId,
    roleId: grant.roleId,
    capability: "review-multi-title-dashboard",
  }).allowed;

  if (!canLetter && !canBg3d && !isPd) {
    throw new RoleCockpitError(
      "UNAUTHORIZED_ROLE_ACTION",
      "식자·현지화, 배경·3D 또는 PD 직군만 핸드오프 검수를 실행할 수 있습니다.",
    );
  }
  if (input.letteringChecks.length > 0 && !canLetter && !isPd) {
    throw new RoleCockpitError(
      "UNAUTHORIZED_ROLE_ACTION",
      "식자·현지화 또는 PD 직군만 다국어 식자 안전 박스 검수를 승인할 수 있습니다.",
    );
  }
  if (input.bg3dCutShots.length > 0 && !canBg3d && !isPd) {
    throw new RoleCockpitError(
      "UNAUTHORIZED_ROLE_ACTION",
      "배경·3D 또는 PD 직군만 카메라·지평선·광원 일관성 검수를 승인할 수 있습니다.",
    );
  }

  const sceneId = assertSafeMachineId(input.bg3dSceneAnchor.sceneId, "bg3dSceneAnchor.sceneId");
  const refFov = assertFiniteInRange(input.bg3dSceneAnchor.referenceFovDeg, "referenceFovDeg", 12, 140);
  const refHorizon = assertFiniteInRange(input.bg3dSceneAnchor.referenceHorizonRatio, "referenceHorizonRatio", 0.05, 0.95);
  const refAzimuth = assertFiniteInRange(input.bg3dSceneAnchor.referenceLightAzimuthDeg, "referenceLightAzimuthDeg", 0, 360);
  const maxFovDrift = assertFiniteInRange(input.bg3dSceneAnchor.maxFovDriftDeg ?? 6, "maxFovDriftDeg", 0.5, 45);
  const maxHorizonDrift = assertFiniteInRange(input.bg3dSceneAnchor.maxHorizonDriftRatio ?? 0.08, "maxHorizonDriftRatio", 0.01, 0.4);
  const maxAzimuthDrift = assertFiniteInRange(input.bg3dSceneAnchor.maxLightAzimuthDriftDeg ?? 18, "maxLightAzimuthDriftDeg", 1, 90);

  let totalLetteringOverflows = 0;
  const letteringAudits: LetteringBalloonAudit[] = [];

  for (const check of input.letteringChecks) {
    const cutId = assertSafeMachineId(check.cutId, "lettering.cutId");
    const balloonId = assertSafeMachineId(check.balloonId, "lettering.balloonId");
    if (!Array.isArray(check.targetLocales) || check.targetLocales.length === 0) {
      throw new RoleCockpitError(
        "INVALID_INPUT",
        `식자 검수(${balloonId})의 대상 언어 목록(targetLocales)이 비어 있습니다.`,
      );
    }
    const boxWidthPx = assertFiniteInRange(check.boxWidthPx, `${balloonId}.boxWidthPx`, 48, 1800);
    const boxHeightPx = assertFiniteInRange(check.boxHeightPx, `${balloonId}.boxHeightPx`, 36, 2400);
    const fontSizePx = assertFiniteInRange(check.fontSizePx, `${balloonId}.fontSizePx`, 10, 96);
    const lineHeightRatio = assertFiniteInRange(check.lineHeightRatio, `${balloonId}.lineHeightRatio`, 1.0, 2.6);
    const paddingPx = assertFiniteInRange(check.paddingPx, `${balloonId}.paddingPx`, 0, 120);

    const usableWidthPx = boxWidthPx - paddingPx * 2;
    const usableHeightPx = boxHeightPx - paddingPx * 2;
    if (usableWidthPx < fontSizePx || usableHeightPx < fontSizePx) {
      throw new RoleCockpitError(
        "OUT_OF_RANGE",
        `현지화 안전 박스(${balloonId}) 유효 크기가 글자 크기보다 작습니다.`,
      );
    }

    const baseMeasured = estimateWrappedLinesAndGlyphUnits(check.sourceKoreanText, usableWidthPx, fontSizePx, 1.0);
    let hasLocaleOverflow = false;
    const projections: LocalizedSafeBoxProjection[] = [];

    for (const locale of check.targetLocales) {
      const profile = assertOwnEnum(LOCALIZATION_EXPANSION_TABLE, locale, `${balloonId}.targetLocales`);
      // 문단 개행을 반영해 로케일별 팽창 계수로 실제 줄 수를 산출한다(F11).
      const projectedMeasured = estimateWrappedLinesAndGlyphUnits(
        check.sourceKoreanText,
        usableWidthPx,
        fontSizePx,
        profile.widthFactor,
      );
      const projectedLines = projectedMeasured.lines;
      const effectiveLinePx = fontSizePx * lineHeightRatio * profile.verticalLineBoost;
      const requiredHeightPx = roundTo(projectedLines * effectiveLinePx, 1);
      const overflowPx = roundTo(Math.max(0, requiredHeightPx - usableHeightPx), 1);

      let status: LocalizedSafeBoxProjection["status"] = "safe";
      if (overflowPx > 0) {
        status = "overflow";
        hasLocaleOverflow = true;
        totalLetteringOverflows += 1;
      } else if (requiredHeightPx / usableHeightPx > 0.85) {
        status = "tight";
      }

      const fitScale = overflowPx > 0 ? Math.sqrt(usableHeightPx / requiredHeightPx) : 1;
      const recommendedFontSizePx = roundTo(Math.min(fontSizePx, Math.max(10, fontSizePx * fitScale)), 1);
      projections.push({
        locale,
        expansionRatio: profile.widthFactor,
        projectedLines,
        requiredHeightPx,
        overflowPx,
        status,
        recommendedBoxHeightPx: Math.ceil(requiredHeightPx + paddingPx * 2 + effectiveLinePx * 0.25),
        recommendedFontSizePx,
      });
    }

    letteringAudits.push({
      cutId,
      balloonId,
      sourceCharCount: baseMeasured.charCount,
      hasLocaleOverflow,
      projections,
    });
  }

  let totalBg3dMismatches = 0;
  const bg3dAudits: Bg3dCutConsistencyAudit[] = [];

  for (const shot of input.bg3dCutShots) {
    const cutId = assertSafeMachineId(shot.cutId, "bg3d.cutId");
    const shotLabel = assertSafeIdentifier(shot.shotLabel, `${cutId}.shotLabel`);
    const cameraFovDeg = assertFiniteInRange(shot.cameraFovDeg, `${cutId}.cameraFovDeg`, 12, 140);
    const horizonRatio = assertFiniteInRange(shot.horizonRatio, `${cutId}.horizonRatio`, 0.05, 0.95);
    const lightAzimuthDeg = assertFiniteInRange(shot.lightAzimuthDeg, `${cutId}.lightAzimuthDeg`, 0, 360);
    assertFiniteInRange(shot.focalPlaneMeters, `${cutId}.focalPlaneMeters`, 0.1, 2000);

    const fovDriftDeg = roundTo(Math.abs(cameraFovDeg - refFov), 2);
    const horizonDriftRatio = roundTo(Math.abs(horizonRatio - refHorizon), 3);
    const lightAzimuthDriftDeg = computeCircularAngleDriftDeg(lightAzimuthDeg, refAzimuth);

    const issuesKo: string[] = [];
    if (fovDriftDeg > maxFovDrift) {
      issuesKo.push(`화각(FOV) 편차 ${fovDriftDeg}°가 허용치(${maxFovDrift}°)를 초과했습니다.`);
    }
    if (horizonDriftRatio > maxHorizonDrift) {
      issuesKo.push(`지평선 높이 편차 ${Math.round(horizonDriftRatio * 100)}%가 기준(${Math.round(maxHorizonDrift * 100)}%)을 초과했습니다.`);
    }
    if (lightAzimuthDriftDeg > maxAzimuthDrift) {
      issuesKo.push(`광원 방위각 편차 ${lightAzimuthDriftDeg}°가 기준(${maxAzimuthDrift}°)을 초과했습니다.`);
    }

    let status: Bg3dCutConsistencyAudit["status"] = "aligned";
    if (issuesKo.length > 0) {
      status = "mismatch";
      totalBg3dMismatches += 1;
    } else if (
      fovDriftDeg > maxFovDrift * 0.6 ||
      horizonDriftRatio > maxHorizonDrift * 0.6 ||
      lightAzimuthDriftDeg > maxAzimuthDrift * 0.6
    ) {
      status = "minor-drift";
    }

    bg3dAudits.push({
      cutId,
      shotLabel,
      fovDriftDeg,
      horizonDriftRatio,
      lightAzimuthDriftDeg,
      status,
      issuesKo,
      snapCorrection: {
        targetFovDeg: refFov,
        targetHorizonRatio: refHorizon,
        targetLightAzimuthDeg: refAzimuth,
      },
    });
  }

  const auditedCount = letteringAudits.length + bg3dAudits.length;
  return {
    sceneId,
    letteringAudits,
    totalLetteringOverflows,
    bg3dAudits,
    totalBg3dMismatches,
    handoffReady: auditedCount > 0 && totalLetteringOverflows === 0 && totalBg3dMismatches === 0,
  };
}
