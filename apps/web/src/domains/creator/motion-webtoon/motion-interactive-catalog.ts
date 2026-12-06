/**
 * 모션 웹툰 인터랙티브 연출 카탈로그 (오디오 무드·SFX 규칙·다국어 보이스 톤·샘플 프리뷰).
 *
 * 순수 데이터 정의만 보관하며 외부 네트워크 호출이나 저장소 쓰기를 하지 않는다.
 */

import {
  defaultCutBgmCue,
  defaultCutDirection,
  sceneMoodToBgmMood,
  type MotionEpisode,
  type MotionSceneMood,
} from "./motion-webtoon-model";

export type InteractiveSfxKind =
  | "heartbeat-soft"
  | "heartbeat-pulse"
  | "heavy-impact"
  | "rain-ambience"
  | "bell-chime"
  | "wind-whoosh"
  | "sparkle-chime";

export type DubbingLocale = "ko" | "en" | "ja";

export type DubbingVoiceToneId =
  | "warm-narrator"
  | "bright-lead"
  | "tense-whisper"
  | "heroic-action"
  | "melancholic-soft"
  | "mysterious-calm";

export interface BgmMoodPalette {
  readonly sceneMood: MotionSceneMood;
  readonly bgmEngineMood: ReturnType<typeof sceneMoodToBgmMood>;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly baseBpm: number;
  readonly musicalKey: string;
  readonly instrumentPaletteKo: readonly string[];
  readonly instrumentPaletteEn: readonly string[];
  readonly baseCrossfadeSeconds: number;
}

export interface SfxTriggerRule {
  readonly kind: InteractiveSfxKind;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly tokens: readonly string[];
  readonly durationSeconds: number;
  readonly gainDb: number;
  readonly moodBias?: MotionSceneMood;
}

export interface DubbingVoiceTonePreset {
  readonly id: DubbingVoiceToneId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly labelJa: string;
  readonly baseRate: number;
  readonly pitchSemitones: number;
  readonly providerVoices: Readonly<
    Record<DubbingLocale, { readonly elevenlabs: string; readonly deepgram: string; readonly geminiTts: string }>
  >;
}

