import { resolveJosa } from "@/shared/lib/resolve-josa";

import {
  analyzeScriptToStoryboardCuts,
  type ScriptWorkbenchFormatId,
  type StoryboardCutSpec,
  type StoryboardShotType,
} from "./cut-script-consistency-workbench-engine";

export const BRANCH_TONE_IDS = [
  "tension-escalation",
  "twist-reveal",
  "emotion-bond",
] as const;

export type BranchToneId = (typeof BRANCH_TONE_IDS)[number];

export const BRANCH_TONE_LABELS: Readonly<Record<BranchToneId, string>> = Object.freeze({
  "tension-escalation": "긴장·위기 심화",
  "twist-reveal": "반전·비밀 폭로",
  "emotion-bond": "감정·관계 전환",
});

export interface NovelToEpisodeInput {
  readonly novelText: string;
  readonly cutsPerEpisode?: number;
  readonly format?: ScriptWorkbenchFormatId;
  readonly titleKo?: string;
}

export interface SerializedWebtoonEpisode {
  readonly episodeNumber: number;
  readonly titleKo: string;
  readonly cutCount: number;
  readonly estimatedScrollSec: number;
  readonly cliffhangerScore: number;
  readonly cliffhangerHookKo: string;
  readonly characters: readonly string[];
  readonly locations: readonly string[];
  readonly scriptText: string;
  readonly cuts: readonly StoryboardCutSpec[];
}

export interface NovelEpisodeSplitResult {
  readonly titleKo: string;
  readonly episodes: readonly SerializedWebtoonEpisode[];
  readonly totalCuts: number;
  readonly cast: readonly string[];
  readonly summaryKo: string;
}

export interface MultiBranchScenarioOption {
  readonly id: string;
  readonly toneId: BranchToneId;
  readonly toneLabelKo: string;
  readonly choiceLabelKo: string;
  readonly summaryKo: string;
  readonly startCutNumber: number;
  readonly endCutNumber: number;
  readonly appendedScriptText: string;
  readonly cuts: readonly StoryboardCutSpec[];
}

const CUT_HEADER_LINE_RE = /^\[컷\s*(\d+)\]/gmu;
const CHAPTER_HEADING_RE = /^(제\s*\d+\s*화|\d+\s*화|프롤로그|에필로그)(.*)$/u;
const MARKDOWN_HEADING_RE = /^#{1,6}[ \t]+\S/u;
const EXPLICIT_SUBTITLE_RE = /^\s*[:\-·][^\n]{0,40}$/u;
const SENTENCE_END_RE = /[.!?…。！？]$/u;
const PROSE_PARTICLE_RE = /^\s+(?:에서|에는|이후|부터|까지|가|이|은|는|의|를|을|도|에|로|으로|와|과)(?=\s|$)/u;

