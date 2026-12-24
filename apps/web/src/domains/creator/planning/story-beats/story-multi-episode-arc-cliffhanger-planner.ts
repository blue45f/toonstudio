/**
 * 연재 웹툰 4화 미니 아크(유료 미리보기 4화 묶음) 클리프행어 계단식 고조 플래너 &
 * 코인 재결제 견인력(Paid-Preview Repurchase Momentum) 솔버(`.season.json`).
 *
 * - 상업 웹툰 플랫폼의 유료 미리보기 표준 단위(4화 미니 아크)에서
 *   1화(사건 점화) → 2화(일차 반전) → 3화(위기 심화) → 4화(미니 아크 폭발 & 차기 아크 떡밥)의
 *   톱니파 텐션 에스컬레이션($H_1 < H_2 < H_3 < H_4$)을 선할당 `Float64Array`(16 매크로 비트)로 설계한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface MiniArcEpisodeSlot {
  readonly episodeOffset: 1 | 2 | 3 | 4;
  readonly roleLabelKo: string;
  readonly quarterTensions: readonly [number, number, number, number];
  readonly endingCliffhangerTension: number;
  readonly paywallHookGoalKo: string;
  readonly predictedCoinUnlockPct: number;
}

export interface FourEpisodeMiniArcReport {
  readonly episodes: readonly [
    MiniArcEpisodeSlot,
    MiniArcEpisodeSlot,
    MiniArcEpisodeSlot,
    MiniArcEpisodeSlot,
  ];
  readonly currentEndingHookScore: number;
  readonly escalationMonotonic: boolean;
  readonly repurchaseMomentumScore: number;
  readonly needsPaywallHookBoost: boolean;
  readonly summaryKo: string;
}

const EPISODE_ROLES_KO: readonly [string, string, string, string] = [
  "1화 · 세계관 균열 & 계약/사건 점화",
  "2화 · 첫 역공 & 규칙의 이면 노출",
  "3화 · 동맹 균열 & 퇴로 차단 위기",
  "4화 · 미니 아크 클라이맥스 & 대형 반전 후크",
];

/**
 * 현재 문서의 로그라인·분위기·마지막 컷 엔딩 후크를 기준선으로 4화 유료 미리보기 묶음의
 * 톱니파 텐션 곡선과 코인 결제 전환 탄력을 선할당 `Float64Array`로 산출한다.
 */
export function planFourEpisodePaidPreviewArc(
  doc: PlotrDocumentState,
): FourEpisodeMiniArcReport {
  const leadName =
    doc.assets.find((a) => a.category === "character")?.name ?? "주인공";
  const rivalName =
    doc.assets.filter((a) => a.category === "character")[1]?.name ?? "대적자";
  const keyProp =
    doc.assets.find((a) => a.category === "prop")?.name ??
    (doc.helper.trendTags[0] ? `${doc.helper.trendTags[0]} 단서` : "핵심 단서");

  const lastCut = doc.cuts[doc.cuts.length - 1];
  const hasStrongLastHook = Boolean(
    lastCut &&
      lastCut.tensionScore >= 82 &&
      (lastCut.panelType === "eye-closeup" ||
        Boolean(lastCut.foreshadowTag?.trim()) ||
        lastCut.dialogues.some((d) => /[?!…]/u.test(d.text))),
  );
  const baseHook = lastCut ? lastCut.tensionScore : 62;
  const currentEndingHookScore = Math.min(
    100,
    Math.round(baseHook * 0.82 + (hasStrongLastHook ? 18 : 0)),
  );

  // 4개 에피소드 × 4분기 = 16개 매크로 비트 텐션 선할당
  const grid = new Float64Array(16);
  const baseHooks = [
    Math.max(68, Math.min(84, currentEndingHookScore)),
    86,
    91,
    96,
  ];

  for (let ep = 0; ep < 4; ep += 1) {
    const endH = Math.max(
      ep > 0 ? grid[(ep - 1) * 4 + 3]! + 3 : 68,
      Math.min(99, baseHooks[ep]!),
    );
    const offset = ep * 4;
    // 직전 화 클리프행어 직후 짧은 숨고르기(Q1) → 재상승(Q2) → 위기 압축(Q3) → 엔딩 절단신공(Q4)
    grid[offset] = Math.round(52 + ep * 4);
    grid[offset + 1] = Math.round(62 + ep * 4.5);
    grid[offset + 2] = Math.round(74 + ep * 4.5);
    grid[offset + 3] = Math.round(endH);
  }

  const hookGoals: readonly [string, string, string, string] = [
    `${leadName}의 선택으로 기존 질서가 깨지며 ${rivalName}의 시선이 꽂히는 절단 엔딩`,
    `${keyProp}의 숨겨진 대가가 드러나며 독자의 첫 유료 코인 결제를 유도하는 반전`,
    resolveJosa(`믿었던 안전지대가 무너지고 ${leadName}이(가) 외통수에 몰리는 고압박 서스펜스`),
    `1차 승리와 동시에 더 거대한 흑막의 진실이 열리는 5화 연쇄 결제 트리거`,
  ];

  const slots: MiniArcEpisodeSlot[] = [];
  for (let ep = 0; ep < 4; ep += 1) {
    const o = ep * 4;
    const endT = grid[o + 3]!;
    const coinPct = Number(
      Math.min(94, 42 + (endT - 60) * 1.15 - ep * 2.4).toFixed(1),
    );
    slots.push({
      episodeOffset: (ep + 1) as 1 | 2 | 3 | 4,
      roleLabelKo: EPISODE_ROLES_KO[ep]!,
      quarterTensions: [grid[o]!, grid[o + 1]!, grid[o + 2]!, endT],
      endingCliffhangerTension: endT,
      paywallHookGoalKo: hookGoals[ep]!,
      predictedCoinUnlockPct: coinPct,
    });
  }

  const episodes = slots as unknown as readonly [
    MiniArcEpisodeSlot,
    MiniArcEpisodeSlot,
    MiniArcEpisodeSlot,
    MiniArcEpisodeSlot,
  ];
  const escalationMonotonic =
    episodes[0].endingCliffhangerTension < episodes[1].endingCliffhangerTension &&
    episodes[1].endingCliffhangerTension < episodes[2].endingCliffhangerTension &&
    episodes[2].endingCliffhangerTension < episodes[3].endingCliffhangerTension;

  const needsPaywallHookBoost =
    !hasStrongLastHook || doc.helper.scope !== "series-ep1";
  const repurchaseMomentumScore = Math.max(
    25,
    Math.min(
      100,
      Math.round(
        currentEndingHookScore * 0.65 +
          (escalationMonotonic ? 20 : 8) +
          (doc.helper.scope === "series-ep1" ? 15 : 4),
      ),
    ),
  );

  const summaryKo = needsPaywallHookBoost
    ? `4화 미리보기 재결제 탄력 ${repurchaseMomentumScore}점 · 현재 화 엔딩 절단신공 보강 권장`
    : `4화 미리보기 계단식 고조(${episodes[0].endingCliffhangerTension}→${episodes[3].endingCliffhangerTension}점) · 탄력 ${repurchaseMomentumScore}점`;

  return {
    episodes,
    currentEndingHookScore,
    escalationMonotonic,
    repurchaseMomentumScore,
    needsPaywallHookBoost,
    summaryKo,
  };
}

