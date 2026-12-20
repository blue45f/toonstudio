/**
 * 웹툰 스튜디오 5개 파트(콘티·3D배경·선화·채색후보정·식자편집) 제작 공수(Man-Hours) 정밀 산정기 ·
 * 병목 컷 탐지 및 주간 연재 마감(56h 기준) 1클릭 공수 밸런서.
 */
import type {
  PlotrCutCard,
  PlotrDocumentState,
} from "./story-beat-types";

export interface CutWorkloadBreakdown {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly sceneTitle: string;
  readonly complexityFactor: number;
  readonly totalHours: number;
  readonly remainingHours: number;
}

export interface StudioDepartmentHours {
  readonly contiHours: number;
  readonly background3dHours: number;
  readonly lineArtHours: number;
  readonly colorVfxHours: number;
  readonly letteringHours: number;
}

export interface EpisodeProductionWorkloadReport {
  readonly cuts: readonly CutWorkloadBreakdown[];
  readonly departments: StudioDepartmentHours;
  readonly totalManHours: number;
  readonly remainingManHours: number;
  readonly weeklyDeadlineBudgetHours: number;
  readonly scheduleRisk: "comfortable" | "tight" | "overloaded";
  readonly bottleneckCutNumbers: readonly number[];
  readonly summaryKo: string;
}

const WEEKLY_SERIALIZATION_BUDGET_HOURS = 56;

function estimateSingleCutDepartments(
  cut: PlotrCutCard,
  charAssetIds: ReadonlySet<string>,
): { readonly depts: StudioDepartmentHours; readonly complexity: number; readonly remainingRatio: number } {
  const framingMult =
    cut.framingPreset === "full"
      ? 1.38
      : cut.framingPreset === "high-angle"
        ? 1.32
        : cut.framingPreset === "closeup"
          ? 0.74
          : 1.0;

  const panelKind = cut.panelType ?? "normal";
  const panelMult =
    panelKind === "establishing"
      ? 1.52
      : panelKind === "scroll-action"
        ? 1.46
        : panelKind === "eye-closeup"
          ? 0.68
          : panelKind === "sd" || panelKind === "gag-face"
            ? 0.66
            : 1.0;

  let charCount = 0;
  for (const id of cut.referencedAssetIds) {
    if (charAssetIds.has(id)) charCount += 1;
  }
  const castMult = 1 + Math.max(0, charCount - 1) * 0.28;
  const has3dRoom = Boolean(cut.blocking3d?.roomPreset && cut.blocking3d.roomPreset !== "none");
  const bgEfficiency = has3dRoom ? 0.64 : 1.0;
  const vfxBoost = cut.effectLine !== "none" ? 1.16 : 1.0;

  const complexity = Number((framingMult * panelMult * castMult * vfxBoost).toFixed(2));

  const contiHours = 0.22;
  const background3dHours = Number((0.46 * panelMult * bgEfficiency).toFixed(2));
  const lineArtHours = Number((0.68 * framingMult * castMult).toFixed(2));
  const colorVfxHours = Number((0.62 * framingMult * castMult * vfxBoost).toFixed(2));
  const letteringHours = Number(
    (0.14 + cut.dialogues.length * 0.08 + (cut.sfxText.trim() ? 0.12 : 0)).toFixed(2),
  );

  // 이미 렌더링 완료(renderReady) 또는 말풍선 적용(bubblesApplied)된 공정은 잔여 공수에서 차감
  const artDone = Boolean(cut.renderReady || cut.generatedImage);
  const bubbleDone = cut.bubblesApplied;
  const total = contiHours + background3dHours + lineArtHours + colorVfxHours + letteringHours;
  const remaining =
    (artDone ? 0.15 * (lineArtHours + colorVfxHours) : background3dHours + lineArtHours + colorVfxHours) +
    (bubbleDone ? letteringHours * 0.35 : letteringHours);

  return {
    depts: { contiHours, background3dHours, lineArtHours, colorVfxHours, letteringHours },
    complexity,
    remainingRatio: total > 0 ? remaining / total : 1,
  };
}

/**
 * 회차 전체 컷의 구도·인물 수·3D 배경 활용도·완료 상태를 바탕으로 파트별 제작 공수(M/H)와 마감 위험도를 산정한다.
 */
