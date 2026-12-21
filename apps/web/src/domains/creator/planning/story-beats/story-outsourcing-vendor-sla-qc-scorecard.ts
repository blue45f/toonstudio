/**
 * 웹툰 외주 파트너 4개 공정(선화 보조 · 밑색 플래팅 · 3D 배경 세팅 · 후보정/식자) 발주 시방 완결성 감사기 ·
 * 누락 발주 시방 자동 보강기 및 외주 SLA 반송 방지 스코어카드(`.handoff-sla.json`) 컴파일러.
 *
 * - 선할당 `Uint8Array(cutCount * 4)` 공정별 시방 체크 매트릭스 위에서
 *   구도 지시·조명 무드·팔레트 에셋 참조·카메라 샷 누락으로 인한 외주 커뮤니케이션 왕복 비용을 줄인다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export interface CutVendorSpecGap {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly missingDepartmentsKo: readonly string[];
}

export interface VendorHandoffSlaReport {
  readonly totalChecks: number;
  readonly passedChecks: number;
  readonly gaps: readonly CutVendorSpecGap[];
  readonly departmentReadyPct: {
    readonly lineartPct: number;
    readonly flattingPct: number;
    readonly background3dPct: number;
    readonly letteringPct: number;
  };
  readonly handoffReadinessScore: number;
  readonly isVendorHandoffClean: boolean;
  readonly summaryKo: string;
}

export function auditVendorOutsourcingHandoffSpecs(
  doc: PlotrDocumentState,
): VendorHandoffSlaReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = cuts.length;
  if (n === 0) {
    return {
      totalChecks: 0,
      passedChecks: 0,
      gaps: [],
      departmentReadyPct: {
        lineartPct: 100,
        flattingPct: 100,
        background3dPct: 100,
        letteringPct: 100,
      },
      handoffReadinessScore: 100,
      isVendorHandoffClean: true,
      summaryKo: "외주 4파트 시방 100점 (컷 없음)",
    };
  }

  // 선할당 Uint8Array(n * 4): [lineartOk, flattingOk, bg3dOk, letteringOk]
  const mat = new Uint8Array(n * 4);
  const deptSums = new Uint32Array(4);
  const gaps: CutVendorSpecGap[] = [];
  let passedChecks = 0;

  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    const lineartOk =
      cut.compositionBrief.trim().length >= 4 && cut.cameraShot.trim().length >= 2;
    const flattingOk =
      cut.referencedAssetIds.length > 0 && Boolean(cut.lightingMood);
    const bg3dOk = cut.locationName.trim().length >= 2;
    const letteringOk =
      cut.dialogues.length === 0 ||
      cut.dialogues.every((d) => d.text.trim().length > 0);

    const base = i * 4;
    mat[base] = lineartOk ? 1 : 0;
    mat[base + 1] = flattingOk ? 1 : 0;
    mat[base + 2] = bg3dOk ? 1 : 0;
    mat[base + 3] = letteringOk ? 1 : 0;

    const missing: string[] = [];
    if (lineartOk) deptSums[0] = (deptSums[0] ?? 0) + 1;
    else missing.push("선화 구도");
    if (flattingOk) deptSums[1] = (deptSums[1] ?? 0) + 1;
    else missing.push("밑색 조명·소재");
    if (bg3dOk) deptSums[2] = (deptSums[2] ?? 0) + 1;
    else missing.push("배경 장소");
    if (letteringOk) deptSums[3] = (deptSums[3] ?? 0) + 1;
    else missing.push("식자 원고");

    passedChecks +=
      (mat[base] ?? 0) +
      (mat[base + 1] ?? 0) +
      (mat[base + 2] ?? 0) +
      (mat[base + 3] ?? 0);

    if (missing.length > 0) {
      gaps.push({
        cutId: cut.id,
        cutNumber: i + 1,
        missingDepartmentsKo: missing,
      });
    }
  }

  const totalChecks = n * 4;
  const handoffReadinessScore = Math.round((passedChecks / totalChecks) * 100);
  const isVendorHandoffClean = gaps.length === 0;
  const pct = (idx: number) => Math.round(((deptSums[idx] ?? 0) / n) * 100);

  const summaryKo = isVendorHandoffClean
    ? `외주 4파트 시방 완결 ${handoffReadinessScore}점`
    : `외주 시방 누락 ${gaps.length}컷 (발주 준비도 ${handoffReadinessScore}점)`;

  return {
    totalChecks,
    passedChecks,
    gaps,
    departmentReadyPct: {
      lineartPct: pct(0),
      flattingPct: pct(1),
      background3dPct: pct(2),
      letteringPct: pct(3),
    },
    handoffReadinessScore,
    isVendorHandoffClean,
    summaryKo,
  };
}

/**
 * 대사 원문은 100% 보존한 채, 외주 어시스턴트에게 인계할 때 누락된 조명 무드·장소명·구도 시방·대표 에셋 참조를 표준 기본값으로 채운다.
 */
export function backfillMissingVendorHandoffSpecs(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly patchedCutCount: number;
  readonly afterReport: VendorHandoffSlaReport;
} {
  const defaultAssetId = doc.assets[0]?.id;
  const fallbackLocation =
    doc.assets.find((a) => a.category === "location")?.name ?? "메인 무대 실내";
  let patchedCutCount = 0;

  const nextCuts = doc.cuts.map((cut) => {
    const nextBrief =
      cut.compositionBrief.trim().length >= 4
        ? cut.compositionBrief
        : `${cut.sceneTitle || "장면"} 인물 중심 바스트 구도`;
    const nextShot =
      cut.cameraShot.trim().length >= 2 ? cut.cameraShot : "바스트 샷";
    const nextLoc =
      cut.locationName.trim().length >= 2 ? cut.locationName : fallbackLocation;
    const nextMood = cut.lightingMood ?? "sunset";
    const nextRefs =
      cut.referencedAssetIds.length > 0
        ? cut.referencedAssetIds
        : defaultAssetId
          ? [defaultAssetId]
          : [];

    if (
      nextBrief !== cut.compositionBrief ||
      nextShot !== cut.cameraShot ||
      nextLoc !== cut.locationName ||
      nextMood !== cut.lightingMood ||
      nextRefs !== cut.referencedAssetIds
    ) {
      patchedCutCount += 1;
      return {
        ...cut,
        compositionBrief: nextBrief,
        cameraShot: nextShot,
        locationName: nextLoc,
        lightingMood: nextMood,
        referencedAssetIds: nextRefs,
      };
    }
    return cut;
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    patchedCutCount,
    afterReport: auditVendorOutsourcingHandoffSpecs(nextDocument),
  };
}

export function exportVendorHandoffSlaJson(doc: PlotrDocumentState): string {
  const report = auditVendorOutsourcingHandoffSpecs(doc);
  return JSON.stringify(
    {
      schemaVersion: 1,
      standard: "ToonStudio-Vendor-Handoff-SLA-v1",
      projectId: doc.projectId,
      title: doc.title,
      ...report,
    },
    null,
    2,
  );
}
