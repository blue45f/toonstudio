/**
 * Cross-Labs 5-Lens Full Draft Expansion Generator (`studio-cross-labs-5-lens-drafts.ts`).
 *
 * 5대 크리에이티브 렌즈(Contrarian Take, Personal Story Hook, Data / Evidence Angle,
 * Practical Playbook, What They Missed)를 실측 Cross-Labs 리포트 기반으로 확장 생성한다.
 * 장식 이모지와 근거 없는 수치를 쓰지 않고 입력 리포트의 실측 값만 반영한다.
 */

import type { FreshIdeaLensId } from "./studio-bg3d-fresh-ideas-verify-ai";
import type { CrossLabsUnifiedProductionReport } from "./studio-cross-labs-production-bridge";

export interface ExpandedCrossLabsLensDraft {
  readonly id: FreshIdeaLensId;
  readonly badgeKo: string;
  readonly channelFormatKo: string;
  readonly headlineKo: string;
  readonly bodyParagraphsKo: readonly string[];
  readonly keyTakeawayKo: string;
}

export function buildAllFiveCrossLabsFullDrafts(
  report: CrossLabsUnifiedProductionReport,
): readonly ExpandedCrossLabsLensDraft[] {
  const { coherence, sceneObjectsSynced, strokeCalibration } = report;

  return Object.freeze([
    {
      id: "contrarian-take",
      badgeKo: "1. CONTRARIAN TAKE",
      channelFormatKo: "기술 블로그 / 아키텍처 칼럼",
      headlineKo:
        "3D 배경·3D 캐릭터·2D 브러시를 각각 고도화해도 컷이 어색한 진짜 이유 — 승부처는 '개별 스펙'이 아니라 '교차 정합성(X_LABS)'이에요",
      bodyParagraphsKo: [
        "웹툰 제작 현장에서 3D 배경, 3D 캐릭터, 2D 브러시 도구는 각자 빠르게 발전해 왔어요. 하지만 세 작업물을 한 컷에 합치는 순간 독자는 배경 위에 인물을 따로 얹은 듯한 이질감을 바로 감지해요.",
        `원인은 개별 도구의 스펙 부족이 아니라 세 도구의 광원 각도, 외곽선 필압 비율, 원근 투영 기준선이 서로 다른 좌표계에서 따로 계산되기 때문이에요. 이번 실측에서는 조명 정합(${coherence.bg3dToCharacterLightingMatch100}점)·선폭 조화(${coherence.characterToBrushLineWeightMatch100}점)·원근 스냅(${coherence.bg3dToBrushPerspectiveSnap100}점)을 단일 모델로 묶어 Cross-Labs 정합성 지수 X_LABS ${coherence.crossLabsCoherenceIndex100}점을 기록했어요.`,
      ],
      keyTakeawayKo: `개별 랩스의 고립된 스펙보다 3대 랩스 교차 정합성(X_LABS ${coherence.crossLabsCoherenceIndex100}점)이 실전 웹툰 원고의 완성도를 좌우해요.`,
    },
    {
      id: "personal-story-hook",
      badgeKo: "2. PERSONAL STORY HOOK",
      channelFormatKo: "창작자 커뮤니티 / 제작기 에세이",
      headlineKo:
        "마감 새벽, 3D 배경 위에서 붕 떠 보이던 주인공 선화를 Cross-Labs 동기화로 정리한 현장 기록",
      bodyParagraphsKo: [
        "[Setup] 주간 연재 마감 직전, 3D 배경 씬 위에 캐릭터 레이어를 얹었을 때 배경의 광각 역광과 캐릭터의 평면 조명이 충돌해 주인공이 화면에서 겉돌고 있었어요.",
        "[Friction] 기존 흐름에서는 3D 배경 외곽선을 수작업으로 덜어내고 인물 펜선을 다시 덧그려야 했고, 카메라 화각이 조금만 바뀌어도 2D 이펙트 선화가 함께 어긋나는 반복 수정이 이어졌어요.",
        `[Lesson] Cross-Labs 브리지와 Linked Ink 보호를 적용하자 캐릭터 외곽선(${strokeCalibration.calibratedOutlineWidthMm}mm)과 브러시 선폭(${strokeCalibration.calibratedBrushStrokePx}px, 비율 ${strokeCalibration.effectiveRatio})이 선폭 조화 ${coherence.characterToBrushLineWeightMatch100}점으로 정렬되어 반복 덧그리기 공정을 줄였어요. 실제 컷별 단축 소요시간은 [측정 필요: 팀 실작업 스톱워치 계측] 항목으로 별도 기록해요.`,
      ],
      keyTakeawayKo:
        "분업화된 스튜디오의 주요 손실인 '레이어 합치기 재작업'을 광원·선폭·원근 동기화 절차로 줄였어요.",
    },
    {
      id: "data-evidence-angle",
      badgeKo: "3. DATA / EVIDENCE ANGLE",
      channelFormatKo: "엔지니어링 벤치마크 리포트 / 릴리스 노트",
      headlineKo: `통합 Verify AI ${coherence.unifiedVerifyAiReleaseScore100}점 · Cross-Labs X_LABS ${coherence.crossLabsCoherenceIndex100}점 · 3D 라이브 오브젝트 ${sceneObjectsSynced}종 실측 검증`,
      bodyParagraphsKo: [
        `감각적 인상이 아니라 결정론적 실측 지표로 웹툰 파이프라인의 정합성을 점검해요. 3D 배경 씬(${sceneObjectsSynced}개 동기화 오브젝트), 프리플라이트 게이트, 캐릭터 작업실 실측값, 브러시 랩 선폭 계측을 단일 평가 파이프라인에서 함께 집계했어요.`,
        `실측 결과 조명 정합 ${coherence.bg3dToCharacterLightingMatch100}점, 선폭 조화 ${coherence.characterToBrushLineWeightMatch100}점, 원근 스냅 ${coherence.bg3dToBrushPerspectiveSnap100}점을 기록했고 통합 릴리스 점수는 ${coherence.unifiedVerifyAiReleaseScore100}점(${coherence.releaseGatePassed ? "PASS" : "HOLD"})이에요.`,
      ],
      keyTakeawayKo: `자동화 단위·통합 회귀 검증과 Verify AI ${coherence.unifiedVerifyAiReleaseScore100}점 정량 게이트로 3대 랩스 정합성을 지속 점검해요.`,
    },
    {
      id: "practical-playbook",
      badgeKo: "4. PRACTICAL PLAYBOOK",
      channelFormatKo: "스튜디오 표준 운영 절차 (SOP 체크리스트)",
      headlineKo:
        "3D 배경·캐릭터·브러시 통합 작화부터 Verify AI 품질 점검까지 4단계 실행 플레이북",
      bodyParagraphsKo: [
        "1단계 (3D 배경 · 5-Lens 연출): 콘티 아키타입과 5-Lens 카메라 구도(초점거리·더치 롤·6-Pass LT)를 선택해 세로 스크롤 안전영역(B_SZ)을 먼저 확정해요.",
        "2단계 (캐릭터 작업실 · 3D 포저): 웹툰 툰 셰이더·외곽선 두께와 콘티 컷 기반 포즈·카메라(18/35/85mm)를 실측 버스(Telemetry)에 기록해요.",
        `3단계 (브러시 랩 · 선폭 정렬): 캐릭터 외곽선(${strokeCalibration.calibratedOutlineWidthMm}mm) 대비 권장 비율(${strokeCalibration.targetRatio})에 맞춰 G펜 선폭(${strokeCalibration.calibratedBrushStrokePx}px)과 Linked Ink 투영을 맞춰요.`,
        "4단계 (Verify AI · Rights BOM): 저작권 BOM과 3대 랩스 정합성(X_LABS)이 통과 상태인지 확인한 뒤 원고 내보내기를 확정해요.",
      ],
      keyTakeawayKo:
        "4단계 체크리스트만으로 3D 배경, 캐릭터, 브러시 실측 연동과 출고 전 품질 검사를 일관되게 마칠 수 있어요.",
    },
    {
      id: "what-they-missed",
      badgeKo: "5. WHAT THEY MISSED",
      channelFormatKo: "워크플로우 & 런타임 일관성 아키텍처 메모",
      headlineKo:
        "창작 툴 고도화가 놓치기 쉬운 마지막 사각지대 — 로컬 작업 환경과 운영 배포 간의 재현 일관성",
      bodyParagraphsKo: [
        "대부분의 웹툰 제작 도구는 개별 기능 추가에 집중하느라 작가의 로컬 작업실 환경과 웹 배포 환경 사이의 3D 예산·렌더링 조건 차이를 놓치기 쉬워요.",
        "ToonStudio는 로컬 브라우저 OPFS 저장소, GLB 예산 점검(desktop-hero@1 · mobile-hero@1), 결정론적 시드 기반 콘티·카메라 프리셋을 단일 계약으로 묶어 작업실과 배포 환경에서 동일한 컷 구도를 재현해요.",
      ],
      keyTakeawayKo:
        "로컬 우선 저장소와 결정론적 카메라·예산 계약을 함께 묶어야 실전 연재 환경에서 안정적으로 재현돼요.",
    },
  ]);
}
