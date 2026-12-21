/**
 * 25화 시즌 연재 세이브 원고(Manuscript Reserve Buffer) 소진 큐 시뮬레이터,
 * Banister 임펄스-응답 누적 드로잉 피로·손목 과부하(RSI) 미분방정식 모델,
 * 무휴재 완주 가능 초기 세이브 원고 편수 역산기, 지속 가능 연재 공수 안정화기 및 런웨이 차트(`.svg`).
 */
import type { PlotrDocumentState } from "./story-beat-types";
import { estimateEpisodeProductionWorkload } from "./story-production-workload-estimator";

export interface WeeklySeasonBufferPoint {
  readonly episodeNumber: number;
  readonly demandHours: number;
  readonly effectiveCapacityHours: number;
  readonly reserveBufferEpisodes: number;
  readonly fatigueIndex: number;
}

export interface SeasonBufferErgonomicsReport {
  readonly seasonEpisodeCount: number;
  readonly baseEpisodeHours: number;
  readonly initialReserveEpisodes: number;
  readonly minReserveEpisodes: number;
  readonly stockoutEpisodeNumber: number | null;
  readonly recommendedInitialReserve: number;
  readonly peakErgonomicFatigueScore: number;
  readonly recommendedCadenceKo: string;
  readonly sustainableFullSeason: boolean;
  readonly trajectory: readonly WeeklySeasonBufferPoint[];
  readonly summaryKo: string;
}

