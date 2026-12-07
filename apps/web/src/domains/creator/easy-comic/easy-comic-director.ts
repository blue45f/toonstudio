/**
 * 쉬운 웹툰 제작실 디렉터 엔진 — 감정 기반 연출 추천, 한 줄 스토리 자동 콘티 조립,
 * 포맷 전환·패널 편집 상태 연산, PNG·SVG·JSON 내보내기 및 예고편·프로 에디터 연결.
 */

import {
  cloneDefaultEasyComicCharacters,
  EASY_COMIC_DEFAULT_CHARACTERS,
  getEasyComicFormat,
  type EasyComicBackgroundId,
  type EasyComicBubbleStyleId,
  type EasyComicCharacter,
  type EasyComicEffectId,
  type EasyComicEmotionId,
  type EasyComicExpressionId,
  type EasyComicFormatId,
  type EasyComicGenreId,
  type EasyComicPanel,
  type EasyComicPoseId,
  type EasyComicProject,
  type EasyComicPromptItem,
  type EasyComicShotAngleId,
} from "./easy-comic-catalog";
import {
  getEasyComicVfxPreset,
  type EasyComicVfxId,
} from "./easy-comic-vfx";
import {
  clampNumber,
  computeSmartBubbleLayout,
  computeSpeakerMouthAnchor,
  escapeSvgText,
  renderComicPanelSvg,
  wrapKoreanDialogue,
  type Point2D,
  type SmartBubbleLayout,
} from "./easy-comic-svg-renderer";

export {
  computeSmartBubbleLayout,
  computeSpeakerMouthAnchor,
  renderComicPanelSvg,
  wrapKoreanDialogue,
  type Point2D,
  type SmartBubbleLayout,
};

export interface EmotionDirectionRecommendation {
  readonly emotion: EasyComicEmotionId;
  readonly labelKo: string;
  readonly effect: EasyComicEffectId;
  readonly recommendedVfxId: EasyComicVfxId;
  readonly sfxText: string;
  readonly recommendedExpression: EasyComicExpressionId;
  readonly recommendedBubbleStyle: EasyComicBubbleStyleId;
  readonly bgmMood: string;
  readonly reasonKo: string;
}

export interface AssembleStoryInput {
  readonly premise: string;
  readonly genre: EasyComicGenreId;
  readonly formatId: EasyComicFormatId;
  readonly title?: string;
  readonly characters?: readonly EasyComicCharacter[];
}

interface EmotionRule {
  readonly emotion: EasyComicEmotionId;
  readonly labelKo: string;
  readonly keywords: readonly string[];
  readonly effect: EasyComicEffectId;
  readonly recommendedVfxId: EasyComicVfxId;
  readonly sfxText: string;
  readonly recommendedExpression: EasyComicExpressionId;
  readonly recommendedBubbleStyle: EasyComicBubbleStyleId;
  readonly bgmMood: string;
  readonly reasonKo: string;
}

