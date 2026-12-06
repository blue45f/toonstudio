/**
 * Live BG3D 5-Lens Web3D Director Choreography Bridge (`studio-bg3d-5lens-choreography-bridge.ts`).
 *
 * Pure deterministic mapper translating `(lensId, archetypeId, cameraShotCode)` into live
 * BG3D viewport commands (`StudioBg3dCameraSettings`, `StudioBg3dSixPassLtSettings`, cel-shade
 * contour profile) and evaluating live `proSuiteRuntime.sceneSummary` against `desktop-hero@1`
 * and `mobile-hero@1` budgets without fabricating metrics when no scene is loaded.
 */
import type { CoreLensId } from "../fresh-ideas/fresh-ideas-contracts";
import type { StoryboardCameraShotCode } from "../fresh-ideas/fresh-ideas-storyboard-blueprints";
import type { FreshIdeaLensId } from "./studio-bg3d-fresh-ideas-verify-ai";
import type { StudioBg3dProductionSceneSummary } from "./studio-bg3d-production-workflow";
import type {
  StudioBg3dCameraSettings,
  StudioBg3dSixPassLtSettings,
  StudioBg3dVec3,
} from "./studio-bg3d-scene-document-types";
import type { WebtoonCutArchetypeId } from "./studio-bg3d-shot-continuity-linked-ink";

export type Bg3dDirectorFocalLengthMm = 18 | 35 | 50 | 85;
export type Bg3dDirectorShotCodeInput = StoryboardCameraShotCode | "WIDE";

export const BG3D_SCENE_MEASUREMENT_PENDING_TAG =
  "[측정 필요: 3D 장면 로드 후 실측]";

export const GLB_HERO_BUDGET_TARGETS = Object.freeze({
  desktopHero: Object.freeze({
    profileId: "desktop-hero@1" as const,
    maxNodes: 256,
    maxModels: 24,
    maxAttachments: 16,
  }),
  mobileHero: Object.freeze({
    profileId: "mobile-hero@1" as const,
    maxNodes: 96,
    maxModels: 8,
    maxAttachments: 8,
  }),
});

export interface Bg3dFiveLensChoreographyInput {
  readonly lensId: FreshIdeaLensId | CoreLensId | string;
  readonly archetypeId: WebtoonCutArchetypeId;
  readonly cameraShotCode?: Bg3dDirectorShotCodeInput | null;
  readonly sceneSummary?: StudioBg3dProductionSceneSummary | null;
  readonly baseCamera?: StudioBg3dCameraSettings | null;
}

export interface Bg3dCelShadeLineProfile {
  readonly silhouetteSeparationRatio: number;
  readonly contourThicknessPx: number;
  readonly toneBandLevels: number;
  readonly lineArtPreviewEnabled: boolean;
}

export type Bg3dGlbBudgetAuditStatus =
  | "pending"
  | "pass"
  | "desktop-only"
  | "over-budget";

export interface Bg3dGlbBudgetAudit {
  readonly status: Bg3dGlbBudgetAuditStatus;
  readonly sceneLoaded: boolean;
  readonly nodeCount: number | null;
  readonly visibleNodeCount: number | null;
  readonly modelNodeCount: number | null;
  readonly primitiveNodeCount: number | null;
  readonly attachmentCount: number | null;
  readonly desktopHeroPassed: boolean | null;
  readonly mobileHeroPassed: boolean | null;
  readonly summaryKo: string;
  readonly summaryEn: string;
}

export interface Bg3dFiveLensChoreographyPlan {
  readonly lensId: FreshIdeaLensId;
  readonly archetypeId: WebtoonCutArchetypeId;
  readonly resolvedShotCode: StoryboardCameraShotCode;
  readonly focalLengthMm: Bg3dDirectorFocalLengthMm;
  readonly dutchRollDeg: number;
  readonly camera: StudioBg3dCameraSettings;
  readonly sixPassLt: Partial<StudioBg3dSixPassLtSettings>;
  readonly celShadeProfile: Bg3dCelShadeLineProfile;
  readonly glbBudgetAudit: Bg3dGlbBudgetAudit;
  readonly choreographySummaryKo: string;
  readonly choreographySummaryEn: string;
}

