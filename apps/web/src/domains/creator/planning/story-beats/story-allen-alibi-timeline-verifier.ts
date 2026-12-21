/**
 * Allen 구간 대수(Allen's Interval Algebra 13종 시간 관계) 기반
 * 미스터리·군상극 인물 알리바이 & 동시 이원 존재(Simultaneous Bilocation) 모순 검증 엔진.
 *
 * - 선할당 `Int32Array` 서사 시각 구간 버퍼 $[s_i, e_i]$ 위에서 동일 인물의 서로 다른 공간 점유 쌍을 전수 비교한다.
 * - 대사 원문은 100% 보존한 채 동시 교차 편집 충돌과 무전환 순간이동을 시간 경과 전환 컷으로 정합한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type AllenIntervalRelationId =
  | "precedes"
  | "preceded-by"
  | "meets"
  | "met-by"
  | "overlaps"
  | "overlapped-by"
  | "starts"
  | "started-by"
  | "during"
  | "contains"
  | "finishes"
  | "finished-by"
  | "equals";

export interface CharacterPresenceInterval {
  readonly characterName: string;
  readonly cutId: string;
  readonly cutNumber: number;
  readonly locationName: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly isFlashback: boolean;
}

export interface AlibiParadoxFinding {
  readonly kind: "bilocation-overlap" | "zero-travel-meet";
  readonly characterName: string;
  readonly earlierCutNumber: number;
  readonly laterCutNumber: number;
  readonly laterCutId: string;
  readonly locationA: string;
  readonly locationB: string;
  readonly allenRelation: AllenIntervalRelationId;
  readonly detailKo: string;
}

export interface AllenAlibiVerificationReport {
  readonly intervals: readonly CharacterPresenceInterval[];
  readonly paradoxes: readonly AlibiParadoxFinding[];
  readonly alibiConsistent: boolean;
  readonly chronologyScore: number;
  readonly summaryKo: string;
}

const OVERLAPPING_ALLEN_RELATIONS = new Set<AllenIntervalRelationId>([
  "equals",
  "overlaps",
  "overlapped-by",
  "starts",
  "started-by",
  "during",
  "contains",
  "finishes",
  "finished-by",
]);

const SIMULTANEOUS_CUE_RE = /동시에|같은\s*시각|동\s*시각|한편/u;
const ELAPSED_TRANSITION_CUE_RE = /경과|잠시\s*후|이동\s*후|도착/u;

/** Allen(1983)의 13개 원자적 구간 관계 중 정확히 하나를 반환한다. */
export function classifyAllenIntervalRelation(
  s1: number,
  e1: number,
  s2: number,
  e2: number,
): AllenIntervalRelationId {
  if (e1 < s2) return "precedes";
  if (e2 < s1) return "preceded-by";
  if (e1 === s2) return "meets";
  if (e2 === s1) return "met-by";
  if (s1 === s2 && e1 === e2) return "equals";
  if (s1 === s2) return e1 < e2 ? "starts" : "started-by";
  if (e1 === e2) return s1 > s2 ? "finishes" : "finished-by";
  if (s1 > s2 && e1 < e2) return "during";
  if (s1 < s2 && e1 > e2) return "contains";
  return s1 < s2 ? "overlaps" : "overlapped-by";
}

function extractCutParticipants(cut: PlotrCutCard, doc: PlotrDocumentState): readonly string[] {
  const charAssetsById = new Map(
    doc.assets.filter((a) => a.category === "character").map((a) => [a.id, a.name.trim()]),
  );
  const names = new Set<string>();
  for (const id of cut.referencedAssetIds) {
    const found = charAssetsById.get(id);
    if (found) names.add(found);
  }
  for (const dlg of cut.dialogues) {
    if (dlg.kind === "speech") {
      const sp = dlg.speaker.trim();
      if (sp && sp !== "내레이션" && sp !== "해설") names.add(sp);
    }
  }
  return Array.from(names);
}

function hasSimultaneousCue(cut: PlotrCutCard): boolean {
  const text = `${cut.subtitleTimingLabel ?? ""} ${cut.actionSummary} ${cut.sceneEnvironment ?? ""}`;
  return SIMULTANEOUS_CUE_RE.test(text);
}

