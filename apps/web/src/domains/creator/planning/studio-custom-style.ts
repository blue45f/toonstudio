/**
 * 커스텀 화풍 모델 — 참조 이미지 기반 화풍 저장과 전 씬 자동 적용 계획.
 *
 * - 참조에서 뽑은 특징(선 굵기·채색 방식·명암 단계)을 프로필로 저장한다.
 *   실제 화풍 학습은 서버 처리가 필요해 계획·견적·승인까지만 세우고,
 *   학습이 끝난 것처럼 표시하지 않는다.
 * - 전 씬 자동 적용은 장면별 적용 목록을 실제로 계산한다. 적용 실행은
 *   호출자가 맡는다.
 */

export type CustomStyleLineWeight = "thin" | "medium" | "bold";
export type CustomStyleShading = "flat" | "cel" | "soft" | "painterly";

export const CUSTOM_STYLE_LINE_LABELS: Readonly<Record<CustomStyleLineWeight, string>> =
  Object.freeze({ thin: "가는 선", medium: "보통 선", bold: "굵은 선" });
export const CUSTOM_STYLE_SHADING_LABELS: Readonly<Record<CustomStyleShading, string>> =
  Object.freeze({ flat: "단색", cel: "셀 명암", soft: "부드러운 명암", painterly: "회화풍" });

export interface CustomStyleReference {
  readonly id: string;
  readonly labelKo: string;
}

export interface CustomStyleProfile {
  readonly id: string;
  readonly nameKo: string;
  readonly references: readonly CustomStyleReference[];
  readonly lineWeight: CustomStyleLineWeight;
  readonly shading: CustomStyleShading;
  /** 대표 색상(hex). 참조에서 고른 값만 담는다. */
  readonly palette: readonly string[];
  readonly applyScope: "all-scenes" | "selected-scenes";
  /** 서버 학습 상태. 이 모델은 학습 완료를 지어내지 않는다. */
  readonly training: "not-started" | "server-pending" | "ready";
}

export const CUSTOM_STYLE_MAX_REFERENCES = 8;
const HEX = /^#[0-9a-f]{6}$/iu;

export function createCustomStyleProfile(input: {
  readonly id: string;
  readonly nameKo: string;
  readonly references: readonly CustomStyleReference[];
  readonly lineWeight?: CustomStyleLineWeight;
  readonly shading?: CustomStyleShading;
  readonly palette?: readonly string[];
  readonly applyScope?: CustomStyleProfile["applyScope"];
  readonly training?: CustomStyleProfile["training"];
}): CustomStyleProfile {
  if (!input.id || !input.nameKo.trim()) {
    throw new Error("화풍 이름이 필요해요.");
  }
  if (input.references.length === 0) {
    throw new Error("참조 이미지를 한 장 이상 골라 주세요.");
  }
  if (input.references.length > CUSTOM_STYLE_MAX_REFERENCES) {
    throw new Error(`참조 이미지는 ${CUSTOM_STYLE_MAX_REFERENCES}장까지예요.`);
  }
  const palette = (input.palette ?? []).filter((color) => HEX.test(color));
  return Object.freeze({
    id: input.id,
    nameKo: input.nameKo.trim(),
    references: Object.freeze([...input.references]),
    lineWeight: input.lineWeight ?? "medium",
    shading: input.shading ?? "cel",
    palette: Object.freeze(palette.slice(0, 12)),
    applyScope: input.applyScope ?? "all-scenes",
    training: input.training ?? "not-started",
  });
}

export interface CustomStyleSceneAssignment {
  readonly sceneId: string;
  readonly styleId: string;
  readonly summaryKo: string;
}

/** 화풍을 장면에 적용할 목록. 전 씬이면 모든 장면, 아니면 고른 장면만. */
export function planCustomStyleApplication(
  profile: CustomStyleProfile,
  sceneIds: readonly string[],
  selectedSceneIds: readonly string[] = [],
): readonly CustomStyleSceneAssignment[] {
  const selected = new Set(selectedSceneIds);
  const targets = profile.applyScope === "all-scenes"
    ? sceneIds
    : sceneIds.filter((id) => selected.has(id));
  return Object.freeze(targets.map((sceneId) => Object.freeze({
    sceneId,
    styleId: profile.id,
    summaryKo: profile.training === "ready"
      ? `${profile.nameKo} 화풍을 이 장면에 적용해요.`
      : `${profile.nameKo} 화풍 학습이 끝나면 이 장면에 자동 적용돼요.`,
  })));
}

export interface CustomStyleTrainingPlan {
  readonly referenceCount: number;
  /** 단가가 있을 때만 계산한다. 없으면 null — 견적을 지어내지 않는다. */
  readonly estimatedCredits: number | null;
  readonly requiresApproval: true;
  readonly execution: "server-pending";
  readonly summaryKo: string;
}

export function buildCustomStyleTrainingPlan(
  profile: CustomStyleProfile,
  unitCreditPerReference?: number | null,
): CustomStyleTrainingPlan {
  const unit = unitCreditPerReference != null
    && Number.isFinite(unitCreditPerReference) && unitCreditPerReference > 0
    ? unitCreditPerReference
    : null;
  return Object.freeze({
    referenceCount: profile.references.length,
    estimatedCredits: unit === null ? null : Math.ceil(unit * profile.references.length),
    requiresApproval: true,
    execution: "server-pending",
    summaryKo: profile.training === "ready"
      ? "이미 학습된 화풍이에요."
      : `참조 ${profile.references.length}장으로 화풍을 학습하는 서버 처리가 필요해요. 승인 전에는 실행하지 않아요.`,
  });
}