const DEFAULT_SIX_PASS_LT: StudioBg3dSixPassLtSettings = Object.freeze({
  version: 1,
  shadowOpacity: 0.56,
  depthFogOpacity: 0.28,
  fogNearMeters: 5.0,
  fogFarMeters: 26.0,
  fogTintHex: "#dde4ec",
});

const LENS_LABELS_KO: Readonly<Record<FreshIdeaLensId, string>> = Object.freeze({
  "contrarian-take": "역발상 컷",
  "personal-story-hook": "현장 공감 컷",
  "data-evidence-angle": "근거·구조 컷",
  "practical-playbook": "실전 절차 컷",
  "what-they-missed": "히든 디테일 컷",
});

const LENS_LABELS_EN: Readonly<Record<FreshIdeaLensId, string>> = Object.freeze({
  "contrarian-take": "Contrarian Cut",
  "personal-story-hook": "Personal Hook Cut",
  "data-evidence-angle": "Evidence Framing",
  "practical-playbook": "Playbook Framing",
  "what-they-missed": "Hidden Detail Cut",
});

const ARCHETYPE_LABELS_KO: Readonly<Record<WebtoonCutArchetypeId, string>> = Object.freeze({
  "dialogue-medium": "일상 대화·미디엄",
  "emotion-closeup": "감정 클로즈업·회상",
  "rofan-salon-closeup": "로판 연회·1.35px 세공",
  "action-impact": "액션 타격·클라이맥스",
  "horror-pressure": "호러·심리적 압박",
});

const ARCHETYPE_LABELS_EN: Readonly<Record<WebtoonCutArchetypeId, string>> = Object.freeze({
  "dialogue-medium": "Dialogue Medium",
  "emotion-closeup": "Emotion Close-Up",
  "rofan-salon-closeup": "Salon Fine-Ink Close-Up",
  "action-impact": "Action Impact Climax",
  "horror-pressure": "Horror Pressure",
});

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * 35mm 풀프레임 센서 세로 24mm 기준 초점거리(mm) → 정확한 수직 화각(fovDegrees) 변환.
 */
export function focalLengthMmToVerticalFovDeg(
  focalLengthMm: Bg3dDirectorFocalLengthMm,
): number {
  const sensorHeightMm = 24;
  const radians = 2 * Math.atan(sensorHeightMm / (2 * focalLengthMm));
  return roundTo((radians * 180) / Math.PI, 1);
}

/**
 * 더치 롤 각도(도)를 정규화된 카메라 up 단위 벡터로 변환한다.
 */
export function computeDutchRollUpVector(dutchRollDeg: number): StudioBg3dVec3 {
  const rad = (dutchRollDeg * Math.PI) / 180;
  const x = Math.sin(rad);
  const y = Math.cos(rad);
  const len = Math.hypot(x, y);
  if (len < 1e-8) return Object.freeze([0, 1, 0]);
  return Object.freeze([roundTo(x / len, 4), roundTo(y / len, 4), 0]);
}

function normalizeLensId(raw: string): FreshIdeaLensId {
  switch (raw) {
    case "contrarian-take":
    case "personal-story-hook":
    case "data-evidence-angle":
    case "practical-playbook":
    case "what-they-missed":
      return raw;
    default:
      return "contrarian-take";
  }
}

function normalizeShotCode(
  shotCode: Bg3dDirectorShotCodeInput | null | undefined,
  archetypeId: WebtoonCutArchetypeId,
  lensId: FreshIdeaLensId,
): StoryboardCameraShotCode {
  if (shotCode === "WIDE") return "WS";
  if (shotCode) return shotCode;
  if (archetypeId === "action-impact") return "LOW";
  if (archetypeId === "horror-pressure") return "ECU";
  if (archetypeId === "emotion-closeup") return "CU";
  if (archetypeId === "rofan-salon-closeup") return "MCU";
  if (lensId === "contrarian-take") return "LOW";
  if (lensId === "data-evidence-angle") return "HIGH";
  if (lensId === "what-they-missed") return "CU";
  if (lensId === "personal-story-hook") return "MCU";
  return "MS";
}

