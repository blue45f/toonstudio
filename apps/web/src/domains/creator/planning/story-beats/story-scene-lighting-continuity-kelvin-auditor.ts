/**
 * 동일 장소 연속 컷 색온도(Kelvin 2800K~7200K) & 장면 환경 프롬프트(`sceneEnvironment`) 정합 감사기(`.kelvin-script.tsv`).
 *
 * - 선할당 `Float64Array(n * 3)` `[kelvin, isFlashbackFlag, deltaKelvinFromPrev]` 위에서
 *   회상 전환이나 장소 이동 없이 같은 실내·야외 공간에서 색온도가 `1800K` 이상 급변하는
 *   라이팅 튀는 컷(Prompt Lighting Drift)을 검출하고, 첫 기준 컷의 광원 환경으로 1클릭 잠근다.
 */
import type { PlotrCutCard, PlotrDocumentState, PlotrLightingMoodId } from "./story-beat-types";

export interface CutKelvinRow {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly locationName: string;
  readonly kelvin: number;
  readonly driftDeltaK: number;
}

export interface SceneKelvinContinuityReport {
  readonly rows: readonly CutKelvinRow[];
  readonly driftedCutIds: readonly string[];
  readonly maxIntraSceneDeltaK: number;
  readonly kelvinHarmonyScore: number;
  readonly isKelvinContinuous: boolean;
  readonly summaryKo: string;
}

const MOOD_DEFAULT_KELVIN: Readonly<Record<PlotrLightingMoodId, number>> = Object.freeze({
  sunny: 5600,
  sunset: 3100,
  rain: 6700,
  "neon-night": 4300,
});

function inferCutKelvin(cut: PlotrCutCard): number {
  const env = `${cut.sceneEnvironment ?? ""} ${cut.scenePrompt ?? ""}`;
  const explicitMatch = /([2-9]\d{3})\s*K\b/iu.exec(env);
  if (explicitMatch) {
    return Math.max(2200, Math.min(9500, Number(explicitMatch[1])));
  }
  if (/촛불|노을|석양|황혼|벽난로|주황빛/u.test(env)) return 2950;
  if (/창백|새벽\s*안개|푸른\s*달빛|우천|형광등|냉색/u.test(env)) return 6850;
  if (/정오|한낮|맑은\s*햇살/u.test(env)) return 5600;
  return MOOD_DEFAULT_KELVIN[cut.lightingMood ?? "sunny"];
}

export function auditIntraSceneKelvinContinuity(
  doc: PlotrDocumentState,
): SceneKelvinContinuityReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = cuts.length;
  if (n === 0) {
    return {
      rows: [],
      driftedCutIds: [],
      maxIntraSceneDeltaK: 0,
      kelvinHarmonyScore: 100,
      isKelvinContinuous: true,
      summaryKo: "장면 색온도(Kelvin) 연속성 대기 중",
    };
  }

  // 선할당 Float64Array(n * 3): [kelvin, flashbackFlag, deltaK]
  const buf = new Float64Array(n * 3);
  const rows: CutKelvinRow[] = [];
  const driftedCutIds: string[] = [];
  let maxDelta = 0;

  for (let i = 0; i < n; i += 1) {
    const curr = cuts[i]!;
    const k = inferCutKelvin(curr);
    let deltaK = 0;

    if (i > 0) {
      const prev = cuts[i - 1]!;
      const sameLoc =
        Boolean(prev.locationName.trim()) &&
        prev.locationName.trim() === curr.locationName.trim();
      const sameTimeline = Boolean(prev.isFlashback) === Boolean(curr.isFlashback);
      if (sameLoc && sameTimeline) {
        deltaK = Math.abs(k - (buf[(i - 1) * 3] ?? k));
        if (deltaK > maxDelta) maxDelta = deltaK;
        if (deltaK >= 1800) {
          driftedCutIds.push(curr.id);
        }
      }
    }

    const base = i * 3;
    buf[base] = k;
    buf[base + 1] = curr.isFlashback ? 1 : 0;
    buf[base + 2] = deltaK;

    rows.push({
      cutId: curr.id,
      cutNumber: i + 1,
      locationName: curr.locationName.trim() || "미지정",
      kelvin: k,
      driftDeltaK: deltaK,
    });
  }

  const isKelvinContinuous = driftedCutIds.length === 0;
  const kelvinHarmonyScore = Math.max(
    30,
    Math.min(100, 100 - driftedCutIds.length * 20),
  );
  const summaryKo = isKelvinContinuous
    ? `동일 장소 색온도 정합 ${kelvinHarmonyScore}점 (최대 편차 ${maxDelta}K)`
    : `동일 장소 색온도 급변 ${driftedCutIds.length}컷 (최대 Δ${maxDelta}K)`;

  return {
    rows,
    driftedCutIds,
    maxIntraSceneDeltaK: maxDelta,
    kelvinHarmonyScore,
    isKelvinContinuous,
    summaryKo,
  };
}

