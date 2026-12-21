/**
 * 체호프의 총(Chekhov's Gun) 복선·떡밥 식재 및 회수 감사 장부(Foreshadowing & Payoff Ledger) 엔진.
 *
 * - 컷별 명시적 `foreshadowTag`, 단발 등장 후 방치된 핵심 소품(`prop`), 전반부 미해결 의문형 대사(`?`)를
 *   체호프 식재 단서(Setup Thread)로 추출한다.
 * - 선할당 `Float64Array` 이분 친화도 행렬(`setupCount × cutCount`)로 어휘·소재·감정 공명도를 계산해
 *   최적 회수(`resolved-optimal`, Δcut >= 2), 성급한 즉시 소모(`rushed-instant`, Δcut === 1),
 *   열린 엔딩 후크(`cliffhanger-open`), 방치된 미회수 떡밥(`orphan-unpaid`)으로 분류한다.
 * - 대사 원문은 100% 보존한 채 클라이맥스·엔딩 컷에 시각 소품 콜백과 복선 회수 태그를 직조하고
 *   편집부 연재 검수용 마크다운 장부(`.md`)를 출고한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type ChekhovThreadStatus =
  | "resolved-optimal"
  | "rushed-instant"
  | "cliffhanger-open"
  | "orphan-unpaid";

export interface ChekhovForeshadowThread {
  readonly threadId: string;
  readonly labelKo: string;
  readonly sourceKind: "explicit-tag" | "signature-prop" | "mystery-question";
  readonly plantedCutNumber: number;
  readonly plantedCutId: string;
  readonly payoffCutNumber: number | null;
  readonly payoffLagCuts: number;
  readonly affinityScore: number;
  readonly referencedAssetId: string | null;
  readonly status: ChekhovThreadStatus;
}

export interface ChekhovForeshadowLedgerReport {
  readonly threads: readonly ChekhovForeshadowThread[];
  readonly resolvedOptimalCount: number;
  readonly rushedInstantCount: number;
  readonly cliffhangerOpenCount: number;
  readonly orphanUnpaidCount: number;
  readonly closureScore: number;
  readonly summaryKo: string;
}

interface RawSetupSeed {
  readonly labelKo: string;
  readonly sourceKind: "explicit-tag" | "signature-prop" | "mystery-question";
  readonly plantedIdx: number;
  readonly assetId: string | null;
  readonly tokens: readonly string[];
}

function extractContentTokens(text: string): readonly string[] {
  const matches = text.match(/[가-힣A-Za-z0-9]{2,}/gu);
  if (!matches) return [];
  const unique = new Set<string>();
  for (const raw of matches) {
    const stem = raw.replace(/(은|는|이|가|을|를|의|에|에서|으로|로|과|와|도|만|까지|부터)$/u, "");
    if (stem.length >= 2) unique.add(stem);
  }
  return [...unique];
}

function buildCutTokenCache(cut: PlotrCutCard): ReadonlySet<string> {
  const chunks = [
    cut.actionSummary,
    cut.foreshadowTag ?? "",
    cut.scenePrompt ?? "",
    cut.emotionBeat,
    ...cut.dialogues.map((d) => d.text),
  ].join(" ");
  return new Set(extractContentTokens(chunks));
}

function collectSetupSeeds(doc: PlotrDocumentState): readonly RawSetupSeed[] {
  const seeds: RawSetupSeed[] = [];
  const seenKey = new Set<string>();
  const propAssets = new Map(
    doc.assets.filter((a) => a.category === "prop").map((a) => [a.id, a]),
  );
  const propFirstSeen = new Set<string>();

  const earlyCutoff = Math.max(1, Math.floor(doc.cuts.length * 0.75));

  for (let idx = 0; idx < doc.cuts.length; idx += 1) {
    const cut = doc.cuts[idx]!;
    const rawTag = cut.foreshadowTag?.trim();
    if (rawTag) {
      const normalized = rawTag.replace(/^\[?(복선|회수|떡밥)\s*[:·-]?\s*/u, "").replace(/\]$/u, "").trim();
      const key = `tag:${normalized}`;
      if (normalized && !seenKey.has(key) && !/^회수/u.test(rawTag)) {
        seenKey.add(key);
        seeds.push({
          labelKo: normalized,
          sourceKind: "explicit-tag",
          plantedIdx: idx,
          assetId: cut.referencedAssetIds.find((id) => propAssets.has(id)) ?? null,
          tokens: extractContentTokens(normalized),
        });
      }
    }

    for (const refId of cut.referencedAssetIds) {
      const prop = propAssets.get(refId);
      if (prop && !propFirstSeen.has(refId)) {
        propFirstSeen.add(refId);
        const key = `prop:${prop.id}`;
        if (!seenKey.has(key)) {
          seenKey.add(key);
          seeds.push({
            labelKo: prop.name,
            sourceKind: "signature-prop",
            plantedIdx: idx,
            assetId: prop.id,
            tokens: extractContentTokens(`${prop.name} ${prop.visualNote}`),
          });
        }
      }
    }

    if (idx < earlyCutoff) {
      const mysteryDlg = cut.dialogues.find(
        (d) => (d.text.includes("?") || /왜|누가|무슨|설마|비밀|정체|진실/u.test(d.text)) && d.text.trim().length >= 6,
      );
      if (mysteryDlg) {
        const tokens = extractContentTokens(mysteryDlg.text);
        if (tokens.length > 0) {
          const headline = tokens.slice(0, 3).join(" · ");
          const key = `q:${headline}`;
          if (!seenKey.has(key)) {
            seenKey.add(key);
            seeds.push({
              labelKo: `${mysteryDlg.speaker || "화자"} 의문 (${headline})`,
              sourceKind: "mystery-question",
              plantedIdx: idx,
              assetId: null,
              tokens,
            });
          }
        }
      }
    }
  }

  return seeds;
}