function resolveFocalLengthMm(
  shotCode: StoryboardCameraShotCode,
  archetypeId: WebtoonCutArchetypeId,
  lensId: FreshIdeaLensId,
  explicitShot: boolean,
): Bg3dDirectorFocalLengthMm {
  if (explicitShot) {
    switch (shotCode) {
      case "EWS":
      case "WS":
      case "LOW":
        return 18;
      case "MS":
      case "OTS":
      case "HIGH":
        return 35;
      case "MCU":
        return 50;
      case "CU":
      case "ECU":
        return 85;
    }
  }
  if (archetypeId === "action-impact" || archetypeId === "horror-pressure") return 18;
  if (archetypeId === "emotion-closeup") return 85;
  if (archetypeId === "rofan-salon-closeup") return 50;
  if (lensId === "contrarian-take") return 18;
  if (lensId === "what-they-missed") return 85;
  if (lensId === "personal-story-hook") return 50;
  return 35;
}

function resolveDutchRollDeg(
  lensId: FreshIdeaLensId,
  archetypeId: WebtoonCutArchetypeId,
  shotCode: StoryboardCameraShotCode,
): number {
  if (archetypeId === "horror-pressure") return -14;
  if (lensId === "contrarian-take" && (archetypeId === "action-impact" || shotCode === "LOW" || shotCode === "CU")) {
    return 12;
  }
  if (archetypeId === "action-impact" || shotCode === "LOW") return 8;
  if (lensId === "what-they-missed") return 4;
  return 0;
}

function resolveLensShift(
  shotCode: StoryboardCameraShotCode,
  archetypeId: WebtoonCutArchetypeId,
): readonly [number, number] {
  if (shotCode === "LOW" || archetypeId === "action-impact") return Object.freeze([0, 0.14]);
  if (shotCode === "HIGH") return Object.freeze([0, -0.1]);
  if (archetypeId === "rofan-salon-closeup") return Object.freeze([0, 0.12]);
  if (shotCode === "CU" || shotCode === "ECU" || archetypeId === "emotion-closeup") {
    return Object.freeze([0, 0.08]);
  }
  return Object.freeze([0, 0.06]);
}

function resolveCameraPositionAndTarget(
  focalLengthMm: Bg3dDirectorFocalLengthMm,
  shotCode: StoryboardCameraShotCode,
  baseTarget: StudioBg3dVec3,
): { readonly position: StudioBg3dVec3; readonly target: StudioBg3dVec3 } {
  const [tx, ty, tz] = baseTarget;
  const anchorY = Math.max(0.8, ty);

  if (shotCode === "LOW") {
    return {
      position: Object.freeze([roundTo(tx + 0.9, 3), roundTo(Math.max(0.45, anchorY - 0.55), 3), roundTo(tz + 4.4, 3)]),
      target: Object.freeze([roundTo(tx, 3), roundTo(anchorY + 0.15, 3), roundTo(tz, 3)]),
    };
  }
  if (shotCode === "HIGH") {
    return {
      position: Object.freeze([roundTo(tx + 1.5, 3), roundTo(anchorY + 1.9, 3), roundTo(tz + 4.8, 3)]),
      target: Object.freeze([roundTo(tx, 3), roundTo(Math.max(0.6, anchorY - 0.2), 3), roundTo(tz, 3)]),
    };
  }
  if (focalLengthMm === 18) {
    return {
      position: Object.freeze([roundTo(tx, 3), roundTo(anchorY + 0.35, 3), roundTo(tz + 6.2, 3)]),
      target: Object.freeze([roundTo(tx, 3), roundTo(anchorY, 3), roundTo(tz, 3)]),
    };
  }
  if (focalLengthMm === 85) {
    return {
      position: Object.freeze([roundTo(tx + 0.15, 3), roundTo(anchorY + 0.18, 3), roundTo(tz + 2.35, 3)]),
      target: Object.freeze([roundTo(tx, 3), roundTo(anchorY + 0.15, 3), roundTo(tz, 3)]),
    };
  }
  if (focalLengthMm === 50) {
    return {
      position: Object.freeze([roundTo(tx + 0.3, 3), roundTo(anchorY + 0.15, 3), roundTo(tz + 3.1, 3)]),
      target: Object.freeze([roundTo(tx, 3), roundTo(anchorY + 0.1, 3), roundTo(tz, 3)]),
    };
  }
  return {
    position: Object.freeze([roundTo(tx + 0.45, 3), roundTo(anchorY + 0.15, 3), roundTo(tz + 4.2, 3)]),
    target: Object.freeze([roundTo(tx, 3), roundTo(anchorY + 0.05, 3), roundTo(tz, 3)]),
  };
}

