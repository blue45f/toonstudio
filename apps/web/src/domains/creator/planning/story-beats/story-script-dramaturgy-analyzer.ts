/**
 * 한국어 웹소설·평문 원고 실시간 드라마투르기(대사:지문 황금비 · 추상 감정어 탐지 · 초반 3컷 스크롤 훅 몰입도) 진단 및
 * 1클릭 Show-Don't-Tell 시각 행동 지문 + `[컷 N]` 구조화 변환 엔진.
 *
 * - 캐릭터 대사(`"..."`, `화자: "..."`) 원문은 단 한 글자도 변형하지 않고 100% 보존하며,
 *   추상 감정 서술어(`불안했다`, `화가 났다` 등)만 작화·AI가 즉시 그릴 수 있는 물리적 표정·시선·손동작 지문으로 치환한다.
 */
import type { PlotrOutputFormat } from "./story-beat-types";
import { STORY_CUT_MARKER, readStorySpeaker } from "./story-script-parser";

export type ScriptDialogueBalanceStatus = "empty" | "balanced" | "dialogue-heavy" | "prose-heavy";

export interface AbstractEmotionTellMatch {
  readonly lineNumber: number;
  readonly matchedPhrase: string;
  readonly suggestedVisualCueKo: string;
}

export interface RawScriptDramaturgyReport {
  readonly lineCount: number;
  readonly explicitCutMarkerCount: number;
  readonly dialogueLineCount: number;
  readonly actionLineCount: number;
  readonly dialogueRatio: number;
  readonly balanceStatus: ScriptDialogueBalanceStatus;
  readonly abstractEmotionMatches: readonly AbstractEmotionTellMatch[];
  readonly hookRetentionScore: number;
  readonly recommendedCutRange: readonly [number, number];
  readonly summaryKo: string;
}

interface ShowDontTellRule {
  readonly pattern: RegExp;
  readonly labelKo: string;
  readonly replacementKo: string;
}

const SHOW_DONT_TELL_RULES: readonly ShowDontTellRule[] = Object.freeze([
  {
    pattern: /불안해?했(?:다|고)|초조해?했(?:다|고)|불안감이\s*밀려왔(?:다|고)/gu,
    labelKo: "추상 불안 서술",
    replacementKo: "시선을 낮게 떨구며 손끝을 잘게 매만졌다",
  },
  {
    pattern: /화가\s*났(?:다|고)|분노했(?:다|고)|치밀어\s*올랐(?:다|고)/gu,
    labelKo: "추상 분노 서술",
    replacementKo: "턱선에 힘을 준 채 서늘하게 굳은 눈빛으로 정면을 응시했다",
  },
  {
    pattern: /슬펐(?:다|고)|비통했(?:다|고)|서글펐(?:다|고)/gu,
    labelKo: "추상 슬픔 서술",
    replacementKo: "젖은 속눈썹을 내리깔며 입술을 가만히 깨물었다",
  },
  {
    pattern: /충격을?\s*받았(?:다|고)|경악했(?:다|고)|깜짝\s*놀랐(?:다|고)/gu,
    labelKo: "추상 놀람 서술",
    replacementKo: "동공이 크게 흔들리며 반 걸음 뒤로 물러섰다",
  },
  {
    pattern: /당황했(?:다|고)|어쩔\s*줄\s*몰랐(?:다|고)/gu,
    labelKo: "추상 당황 서술",
    replacementKo: "흔들리는 시선을 피하며 반사적으로 옷자락을 움켜쥐었다",
  },
  {
    pattern: /기뻤(?:다|고)|행복했(?:다|고)|설렜(?:다|고)/gu,
    labelKo: "추상 기쁨 서술",
    replacementKo: "눈꼬리가 부드럽게 휘어지며 뺨에 은은한 온기가 번졌다",
  },
]);

const VISUAL_HOOK_KEYWORDS =
  /빛|그림자|비|안개|시선|눈빛|손|문|시계|거울|발걸음|침묵|숨|유리|옥상|복도|단서|\?|!/gu;

function isDialogueOrNarrationLine(trimmed: string): boolean {
  if (!trimmed) return false;
  if (readStorySpeaker(trimmed) !== null) return true;
  if (/^\[(?:나레이션|내레이션|독백)\]/u.test(trimmed)) return true;
  const first = trimmed[0];
  return first === '"' || first === "“" || first === "「" || first === "『";
}

/**
 * 원고 입력창의 대본·웹소설 텍스트를 실시간 스캔해 대사:지문 비율, 추상 감정 서술어,
 * 초반 스크롤 훅 몰입도, 포맷별 적정 컷 수 범위를 산출한다.
 */