export interface AlignedPaywallHookResult {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: FourEpisodeMiniArcReport;
  readonly afterReport: FourEpisodeMiniArcReport;
}

/**
 * 기존 대사 원문은 100% 보존하면서 작품 범위를 연재 모드(`series-ep1`)로 정렬하고,
 * 마지막 컷의 클리프행어 텐션·아이 클로즈업 구도·차회 예고 복선 태그를 유료 미리보기 절단 기준에 맞춘다.
 */
export function alignHelperToSerialPaywallHooks(
  doc: PlotrDocumentState,
): AlignedPaywallHookResult {
  const beforeReport = planFourEpisodePaidPreviewArc(doc);
  const nextHelper = {
    ...doc.helper,
    scope: "series-ep1" as const,
    worldSettingNote: doc.helper.worldSettingNote.includes("[4화 미니 아크")
      ? doc.helper.worldSettingNote
      : `${doc.helper.worldSettingNote.trim()} [4화 미니 아크 절단 설계 적용]`.trim(),
  };

  let nextCuts = doc.cuts;
  if (doc.cuts.length > 0) {
    const lastIdx = doc.cuts.length - 1;
    const last = doc.cuts[lastIdx]!;
    const boostedLast = {
      ...last,
      tensionScore: Math.max(88, last.tensionScore),
      panelType: "eye-closeup" as const,
      framingPreset: "closeup" as const,
      foreshadowTag: last.foreshadowTag?.trim()
        ? last.foreshadowTag
        : "차회 유료 미리보기 절단 후크",
    };
    nextCuts = doc.cuts.map((c, idx) => (idx === lastIdx ? boostedLast : c));
  }

  const nextDocument: PlotrDocumentState = {
    ...doc,
    helper: nextHelper,
    cuts: nextCuts,
  };

  return {
    nextDocument,
    beforeReport,
    afterReport: planFourEpisodePaidPreviewArc(nextDocument),
  };
}

/**
 * 4화 유료 미리보기 미니 아크 로드맵을 플랫폼 런칭 기획용 `.season.json`으로 직렬화한다.
 */
export function exportFourEpisodeMiniArcBlueprintJson(
  doc: PlotrDocumentState,
): string {
  const report = planFourEpisodePaidPreviewArc(doc);
  return JSON.stringify(
    {
      schemaVersion: 1,
      standard: "ToonStudio-4Episode-PaidPreview-Arc",
      projectId: doc.projectId,
      title: doc.title.trim() || "연재 기획안",
      genre: doc.helper.genre,
      logline: doc.helper.logline,
      repurchaseMomentumScore: report.repurchaseMomentumScore,
      escalationMonotonic: report.escalationMonotonic,
      episodes: report.episodes,
    },
    null,
    2,
  );
}