export const BGM_MOOD_PALETTES: Readonly<Record<MotionSceneMood, BgmMoodPalette>> = {
  battle: {
    sceneMood: "battle",
    bgmEngineMood: sceneMoodToBgmMood("battle"),
    labelKo: "격돌 액션",
    labelEn: "Action Clash",
    baseBpm: 146,
    musicalKey: "D minor",
    instrumentPaletteKo: ["타악 앙상블", "저음 스트링", "브라스 스웰"],
    instrumentPaletteEn: ["Percussion ensemble", "Low strings", "Brass swell"],
    baseCrossfadeSeconds: 0.7,
  },
  tension: {
    sceneMood: "tension",
    bgmEngineMood: sceneMoodToBgmMood("tension"),
    labelKo: "긴박한 대치",
    labelEn: "Tight Suspense",
    baseBpm: 118,
    musicalKey: "F# minor",
    instrumentPaletteKo: ["펄스 베이스", "트레몰로 바이올린", "메탈릭 틱"],
    instrumentPaletteEn: ["Pulse bass", "Tremolo violin", "Metallic tick"],
    baseCrossfadeSeconds: 1.0,
  },
  romance: {
    sceneMood: "romance",
    bgmEngineMood: sceneMoodToBgmMood("romance"),
    labelKo: "설레는 서정",
    labelEn: "Warm Romance",
    baseBpm: 76,
    musicalKey: "G major",
    instrumentPaletteKo: ["어쿠스틱 피아노", "따뜻한 현악 패드", "나일론 기타"],
    instrumentPaletteEn: ["Acoustic piano", "Warm string pad", "Nylon guitar"],
    baseCrossfadeSeconds: 2.1,
  },
  daily: {
    sceneMood: "daily",
    bgmEngineMood: sceneMoodToBgmMood("daily"),
    labelKo: "잔잔한 일상",
    labelEn: "Calm Slice of Life",
    baseBpm: 98,
    musicalKey: "C major",
    instrumentPaletteKo: ["마림바", "어쿠스틱 기타", "브러시 드럼"],
    instrumentPaletteEn: ["Marimba", "Acoustic guitar", "Brush drums"],
    baseCrossfadeSeconds: 1.8,
  },
  sad: {
    sceneMood: "sad",
    bgmEngineMood: sceneMoodToBgmMood("sad"),
    labelKo: "애틋한 여운",
    labelEn: "Tender Melancholy",
    baseBpm: 66,
    musicalKey: "A minor",
    instrumentPaletteKo: ["솔로 첼로", "펠트 피아노", "잔향 앰비언스"],
    instrumentPaletteEn: ["Solo cello", "Felt piano", "Ambient reverb"],
    baseCrossfadeSeconds: 2.4,
  },
  mystery: {
    sceneMood: "mystery",
    bgmEngineMood: sceneMoodToBgmMood("mystery"),
    labelKo: "깊은 미스터리",
    labelEn: "Deep Mystery",
    baseBpm: 88,
    musicalKey: "E minor",
    instrumentPaletteKo: ["오르골", "피치카토 현악", "유리 하모니카"],
    instrumentPaletteEn: ["Music box", "Pizzicato strings", "Glass harmonica"],
    baseCrossfadeSeconds: 1.9,
  },
  comedy: {
    sceneMood: "comedy",
    bgmEngineMood: sceneMoodToBgmMood("comedy"),
    labelKo: "경쾌한 활력",
    labelEn: "Playful Energy",
    baseBpm: 126,
    musicalKey: "Bb major",
    instrumentPaletteKo: ["피치카토", "우드블록", "일렉 피아노"],
    instrumentPaletteEn: ["Pizzicato", "Woodblock", "Electric piano"],
    baseCrossfadeSeconds: 1.1,
  },
  horror: {
    sceneMood: "horror",
    bgmEngineMood: sceneMoodToBgmMood("horror"),
    labelKo: "서늘한 공포",
    labelEn: "Chilling Dread",
    baseBpm: 72,
    musicalKey: "C# minor",
    instrumentPaletteKo: ["서브 드론", "불협화음 현악", "속삭임 텍스처"],
    instrumentPaletteEn: ["Sub drone", "Dissonant strings", "Whisper texture"],
    baseCrossfadeSeconds: 1.3,
  },
};

export const SFX_TRIGGER_RULES: readonly SfxTriggerRule[] = [
  {
    kind: "heartbeat-pulse",
    labelKo: "심장박동",
    labelEn: "Heartbeat Pulse",
    tokens: ["심장박동", "심장이", "심장", "쿵쾅", "숨이 막", "heartbeat", "pounding heart"],
    durationSeconds: 1.6,
    gainDb: -7,
    moodBias: "tension",
  },
  {
    kind: "heartbeat-soft",
    labelKo: "두근",
    labelEn: "Soft Heartbeat",
    tokens: ["두근두근", "두근", "설레", "심쿵", "flutter", "thump"],
    durationSeconds: 1.1,
    gainDb: -9,
    moodBias: "romance",
  },
  {
    kind: "heavy-impact",
    labelKo: "콰앙!",
    labelEn: "Heavy Impact",
    tokens: ["콰앙!", "콰앙", "쾅!", "쾅", "쿵!", "폭발", "충돌", "부딪", "boom", "crash", "bang"],
    durationSeconds: 1.4,
    gainDb: -5,
    moodBias: "battle",
  },
  {
    kind: "rain-ambience",
    labelKo: "빗소리",
    labelEn: "Rain Ambience",
    tokens: ["빗소리", "장대비", "소나기", "비가 내", "빗속", "우산", "rain", "downpour", "drizzle"],
    durationSeconds: 3.2,
    gainDb: -12,
    moodBias: "sad",
  },
  {
    kind: "bell-chime",
    labelKo: "종소리",
    labelEn: "Bell Chime",
    tokens: ["종소리", "종이 울", "차임", "땡그랑", "학교 종", "bell", "chime"],
    durationSeconds: 2.0,
    gainDb: -10,
    moodBias: "mystery",
  },
  {
    kind: "wind-whoosh",
    labelKo: "바람 스침",
    labelEn: "Wind Whoosh",
    tokens: ["휘잉", "바람이", "돌풍", "스쳐", "whoosh", "gust"],
    durationSeconds: 1.5,
    gainDb: -11,
  },
  {
    kind: "sparkle-chime",
    labelKo: "반짝임",
    labelEn: "Starlight Chime",
    tokens: ["반짝", "환하게", "축하", "해냈어", "sparkle", "shine"],
    durationSeconds: 1.2,
    gainDb: -10,
    moodBias: "comedy",
  },
];