export interface SeasonSimulationOptions {
  readonly seasonEpisodeCount?: number;
  readonly initialReserveEpisodes?: number;
  readonly weeklySustainableHours?: number;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function runBufferTrajectory(
  seasonLen: number,
  baseHours: number,
  initialBuffer: number,
  weeklyCapacity: number,
  demandBuf: Float64Array,
  capBuf: Float64Array,
  reserveBuf: Float64Array,
  fatigueBuf: Float64Array,
): {
  readonly minReserve: number;
  readonly stockoutEpisode: number | null;
  readonly peakFatigue: number;
} {
  let reserve = initialBuffer;
  let fatigue = 8;
  let minReserve = Number.POSITIVE_INFINITY;
  let stockoutEpisode: number | null = null;
  let peakFatigue = fatigue;

  for (let e = 0; e < seasonLen; e += 1) {
    // 시즌 중반(12화)과 피날레(24~25화) 연출 밀도 상승 파동 반영
    const arcSurge = 1 + 0.18 * Math.pow(Math.sin(((e + 1) * Math.PI) / 12), 2) + (e >= seasonLen - 2 ? 0.12 : 0);
    const demand = Math.max(12, baseHours * arcSurge);
    // Banister 누적 피로: 주 38시간 초과 작업 시 피로 급증, 주간 휴식 회복 계수 0.84
    const overtime = Math.max(0, demand - 38);
    fatigue = Math.min(100, fatigue * 0.84 + overtime * 1.35 + (demand / weeklyCapacity) * 4.2);
    const fatigueDrag = Math.exp(-Math.max(0, fatigue - 25) * 0.0045);
    const effCap = weeklyCapacity * fatigueDrag;

    reserve = reserve + effCap / demand - 1.0;
    demandBuf[e] = demand;
    capBuf[e] = effCap;
    reserveBuf[e] = reserve;
    fatigueBuf[e] = fatigue;

    if (reserve < minReserve) minReserve = reserve;
    if (fatigue > peakFatigue) peakFatigue = fatigue;
    if (stockoutEpisode === null && reserve < 0.25) {
      stockoutEpisode = e + 1;
    }
  }

  return {
    minReserve: Number.isFinite(minReserve) ? minReserve : initialBuffer,
    stockoutEpisode,
    peakFatigue,
  };
}

/**
 * 현재 회차 예상 공수를 기준선으로 25화 시즌 연재 시 세이브 원고 잔량 궤적과
 * 누적 손목·인지 피로도(RSI/Burnout Index)를 선할당 `Float64Array`로 시뮬레이션한다.
 */
export function simulateSeasonBufferAndErgonomics(
  doc: PlotrDocumentState,
  options?: SeasonSimulationOptions,
): SeasonBufferErgonomicsReport {
  const workload = estimateEpisodeProductionWorkload(doc);
  const seasonLen = Math.max(6, Math.min(52, Math.round(options?.seasonEpisodeCount ?? 25)));
  const initialReserve = Math.max(1, Math.min(15, options?.initialReserveEpisodes ?? 5));
  const weeklyCap = Math.max(24, Math.min(72, options?.weeklySustainableHours ?? 44));
  const baseHours = Math.max(14, workload.totalManHours);

  const demandBuf = new Float64Array(seasonLen);
  const capBuf = new Float64Array(seasonLen);
  const reserveBuf = new Float64Array(seasonLen);
  const fatigueBuf = new Float64Array(seasonLen);

  const sim = runBufferTrajectory(
    seasonLen,
    baseHours,
    initialReserve,
    weeklyCap,
    demandBuf,
    capBuf,
    reserveBuf,
    fatigueBuf,
  );

  // 시즌 마지막 화까지 최소 1.0화 안전 버퍼를 남기기 위해 필요한 초기 세이브 원고 편수 역산
  const deficit = sim.minReserve < 1.0 ? 1.0 - sim.minReserve : 0;
  const recommendedInitialReserve = Math.min(16, Math.max(3, Math.ceil(initialReserve + deficit)));

  const peakFatigueRounded = Math.round(sim.peakFatigue);
  const sustainableFullSeason = sim.stockoutEpisode === null && peakFatigueRounded < 72;
  const recommendedCadenceKo = sustainableFullSeason
    ? "주간 무휴재 25화 완주 가능"
    : peakFatigueRounded >= 78
      ? "4주 연재 + 1주 정기 휴재 권장"
      : "8주 연재 + 1주 재충전 휴재 권장";

  const trajectory: WeeklySeasonBufferPoint[] = [];
  for (let e = 0; e < seasonLen; e += 1) {
    trajectory.push({
      episodeNumber: e + 1,
      demandHours: Number((demandBuf[e] ?? baseHours).toFixed(1)),
      effectiveCapacityHours: Number((capBuf[e] ?? weeklyCap).toFixed(1)),
      reserveBufferEpisodes: Number(Math.max(0, reserveBuf[e] ?? 0).toFixed(2)),
      fatigueIndex: Math.round(fatigueBuf[e] ?? 0),
    });
  }

  const summaryKo =
    sim.stockoutEpisode !== null
      ? `${sim.stockoutEpisode}화 시점 세이브 소진 주의 · 권장 초기 세이브 ${recommendedInitialReserve}화 · 피로 ${peakFatigueRounded}점`
      : `25화 완주 잔여 ${Math.max(0, sim.minReserve).toFixed(1)}화 · 피로 ${peakFatigueRounded}점 (${recommendedCadenceKo})`;

  return {
    seasonEpisodeCount: seasonLen,
    baseEpisodeHours: Number(baseHours.toFixed(1)),
    initialReserveEpisodes: initialReserve,
    minReserveEpisodes: Number(sim.minReserve.toFixed(2)),
    stockoutEpisodeNumber: sim.stockoutEpisode,
    recommendedInitialReserve,
    peakErgonomicFatigueScore: peakFatigueRounded,
    recommendedCadenceKo,
    sustainableFullSeason,
    trajectory,
    summaryKo,
  };
}

export interface StabilizedSeasonWorkloadResult {
  readonly nextDocument: PlotrDocumentState;
  readonly optimizedCutCount: number;
  readonly beforeReport: SeasonBufferErgonomicsReport;
  readonly afterReport: SeasonBufferErgonomicsReport;
}

/**
 * 대사 원문과 클라이맥스·엔딩 컷(`tensionScore >= 76` 또는 마지막 컷)의 연출 밀도는 100% 보존하면서,
 * 비핵심 전환·설명 컷의 고비용 풀샷/복잡 효과선/과잉 3D 배경 부하를 경량화해 시즌 세이브 런웨이를 연장한다.
 */
export function stabilizeEpisodeForSeasonRunway(
  doc: PlotrDocumentState,
  options?: SeasonSimulationOptions,
): StabilizedSeasonWorkloadResult {
  const beforeReport = simulateSeasonBufferAndErgonomics(doc, options);
  if (doc.cuts.length === 0) {
    return {
      nextDocument: doc,
      optimizedCutCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  let optimizedCutCount = 0;
  const lastIdx = doc.cuts.length - 1;
  const nextCuts = doc.cuts.map((cut, idx) => {
    const isClimaxOrHook = idx === 0 || idx === lastIdx || cut.tensionScore >= 76;
    if (isClimaxOrHook) return cut;

    let changed = false;
    let framingPreset = cut.framingPreset;
    let cameraShot = cut.cameraShot;
    let effectLine = cut.effectLine;
    let blocking3d = cut.blocking3d;

    if (framingPreset === "full" || framingPreset === "high-angle" || /풀샷|부감|전경/u.test(cameraShot)) {
      framingPreset = "bust";
      cameraShot = "바스트 샷 · 인물 집중";
      changed = true;
    }
    if (effectLine !== "none") {
      effectLine = "none";
      changed = true;
    }
    if (blocking3d && blocking3d.roomPreset && blocking3d.roomPreset !== "none") {
      blocking3d = { ...blocking3d, roomPreset: "none" };
      changed = true;
    }

    if (!changed) return cut;
    optimizedCutCount += 1;
    return {
      ...cut,
      ...(framingPreset ? { framingPreset } : {}),
      cameraShot,
      effectLine,
      ...(blocking3d ? { blocking3d } : {}),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    optimizedCutCount,
    beforeReport,
    afterReport: simulateSeasonBufferAndErgonomics(nextDocument, options),
  };
}

/**
 * 25화 시즌 세이브 원고 잔량 곡선과 스튜디오 누적 피로도 궤적을 순수 OKLCH `.svg`로 렌더링한다.
 */
export function exportSeasonBufferRunwaySvg(
  episodeTitle: string,
  report: SeasonBufferErgonomicsReport,
): string {
  const width = 760;
  const height = 256;
  const padL = 56;
  const padR = 36;
  const topY = 64;
  const plotH = 142;
  const plotW = width - padL - padR;
  const n = Math.max(1, report.trajectory.length);
  const stepX = n > 1 ? plotW / (n - 1) : 0;
  const maxBuf = Math.max(6, report.initialReserveEpisodes + 2);

  const bufPts: string[] = [];
  const fatPts: string[] = [];
  for (let i = 0; i < report.trajectory.length; i += 1) {
    const pt = report.trajectory[i]!;
    const x = Number((n > 1 ? padL + i * stepX : padL + plotW * 0.5).toFixed(1));
    const yBuf = Number((topY + plotH - (Math.min(maxBuf, pt.reserveBufferEpisodes) / maxBuf) * plotH).toFixed(1));
    const yFat = Number((topY + plotH - (Math.min(100, pt.fatigueIndex) / 100) * plotH).toFixed(1));
    bufPts.push(`${x},${yBuf}`);
    fatPts.push(`${x},${yFat}`);
  }

  const safetyY = Number((topY + plotH - (1.0 / maxBuf) * plotH).toFixed(1));

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-season-buffer-svg">`,
    `<rect width="${width}" height="${height}" rx="14" fill="oklch(0.98 0.005 255)" />`,
    `<text x="${padL}" y="26" font-size="14" font-weight="700" fill="oklch(0.20 0.02 255)">${escapeXml(episodeTitle || "시즌")} · 25화 연재 세이브 원고 런웨이 &amp; 누적 피로도(RSI) 예측</text>`,
    `<text x="${padL}" y="44" font-size="11" fill="oklch(0.44 0.02 255)">${escapeXml(report.summaryKo)}</text>`,
    `<line x1="${padL}" y1="${safetyY}" x2="${width - padR}" y2="${safetyY}" stroke="oklch(0.62 0.19 28)" stroke-dasharray="4 3" stroke-width="1.2" />`,
    `<line x1="${padL}" y1="${topY + plotH}" x2="${width - padR}" y2="${topY + plotH}" stroke="oklch(0.76 0.02 255)" stroke-width="1.2" />`,
    bufPts.length > 1
      ? `<polyline fill="none" stroke="oklch(0.56 0.17 160)" stroke-width="2.6" points="${bufPts.join(" ")}" />`
      : "",
    fatPts.length > 1
      ? `<polyline fill="none" stroke="oklch(0.60 0.18 32)" stroke-width="2" stroke-dasharray="4 2" points="${fatPts.join(" ")}" />`
      : "",
    `<text x="${padL}" y="232" font-size="10" fill="oklch(0.44 0.02 255)">초록 실선: 주차별 세이브 원고 잔량(화) · 주홍 점선: 스튜디오 누적 피로 지수 · 적색 수평선: 최소 안전 버퍼(1.0화)</text>`,
    `</svg>`,
  ].join("\n");
}