function hasTravelTransitionSlack(prevCut: PlotrCutCard | undefined, currCut: PlotrCutCard): boolean {
  if (
    currCut.panelType === "establishing" ||
    currCut.panelType === "montage" ||
    prevCut?.panelType === "montage"
  ) {
    return true;
  }
  const text = `${currCut.subtitleTimingLabel ?? ""} ${currCut.actionSummary}`;
  return ELAPSED_TRANSITION_CUE_RE.test(text);
}

export function verifyEpisodeAllenAlibiTimeline(
  doc: PlotrDocumentState,
): AllenAlibiVerificationReport {
  const ordered = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = ordered.length;
  // 선할당 Int32Array: 각 컷의 [startSec, endSec]
  const cutWindows = new Int32Array(n * 2);
  let mainClockSec = 0;
  let flashbackClockSec = -36_000;

  for (let i = 0; i < n; i += 1) {
    const cut = ordered[i]!;
    const durSec = Math.max(4, Math.round(cut.durationSec ?? 8));
    if (cut.isFlashback) {
      cutWindows[i * 2] = flashbackClockSec;
      cutWindows[i * 2 + 1] = flashbackClockSec + durSec;
      flashbackClockSec += durSec;
      continue;
    }

    const prevCut = i > 0 ? ordered[i - 1] : undefined;
    if (i > 0 && hasSimultaneousCue(cut) && prevCut && !prevCut.isFlashback) {
      // 동시 교차 편집 지시: 직전 컷 구간과 서사 시각이 겹친다.
      const prevStart = cutWindows[(i - 1) * 2] ?? mainClockSec;
      cutWindows[i * 2] = prevStart;
      cutWindows[i * 2 + 1] = prevStart + durSec;
      mainClockSec = Math.max(mainClockSec, prevStart + durSec);
      continue;
    }

    const prevLoc = prevCut?.locationName.trim() ?? "";
    const currLoc = cut.locationName.trim();
    const travelGapSec =
      i > 0 && prevLoc && currLoc && prevLoc !== currLoc && hasTravelTransitionSlack(prevCut, cut)
        ? 180
        : 0;
    const startSec = mainClockSec + travelGapSec;
    cutWindows[i * 2] = startSec;
    cutWindows[i * 2 + 1] = startSec + durSec;
    mainClockSec = startSec + durSec;
  }

  const intervals: CharacterPresenceInterval[] = [];
  const byCharacter = new Map<string, number[]>();

  for (let i = 0; i < n; i += 1) {
    const cut = ordered[i]!;
    const loc = cut.locationName.trim();
    if (!loc) continue;
    const participants = extractCutParticipants(cut, doc);
    const startSec = cutWindows[i * 2] ?? 0;
    const endSec = cutWindows[i * 2 + 1] ?? startSec + 8;

    for (const characterName of participants) {
      const idx = intervals.length;
      intervals.push({
        characterName,
        cutId: cut.id,
        cutNumber: i + 1,
        locationName: loc,
        startSec,
        endSec,
        isFlashback: Boolean(cut.isFlashback),
      });
      const list = byCharacter.get(characterName);
      if (list) list.push(idx);
      else byCharacter.set(characterName, [idx]);
    }
  }

  const paradoxes: AlibiParadoxFinding[] = [];
  for (const [characterName, indices] of byCharacter.entries()) {
    const count = indices.length;
    if (count < 2) continue;
    const buf = new Int32Array(count * 2);
    for (let k = 0; k < count; k += 1) {
      const item = intervals[indices[k]!]!;
      buf[k * 2] = item.startSec;
      buf[k * 2 + 1] = item.endSec;
    }

    for (let a = 0; a < count - 1; a += 1) {
      const ivA = intervals[indices[a]!]!;
      for (let b = a + 1; b < count; b += 1) {
        const ivB = intervals[indices[b]!]!;
        if (ivA.isFlashback !== ivB.isFlashback) continue;
        if (ivA.locationName === ivB.locationName) continue;

        const rel = classifyAllenIntervalRelation(
          buf[a * 2]!,
          buf[a * 2 + 1]!,
          buf[b * 2]!,
          buf[b * 2 + 1]!,
        );

        if (OVERLAPPING_ALLEN_RELATIONS.has(rel)) {
          paradoxes.push({
            kind: "bilocation-overlap",
            characterName,
            earlierCutNumber: ivA.cutNumber,
            laterCutNumber: ivB.cutNumber,
            laterCutId: ivB.cutId,
            locationA: ivA.locationName,
            locationB: ivB.locationName,
            allenRelation: rel,
            detailKo: `${characterName}: #${ivA.cutNumber}컷(${ivA.locationName})과 #${ivB.cutNumber}컷(${ivB.locationName}) 동시 점유(${rel}) 모순`,
          });
        } else if (rel === "meets" && ivB.cutNumber === ivA.cutNumber + 1) {
          paradoxes.push({
            kind: "zero-travel-meet",
            characterName,
            earlierCutNumber: ivA.cutNumber,
            laterCutNumber: ivB.cutNumber,
            laterCutId: ivB.cutId,
            locationA: ivA.locationName,
            locationB: ivB.locationName,
            allenRelation: rel,
            detailKo: `${characterName}: #${ivA.cutNumber}컷(${ivA.locationName}) 직후 #${ivB.cutNumber}컷(${ivB.locationName}) 이동 여유 0초(meets)`,
          });
        }
      }
    }
  }

  const penalty = paradoxes.reduce(
    (acc, p) => acc + (p.kind === "bilocation-overlap" ? 24 : 14),
    0,
  );
  const chronologyScore = Math.max(0, Math.min(100, 100 - penalty));
  const alibiConsistent = paradoxes.length === 0;
  const summaryKo = alibiConsistent
    ? `Allen 시간 대수 알리바이 정합 ${chronologyScore}점 (${intervals.length}개 인물 구간 무모순)`
    : `알리바이·동시 공간 모순 ${paradoxes.length}건 (${paradoxes[0]!.detailKo})`;

  return {
    intervals,
    paradoxes,
    alibiConsistent,
    chronologyScore,
    summaryKo,
  };
}

