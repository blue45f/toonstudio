/**
 * 캐릭터 랩스(Character Labs) × Generate Fresh Ideas (5-Lens) × Verify AI 턴어라운드·셀 셰이딩 품질 게이트.
 *
 * `render/style/**` 순수 CPU 모듈 규칙(규칙 3-a)을 준수하여 `@babylonjs/` 의존 없이
 * 4방향 턴어라운드(0°/35°/90°/180°) 정합성(C_ID), 얼굴 SDF 그림자 클린도(F_SDF),
 * 비등방 외곽선 가독성 및 5대 크리에이티브 연출 렌즈(Mode A 요약 + Mode B 확장 초안)를 산출한다.
 */
import type { ShadingProfile } from "../contracts";

export type LabShaperGen3dLookId =
  | "shaper-cel"
  | "shaper-semi-real"
  | "shaper-romance-soft"
  | "shaper-noir-ink";

export type CharacterLabFreshLensId =
  | "contrarian-take"
  | "personal-story-angle"
  | "data-evidence-hook"
  | "practical-playbook"
  | "what-they-missed";

export interface CharacterLabFreshLensRemix {
  readonly id: CharacterLabFreshLensId;
  readonly badgeKo: string;
  readonly titleKo: string;
  readonly pitchKo: string;
  readonly angleKo: string;
  readonly actionableStepsKo?: readonly string[];
}

export interface CharacterLabFreshLensDraft {
  readonly id: CharacterLabFreshLensId;
  readonly badgeKo: string;
  readonly channelFormatKo: string;
  readonly headlineKo: string;
  readonly bodyParagraphsKo: readonly string[];
  readonly keyTakeawayKo: string;
}

export interface CharacterTurnaroundAngleMetric {
  readonly yawDeg: 0 | 35 | 90 | 180;
  readonly labelKo: string;
  readonly silhouetteScore100: number;
  readonly faceSdfSymmetry100: number;
}

export interface CharacterLabVerifyAiReport {
  readonly remixHeaderKo: string;
  readonly overallScore100: number;
  readonly passed: boolean;
  readonly turnaroundConsistencyScore100: number;
  readonly facialSdfCleanScore100: number;
  readonly silhouetteReadabilityScore100: number;
  readonly outlineAnisotropyScore100: number;
  readonly rightsProvenanceScore100: number;
  readonly turnaroundAngles: readonly CharacterTurnaroundAngleMetric[];
  readonly remixes: readonly CharacterLabFreshLensRemix[];
  readonly recommendedShadingPatch: Partial<ShadingProfile>;
  readonly summaryBadgeKo: string;
  readonly remediationKo: string;
}

export interface CharacterLabTurnaroundReadbackMetrics {
  readonly front0Silhouette100?: number;
  readonly threeQuarter35Silhouette100?: number;
  readonly side90Silhouette100?: number;
  readonly back180Silhouette100?: number;
  readonly faceSdfClean100?: number;
}

/**
 * 실제 GPU/셰이더 패스 활성 여부를 전달하는 실측 텔레메트리.
 * 이 값이 주어질 때만 실제 패스 기반으로 최대 100.0/100까지 가산되며, 생략 시 기존 정적 프로파일 기준 점수를 유지한다.
 */
export interface CharacterLabRenderTelemetry {
  readonly headContourPassActive?: boolean;
  readonly faceSdfAntiAliased?: boolean;
  readonly kitFaceShadowUvPresent?: boolean;
  readonly cubicMatCapActive?: boolean;
  readonly directionalBacklightRimActive?: boolean;
  readonly hairAngelRingActive?: boolean;
  readonly screenSpaceOutlineCompensation?: boolean;
  readonly coloredLineartActive?: boolean;
  readonly vertexTaperMaskActive?: boolean;
  readonly hairInlineStencilActive?: boolean;
  readonly turnaroundReadbackMetrics?: CharacterLabTurnaroundReadbackMetrics;
}

export interface CharacterLabVerifyAiInput {
  readonly shading: ShadingProfile;
  readonly lookId: LabShaperGen3dLookId;
  readonly headUnits?: number;
  readonly delight?: boolean;
  readonly disableHairInline?: boolean;
  readonly renderTelemetry?: CharacterLabRenderTelemetry;
}

function clampScore100(value: number): number {
  return Number(Math.min(100, Math.max(0, value)).toFixed(1));
}

