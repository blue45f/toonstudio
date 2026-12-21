/**
 * 군상극 주·조연 등장 밀도 바코드(On-Stage Presence Incidence Matrix) ·
 * 공기화(연속 미등장 Cold-Streak) 진단 & 핵심 인물 쌍 미조우(Zero Co-Occurrence) 리밸런서.
 *
 * - 선할당 `Uint8Array` 출현 행렬 $M \in \{0,1\}^{C \times K}$과 `Int32Array` 동석 그램 행렬 $G = M M^\top$을 무할당 계산한다.
 * - 대사 원문은 100% 보존한 채 장기 미등장 주연과 미조우 핵심 관계 쌍을 비언어 관찰·동석 구도로 보강한다.
 */
import type { PlotrConsistencyAsset, PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface CharacterPresenceTrack {
  readonly assetId: string;
  readonly name: string;
  readonly presentCutNumbers: readonly number[];
  readonly presenceRatio: number;
  readonly maxAbsenceStreakCuts: number;
}

export interface MissingCharacterPairing {
  readonly assetIdA: string;
  readonly assetIdB: string;
  readonly nameA: string;
  readonly nameB: string;
  readonly recommendedCutNumber: number;
}

export interface EnsemblePresenceAuditReport {
  readonly tracks: readonly CharacterPresenceTrack[];
  readonly missingLeadPairings: readonly MissingCharacterPairing[];
  readonly coldStreakCharacterNames: readonly string[];
  readonly worstColdStreakCuts: number;
  readonly ensembleBalanceScore: number;
  readonly needsEnsembleRebalance: boolean;
  readonly summaryKo: string;
}

const COLD_STREAK_THRESHOLD_CUTS = 4;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function isCharacterInCut(asset: PlotrConsistencyAsset, cut: PlotrCutCard): boolean {
  if (cut.referencedAssetIds.includes(asset.id)) return true;
  const cleanName = asset.name.trim();
  if (!cleanName) return false;
  for (const dlg of cut.dialogues) {
    if (dlg.speaker.trim() === cleanName) return true;
  }
  return cut.actionSummary.includes(cleanName) || cut.compositionBrief.includes(cleanName);
}

export function analyzeEnsemblePresenceAndColdStreaks(
  doc: PlotrDocumentState,
): EnsemblePresenceAuditReport {
  const chars = doc.assets.filter((a) => a.category === "character");
  const orderedCuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const cCount = chars.length;
  const kCount = orderedCuts.length;

  if (cCount === 0 || kCount === 0) {
    return {
      tracks: [],
      missingLeadPairings: [],
      coldStreakCharacterNames: [],
      worstColdStreakCuts: 0,
      ensembleBalanceScore: 100,
      needsEnsembleRebalance: false,
      summaryKo: "분석할 인물 에셋 또는 컷이 없어요.",
    };
  }

  // 선할당 Uint8Array 출현 행렬 M (cCount x kCount)
  const incidence = new Uint8Array(cCount * kCount);
  for (let c = 0; c < cCount; c += 1) {
    const asset = chars[c]!;
    const rowOff = c * kCount;
    for (let k = 0; k < kCount; k += 1) {
      if (isCharacterInCut(asset, orderedCuts[k]!)) {
        incidence[rowOff + k] = 1;
      }
    }
  }

  // 선할당 Int32Array 동석 그램 행렬 G = M * M^T (cCount x cCount)
  const coMatrix = new Int32Array(cCount * cCount);
  for (let a = 0; a < cCount; a += 1) {
    for (let b = a; b < cCount; b += 1) {
      let shared = 0;
      const offA = a * kCount;
      const offB = b * kCount;
      for (let k = 0; k < kCount; k += 1) {
        if (incidence[offA + k] === 1 && incidence[offB + k] === 1) {
          shared += 1;
        }
      }
      coMatrix[a * cCount + b] = shared;
      coMatrix[b * cCount + a] = shared;
    }
  }

  const tracks: CharacterPresenceTrack[] = [];
  const coldStreakCharacterNames: string[] = [];
  let worstColdStreakCuts = 0;

  // 상위 3인 주요 배역에 대해 공기화(연속 미등장) 스트릭 집중 감시
  for (let c = 0; c < cCount; c += 1) {
    const asset = chars[c]!;
    const presentCutNumbers: number[] = [];
    let currentStreak = 0;
    let maxStreak = 0;
    const rowOff = c * kCount;

    for (let k = 0; k < kCount; k += 1) {
      if (incidence[rowOff + k] === 1) {
        presentCutNumbers.push(k + 1);
        currentStreak = 0;
      } else {
        currentStreak += 1;
        if (currentStreak > maxStreak) maxStreak = currentStreak;
      }
    }

    if (c < 3 && maxStreak > worstColdStreakCuts) {
      worstColdStreakCuts = maxStreak;
    }
    if (c < 3 && maxStreak >= COLD_STREAK_THRESHOLD_CUTS) {
      coldStreakCharacterNames.push(asset.name);
    }

    tracks.push({
      assetId: asset.id,
      name: asset.name,
      presentCutNumbers,
      presenceRatio: Number((presentCutNumbers.length / kCount).toFixed(3)),
      maxAbsenceStreakCuts: maxStreak,
    });
  }

  // 상위 3인 주연 중 회차 내 단 한 컷도 동석하지 않은 핵심 쌍 탐지
  const leadLimit = Math.min(3, cCount);
  const missingLeadPairings: MissingCharacterPairing[] = [];
  for (let a = 0; a < leadLimit - 1; a += 1) {
    for (let b = a + 1; b < leadLimit; b += 1) {
      if (coMatrix[a * cCount + b] === 0) {
        // 후반 클라이맥스 직전 컷을 권장 조우 지점으로 선정
        const recommendedCutNumber = Math.max(1, Math.min(kCount, Math.ceil(kCount * 0.75)));
        missingLeadPairings.push({
          assetIdA: chars[a]!.id,
          assetIdB: chars[b]!.id,
          nameA: chars[a]!.name,
          nameB: chars[b]!.name,
          recommendedCutNumber,
        });
      }
    }
  }

  const penalty =
    coldStreakCharacterNames.length * 18 +
    missingLeadPairings.length * 16 +
    Math.max(0, worstColdStreakCuts - 3) * 4;
  const ensembleBalanceScore = Math.max(0, Math.min(100, 100 - penalty));
  const needsEnsembleRebalance =
    coldStreakCharacterNames.length > 0 || missingLeadPairings.length > 0;

  const summaryKo = needsEnsembleRebalance
    ? `주연 공기화 최대 ${worstColdStreakCuts}컷(${coldStreakCharacterNames.length}명) · 핵심 미조우 ${missingLeadPairings.length}쌍`
    : `군상극 등장 밸런스 ${ensembleBalanceScore}점 (주연 공기화 0건 · 핵심 관계 동석 확보)`;

  return {
    tracks,
    missingLeadPairings,
    coldStreakCharacterNames,
    worstColdStreakCuts,
    ensembleBalanceScore,
    needsEnsembleRebalance,
    summaryKo,
  };
}

/**
 * 발화 대사 원문은 100% 보존하면서 4컷 이상 장기 미등장 주연의 중간 관찰 리액션과 핵심 미조우 쌍의 동석 블로킹을 연결한다.
 */
export function rebalanceEnsemblePresenceAndConfrontations(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly patchedCutCount: number;
  readonly beforeReport: EnsemblePresenceAuditReport;
  readonly afterReport: EnsemblePresenceAuditReport;
} {
  const beforeReport = analyzeEnsemblePresenceAndColdStreaks(doc);
  if (!beforeReport.needsEnsembleRebalance) {
    return {
      nextDocument: doc,
      patchedCutCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const chars = doc.assets.filter((a) => a.category === "character").slice(0, 3);
  const ordered = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const additionsByCutId = new Map<string, Set<string>>();
  const notesByCutId = new Map<string, string[]>();

  const queueAssetOnCut = (cut: PlotrCutCard, asset: PlotrConsistencyAsset, noteKo: string) => {
    const set = additionsByCutId.get(cut.id) ?? new Set<string>(cut.referencedAssetIds);
    set.add(asset.id);
    additionsByCutId.set(cut.id, set);
    const notes = notesByCutId.get(cut.id) ?? [];
    if (!notes.includes(noteKo)) notes.push(noteKo);
    notesByCutId.set(cut.id, notes);
  };

  // 1) 연속 4컷 이상 비어 있는 주연 슬롯에 비언어 시선·관찰 리액션 삽입
  for (const asset of chars) {
    let streak = 0;
    for (const cut of ordered) {
      if (isCharacterInCut(asset, cut)) {
        streak = 0;
      } else {
        streak += 1;
        if (streak >= 3) {
          queueAssetOnCut(cut, asset, `${asset.name} 비언어 시선 리액션 포착`);
          streak = 0;
        }
      }
    }
  }

  // 2) 미조우 주연 쌍을 권장 클라이맥스 컷에 동시 배치
  const assetById = new Map(doc.assets.map((a) => [a.id, a]));
  for (const pair of beforeReport.missingLeadPairings) {
    const targetCut = ordered[pair.recommendedCutNumber - 1] ?? ordered[ordered.length - 1];
    const assetA = assetById.get(pair.assetIdA);
    const assetB = assetById.get(pair.assetIdB);
    if (targetCut && assetA && assetB) {
      queueAssetOnCut(targetCut, assetA, `${assetA.name}·${assetB.name} 대치 투샷 구도`);
      queueAssetOnCut(targetCut, assetB, `${assetA.name}·${assetB.name} 대치 투샷 구도`);
    }
  }

  let patchedCutCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    const added = additionsByCutId.get(cut.id);
    if (!added) return cut;
    patchedCutCount += 1;
    const notes = notesByCutId.get(cut.id) ?? [];
    const suffix = notes.length > 0 ? ` [${notes.join(" · ")}]` : "";
    return {
      ...cut,
      referencedAssetIds: Array.from(added),
      compositionBrief: cut.compositionBrief.includes(suffix.trim()) && suffix
        ? cut.compositionBrief
        : `${cut.compositionBrief}${suffix}`.trim(),
    };
  });

  const nextDocument: PlotrDocumentState =
    patchedCutCount > 0 ? { ...doc, cuts: nextCuts } : doc;
  const afterReport = analyzeEnsemblePresenceAndColdStreaks(nextDocument);
  return {
    nextDocument,
    patchedCutCount,
    beforeReport,
    afterReport,
  };
}

export function exportEnsemblePresenceTimelineMatrixSvg(
  title: string,
  report: EnsemblePresenceAuditReport,
): string {
  const maxCut = Math.max(
    1,
    ...report.tracks.flatMap((t) => t.presentCutNumbers),
    report.worstColdStreakCuts,
  );
  const cellW = Math.max(14, Math.min(26, Math.floor(360 / maxCut)));
  const width = 176 + maxCut * cellW + 24;
  const rowH = 30;
  const height = 74 + Math.max(1, report.tracks.length) * rowH + 18;

  const rowsSvg = report.tracks
    .map((track, rIdx) => {
      const y = 68 + rIdx * rowH;
      const presentSet = new Set(track.presentCutNumbers);
      const cells: string[] = [];
      for (let k = 1; k <= maxCut; k += 1) {
        const active = presentSet.has(k);
        const cx = 166 + (k - 1) * cellW;
        cells.push(
          `<rect x="${cx}" y="${y}" width="${cellW - 3}" height="18" rx="3" fill="${
            active ? "oklch(0.66 0.18 245)" : "oklch(0.23 0.02 255)"
          }" />`,
        );
      }
      return `<g data-asset-id="${escapeXml(track.assetId)}">
  <text x="16" y="${y + 13}" font-size="11" font-weight="700" fill="oklch(0.92 0.01 255)">${escapeXml(track.name)} (${Math.round(track.presenceRatio * 100)}%)</text>
  ${cells.join("")}
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-ensemble-presence-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="16" y="26" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(title || "웹툰 회차")} · 군상극 등장 타임바코드 &amp; 공기화 진단표</text>`,
    `  <text x="16" y="44" font-size="10.5" fill="oklch(0.75 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    rowsSvg,
    `</svg>`,
  ].join("\n");
}
