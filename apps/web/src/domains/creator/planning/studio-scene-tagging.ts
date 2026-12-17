/**
 * 대본 씬 태깅 — 장면마다 감정·분위기·샷 타입 태그를 붙인다.
 *
 * - 자동 태깅은 규칙 기반이다. 키워드 사전과 문장 신호(느낌표·물음표·
 *   말줄임표·짧은 대사 줄)만으로 판정하고, 근거 신호를 함께 돌려준다.
 *   신호가 없으면 평온·일상·미디엄으로 두고 확신도를 낮게 표시한다.
 *   없는 감정을 지어내지 않는다.
 * - 작가가 고친 태그는 source "manual"로 남고, 대본이 바뀌어 자동
 *   태깅이 다시 돌아도 mergeTagOverrides가 수동 태그를 지킨다.
 * - 일괄 생성 견적 연결: buildBatchGenerationPlan이 장면별 생성 단위
 *   (대본이면 컷 수, 장면 카드면 장면 1단위)와 태그 기반 프롬프트
 *   씨앗을 묶는다. 단가(크레딧)는 호출자가 넘길 때만 총액을 계산하고,
 *   없으면 총액을 null로 둔다 — 단가를 여기서 정하지 않는다.
 *
 * 기존 자산과의 경계:
 * - 대본 컷·장면 분해는 studio-script-edit-assist가 정본이다.
 *   여기는 그 보고서를 장면 단위로 다시 묶어 태그만 붙인다.
 * - 장면 카드는 studio-structure-scene-cards의 타입을 그대로 받는다.
 */
import type { ScriptEditAssistReport } from "./studio-script-edit-assist";
import type { StructureSceneCard } from "./studio-structure-scene-cards";

export type SceneEmotion =
  | "joy"
  | "sorrow"
  | "anger"
  | "anxiety"
  | "flutter"
  | "calm"
  | "tension";

export type SceneMood =
  | "bright"
  | "dark"
  | "warm"
  | "cold"
  | "dreamy"
  | "daily";

export type SceneShotType =
  | "wide"
  | "full"
  | "medium"
  | "close-up"
  | "extreme-close-up"
  | "over-shoulder"
  | "top"
  | "low-angle";

export const SCENE_EMOTIONS: readonly SceneEmotion[] = Object.freeze([
  "joy",
  "sorrow",
  "anger",
  "anxiety",
  "flutter",
  "calm",
  "tension",
]);

export const SCENE_MOODS: readonly SceneMood[] = Object.freeze([
  "bright",
  "dark",
  "warm",
  "cold",
  "dreamy",
  "daily",
]);

export const SCENE_SHOT_TYPES: readonly SceneShotType[] = Object.freeze([
  "wide",
  "full",
  "medium",
  "close-up",
  "extreme-close-up",
  "over-shoulder",
  "top",
  "low-angle",
]);

export const SCENE_EMOTION_LABELS: Readonly<Record<SceneEmotion, string>> =
  Object.freeze({
    joy: "기쁨",
    sorrow: "슬픔",
    anger: "분노",
    anxiety: "불안",
    flutter: "설렘",
    calm: "평온",
    tension: "긴장",
  });

export const SCENE_MOOD_LABELS: Readonly<Record<SceneMood, string>> =
  Object.freeze({
    bright: "밝음",
    dark: "어두움",
    warm: "따뜻함",
    cold: "차가움",
    dreamy: "몽환",
    daily: "일상",
  });

export const SCENE_SHOT_LABELS: Readonly<Record<SceneShotType, string>> =
  Object.freeze({
    wide: "와이드",
    full: "풀",
    medium: "미디엄",
    "close-up": "클로즈업",
    "extreme-close-up": "익스트림 클로즈업",
    "over-shoulder": "오버숄더",
    top: "탑뷰",
    "low-angle": "로우앵글",
  });

export interface SceneTagSet {
  readonly emotion: SceneEmotion;
  readonly mood: SceneMood;
  readonly shot: SceneShotType;
  /** auto: 규칙 판정, manual: 작가가 고침. */
  readonly source: "auto" | "manual";
}

export interface SceneTagSuggestion {
  readonly tags: SceneTagSet;
  /** 판정 근거로 실제로 걸린 신호. 비어 있으면 기본값이라는 뜻이다. */
  readonly signals: readonly string[];
  /** 근거가 충분하면 high, 기본값에 가까우면 low. */
  readonly confidence: "high" | "low";
  /** 감정 키워드·문장 신호 합산 점수. 리듬 강도의 원재료다. */
  readonly emotionScore: number;
}