export function analyzeRawScriptDramaturgy(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): RawScriptDramaturgyReport {
  const normalized = rawScript.replace(/\r\n?/gu, "\n").trim();
  if (!normalized) {
    return {
      lineCount: 0,
      explicitCutMarkerCount: 0,
      dialogueLineCount: 0,
      actionLineCount: 0,
      dialogueRatio: 0,
      balanceStatus: "empty",
      abstractEmotionMatches: [],
      hookRetentionScore: 0,
      recommendedCutRange: [4, 6],
      summaryKo: "대본이나 소설 문장을 입력하면 대사·지문 호흡과 적정 컷 수를 실시간 분석해요.",
    };
  }

  const lines = normalized.split("\n");
  let explicitCutMarkerCount = 0;
  let dialogueLineCount = 0;
  let actionLineCount = 0;
  const abstractEmotionMatches: AbstractEmotionTellMatch[] = [];

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    const marker = STORY_CUT_MARKER.exec(trimmed);
    const bodyAfterMarker = marker ? (marker[5] ?? "").trim() : trimmed;
    if (marker) explicitCutMarkerCount += 1;
    if (!bodyAfterMarker) return;

    if (isDialogueOrNarrationLine(bodyAfterMarker)) {
      dialogueLineCount += 1;
      return;
    }

    actionLineCount += 1;
    for (const rule of SHOW_DONT_TELL_RULES) {
      rule.pattern.lastIndex = 0;
      const hit = rule.pattern.exec(bodyAfterMarker);
      if (hit) {
        abstractEmotionMatches.push({
          lineNumber: idx + 1,
          matchedPhrase: hit[0],
          suggestedVisualCueKo: rule.replacementKo,
        });
      }
    }
  });

  const activeTotal = Math.max(1, dialogueLineCount + actionLineCount);
  const dialogueRatio = Number((dialogueLineCount / activeTotal).toFixed(2));
  const balanceStatus: ScriptDialogueBalanceStatus =
    dialogueRatio > 0.76
      ? "dialogue-heavy"
      : dialogueRatio < 0.16 && activeTotal >= 4
        ? "prose-heavy"
        : "balanced";

  // 초반 25% 구간 시각 명사·긴장 부호·문장 호흡 기반 스크롤 훅 점수
  const nonEmptyLines = lines.map((l) => l.trim()).filter(Boolean);
  const openingCount = Math.max(1, Math.min(4, Math.ceil(nonEmptyLines.length * 0.3)));
  const openingText = nonEmptyLines.slice(0, openingCount).join(" ");
  const visualHits = (openingText.match(VISUAL_HOOK_KEYWORDS) ?? []).length;
  const hasOpeningDialogueOrPunch =
    nonEmptyLines.slice(0, 2).some(isDialogueOrNarrationLine) || openingText.length <= 130;
  const hookRetentionScore = Math.max(
    35,
    Math.min(
      98,
      54 +
        Math.min(28, visualHits * 7) +
        (hasOpeningDialogueOrPunch ? 10 : 0) -
        (abstractEmotionMatches.some((m) => m.lineNumber <= openingCount) ? 8 : 0),
    ),
  );

  // 제작 형식별 권장 컷 수 산정
  const baseBeats =
    explicitCutMarkerCount > 0
      ? explicitCutMarkerCount
      : Math.max(2, Math.ceil((actionLineCount * 0.85 + dialogueLineCount * 0.65) * 0.85));
  const minCuts = format === "cuttoon" ? 4 : Math.max(2, baseBeats - 1);
  const maxCuts = format === "cuttoon" ? 4 : Math.max(minCuts + 1, baseBeats + 2);

  const statusLabel =
    balanceStatus === "dialogue-heavy"
      ? "대사 비중 높음(공간·리액션 지문 보강 권장)"
      : balanceStatus === "prose-heavy"
        ? "서술 비중 높음(컷 분할·대사 호흡 권장)"
        : "대사·지문 황금 호흡";

  const summaryKo = `${statusLabel} · 대사 ${Math.round(dialogueRatio * 100)}% · 초반 훅 ${hookRetentionScore}점 · 권장 ${minCuts}~${maxCuts}컷${
    abstractEmotionMatches.length > 0
      ? ` · 추상 감정어 ${abstractEmotionMatches.length}곳 시각 행동 변환 가능`
      : ""
  }`;

  return {
    lineCount: nonEmptyLines.length,
    explicitCutMarkerCount,
    dialogueLineCount,
    actionLineCount,
    dialogueRatio,
    balanceStatus,
    abstractEmotionMatches,
    hookRetentionScore,
    recommendedCutRange: [minCuts, maxCuts],
    summaryKo,
  };
}