export const DUBBING_VOICE_TONE_PRESETS: readonly DubbingVoiceTonePreset[] = [
  {
    id: "warm-narrator",
    labelKo: "차분한 내레이션",
    labelEn: "Calm Narration",
    labelJa: "落ち着いたナレーション",
    baseRate: 0.96,
    pitchSemitones: 0,
    providerVoices: {
      ko: { elevenlabs: "kr-warm-storyteller", deepgram: "aura-ko-calm", geminiTts: "Kore" },
      en: { elevenlabs: "en-warm-narrator", deepgram: "aura-2-thalia-en", geminiTts: "Kore" },
      ja: { elevenlabs: "ja-calm-narrator", deepgram: "aura-ja-calm", geminiTts: "Leda" },
    },
  },
  {
    id: "bright-lead",
    labelKo: "밝은 주연 톤",
    labelEn: "Bright Lead",
    labelJa: "明るい主人公トーン",
    baseRate: 1.05,
    pitchSemitones: 2,
    providerVoices: {
      ko: { elevenlabs: "kr-bright-lead", deepgram: "aura-ko-bright", geminiTts: "Puck" },
      en: { elevenlabs: "en-bright-lead", deepgram: "aura-2-asteria-en", geminiTts: "Puck" },
      ja: { elevenlabs: "ja-bright-lead", deepgram: "aura-ja-bright", geminiTts: "Aoede" },
    },
  },
  {
    id: "tense-whisper",
    labelKo: "긴박한 속삭임",
    labelEn: "Tense Whisper",
    labelJa: "緊迫したささやき",
    baseRate: 1.08,
    pitchSemitones: -2,
    providerVoices: {
      ko: { elevenlabs: "kr-suspense-low", deepgram: "aura-ko-tense", geminiTts: "Charon" },
      en: { elevenlabs: "en-suspense-low", deepgram: "aura-2-orion-en", geminiTts: "Charon" },
      ja: { elevenlabs: "ja-suspense-low", deepgram: "aura-ja-tense", geminiTts: "Charon" },
    },
  },
  {
    id: "heroic-action",
    labelKo: "역동적 액션 톤",
    labelEn: "Dynamic Action",
    labelJa: "力強いアクショントーン",
    baseRate: 1.12,
    pitchSemitones: 1,
    providerVoices: {
      ko: { elevenlabs: "kr-heroic-lead", deepgram: "aura-ko-bold", geminiTts: "Fenrir" },
      en: { elevenlabs: "en-heroic-lead", deepgram: "aura-2-apollo-en", geminiTts: "Fenrir" },
      ja: { elevenlabs: "ja-heroic-lead", deepgram: "aura-ja-bold", geminiTts: "Fenrir" },
    },
  },
  {
    id: "melancholic-soft",
    labelKo: "잔잔한 감정선",
    labelEn: "Soft Emotional",
    labelJa: "切ない感情トーン",
    baseRate: 0.88,
    pitchSemitones: -1,
    providerVoices: {
      ko: { elevenlabs: "kr-soft-drama", deepgram: "aura-ko-soft", geminiTts: "Zephyr" },
      en: { elevenlabs: "en-soft-drama", deepgram: "aura-2-luna-en", geminiTts: "Zephyr" },
      ja: { elevenlabs: "ja-soft-drama", deepgram: "aura-ja-soft", geminiTts: "Zephyr" },
    },
  },
  {
    id: "mysterious-calm",
    labelKo: "신비로운 저음",
    labelEn: "Mysterious Low",
    labelJa: "神秘的な低音",
    baseRate: 0.86,
    pitchSemitones: -3,
    providerVoices: {
      ko: { elevenlabs: "kr-mystic-deep", deepgram: "aura-ko-deep", geminiTts: "Orus" },
      en: { elevenlabs: "en-mystic-deep", deepgram: "aura-2-arcas-en", geminiTts: "Orus" },
      ja: { elevenlabs: "ja-mystic-deep", deepgram: "aura-ja-deep", geminiTts: "Orus" },
    },
  },
];