export interface TaggedScene {
  /** 대본 장면은 `script-scene-<번호>`, 장면 카드는 카드 id. */
  readonly key: string;
  readonly sceneNumber: number;
  readonly title: string;
  /** 대본에서 센 컷 수. 장면 카드 기반이면 null (컷 수를 모른다). */
  readonly cutCount: number | null;
  readonly tags: SceneTagSet;
  readonly signals: readonly string[];
  readonly confidence: "high" | "low";
}

const EMOTION_KEYWORDS: Readonly<Record<SceneEmotion, readonly string[]>> =
  Object.freeze({
    joy: ["웃", "기쁘", "행복", "즐겁", "신나", "환호", "미소", "축하", "좋아"],
    sorrow: ["눈물", "울", "슬프", "그리워", "이별", "상실", "먹먹", "흐느"],
    anger: ["분노", "화나", "소리치", "고함", "짜증", "노려", "주먹", "때리"],
    anxiety: ["불안", "걱정", "초조", "떨리", "두렵", "무섭", "망설", "겁"],
    flutter: ["설레", "두근", "떨리는 마음", "수줍", "얼굴이 붉", "심장"],
    calm: ["평온", "고요", "차분", "잔잔", "느긋", "쉬", "숨을 고르"],
    tension: ["긴장", "숨죽", "대치", "추격", "위기", "폭발", "총", "칼", "도망"],
  });

const MOOD_KEYWORDS: Readonly<Record<SceneMood, readonly string[]>> =
  Object.freeze({
    bright: ["햇살", "아침", "환하", "맑", "햇빛", "낮"],
    dark: ["밤", "어둠", "어두", "그림자", "새벽", "달빛"],
    warm: ["노을", "따뜻", "온기", "난로", "황혼", "포근"],
    cold: ["비", "눈보라", "차가", "서리", "겨울", "바람이 차"],
    dreamy: ["꿈", "안개", "몽환", "흐릿", "아른", "환상"],
    daily: ["교실", "집", "카페", "거리", "학교", "사무실"],
  });

/** 샷 지시어. 먼저 걸리는 쪽이 이기므로 구체적인 지시를 앞에 둔다. */
const SHOT_KEYWORDS: readonly (readonly [SceneShotType, readonly string[]])[] =
  Object.freeze([
    ["extreme-close-up", ["익스트림", "눈동자", "입술만", "손끝만"]],
    ["close-up", ["클로즈업", "얼굴", "표정", "눈물 한 방울"]],
    ["over-shoulder", ["어깨 너머", "오버숄더", "뒷모습 너머"]],
    ["top", ["탑뷰", "위에서 내려다", "내려다보", "부감"]],
    ["low-angle", ["로우앵글", "올려다보", "압도하듯", "아래에서"]],
    ["wide", ["와이드", "전경", "풍경", "멀리서", "넓은", "도시 전경"]],
    ["full", ["풀샷", "전신", "온몸", "걸어 들어"]],
  ]);

function countOccurrences(text: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let index = text.indexOf(needle);
  while (index >= 0) {
    count += 1;
    index = text.indexOf(needle, index + needle.length);
  }
  return count;
}

function scoreKeywords<T extends string>(
  text: string,
  dictionary: Readonly<Record<T, readonly string[]>>,
): { best: T | null; bestScore: number; hits: readonly string[] } {
  let best: T | null = null;
  let bestScore = 0;
  const hits: string[] = [];
  for (const key of Object.keys(dictionary) as T[]) {
    let score = 0;
    for (const keyword of dictionary[key]) {
      const found = countOccurrences(text, keyword);
      if (found > 0) {
        score += found;
        hits.push(keyword);
      }
    }
    if (score > bestScore) {
      best = key;
      bestScore = score;
    }
  }
  return { best, bestScore, hits: Object.freeze(hits) };
}

/** 감정 신호 총량. 태깅과 리듬 강도가 같은 원재료를 쓴다. */
export function countEmotionSignals(text: string): {
  readonly keywordHits: number;
  readonly exclamations: number;
  readonly questions: number;
  readonly ellipses: number;
  readonly score: number;
} {
  let keywordHits = 0;
  for (const emotion of SCENE_EMOTIONS) {
    for (const keyword of EMOTION_KEYWORDS[emotion]) {
      keywordHits += countOccurrences(text, keyword);
    }
  }
  const exclamations = countOccurrences(text, "!");
  const questions = countOccurrences(text, "?");
  const ellipses =
    countOccurrences(text, "…") + countOccurrences(text, "...");
  return Object.freeze({
    keywordHits,
    exclamations,
    questions,
    ellipses,
    score: keywordHits * 2 + exclamations * 1.5 + questions * 0.5 + ellipses * 0.5,
  });
}

export interface SuggestSceneTagsHints {
  readonly dialogueCount?: number;
  readonly characterCount?: number;
}

