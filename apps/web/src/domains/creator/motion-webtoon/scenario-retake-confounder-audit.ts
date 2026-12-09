/**
 * 디렉터 리테이크(`◀/▶`) 실효 수율 및 `WanVideo I2V` 모션 길이·강도 교란 변수 분리 진단 엔진.
 *
 * - 배치 렌더링 원패스율만으로는 포착되지 않는 디렉터 샷 리테이크 누적 오버헤드를 집계한다.
 * - 상관·인과 오판 방지(REQ-082): `wanvideo-i2v` 리테이크 증가가 프롬프트·체크포인트 결함인지,
 *   과도한 샷 길이(`durationSec > 6`)·고강도 카메라 흔들림(`shake`) 때문인지 분리 진단한다.
 * - 원고 본문·프롬프트를 노출하지 않고 4요소 측정 슬롯(`[대상·기간·지표·단위]`, REQ-086) 비교 행을 제공한다.
 */

import type {
  ComfyWorkflowTemplateId,
  ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";

import type { ScenarioRuntimeYieldEvent } from "./scenario-runtime-yield-telemetry";

export const WANVIDEO_SAFE_DURATION_MAX_SECONDS = 6;

export interface TemplateConfounderEvidenceRow {
  readonly templateId: Extract<
    ComfyWorkflowTemplateId,
    "sdxl-base" | "controlnet-ipadapter-hybrid" | "wanvideo-i2v"
  >;
  readonly templateLabelKo: string;
  readonly measurementSlotKo: string;
  readonly observedValueKo: string;
  readonly confounderGuardKo: string;
  readonly prescriptionKo: string;
  readonly hasConfounderWarning: boolean;
}

export interface ScenarioRetakeConfounderReport {
  readonly totalShots: number;
  readonly totalRetakeVersions: number;
  readonly extraRetakeCount: number;
  readonly retakeOverheadPercent: number;
  readonly overlongShotSceneNumbers: readonly number[];
  readonly highMotionShakeSceneNumbers: readonly number[];
  readonly unanchoredDialogueSceneNumbers: readonly number[];
  readonly evidenceRows: readonly TemplateConfounderEvidenceRow[];
  readonly headlinePrescriptionKo: string;
}

function roundPercent(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 100);
}