function resolveSixPassAndCelProfile(
  lensId: FreshIdeaLensId,
  archetypeId: WebtoonCutArchetypeId,
): {
  readonly sixPassLt: Partial<StudioBg3dSixPassLtSettings>;
  readonly celShadeProfile: Bg3dCelShadeLineProfile;
} {
  if (archetypeId === "horror-pressure") {
    return {
      sixPassLt: Object.freeze({
        version: 1,
        shadowOpacity: 0.82,
        depthFogOpacity: 0.56,
        fogNearMeters: 2.5,
        fogFarMeters: 16.0,
        fogTintHex: "#171c22",
      }),
      celShadeProfile: Object.freeze({
        silhouetteSeparationRatio: 0.92,
        contourThicknessPx: 2.4,
        toneBandLevels: 2,
        lineArtPreviewEnabled: true,
      }),
    };
  }
  if (archetypeId === "action-impact" || lensId === "contrarian-take") {
    return {
      sixPassLt: Object.freeze({
        version: 1,
        shadowOpacity: 0.72,
        depthFogOpacity: 0.34,
        fogNearMeters: 4.5,
        fogFarMeters: 26.0,
        fogTintHex: "#1c2434",
      }),
      celShadeProfile: Object.freeze({
        silhouetteSeparationRatio: 0.88,
        contourThicknessPx: 2.6,
        toneBandLevels: 3,
        lineArtPreviewEnabled: true,
      }),
    };
  }
  if (archetypeId === "rofan-salon-closeup") {
    return {
      sixPassLt: Object.freeze({
        version: 1,
        shadowOpacity: 0.42,
        depthFogOpacity: 0.24,
        fogNearMeters: 5.0,
        fogFarMeters: 22.0,
        fogTintHex: "#f3e6d6",
      }),
      celShadeProfile: Object.freeze({
        silhouetteSeparationRatio: 0.82,
        contourThicknessPx: 1.35,
        toneBandLevels: 4,
        lineArtPreviewEnabled: true,
      }),
    };
  }
  if (archetypeId === "emotion-closeup" || lensId === "personal-story-hook") {
    return {
      sixPassLt: Object.freeze({
        version: 1,
        shadowOpacity: 0.5,
        depthFogOpacity: 0.38,
        fogNearMeters: 3.5,
        fogFarMeters: 18.0,
        fogTintHex: "#e9dfd3",
      }),
      celShadeProfile: Object.freeze({
        silhouetteSeparationRatio: 0.85,
        contourThicknessPx: 1.6,
        toneBandLevels: 4,
        lineArtPreviewEnabled: true,
      }),
    };
  }
  return {
    sixPassLt: Object.freeze({
      version: 1,
      shadowOpacity: 0.54,
      depthFogOpacity: 0.28,
      fogNearMeters: 5.5,
      fogFarMeters: 28.0,
      fogTintHex: "#dde4ec",
    }),
    celShadeProfile: Object.freeze({
      silhouetteSeparationRatio: 0.8,
      contourThicknessPx: 1.8,
      toneBandLevels: 3,
      lineArtPreviewEnabled: true,
    }),
  };
}