/**
 * 회차 원고 내 복선·소품·의문 스레드의 식재-회수 친화도를 선할당 `Float64Array`로 감사한다.
 */
export function auditChekhovForeshadowingLedger(
  doc: PlotrDocumentState,
): ChekhovForeshadowLedgerReport {
  const cutCount = doc.cuts.length;
  if (cutCount === 0) {
    return {
      threads: [],
      resolvedOptimalCount: 0,
      rushedInstantCount: 0,
      cliffhangerOpenCount: 0,
      orphanUnpaidCount: 0,
      closureScore: 100,
      summaryKo: "컷이 없어 복선 회수 장부를 진단하지 않았어요.",
    };
  }

  const seeds = collectSetupSeeds(doc);
  if (seeds.length === 0) {
    return {
      threads: [],
      resolvedOptimalCount: 0,
      rushedInstantCount: 0,
      cliffhangerOpenCount: 0,
      orphanUnpaidCount: 0,
      closureScore: 92,
      summaryKo: "식재된 미회수 복선 결함 0건 · 단일 회차 완결 흐름",
    };
  }

  const cutTokens = doc.cuts.map((c) => buildCutTokenCache(c));
  const affinityMatrix = new Float64Array(seeds.length * cutCount);

  for (let s = 0; s < seeds.length; s += 1) {
    const seed = seeds[s]!;
    const rowOffset = s * cutCount;
    for (let c = seed.plantedIdx + 1; c < cutCount; c += 1) {
      const targetCut = doc.cuts[c]!;
      const bag = cutTokens[c]!;
      let score = 0;

      if (seed.assetId && targetCut.referencedAssetIds.includes(seed.assetId)) {
        score += 0.58;
      }
      if (targetCut.foreshadowTag && targetCut.foreshadowTag.includes(seed.labelKo)) {
        score += 0.65;
      }
      if (seed.tokens.length > 0) {
        let hit = 0;
        for (let t = 0; t < seed.tokens.length; t += 1) {
          if (bag.has(seed.tokens[t]!)) hit += 1;
        }
        score += (hit / seed.tokens.length) * 0.55;
      }
      if (targetCut.tensionScore >= 76 && c >= cutCount - 2 && score >= 0.22) {
        score += 0.14;
      }
      affinityMatrix[rowOffset + c] = Math.min(1, score);
    }
  }

  const threads: ChekhovForeshadowThread[] = [];
  let resolvedOptimalCount = 0;
  let rushedInstantCount = 0;
  let cliffhangerOpenCount = 0;
  let orphanUnpaidCount = 0;

  for (let s = 0; s < seeds.length; s += 1) {
    const seed = seeds[s]!;
    const rowOffset = s * cutCount;
    let bestCutIdx = -1;
    let bestScore = 0;

    for (let c = seed.plantedIdx + 1; c < cutCount; c += 1) {
      const val = affinityMatrix[rowOffset + c] ?? 0;
      if (val >= 0.36 && val >= bestScore) {
        bestScore = val;
        bestCutIdx = c;
      }
    }

    let status: ChekhovThreadStatus;
    let payoffCutNumber: number | null = null;
    let payoffLagCuts = 0;

    if (bestCutIdx >= 0) {
      payoffCutNumber = bestCutIdx + 1;
      payoffLagCuts = bestCutIdx - seed.plantedIdx;
      if (payoffLagCuts >= 2 || cutCount <= 2) {
        status = "resolved-optimal";
        resolvedOptimalCount += 1;
      } else {
        status = "rushed-instant";
        rushedInstantCount += 1;
      }
    } else if (seed.plantedIdx >= cutCount - 1) {
      status = "cliffhanger-open";
      cliffhangerOpenCount += 1;
    } else {
      status = "orphan-unpaid";
      orphanUnpaidCount += 1;
    }

    threads.push({
      threadId: `chekhov-${s + 1}`,
      labelKo: seed.labelKo,
      sourceKind: seed.sourceKind,
      plantedCutNumber: seed.plantedIdx + 1,
      plantedCutId: doc.cuts[seed.plantedIdx]!.id,
      payoffCutNumber,
      payoffLagCuts,
      affinityScore: Number(bestScore.toFixed(2)),
      referencedAssetId: seed.assetId,
      status,
    });
  }

  const rawScore =
    100 -
    orphanUnpaidCount * 22 -
    rushedInstantCount * 9 +
    Math.min(10, resolvedOptimalCount * 4);
  const closureScore = Math.max(15, Math.min(100, Math.round(rawScore)));

  const summaryKo =
    orphanUnpaidCount > 0
      ? `미회수 방치 떡밥 ${orphanUnpaidCount}건 · 최적 회수 ${resolvedOptimalCount}건 · 회수율 ${closureScore}점`
      : `복선 회수 완결 ${closureScore}점 (최적 회수 ${resolvedOptimalCount}건 · 차회 후크 ${cliffhangerOpenCount}건)`;

  return {
    threads,
    resolvedOptimalCount,
    rushedInstantCount,
    cliffhangerOpenCount,
    orphanUnpaidCount,
    closureScore,
    summaryKo,
  };
}