/**
 * 장면 텍스트 한 덩어리에 대한 규칙 기반 태그 제안.
 * 키워드 점수가 가장 높은 감정·분위기를 고르고, 문장 신호는 동점
 * 해소와 확신도에만 쓴다. 신호가 전혀 없으면 기본값을 low로 돌려준다.
 */
export function suggestSceneTags(
  text: string,
  hints: SuggestSceneTagsHints = {},
): SceneTagSuggestion {
  const signals: string[] = [];
  const emotion = scoreKeywords(text, EMOTION_KEYWORDS);
  const mood = scoreKeywords(text, MOOD_KEYWORDS);
  const sentence = countEmotionSignals(text);

  let emotionTag: SceneEmotion = emotion.best ?? "calm";
  if (emotion.best) signals.push(...emotion.hits.map((hit) => `감정:${hit}`));
  if (!emotion.best && sentence.exclamations >= 2) {
    emotionTag = "tension";
    signals.push("느낌표 반복");
  } else if (!emotion.best && sentence.questions >= 2) {
    emotionTag = "anxiety";
    signals.push("물음표 반복");
  } else if (!emotion.best && sentence.ellipses >= 2) {
    emotionTag = "sorrow";
    signals.push("말줄임표 반복");
  }
  if (sentence.exclamations > 0) signals.push(`느낌표 ${sentence.exclamations}개`);

  const moodTag: SceneMood = mood.best ?? "daily";
  if (mood.best) signals.push(...mood.hits.map((hit) => `분위기:${hit}`));

  let shotTag: SceneShotType | null = null;
  for (const [shot, keywords] of SHOT_KEYWORDS) {
    const hit = keywords.find((keyword) => text.includes(keyword));
    if (hit) {
      shotTag = shot;
      signals.push(`샷:${hit}`);
      break;
    }
  }
  if (!shotTag) {
    const dialogueCount = hints.dialogueCount ?? 0;
    const characterCount = hints.characterCount ?? 0;
    if (characterCount >= 2 && dialogueCount >= 2) {
      shotTag = "over-shoulder";
      signals.push("두 사람 이상 대화");
    } else if (dialogueCount === 1 && text.trim().length <= 60) {
      shotTag = "close-up";
      signals.push("짧은 대사 한 줄");
    } else if (dialogueCount === 0 && text.trim().length >= 120) {
      shotTag = "wide";
      signals.push("대사 없는 긴 지문");
    } else {
      shotTag = "medium";
    }
  }

  const confidence: "high" | "low" =
    emotion.bestScore >= 2 || (emotion.bestScore >= 1 && mood.bestScore >= 1)
      ? "high"
      : "low";

  return Object.freeze({
    tags: Object.freeze({
      emotion: emotionTag,
      mood: moodTag,
      shot: shotTag,
      source: "auto" as const,
    }),
    signals: Object.freeze(signals),
    confidence,
    emotionScore: sentence.score,
  });
}

/** 대본 보고서의 컷을 장면 단위로 묶어 태그를 붙인다. */
export function tagScriptScenes(
  report: ScriptEditAssistReport,
): readonly TaggedScene[] {
  const byScene = new Map<
    number,
    { heading: string | null; texts: string[]; cutCount: number; dialogueCount: number; characters: Set<string> }
  >();
  for (const cut of report.cuts) {
    const entry = byScene.get(cut.sceneNumber) ?? {
      heading: cut.sceneHeading,
      texts: [],
      cutCount: 0,
      dialogueCount: 0,
      characters: new Set<string>(),
    };
    entry.cutCount += 1;
    entry.dialogueCount += cut.dialogues.length;
    if (cut.actionText.trim()) entry.texts.push(cut.actionText);
    for (const dialogue of cut.dialogues) entry.texts.push(dialogue.text);
    for (const id of cut.characterIds) entry.characters.add(id);
    byScene.set(cut.sceneNumber, entry);
  }
  return Object.freeze(
    [...byScene.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([sceneNumber, entry]) => {
        const text = [entry.heading ?? "", ...entry.texts].join("\n");
        const suggestion = suggestSceneTags(text, {
          dialogueCount: entry.dialogueCount,
          characterCount: entry.characters.size,
        });
        return Object.freeze({
          key: `script-scene-${sceneNumber}`,
          sceneNumber,
          title: entry.heading?.trim() || `장면 ${sceneNumber}`,
          cutCount: entry.cutCount,
          tags: suggestion.tags,
          signals: suggestion.signals,
          confidence: suggestion.confidence,
        });
      }),
  );
}

/**
 * 장면 카드에 태그를 붙인다. 안내 문장(guide)은 작가가 쓴 내용이
 * 아니므로 판정 재료에서 뺀다.
 */
