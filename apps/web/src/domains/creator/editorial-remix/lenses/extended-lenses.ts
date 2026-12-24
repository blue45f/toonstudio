/**
 * Extended 9-Lens Pack (06 ~ 14) for Fresh Ideas Engine (REQ-041 ~ REQ-049).
 * Separated from `fresh-ideas-lenses-engine.ts` to keep every source module well below the 800-line ceiling.
 */

import type { MultiSourceIngestionBundle } from "./source-thesis-deconstruct";
import type { ExtendedLensDefinition, FreshIdeaLensCardV2 } from "./orthogonal-lenses";

import { resolveJosa } from "@/shared/lib/resolve-josa";

function resolveExtendedRegulatedSafetyNoteKo(bundle: MultiSourceIngestionBundle): string | undefined {
  if (bundle.regulatedDomain === "none") return undefined;
  return `민감 도메인(${bundle.regulatedDomain}) 안전선 적용: 의학적·법률적·투자 자문 단정을 배제하고 제도·운영 절차의 조건부 한계만 다뤄요.`;
}

function withExtendedSafety(
  bundle: MultiSourceIngestionBundle,
  card: FreshIdeaLensCardV2,
): FreshIdeaLensCardV2 {
  const safety = resolveExtendedRegulatedSafetyNoteKo(bundle);
  if (!safety) return Object.freeze(card);
  return Object.freeze({
    ...card,
    angleKo: `${card.angleKo} ${safety}`.trim(),
    regulatedSafetyNoteKo: safety,
  });
}

