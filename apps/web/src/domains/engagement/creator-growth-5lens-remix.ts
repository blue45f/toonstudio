/**
 * 크리에이터 성장 실험(A/B 퍼널) 5렌즈 병목 리믹스 순수 도메인 모듈.
 *
 * `assessGrowthExperiment` 실측 지표(노출·열기·시작·완독·구독)만 인용해
 * 5개 직교 가설(1·역발상 ~ 5·히든 디테일), 최고 ROI 1줄 추천,
 * 그리고 스튜디오 기획·발상실(`PaceToFreshIdeasHandoffPacket`) 브리지 패킷을 생성한다.
 * 최소 표본 미달 시 임의 수치를 생성하지 않고 `[측정 필요: 최소 표본 미달]`을 명시한다.
 */

import type {
  PaceToFreshIdeasHandoffPacket,
  StoryboardCutCountOption,
} from "@/domains/creator/public/editorial-remix-bridges";

import {
  assessGrowthExperiment,
  normalizedGrowthMetrics,
  type GrowthExperiment,
  type GrowthExperimentAssessment,
  type GrowthVariantMetrics,
} from "./engagement-model";

export type GrowthFiveLensLocale = "ko" | "en";
export type GrowthFiveLensId = PaceToFreshIdeasHandoffPacket["recommendedCoreLensId"];
export type GrowthBottleneckMetric = GrowthExperiment["primaryMetric"];

export const GROWTH_SAMPLE_NEEDED_TAG_KO = "[측정 필요: 최소 표본 미달]";
export const GROWTH_SAMPLE_NEEDED_TAG_EN = "[Measurement needed: below minimum sample]";

export interface GrowthFiveLensHypothesis {
  readonly id: GrowthFiveLensId;
  readonly index: 0 | 1 | 2 | 3 | 4;
  readonly indexTag: "01" | "02" | "03" | "04" | "05";
  readonly labelKo: string;
  readonly labelEn: string;
  readonly headline: string;
  readonly hypothesis: string;
  readonly suggestedVariantNote: string;
  readonly isHighestRoi: boolean;
}

export interface GrowthAggregateRates {
  readonly openRate: number;
  readonly startRate: number;
  readonly completionRate: number;
  readonly subscribeRate: number;
}

export interface GrowthFiveLensAnalysis {
  readonly locale: GrowthFiveLensLocale;
  readonly assessment: GrowthExperimentAssessment;
  readonly sampleSufficient: boolean;
  readonly minVariantSample: number;
  readonly minimumSample: number;
  readonly totals: GrowthVariantMetrics;
  readonly aggregateRates: GrowthAggregateRates;
  readonly bottleneckMetric: GrowthBottleneckMetric;
  readonly bottleneckLabel: string;
  readonly evidenceSummary: string;
  readonly recommendedLensId: GrowthFiveLensId;
  readonly recommendedLensIndex: 0 | 1 | 2 | 3 | 4;
  readonly recommendedCutCount: StoryboardCutCountOption;
  readonly highestRoiRecommendation: string;
  readonly lenses: readonly GrowthFiveLensHypothesis[];
}

const METRIC_LABELS_KO: Readonly<Record<GrowthBottleneckMetric, string>> = {
  "open-rate": "상세 열기율",
  "start-rate": "읽기 시작률",
  "completion-rate": "완독률",
  "subscribe-rate": "구독 전환율",
};

const METRIC_LABELS_EN: Readonly<Record<GrowthBottleneckMetric, string>> = {
  "open-rate": "Open rate",
  "start-rate": "Start rate",
  "completion-rate": "Completion rate",
  "subscribe-rate": "Subscribe rate",
};

interface BottleneckStageMapping {
  readonly stageId: PaceToFreshIdeasHandoffPacket["bottleneckStageId"];
  readonly labelKo: string;
  readonly labelEn: string;
  readonly focusKo: string;
  readonly focusEn: string;
}