export function tagSceneCards(
  cards: readonly StructureSceneCard[],
): readonly TaggedScene[] {
  return Object.freeze(
    cards.map((card) => {
      const text = [card.title, card.goal, card.conflict, card.turn]
        .filter((value) => value.trim().length > 0)
        .join("\n");
      const suggestion = suggestSceneTags(text, {
        characterCount: card.characterIds.length,
      });
      return Object.freeze({
        key: card.id,
        sceneNumber: card.sceneNumber,
        title: card.title,
        cutCount: null,
        tags: suggestion.tags,
        signals: suggestion.signals,
        confidence: suggestion.confidence,
      });
    }),
  );
}

/** 작가가 고친 태그를 적용한다. 고친 장면은 manual로 표시된다. */
export function overrideSceneTag(
  tagged: readonly TaggedScene[],
  key: string,
  patch: Partial<Pick<SceneTagSet, "emotion" | "mood" | "shot">>,
): readonly TaggedScene[] {
  return Object.freeze(
    tagged.map((scene) =>
      scene.key === key
        ? Object.freeze({
            ...scene,
            tags: Object.freeze({ ...scene.tags, ...patch, source: "manual" as const }),
          })
        : scene,
    ),
  );
}

/**
 * 자동 태깅을 다시 돌린 결과에 이전 수동 태그를 되얹는다.
 * 같은 key의 manual 태그는 자동 결과보다 우선한다.
 */
export function mergeTagOverrides(
  auto: readonly TaggedScene[],
  previous: readonly TaggedScene[],
): readonly TaggedScene[] {
  const manual = new Map(
    previous
      .filter((scene) => scene.tags.source === "manual")
      .map((scene) => [scene.key, scene.tags] as const),
  );
  if (manual.size === 0) return auto;
  return Object.freeze(
    auto.map((scene) => {
      const kept = manual.get(scene.key);
      return kept ? Object.freeze({ ...scene, tags: kept }) : scene;
    }),
  );
}

export interface BatchGenerationEntry {
  readonly key: string;
  readonly sceneNumber: number;
  readonly title: string;
  readonly emotion: SceneEmotion;
  readonly mood: SceneMood;
  readonly shot: SceneShotType;
  /** 생성 단위 수. 대본 기반이면 컷 수, 카드 기반이면 1. */
  readonly units: number;
  readonly unitKind: "cut" | "scene";
  /** 태그와 제목만으로 만든 프롬프트 씨앗. 없는 묘사는 넣지 않는다. */
  readonly promptSeed: string;
}

export interface BatchGenerationPlan {
  readonly entries: readonly BatchGenerationEntry[];
  readonly sceneCount: number;
  readonly totalUnits: number;
  readonly byShot: Readonly<Partial<Record<SceneShotType, number>>>;
  /** 호출자가 넘긴 단위당 크레딧. 없으면 null. */
  readonly unitCredit: number | null;
  /** 단가가 있을 때만 계산한다. 없으면 null — 견적을 지어내지 않는다. */
  readonly totalCredit: number | null;
}

/**
 * 태그 붙은 장면을 일괄 생성 견적 입력으로 묶는다.
 * 승인 게이트·실제 생성은 호출자 몫이고, 여기는 단위 집계까지만 한다.
 */
export function buildBatchGenerationPlan(
  tagged: readonly TaggedScene[],
  options: {
    readonly unitCredit?: number | null;
    readonly onlyKeys?: readonly string[];
  } = {},
): BatchGenerationPlan {
  const only = options.onlyKeys ? new Set(options.onlyKeys) : null;
  const selected = only ? tagged.filter((scene) => only.has(scene.key)) : tagged;
  const entries = selected.map((scene) =>
    Object.freeze({
      key: scene.key,
      sceneNumber: scene.sceneNumber,
      title: scene.title,
      emotion: scene.tags.emotion,
      mood: scene.tags.mood,
      shot: scene.tags.shot,
      units: scene.cutCount ?? 1,
      unitKind: scene.cutCount === null ? ("scene" as const) : ("cut" as const),
      promptSeed: `S#${scene.sceneNumber} ${scene.title} · ${SCENE_EMOTION_LABELS[scene.tags.emotion]} · ${SCENE_MOOD_LABELS[scene.tags.mood]} · ${SCENE_SHOT_LABELS[scene.tags.shot]}`,
    }),
  );
  const byShot: Partial<Record<SceneShotType, number>> = {};
  let totalUnits = 0;
  for (const entry of entries) {
    byShot[entry.shot] = (byShot[entry.shot] ?? 0) + entry.units;
    totalUnits += entry.units;
  }
  const unitCredit =
    typeof options.unitCredit === "number" && options.unitCredit >= 0
      ? options.unitCredit
      : null;
  return Object.freeze({
    entries: Object.freeze(entries),
    sceneCount: entries.length,
    totalUnits,
    byShot: Object.freeze(byShot),
    unitCredit,
    totalCredit: unitCredit === null ? null : unitCredit * totalUnits,
  });
}
