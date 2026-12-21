/**
 * 웹툰 독자 잔존율(Survival Retention Curve) · 초반 3컷 훅 견인력 ·
 * 미리보기/유료 회차 전환 최적 절단점(Paywall Teaser Cut) 시뮬레이터 및 1클릭 훅 부스터.
 *
 * - 컷별 인지 하중(글자 밀도), 시각 대비(구도·조명 변주), 서사 텐션 변화율로부터
 *   독자 이탈 위험률 h_i 와 누적 잔존율 S_k = prod_{i<=k} (1 - h_i) 를 선할당 Float64Array 위에서 계산한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface CutRetentionTelemetry {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly survivalPct: number;
  readonly dropHazardPct: number;
  readonly curiosityScore: number;
}

export interface EpisodeRetentionPaywallReport {
  readonly openingHookScore: number;
  readonly predictedCompletionPct: number;
  readonly recommendedPaywallCutNumber: number;
  readonly paywallConversionScore: number;
  readonly sagCutNumbers: readonly number[];
  readonly cutTelemetry: readonly CutRetentionTelemetry[];
  readonly summaryKo: string;
}

function countCutChars(cut: PlotrCutCard): number {
  let n = 0;
  for (const d of cut.dialogues) n += d.text.trim().length;
  return n;
}

function hasCuriosityHookSignal(cut: PlotrCutCard): boolean {
  const joined = `${cut.actionSummary} ${cut.dialogues.map((d) => d.text).join(" ")} ${cut.foreshadowTag ?? ""}`;
  return /[?!…]|비밀|정체|설마|그때|순간|누구|왜|잠깐|열쇠|진실/u.test(joined);
}

/**
 * 회차 전체 컷의 누적 독자 잔존 곡선과 최적 미리보기 절단점(Paywall Teaser Cut)을 정량 시뮬레이션한다.
 */
export function simulateEpisodeRetentionAndPaywall(
  doc: PlotrDocumentState,
): EpisodeRetentionPaywallReport {
  const n = doc.cuts.length;
  if (n === 0) {
    return {
      openingHookScore: 0,
      predictedCompletionPct: 0,
      recommendedPaywallCutNumber: 1,
      paywallConversionScore: 0,
      sagCutNumbers: [],
      cutTelemetry: [],
      summaryKo: "컷이 생성되면 독자 잔존율과 최적 유료 미리보기 절단점을 계산해요.",
    };
  }

  const hazards = new Float64Array(n);
  const survivals = new Float64Array(n);
  const curiosity = new Float64Array(n);
  const sagCutNumbers: number[] = [];

  let survival = 1.0;
  for (let i = 0; i < n; i += 1) {
    const cut = doc.cuts[i]!;
    const prev = i > 0 ? doc.cuts[i - 1]! : null;
    const chars = countCutChars(cut);

    // 기본 이탈 위험률 1.2% + 과밀 대사 페널티 + 연속 동일 구도·저텐션 루즈함 페널티
    let hazard = 0.012;
    if (chars > 46) hazard += Math.min(0.055, (chars - 46) * 0.0011);
    if (i < 2 && chars > 36) hazard += 0.024; // 초반 2컷 텍스트 벽은 즉시 이탈 유발
    if (cut.tensionScore < 38) hazard += 0.018;
    if (
      prev &&
      (prev.framingPreset ?? "bust") === (cut.framingPreset ?? "bust") &&
      prev.cameraSide === cut.cameraSide
    ) {
      hazard += 0.015;
    }

    // 시각 임팩트·질문 훅·효과선은 이탈 위험률을 감쇠시킴
    if (hasCuriosityHookSignal(cut)) hazard -= 0.008;
    if (cut.effectLine !== "none" || cut.framingPreset === "closeup") hazard -= 0.006;
    if (cut.tensionScore >= 75) hazard -= 0.007;

    const clampedHazard = Math.max(0.003, Math.min(0.11, hazard));
    hazards[i] = clampedHazard;
    survival *= 1 - clampedHazard;
    survivals[i] = survival;
    if (clampedHazard >= 0.036) sagCutNumbers.push(i + 1);

    const prevTension = prev ? prev.tensionScore : 45;
    const slopeBonus = Math.max(0, cut.tensionScore - prevTension) * 0.65;
    const hookBonus = hasCuriosityHookSignal(cut) ? 14 : 0;
    const visualBonus =
      cut.framingPreset === "closeup" || cut.panelType === "eye-closeup" ? 9 : 0;
    curiosity[i] = Math.min(100, cut.tensionScore * 0.72 + slopeBonus + hookBonus + visualBonus);
  }

  // 초반 3컷(또는 전체) 훅 견인력 점수
  const openSpan = Math.min(3, n);
  let openAcc = 0;
  for (let i = 0; i < openSpan; i += 1) {
    const c = doc.cuts[i]!;
    const conciseBonus = countCutChars(c) <= 38 ? 16 : 0;
    openAcc += Math.min(100, (curiosity[i] ?? 50) * 0.78 + conciseBonus + (c.framingPreset !== "bust" ? 10 : 0));
  }
  const openingHookScore = Math.round(openAcc / openSpan);

  // 후반 55%..100% 구간에서 잔존율 * 호기심 갭을 최대로 높이는 미리보기 절단 컷 탐색
  const searchStart = Math.max(0, Math.floor((n - 1) * 0.55));
  let bestIdx = n - 1;
  let bestPaywallUtility = -1;
  for (let i = searchStart; i < n; i += 1) {
    const utility = (curiosity[i] ?? 0) * (0.55 + 0.45 * (survivals[i] ?? 0.7));
    if (utility > bestPaywallUtility) {
      bestPaywallUtility = utility;
      bestIdx = i;
    }
  }

  const predictedCompletionPct = Number(((survivals[n - 1] ?? 1) * 100).toFixed(1));
  const paywallConversionScore = Math.round(Math.min(100, Math.max(15, bestPaywallUtility)));

  const cutTelemetry: CutRetentionTelemetry[] = doc.cuts.map((cut, idx) => ({
    cutId: cut.id,
    cutNumber: idx + 1,
    survivalPct: Number(((survivals[idx] ?? 1) * 100).toFixed(1)),
    dropHazardPct: Number(((hazards[idx] ?? 0) * 100).toFixed(2)),
    curiosityScore: Math.round(curiosity[idx] ?? 50),
  }));

  const summaryKo =
    sagCutNumbers.length > 0
      ? `초반 훅 ${openingHookScore}점 · 완독 예측 ${predictedCompletionPct}% · 이탈 주의 ${sagCutNumbers.map((k) => `#${k}`).join(", ")}컷 (추천 미리보기 절단 #${bestIdx + 1}컷)`
      : `초반 훅 ${openingHookScore}점 · 완독 예측 ${predictedCompletionPct}% · 추천 유료 전환 절단점 #${bestIdx + 1}컷(${paywallConversionScore}점)`;

  return {
    openingHookScore,
    predictedCompletionPct,
    recommendedPaywallCutNumber: bestIdx + 1,
    paywallConversionScore,
    sagCutNumbers,
    cutTelemetry,
    summaryKo,
  };
}