const EMOTION_RULES: readonly EmotionRule[] = Object.freeze([
  {
    emotion: "shock",
    labelKo: "깜짝 반전",
    keywords: ["뭐?!", "설마", "진짜?!", "말도 안 돼", "헉", "깜짝", "충격", "어?!", "앗", "갑자기", "세상에", "?!"],
    effect: "speedlines",
    recommendedVfxId: "action-speedlines",
    sfxText: "번쩍",
    recommendedExpression: "shock",
    recommendedBubbleStyle: "shout",
    bgmMood: "긴박한 신스 브라스",
    reasonKo: "놀람·반전 어휘가 감지돼 집중선과 '번쩍' 효과음을 추천했어요.",
  },
  {
    emotion: "anger",
    labelKo: "단호한 분노",
    keywords: ["화나", "짜증", "당장", "그만", "뭐라고", "절대", "용서", "열받", "안 돼!", "치워", "!!"],
    effect: "anger-vein",
    recommendedVfxId: "action-speedlines",
    sfxText: "콰앙!",
    recommendedExpression: "angry",
    recommendedBubbleStyle: "shout",
    bgmMood: "강렬한 드럼 타격",
    reasonKo: "강한 항의·충돌 표현이 있어 분노 마크와 '콰앙!' 스탬프를 맞췄어요.",
  },
  {
    emotion: "flutter",
    labelKo: "두근 설렘",
    keywords: ["두근", "설레", "좋아", "고백", "심장", "빨개", "손잡", "기다렸", "사랑", "반했", "떨려", "데이트"],
    effect: "bloom-hearts",
    recommendedVfxId: "sakura-petals",
    sfxText: "두근",
    recommendedExpression: "flutter",
    recommendedBubbleStyle: "speech",
    bgmMood: "어쿠스틱 기타 설렘",
    reasonKo: "호감과 두근거림이 담긴 대사라 하트 효과와 '두근' 효과음을 연결했어요.",
  },
  {
    emotion: "tension",
    labelKo: "긴장·서스펜스",
    keywords: ["조심", "누군가", "비밀", "그림자", "사라졌", "위험", "뒤돌", "들렸", "추격", "잠깐", "목소리", "수상"],
    effect: "gloom-lines",
    recommendedVfxId: "noir-halftone",
    sfxText: "덜덜",
    recommendedExpression: "determined",
    recommendedBubbleStyle: "whisper",
    bgmMood: "긴장감 있는 저음 현악",
    reasonKo: "수상함·긴장 키워드가 있어 세로선 음영과 '덜덜' 효과음을 골랐어요.",
  },
  {
    emotion: "comic",
    labelKo: "유쾌한 개그",
    keywords: ["ㅋㅋ", "헐", "망했", "지각", "배고파", "어이없", "장난", "실화", "또", "마감", "늦잠", "커피", "허당"],
    effect: "sweat",
    recommendedVfxId: "none",
    sfxText: "스윽",
    recommendedExpression: "flustered",
    recommendedBubbleStyle: "speech",
    bgmMood: "경쾌한 피치카토 일상",
    reasonKo: "일상 코믹·당황 포인트에 맞춰 식은땀과 '스윽' 효과음을 배치했어요.",
  },
  {
    emotion: "warmth",
    labelKo: "따뜻한 위로",
    keywords: ["고마워", "괜찮아", "함께", "수고", "다행", "응원", "미소", "위로", "잘했어", "천천히", "괜찮을"],
    effect: "sparkles",
    recommendedVfxId: "golden-bokeh",
    sfxText: "탁!",
    recommendedExpression: "bright",
    recommendedBubbleStyle: "speech",
    bgmMood: "서정적 피아노 위로",
    reasonKo: "다정한 격려가 느껴져 반짝임 효과와 따뜻한 피아노 무드를 맞췄어요.",
  },
]);