export function estimateEpisodeProductionWorkload(
  doc: PlotrDocumentState,
  weeklyBudgetHours = WEEKLY_SERIALIZATION_BUDGET_HOURS,
): EpisodeProductionWorkloadReport {
  if (doc.cuts.length === 0) {
    return {
      cuts: [],
      departments: { contiHours: 0, background3dHours: 0, lineArtHours: 0, colorVfxHours: 0, letteringHours: 0 },
      totalManHours: 0,
      remainingManHours: 0,
      weeklyDeadlineBudgetHours: weeklyBudgetHours,
      scheduleRisk: "comfortable",
      bottleneckCutNumbers: [],
      summaryKo: "컷이 구성되면 5개 파트별 스튜디오 예상 공수(M/H)와 주간 마감 여유도를 계산해요.",
    };
  }

  const charIds = new Set(doc.assets.filter((a) => a.category === "character").map((a) => a.id));
  let contiSum = 0;
  let bgSum = 0;
  let lineSum = 0;
  let colorSum = 0;
  let letSum = 0;
  let totalSum = 0;
  let remSum = 0;

  const cuts: CutWorkloadBreakdown[] = doc.cuts.map((cut, idx) => {
    const est = estimateSingleCutDepartments(cut, charIds);
    const d = est.depts;
    const cutTotal = Number(
      (d.contiHours + d.background3dHours + d.lineArtHours + d.colorVfxHours + d.letteringHours).toFixed(2),
    );
    const cutRem = Number((cutTotal * est.remainingRatio).toFixed(2));
    contiSum += d.contiHours;
    bgSum += d.background3dHours;
    lineSum += d.lineArtHours;
    colorSum += d.colorVfxHours;
    letSum += d.letteringHours;
    totalSum += cutTotal;
    remSum += cutRem;
    return {
      cutId: cut.id,
      cutNumber: idx + 1,
      sceneTitle: cut.sceneTitle,
      complexityFactor: est.complexity,
      totalHours: cutTotal,
      remainingHours: cutRem,
    };
  });

  const sortedByLoad = [...cuts].sort((a, b) => b.totalHours - a.totalHours);
  const bottleneckCutNumbers = sortedByLoad
    .filter((c) => c.complexityFactor >= 1.45)
    .slice(0, 3)
    .map((c) => c.cutNumber);

  const totalManHours = Number(totalSum.toFixed(1));
  const remainingManHours = Number(remSum.toFixed(1));
  const scheduleRisk: EpisodeProductionWorkloadReport["scheduleRisk"] =
    remainingManHours > weeklyBudgetHours
      ? "overloaded"
      : remainingManHours > weeklyBudgetHours * 0.78
        ? "tight"
        : "comfortable";

  const riskLabel =
    scheduleRisk === "overloaded"
      ? "마감 과부하"
      : scheduleRisk === "tight"
        ? "마감 타이트"
        : "주간 마감 안정권";

  const summaryKo = `총 ${totalManHours}h (잔여 ${remainingManHours}h / 주간 기준 ${weeklyBudgetHours}h · ${riskLabel}) · 선화 ${lineSum.toFixed(1)}h · 채색 ${colorSum.toFixed(1)}h · 배경 ${bgSum.toFixed(1)}h`;

  return {
    cuts,
    departments: {
      contiHours: Number(contiSum.toFixed(1)),
      background3dHours: Number(bgSum.toFixed(1)),
      lineArtHours: Number(lineSum.toFixed(1)),
      colorVfxHours: Number(colorSum.toFixed(1)),
      letteringHours: Number(letSum.toFixed(1)),
    },
    totalManHours,
    remainingManHours,
    weeklyDeadlineBudgetHours: weeklyBudgetHours,
    scheduleRisk,
    bottleneckCutNumbers,
    summaryKo,
  };
}

/**
 * 클라이맥스·엔딩 임팩트 컷(`tensionScore >= 76` 또는 마지막 컷)은 100% 보존하면서
 * 중간 설명 컷의 과도한 전신(full) 작화 부담을 바스트/클로즈업 완급과 3D 룸 프리셋으로 전환해 제작 공수를 절감한다.
 */
export function balanceEpisodeWorkloadForDeadline(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: EpisodeProductionWorkloadReport;
  readonly afterReport: EpisodeProductionWorkloadReport;
  readonly optimizedCutCount: number;
} {
  const beforeReport = estimateEpisodeProductionWorkload(doc);
  if (doc.cuts.length === 0) {
    return { nextDocument: doc, beforeReport, afterReport: beforeReport, optimizedCutCount: 0 };
  }

  let optimizedCutCount = 0;
  const lastIdx = doc.cuts.length - 1;

  const nextCuts = doc.cuts.map((cut, idx) => {
    const isHeroClimax = idx === lastIdx || cut.tensionScore >= 76;
    if (isHeroClimax) return cut;

    let changed = false;
    let nextFraming = cut.framingPreset;
    let nextBlocking = cut.blocking3d;

    if (cut.framingPreset === "full" || cut.framingPreset === "high-angle") {
      nextFraming = idx % 2 === 0 ? "bust" : "closeup";
      changed = true;
    }

    if (!cut.blocking3d?.roomPreset || cut.blocking3d.roomPreset === "none") {
      const baseBlocking = cut.blocking3d ?? {
        actors: [
          { id: "actor-a" as const, labelKo: "인물 A", x: 112, z: 96 },
          { id: "actor-b" as const, labelKo: "인물 B", x: 248, z: 96 },
        ],
        cameraAzimuthDeg: 28,
        cameraElevationDeg: 8,
        focalLengthMm: 50,
      };
      nextBlocking = { ...baseBlocking, roomPreset: "room-studio" };
      changed = true;
    }

    if (!changed) return cut;
    optimizedCutCount += 1;
    return {
      ...cut,
      ...(nextFraming ? { framingPreset: nextFraming } : {}),
      ...(nextBlocking ? { blocking3d: nextBlocking } : {}),
    };
  });

  const nextDocument = optimizedCutCount > 0 ? { ...doc, cuts: nextCuts } : doc;
  const afterReport = estimateEpisodeProductionWorkload(nextDocument);
  return {
    nextDocument,
    beforeReport,
    afterReport,
    optimizedCutCount,
  };
}
