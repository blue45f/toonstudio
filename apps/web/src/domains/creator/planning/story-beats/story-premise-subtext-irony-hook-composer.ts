/**
 * 전제(Premise) 극적 아이러니 & 언행불일치 서브텍스트 간극(Dramatic Irony & Subtext Gap) 설계기.
 *
 * - 선할당 `Float64Array(4)` `[표면 대사 주장, 무의식 물리 행동 반증, 독자 독점 정보 우위, 종합 서브텍스트 점수]` 위에서
 *   단선적인 한 줄 전제를 3층 서브텍스트(`겉으로는 부정하지만`, `손끝의 미세 행동이 진심을 배반하고`,
 *   `독자만 아는 비대칭 진실`) 구조로 정교화한다.
 */

export interface DramaticIronySubtextReport {
  readonly hasSurfaceClaim: boolean;
  readonly hasInvoluntaryMicroAction: boolean;
  readonly hasReaderExclusiveIrony: boolean;
  readonly subtextTensionScore: number;
  readonly surfaceClaimSampleKo: string;
  readonly microActionBetrayalKo: string;
  readonly readerAdvantageNoteKo: string;
  readonly summaryKo: string;
}

const SURFACE_DENIAL_PATTERNS = /절대|아무렇지|모른 척|거절|외면|부정|냉정하게|관심 없/u;
const MICRO_ACTION_PATTERNS = /손끝|구두끈|문고리|시선|떨리|만지작|주머니|숨기|쥐고|멈칫/u;
const READER_IRONY_PATTERNS = /사실은|독자만|몰랐지만|숨긴 채|정체도 모른|이미 알고|비밀을 품은/u;

export function auditPremiseDramaticIronySubtext(
  rawPremise: string,
): DramaticIronySubtextReport {
  const clean = rawPremise.trim();
  // 선할당 Float64Array(4): [claim, microAction, irony, totalScore]
  const scores = new Float64Array(4);

  const hasSurfaceClaim = SURFACE_DENIAL_PATTERNS.test(clean);
  const hasInvoluntaryMicroAction = MICRO_ACTION_PATTERNS.test(clean);
  const hasReaderExclusiveIrony = READER_IRONY_PATTERNS.test(clean);

  scores[0] = hasSurfaceClaim ? 28 : clean.length >= 8 ? 14 : 0;
  scores[1] = hasInvoluntaryMicroAction ? 36 : 0;
  scores[2] = hasReaderExclusiveIrony ? 36 : 0;
  scores[3] = Math.min(100, Math.round(scores[0] + scores[1] + scores[2]));

  const baseTopic = clean || "재회한 두 사람";
  const surfaceClaimSampleKo = hasSurfaceClaim
    ? clean
    : `${baseTopic} 앞에서 끝내 아무렇지 않은 척 냉정하게 선을 긋는다`;
  const microActionBetrayalKo = hasInvoluntaryMicroAction
    ? "무의식적 손끝 동작이 표면 대사와 정면으로 배치됨"
    : "주머니 속 낡은 증표를 움켜쥔 손끝이 미세하게 떨리며 본심을 배반한다";
  const readerAdvantageNoteKo = hasReaderExclusiveIrony
    ? "등장인물이 모르는 비대칭 진실을 독자가 먼저 공유함"
    : "사실 상대가 그날의 익명 구원자였다는 비밀을 독자만 먼저 알게 된다";

  const subtextTensionScore = scores[3];
  const summaryKo =
    subtextTensionScore >= 78
      ? `서브텍스트·아이러니 ${subtextTensionScore}점 (언행 반증 + 독자 우위)`
      : `서브텍스트 밀도 ${subtextTensionScore}점 (언행불일치·아이러니 보강 가능)`;

  return {
    hasSurfaceClaim,
    hasInvoluntaryMicroAction,
    hasReaderExclusiveIrony,
    subtextTensionScore,
    surfaceClaimSampleKo,
    microActionBetrayalKo,
    readerAdvantageNoteKo,
    summaryKo,
  };
}

export function weaveDramaticIronySubtextIntoPremise(rawPremise: string): {
  readonly enrichedPremise: string;
  readonly afterReport: DramaticIronySubtextReport;
} {
  const clean = rawPremise.trim().replace(/[.。]+$/u, "") || "비 오는 옥상에서 옛 연인과 다시 마주쳤다";
  const before = auditPremiseDramaticIronySubtext(clean);
  if (before.hasSurfaceClaim && before.hasInvoluntaryMicroAction && before.hasReaderExclusiveIrony) {
    return {
      enrichedPremise: clean,
      afterReport: before,
    };
  }

  const additions: string[] = [];
  if (!before.hasSurfaceClaim) {
    additions.push("겉으로는 모른 척 냉정하게 돌아서지만");
  }
  if (!before.hasInvoluntaryMicroAction) {
    additions.push("주머니 속 증표를 쥔 손끝이 멈칫 떨리고");
  }
  if (!before.hasReaderExclusiveIrony) {
    additions.push("사실 상대가 이미 모든 비밀을 알고 있다는 걸 독자만 목격한다");
  }

  const enrichedPremise = `${clean} — ${additions.join(", ")}.`;
  return {
    enrichedPremise,
    afterReport: auditPremiseDramaticIronySubtext(enrichedPremise),
  };
}

export function exportDramaticIronySubtextJson(rawPremise: string): string {
  const report = auditPremiseDramaticIronySubtext(rawPremise);
  return JSON.stringify(
    {
      schema: "toonstudio.dramatic-irony-subtext-seed/1.0",
      inputPremise: rawPremise.trim(),
      ...report,
    },
    null,
    2,
  );
}