/**
 * 실시간 `proSuiteRuntime.sceneSummary`를 `desktop-hero@1` 및 `mobile-hero@1` 목표치와 대조한다.
 * 장면이 아직 로드되지 않았으면 임의 수치를 만들지 않고 `[측정 필요: 3D 장면 로드 후 실측]`을 반환한다.
 */
export function auditBg3dSceneGlbBudget(
  sceneSummary: StudioBg3dProductionSceneSummary | null | undefined,
): Bg3dGlbBudgetAudit {
  if (!sceneSummary || sceneSummary.nodeCount <= 0) {
    return Object.freeze({
      status: "pending",
      sceneLoaded: false,
      nodeCount: null,
      visibleNodeCount: null,
      modelNodeCount: null,
      primitiveNodeCount: null,
      attachmentCount: null,
      desktopHeroPassed: null,
      mobileHeroPassed: null,
      summaryKo: BG3D_SCENE_MEASUREMENT_PENDING_TAG,
      summaryEn: "[Measurement needed: load a 3D scene first]",
    });
  }

  const { desktopHero, mobileHero } = GLB_HERO_BUDGET_TARGETS;
  const desktopHeroPassed =
    sceneSummary.nodeCount <= desktopHero.maxNodes &&
    sceneSummary.modelNodeCount <= desktopHero.maxModels &&
    sceneSummary.attachmentCount <= desktopHero.maxAttachments;
  const mobileHeroPassed =
    sceneSummary.nodeCount <= mobileHero.maxNodes &&
    sceneSummary.modelNodeCount <= mobileHero.maxModels &&
    sceneSummary.attachmentCount <= mobileHero.maxAttachments;

  const status: Bg3dGlbBudgetAuditStatus =
    desktopHeroPassed && mobileHeroPassed
      ? "pass"
      : desktopHeroPassed
        ? "desktop-only"
        : "over-budget";

  const statusLabelKo =
    status === "pass"
      ? "desktop-hero@1 · mobile-hero@1 모두 통과"
      : status === "desktop-only"
        ? "desktop-hero@1 통과 · mobile-hero@1 초과 주의"
        : "desktop-hero@1 · mobile-hero@1 예산 초과";
  const statusLabelEn =
    status === "pass"
      ? "desktop-hero@1 & mobile-hero@1 PASS"
      : status === "desktop-only"
        ? "desktop-hero@1 PASS · mobile-hero@1 over budget"
        : "desktop-hero@1 & mobile-hero@1 over budget";

  return Object.freeze({
    status,
    sceneLoaded: true,
    nodeCount: sceneSummary.nodeCount,
    visibleNodeCount: sceneSummary.visibleNodeCount,
    modelNodeCount: sceneSummary.modelNodeCount,
    primitiveNodeCount: sceneSummary.primitiveNodeCount,
    attachmentCount: sceneSummary.attachmentCount,
    desktopHeroPassed,
    mobileHeroPassed,
    summaryKo: `노드 ${sceneSummary.nodeCount}개(가시 ${sceneSummary.visibleNodeCount}) · 모델 ${sceneSummary.modelNodeCount}개 · 첨부 ${sceneSummary.attachmentCount}개 · ${statusLabelKo}`,
    summaryEn: `Nodes ${sceneSummary.nodeCount} (${sceneSummary.visibleNodeCount} visible) · Models ${sceneSummary.modelNodeCount} · Attachments ${sceneSummary.attachmentCount} · ${statusLabelEn}`,
  });
}