export const KNOWN_PHRASE_ADAPTATIONS: readonly {
  readonly match: string;
  readonly en: string;
  readonly ja: string;
}[] = [
  { match: "두근거려", en: "My heart is racing... today is the day I tell you.", ja: "ドキドキする…今日こそ気持ちを伝える日だ。" },
  { match: "고백하는 날", en: "My heart is pounding... today I confess.", ja: "胸が高鳴る…今日は告白する日だよ。" },
  { match: "조심해", en: "Watch out! Something is right behind you!", ja: "気をつけて！後ろに何かいる！" },
  { match: "해냈어", en: "I am so happy! We actually did it!", ja: "本当に嬉しい！私たちがやり遂げたんだ！" },
  { match: "빗소리", en: "Listen to the rain outside... do we open the door now?", ja: "雨音が聞こえる…今すぐ扉を開けるべき？" },
  { match: "종소리", en: "The bell just rang. There is no turning back now.", ja: "鐘の音が鳴った。もう後戻りはできない。" },
  { match: "콰앙", en: "Crash! Hold your ground, the wall is collapsing!", ja: "ドォォン！しっかり掴まって、壁が崩れる！" },
  { match: "심장박동", en: "My heartbeat will not slow down... who is standing there?", ja: "心臓の鼓動が止まらない…そこに立っているのは誰？" },
];

export const LOCALE_RATE_SCALE: Readonly<Record<DubbingLocale, number>> = {
  ko: 1.0,
  en: 0.96,
  ja: 1.04,
};

export const LOCALE_LABELS: Readonly<Record<DubbingLocale, string>> = {
  ko: "한국어 (KO)",
  en: "English (EN)",
  ja: "日本語 (JA)",
};

/** 컷이 아직 비어 있을 때 패널 미리보기 전용으로 쓰는 불변 시드 회차(저장소에 쓰지 않는다). */
export function createInteractivePreviewEpisode(source: MotionEpisode): MotionEpisode {
  if (source.cuts.length > 0) return source;
  const hero = source.characters[0] ?? {
    id: "preview-hero",
    nameKo: "주인공",
    nameEn: "Hero",
    presetId: "narrator" as const,
  };
  return {
    ...source,
    characters: source.characters.length > 0 ? source.characters : [hero],
    cuts: [
      {
        id: "preview-cut-1",
        imageUrl: "",
        altKo: "빗소리 내리는 옥상 문 앞",
        altEn: "Rainy rooftop door",
        direction: { ...defaultCutDirection(), cameraMove: "zoom-in", durationSeconds: 6, intensity: 0.6 },
        transitionIn: "fade",
        bgm: { ...defaultCutBgmCue(), sceneMood: "romance" },
        dialogues: [
          { id: "preview-dlg-1", characterId: hero.id, startOffsetSeconds: 0.5, text: "두근거려… 빗소리 너머로 종소리가 들려." },
        ],
      },
      {
        id: "preview-cut-2",
        imageUrl: "",
        altKo: "갑작스러운 충격과 긴장",
        altEn: "Sudden impact and tension",
        direction: { ...defaultCutDirection(), cameraMove: "shake", durationSeconds: 5, intensity: 0.85 },
        transitionIn: "flash",
        bgm: { ...defaultCutBgmCue(), sceneMood: "battle" },
        dialogues: [
          { id: "preview-dlg-2", characterId: hero.id, startOffsetSeconds: 0.4, text: "콰앙! 조심해, 심장박동이 멈추지 않아!" },
        ],
      },
    ],
  };
}