/** 한국어 대사를 분석해 어울리는 효과선·한국어 SFX·표정·말풍선·BGM 무드를 추천한다. */
export function recommendEmotionDirection(
  dialogue: string,
  fallbackEmotion: EasyComicEmotionId = "warmth",
): EmotionDirectionRecommendation {
  const normalized = dialogue.trim().toLowerCase();
  let bestRule: EmotionRule | null = null;
  let bestScore = 0;

  for (const rule of EMOTION_RULES) {
    let score = 0;
    for (const keyword of rule.keywords) {
      if (normalized.includes(keyword.toLowerCase())) {
        score += keyword.length >= 2 ? 2 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestRule = rule;
    }
  }

  const chosen = bestRule
    ?? EMOTION_RULES.find((rule) => rule.emotion === fallbackEmotion)
    ?? EMOTION_RULES[EMOTION_RULES.length - 1]!;

  return {
    emotion: chosen.emotion,
    labelKo: chosen.labelKo,
    effect: chosen.effect,
    recommendedVfxId: chosen.recommendedVfxId,
    sfxText: chosen.sfxText,
    recommendedExpression: chosen.recommendedExpression,
    recommendedBubbleStyle: chosen.recommendedBubbleStyle,
    bgmMood: chosen.bgmMood,
    reasonKo: chosen.reasonKo,
  };
}

function inferBackgroundFromPremise(premise: string, genre: EasyComicGenreId): EasyComicBackgroundId {
  const text = premise.trim();
  if (/카페|커피|라떼|디저트/u.test(text)) return "warm-cafe";
  if (/교실|학교|수업|동아리|칠판/u.test(text)) return "classroom";
  if (/옥상|노을|석양|바람/u.test(text)) return "sunset-rooftop";
  if (/골목|밤|추격|미스터리|단서|범인/u.test(text)) return "night-alley";
  if (/작업실|마감|웹툰|책상|그림/u.test(text)) return "atelier-desk";
  if (/궁|황실|기사|마법|왕국|영애|회귀/u.test(text)) return "palace-hall";
  if (/지하철|출근|퇴근|전철/u.test(text)) return "subway-car";
  if (/비|우산|정류장|버스/u.test(text)) return "rainy-bus-stop";

  switch (genre) {
    case "romance":
      return "sunset-rooftop";
    case "fantasy":
      return "palace-hall";
    case "thriller":
      return "night-alley";
    case "comedy":
      return "warm-cafe";
    case "daily":
    default:
      return "atelier-desk";
  }
}

interface StoryBeatScript {
  readonly caption: string;
  readonly dialogue: string;
  readonly speaker: "left" | "center" | "right";
  readonly shotAngle: EasyComicShotAngleId;
  readonly leadPose: EasyComicPoseId;
  readonly partnerPose: EasyComicPoseId;
  readonly leadExpression?: EasyComicExpressionId;
  readonly partnerExpression?: EasyComicExpressionId;
  readonly bubbleStyleOverride?: EasyComicBubbleStyleId;
  readonly fallbackEmotion: EasyComicEmotionId;
  readonly soloLead?: boolean;
}

function buildBeatScripts(
  premise: string,
  genre: EasyComicGenreId,
  leadName: string,
  partnerName: string,
  count: number,
): readonly StoryBeatScript[] {
  const topic = premise.trim() || "지각 위기 아침에 단골 카페에서 마주친 두 사람";
  const shortTopic = topic.length > 22 ? `${topic.slice(0, 22)}…` : topic;

  if (count === 2) {
    return [
      {
        caption: "도입 질문",
        dialogue: `${shortTopic}, 오늘 정말 해낼 수 있을까?`,
        speaker: "left",
        shotAngle: "bust",
        leadPose: "think",
        partnerPose: "stand",
        fallbackEmotion: genre === "thriller" ? "tension" : "comic",
      },
      {
        caption: "반전 한 줄",
        dialogue: genre === "romance"
          ? `당연하지, ${leadName}! 사실 나도 아까부터 두근거렸어.`
          : `뭐?! 벌써 시작됐다고? 지금 바로 뛰어!`,
        speaker: "right",
        shotAngle: "closeup",
        leadPose: "startled",
        partnerPose: "point",
        fallbackEmotion: genre === "romance" ? "flutter" : "shock",
      },
    ];
  }

  const baseSix: readonly StoryBeatScript[] = [
    {
      caption: "오프닝 · 상황 제시",
      dialogue: `${shortTopic}! 오늘따라 예감이 남달라.`,
      speaker: "left",
      shotAngle: "full",
      leadPose: "wave",
      partnerPose: "stand",
      fallbackEmotion: "warmth",
    },
    {
      caption: "전개 · 뜻밖의 변수",
      dialogue: genre === "romance"
        ? `잠깐, ${leadName}… 방금 나랑 눈 마주친 거 맞지? 두근거리네.`
        : genre === "thriller"
          ? `조심해! 저 골목 뒤에 누군가 그림자가 스쳤어.`
          : `헐, 잠깐만! 준비해 둔 메모가 몽땅 사라졌어!`,
      speaker: "right",
      shotAngle: "bust",
      leadPose: "startled",
      partnerPose: "point",
      fallbackEmotion: genre === "romance" ? "flutter" : genre === "thriller" ? "tension" : "comic",
    },
    {
      caption: "위기 · 감정의 고조",
      dialogue: genre === "romance"
        ? `설마 지금 고백하려는 건 아니지?! 심장이 멈출 것 같아!`
        : genre === "fantasy"
          ? `뭐?! 이 문양이 깨어나면 회랑 전체가 흔들린다고?!`
          : `진짜?! 마감까지 딱 십 분 남았는데 어떡해?!`,
      speaker: "left",
      shotAngle: "closeup",
      leadPose: "startled",
      partnerPose: "arms-crossed",
      fallbackEmotion: "shock",
      soloLead: true,
    },
    {
      caption: "전환 · 결심의 순간",
      dialogue: genre === "thriller"
        ? `괜찮아, ${partnerName}. 우리가 먼저 비밀을 밝혀내면 돼.`
        : `그만 당황하고 바로 해 보자! 함께라면 분명 괜찮아.`,
      speaker: "center",
      shotAngle: "low-angle",
      leadPose: "point",
      partnerPose: "stand",
      leadExpression: "determined",
      fallbackEmotion: "warmth",
      soloLead: true,
    },
    {
      caption: "클라이맥스 · 호흡 맞추기",
      dialogue: genre === "romance"
        ? `고마워, ${leadName}. 다음에도 노을 질 때 같이 걷자.`
        : `완벽해! 이 장면 하나면 독자들도 단번에 빠져들 거야!`,
      speaker: "right",
      shotAngle: "bust",
      leadPose: "heart",
      partnerPose: "wave",
      fallbackEmotion: genre === "romance" ? "flutter" : "warmth",
    },
    {
      caption: "엔딩 여운",
      dialogue: `그렇게 '${shortTopic}'의 진짜 이야기가 막을 열었다.`,
      speaker: "center",
      shotAngle: "full",
      leadPose: "wave",
      partnerPose: "heart",
      bubbleStyleOverride: "narration",
      fallbackEmotion: "warmth",
    },
  ];

  if (count === 4) {
    return [baseSix[0]!, baseSix[1]!, baseSix[2]!, baseSix[4]!];
  }
  return baseSix.slice(0, count);
}

/** 3단계 AI 크레딧 캐스케이드에 바로 전달할 수 있는 컷별 구조화 프롬프트를 생성한다. */
export function buildEasyComicPromptBundle(project: EasyComicProject): readonly EasyComicPromptItem[] {
  const charMap = new Map(project.characters.map((character) => [character.id, character]));
  return project.panels.map((panel, index) => {
    const castNames = panel.cast
      .map((slot) => {
        const c = charMap.get(slot.characterId);
        return c ? `${c.name}(${c.hairStyle}, ${c.accessory}, ${slot.expression}, ${slot.pose})` : slot.characterId;
      })
      .join(", ");
    const shotSummary = `${index + 1}컷 · ${panel.caption || "장면"} · ${panel.shotAngle}`;
    return {
      panelIndex: index + 1,
      shotSummary,
      consistencyTag: `cast:${panel.cast.map((s) => s.characterId).join("+")}`,
      positivePrompt: `Korean webtoon panel, ${panel.backgroundId} background, ${panel.shotAngle} shot, cast [${castNames}], mood ${panel.emotion}, effect ${panel.effect}${panel.vfxId && panel.vfxId !== "none" ? `, vfx ${panel.vfxId}` : ""}, clean ink lineart, warm editorial color script`,
    };
  });
}

/** 한 줄 아이디어와 장르·포맷으로 다컷 웹툰 초안을 오프라인 즉시 조립한다. */
export function assembleStoryToComic(input: AssembleStoryInput): EasyComicProject {
  const format = getEasyComicFormat(input.formatId);
  const characters = input.characters?.length
    ? input.characters.map((character) => ({ ...character }))
    : cloneDefaultEasyComicCharacters();
  const lead = characters[0] ?? EASY_COMIC_DEFAULT_CHARACTERS[0]!;
  const partner = characters[1] ?? EASY_COMIC_DEFAULT_CHARACTERS[1]!;

  const primaryBg = inferBackgroundFromPremise(input.premise, input.genre);
  const secondaryBg: EasyComicBackgroundId = primaryBg === "warm-cafe"
    ? "sunset-rooftop"
    : primaryBg === "classroom"
      ? "sunset-rooftop"
      : primaryBg === "night-alley"
        ? "rainy-bus-stop"
        : primaryBg === "palace-hall"
          ? "night-alley"
          : "warm-cafe";

  const scripts = buildBeatScripts(input.premise, input.genre, lead.name, partner.name, format.defaultPanelCount);

  const panels: EasyComicPanel[] = scripts.map((beat, index) => {
    const rec = recommendEmotionDirection(beat.dialogue, beat.fallbackEmotion);
    const cast = beat.soloLead
      ? [
          {
            characterId: lead.id,
            slot: "center" as const,
            expression: beat.leadExpression ?? rec.recommendedExpression,
            pose: beat.leadPose,
          },
        ]
      : [
          {
            characterId: lead.id,
            slot: "left" as const,
            expression: beat.speaker === "left"
              ? (beat.leadExpression ?? rec.recommendedExpression)
              : (beat.leadExpression ?? "bright"),
            pose: beat.leadPose,
          },
          {
            characterId: partner.id,
            slot: "right" as const,
            expression: beat.speaker === "right"
              ? (beat.partnerExpression ?? rec.recommendedExpression)
              : (beat.partnerExpression ?? "calm"),
            pose: beat.partnerPose,
          },
        ];

    const backgroundId = index === scripts.length - 1 && scripts.length >= 4 ? secondaryBg : primaryBg;
    const vfxId: EasyComicVfxId = backgroundId === "rainy-bus-stop"
      ? "rain-streaks"
      : backgroundId === "sunset-rooftop"
        ? "golden-bokeh"
        : backgroundId === "night-alley"
          ? "noir-halftone"
          : rec.recommendedVfxId;
    const vfxIntensity = vfxId === "none" ? 65 : getEasyComicVfxPreset(vfxId).defaultIntensity;

    return {
      id: `panel-${index + 1}`,
      caption: beat.caption,
      backgroundId,
      shotAngle: beat.shotAngle,
      cast,
      bubble: {
        id: `bubble-${index + 1}`,
        text: beat.dialogue,
        style: beat.bubbleStyleOverride ?? rec.recommendedBubbleStyle,
        speakerSlot: beat.soloLead ? "center" : beat.speaker,
        offsetX: 0,
        offsetY: 0,
      },
      effect: rec.effect,
      vfxId,
      vfxIntensity,
      sfxText: rec.sfxText,
      bgmMood: rec.bgmMood,
      emotion: rec.emotion,
    };
  });

  const cleanTitle = input.title?.trim()
    || (input.premise.trim() ? input.premise.trim().slice(0, 26) : "오늘의 3분 웹툰");

  const project: EasyComicProject = {
    id: `easy-comic-${input.formatId}`,
    title: cleanTitle,
    premise: input.premise.trim() || "마감 직전 단골 카페에서 벌어진 3분 웹툰 아이디어 회의",
    genre: input.genre,
    formatId: input.formatId,
    characters,
    panels,
  };

  return {
    ...project,
    promptBundle: buildEasyComicPromptBundle(project),
  };
}

export function createStarterEasyComicProject(formatId: EasyComicFormatId = "four-cut-grid"): EasyComicProject {
  return assembleStoryToComic({
    premise: "마감 10분 전 단골 카페에서 영감이 번쩍 떠오른 순간",
    genre: "daily",
    formatId,
    title: "카페 마감 10분 전",
  });
}

export function addComicPanel(project: EasyComicProject): EasyComicProject {
  const format = getEasyComicFormat(project.formatId);
  if (project.panels.length >= format.maxPanels) return project;
  const last = project.panels.at(-1);
  const nextIndex = project.panels.length + 1;
  const newPanel: EasyComicPanel = {
    id: `panel-${Date.now().toString(36)}-${nextIndex}`,
    caption: `새 장면 ${nextIndex}`,
    backgroundId: last?.backgroundId ?? "warm-cafe",
    shotAngle: "bust",
    cast: last?.cast.map((slot) => ({ ...slot })) ?? [
      { characterId: project.characters[0]?.id ?? "char-haneul", slot: "center", expression: "bright", pose: "wave" },
    ],
    bubble: {
      id: `bubble-${Date.now().toString(36)}-${nextIndex}`,
      text: "다음 장면에 이어질 대사를 적어 보세요!",
      style: "speech",
      speakerSlot: last?.bubble.speakerSlot ?? "center",
      offsetX: 0,
      offsetY: 0,
    },
    effect: "none",
    vfxId: "none",
    vfxIntensity: 65,
    sfxText: "",
    bgmMood: last?.bgmMood ?? "서정적 피아노 위로",
    emotion: "warmth",
  };
  const nextProject: EasyComicProject = { ...project, panels: [...project.panels, newPanel] };
  return { ...nextProject, promptBundle: buildEasyComicPromptBundle(nextProject) };
}

export function duplicateComicPanel(project: EasyComicProject, panelIndex: number): EasyComicProject {
  const format = getEasyComicFormat(project.formatId);
  if (project.panels.length >= format.maxPanels) return project;
  const source = project.panels[panelIndex];
  if (!source) return project;
  const stamp = `${Date.now().toString(36)}-${project.panels.length + 1}`;
  const clone: EasyComicPanel = {
    ...source,
    id: `panel-copy-${stamp}`,
    caption: `${source.caption} (복제)`,
    cast: source.cast.map((slot) => ({ ...slot })),
    bubble: { ...source.bubble, id: `bubble-copy-${stamp}` },
  };
  const panels = [...project.panels];
  panels.splice(panelIndex + 1, 0, clone);
  const nextProject: EasyComicProject = { ...project, panels };
  return { ...nextProject, promptBundle: buildEasyComicPromptBundle(nextProject) };
}

export function moveComicPanel(project: EasyComicProject, panelIndex: number, direction: -1 | 1): EasyComicProject {
  const target = panelIndex + direction;
  if (target < 0 || target >= project.panels.length) return project;
  const panels = [...project.panels];
  const current = panels[panelIndex];
  const neighbor = panels[target];
  if (!current || !neighbor) return project;
  panels[panelIndex] = neighbor;
  panels[target] = current;
  const nextProject: EasyComicProject = { ...project, panels };
  return { ...nextProject, promptBundle: buildEasyComicPromptBundle(nextProject) };
}

export function removeComicPanel(project: EasyComicProject, panelIndex: number): EasyComicProject {
  if (project.panels.length <= 1) return project;
  const panels = project.panels.filter((_, index) => index !== panelIndex);
  const nextProject: EasyComicProject = { ...project, panels };
  return { ...nextProject, promptBundle: buildEasyComicPromptBundle(nextProject) };
}

export function updateComicCharacter(
  project: EasyComicProject,
  characterId: string,
  patch: Partial<Pick<EasyComicCharacter, "name" | "hairColor" | "outfitColor" | "accessory" | "hairStyle">>,
): EasyComicProject {
  const characters = project.characters.map((character) =>
    character.id === characterId ? { ...character, ...patch } : character,
  );
  const nextProject: EasyComicProject = { ...project, characters };
  return { ...nextProject, promptBundle: buildEasyComicPromptBundle(nextProject) };
}

export function switchProjectFormat(project: EasyComicProject, formatId: EasyComicFormatId): EasyComicProject {
  const format = getEasyComicFormat(formatId);
  let panels = [...project.panels];
  if (panels.length > format.maxPanels) {
    panels = panels.slice(0, format.maxPanels);
  }
  const nextProject: EasyComicProject = { ...project, formatId, panels };
  return { ...nextProject, promptBundle: buildEasyComicPromptBundle(nextProject) };
}

/** 프로젝트 전체를 안정적인 JSON 문자열로 직렬화한다. */
export function exportEasyComicJson(project: EasyComicProject): string {
  return JSON.stringify(
    {
      schema: "toonstudio.easy-comic",
      exportedAt: new Date().toISOString(),
      project: { ...project, promptBundle: buildEasyComicPromptBundle(project) },
    },
    null,
    2,
  );
}

/** 웹툰 예고편 제작실(/showcase/promo)로 이어지는 안전한 링크를 생성한다. */
export function buildPromoHandoffUrl(project: EasyComicProject): string {
  const emotion = project.panels[0]?.emotion ?? "warmth";
  const hook = emotion === "shock" || emotion === "tension"
    ? "cliffhanger-0to3s"
    : emotion === "anger"
      ? "action-beat-drop"
      : emotion === "flutter"
        ? "character-voice-tease"
        : "worldview-lore-reveal";
  const params = new URLSearchParams({
    hook,
    quality: "1080",
    source: "easy-comic",
    title: project.title,
    panels: String(project.panels.length),
  });
  return `/showcase/promo?${params.toString()}`;
}

/** 전문 웹툰 에디터(/studio/new)로 넘기는 핸드오프 링크를 생성한다. */
export function buildProStudioHandoffUrl(project: EasyComicProject): string {
  const format = getEasyComicFormat(project.formatId);
  const params = new URLSearchParams({ lane: "storyboard", preset: format.studioPreset, title: project.title });
  return `/studio/new?${params.toString()}`;
}

const STRIP_PAD = 20;
const STRIP_GAP = 16;
const STRIP_HEADER_H = 54;

/** 모든 컷을 세로 스트립 한 장의 통합 SVG로 조립한다. */
export function renderComicStripSvg(project: EasyComicProject): string {
  const format = getEasyComicFormat(project.formatId);
  const totalWidth = format.panelWidth + STRIP_PAD * 2;
  const totalHeight = STRIP_HEADER_H + project.panels.length * (format.panelHeight + STRIP_GAP) + STRIP_PAD;

  const panelGroups = project.panels.map((panel, index) => {
    const svg = renderComicPanelSvg(panel, project.characters, project.formatId, index + 1);
    const inner = svg.replace(/^<svg[^>]*>/u, "").replace(/<\/svg>$/u, "");
    const y = STRIP_HEADER_H + index * (format.panelHeight + STRIP_GAP);
    return `<g transform="translate(${STRIP_PAD} ${y})">${inner}</g>`;
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}">`,
    `<rect x="0" y="0" width="${totalWidth}" height="${totalHeight}" fill="#FAF8F3"/>`,
    `<text x="${STRIP_PAD}" y="35" fill="#1F2421" font-family="Pretendard, 'Noto Sans KR', sans-serif" font-size="18" font-weight="800">${escapeSvgText(project.title)}</text>`,
    `<text x="${totalWidth - STRIP_PAD}" y="35" text-anchor="end" fill="#525954" font-family="Pretendard, 'Noto Sans KR', sans-serif" font-size="12" font-weight="600">${escapeSvgText(`${format.labelKo} · ${project.panels.length}컷`)}</text>`,
    ...panelGroups,
    `</svg>`,
  ].join("");
}

/** 클라이언트 브라우저에서 세로 스트립 PNG Blob을 렌더링해 다운로드할 수 있게 반환한다. */
export async function renderComicStripPngBlob(project: EasyComicProject): Promise<Blob> {
  const stripSvg = renderComicStripSvg(project);
  if (typeof document === "undefined" || typeof Image === "undefined") {
    return new Blob([stripSvg], { type: "image/svg+xml;charset=utf-8" });
  }
  const format = getEasyComicFormat(project.formatId);
  const width = format.panelWidth + STRIP_PAD * 2;
  const height = STRIP_HEADER_H + project.panels.length * (format.panelHeight + STRIP_GAP) + STRIP_PAD;
  const scale = clampNumber(2, 1, 2);

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new Blob([stripSvg], { type: "image/svg+xml;charset=utf-8" });

  const svgBlob = new Blob([stripSvg], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("SVG 이미지를 캔버스로 변환하지 못했어요."));
      img.src = objectUrl;
    });
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return png ?? svgBlob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