/**
 * 대사 원문은 100% 보존한 채, 동일 장소 연속 구간에서 색온도가 급변한 컷을 직전 기준 컷의 광원 무드·색온도로 동기화한다.
 */
export function harmonizeIntraSceneKelvinContinuity(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly harmonizedCount: number;
  readonly afterReport: SceneKelvinContinuityReport;
} {
  const ordered = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const before = auditIntraSceneKelvinContinuity(doc);
  const driftSet = new Set(before.driftedCutIds);
  if (driftSet.size === 0) {
    return {
      nextDocument: doc,
      harmonizedCount: 0,
      afterReport: before,
    };
  }

  const anchorByCutId = new Map<
    string,
    { readonly mood: PlotrLightingMoodId; readonly env: string; readonly kelvin: number }
  >();
  let anchorMood: PlotrLightingMoodId = ordered[0]?.lightingMood ?? "sunny";
  let anchorEnv = ordered[0]?.sceneEnvironment ?? "";
  let anchorLoc = ordered[0]?.locationName.trim() ?? "";
  let anchorFlash = Boolean(ordered[0]?.isFlashback);
  let anchorK = ordered[0] ? inferCutKelvin(ordered[0]) : 5600;

  for (const cut of ordered) {
    const loc = cut.locationName.trim();
    const flash = Boolean(cut.isFlashback);
    if (loc !== anchorLoc || flash !== anchorFlash) {
      anchorLoc = loc;
      anchorFlash = flash;
      anchorMood = cut.lightingMood ?? "sunny";
      anchorK = inferCutKelvin(cut);
      anchorEnv = cut.sceneEnvironment?.trim() || `${anchorLoc || "현장"} ${anchorK}K 연속 광원`;
    } else if (driftSet.has(cut.id)) {
      anchorByCutId.set(cut.id, {
        mood: anchorMood,
        env: anchorEnv || `${anchorLoc || "현장"} ${anchorK}K 연속 광원`,
        kelvin: anchorK,
      });
    }
  }

  let harmonizedCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    const target = anchorByCutId.get(cut.id);
    if (!target) return cut;
    harmonizedCount += 1;
    return {
      ...cut,
      lightingMood: target.mood,
      sceneEnvironment: `${target.env} (${target.kelvin}K 고정)`.trim(),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    harmonizedCount,
    afterReport: auditIntraSceneKelvinContinuity(nextDocument),
  };
}

export function exportSceneKelvinContinuityTsv(
  report: SceneKelvinContinuityReport,
): string {
  const header = "cut_number\tcut_id\tlocation\tkelvin_k\tdrift_delta_k";
  const lines = report.rows.map(
    (r) => `${r.cutNumber}\t${r.cutId}\t${r.locationName}\t${r.kelvin}\t${r.driftDeltaK}`,
  );
  return [header, ...lines].join("\n");
}