const BOTTLENECK_STAGE_MAP: Readonly<Record<GrowthBottleneckMetric, BottleneckStageMapping>> = {
  "open-rate": {
    stageId: "color",
    labelKo: "썸네일·표지 훅",
    labelEn: "Cover & thumbnail hook",
    focusKo: "썸네일 실루엣·제목 대비",
    focusEn: "thumbnail silhouette and title contrast",
  },
  "start-rate": {
    stageId: "storyboard",
    labelKo: "1화 도입·소개문",
    labelEn: "Opening hook & synopsis",
    focusKo: "소개문 첫 줄과 1화 1컷 갈등 진입",
    focusEn: "synopsis opening line and Cut 1 conflict entry",
  },
  "completion-rate": {
    stageId: "storyboard",
    labelKo: "중반 전개·컷 호흡",
    labelEn: "Mid-episode cut pacing",
    focusKo: "중반 스크롤 밀도와 컷 전환 리듬",
    focusEn: "mid-scroll density and panel transition rhythm",
  },
  "subscribe-rate": {
    stageId: "lettering",
    labelKo: "엔딩 훅·구독 유도",
    labelEn: "Ending cliffhanger & subscribe cue",
    focusKo: "마지막 컷 클리프행어와 다음 화 예고 문구",
    focusEn: "closing cliffhanger beat and next-episode hook",
  },
};