export interface WovenChekhovPayoffResult {
  readonly nextDocument: PlotrDocumentState;
  readonly wovenThreadCount: number;
  readonly beforeReport: ChekhovForeshadowLedgerReport;
  readonly afterReport: ChekhovForeshadowLedgerReport;
}

/**
 * 대사 원문을 단 한 글자도 훼손하지 않고, 전반부에 방치된 미회수 복선(`orphan-unpaid`)을
 * 클라이맥스·엔딩 컷의 시각 연출 지문(`actionSummary`)·소재 참조(`referencedAssetIds`)·`foreshadowTag`로 회수 연결한다.
 */
export function weaveChekhovPayoffCallbacks(
  doc: PlotrDocumentState,
): WovenChekhovPayoffResult {
  const beforeReport = auditChekhovForeshadowingLedger(doc);
  const orphans = beforeReport.threads.filter((t) => t.status === "orphan-unpaid");
  if (orphans.length === 0 || doc.cuts.length < 2) {
    return {
      nextDocument: doc,
      wovenThreadCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const nextCuts = [...doc.cuts];
  let wovenThreadCount = 0;

  for (let i = 0; i < orphans.length; i += 1) {
    const orphan = orphans[i]!;
    // 식재 컷으로부터 최소 2컷 뒤(불가 시 마지막 컷)인 클라이맥스/엔딩 컷 선택
    const minTargetIdx = Math.min(nextCuts.length - 1, orphan.plantedCutNumber - 1 + 2);
    let targetIdx = nextCuts.length - 1;
    let bestTension = -1;
    for (let c = minTargetIdx; c < nextCuts.length; c += 1) {
      if (nextCuts[c]!.tensionScore >= bestTension) {
        bestTension = nextCuts[c]!.tensionScore;
        targetIdx = c;
      }
    }

    const target = nextCuts[targetIdx]!;
    const nextAssetIds =
      orphan.referencedAssetId && !target.referencedAssetIds.includes(orphan.referencedAssetId)
        ? [...target.referencedAssetIds, orphan.referencedAssetId]
        : target.referencedAssetIds;
    const tagPiece = `회수:${orphan.labelKo}`;
    const nextTag = target.foreshadowTag?.trim()
      ? target.foreshadowTag.includes(orphan.labelKo)
        ? target.foreshadowTag
        : `${target.foreshadowTag} · ${tagPiece}`
      : tagPiece;
    const callbackCue = `[복선 회수 클로즈업: ${orphan.labelKo}]`;
    const nextAction = target.actionSummary.includes(orphan.labelKo)
      ? target.actionSummary
      : `${target.actionSummary.trim()} ${callbackCue}`.trim();

    nextCuts[targetIdx] = {
      ...target,
      referencedAssetIds: nextAssetIds,
      foreshadowTag: nextTag,
      actionSummary: nextAction,
    };
    wovenThreadCount += 1;
  }

  const nextDocument: PlotrDocumentState = {
    ...doc,
    cuts: nextCuts,
  };

  return {
    nextDocument,
    wovenThreadCount,
    beforeReport,
    afterReport: auditChekhovForeshadowingLedger(nextDocument),
  };
}

const STATUS_LABEL_KO: Readonly<Record<ChekhovThreadStatus, string>> = Object.freeze({
  "resolved-optimal": "최적 회수 완료",
  "rushed-instant": "즉시 소모(간격 짧음)",
  "cliffhanger-open": "차회 클리프행어 후크",
  "orphan-unpaid": "미회수 방치 주의",
});

/**
 * 체호프 복선·소품 식재 및 회수 감사 장부를 편집부 공유용 마크다운(`.md`)으로 직렬화한다.
 */
export function exportChekhovForeshadowLedgerMarkdown(
  episodeTitle: string,
  report: ChekhovForeshadowLedgerReport,
): string {
  const safeTitle = episodeTitle.trim() || "무제 회차";
  const lines: string[] = [
    `# ${safeTitle} · 체호프 복선·떡밥 식재 및 회수 감사 장부`,
    "",
    `- 서사 회수 완결도: **${report.closureScore}점** (${report.summaryKo})`,
    `- 최적 회수: ${report.resolvedOptimalCount}건 / 차회 후크: ${report.cliffhangerOpenCount}건 / 미회수 방치: ${report.orphanUnpaidCount}건`,
    "",
    "| ID | 복선·단서 항목 | 유형 | 식재 컷 | 회수 컷 | 지연 간격 | 공명도 | 판정 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const th of report.threads) {
    const kindKo =
      th.sourceKind === "explicit-tag"
        ? "복선 태그"
        : th.sourceKind === "signature-prop"
          ? "핵심 소품"
          : "미해결 의문";
    const safeLabel = th.labelKo.replace(/\|/gu, "/");
    lines.push(
      `| ${th.threadId} | ${safeLabel} | ${kindKo} | #${th.plantedCutNumber}컷 | ${th.payoffCutNumber ? `#${th.payoffCutNumber}컷` : "-"} | ${th.payoffLagCuts > 0 ? `+${th.payoffLagCuts}컷` : "-"} | ${th.affinityScore.toFixed(2)} | ${STATUS_LABEL_KO[th.status]} |`,
    );
  }

  return lines.join("\n");
}
