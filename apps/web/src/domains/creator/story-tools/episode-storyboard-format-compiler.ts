/**
 * 원고·웹소설·시놉시스 → 웹툰 컷 콘티 컴파일러.
 *
 * - 5종 연출 포맷 전환(세로 웹툰 / 사선 만화 RTL / 4컷 / 16:9 시네마틱 / 클래식 그리드)
 * - 캐릭터 외형·의상 고정 시트(포즈·배경 비복사, 얼굴 붕괴 방지)
 * - 크레딧 보호 게이트(수동 검수 후 생성 / 대체 모델 자동 폴백)
 * - 단일 컷 리롤 vs. 전체 페이지 리롤 및 장르별 독자 완독·클리프행어 예측 시그널
 */

export type ManuscriptInputKind = "novel-prose" | "synopsis" | "dialogue-script";

export type EpisodeReadingFormatId =
  | "vertical-webtoon"
  | "rtl-slanted-manga"
  | "four-cut-strip"
  | "cinematic-wide"
  | "classic-page-grid";

export type WebtoonGenreTrendId =
  | "regression-fantasy"
  | "romance-fantasy"
  | "modern-action"
  | "campus-slice"
  | "mystery-thriller";

export interface CharacterIdentityAnchor {
  readonly id: string;
  readonly name: string;
  readonly appearanceLock: string;
  readonly outfitLock: string;
  readonly copyScope: "face-and-outfit-only";
}

export interface LocationIdentityAnchor {
  readonly id: string;
  readonly name: string;
  readonly atmosphereLock: string;
}

export interface CreditSafeGenerationPolicy {
  readonly autoGenerateImages: boolean;
  readonly enableFallbackModel: boolean;
  readonly primaryModelLabel: string;
  readonly fallbackModelLabel: string;
}

export interface CompiledEpisodePanel {
  readonly isBlank: boolean;
  readonly panelNumber: number;
  readonly beatRoleKo: string;
  readonly shotCode: "EWS" | "WS" | "MS" | "MCU" | "CU" | "LOW" | "HIGH";
  readonly readingOrder: number;
  readonly slantAngleDeg: number;
  readonly gutterAfterPx: number;
  readonly sceneActionKo: string;
  readonly dialogueLineKo: string;
  readonly balloonCharCount: number;
  readonly balloonWithinMobileLimit: boolean;
  readonly matchedCharacters: readonly string[];
  readonly matchedLocation: string | null;
  readonly visualPromptKo: string;
  readonly variationSeed: number;
  readonly rerollRevision: number;
}

export interface EpisodeRetentionForecast {
  readonly predictedCompletionScore: number;
  readonly cliffhangerPullScore: number;
  readonly mobileBalloonPassRatePct: number;
  readonly pacingVerdictKo: string;
  readonly estimatedCreditsSavedByManualGate: number;
}

export interface CompiledEpisodeStoryboardPlan {
  readonly inputKind: ManuscriptInputKind;
  readonly formatId: EpisodeReadingFormatId;
  readonly formatLabelKo: string;
  readonly readingDirection: "LTR-VERTICAL" | "RTL" | "LTR";
  readonly genreId: WebtoonGenreTrendId;
  readonly policy: CreditSafeGenerationPolicy;
  readonly panels: readonly CompiledEpisodePanel[];
  readonly forecast: EpisodeRetentionForecast;
  readonly compiledMarkdown: string;
}

export const EPISODE_READING_FORMATS: readonly {
  readonly id: EpisodeReadingFormatId;
  readonly labelKo: string;
  readonly readingDirection: "LTR-VERTICAL" | "RTL" | "LTR";
  readonly defaultGutterPx: number;
  readonly defaultSlantDeg: number;
}[] = Object.freeze([
  {
    id: "vertical-webtoon",
    labelKo: "세로 스크롤 웹툰 (모바일 800px 기준)",
    readingDirection: "LTR-VERTICAL",
    defaultGutterPx: 140,
    defaultSlantDeg: 0,
  },
  {
    id: "rtl-slanted-manga",
    labelKo: "일본식 사선 분할 만화 (우→좌 읽기)",
    readingDirection: "RTL",
    defaultGutterPx: 24,
    defaultSlantDeg: 11,
  },
  {
    id: "four-cut-strip",
    labelKo: "기·승·전·결 4컷 만화",
    readingDirection: "LTR-VERTICAL",
    defaultGutterPx: 48,
    defaultSlantDeg: 0,
  },
  {
    id: "cinematic-wide",
    labelKo: "16:9 시네마틱 무빙·드라마 콘티",
    readingDirection: "LTR",
    defaultGutterPx: 36,
    defaultSlantDeg: 0,
  },
  {
    id: "classic-page-grid",
    labelKo: "출판용 클래식 그리드 페이지",
    readingDirection: "LTR",
    defaultGutterPx: 28,
    defaultSlantDeg: 0,
  },
]);

