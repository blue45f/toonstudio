/**
 * 체호프의 총(Chekhov's Gun) 복선 식재→회수 인과 그래프 · 발화 인물/시그니처 소품 레퍼런스 누락 ·
 * 동일 장소 내 시간대/조명 급변(비회상 컷) 연속성 정밀 감사 및 1클릭 자동 정합 엔진.
 */
import { inferCutLightingMood } from "./story-beat-visual-cut-renderer";
import type {
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrDocumentState,
  PlotrLightingMoodId,
} from "./story-beat-types";

export interface ForeshadowArcRecord {
  readonly tag: string;
  readonly plantedCutNumber: number;
  readonly payoffCutNumber: number | null;
  readonly spanCuts: number;
  readonly resolved: boolean;
}

export interface MissingSpeakerAssetGap {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly assetId: string;
  readonly assetName: string;
}

export interface EnvironmentContinuityJump {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly previousCutNumber: number;
  readonly locationName: string;
  readonly fromMood: PlotrLightingMoodId;
  readonly toMood: PlotrLightingMoodId;
}

export interface ForeshadowContinuityAuditReport {
  readonly foreshadowArcs: readonly ForeshadowArcRecord[];
  readonly unresolvedForeshadows: readonly ForeshadowArcRecord[];
  readonly missingSpeakerRefs: readonly MissingSpeakerAssetGap[];
  readonly environmentJumps: readonly EnvironmentContinuityJump[];
  readonly continuityScore: number;
  readonly isClean: boolean;
  readonly summaryKo: string;
}

function isIncompatibleSameSceneMoodJump(
  a: PlotrLightingMoodId,
  b: PlotrLightingMoodId,
): boolean {
  if (a === b) return false;
  // 한낮(sunny) <-> 심야 네온(neon-night) 직결은 회상이나 장소 이동이 없으면 시간대 연속성 단절로 판정
  return (
    (a === "sunny" && b === "neon-night") ||
    (a === "neon-night" && b === "sunny")
  );
}

/**
 * 회차 전체 컷을 순회하며 복선 식재·회수 아크, 발화자·소품 에셋 참조 누락, 동일 장소 조명/시간대 단절을 진단한다.
 */
export function auditEpisodeForeshadowAndContinuity(
  doc: PlotrDocumentState,
): ForeshadowContinuityAuditReport {
  if (doc.cuts.length === 0) {
    return {
      foreshadowArcs: [],
      unresolvedForeshadows: [],
      missingSpeakerRefs: [],
      environmentJumps: [],
      continuityScore: 100,
      isClean: true,
      summaryKo: "컷이 생성되면 복선 회수 여부와 인물·조명 연속성을 자동으로 감사해요.",
    };
  }

  // 1) 복선 태그(foreshadowTag) 식재 및 회수 거리 추적
  const tagOccurrences = new Map<string, number[]>();
  doc.cuts.forEach((cut, idx) => {
    const tag = (cut.foreshadowTag ?? "").trim();
    if (!tag) return;
    const list = tagOccurrences.get(tag);
    if (list) {
      list.push(idx + 1);
    } else {
      tagOccurrences.set(tag, [idx + 1]);
    }
  });

  // 마지막 컷을 제외한 전반부 컷에서 한 번만 언급되고 이후 지문/대사/태그 어디에도 재등장하지 않으면 미회수 복선
  const foreshadowArcs: ForeshadowArcRecord[] = [];
  for (const [tag, nums] of tagOccurrences.entries()) {
    const planted = nums[0]!;
    let payoff: number | null = nums.length >= 2 ? nums[nums.length - 1]! : null;

    if (payoff === null) {
      // 태그 필드가 아니더라도 후속 컷의 지문·대사에 해당 복선 키워드가 등장하면 회수로 인정
      for (let idx = planted; idx < doc.cuts.length; idx += 1) {
        const c = doc.cuts[idx]!;
        const textPool = `${c.actionSummary} ${c.compositionBrief} ${c.dialogues.map((d) => d.text).join(" ")}`;
        if (textPool.includes(tag)) {
          payoff = idx + 1;
        }
      }
    }

    const resolved = payoff !== null && payoff > planted;
    foreshadowArcs.push({
      tag,
      plantedCutNumber: planted,
      payoffCutNumber: resolved ? payoff : null,
      spanCuts: resolved && payoff !== null ? payoff - planted : 0,
      resolved,
    });
  }
  const unresolvedForeshadows = foreshadowArcs.filter((a) => !a.resolved);

  // 2) 대사 발화자 또는 지문 등장 에셋이 referencedAssetIds에서 누락된 컷 탐지
  const namedAssets: readonly PlotrConsistencyAsset[] = doc.assets.filter(
    (a) => a.name.trim().length >= 2,
  );
  const missingSpeakerRefs: MissingSpeakerAssetGap[] = [];

  doc.cuts.forEach((cut, idx) => {
    const refSet = new Set(cut.referencedAssetIds);
    const speakers = new Set(cut.dialogues.map((d) => d.speaker.trim()).filter(Boolean));
    for (const asset of namedAssets) {
      if (refSet.has(asset.id)) continue;
      const name = asset.name.trim();
      const mentionedAsSpeaker = speakers.has(name);
      const mentionedInAction =
        asset.category === "prop" && cut.actionSummary.includes(name);
      if (mentionedAsSpeaker || mentionedInAction) {
        missingSpeakerRefs.push({
          cutId: cut.id,
          cutNumber: idx + 1,
          assetId: asset.id,
          assetName: name,
        });
      }
    }
  });

  // 3) 동일 장소·비회상 연속 컷 사이의 급격한 시간대/조명 점프(sunny <-> neon-night) 탐지
  const environmentJumps: EnvironmentContinuityJump[] = [];
  for (let i = 1; i < doc.cuts.length; i += 1) {
    const prev = doc.cuts[i - 1]!;
    const curr = doc.cuts[i]!;
    if (prev.isFlashback || curr.isFlashback) continue;
    const locA = prev.locationName.trim();
    const locB = curr.locationName.trim();
    if (!locA || locA !== locB) continue;

    const moodA =
      prev.lightingMood ??
      inferCutLightingMood(prev, doc.helper.worldSettingNote, doc.helper.mood);
    const moodB =
      curr.lightingMood ??
      inferCutLightingMood(curr, doc.helper.worldSettingNote, doc.helper.mood);

    if (isIncompatibleSameSceneMoodJump(moodA, moodB)) {
      environmentJumps.push({
        cutId: curr.id,
        cutNumber: i + 1,
        previousCutNumber: i,
        locationName: locB,
        fromMood: moodA,
        toMood: moodB,
      });
    }
  }

  const penalty =
    unresolvedForeshadows.length * 16 +
    missingSpeakerRefs.length * 8 +
    environmentJumps.length * 14;
  const resolvedBonus = foreshadowArcs.filter((a) => a.resolved).length * 4;
  const continuityScore = Math.max(25, Math.min(100, 100 - penalty + resolvedBonus));
  const isClean =
    unresolvedForeshadows.length === 0 &&
    missingSpeakerRefs.length === 0 &&
    environmentJumps.length === 0;

  const issueParts: string[] = [];
  if (unresolvedForeshadows.length > 0) issueParts.push(`미회수 복선 ${unresolvedForeshadows.length}건`);
  if (missingSpeakerRefs.length > 0) issueParts.push(`발화·소품 참조 누락 ${missingSpeakerRefs.length}건`);
  if (environmentJumps.length > 0) issueParts.push(`동일 장소 시간대 급변 ${environmentJumps.length}건`);

  const summaryKo = isClean
    ? `서사 연속성 ${continuityScore}점 · 복선 회수 ${foreshadowArcs.length}건 및 인물·장소 시간대 정합 클린`
    : `서사 연속성 ${continuityScore}점 · ${issueParts.join(" · ")}`;

  return {
    foreshadowArcs,
    unresolvedForeshadows,
    missingSpeakerRefs,
    environmentJumps,
    continuityScore,
    isClean,
    summaryKo,
  };
}