function formatPct(value: number, locale: GrowthFiveLensLocale): string {
  return new Intl.NumberFormat(locale === "ko" ? "ko-KR" : "en-US", {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);
}

function formatPp(delta: number, locale: GrowthFiveLensLocale): string {
  const pts = Math.abs(delta * 100);
  const formatted = new Intl.NumberFormat(locale === "ko" ? "ko-KR" : "en-US", {
    maximumFractionDigits: 1,
  }).format(pts);
  return `${formatted}%p`;
}

function safeRate(numerator: number, denominator: number): number {
  return denominator > 0 ? numerator / denominator : 0;
}

function sumExperimentMetrics(experiment: GrowthExperiment): GrowthVariantMetrics {
  return experiment.variants.reduce<GrowthVariantMetrics>(
    (sum, variant) => {
      const m = normalizedGrowthMetrics(variant.metrics);
      return {
        impressions: sum.impressions + m.impressions,
        opens: sum.opens + m.opens,
        starts: sum.starts + m.starts,
        completes: sum.completes + m.completes,
        subscribes: sum.subscribes + m.subscribes,
      };
    },
    { impressions: 0, opens: 0, starts: 0, completes: 0, subscribes: 0 },
  );
}

function detectFunnelBottleneck(
  experiment: GrowthExperiment,
  totals: GrowthVariantMetrics,
  rates: GrowthAggregateRates,
  sampleSufficient: boolean,
): GrowthBottleneckMetric {
  if (!sampleSufficient || totals.impressions <= 0) {
    return experiment.primaryMetric;
  }

  const stageTransitions: readonly { readonly metric: GrowthBottleneckMetric; readonly conversion: number }[] = [
    { metric: "open-rate", conversion: rates.openRate },
    { metric: "start-rate", conversion: safeRate(totals.starts, totals.opens) },
    { metric: "completion-rate", conversion: rates.completionRate },
    { metric: "subscribe-rate", conversion: safeRate(totals.subscribes, totals.completes) },
  ];

  let weakest = stageTransitions[0]!;
  for (const candidate of stageTransitions) {
    if (candidate.conversion < weakest.conversion) {
      weakest = candidate;
    }
  }
  return weakest.metric;
}

function selectHighestRoiLens(params: {
  readonly assessment: GrowthExperimentAssessment;
  readonly sampleSufficient: boolean;
  readonly bottleneckMetric: GrowthBottleneckMetric;
  readonly rates: GrowthAggregateRates;
}): {
  readonly lensId: GrowthFiveLensId;
  readonly lensIndex: 0 | 1 | 2 | 3 | 4;
  readonly cutCount: StoryboardCutCountOption;
} {
  if (!params.sampleSufficient || params.assessment.state === "collecting") {
    return { lensId: "practical-playbook", lensIndex: 3, cutCount: 3 };
  }
  if (params.assessment.state === "directional") {
    const highOpenLowFinish =
      params.rates.openRate > 0 && params.rates.completionRate < params.rates.openRate;
    if (highOpenLowFinish) {
      return { lensId: "what-they-missed", lensIndex: 4, cutCount: 4 };
    }
    return { lensId: "data-evidence-angle", lensIndex: 2, cutCount: 3 };
  }
  if (params.bottleneckMetric === "open-rate") {
    return { lensId: "contrarian-take", lensIndex: 0, cutCount: 3 };
  }
  if (params.bottleneckMetric === "start-rate") {
    return { lensId: "personal-story-hook", lensIndex: 1, cutCount: 3 };
  }
  if (params.bottleneckMetric === "completion-rate") {
    return { lensId: "practical-playbook", lensIndex: 3, cutCount: 4 };
  }
  return { lensId: "what-they-missed", lensIndex: 4, cutCount: 4 };
}

export function buildGrowthFiveLensAnalysis(
  experiment: GrowthExperiment,
  locale: GrowthFiveLensLocale = "ko",
): GrowthFiveLensAnalysis {
  const isKo = locale === "ko";
  const assessment = assessGrowthExperiment(experiment);
  const totals = sumExperimentMetrics(experiment);
  const minVariantSample =
    assessment.results.length > 0
      ? Math.min(...assessment.results.map((item) => item.sample))
      : 0;
  const sampleSufficient =
    assessment.state !== "collecting" &&
    assessment.results.length >= 2 &&
    minVariantSample >= experiment.minimumSample;

  const aggregateRates: GrowthAggregateRates = Object.freeze({
    openRate: safeRate(totals.opens, totals.impressions),
    startRate: safeRate(totals.starts, totals.impressions),
    completionRate: safeRate(totals.completes, totals.starts),
    subscribeRate: safeRate(totals.subscribes, totals.impressions),
  });

  const bottleneckMetric = detectFunnelBottleneck(
    experiment,
    totals,
    aggregateRates,
    sampleSufficient,
  );
  const bottleneckLabel = isKo
    ? METRIC_LABELS_KO[bottleneckMetric]
    : METRIC_LABELS_EN[bottleneckMetric];
  const primaryLabel = isKo
    ? METRIC_LABELS_KO[experiment.primaryMetric]
    : METRIC_LABELS_EN[experiment.primaryMetric];
  const stageInfo = BOTTLENECK_STAGE_MAP[bottleneckMetric];

  const leader = assessment.results[0];
  const runnerUp = assessment.results[1];
  const leaderGap =
    leader && runnerUp ? leader.primaryRate - runnerUp.primaryRate : 0;
  const openRateText = formatPct(aggregateRates.openRate, locale);
  const startRateText = formatPct(aggregateRates.startRate, locale);
  const completionRateText = formatPct(aggregateRates.completionRate, locale);
  const subscribeRateText = formatPct(aggregateRates.subscribeRate, locale);
  const neededTag = isKo ? GROWTH_SAMPLE_NEEDED_TAG_KO : GROWTH_SAMPLE_NEEDED_TAG_EN;

  const evidenceSummary = sampleSufficient
    ? (isKo
        ? `실측 집계: 노출 ${totals.impressions.toLocaleString("ko-KR")} · 열기 ${totals.opens.toLocaleString("ko-KR")}(${openRateText}) · 시작 ${totals.starts.toLocaleString("ko-KR")}(${startRateText}) · 완독 ${totals.completes.toLocaleString("ko-KR")}(${completionRateText}) · 구독 ${totals.subscribes.toLocaleString("ko-KR")}(${subscribeRateText})`
        : `Measured totals: ${totals.impressions.toLocaleString("en-US")} impressions · ${totals.opens.toLocaleString("en-US")} opens (${openRateText}) · ${totals.starts.toLocaleString("en-US")} starts (${startRateText}) · ${totals.completes.toLocaleString("en-US")} completes (${completionRateText}) · ${totals.subscribes.toLocaleString("en-US")} subscribes (${subscribeRateText})`)
    : (isKo
        ? `${neededTag} · 최소 변형 노출 ${minVariantSample.toLocaleString("ko-KR")}/${experiment.minimumSample.toLocaleString("ko-KR")}회 (누적 노출 ${totals.impressions.toLocaleString("ko-KR")} · 열기 ${totals.opens.toLocaleString("ko-KR")} · 시작 ${totals.starts.toLocaleString("ko-KR")} · 완독 ${totals.completes.toLocaleString("ko-KR")} · 구독 ${totals.subscribes.toLocaleString("ko-KR")})`
        : `${neededTag} · lowest variant ${minVariantSample.toLocaleString("en-US")}/${experiment.minimumSample.toLocaleString("en-US")} impressions (totals: ${totals.impressions.toLocaleString("en-US")} impressions, ${totals.opens.toLocaleString("en-US")} opens, ${totals.starts.toLocaleString("en-US")} starts, ${totals.completes.toLocaleString("en-US")} completes, ${totals.subscribes.toLocaleString("en-US")} subscribes)`);

  const roi = selectHighestRoiLens({
    assessment,
    sampleSufficient,
    bottleneckMetric,
    rates: aggregateRates,
  });

  const variantCompareKo =
    sampleSufficient && leader && runnerUp
      ? `${leader.label}(${formatPct(leader.primaryRate, "ko")}) vs ${runnerUp.label}(${formatPct(runnerUp.primaryRate, "ko")}, 차이 ${formatPp(leaderGap, "ko")}${assessment.confidence !== null ? ` · 신뢰도 ${formatPct(assessment.confidence, "ko")}` : ""})`
      : `${neededTag} (최소 변형 ${minVariantSample.toLocaleString("ko-KR")}/${experiment.minimumSample.toLocaleString("ko-KR")}회)`;

  const variantCompareEn =
    sampleSufficient && leader && runnerUp
      ? `${leader.label} (${formatPct(leader.primaryRate, "en")}) vs ${runnerUp.label} (${formatPct(runnerUp.primaryRate, "en")}, gap ${formatPp(leaderGap, "en")}${assessment.confidence !== null ? `, confidence ${formatPct(assessment.confidence, "en")}` : ""})`
      : `${neededTag} (${minVariantSample.toLocaleString("en-US")}/${experiment.minimumSample.toLocaleString("en-US")} impressions on smallest variant)`;

  const expName = experiment.name.trim() || (isKo ? "현재 성장 실험" : "Active growth experiment");

  const lenses: readonly GrowthFiveLensHypothesis[] = Object.freeze([
    {
      id: "contrarian-take",
      index: 0,
      indexTag: "01",
      labelKo: "1 · 역발상",
      labelEn: "1 · Contrarian",
      headline: isKo
        ? `${bottleneckLabel} 정체 구간을 정반대 구도로 뒤집는 대조 변형`
        : `Flip the ${bottleneckLabel.toLowerCase()} bottleneck with an inverted contrast variant`,
      hypothesis: isKo
        ? sampleSufficient
          ? `[1 · 역발상] ${expName}의 실측 ${bottleneckLabel}(열기 ${openRateText} · 완독 ${completionRateText} · 구독 ${subscribeRateText})을 높이기 위해, 익숙한 정면 구도 대신 갈등 직전의 역발상 장면으로 ${stageInfo.focusKo}을 재배치한다.`
          : `[1 · 역발상] ${neededTag} — 최소 노출 ${experiment.minimumSample.toLocaleString("ko-KR")}회를 채우는 동안 기존안과 정반대 톤의 ${stageInfo.focusKo} 변형을 나란히 두어 ${primaryLabel} 반응 차이를 확인한다.`
        : sampleSufficient
          ? `[1 · Contrarian] To lift measured ${bottleneckLabel.toLowerCase()} (open ${openRateText}, completion ${completionRateText}, subscribe ${subscribeRateText}) in "${expName}", invert the familiar framing on ${stageInfo.focusEn}.`
          : `[1 · Contrarian] ${neededTag} — while collecting ${experiment.minimumSample.toLocaleString("en-US")} impressions per variant, contrast the baseline against an inverted ${stageInfo.focusEn} angle to isolate ${primaryLabel.toLowerCase()}.`,
      suggestedVariantNote: isKo
        ? `역발상 변형: ${stageInfo.focusKo}에서 주인공의 평온한 모습 대신 예상 밖의 균열 장면을 전면에 배치`
        : `Contrarian variant: replace safe baseline framing on ${stageInfo.focusEn} with an unexpected conflict beat`,
      isHighestRoi: roi.lensId === "contrarian-take",
    },
    {
      id: "personal-story-hook",
      index: 1,
      indexTag: "02",
      labelKo: "2 · 현장 공감",
      labelEn: "2 · Reader Empathy",
      headline: isKo
        ? `독자가 3초 안에 감정을 이입할 인물 표정·대사 훅 강화`
        : `Anchor reader empathy with an immediate emotional cue`,
      hypothesis: isKo
        ? sampleSufficient
          ? `[2 · 현장 공감] 현재 실측 읽기 시작률 ${startRateText}(노출 ${totals.impressions.toLocaleString("ko-KR")} 중 시작 ${totals.starts.toLocaleString("ko-KR")}) 구간에서 세계관 설명을 덜어내고 인물의 결핍·감정 균열 1문장을 ${stageInfo.focusKo} 앞단에 배치한다.`
          : `[2 · 현장 공감] ${neededTag} — 누적 노출 ${totals.impressions.toLocaleString("ko-KR")}회 단계에서 추상 소개 문구 대신 독자가 바로 공감할 인물 감정 한 줄로 ${stageInfo.focusKo}을 다듬어 ${primaryLabel}을 관측한다.`
        : sampleSufficient
          ? `[2 · Reader Empathy] With measured start rate at ${startRateText} (${totals.starts.toLocaleString("en-US")} starts out of ${totals.impressions.toLocaleString("en-US")} impressions), trim lore exposition and lead ${stageInfo.focusEn} with one vulnerable character moment.`
          : `[2 · Reader Empathy] ${neededTag} — with ${totals.impressions.toLocaleString("en-US")} total impressions so far, test a direct character-emotion line on ${stageInfo.focusEn} to measure ${primaryLabel.toLowerCase()}.`,
      suggestedVariantNote: isKo
        ? `현장 공감 변형: 설정 설명을 줄이고 캐릭터의 망설임·표정 클로즈업과 짧은 독백 1줄로 오프닝 통일`
        : `Empathy variant: cut lore text and foreground a character expression close-up with one terse inner line`,
      isHighestRoi: roi.lensId === "personal-story-hook",
    },
    {
      id: "data-evidence-angle",
      index: 2,
      indexTag: "03",
      labelKo: "3 · 실측 근거",
      labelEn: "3 · Measured Proof",
      headline: isKo
        ? `실측 변형 격차를 고정하고 다음 퍼널 단계를 분리 검증`
        : `Lock the measured variant delta and isolate the next funnel step`,
      hypothesis: isKo
        ? `[3 · 실측 근거] ${primaryLabel} 비교 결과(${variantCompareKo})를 기준으로, 단일 요소(${stageInfo.focusKo})만 분리 변경해 열기(${openRateText})·완독(${completionRateText})·구독(${subscribeRateText}) 연쇄 변동을 동일 표본 조건에서 재측정한다.`
        : `[3 · Measured Proof] Grounded in ${primaryLabel.toLowerCase()} comparison (${variantCompareEn}), isolate only ${stageInfo.focusEn} and re-measure downstream open (${openRateText}), completion (${completionRateText}), and subscribe (${subscribeRateText}) under matched exposure.`,
      suggestedVariantNote: isKo
        ? `실측 근거 변형: 변수를 ${stageInfo.focusKo} 1개만 바꾸고 나머지 제목·태그·노출 조건은 대조군과 동일하게 고정`
        : `Measured-proof variant: change only ${stageInfo.focusEn} while holding title, tags, and placement identical`,
      isHighestRoi: roi.lensId === "data-evidence-angle",
    },
    {
      id: "practical-playbook",
      index: 3,
      indexTag: "04",
      labelKo: "4 · 실전 플레이북",
      labelEn: "4 · Practical Playbook",
      headline: isKo
        ? `작화 부담 없이 오늘 바로 교체 가능한 최소 수정 테스트`
        : `Ship a low-effort single-variable edit today to unlock sample clarity`,
      hypothesis: isKo
        ? sampleSufficient
          ? `[4 · 실전 플레이북] 실측 완독률 ${completionRateText}(시작 ${totals.starts.toLocaleString("ko-KR")} 중 완독 ${totals.completes.toLocaleString("ko-KR")})의 이탈을 줄이기 위해, 전면 재작화 대신 ${stageInfo.focusKo}의 불필요한 설명 컷·문구를 덜어낸 경량 변형으로 재검증한다.`
          : `[4 · 실전 플레이북] ${neededTag} — 현재 최소 변형 노출 ${minVariantSample.toLocaleString("ko-KR")}/${experiment.minimumSample.toLocaleString("ko-KR")}회이므로, 제작 부담이 적은 ${stageInfo.focusKo} 1건만 확정해 최소 표본 도달까지 조건을 유지한다.`
        : sampleSufficient
          ? `[4 · Practical Playbook] With measured completion at ${completionRateText} (${totals.completes.toLocaleString("en-US")} of ${totals.starts.toLocaleString("en-US")} starts), ship a lightweight trim on ${stageInfo.focusEn} instead of redrawing the whole episode.`
          : `[4 · Practical Playbook] ${neededTag} — only ${minVariantSample.toLocaleString("en-US")}/${experiment.minimumSample.toLocaleString("en-US")} impressions logged on the smallest variant, so freeze one lightweight ${stageInfo.focusEn} tweak until minimum sample is reached.`,
      suggestedVariantNote: isKo
        ? `실전 플레이북 변형: 추가 작화 없이 ${stageInfo.focusKo} 크롭·문구 길이·배치 순서만 1단계 단순화`
        : `Playbook variant: simplify crop, copy length, or beat order on ${stageInfo.focusEn} with zero redraw cost`,
      isHighestRoi: roi.lensId === "practical-playbook",
    },
    {
      id: "what-they-missed",
      index: 4,
      indexTag: "05",
      labelKo: "5 · 히든 디테일",
      labelEn: "5 · Hidden Detail",
      headline: isKo
        ? `클릭 이후 기대 불일치와 엔딩 구독 누수를 막는 숨은 단서 보강`
        : `Close post-click expectation mismatch and end-of-episode subscribe leakage`,
      hypothesis: isKo
        ? sampleSufficient
          ? `[5 · 히든 디테일] 실측 열기율 ${openRateText} 대비 구독 전환율 ${subscribeRateText}(구독 ${totals.subscribes.toLocaleString("ko-KR")}명) 간극을 좁히기 위해, 썸네일 약속과 1화 엔딩 컷의 숨은 소품 단서를 직접 연결해 다음 화 기대감을 남긴다.`
          : `[5 · 히든 디테일] ${neededTag} — 열기(${totals.opens.toLocaleString("ko-KR")}) 이후 완독(${totals.completes.toLocaleString("ko-KR")})·구독(${totals.subscribes.toLocaleString("ko-KR")})으로 이어지는 기대 일치 여부를 점검하도록 썸네일 단서와 엔딩 컷을 1:1로 맞춘다.`
        : sampleSufficient
          ? `[5 · Hidden Detail] To narrow the measured gap between open rate (${openRateText}) and subscribe rate (${subscribeRateText}, ${totals.subscribes.toLocaleString("en-US")} subscribes), tie the cover promise directly to a hidden closing-panel clue.`
          : `[5 · Hidden Detail] ${neededTag} — align the cover hook with a visible closing-panel clue so once minimum sample arrives you can audit open (${totals.opens.toLocaleString("en-US")}) to subscribe (${totals.subscribes.toLocaleString("en-US")}) alignment.`,
      suggestedVariantNote: isKo
        ? `히든 디테일 변형: 표지·소개문에서 예고한 핵심 소품이나 질문을 마지막 컷 클리프행어에서 회수하도록 일치화`
        : `Hidden-detail variant: echo the key prop or question promised in the cover right at the final cliffhanger cut`,
      isHighestRoi: roi.lensId === "what-they-missed",
    },
  ]);

  const recommendedLens = lenses[roi.lensIndex] ?? lenses[0]!;
  const highestRoiRecommendation = isKo
    ? !sampleSufficient
      ? `가장 효과 큰 추천: ${recommendedLens.labelKo} — ${neededTag} (${minVariantSample.toLocaleString("ko-KR")}/${experiment.minimumSample.toLocaleString("ko-KR")}회). 최소 표본 확보 전 한 가지 요소만 바꿔 조건을 유지해 보세요.`
      : assessment.state === "directional" && leader
        ? `가장 효과 큰 추천: ${recommendedLens.labelKo} — ${leader.label}의 우세(${formatPct(leader.primaryRate, "ko")})를 유지하면서 ${bottleneckLabel} 구간을 다음 검증 대상으로 좁혀 보세요.`
        : `가장 효과 큰 추천: ${recommendedLens.labelKo} — 이탈이 큰 ${bottleneckLabel} 구간에서 차이를 벌릴 ${stageInfo.labelKo} 변형부터 먼저 확인해 보세요.`
    : !sampleSufficient
      ? `Highest-ROI lens: ${recommendedLens.labelEn} — ${neededTag} (${minVariantSample.toLocaleString("en-US")}/${experiment.minimumSample.toLocaleString("en-US")}). Keep one low-effort edit stable until minimum sample completes.`
      : assessment.state === "directional" && leader
        ? `Highest-ROI lens: ${recommendedLens.labelEn} — preserve ${leader.label}'s directional edge (${formatPct(leader.primaryRate, "en")}) while targeting the ${bottleneckLabel.toLowerCase()} stage next.`
        : `Highest-ROI lens: ${recommendedLens.labelEn} — prioritize a ${stageInfo.labelEn.toLowerCase()} test to break the tie on measured ${bottleneckLabel.toLowerCase()}.`;

  return Object.freeze({
    locale,
    assessment,
    sampleSufficient,
    minVariantSample,
    minimumSample: experiment.minimumSample,
    totals,
    aggregateRates,
    bottleneckMetric,
    bottleneckLabel,
    evidenceSummary,
    recommendedLensId: roi.lensId,
    recommendedLensIndex: roi.lensIndex,
    recommendedCutCount: roi.cutCount,
    highestRoiRecommendation,
    lenses,
  });
}

export function buildGrowthPaceHandoffPacket(
  experiment: GrowthExperiment,
  analysis: GrowthFiveLensAnalysis,
  selectedLensId: GrowthFiveLensId,
  nowIso = new Date().toISOString(),
): PaceToFreshIdeasHandoffPacket {
  const chosenLens =
    analysis.lenses.find((item) => item.id === selectedLensId) ??
    analysis.lenses[analysis.recommendedLensIndex] ??
    analysis.lenses[0]!;
  const stageInfo = BOTTLENECK_STAGE_MAP[analysis.bottleneckMetric];
  const sampleCompletionPct = Math.min(
    100,
    Math.round((analysis.minVariantSample / Math.max(1, experiment.minimumSample)) * 100),
  );
  const bottleneckRateMap: Readonly<Record<GrowthBottleneckMetric, number>> = {
    "open-rate": analysis.aggregateRates.openRate,
    "start-rate": analysis.aggregateRates.startRate,
    "completion-rate": analysis.aggregateRates.completionRate,
    "subscribe-rate": analysis.aggregateRates.subscribeRate,
  };
  const bottleneckPct = Math.round((bottleneckRateMap[analysis.bottleneckMetric] ?? 0) * 100);
  const paceStatus: PaceToFreshIdeasHandoffPacket["paceStatus"] =
    analysis.assessment.state === "directional"
      ? "ahead"
      : analysis.sampleSufficient
        ? "steady"
        : "tight";

  const expName = experiment.name.trim() || "성장 실험";
  const prescriptionKo = `${expName} · ${chosenLens.labelKo} (${stageInfo.labelKo}): ${chosenLens.hypothesis}`;
  const prescriptionEn = `${expName} · ${chosenLens.labelEn} (${stageInfo.labelEn}): ${chosenLens.hypothesis}`;

  return Object.freeze({
    handoffId: `growth-5lens-${experiment.id}-${chosenLens.id}`,
    presetId: "weekly-60",
    episodeLabel: expName,
    targetCuts: analysis.recommendedCutCount,
    daysRemaining: 7,
    dailyRequiredUnits: analysis.recommendedCutCount,
    overallPct: sampleCompletionPct,
    paceStatus,
    bottleneckStageId: stageInfo.stageId,
    bottleneckStageLabelKo: stageInfo.labelKo,
    bottleneckStageLabelEn: stageInfo.labelEn,
    bottleneckPct,
    recommendedCoreLensId: chosenLens.id,
    recommendedLensIndex: chosenLens.index,
    recommendedCutCount: analysis.recommendedCutCount,
    prescriptionKo,
    prescriptionEn,
    sourceTitleKo: `[성장 실험 5렌즈] ${expName} · ${chosenLens.labelKo}`,
    sourceContentKo: [
      `실험명: ${expName}`,
      experiment.hypothesis.trim() ? `기존 가설: ${experiment.hypothesis.trim()}` : null,
      `근거 요약: ${analysis.evidenceSummary}`,
      `선택 렌즈 가설: ${chosenLens.hypothesis}`,
      `변형안 제안: ${chosenLens.suggestedVariantNote}`,
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n"),
    createdAtIso: nowIso,
  });
}

const FIVE_LENS_TAG_LINE_RE = /\n?\[[1-5] · [^\]]+\][^\n]*$/u;

export function mergeGrowthHypothesisWithFiveLens(
  currentHypothesis: string,
  nextLensHypothesis: string,
): string {
  const cleanedNext = nextLensHypothesis.trim();
  if (!cleanedNext) return currentHypothesis.trim().slice(0, 500);
  const baseWithoutPreviousLens = currentHypothesis.replace(FIVE_LENS_TAG_LINE_RE, "").trim();
  if (!baseWithoutPreviousLens) return cleanedNext.slice(0, 500);
  if (baseWithoutPreviousLens.includes(cleanedNext)) return baseWithoutPreviousLens.slice(0, 500);
  const combined = `${baseWithoutPreviousLens}\n${cleanedNext}`;
  if (combined.length <= 500) return combined;
  const maxBaseLength = Math.max(0, 500 - cleanedNext.length - 1);
  if (maxBaseLength === 0) return cleanedNext.slice(0, 500);
  return `${baseWithoutPreviousLens.slice(0, maxBaseLength).trimEnd()}\n${cleanedNext}`;
}