export const WEBTOON_GENRE_TREND_TAGS: readonly {
  readonly id: WebtoonGenreTrendId;
  readonly labelKo: string;
  readonly trendKeywordsKo: readonly string[];
  readonly lightingHintKo: string;
}[] = Object.freeze([
  {
    id: "regression-fantasy",
    labelKo: "회귀·헌터 판타지",
    trendKeywordsKo: ["상태창 각성", "기억 역행", "큰 전력 차", "보스룸 대치"],
    lightingHintKo: "푸른 마력 림라이트와 고대비 역광",
  },
  {
    id: "romance-fantasy",
    labelKo: "로맨스 판타지",
    trendKeywordsKo: ["계약 결혼", "황실 연회장", "시선 교차", "감정 반전"],
    lightingHintKo: "따뜻한 샹들리에 확산광과 보케",
  },
  {
    id: "modern-action",
    labelKo: "현대 액션·느와르",
    trendKeywordsKo: ["빗속 추격", "일격 타격", "골목 대치", "동맹 균열"],
    lightingHintKo: "젖은 노면 반사광과 로우앵글 그림자",
  },
  {
    id: "campus-slice",
    labelKo: "학원·청춘 일상",
    trendKeywordsKo: ["옥상 노을", "엇갈린 오해", "소소한 유머", "고백 직전"],
    lightingHintKo: "오후 교실 창가 자연광",
  },
  {
    id: "mystery-thriller",
    labelKo: "미스터리·스릴러",
    trendKeywordsKo: ["봉인된 단서", "신뢰 붕괴", "밀실 정적", "마지막 목격자"],
    lightingHintKo: "제한된 스포트라이트와 차가운 암부",
  },
]);

const SHOT_CYCLE: readonly CompiledEpisodePanel["shotCode"][] = [
  "EWS",
  "MS",
  "MCU",
  "LOW",
  "CU",
  "HIGH",
  "WS",
  "CU",
];

const FOUR_CUT_ROLES = ["기 (상황 제시)", "승 (긴장 고조)", "전 (결정적 전환)", "결 (여운·클리프행어)"] as const;

function deterministicHash(seedText: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seedText.length; i += 1) {
    hash = Math.imul(hash ^ seedText.charCodeAt(i), 0x01000193) >>> 0;
  }
  return (hash % 900_000) + 100_000;
}

function nonSpaceLength(text: string): number {
  return Array.from(text.replace(/\s+/gu, "")).length;
}

const SPEAKER_LINE = /^([가-힣A-Za-z0-9_]{1,16})\s*[:：]\s*(.+)$/u;

function splitManuscriptIntoRawBeats(manuscript: string, targetPanelCount: number): readonly string[] {
  const cleaned = manuscript
    .split(/\r?\n+/u)
    .map((line) => line.trim())
    .filter(Boolean);

  const sentences =
    cleaned.length >= 2 || SPEAKER_LINE.test(cleaned[0] ?? "")
      ? cleaned
      : manuscript
          .split(/(?<=[.!?。？！])\s+/u)
          .map((item) => item.trim())
          .filter(Boolean);

  if (sentences.length <= targetPanelCount) {
    return sentences;
  }

  const grouped: string[] = [];
  const chunkSize = sentences.length / targetPanelCount;
  for (let idx = 0; idx < targetPanelCount; idx += 1) {
    const start = Math.floor(idx * chunkSize);
    const end =
      idx === targetPanelCount - 1
        ? sentences.length
        : Math.max(start + 1, Math.floor((idx + 1) * chunkSize));
    // 한 컷에 들어가는 여러 화자의 줄 경계를 유지한다.
    const group = sentences.slice(start, end);
    grouped.push(group.join(group.some((line) => SPEAKER_LINE.test(line)) ? "\n" : " "));
  }
  return grouped;
}

