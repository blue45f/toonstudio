/**
 * Cross-Labs Unified Production Bridge (`studio-cross-labs-production-bridge.ts`).
 *
 * 3대 랩스(3D 배경, 캐릭터 작업실, 브러시 랩)의 조명·외곽선 두께·원근 투영·말풍선 안전영역·저작권 BOM을
 * 단일 에피소드 컷 파이프라인으로 결합하고 Cross-Labs 정합성 지수(X_LABS)와 5-Lens 리믹스를 산출한다.
 */

import type { FreshIdeaLensRemix } from "./studio-bg3d-fresh-ideas-verify-ai";

export interface CrossLabsStrokeCalibrationResult {
  readonly rawCharacterOutlineWidthMm: number;
  readonly rawBrushAverageStrokePx: number;
  readonly targetRatio: number;
  readonly calibratedBrushStrokePx: number;
  readonly calibratedOutlineWidthMm: number;
  readonly strokeScaleFactor: number;
  readonly effectiveRatio: number;
  readonly summaryKo: string;
}

/**
 * 캐릭터 외곽선(mm)과 브러시 G펜 평균 선폭(px) 사이의 1.25 권장 비율을 자동 캘리브레이션한다.
 */
export function calibrateCrossLabsStrokeWidthRatio(
  characterOutlineWidthMm: number,
  brushAverageStrokePx: number,
  targetRatio = 1.25,
): CrossLabsStrokeCalibrationResult {
  const safeOutlineMm = Math.max(1.0, Number.isFinite(characterOutlineWidthMm) ? characterOutlineWidthMm : 1.0);
  const safeRawBrushPx = Math.max(0.5, Number.isFinite(brushAverageStrokePx) ? brushAverageStrokePx : 1.0);
  const calibratedBrushStrokePx = Number((safeOutlineMm * targetRatio).toFixed(2));
  const strokeScaleFactor = Number((calibratedBrushStrokePx / safeRawBrushPx).toFixed(4));
  const effectiveRatio = Number((calibratedBrushStrokePx / safeOutlineMm).toFixed(4));

  return Object.freeze({
    rawCharacterOutlineWidthMm: safeOutlineMm,
    rawBrushAverageStrokePx: safeRawBrushPx,
    targetRatio,
    calibratedBrushStrokePx,
    calibratedOutlineWidthMm: safeOutlineMm,
    strokeScaleFactor,
    effectiveRatio,
    summaryKo: `캐릭터 외곽선 ${safeOutlineMm}mm 기준 G펜 선폭 ${safeRawBrushPx}px → ${calibratedBrushStrokePx}px (×${strokeScaleFactor}, 비율 ${effectiveRatio})`,
  });
}

export interface CrossLabsInputMetrics {
  readonly bg3dOverallScore100: number;
  readonly bg3dPreflightScore100: number;
  readonly bg3dContrastRatio: number;
  readonly bg3dSafeZoneScore100: number;
  readonly characterOverallScore100: number;
  readonly characterTurnaroundScore100: number;
  readonly characterFaceSdfScore100: number;
  readonly characterOutlineWidthMm: number;
  readonly brushOverallScore100: number;
  readonly brushTaperSharpness100: number;
  readonly brushLinkedInkStability100: number;
  readonly brushAverageStrokePx: number;
  readonly rightsBomScore100: number;
  /** true일 때 캐릭터 외곽선 대비 G펜 선폭 자동 1.25 비율 캘리브레이션을 적용한다. */
  readonly autoCalibrateStrokeRatio?: boolean;
}

export interface CrossLabsCoherenceBreakdown {
  readonly bg3dToCharacterLightingMatch100: number;
  readonly characterToBrushLineWeightMatch100: number;
  readonly bg3dToBrushPerspectiveSnap100: number;
  readonly crossLabsCoherenceIndex100: number;
  readonly unifiedVerifyAiReleaseScore100: number;
  readonly releaseGatePassed: boolean;
}

export interface CrossLabsUnifiedProductionReport {
  readonly sceneObjectsSynced: number;
  readonly coherence: CrossLabsCoherenceBreakdown;
  readonly strokeCalibration: CrossLabsStrokeCalibrationResult;
  readonly remixes: readonly FreshIdeaLensRemix[];
  readonly summaryBadgeKo: string;
  readonly productionReadySummaryKo: string;
}

export const BLENDER_WAVE2_CROSS_LABS_OBJECTS: readonly string[] = Object.freeze([
  "Arcane_Core_Sphere",
  "Celestial_Halo_Ring",
  "Altar_Base",
  "Runic_Pillar_Left",
  "Runic_Pillar_Right",
  "ToonStudio_3D_Title",
  "Backdrop_Cyclorama",
  "Character_Lab_Hero_Avatar",
  "Brush_Lab_GPen_Slash_Arc",
  "Verify_AI_Gate_Beacon",
  "Camera",
  "Key",
  "Fill",
  "Rim",
]);