/**
 * 줄거리와 대사 원뜻은 훼손하지 않으면서 초반 1~2컷 오프닝 시각 훅, 중반 루즈 구간 구도 변주,
 * 마지막 클리프행어 컷의 서스펜스 텐션·여백·클로즈업을 자동 강화한다.
 */
export function boostEpisodeRetentionAndCliffhanger(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: EpisodeRetentionPaywallReport;
  readonly afterReport: EpisodeRetentionPaywallReport;
} {
  const beforeReport = simulateEpisodeRetentionAndPaywall(doc);
  if (doc.cuts.length === 0) {
    return { nextDocument: doc, beforeReport, afterReport: beforeReport };
  }

  const sagSet = new Set(beforeReport.sagCutNumbers.map((num) => num - 1));
  const lastIdx = doc.cuts.length - 1;

  const nextCuts: PlotrCutCard[] = doc.cuts.map((cut, idx) => {
    if (idx === 0) {
      // 오프닝 1컷: 공간 설정 풀샷 또는 강렬한 하이앵글로 첫 스크롤 몰입 확보
      const framingPreset = cut.framingPreset === "closeup" ? "closeup" : "full";
      return {
        ...cut,
        framingPreset,
        panelType: cut.panelType === "normal" || !cut.panelType ? "establishing" : cut.panelType,
        tensionScore: Math.max(cut.tensionScore, 68),
        effectLine: cut.effectLine === "none" ? "focus" : cut.effectLine,
      };
    }
    if (idx === lastIdx) {
      // 엔딩 클리프행어 컷: 아이 클로즈업 + 집중선 + 충분한 세로 여백 가중치로 다음 화 결제 유도
      return {
        ...cut,
        framingPreset: "closeup",
        panelType: "eye-closeup",
        tensionScore: Math.max(cut.tensionScore, 92),
        effectLine: cut.effectLine === "none" ? "focus" : cut.effectLine,
        panelHeightWeight: Math.max(cut.panelHeightWeight ?? 1, 1.35),
      };
    }
    if (sagSet.has(idx)) {
      const prevSide = doc.cuts[idx - 1]?.cameraSide ?? "center";
      const nextSide = prevSide === "left" ? "right" : "left";
      const nextFraming = (doc.cuts[idx - 1]?.framingPreset ?? "bust") === "bust" ? "high-angle" : "bust";
      return {
        ...cut,
        cameraSide: nextSide,
        framingPreset: nextFraming,
        tensionScore: Math.max(cut.tensionScore, 56),
      };
    }
    return cut;
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  const afterReport = simulateEpisodeRetentionAndPaywall(nextDocument);
  return { nextDocument, beforeReport, afterReport };
}