function extractDialogueAndAction(rawBeat: string): {
  readonly actionKo: string;
  readonly dialogueKo: string;
} {
  const speakerMatch = SPEAKER_LINE.exec(rawBeat);
  if (speakerMatch) {
    const speaker = speakerMatch[1]!.trim();
    return {
      actionKo: `${speaker}의 표정과 시선이 강조되는 장면`,
      dialogueKo: rawBeat,
    };
  }

  const quoteMatch = /["“「]([^"”」]{1,120})["”」]/u.exec(rawBeat);
  if (quoteMatch) {
    const dialogueKo = quoteMatch[1]!.trim();
    const stripped = rawBeat.replace(quoteMatch[0], "").trim();
    return {
      actionKo: stripped || "인물의 감정 변화가 드러나는 컷",
      dialogueKo,
    };
  }

  const compact = Array.from(rawBeat).slice(0, 42).join("");
  return {
    actionKo: rawBeat,
    dialogueKo: compact,
  };
}

function beatRoleForIndex(index: number, total: number, formatId: EpisodeReadingFormatId): string {
  if (formatId === "four-cut-strip" && index < 4) {
    return FOUR_CUT_ROLES[index]!;
  }
  if (index === 0) return "오프닝 공간·분위기 설정";
  if (index === total - 1) return "엔딩 클리프행어 후킹";
  if (index === Math.floor(total * 0.65)) return "핵심 감정·액션 클라이맥스";
  return `서사 전개 비트 #${index + 1}`;
}

export function compileManuscriptToEpisodePlan(input: {
  readonly manuscript: string;
  readonly inputKind: ManuscriptInputKind;
  readonly formatId: EpisodeReadingFormatId;
  readonly genreId: WebtoonGenreTrendId;
  readonly requestedPanelCount?: number;
  readonly characters: readonly CharacterIdentityAnchor[];
  readonly locations: readonly LocationIdentityAnchor[];
  readonly policy: CreditSafeGenerationPolicy;
}): CompiledEpisodeStoryboardPlan {
  const formatSpec =
    EPISODE_READING_FORMATS.find((item) => item.id === input.formatId) ??
    EPISODE_READING_FORMATS[0]!;
  const genreSpec =
    WEBTOON_GENRE_TREND_TAGS.find((item) => item.id === input.genreId) ??
    WEBTOON_GENRE_TREND_TAGS[0]!;

  const targetCount =
    input.formatId === "four-cut-strip"
      ? 4
      : Math.max(3, Math.min(12, Math.trunc(input.requestedPanelCount ?? 6)));

  const beats = splitManuscriptIntoRawBeats(input.manuscript, targetCount);
  const rawBeats = formatSpec.id === "four-cut-strip"
    ? Array.from({ length: 4 }, (_, index) => beats[index] ?? "")
    : beats;
  const panels: CompiledEpisodePanel[] = rawBeats.map((beat, index) => {
    const isBlank = !beat;
    const lines = isBlank ? [] : beat.split("\n").map(extractDialogueAndAction);
    const actionKo = lines.map((line) => line.actionKo).join(" ");
    const dialogueKo = lines.map((line) => line.dialogueKo).join("\n");
    const matchedChars = input.characters.filter(
      (char) => char.name.trim().length > 0 && beat.includes(char.name.trim()),
    );
    const activeChars =
      matchedChars.length > 0 ? matchedChars : input.characters.slice(0, 1);

    const matchedLoc =
      input.locations.find(
        (loc) => loc.name.trim().length > 0 && beat.includes(loc.name.trim()),
      ) ?? input.locations[0] ?? null;

    const shotCode =
      index === 0
        ? "EWS"
        : index === rawBeats.length - 1
          ? "CU"
          : SHOT_CYCLE[index % SHOT_CYCLE.length]!;

    const charLockSummary =
      activeChars.length > 0
        ? activeChars
            .map(
              (c) =>
                `${c.name}(얼굴·의상 고정: ${c.appearanceLock} / ${c.outfitLock}, 포즈·배경은 컷 연출에 맞게 변경)`,
            )
            .join(", ")
        : "주인공 기본 시트 유지";

    const locSummary = matchedLoc
      ? `${matchedLoc.name} (${matchedLoc.atmosphereLock})`
      : "장르 기본 배경 공간";

    const charCount = nonSpaceLength(dialogueKo);
    const isClimaxOrHook = index === rawBeats.length - 1 || shotCode === "LOW";
    const gutterAfterPx =
      formatSpec.id === "vertical-webtoon" && isClimaxOrHook
        ? formatSpec.defaultGutterPx + 100
        : formatSpec.defaultGutterPx;
    const slantAngleDeg =
      formatSpec.id === "rtl-slanted-manga" && index % 2 === 1
        ? formatSpec.defaultSlantDeg
        : 0;

    const visualPromptKo = isBlank ? "" : [
      `[${shotCode} · ${formatSpec.labelKo}]`,
      actionKo,
      `인물 시트: ${charLockSummary}`,
      `장소: ${locSummary}`,
      `조명: ${genreSpec.lightingHintKo}`,
    ].join(" · ");

    return Object.freeze({
      isBlank,
      panelNumber: index + 1,
      beatRoleKo: beatRoleForIndex(index, rawBeats.length, formatSpec.id),
      shotCode,
      readingOrder: index + 1,
      slantAngleDeg,
      gutterAfterPx,
      sceneActionKo: actionKo,
      dialogueLineKo: dialogueKo,
      balloonCharCount: charCount,
      balloonWithinMobileLimit: lines.every((line) => nonSpaceLength(line.dialogueKo) <= 45),
      matchedCharacters: isBlank ? [] : activeChars.map((c) => c.name),
      matchedLocation: isBlank ? null : matchedLoc?.name ?? null,
      visualPromptKo,
      variationSeed: deterministicHash(`${formatSpec.id}:${index}:${beat}`),
      rerollRevision: 0,
    });
  });

  const forecast = evaluateEpisodeRetentionForecast(panels.filter((panel) => !panel.isBlank), input.policy);
  const compiledMarkdown = serializeEpisodePlanMarkdown({
    formatLabelKo: formatSpec.labelKo,
    readingDirection: formatSpec.readingDirection,
    genreLabelKo: genreSpec.labelKo,
    policy: input.policy,
    panels,
    forecast,
  });

  return Object.freeze({
    inputKind: input.inputKind,
    formatId: formatSpec.id,
    formatLabelKo: formatSpec.labelKo,
    readingDirection: formatSpec.readingDirection,
    genreId: genreSpec.id,
    policy: input.policy,
    panels,
    forecast,
    compiledMarkdown,
  });
}

