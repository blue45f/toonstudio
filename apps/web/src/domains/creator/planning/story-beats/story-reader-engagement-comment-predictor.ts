/**
 * 웹툰 회차 댓글 화력(베댓 논쟁성 · 떡밥 추리 · 리액션 밈 · 엔딩 클리프행어) 예측기 &
 * 연재 하단 부착용 690px 작가의 말·독자 투표 카드(`.postscript.svg`) 컴파일러.
 *
 * - 선할당 `Float64Array` 4축 참여도 특징 벡터로 천 뷰당 예상 댓글 수와 상위 베댓 아키타입을 산출한다.
 * - 대사 원문은 100% 보존한 채 평탄한 마지막 컷을 논쟁·추리 유발 엔딩 클리프행어로 각성시킨다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export interface EpisodeCommentViralityReport {
  readonly debateDilemmaScore: number;
  readonly theoryMysteryScore: number;
  readonly memeReactionScore: number;
  readonly endingCommentHookScore: number;
  readonly viralityScore: number;
  readonly predictedCommentRatePer1kViews: number;
  readonly needsEndingDebateHook: boolean;
  readonly bestCommentArchetypesKo: readonly [string, string, string];
  readonly pollQuestionKo: string;
  readonly pollOptionsKo: readonly [string, string, string];
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export function predictEpisodeCommentVirality(
  doc: PlotrDocumentState,
): EpisodeCommentViralityReport {
  const ordered = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = ordered.length;
  // 선할당 Float64Array [debateAcc, mysteryAcc, reactionAcc, maxSwing]
  const feat = new Float64Array(4);

  const uniqueSpeakers = new Set<string>();
  for (let i = 0; i < n; i += 1) {
    const cut = ordered[i]!;
    let speechInCut = 0;
    let questionOrExclaim = 0;
    for (const d of cut.dialogues) {
      if (d.kind === "speech" && d.speaker.trim()) {
        uniqueSpeakers.add(d.speaker.trim());
        speechInCut += 1;
      }
      if (/[?!？！…]/u.test(d.text)) questionOrExclaim += 1;
    }

    if (speechInCut >= 2 || questionOrExclaim > 0) {
      feat[0] = (feat[0] ?? 0) + 14 + questionOrExclaim * 5;
    }
    if (cut.foreshadowTag?.trim() || cut.isFlashback) {
      feat[1] = (feat[1] ?? 0) + 24;
    }
    if (
      cut.panelType === "eye-closeup" ||
      cut.panelType === "gag-face" ||
      cut.panelType === "sd" ||
      cut.effectLine !== "none"
    ) {
      feat[2] = (feat[2] ?? 0) + 18;
    }
    if (i > 0) {
      const swing = Math.abs(cut.tensionScore - ordered[i - 1]!.tensionScore);
      if (swing > (feat[3] ?? 0)) feat[3] = swing;
    }
  }

  const lastCut = n > 0 ? ordered[n - 1]! : undefined;
  const lastHasQuestionOrEllipsis = lastCut
    ? lastCut.dialogues.some((d) => /[?？…]/u.test(d.text))
    : false;
  const lastHighVisual =
    Boolean(lastCut) &&
    (lastCut!.panelType === "eye-closeup" ||
      lastCut!.effectLine === "focus" ||
      Boolean(lastCut!.foreshadowTag?.trim()));

  const debateDilemmaScore = Math.min(
    100,
    Math.round(((feat[0] ?? 0) / Math.max(1, n)) * 3.1 + uniqueSpeakers.size * 11),
  );
  const theoryMysteryScore = Math.min(
    100,
    Math.round(28 + (feat[1] ?? 0) * 1.35 + (lastCut?.foreshadowTag ? 18 : 0)),
  );
  const memeReactionScore = Math.min(
    100,
    Math.round(22 + ((feat[2] ?? 0) / Math.max(1, n)) * 3.2 + (feat[3] ?? 0) * 0.8),
  );
  const endingCommentHookScore = lastCut
    ? Math.min(
        100,
        Math.round(
          lastCut.tensionScore * 0.68 +
            (lastHighVisual ? 22 : 0) +
            (lastHasQuestionOrEllipsis ? 10 : 0),
        ),
      )
    : 0;

  const viralityScore = Math.min(
    100,
    Math.round(
      debateDilemmaScore * 0.24 +
        theoryMysteryScore * 0.26 +
        memeReactionScore * 0.18 +
        endingCommentHookScore * 0.32,
    ),
  );
  const predictedCommentRatePer1kViews = Number((1.8 + (viralityScore / 100) * 14.6).toFixed(1));
  const needsEndingDebateHook =
    Boolean(lastCut) && (lastCut!.tensionScore < 84 || !lastHighVisual);

  const leadNames = doc.assets
    .filter((a) => a.category === "character")
    .slice(0, 2)
    .map((a) => a.name);
  const leadA = leadNames[0] ?? "주인공";
  const leadB = leadNames[1] ?? "상대역";

  const bestCommentArchetypesKo: readonly [string, string, string] = [
    `[떡밥 추리] 마지막 컷 ${leadA} 시선이랑 앞 장면 단서 연결된 거 눈치챈 사람?`,
    `[입장 논쟁] 솔직히 이번 선택은 ${leadA} 편 vs ${leadB} 편 의견 갈릴 듯`,
    `[절단신공 반응] 여기서 끊으면 다음 주까지 어떻게 기다려요 작가님!`,
  ];

  const pollQuestionKo = `이번 화 엔딩 이후 ${leadA}의 다음 선택, 독자님이라면?`;
  const pollOptionsKo: readonly [string, string, string] = [
    `정면 돌파로 ${leadB}의 진의를 즉시 추궁한다`,
    `단서를 더 모을 때까지 포커페이스로 숨긴다`,
    `제3의 조력자와 손잡고 판을 뒤집는다`,
  ];

  const summaryKo = `댓글 화력 ${viralityScore}점 (예상 ${predictedCommentRatePer1kViews}개/천뷰 · 추리 ${theoryMysteryScore} · 논쟁 ${debateDilemmaScore} · 절단훅 ${endingCommentHookScore})`;

  return {
    debateDilemmaScore,
    theoryMysteryScore,
    memeReactionScore,
    endingCommentHookScore,
    viralityScore,
    predictedCommentRatePer1kViews,
    needsEndingDebateHook,
    bestCommentArchetypesKo,
    pollQuestionKo,
    pollOptionsKo,
    summaryKo,
  };
}

/**
 * 발화 대사 텍스트는 100% 보존하면서 마지막 엔딩 컷에 시선 클로즈업·집중선·떡밥 회수 태그와 여백 긴장을 부여한다.
 */