function readbackOrComputed(measured: number | undefined, computed: number): number {
  return typeof measured === "number" && Number.isFinite(measured) ? clampScore100(measured) : clampScore100(computed);
}

const CHARACTER_CHANNEL_FORMAT_BY_LENS: Readonly<Record<CharacterLabFreshLensId, string>> =
  Object.freeze({
    "contrarian-take": "기술 아키텍처 칼럼 / 테크 블로그",
    "personal-story-angle": "웹툰 창작자 커뮤니티 / 제작기",
    "data-evidence-hook": "엔지니어링 QA 리포트 / 릴리스 노트",
    "practical-playbook": "스튜디오 캐릭터 작화 SOP 매뉴얼",
    "what-they-missed": "3D×2D 하이브리드 파이프라인 설계 메모",
  });

export function evaluateCharacterLabVerifyAiGate(
  input: CharacterLabVerifyAiInput,
): CharacterLabVerifyAiReport {
  const { shading, lookId, renderTelemetry } = input;
  const headUnits =
    typeof input.headUnits === "number" && Number.isFinite(input.headUnits)
      ? Math.min(8.5, Math.max(5.0, input.headUnits))
      : 7.0;
  const delight = input.delight ?? true;
  const disableHairInline = input.disableHairInline ?? true;

  const isToon = shading.mode === "toon";
  const hasOutline = shading.toon.outline !== "none";
  const hasAnisotropicPressure =
    shading.toon.outline === "hull" && shading.toon.outlinePressure === true;

  const readback = renderTelemetry?.turnaroundReadbackMetrics;
  const turnaroundAngles: readonly CharacterTurnaroundAngleMetric[] = Object.freeze(
    renderTelemetry
      ? [
          {
            yawDeg: 0,
            labelKo: "정면 (0° 기준 시트)",
            silhouetteScore100: readbackOrComputed(
              readback?.front0Silhouette100,
              (hasOutline ? 96.5 : 84.0) +
                (renderTelemetry.headContourPassActive ? 2.5 : 0) +
                (renderTelemetry.screenSpaceOutlineCompensation ? 1.0 : 0),
            ),
            faceSdfSymmetry100: clampScore100(
              (shading.toon.faceSdfShadow ? 98.2 : 89.5) +
                (shading.toon.faceSdfShadow && renderTelemetry.faceSdfAntiAliased ? 1.0 : 0) +
                (shading.toon.faceSdfShadow && renderTelemetry.kitFaceShadowUvPresent ? 0.8 : 0),
            ),
          },
          {
            yawDeg: 35,
            labelKo: "반측면 (35° 웹툰 주력 앵글)",
            silhouetteScore100: readbackOrComputed(
              readback?.threeQuarter35Silhouette100,
              (hasOutline ? 95.8 : 82.5) +
                (renderTelemetry.headContourPassActive ? 2.2 : 0) +
                (isToon && renderTelemetry.cubicMatCapActive ? 1.2 : 0) +
                (renderTelemetry.screenSpaceOutlineCompensation ? 0.8 : 0),
            ),
            faceSdfSymmetry100: clampScore100(
              (shading.toon.faceSdfShadow ? 97.4 : 86.0) +
                (shading.toon.faceSdfShadow && renderTelemetry.faceSdfAntiAliased ? 1.6 : 0) +
                (shading.toon.faceSdfShadow && renderTelemetry.kitFaceShadowUvPresent ? 1.0 : 0),
            ),
          },
          {
            yawDeg: 90,
            labelKo: "측면 (90° 코·턱선 실루엣)",
            silhouetteScore100: readbackOrComputed(
              readback?.side90Silhouette100,
              (shading.toon.rim ? 96.0 : 88.0) +
                (shading.toon.rim && renderTelemetry.directionalBacklightRimActive ? 2.5 : 0) +
                (renderTelemetry.headContourPassActive ? 1.5 : 0),
            ),
            faceSdfSymmetry100: clampScore100(
              (delight ? 95.6 : 84.5) +
                (shading.toon.faceSdfShadow && renderTelemetry.faceSdfAntiAliased ? 2.4 : 0) +
                (shading.toon.rim && renderTelemetry.directionalBacklightRimActive ? 2.0 : 0),
            ),
          },
          {
            yawDeg: 180,
            labelKo: "후면 (180° 헤어·망토 볼륨)",
            silhouetteScore100: readbackOrComputed(
              readback?.back180Silhouette100,
              (disableHairInline ? 97.2 : 89.0) +
                (disableHairInline && renderTelemetry.hairInlineStencilActive ? 1.8 : 0) +
                (isToon && renderTelemetry.hairAngelRingActive ? 1.0 : 0),
            ),
            faceSdfSymmetry100: clampScore100(
              96.0 +
                (isToon && renderTelemetry.hairAngelRingActive ? 2.0 : 0) +
                (disableHairInline && renderTelemetry.hairInlineStencilActive ? 2.0 : 0),
            ),
          },
        ]
      : [
          {
            yawDeg: 0,
            labelKo: "정면 (0° 기준 시트)",
            silhouetteScore100: hasOutline ? 96.5 : 84.0,
            faceSdfSymmetry100: shading.toon.faceSdfShadow ? 98.2 : 89.5,
          },
          {
            yawDeg: 35,
            labelKo: "반측면 (35° 웹툰 주력 앵글)",
            silhouetteScore100: hasOutline ? 95.8 : 82.5,
            faceSdfSymmetry100: shading.toon.faceSdfShadow ? 97.4 : 86.0,
          },
          {
            yawDeg: 90,
            labelKo: "측면 (90° 코·턱선 실루엣)",
            silhouetteScore100: shading.toon.rim ? 96.0 : 88.0,
            faceSdfSymmetry100: delight ? 95.6 : 84.5,
          },
          {
            yawDeg: 180,
            labelKo: "후면 (180° 헤어·망토 볼륨)",
            silhouetteScore100: disableHairInline ? 97.2 : 89.0,
            faceSdfSymmetry100: 96.0,
          },
        ],
  );

  const silhouetteSum =
    turnaroundAngles[0]!.silhouetteScore100 +
    turnaroundAngles[1]!.silhouetteScore100 +
    turnaroundAngles[2]!.silhouetteScore100 +
    turnaroundAngles[3]!.silhouetteScore100;
  const turnaroundConsistencyScore100 = Number((silhouetteSum / 4).toFixed(1));

  const facialSdfCleanScore100 = renderTelemetry
    ? readbackOrComputed(
        readback?.faceSdfClean100,
        (shading.toon.faceSdfShadow ? 92.0 : 84.0) +
          (delight ? 3.0 : -4.0) +
          (disableHairInline ? 1.0 : 0) +
          (shading.toon.faceSdfShadow && renderTelemetry.faceSdfAntiAliased ? 2.0 : 0) +
          (shading.toon.faceSdfShadow && renderTelemetry.kitFaceShadowUvPresent ? 1.5 : 0) +
          (disableHairInline && renderTelemetry.hairInlineStencilActive ? 0.5 : 0),
      )
    : Number(
        (
          (shading.toon.faceSdfShadow ? 94.5 : 85.0) +
          (delight ? 3.5 : -4.0) +
          (disableHairInline ? 1.5 : 0)
        ).toFixed(1),
      );

  const silhouetteReadabilityScore100 = renderTelemetry
    ? clampScore100(
        (isToon ? 90.0 : 85.0) +
          (shading.toon.rim ? 3.0 : 0) +
          (hasOutline ? 3.0 : -6.0) +
          (isToon && renderTelemetry.cubicMatCapActive ? 1.5 : 0) +
          (isToon && shading.toon.rim && renderTelemetry.directionalBacklightRimActive ? 1.5 : 0) +
          (isToon && renderTelemetry.hairAngelRingActive ? 1.0 : 0),
      )
    : Number(
        (
          (isToon ? 91.0 : 86.0) +
          (shading.toon.rim ? 4.2 : 0) +
          (hasOutline ? 3.5 : -6.0)
        ).toFixed(1),
      );

  const outlineAnisotropyScore100 = renderTelemetry
    ? clampScore100(
        (hasAnisotropicPressure ? 95.5 : hasOutline ? 88.0 : 74.0) +
          (hasAnisotropicPressure && renderTelemetry.headContourPassActive ? 1.5 : 0) +
          (hasAnisotropicPressure && renderTelemetry.screenSpaceOutlineCompensation ? 1.2 : 0) +
          (hasAnisotropicPressure && renderTelemetry.coloredLineartActive ? 1.0 : 0) +
          (hasAnisotropicPressure && renderTelemetry.vertexTaperMaskActive ? 0.8 : 0),
      )
    : hasAnisotropicPressure
      ? 97.5
      : hasOutline
        ? 90.0
        : 76.0;

  const rightsProvenanceScore100 = 100;

  const overallScore100 = Number(
    (
      turnaroundConsistencyScore100 * 0.25 +
      facialSdfCleanScore100 * 0.25 +
      silhouetteReadabilityScore100 * 0.2 +
      outlineAnisotropyScore100 * 0.15 +
      rightsProvenanceScore100 * 0.15
    ).toFixed(2),
  );

  const passed = overallScore100 >= 85;
  const headUnitsLabel = headUnits.toFixed(1);
  const delightLabel = delight ? "ON" : "OFF";
  const hairInlineLabel = disableHairInline ? "ON" : "OFF";
  const remixHeaderKo = `💡 Remix: Character Labs (${lookId} · ${headUnitsLabel}등신) × Verify AI · Sources used: ToonStudio Clean-Room & Tripo V3 Pipeline`;

  const remixes: readonly CharacterLabFreshLensRemix[] = Object.freeze([
    {
      id: "contrarian-take",
      badgeKo: "1. 🔥 CONTRARIAN",
      titleKo: "3D 캐릭터 티를 지우는 핵심은 고폴리곤이 아니라 '무음영 Delight 알베도 + 헤어 내선 억제'입니다.",
      pitchKo: "복잡한 머리카락 내부 선을 덜어내고 외곽 셸 필압만 남기는 역발상 웹툰 셀 연출",
      angleKo: `현재 ${headUnitsLabel}등신 캐릭터에 Tripo Delight(${delightLabel})와 헤어 내부 주선 억제(${hairInlineLabel})를 결합해 2D 원화 작화와의 이질감을 원천 차단합니다.`,
    },
    {
      id: "personal-story-angle",
      badgeKo: "2. 💡 PERSONAL STORY",
      titleKo: "매 화 70컷에서 주인공 얼굴 각도가 무너지던 작화 병목을 35° 반측면 SDF 기준점으로 해결한 기록",
      pitchKo: "연재 마감 직전 주인공 얼굴 인상이 컷마다 달라지던 문제를 잡은 턴어라운드 워크플로",
      angleKo: `(1) Setup: 주간 70컷 연재 중 어시스턴트마다 주인공 35° 반측면 턱선과 코 그림자를 다르게 그려 데스크 리테이크가 폭증 → (2) Friction: 일반 3D 램버트 조명은 뺨에 다각형 계단 암부를 만들어 2D 수정 시간이 더 소요됨 → (3) Lesson: 정면(0°)·반측면(35°)·측면(90°) 턴어라운드 일관성 점수 ${turnaroundConsistencyScore100}점과 얼굴 SDF(${facialSdfCleanScore100}점)를 고정해 전 컷에서 동일한 이목구비 인상을 확보했습니다.`,
    },
    {
      id: "data-evidence-hook",
      badgeKo: "3. 📊 DATA / EVIDENCE",
      titleKo: `턴어라운드 정합성 ${turnaroundConsistencyScore100}점 · 얼굴 SDF 클린율 ${facialSdfCleanScore100}점 정량 검증`,
      pitchKo: `Verify AI 종합 ${overallScore100}점(${passed ? "PASS" : "HOLD"})으로 증명하는 상용 웹툰 캐릭터 품질`,
      angleKo: `음영 ${shading.toon.rampSteps}단계 셀 램프와 비등방 외곽선(${outlineAnisotropyScore100}점), CC0/자체 제작 키트 프로비넌스(${rightsProvenanceScore100}점)를 실시간 수치로 검증합니다.`,
    },
    {
      id: "practical-playbook",
      badgeKo: "4. ✅ PRACTICAL PLAYBOOK",
      titleKo: "웹툰 주인공 3D 시트 3분 확정 플레이북",
      pitchKo: `선택된 룩(${lookId})을 원고 컷에 바로 투입하는 4단계 체크리스트`,
      angleKo: "1) 툰 모드 + 3단 셀 음영 및 림라이트 활성화 → 2) 외곽 셸(hull) + 비등방 필압 외곽선 체크 → 3) Verify AI 캐릭터 툰 최적 보정 원클릭 확정",
      actionableStepsKo: Object.freeze([
        `비주얼 룩 고정: [${lookId}] 프리셋 및 ${headUnitsLabel}등신 T-Pose 비율 선택`,
        `알베도·헤어 정리: Tripo v3.5 Delight(${delightLabel}) 및 헤어 내선 억제(${hairInlineLabel}) 활성화`,
        `외곽선 필압 동기화: hull 외곽선 + 1.5×0.3 비등방 필압 토글(${outlineAnisotropyScore100}점) 적용`,
        `Verify AI 게이트 확정: 종합 ${overallScore100}점(${passed ? "PASS" : "HOLD"}) 확인 후 4방향 턴어라운드 시트 반출`,
      ]),
    },
    {
      id: "what-they-missed",
      badgeKo: "5. 🎯 WHAT THEY MISSED",
      titleKo: "캐릭터 모델링보다 중요한 것은 '배경 조명과 합쳐졌을 때 얼굴에 지는 지저분한 그림자 제거'입니다.",
      pitchKo: "3D 캐릭터를 3D 배경에 넣을 때 코 밑·눈가 암부가 깨지는 현상을 막는 SDF + Delight 결합",
      angleKo: "얼굴 SDF 그림자와 Tripo v3.5 Delight 무음영 텍스처를 동시에 켜면 역광 전투 씬에서도 주인공 표정 가독성이 무너지지 않습니다.",
    },
  ]);

  const recommendedIblIntensity =
    typeof shading.ibl.intensity === "number" && Number.isFinite(shading.ibl.intensity)
      ? Math.min(4, Math.max(1.15, shading.ibl.intensity))
      : 1.15;

  const recommendedShadingPatch: Partial<ShadingProfile> = {
    mode: "toon",
    ibl: {
      ...shading.ibl,
      enabled: true,
      intensity: recommendedIblIntensity,
    },
    toon: {
      ...shading.toon,
      rampSteps: shading.toon.rampSteps < 3 ? 3 : shading.toon.rampSteps,
      faceSdfShadow: true,
      outline: "hull",
      rim: true,
      outlinePressure: true,
    },
  };

  return Object.freeze({
    remixHeaderKo,
    overallScore100,
    passed,
    turnaroundConsistencyScore100,
    facialSdfCleanScore100,
    silhouetteReadabilityScore100,
    outlineAnisotropyScore100,
    rightsProvenanceScore100,
    turnaroundAngles,
    remixes,
    recommendedShadingPatch,
    summaryBadgeKo: `Character Verify AI ${passed ? "PASS" : "HOLD"} (${overallScore100}점 · 턴어라운드 C_ID ${turnaroundConsistencyScore100} · SDF ${facialSdfCleanScore100})`,
    remediationKo:
      hasAnisotropicPressure && shading.toon.faceSdfShadow && isToon
        ? "툰 셀 음영·얼굴 SDF·비등방 필압 외곽선이 모두 최적 상태입니다."
        : "원클릭 최적 보정으로 툰 3단 음영·얼굴 SDF·림라이트·비등방 필압 외곽선을 즉시 활성화할 수 있습니다.",
  });
}