function evaluateEpisodeRetentionForecast(
  panels: readonly CompiledEpisodePanel[],
  policy: CreditSafeGenerationPolicy,
): EpisodeRetentionForecast {
  if (panels.length === 0) {
    return Object.freeze({
      predictedCompletionScore: 0,
      cliffhangerPullScore: 0,
      mobileBalloonPassRatePct: 100,
      pacingVerdictKo: "분석할 컷이 없어요.",
      estimatedCreditsSavedByManualGate: 0,
    });
  }

  const mobilePassCount = panels.filter((p) => p.balloonWithinMobileLimit).length;
  const mobileBalloonPassRatePct = Math.round((mobilePassCount / panels.length) * 100);
  const lastPanel = panels[panels.length - 1]!;
  const shotVariety = new Set(panels.map((p) => p.shotCode)).size;

  const cliffhangerPullScore = Math.min(
    98,
    68 +
      (lastPanel.shotCode === "CU" || lastPanel.shotCode === "LOW" ? 14 : 6) +
      (lastPanel.balloonWithinMobileLimit ? 10 : -8) +
      Math.min(6, panels.length),
  );

  const predictedCompletionScore = Math.max(
    45,
    Math.min(
      99,
      Math.round(
        62 +
          mobileBalloonPassRatePct * 0.22 +
          Math.min(12, shotVariety * 3) +
          (cliffhangerPullScore >= 82 ? 4 : 0),
      ),
    ),
  );

  const pacingVerdictKo =
    mobileBalloonPassRatePct === 100 && cliffhangerPullScore >= 82
      ? "모바일 말풍선 호흡(45자 이내)과 엔딩 후킹이 모두 안정적이에요."
      : mobileBalloonPassRatePct < 100
        ? "45자를 초과한 말풍선이 있어 모바일 가독성을 위해 대사 분할을 권장해요."
        : "엔딩 컷 클로즈업·여백을 조금 더 강조하면 다음 화 전환율이 올라가요.";

  return Object.freeze({
    predictedCompletionScore,
    cliffhangerPullScore,
    mobileBalloonPassRatePct,
    pacingVerdictKo,
    estimatedCreditsSavedByManualGate: policy.autoGenerateImages ? 0 : panels.length * 4,
  });
}