export function resolveFullSixPassLtSettings(
  patch: Partial<StudioBg3dSixPassLtSettings>,
  current?: StudioBg3dSixPassLtSettings | null,
): StudioBg3dSixPassLtSettings {
  const base = current ?? DEFAULT_SIX_PASS_LT;
  const fogNear = patch.fogNearMeters ?? base.fogNearMeters;
  const fogFar = Math.max(fogNear + 1, patch.fogFarMeters ?? base.fogFarMeters);
  return Object.freeze({
    version: 1,
    shadowOpacity: Math.min(1, Math.max(0, patch.shadowOpacity ?? base.shadowOpacity)),
    depthFogOpacity: Math.min(1, Math.max(0, patch.depthFogOpacity ?? base.depthFogOpacity)),
    fogNearMeters: fogNear,
    fogFarMeters: fogFar,
    fogTintHex: patch.fogTintHex ?? base.fogTintHex,
  });
}

export function buildBg3dFiveLensChoreography(
  input: Bg3dFiveLensChoreographyInput,
): Bg3dFiveLensChoreographyPlan {
  const lensId = normalizeLensId(input.lensId);
  const explicitShot = Boolean(input.cameraShotCode);
  const resolvedShotCode = normalizeShotCode(
    input.cameraShotCode,
    input.archetypeId,
    lensId,
  );
  const focalLengthMm = resolveFocalLengthMm(
    resolvedShotCode,
    input.archetypeId,
    lensId,
    explicitShot,
  );
  const fovDegrees = focalLengthMmToVerticalFovDeg(focalLengthMm);
  const dutchRollDeg = resolveDutchRollDeg(lensId, input.archetypeId, resolvedShotCode);
  const up = computeDutchRollUpVector(dutchRollDeg);
  const lensShift = resolveLensShift(resolvedShotCode, input.archetypeId);
  const baseTarget: StudioBg3dVec3 = input.baseCamera?.target ?? [0, 1.35, 0];
  const { position, target } = resolveCameraPositionAndTarget(
    focalLengthMm,
    resolvedShotCode,
    baseTarget,
  );

  const camera: StudioBg3dCameraSettings = Object.freeze({
    position,
    target,
    fovDegrees,
    projection: "perspective",
    lensShift,
    up,
  });

  const { sixPassLt, celShadeProfile } = resolveSixPassAndCelProfile(
    lensId,
    input.archetypeId,
  );
  const glbBudgetAudit = auditBg3dSceneGlbBudget(input.sceneSummary);

  const rollLabelKo =
    dutchRollDeg === 0
      ? "수평 0°"
      : `더치 ${dutchRollDeg > 0 ? `+${dutchRollDeg}` : dutchRollDeg}°`;
  const rollLabelEn =
    dutchRollDeg === 0
      ? "level 0°"
      : `Dutch ${dutchRollDeg > 0 ? `+${dutchRollDeg}` : dutchRollDeg}°`;

  const choreographySummaryKo =
    `[${LENS_LABELS_KO[lensId]}] ${ARCHETYPE_LABELS_KO[input.archetypeId]} · ${resolvedShotCode} ${focalLengthMm}mm(화각 ${fovDegrees}°, ${rollLabelKo}) · 6-Pass 음영 ${sixPassLt.shadowOpacity} / 윤곽 ${celShadeProfile.contourThicknessPx}px / ${celShadeProfile.toneBandLevels}단 톤`;
  const choreographySummaryEn =
    `[${LENS_LABELS_EN[lensId]}] ${ARCHETYPE_LABELS_EN[input.archetypeId]} · ${resolvedShotCode} ${focalLengthMm}mm (FOV ${fovDegrees}°, ${rollLabelEn}) · 6-Pass shadow ${sixPassLt.shadowOpacity} / contour ${celShadeProfile.contourThicknessPx}px / ${celShadeProfile.toneBandLevels}-step tone`;

  return Object.freeze({
    lensId,
    archetypeId: input.archetypeId,
    resolvedShotCode,
    focalLengthMm,
    dutchRollDeg,
    camera,
    sixPassLt,
    celShadeProfile,
    glbBudgetAudit,
    choreographySummaryKo,
    choreographySummaryEn,
  });
}