export function sharpenEndingForCommentDebate(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: EpisodeCommentViralityReport;
  readonly afterReport: EpisodeCommentViralityReport;
} {
  const beforeReport = predictEpisodeCommentVirality(doc);
  if (doc.cuts.length === 0) {
    return { nextDocument: doc, beforeReport, afterReport: beforeReport };
  }

  const ordered = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const lastId = ordered[ordered.length - 1]!.id;
  const firstId = ordered[0]!.id;

  const nextCuts = doc.cuts.map((cut) => {
    if (cut.id === lastId) {
      return {
        ...cut,
        tensionScore: Math.max(90, cut.tensionScore),
        panelType: "eye-closeup" as const,
        effectLine: cut.effectLine === "none" ? ("focus" as const) : cut.effectLine,
        foreshadowTag: cut.foreshadowTag?.trim() || "엔딩-미해결-진실",
        panelHeightWeight: Math.max(1.35, cut.panelHeightWeight ?? 1),
      };
    }
    if (cut.id === firstId && doc.cuts.length >= 2 && !cut.foreshadowTag?.trim()) {
      return {
        ...cut,
        foreshadowTag: "엔딩-미해결-진실",
      };
    }
    return cut;
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  const afterReport = predictEpisodeCommentVirality(nextDocument);
  return {
    nextDocument,
    beforeReport,
    afterReport,
  };
}

export function exportCreatorPostscriptAndPollCardSvg(
  doc: PlotrDocumentState,
  report = predictEpisodeCommentVirality(doc),
): string {
  const width = 690;
  const height = 316;

  const optionCards = report.pollOptionsKo
    .map((opt, idx) => {
      const y = 152 + idx * 42;
      return `<g>
  <rect x="32" y="${y}" width="626" height="34" rx="9" fill="oklch(0.22 0.025 255)" stroke="oklch(0.42 0.08 250)" stroke-width="1.2" />
  <circle cx="52" cy="${y + 17}" r="9" fill="oklch(0.64 0.18 250)" />
  <text x="52" y="${y + 21}" text-anchor="middle" font-size="10.5" font-weight="800" fill="oklch(0.98 0.01 255)">${idx + 1}</text>
  <text x="72" y="${y + 21}" font-size="12" font-weight="600" fill="oklch(0.93 0.01 255)">${escapeXml(opt)}</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-creator-postscript-poll-svg">`,
    `  <rect width="${width}" height="${height}" rx="18" fill="oklch(0.16 0.02 255)" />`,
    `  <rect x="16" y="16" width="658" height="284" rx="14" fill="oklch(0.19 0.02 255)" stroke="oklch(0.34 0.04 255)" stroke-width="1.2" />`,
    `  <text x="32" y="46" font-size="15" font-weight="800" fill="oklch(0.96 0.01 255)">작가의 말 · ${escapeXml(doc.title || "이번 화")} 독자 참여 투표</text>`,
    `  <text x="32" y="68" font-size="11.5" fill="oklch(0.76 0.03 255)">오늘 회차도 함께해 주셔서 고마워요! 댓글로 여러분의 추리를 남겨 주세요.</text>`,
    `  <rect x="32" y="84" width="626" height="52" rx="10" fill="oklch(0.24 0.04 250)" />`,
    `  <text x="48" y="106" font-size="11" font-weight="700" fill="oklch(0.78 0.12 245)">이번 주 베댓 논쟁 투표 · 예상 화력 ${report.viralityScore}점 (${report.predictedCommentRatePer1kViews}개/천뷰)</text>`,
    `  <text x="48" y="126" font-size="13" font-weight="800" fill="oklch(0.97 0.01 255)">Q. ${escapeXml(report.pollQuestionKo)}</text>`,
    optionCards,
    `</svg>`,
  ].join("\n");
}