function serializeEpisodePlanMarkdown(input: {
  readonly formatLabelKo: string;
  readonly readingDirection: string;
  readonly genreLabelKo: string;
  readonly policy: CreditSafeGenerationPolicy;
  readonly panels: readonly CompiledEpisodePanel[];
  readonly forecast: EpisodeRetentionForecast;
}): string {
  const header = [
    `# 콘티 컴파일 결과 · ${input.formatLabelKo}`,
    `- 장르 트렌드: ${input.genreLabelKo} · 읽기 방향: ${input.readingDirection}`,
    `- 크레딧 보호 정책: ${input.policy.autoGenerateImages ? "즉시 이미지 생성" : "수동 프롬프트 검수 우선(자동 생성 잠금)"} · 대체 모델 자동 전환: ${input.policy.enableFallbackModel ? `켜짐 (${input.policy.primaryModelLabel} → ${input.policy.fallbackModelLabel})` : "꺼짐"}`,
    `- 예상 완독 점수: ${input.forecast.predictedCompletionScore}점 · 엔딩 후킹: ${input.forecast.cliffhangerPullScore}점 · 모바일 대사 적합률: ${input.forecast.mobileBalloonPassRatePct}%`,
    "",
  ];

  const body = input.panels.flatMap((panel) => panel.isBlank ? [
    `## [컷 ${panel.panelNumber}] ${panel.beatRoleKo}`,
    "- 빈 컷 (작성 대기)",
    "",
  ] : [
    `## [컷 ${panel.panelNumber}] ${panel.beatRoleKo} (${panel.shotCode} · 시드 #${panel.variationSeed}${panel.rerollRevision > 0 ? ` · 리롤 ${panel.rerollRevision}회` : ""})`,
    `- 연출 지시: ${panel.visualPromptKo}`,
    `- 여백·분할: 하단 거터 ${panel.gutterAfterPx}px${panel.slantAngleDeg > 0 ? ` · 사선 각도 ${panel.slantAngleDeg}°` : ""}`,
    ...panel.dialogueLineKo.split("\n").map((line) => `- 말풍선 대사 (${nonSpaceLength(line)}자): ${line}`),
    "",
  ]);

  return [...header, ...body].join("\n").trim();
}

export function rerollSingleEpisodePanel(
  plan: CompiledEpisodeStoryboardPlan,
  panelNumber: number,
): CompiledEpisodeStoryboardPlan {
  const panels = plan.panels.map((panel) => {
    if (panel.panelNumber !== panelNumber || panel.isBlank) return panel;
    const nextRevision = panel.rerollRevision + 1;
    const nextSeed = deterministicHash(
      `${panel.panelNumber}:${panel.variationSeed}:reroll:${nextRevision}`,
    );
    return Object.freeze({
      ...panel,
      variationSeed: nextSeed,
      rerollRevision: nextRevision,
    });
  });

  const genreSpec =
    WEBTOON_GENRE_TREND_TAGS.find((item) => item.id === plan.genreId) ??
    WEBTOON_GENRE_TREND_TAGS[0]!;

  return Object.freeze({
    ...plan,
    panels,
    compiledMarkdown: serializeEpisodePlanMarkdown({
      formatLabelKo: plan.formatLabelKo,
      readingDirection: plan.readingDirection,
      genreLabelKo: genreSpec.labelKo,
      policy: plan.policy,
      panels,
      forecast: plan.forecast,
    }),
  });
}

export function rerollAllEpisodePanels(
  plan: CompiledEpisodeStoryboardPlan,
): CompiledEpisodeStoryboardPlan {
  let nextPlan = plan;
  for (const panel of plan.panels) {
    nextPlan = rerollSingleEpisodePanel(nextPlan, panel.panelNumber);
  }
  return nextPlan;
}