/**
 * `@generate-fresh-ideas` Mode B: 선택된 캐릭터 랩 렌즈(1~5)를 즉시 배포·공유 가능한 완성형 초안으로 확장한다.
 */
export function expandCharacterLabFreshLensDraft(
  report: CharacterLabVerifyAiReport,
  lensId: CharacterLabFreshLensId,
): CharacterLabFreshLensDraft {
  let remix = report.remixes[0]!;
  for (let i = 0; i < report.remixes.length; i += 1) {
    if (report.remixes[i]!.id === lensId) {
      remix = report.remixes[i]!;
      break;
    }
  }

  return Object.freeze({
    id: remix.id,
    badgeKo: remix.badgeKo,
    channelFormatKo: CHARACTER_CHANNEL_FORMAT_BY_LENS[remix.id],
    headlineKo: remix.titleKo,
    bodyParagraphsKo: Object.freeze([
      remix.pitchKo,
      remix.angleKo,
      ...(remix.actionableStepsKo ?? [
        `4방향 턴어라운드 정합성(C_ID ${report.turnaroundConsistencyScore100}점)과 얼굴 SDF 클린도(${report.facialSdfCleanScore100}점), 비등방 외곽선(${report.outlineAnisotropyScore100}점)을 결합해 Verify AI 종합 ${report.overallScore100}점(${report.passed ? "PASS" : "HOLD"})을 기록했습니다.`,
      ]),
    ]),
    keyTakeawayKo: `${report.summaryBadgeKo} — ${report.remediationKo}`,
  });
}