/** 시나리오 노드 그래프와 런타임 수율 로그에서 리테이크 오버헤드 및 모션·얼굴 잠금 교란 변수를 분리 진단한다. */
export function auditScenarioRetakeAndConfounders(input: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly events: readonly ScenarioRuntimeYieldEvent[];
  readonly activeTemplateId?: ComfyWorkflowTemplateId;
  readonly hasFaceAnchor?: boolean;
}): ScenarioRetakeConfounderReport {
  const { graph, events, activeTemplateId, hasFaceAnchor = false } = input;
  let totalShots = 0;
  let totalRetakeVersions = 0;
  const overlongScenes = new Set<number>();
  const shakeScenes = new Set<number>();
  const unanchoredDialogueScenes = new Set<number>();

  const sdxlDialogueSceneEvents = new Set<number>();
  for (const ev of events) {
    if (ev.kind === "comfy-conti" && ev.templateId === "sdxl-base") {
      sdxlDialogueSceneEvents.add(ev.sceneNumber);
    }
  }

  for (const scene of graph.scenes) {
    const hasDialogue = scene.dialogues.length > 0;
    const usedSdxlOnScene =
      sdxlDialogueSceneEvents.has(scene.sceneNumber) ||
      (activeTemplateId === "sdxl-base" && !hasFaceAnchor);
    if (hasDialogue && usedSdxlOnScene) {
      unanchoredDialogueScenes.add(scene.sceneNumber);
    }

    for (const shot of scene.shots) {
      totalShots += 1;
      const versionCount = Math.max(1, shot.retakes.length);
      totalRetakeVersions += versionCount;
      const activeTake =
        shot.retakes[shot.activeRetakeIndex] ?? shot.retakes[0];
      if (!activeTake) continue;
      if (activeTake.durationSec > WANVIDEO_SAFE_DURATION_MAX_SECONDS) {
        overlongScenes.add(scene.sceneNumber);
      }
      if (activeTake.cameraMotion === "shake") {
        shakeScenes.add(scene.sceneNumber);
      }
    }
  }

  const extraRetakeCount = Math.max(0, totalRetakeVersions - totalShots);
  const retakeOverheadPercent = roundPercent(
    extraRetakeCount,
    Math.max(1, totalRetakeVersions),
  );

  const sdxlEvents = events.filter(
    (e) => e.kind === "comfy-conti" && e.templateId === "sdxl-base",
  );
  const hybridEvents = events.filter(
    (e) =>
      e.kind === "comfy-conti" &&
      e.templateId === "controlnet-ipadapter-hybrid",
  );
  const hybridLineartReworks = events.filter(
    (e) =>
      e.kind === "layered-roundtrip" &&
      e.templateId === "controlnet-ipadapter-hybrid" &&
      e.roundtripTargetStage === "lineart",
  );
  const wanEvents = events.filter(
    (e) =>
      (e.kind === "comfy-conti" || e.kind === "director-video") &&
      (e.templateId === "wanvideo-i2v" || e.kind === "director-video"),
  );

  const overlongSceneList = [...overlongScenes].sort((a, b) => a - b);
  const shakeSceneList = [...shakeScenes].sort((a, b) => a - b);
  const unanchoredList = [...unanchoredDialogueScenes].sort((a, b) => a - b);
  const hasWanConfounder =
    overlongSceneList.length > 0 || shakeSceneList.length > 0;

  const sdxlRate =
    sdxlEvents.length > 0
      ? `${roundPercent(sdxlEvents.filter((e) => e.adopted).length, sdxlEvents.length)}% (${sdxlEvents.length}회)`
      : "[배경 단독 컷·최근 14일·원패스 채택률·%]";

  const hybridReworkRate =
    hybridEvents.length > 0
      ? `선화 재작업 ${roundPercent(hybridLineartReworks.length, hybridEvents.length)}% (${hybridLineartReworks.length}/${hybridEvents.length})`
      : "[대화 컷·회차당·선화 재작업 역전송률·%]";

  const wanObserved =
    totalShots > 0
      ? `추가 리테이크 ${extraRetakeCount}회 (${retakeOverheadPercent}%)${wanEvents.length > 0 ? ` · 영상 실행 ${wanEvents.length}회` : ""}`
      : "[WanVideo I2V 적용 컷·회차당·리테이크 발생 횟수·회/컷]";

  const evidenceRows: readonly TemplateConfounderEvidenceRow[] = [
    {
      templateId: "sdxl-base",
      templateLabelKo: "기본 SDXL",
      measurementSlotKo: "[배경 단독 컷·회차당·원패스 채택률·%]",
      observedValueKo: sdxlRate,
      confounderGuardKo:
        unanchoredList.length > 0
          ? `인물 대사 씬(#${unanchoredList.join(", #")}) 혼입 감지`
          : "인물 대사 유무 분리 정상",
      prescriptionKo:
        unanchoredList.length > 0
          ? "대사 포함 씬은 얼굴 이탈 방지를 위해 ipadapter-faceid 또는 복합 잠금 전환 권고"
          : "배경·소품 단독 설정 컷에만 기본 SDXL 유지",
      hasConfounderWarning: unanchoredList.length > 0,
    },
    {
      templateId: "controlnet-ipadapter-hybrid",
      templateLabelKo: "선화+얼굴 복합 잠금",
      measurementSlotKo: "[대화 컷·회차당·선화 재작업 역전송률·%]",
      observedValueKo: hybridReworkRate,
      confounderGuardKo: "채색 마감 이관(03 채색)과 구조 재작업(02 선화) 분리 집계",
      prescriptionKo:
        hybridLineartReworks.length > 0
          ? "2인 대화 씬은 dual-diagonal 말풍선 안전영역 마스크를 먼저 고정해 선화 침범 차단"
          : "선화 가이드·얼굴 시트 복합 잠금 수율 안정",
      hasConfounderWarning: hybridLineartReworks.length >= 2,
    },
    {
      templateId: "wanvideo-i2v",
      templateLabelKo: "WanVideo I2V 모션",
      measurementSlotKo: "[모션 샷·회차당·리테이크 교체 횟수·회/컷]",
      observedValueKo: wanObserved,
      confounderGuardKo: hasWanConfounder
        ? [
            overlongSceneList.length > 0
              ? `6초 초과 샷(씬 #${overlongSceneList.join(", #")})`
              : "",
            shakeSceneList.length > 0
              ? `고강도 흔들림(씬 #${shakeSceneList.join(", #")})`
              : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : "샷 길이 6초 이하·모션 강도 통제 정상",
      prescriptionKo: hasWanConfounder
        ? "프롬프트·체크포인트 교체 전 샷 길이를 6초 이하로 줄이고 흔들림 강도를 먼저 감쇠해 주세요"
        : "정지 콘티 시드 고정 후 3.5~6초 범위에서 I2V 변환 유지",
      hasConfounderWarning: hasWanConfounder,
    },
  ];

  const headlinePrescriptionKo = hasWanConfounder
    ? `리테이크 교란 변수 감지: 프롬프트 수정 전 씬 #${[...new Set([...overlongSceneList, ...shakeSceneList])].join(", #")}의 샷 길이(6초 이하)·흔들림 강도를 먼저 낮춰 주세요.`
    : unanchoredList.length > 0
      ? `대사 인물 씬(#${unanchoredList.join(", #")})에 얼굴 레퍼런스 잠금이 빠져 있어요. 복합(Hybrid) 템플릿 전환 시 리테이크를 줄일 수 있어요.`
      : `총 ${totalShots}개 디렉터 샷(추가 리테이크 ${extraRetakeCount}회)에서 모션 길이·얼굴 잠금 교란 변수가 안정 범위예요.`;

  return {
    totalShots,
    totalRetakeVersions,
    extraRetakeCount,
    retakeOverheadPercent,
    overlongShotSceneNumbers: overlongSceneList,
    highMotionShakeSceneNumbers: shakeSceneList,
    unanchoredDialogueSceneNumbers: unanchoredList,
    evidenceRows,
    headlinePrescriptionKo,
  };
}
