/**
 * 전제(Premise) 시한폭탄 데드라인(Ticking-Clock) & 비가역 상실 대가(Irreversible Forfeit Stakes) 설계기.
 *
 * - 선할당 `Float64Array(4)` `[시한 압박도, 상실 비가역성, 개인적 대가 깊이, 종합 긴박도]` 위에서
 *   기한과 실패 대가가 모호한 한 줄 전제에 구체적 제한 시간과 돌이킬 수 없는 상실 조건을 결합한다.
 */

export interface TickingClockStakesReport {
  readonly hasTickingClockDeadline: boolean;
  readonly hasIrreversibleForfeit: boolean;
  readonly urgencyScore: number;
  readonly suggestedDeadlineKo: string;
  readonly suggestedForfeitKo: string;
  readonly summaryKo: string;
}

const DEADLINE_PATTERNS = /자정|시간\s*안|분\s*안|새벽|종이\s*울리|마감|해가\s*지기|오늘\s*밤|사흘|72시간|카운트다운/u;
const FORFEIT_PATTERNS = /영영|잃|박탈|소멸|파기|목숨|기억이\s*지워|추방|대가로|실패하면|못하면/u;

export function auditPremiseTickingClockStakes(
  rawPremise: string,
): TickingClockStakesReport {
  const clean = rawPremise.trim();
  // 선할당 Float64Array(4): [deadline, forfeit, baseDepth, urgencyScore]
  const vec = new Float64Array(4);

  const hasTickingClockDeadline = DEADLINE_PATTERNS.test(clean);
  const hasIrreversibleForfeit = FORFEIT_PATTERNS.test(clean);

  vec[0] = hasTickingClockDeadline ? 44 : 0;
  vec[1] = hasIrreversibleForfeit ? 44 : 0;
  vec[2] = clean.length >= 8 ? 12 : 0;
  vec[3] = Math.min(100, Math.round(vec[0] + vec[1] + vec[2]));

  const suggestedDeadlineKo = hasTickingClockDeadline
    ? "명시적 제한 시간 작동 중"
    : "자정 마지막 종이 울리기 전 단 3시간 안에";
  const suggestedForfeitKo = hasIrreversibleForfeit
    ? "비가역적 상실 대가 명시됨"
    : "실패하면 소중한 사람의 기억에서 자신의 존재가 영영 소멸된다";

  const urgencyScore = vec[3];
  const summaryKo =
    urgencyScore >= 85
      ? `시한·대가 긴박도 ${urgencyScore}점 (데드라인 + 비가역 대가)`
      : `시한·대가 긴박도 ${urgencyScore}점 (제한 시간·상실 조건 보강 가능)`;

  return {
    hasTickingClockDeadline,
    hasIrreversibleForfeit,
    urgencyScore,
    suggestedDeadlineKo,
    suggestedForfeitKo,
    summaryKo,
  };
}

export function injectTickingClockStakesIntoPremise(rawPremise: string): {
  readonly escalatedPremise: string;
  readonly afterReport: TickingClockStakesReport;
} {
  const clean = rawPremise.trim().replace(/[.。]+$/u, "") || "비 오는 옥상에서 옛 연인과 다시 마주쳤다";
  const before = auditPremiseTickingClockStakes(clean);
  if (before.hasTickingClockDeadline && before.hasIrreversibleForfeit) {
    return {
      escalatedPremise: clean,
      afterReport: before,
    };
  }

  const clauses: string[] = [];
  if (!before.hasTickingClockDeadline) {
    clauses.push("자정 마지막 열차가 떠나기 전 단 3시간 안에 진실을 밝혀야 하며");
  }
  if (!before.hasIrreversibleForfeit) {
    clauses.push("실패하면 서로에 대한 기억을 대가로 영영 잃게 된다");
  }

  const escalatedPremise = `${clean} — ${clauses.join(", ")}.`;
  return {
    escalatedPremise,
    afterReport: auditPremiseTickingClockStakes(escalatedPremise),
  };
}

export function exportTickingClockStakesJson(rawPremise: string): string {
  const report = auditPremiseTickingClockStakes(rawPremise);
  return JSON.stringify(
    {
      schema: "toonstudio.ticking-clock-stakes-blueprint/1.0",
      inputPremise: rawPremise.trim(),
      ...report,
    },
    null,
    2,
  );
}