function rewriteActionLineShowDontTell(line: string): {
  readonly text: string;
  readonly replacedCount: number;
} {
  let out = line;
  let replacedCount = 0;
  for (const rule of SHOW_DONT_TELL_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(out)) {
      rule.pattern.lastIndex = 0;
      out = out.replace(rule.pattern, rule.replacementKo);
      replacedCount += 1;
    }
  }
  return { text: out, replacedCount };
}

/**
 * 평문 웹소설이나 미분할 원고를 대사 원문 100% 보존 + 추상 감정어의 물리적 시각 연기 치환 +
 * `[컷 1]..[컷 N]` 명시적 콘티 블록으로 자동 구조화한다.
 */
export function transformProseToVisualCutScript(rawScript: string): {
  readonly transformedScript: string;
  readonly cutCount: number;
  readonly convertedEmotionCount: number;
} {
  const normalized = rawScript.replace(/\r\n?/gu, "\n").trim();
  if (!normalized) {
    return { transformedScript: "", cutCount: 0, convertedEmotionCount: 0 };
  }

  const rawLines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  let convertedEmotionCount = 0;

  // 이미 [컷 N] 마커가 있는 원고는 컷 경계와 대사를 그대로 지키고 지문의 추상 감정어만 시각 연기로 다듬는다.
  const hasExplicitCuts = rawLines.some((l) => STORY_CUT_MARKER.test(l));
  if (hasExplicitCuts) {
    let markerCount = 0;
    const refined = normalized
      .split("\n")
      .map((rawLine) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return "";
        const m = STORY_CUT_MARKER.exec(trimmed);
        if (m) {
          markerCount += 1;
          const num = m[1] ?? m[2] ?? m[3] ?? m[4] ?? String(markerCount);
          const rest = (m[5] ?? "").trim();
          if (!rest || isDialogueOrNarrationLine(rest)) {
            return `[컷 ${num}]${rest ? ` ${rest}` : ""}`;
          }
          const rw = rewriteActionLineShowDontTell(rest);
          convertedEmotionCount += rw.replacedCount;
          return `[컷 ${num}] ${rw.text}`;
        }
        if (isDialogueOrNarrationLine(trimmed)) return trimmed;
        const rw = rewriteActionLineShowDontTell(trimmed);
        convertedEmotionCount += rw.replacedCount;
        return rw.text;
      })
      .join("\n");

    return {
      transformedScript: refined,
      cutCount: markerCount,
      convertedEmotionCount,
    };
  }

  // 마커 없는 소설/평문: 문장을 지문과 대사 묶음(최대 지문 1~2줄 + 대사 1~2줄) 단위로 끊어 [컷 N] 구조화
  const buckets: { actions: string[]; dialogues: string[] }[] = [];
  const pushNewBucket = () => {
    const b = { actions: [] as string[], dialogues: [] as string[] };
    buckets.push(b);
    return b;
  };

  let current = pushNewBucket();
  for (const line of rawLines) {
    if (isDialogueOrNarrationLine(line)) {
      if (current.dialogues.length >= 2) {
        current = pushNewBucket();
      }
      const normalizedDlg =
        line[0] === '"' || line[0] === "“" ? `인물: ${line}` : line;
      current.dialogues.push(normalizedDlg);
    } else {
      // 한 줄에 마침표로 긴 서술 문장이 여러 개 이어지면 호흡 단위로 분리
      const sentences = line
        .split(/(?<=[.!?])\s+/u)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const sent of sentences) {
        if (current.actions.length >= 1 && (current.dialogues.length > 0 || sent.length > 26)) {
          current = pushNewBucket();
        }
        const rw = rewriteActionLineShowDontTell(sent);
        convertedEmotionCount += rw.replacedCount;
        current.actions.push(rw.text);
      }
    }
  }

  const nonEmptyBuckets = buckets.filter(
    (b) => b.actions.length > 0 || b.dialogues.length > 0,
  );
  const formattedBlocks = nonEmptyBuckets.map((b, idx) => {
    const leadAction =
      b.actions.join(" ").trim() || "인물의 표정과 미묘한 시선 변화를 포착한다.";
    return [`[컷 ${idx + 1}] ${leadAction}`, ...b.dialogues].join("\n");
  });

  return {
    transformedScript: formattedBlocks.join("\n\n"),
    cutCount: formattedBlocks.length,
    convertedEmotionCount,
  };
}