function isChapterHeadingLine(line: string, startsParagraph: boolean): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 50) return false;
  if (MARKDOWN_HEADING_RE.test(trimmed)) return true;
  const match = CHAPTER_HEADING_RE.exec(trimmed);
  if (!match) return false;
  const [, marker, suffix] = match;
  if (!suffix || /^\s*\.\s*$/u.test(suffix)) return true;
  // 명시적 구분자가 있는 부제는 문장 부호나 따옴표도 제목의 일부다.
  if (EXPLICIT_SUBTITLE_RE.test(suffix)) return true;
  // 마침표는 서술문 구분일 수 있어 문단 첫 숫자 회차 표현에서만 부제로 인정한다.
  if (/^\s*\.\s+\S[^\n]{0,39}$/u.test(suffix)) return startsParagraph && /\d/u.test(marker ?? "");
  // 구분자 없는 제목은 문단 첫 줄의 숫자 회차 표기만 보수적으로 인정한다.
  // 프롤로그·에필로그 언급이나 조사/서술문은 본문일 수 있으므로 남긴다.
  return startsParagraph && /\d/u.test(marker ?? "") && /^\s+\S[^\n]{0,39}$/u.test(suffix)
    && !PROSE_PARTICLE_RE.test(suffix) && !SENTENCE_END_RE.test(trimmed) && !/["“「]/u.test(trimmed);
}
const NON_SPEAKER_LABELS = new Set([
  "지문", "장소", "배경", "소품", "샷", "감정", "내레이션", "해설", "연출", "화자",
  "그녀", "자신", "모두", "사람", "누구", "아이", "남자", "여자",
  "여유", "목소리", "표정", "시선", "얼굴", "고개", "손끝", "입술", "마음", "침묵", "어둠", "정적", "그림자", "빛",
]);
const NON_LOCATION_LABELS = new Set([
  "그곳", "여기", "거기", "저기", "이곳", "누군가", "자신",
  "얼굴", "너머", "목소리", "표정", "시선", "손끝", "마음", "침묵", "어둠", "정적", "처음", "순간", "사이",
]);
const SHOT_LABEL_KO: Readonly<Record<StoryboardShotType, string>> = Object.freeze({
  wide: "와이드",
  medium: "미디엄",
  "two-shot": "투샷",
  closeup: "클로즈업",
  "extreme-closeup": "극클로즈업",
  "over-shoulder": "오버숄더",
  "low-angle": "로우앵글",
  insert: "인서트",
});

const LOCATION_PATTERNS: readonly RegExp[] = [
  /([가-힣A-Za-z0-9]{0,8}(?:궁궐|궁전|성곽|골목|카페|교실|옥상|서재|광장|항구|병원|연구소|복도|저택|숲|다락방|방안|도서관|식당|거리|무대|기차역|지하철역))/u,
  /([가-힣A-Za-z0-9]{2,10})\s*(?:에서|의\s+안|안쪽|앞에서)/u,
];

function clampCutsPerEpisode(value: number | undefined): number {
  const numeric = Number.isFinite(value) ? Math.round(value!) : 6;
  return Math.max(4, Math.min(12, numeric));
}