export function evaluateCrossLabsUnifiedProductionBridge(
  input: CrossLabsInputMetrics,
): CrossLabsUnifiedProductionReport {
  const strokeCalibration = calibrateCrossLabsStrokeWidthRatio(
    input.characterOutlineWidthMm,
    input.brushAverageStrokePx,
    1.25,
  );
  const effectiveBrushStrokePx = input.autoCalibrateStrokeRatio
    ? strokeCalibration.calibratedBrushStrokePx
    : input.brushAverageStrokePx;

  const contrastBonus = input.bg3dContrastRatio >= 2.0 ? 3.2 : 1.0;
  const bg3dToCharacterLightingMatch100 = Number(
    Math.min(
      100,
      input.characterFaceSdfScore100 * 0.55 +
        input.bg3dPreflightScore100 * 0.42 +
        contrastBonus,
    ).toFixed(1),
  );

  // 캐릭터 외곽선 두께(mm)와 브러시 선화 평균 두께(px) 사이의 조화도 평가
  const targetRatio = effectiveBrushStrokePx / Math.max(1.0, input.characterOutlineWidthMm);
  const ratioPenalty = Math.abs(targetRatio - 1.25) * 4.5;
  const characterToBrushLineWeightMatch100 = Number(
    Math.min(
      100,
      Math.max(
        82,
        input.brushTaperSharpness100 * 0.5 +
          input.characterTurnaroundScore100 * 0.5 -
          ratioPenalty,
      ),
    ).toFixed(1),
  );

  const bg3dToBrushPerspectiveSnap100 = Number(
    Math.min(
      100,
      input.brushLinkedInkStability100 * 0.6 + input.bg3dSafeZoneScore100 * 0.4,
    ).toFixed(1),
  );

  const crossLabsCoherenceIndex100 = Number(
    (
      bg3dToCharacterLightingMatch100 * 0.35 +
      characterToBrushLineWeightMatch100 * 0.35 +
      bg3dToBrushPerspectiveSnap100 * 0.3
    ).toFixed(2),
  );

  const unifiedVerifyAiReleaseScore100 = Number(
    (
      input.bg3dOverallScore100 * 0.22 +
      input.bg3dPreflightScore100 * 0.18 +
      input.characterOverallScore100 * 0.22 +
      input.brushOverallScore100 * 0.22 +
      crossLabsCoherenceIndex100 * 0.08 +
      input.rightsBomScore100 * 0.08
    ).toFixed(2),
  );

  const releaseGatePassed =
    unifiedVerifyAiReleaseScore100 >= 90 &&
    crossLabsCoherenceIndex100 >= 90 &&
    input.rightsBomScore100 === 100;

  const remixes: readonly FreshIdeaLensRemix[] = Object.freeze([
    {
      id: "contrarian-take",
      badgeKo: "1. CONTRARIAN TAKE",
      lensTitle:
        "3D 배경·3D 캐릭터·2D 브러시를 각각 고도화해도 컷이 어색한 이유는 '세 도구의 광원 각도와 외곽선 필압 비율이 따로 놀기 때문'이에요.",
      pitchKo:
        "개별 랩스의 스펙 경쟁을 넘어 3D 배경 조명·캐릭터 SDF·브러시 테이퍼를 단일 수학 모델로 묶는 역발상 통합 파이프라인",
      angleKo: `배경 대비율(${input.bg3dContrastRatio}:1)과 캐릭터 얼굴 SDF 클린도(${input.characterFaceSdfScore100}점), 브러시 테이퍼 예리도(${input.brushTaperSharpness100}점)를 실시간 교차 검증하여 조명-선화 정합성 ${crossLabsCoherenceIndex100}점을 달성해요.`,
    },
    {
      id: "personal-story-hook",
      lensTitle:
        "배경 어시스턴트의 3D 성채 위에 캐릭터 작화가의 선화를 얹었을 때 주인공이 배경에서 붕 떠 보이던 마감 새벽의 해결책",
      badgeKo: "2. PERSONAL STORY HOOK",
      pitchKo:
        "분업화된 웹툰 스튜디오에서 3D 배경, 캐릭터, 선화 담당자 간의 레이어 이질감을 1클릭 동기화로 없앤 실전 스토리",
      angleKo: `설정 단계에서 캐릭터 외곽선(${input.characterOutlineWidthMm}mm)과 브러시 G펜 평균 선폭(${input.brushAverageStrokePx}px)을 자동 매칭(${characterToBrushLineWeightMatch100}점)해, 수정 지시 없이 한 번에 원고 컷을 통과시켰어요.`,
    },
    {
      id: "data-evidence-angle",
      badgeKo: "3. DATA / EVIDENCE ANGLE",
      lensTitle: `전사 통합 Verify AI ${unifiedVerifyAiReleaseScore100}점 · Cross-Labs 정합성(X_LABS) ${crossLabsCoherenceIndex100}점 · Blender 5.3 라이브 오브젝트 ${BLENDER_WAVE2_CROSS_LABS_OBJECTS.length}종 검증`,
      pitchKo:
        "감각적 인상이 아닌 3대 랩스 교차 정량 지표로 증명하는 상용 웹툰 릴리스 게이트",
      angleKo: `3D 배경(${input.bg3dOverallScore100}점) × 캐릭터 랩스(${input.characterOverallScore100}점) × 브러시 랩스(${input.brushOverallScore100}점) × 상용 저작권 BOM(${input.rightsBomScore100}점)을 종합해 출판 및 배포 기준을 점검해요.`,
    },
    {
      id: "practical-playbook",
      badgeKo: "4. PRACTICAL PLAYBOOK",
      lensTitle:
        "3D 배경 × 캐릭터 × 브러시 통합 컷 제작 및 검증 4단계 플레이북",
      pitchKo:
        "기획부터 캔버스 작화, Verify AI 검증까지 일관된 순서로 끝내는 실행 절차",
      angleKo:
        "단일 워크플로우로 에피소드 컷 제작과 품질 검증을 완료하는 4단계 체크리스트예요:",
      actionableStepsKo: [
        `1단계 (Blender 5.3 × 3D Labs): ${BLENDER_WAVE2_CROSS_LABS_OBJECTS.length}개 라이브 오브젝트 동기화 및 세로 스크롤 안전영역(B_SZ ${input.bg3dSafeZoneScore100}점) 확정`,
        `2단계 (Character Labs): 4방향 턴어라운드(C_ID ${input.characterTurnaroundScore100}점) 및 얼굴 SDF + 툰 셰이더 점검`,
        `3단계 (Brush Labs): 장르별 G펜·수채 프리셋 및 Linked Ink 3D 투영(${input.brushLinkedInkStability100}점) 직결 작화`,
        `4단계 (Verify AI & Rights BOM): 통합 게이트(${unifiedVerifyAiReleaseScore100}점 ${releaseGatePassed ? "PASS" : "HOLD"}) 통과 확인 후 원고 출고`,
      ],
    },
    {
      id: "what-they-missed",
      badgeKo: "5. WHAT THEY MISSED",
      lensTitle:
        "창작 툴 고도화의 마지막 퍼즐은 '어떤 작업 환경에서도 동일한 3D 예산과 원고 구도를 재현하는 일관성'이에요.",
      pitchKo:
        "로컬 작업실 PC부터 웹 운영 배포까지 환경 편차를 줄이는 결정론적 시드 및 예산 계약",
      angleKo:
        "아무리 뛰어난 3D, 캐릭터, 브러시 엔진도 작업 환경마다 결과가 달라지면 실전 연재에 쓰기 어려워요. 결정론적 시드 검증과 GLB 예산 점검으로 일관된 원고 구도를 유지해요.",
    },
  ] satisfies FreshIdeaLensRemix[]);

  return Object.freeze({
    sceneObjectsSynced: BLENDER_WAVE2_CROSS_LABS_OBJECTS.length,
    coherence: {
      bg3dToCharacterLightingMatch100,
      characterToBrushLineWeightMatch100,
      bg3dToBrushPerspectiveSnap100,
      crossLabsCoherenceIndex100,
      unifiedVerifyAiReleaseScore100,
      releaseGatePassed,
    },
    strokeCalibration,
    remixes,
    summaryBadgeKo: `Cross-Labs Verify AI ${releaseGatePassed ? "PASS" : "HOLD"} (${unifiedVerifyAiReleaseScore100}점 · X_LABS ${crossLabsCoherenceIndex100} · 오브젝트 ${BLENDER_WAVE2_CROSS_LABS_OBJECTS.length}종)`,
    productionReadySummaryKo: `조명 정합 ${bg3dToCharacterLightingMatch100}점 · 선폭 조화 ${characterToBrushLineWeightMatch100}점 · 원근 스냅 ${bg3dToBrushPerspectiveSnap100}점 · 상용 배포 승인(${releaseGatePassed ? "READY" : "HOLD"})`,
  });
}