/**
 * 발화자·시그니처 소품 에셋 자동 연결, 동일 장소 조명·시간대 연속성 고정,
 * 미회수 복선의 엔딩/클라이맥스 페이오프 회수를 1클릭으로 정합한다.
 */
export function harmonizeEpisodeForeshadowAndContinuity(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: ForeshadowContinuityAuditReport;
  readonly afterReport: ForeshadowContinuityAuditReport;
  readonly fixedCount: number;
} {
  const beforeReport = auditEpisodeForeshadowAndContinuity(doc);
  if (doc.cuts.length === 0 || beforeReport.isClean) {
    return { nextDocument: doc, beforeReport, afterReport: beforeReport, fixedCount: 0 };
  }

  const missingByCut = new Map<string, string[]>();
  for (const gap of beforeReport.missingSpeakerRefs) {
    const list = missingByCut.get(gap.cutId);
    if (list) list.push(gap.assetId);
    else missingByCut.set(gap.cutId, [gap.assetId]);
  }

  const jumpCutSet = new Set(beforeReport.environmentJumps.map((j) => j.cutId));
  const danglingTags = beforeReport.unresolvedForeshadows.map((u) => u.tag);

  let fixedCount = 0;
  const nextCuts: PlotrCutCard[] = doc.cuts.map((cut) => ({ ...cut }));

  for (let i = 0; i < nextCuts.length; i += 1) {
    let current = nextCuts[i]!;
    let changed = false;

    const addIds = missingByCut.get(current.id);
    if (addIds && addIds.length > 0) {
      const merged = Array.from(new Set([...current.referencedAssetIds, ...addIds]));
      current = { ...current, referencedAssetIds: merged };
      changed = true;
    }

    if (i > 0 && jumpCutSet.has(current.id)) {
      const prev = nextCuts[i - 1]!;
      const anchorMood =
        prev.lightingMood ??
        inferCutLightingMood(prev, doc.helper.worldSettingNote, doc.helper.mood);
      current = {
        ...current,
        lightingMood: anchorMood,
        ...(prev.sceneEnvironment ? { sceneEnvironment: prev.sceneEnvironment } : {}),
      };
      changed = true;
    }

    if (changed) {
      nextCuts[i] = current;
      fixedCount += 1;
    }
  }

  // 미회수 복선을 후반 클라이맥스/마지막 컷으로 회수 연결
  if (danglingTags.length > 0 && nextCuts.length >= 2) {
    danglingTags.forEach((tag, tIdx) => {
      const targetIdx = Math.max(1, nextCuts.length - 1 - (tIdx % Math.min(2, nextCuts.length - 1)));
      const targetCut = nextCuts[targetIdx]!;
      const payoffNote = `[복선 회수: ${tag}]`;
      const nextBrief = targetCut.compositionBrief.includes(tag)
        ? targetCut.compositionBrief
        : `${targetCut.compositionBrief} ${payoffNote}`.trim();
      nextCuts[targetIdx] = {
        ...targetCut,
        foreshadowTag: targetCut.foreshadowTag?.trim() ? targetCut.foreshadowTag : tag,
        compositionBrief: nextBrief,
      };
      fixedCount += 1;
    });
  }

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  const afterReport = auditEpisodeForeshadowAndContinuity(nextDocument);
  return {
    nextDocument,
    beforeReport,
    afterReport,
    fixedCount,
  };
}