function splitNovelBeats(novelText: string): string[] {
  const cleaned = novelText.replace(/\r\n?/gu, "\n").trim();
  if (!cleaned) return [];

  const rawChunks = cleaned.split(/\n\s*\n+/u);
  const paragraphs =
    rawChunks.length === 1 && cleaned.includes("\n")
      ? cleaned
          .split("\n")
          .map((line) => line.trim())
          .filter((line, index) => line.length > 0 && !isChapterHeadingLine(line, index === 0))
      : rawChunks
          .map((chunk) =>
            chunk
              .split("\n")
              .map((line) => line.trim())
              .filter((line, index) => line.length > 0 && !isChapterHeadingLine(line, index === 0))
              .join(" ")
              .replace(/\s+/gu, " ")
              .trim(),
          )
          .filter((part) => part.length > 0);

  const beats: string[] = [];
  for (const para of paragraphs) {
    if (para.length <= 130) {
      beats.push(para);
      continue;
    }
    const sentences = para
      .split(/(?<=[.?!…"'”」])\s+/u)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length <= 1) {
      beats.push(para);
      continue;
    }
    let buffer = "";
    for (const sentence of sentences) {
      if (!buffer) {
        buffer = sentence;
      } else if (buffer.length + 1 + sentence.length <= 125) {
        buffer = `${buffer} ${sentence}`;
      } else {
        beats.push(buffer);
        buffer = sentence;
      }
    }
    if (buffer) beats.push(buffer);
  }
  return beats;
}

function inferBeatLocation(text: string, fallback: string): string {
  for (const re of LOCATION_PATTERNS) {
    const match = re.exec(text);
    const candidate = match?.[1]?.trim();
    if (candidate && candidate.length >= 2 && !NON_LOCATION_LABELS.has(candidate)) {
      return candidate;
    }
  }
  return fallback;
}

function inferBeatSpeakerAndDialogue(text: string): { readonly speaker: string; readonly dialogue: string; readonly stage: string } {
  const explicitSpeaker = /^([가-힣A-Za-z0-9_ ]{1,14})\s*:\s*["“「]?(.+?)["”」]?$/u.exec(text);
  if (explicitSpeaker && !NON_SPEAKER_LABELS.has(explicitSpeaker[1]!.trim())) {
    return {
      speaker: explicitSpeaker[1]!.trim(),
      dialogue: explicitSpeaker[2]!.trim(),
      stage: `${explicitSpeaker[1]!.trim()}의 시선이 머문다.`,
    };
  }
  const quoteMatch = /["“「]([^"”」]+)["”」]/u.exec(text);
  if (!quoteMatch) {
    return { speaker: "", dialogue: "", stage: text };
  }
  const before = text.slice(0, quoteMatch.index).trim();
  const after = text.slice(quoteMatch.index + quoteMatch[0].length).trim();
  const pickCandidate = (segment: string, pattern: RegExp): string => {
    for (const match of segment.matchAll(pattern)) {
      const candidate = (match[1] ?? "").trim();
      if (candidate.length >= 2 && !NON_SPEAKER_LABELS.has(candidate)) return candidate;
    }
    return "";
  };
  const speaker =
    pickCandidate(before, /([가-힣A-Za-z]{2,6})(?:이|가|은|는|의)(?=\s|$)/gu)
    || pickCandidate(after, /^([가-힣A-Za-z]{2,6})(?:이|가|은|는|의)(?=\s|$)/gu)
    || "";
  const stage = `${before} ${after}`.replace(/\s+/gu, " ").trim() || `${speaker || "인물"}이 말을 건넨다.`;
  return { speaker, dialogue: quoteMatch[1]!.trim(), stage };
}

function scoreCliffhanger(lastCut: StoryboardCutSpec | undefined): { readonly score: number; readonly hookKo: string } {
  if (!lastCut) return { score: 0, hookKo: "회차 마지막 컷이 없어요." };
  const combined = `${lastCut.actionSummaryKo} ${lastCut.dialogue}`;
  let score = 48;
  if (/[?!…]{1,}/u.test(lastCut.dialogue)) score += 16;
  if (/비밀|반전|정체|갑자기|순간|어둠|멈췄|드러난|끝이 아니|열렸다|사라졌|충격|진짜|위험|경고|칼|검|피|편지|열쇠/u.test(combined)) {
    score += 22;
  }
  if (lastCut.shotType === "closeup" || lastCut.shotType === "extreme-closeup" || lastCut.shotType === "low-angle") {
    score += 8;
  }
  if (lastCut.dialogue.length >= 6 && lastCut.dialogue.length <= 42) score += 6;
  const clamped = Math.max(0, Math.min(100, score));
  const hookKo = clamped >= 80
    ? "강한 엔딩 훅: 다음 화 클릭을 부르는 클리프행어가 분명해요."
    : clamped >= 65
      ? "무난한 여운: 마지막 컷 표정 클로즈업이나 대사 여운을 강조하면 더 강해져요."
      : "완만한 마무리: 마지막 컷에 미해결 질문이나 시각적 반전을 덧붙이는 걸 추천해요.";
  return { score: clamped, hookKo };
}

function formatEpisodeScript(beats: readonly string[], format: ScriptWorkbenchFormatId): string {
  let activeLocation = "주요 공간";
  const blocks: string[] = [];
  for (let i = 0; i < beats.length; i += 1) {
    const raw = beats[i]!;
    activeLocation = inferBeatLocation(raw, activeLocation);
    const { speaker, dialogue, stage } = inferBeatSpeakerAndDialogue(raw);
    const positionRatio = beats.length > 1 ? i / (beats.length - 1) : 0;
    const shot: StoryboardShotType =
      i === 0
        ? (format === "instatoon-square" ? "medium" : "wide")
        : positionRatio >= 0.85
          ? "closeup"
          : /[?!]/u.test(dialogue)
            ? "low-angle"
            : dialogue
              ? "two-shot"
              : "medium";
    const emotion = /!|분노|멈춰|충격|위험/u.test(raw)
      ? "격앙"
      : /비밀|어둠|그림자|긴장|떨/u.test(raw)
        ? "긴장"
        : /미소|설레|따뜻|다행|웃/u.test(raw)
          ? "온기"
          : /눈물|쓸쓸|슬픔|침묵/u.test(raw)
            ? "애잔"
            : "집중";
    const lines = [
      `[컷 ${i + 1}] (장소: ${activeLocation} / 샷: ${SHOT_LABEL_KO[shot]} / 감정: ${emotion})`,
      `지문: ${stage}`,
    ];
    if (dialogue) {
      lines.push(`${speaker || "주인공"}: "${dialogue}"`);
    }
    blocks.push(lines.join("\n"));
  }
  return blocks.join("\n\n");
}

/** 한국어 웹소설 산문을 연재 회차 단위 `[컷 N]` 웹툰 콘티 대본으로 결정적 분할한다. */
export function convertNovelToSerializedEpisodes(input: NovelToEpisodeInput): NovelEpisodeSplitResult {
  const format = input.format ?? "webtoon-scroll";
  const titleKo = (input.titleKo ?? "").trim() || "웹소설 연재 변환본";
  const cutsPerEpisode = clampCutsPerEpisode(input.cutsPerEpisode);
  const beats = splitNovelBeats(input.novelText);
  if (beats.length === 0) {
    return {
      titleKo,
      episodes: [],
      totalCuts: 0,
      cast: [],
      summaryKo: "변환할 소설 본문이 비어 있어요. 문단이나 대사를 붙여 넣어 주세요.",
    };
  }

  const episodeChunks: string[][] = [];
  for (let i = 0; i < beats.length; i += cutsPerEpisode) {
    episodeChunks.push(beats.slice(i, i + cutsPerEpisode));
  }
  if (episodeChunks.length > 1 && episodeChunks[episodeChunks.length - 1]!.length <= 2) {
    const tail = episodeChunks.pop()!;
    episodeChunks[episodeChunks.length - 1]!.push(...tail);
  }

  const allCast = new Set<string>();
  const episodes: SerializedWebtoonEpisode[] = episodeChunks.map((chunk, idx) => {
    const episodeNumber = idx + 1;
    const scriptText = formatEpisodeScript(chunk, format);
    const cuts = analyzeScriptToStoryboardCuts({ text: scriptText, inputMode: "script", format });
    const characters = [...new Set(cuts.map((c) => c.speaker).filter((s) => s.length > 0 && !NON_SPEAKER_LABELS.has(s)))];
    const locations = [...new Set(cuts.map((c) => c.locationKo).filter((l) => l.length > 0 && l !== "미지정 배경"))];
    for (const c of characters) allCast.add(c);
    const cliff = scoreCliffhanger(cuts[cuts.length - 1]);
    return {
      episodeNumber,
      titleKo: `${episodeNumber}화 · ${locations[0] ?? "전개"}`,
      cutCount: cuts.length,
      estimatedScrollSec: cuts.length * 7 + (cliff.score >= 75 ? 4 : 0),
      cliffhangerScore: cliff.score,
      cliffhangerHookKo: cliff.hookKo,
      characters,
      locations,
      scriptText,
      cuts,
    };
  });

  const totalCuts = episodes.reduce((sum, ep) => sum + ep.cutCount, 0);
  return {
    titleKo,
    episodes,
    totalCuts,
    cast: [...allCast],
    summaryKo: `${titleKo}: 총 ${episodes.length}화 · ${totalCuts}컷 콘티로 변환했어요(회당 기준 ${cutsPerEpisode}컷).`,
  };
}

function findMaxExistingCutNumber(scriptText: string, cuts: readonly StoryboardCutSpec[]): number {
  let maxNumber = 0;
  for (const match of scriptText.matchAll(CUT_HEADER_LINE_RE)) {
    const n = Number(match[1]);
    if (Number.isFinite(n) && n > maxNumber) maxNumber = n;
  }
  for (const cut of cuts) {
    if (Number.isFinite(cut.index) && cut.index > maxNumber) maxNumber = cut.index;
  }
  return maxNumber;
}

function sanitizeInlineRuleHint(raw: string): string {
  return raw
    .replace(/[\r\n]+/gu, " ")
    .replace(/\[컷\s*\d+\]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/** 현재 대본 흐름을 이어받아 3갈래 멀티 분기 시나리오 후보를 생성한다. */
export function proposeMultiBranchScenarios(input: {
  readonly scriptText: string;
  readonly cuts: readonly StoryboardCutSpec[];
  readonly format?: ScriptWorkbenchFormatId;
  readonly genreKo?: string;
  readonly worldRules?: readonly string[];
}): MultiBranchScenarioOption[] {
  const format = input.format ?? "webtoon-scroll";
  const genre = (input.genreKo ?? "").trim() || "드라마";
  const start = findMaxExistingCutNumber(input.scriptText, input.cuts) + 1;
  const end = start + 2;

  const uniqueSpeakers = [...new Set(input.cuts.map((c) => c.speaker).filter((s) => s.length > 0 && !NON_SPEAKER_LABELS.has(s)))];
  const lead = uniqueSpeakers[0] ?? "주인공";
  const partner = uniqueSpeakers[1] ?? "상대역";
  const lastLocation = input.cuts[input.cuts.length - 1]?.locationKo;
  const place = lastLocation && lastLocation !== "미지정 배경" ? lastLocation : "현장";
  const ruleHint = sanitizeInlineRuleHint(input.worldRules?.[0] ?? "");

  const specs: readonly {
    readonly toneId: BranchToneId;
    readonly choiceLabelKo: string;
    readonly summaryKo: string;
    readonly blocks: readonly string[];
  }[] = [
    {
      toneId: "tension-escalation",
      choiceLabelKo: `정면으로 ${partner}의 계획을 막아선다`,
      summaryKo: resolveJosa`${place}에서 즉각 충돌이 벌어지며 ${genre} 텐션을 최고조로 끌어올리는 전개`,
      blocks: [
        `[컷 ${start}] (장소: ${place} / 샷: 로우앵글 / 감정: 격앙)\n지문: ${resolveJosa`${lead}이(가) 반 걸음 앞으로 나서며`} 출구를 가로막는다.${ruleHint ? ` (${ruleHint})` : ""}\n${lead}: "여기서 한 발짝도 움직이지 마."`,
        `[컷 ${start + 1}] (장소: ${place} / 샷: 투샷 / 감정: 대치)\n지문: ${partner}의 표정이 굳으며 숨겨 둔 증거를 움켜쥔다.\n${partner}: "그 선택을 후회하지 않을 자신 있어?"`,
        `[컷 ${end}] (장소: ${place} / 샷: 극클로즈업 / 감정: 긴장)\n지문: 정적을 깨고 외부에서 묵직한 발걸음 소리가 울려 퍼진다.\n${lead}: "이제 되돌아갈 길은 없어."`,
      ],
    },
    {
      toneId: "twist-reveal",
      choiceLabelKo: "숨겨진 단서를 먼저 꺼내 판을 뒤집는다",
      summaryKo: "감춰졌던 진실과 제3의 이해관계가 드러나며 서사 방향을 꺾는 반전 전개",
      blocks: [
        `[컷 ${start}] (장소: ${place} / 샷: 인서트 / 감정: 충격)\n지문: ${resolveJosa`${lead}이(가) 품속에서 봉인된`} 기록을 꺼내 내려놓는다.\n${lead}: "네가 찾던 건 처음부터 가짜였어."`,
        `[컷 ${start + 1}] (장소: ${place} / 샷: 클로즈업 / 감정: 동요)\n지문: ${partner}의 동공이 크게 흔들리며 시선이 기록 끝자락에 멈춘다.\n${partner}: "이 서명은… 왜 그 사람 이름이 적혀 있지?"`,
        `[컷 ${end}] (장소: ${place} / 샷: 오버숄더 / 감정: 긴장)\n지문: ${place} 너머 그림자가 움직이며 새로운 인물의 실루엣이 비친다.\n${lead}: "진짜 설계자는 따로 있었다는 뜻이지."`,
      ],
    },
    {
      toneId: "emotion-bond",
      choiceLabelKo: resolveJosa`무기를 내려놓고 ${partner}에게 손을 내민다`,
      summaryKo: "갈등 속 인물의 속마음을 열어 관계 변화와 깊은 여운을 남기는 감정선 전개",
      blocks: [
        `[컷 ${start}] (장소: ${place} / 샷: 미디엄 / 감정: 애잔)\n지문: ${resolveJosa`${lead}이(가) 힘을 풀고`} 조용히 시선을 맞춘다.\n${lead}: "혼자 버텨 온 시간, 나도 알고 있어."`,
        `[컷 ${start + 1}] (장소: ${place} / 샷: 클로즈업 / 감정: 온기)\n지문: 잠시 침묵이 흐른 뒤 ${partner}의 어깨가 미세하게 내려앉는다.\n${partner}: "지금까지 아무도 그렇게 말해 주지 않았어."`,
        `[컷 ${end}] (장소: ${place} / 샷: 와이드 / 감정: 여운)\n지문: ${place} 위로 부드러운 빛이 번지며 두 사람의 거리가 가까워진다.\n${lead}: "이번엔 같이 끝까지 가 보자."`,
      ],
    },
  ];

  return specs.map((spec) => {
    const appendedScriptText = spec.blocks.join("\n\n");
    const parsedCuts = analyzeScriptToStoryboardCuts({ text: appendedScriptText, inputMode: "script", format });
    const renumbered = parsedCuts.map((cut, offset) => ({
      ...cut,
      id: `cut-${start + offset}`,
      index: start + offset,
    }));
    return {
      id: `branch-${spec.toneId}-${start}`,
      toneId: spec.toneId,
      toneLabelKo: BRANCH_TONE_LABELS[spec.toneId],
      choiceLabelKo: spec.choiceLabelKo,
      summaryKo: spec.summaryKo,
      startCutNumber: start,
      endCutNumber: end,
      appendedScriptText,
      cuts: renumbered,
    };
  });
}

/** 선택한 분기 시나리오를 중복 `[컷 N]` 헤더 없이 기존 대본 뒤에 이어 붙인다. */
export function appendBranchToScript(scriptText: string, branch: MultiBranchScenarioOption): string {
  const base = scriptText.trim();
  const addition = branch.appendedScriptText.trim();
  if (!addition) return base;
  if (!base) return addition;
  const normalizedBase = /\[컷\s*\d+\]/u.test(base)
    ? base
    : (() => {
        const paras = base.split(/\r?\n\s*\r?\n/u).map((s) => s.trim()).filter(Boolean);
        const baseBlocks = paras.length > 1 ? paras : base.split(/\r?\n/u).map((s) => s.trim()).filter(Boolean);
        return baseBlocks.map((block, idx) => `[컷 ${idx + 1}]\n${block}`).join("\n\n");
      })();
  const existingHeaders = new Set<number>();
  for (const match of normalizedBase.matchAll(CUT_HEADER_LINE_RE)) {
    existingHeaders.add(Number(match[1]));
  }
  for (const match of addition.matchAll(CUT_HEADER_LINE_RE)) {
    if (existingHeaders.has(Number(match[1]))) return base;
  }
  return `${normalizedBase}\n\n${addition}`;
}