export function resolveEpisodeAlibiParadoxes(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly resolvedCutCount: number;
  readonly beforeReport: AllenAlibiVerificationReport;
  readonly afterReport: AllenAlibiVerificationReport;
} {
  const beforeReport = verifyEpisodeAllenAlibiTimeline(doc);
  if (beforeReport.alibiConsistent) {
    return {
      nextDocument: doc,
      resolvedCutCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const targetCutIds = new Set(beforeReport.paradoxes.map((p) => p.laterCutId));
  let resolvedCutCount = 0;

  const nextCuts = doc.cuts.map((cut) => {
    if (!targetCutIds.has(cut.id)) return cut;
    resolvedCutCount += 1;
    const cleanedAction = cut.actionSummary.replace(SIMULTANEOUS_CUE_RE, "잠시 후");
    const cleanedEnv = cut.sceneEnvironment
      ? cut.sceneEnvironment.replace(SIMULTANEOUS_CUE_RE, "이동 후")
      : cut.sceneEnvironment;
    return {
      ...cut,
      actionSummary: ELAPSED_TRANSITION_CUE_RE.test(cleanedAction)
        ? cleanedAction
        : `[이동 경과] ${cleanedAction}`,
      sceneEnvironment: cleanedEnv,
      subtitleTimingLabel: "잠시 후 · 장소 이동 경과",
      panelType: cut.panelType === "normal" || !cut.panelType ? "establishing" : cut.panelType,
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  const afterReport = verifyEpisodeAllenAlibiTimeline(nextDocument);
  return {
    nextDocument,
    resolvedCutCount,
    beforeReport,
    afterReport,
  };
}

export function exportAllenAlibiProofTableTsv(report: AllenAlibiVerificationReport): string {
  const header = "컷번호\t인물\t장소\t시작(s)\t종료(s)\t회상여부\t알리바이판정";
  const paradoxCutSet = new Map<string, AlibiParadoxFinding>();
  for (const p of report.paradoxes) {
    paradoxCutSet.set(`${p.characterName}:${p.laterCutNumber}`, p);
  }

  const rows = report.intervals.map((iv) => {
    const conflict = paradoxCutSet.get(`${iv.characterName}:${iv.cutNumber}`);
    const verdict = conflict ? `모순(${conflict.allenRelation})` : "정합(precedes)";
    return [
      `#${iv.cutNumber}`,
      iv.characterName,
      iv.locationName,
      String(iv.startSec),
      String(iv.endSec),
      iv.isFlashback ? "회상" : "현재",
      verdict,
    ].join("\t");
  });

  return [header, ...rows].join("\n");
}