export const EXTENDED_LENS_PACK: readonly ExtendedLensDefinition[] = Object.freeze([
  {
    id: "historical-parallel",
    indexTag: "06",
    labelKo: "역사적 평행이론",
    labelEn: "Historical Parallel",
    bestForSourceKinds: ["article", "multi-doc", "newsletter-bundle"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "historical-parallel",
        indexTag: "06",
        labelKo: "역사적 평행이론",
        labelEn: "Historical Parallel",
        headlineKo: `${b.primaryTopic} 전환기가 DTP·컨테이너 표준화 초기와 닮은 구조`,
        angleKo: `과거 산업 전환기에도 승자는 도구 제작사가 아니라 표준 포맷과 검수 규격을 선점한 쪽이었어요. ${d.boundaryConditionKo}`,
        effortTagKo: "35분 비교 칼럼",
        falsifiableBoundaryKo:
          "단일 1인 실험 단계에서는 비정형 실험이 유리하지만 다인원 납품 체제로 넘어가는 순간 표준 규격 선점이 성과를 가른다.",
        fourBeatArcKo: Object.freeze([
          "과거 전환기: 신기술 초기마다 개별 도구가 난립하며 호환 비용이 폭증했다",
          "구조적 분기점: 속도를 뽐낸 팀보다 입출력 규격과 검수 기준을 통일한 팀이 시장을 장악했다",
          `현재 평행 구조: ${b.primaryTopic} 역시 기능 경쟁보다 공정 간 핸드오프 규격이 진짜 병목이다`,
          "실무 적용 원칙: 도구 종속 설정 대신 포맷·선굵기·레이어 명명 기준선부터 먼저 잠근다",
        ] as const),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "failure-autopsy",
    indexTag: "07",
    labelKo: "안티 패턴 부검",
    labelEn: "Failure Autopsy",
    bestForSourceKinds: ["changelog-pr", "meeting-transcript", "self-past-post"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "failure-autopsy",
        indexTag: "07",
        labelKo: "안티 패턴 부검",
        labelEn: "Failure Autopsy",
        headlineKo: `${b.primaryTopic} 조언을 어설프게 따라 하다 마감 직전 무너지는 3가지 패턴`,
        angleKo: `${d.survivorshipBiasNoteKo} 기준선 미고정, 예외 케이스 방치, 사후 검수 누락이 연쇄 붕괴를 불러요.`,
        effortTagKo: "25분 실패 부검",
        falsifiableBoundaryKo:
          "사전 샘플 1컷 파일럿 없이 전 회차에 일괄 적용할 때 마감 직전 재작업 위험이 급증한다.",
        playbookStepsKo: Object.freeze([
          {
            actionKo: "실패 징후 격리: 최근 반려된 작업물에서 반복된 오류 유형 1순위만 분리해요.",
            doneCriteriaKo: "완료 기준 (Done): 오류 재현 사례 2건과 발생 공정 단계 기록 완료",
          },
          {
            actionKo: "안전핀 삽입: 본 작업 진입 전에 핵심 규격 이탈을 막는 3항목 프리플라이트를 걸어요.",
            doneCriteriaKo: "완료 기준 (Done): 핸드오프 직전 자동/수동 점검 항목 3개 고정",
          },
          {
            actionKo: "롤백 경로 확보: 예외 장면 발생 시 즉시 복귀할 수 있는 기준 레이어 사본을 남겨요.",
            doneCriteriaKo: "완료 기준 (Done): 비파괴 원본 그룹 보존 규칙 팀 공지 완료",
          },
        ]),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "cross-domain-analogy",
    indexTag: "08",
    labelKo: "이종 산업 비유",
    labelEn: "Cross-Domain Analogy",
    bestForSourceKinds: ["visual-diagram", "slide-pdf", "article"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "cross-domain-analogy",
        indexTag: "08",
        labelKo: "이종 산업 비유",
        labelEn: "Cross-Domain Analogy",
        headlineKo: `항공기 이륙 전 체크리스트와 주방 브리게이드로 풀어낸 ${b.primaryTopic} 작동 원리`,
        angleKo: `${d.invertedMetaphorKo} 전문 주방이 피크 타임에 레시피를 즉흥 변경하지 않듯, 창작 공정도 사전 준비와 실행을 분리해야 해요.`,
        effortTagKo: "20분 비유 에세이",
        falsifiableBoundaryKo:
          "탐색적 컨셉 스케치 구간에서는 즉흥 변주가 유효하나 본 마감 라인에서는 사전 세팅 분리가 필수다.",
        fourBeatArcKo: Object.freeze([
          "타 산업 원칙: 파인다이닝 주방은 영업 시작 전에 재료 계량과 동선 세팅을 끝낸다",
          "창작 현장의 착시: 마감 중반에 브러시·조명·규격을 즉흥 탐색하며 실행 리듬을 끊는다",
          `원리 치환: ${b.primaryTopic}의 세팅 단계와 본 작화·집필 단계를 시간적으로 완전히 분리한다`,
          "현장 정착: 시작 첫 15분 세팅 잠금만으로 본 작업 중 의사결정 피로를 절반 이하로 줄인다",
        ] as const),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "three-year-backcast",
    indexTag: "09",
    labelKo: "3년 뒤 미래 역산",
    labelEn: "3-Year Backcast",
    bestForSourceKinds: ["newsletter-bundle", "multi-doc", "youtube-transcript"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "three-year-backcast",
        indexTag: "09",
        labelKo: "3년 뒤 미래 역산",
        labelEn: "3-Year Backcast",
        headlineKo: `2029년 시점에서 되돌아보면 지금 ${b.primaryTopic} 논쟁의 80%는 과도기 소음이다`,
        angleKo: `3년 뒤 기본 인프라가 된 상태에서 살아남는 경쟁력은 툴 숙련도가 아니라 ${d.concreteBehaviorTerms[0] ?? "품질 기준선 설계"} 역량이에요.`,
        effortTagKo: "30분 전망 글",
        falsifiableBoundaryKo:
          "단기 유행 기능 단축키는 12개월 내 대체되지만 팀 고유의 연출·검수 기준선 데이터는 3년 뒤에도 복리 자산으로 남는다.",
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "unit-economics",
    indexTag: "10",
    labelKo: "비용·단위경제 해부",
    labelEn: "Unit Economics Lens",
    bestForSourceKinds: ["sheet-csv", "slide-pdf"],
    buildCard: (b) =>
      withExtendedSafety(b, {
        id: "unit-economics",
        indexTag: "10",
        labelKo: "비용·단위경제 해부",
        labelEn: "Unit Economics Lens",
        headlineKo: `도입 라이선스 비용보다 4배 크게 작용하는 ${b.primaryTopic} 전환·재교육 단위경제`,
        angleKo: `겉으로 보이는 구독료보다 팀원 1인당 학습 곡선과 초기 4주간의 산출량 저하를 손익분기점 계산식에 넣어야 정확한 ROI가 나와요.`,
        effortTagKo: "40분 재무 분석",
        falsifiableBoundaryKo:
          "초기 4주 재교육 손실 시간보다 주간 반복 절감 시간이 커지는 회차부터 실질 순이익 구간에 진입한다.",
        retrievalPlaceholdersKo: Object.freeze([
          "[측정 필요: 팀원 1인당 시간당 인건비(원) 및 초기 적응 기간(주)]",
        ]),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "myth-vs-reality",
    indexTag: "11",
    labelKo: "초심자 오해 교정",
    labelEn: "Myth vs. Reality",
    bestForSourceKinds: ["community-comments", "youtube-transcript"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "myth-vs-reality",
        indexTag: "11",
        labelKo: "초심자 오해 교정",
        labelEn: "Myth vs. Reality",
        headlineKo: `${b.primaryTopic} 입문자가 가장 먼저 믿었다가 3개월 뒤 버리는 오해 3가지`,
        angleKo: resolveJosa(`${d.unspokenAssumptionsKo[0]}과(와) 현장 실무의 실제 제약 조건을 1:1 대조해 시행착오 기간을 줄여요.`),
        effortTagKo: "20분 대조표",
        falsifiableBoundaryKo:
          "튜토리얼 단일 예제와 주간 연속 납품 현장의 조건 차이를 구분하지 않으면 3개월 내 재세팅 비용이 발생한다.",
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "workflow-stack",
    indexTag: "12",
    labelKo: "실전 도구 파이프라인",
    labelEn: "Workflow & Stack",
    bestForSourceKinds: ["changelog-pr", "visual-diagram"],
    buildCard: (b) =>
      withExtendedSafety(b, {
        id: "workflow-stack",
        indexTag: "12",
        labelKo: "실전 도구 파이프라인",
        labelEn: "Workflow & Stack",
        headlineKo: `${b.primaryTopic} 개념을 내일 업무에 바로 꽂는 최소 도구 조합과 핸드오프 규칙`,
        angleKo: `거창한 올인원 교체 대신 입력·검증·배포 3단계 경계에 가벼운 자동 검수 게이트만 끼워 넣는 실전 스택을 정리해요.`,
        effortTagKo: "30분 스택 가이드",
        falsifiableBoundaryKo:
          "기존 주력 도구를 유지한 채 핸드오프 입출력 포맷만 고정해도 재작업의 과반이 줄어든다.",
        playbookStepsKo: Object.freeze([
          {
            actionKo: "입력 포맷 단일화: 파일 명명·해상도·레이어 폴더 트리를 1장 템플릿으로 고정해요.",
            doneCriteriaKo: "완료 기준 (Done): 신규 작업 생성용 기본 템플릿 파일 1종 배포",
          },
          {
            actionKo: "중간 검수 자동화: 다음 담당자에게 넘기기 전 필수 체크 3항목 통과 여부를 표시해요.",
            doneCriteriaKo: "완료 기준 (Done): 핸드오프 체크 배지 누락 건수 0건 확인",
          },
          {
            actionKo: "출고 패키지 검증: 최종 내보내기 직전 모바일 가독성과 권리 출처 목록을 스캔해요.",
            doneCriteriaKo: "완료 기준 (Done): 출고 직전 수정 회귀 횟수 전주 대비 감소 기록",
          },
        ]),
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "uncomfortable-tradeoff",
    indexTag: "13",
    labelKo: "윤리·역량 트레이드오프",
    labelEn: "Uncomfortable Trade-off",
    bestForSourceKinds: ["article", "community-comments"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "uncomfortable-tradeoff",
        indexTag: "13",
        labelKo: "윤리·역량 트레이드오프",
        labelEn: "Uncomfortable Trade-off",
        headlineKo: `${b.primaryTopic} 자동화로 속도를 얻는 대신 팀이 조용히 잃어가는 주니어 기본기`,
        angleKo: `${d.secondOrderChainKo} 단기 효율을 높일수록 기초 판단력을 훈련할 기회가 줄어드는 역설을 정면으로 짚어요.`,
        effortTagKo: "35분 성찰 칼럼",
        falsifiableBoundaryKo:
          "반복 밑작업은 위임하되 핵심 연출·구조 판단 구간에 의도적 수동 리뷰 슬롯을 남겨야 팀 역량 퇴화를 막는다.",
        preservedUrls: b.preservedUrls,
      }),
  },
  {
    id: "scale-10x-01x",
    indexTag: "14",
    labelKo: "10x·0.1x 스케일 실험",
    labelEn: "10x / 0.1x Scale Test",
    bestForSourceKinds: ["meeting-transcript", "self-past-post", "sheet-csv"],
    buildCard: (b, d) =>
      withExtendedSafety(b, {
        id: "scale-10x-01x",
        indexTag: "14",
        labelKo: "10x·0.1x 스케일 실험",
        labelEn: "10x / 0.1x Scale Test",
        headlineKo: `1인 제작실(0.1x)과 50인 스튜디오(10x)에서 ${b.primaryTopic} 법칙이 정반대로 뒤집히는 순간`,
        angleKo: `${d.boundaryConditionKo} 규모가 10배 커지면 의사소통 비용이, 10분의 1로 줄면 의사결정 속도가 승부를 갈라요.`,
        effortTagKo: "25분 스케일 분석",
        falsifiableBoundaryKo:
          "인원 5명 미만에서는 경량 자율 규칙이, 15명 이상 분업 라인에서는 명문화된 표준 게이트가 더 높은 산출 효율을 낸다.",
        preservedUrls: b.preservedUrls,
      }),
  },
]);
