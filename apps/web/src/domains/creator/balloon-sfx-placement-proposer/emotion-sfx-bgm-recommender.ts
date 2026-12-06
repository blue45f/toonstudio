import type { EmotionTone, SfxAccentStyle } from "./balloon-sfx-placement-engine";
import type { SmartBalloonKind } from "./smart-tail-anchor";

/**
 * 대사 감정·호흡 분석 및 컷 연출(효과선·한글 SFX 스탬프·BGM 무드) 추천 모듈.
 *
 * - 한국어·영어 대사의 어휘·문장부호·리듬을 분석해 6종 감정 비트(flutter, shock, anger, comic, tension, calm-warmth)와
 *   호흡(staccato / rapid / steady / lingering)을 결정론적으로 판별한다.
 * - 효과선 프리셋, 한글 SFX 스탬프(두근·콰앙!·번쩍·덜덜·스윽·탁!),
 *   StudioMusic 및 PromoSoundtrack과 바로 연동되는 BGM 무드 태그·브리프 패치를 생성한다.
 */

export const DIALOGUE_EMOTION_BEATS = ["flutter", "shock", "anger", "comic", "tension", "calm-warmth"] as const;
export type DialogueEmotionBeat = (typeof DIALOGUE_EMOTION_BEATS)[number];
export type DialoguePacing = "staccato" | "rapid" | "steady" | "lingering";

export type EffectLinePresetId =
  | "flutter-bokeh-rays" | "shock-flash-burst" | "anger-focus-speedlines"
  | "comic-snap-burst" | "tension-tremor-lines" | "calm-warm-halo";

export type EffectLinePattern =
  | "sparkle-rays" | "flash-burst" | "concentration-lines"
  | "comic-pop" | "vertical-dread-lines" | "soft-atmosphere";

export const KOREAN_SFX_STAMP_TEXTS = ["두근", "콰앙!", "번쩍", "덜덜", "스윽", "탁!"] as const;
export type KoreanSfxStampText = (typeof KOREAN_SFX_STAMP_TEXTS)[number];
export type SfxStampStyle = "pulse" | "impact" | "flash" | "tremor" | "whisper" | "pop";

/** @toonstudio/core/studio-music의 MUSIC_MOODS ID와 호환되는 BGM 무드 식별자. */
export type StudioMusicMoodId =
  | "romance" | "action" | "fantasy" | "thriller" | "healing" | "sad"
  | "comedy" | "epic" | "noir" | "youth" | "royal" | "regression"
  | "hunter" | "martial" | "horror" | "school" | "office" | "mystery";

export type StudioMusicIntensity = "subtle" | "balanced" | "cinematic";
export type StudioMusicArc = "steady" | "build" | "twist" | "resolve";
export type StudioMusicPurpose = "bgm" | "ost" | "opening" | "ending" | "trailer";
export type StudioMusicInstrumentId =
  | "piano" | "strings" | "guitar" | "synth" | "drums" | "brass"
  | "woodwind" | "bass" | "traditional" | "choir" | "bells" | "electronic";

/** PromoSoundtrack("ambient" | "pulse" | "suspense")과 1:1 호환되는 사운드트랙 스타일. */
export type PromoSoundtrackStyle = "ambient" | "pulse" | "suspense";

export interface EmotionBeatMeta {
  readonly beat: DialogueEmotionBeat; readonly labelKo: string; readonly labelEn: string;
  readonly defaultBalloonKind: SmartBalloonKind; readonly defaultEmotionTone: EmotionTone;
  readonly defaultPacing: DialoguePacing; readonly dramaticPriority: number;
}

export interface KoreanSfxStampRecommendation {
  readonly text: KoreanSfxStampText; readonly beat: DialogueEmotionBeat;
  readonly stampStyle: SfxStampStyle; readonly accentStyle: SfxAccentStyle;
  readonly fontSize: number; readonly rotationDeg: number; readonly letterSpacingEm: number;
  readonly colorOklch: string; readonly strokeOklch: string;
  readonly labelKo: string; readonly labelEn: string; readonly rationaleKo: string; readonly rationaleEn: string;
}

export interface EffectLinePresetRecommendation {
  readonly presetId: EffectLinePresetId; readonly beat: DialogueEmotionBeat; readonly pattern: EffectLinePattern;
  readonly labelKo: string; readonly labelEn: string;
  readonly lineCount: number; readonly innerRadiusRatio: number; readonly strokeWidthPx: number;
  readonly opacity: number; readonly angleDeg: number; readonly colorOklch: string; readonly seed: number;
  readonly rationaleKo: string; readonly rationaleEn: string;
}

export interface StudioMusicBriefPatch {
  readonly mood: StudioMusicMoodId; readonly purpose: StudioMusicPurpose; readonly bpm: number;
  readonly intensity: StudioMusicIntensity; readonly arc: StudioMusicArc;
  readonly instruments: readonly StudioMusicInstrumentId[];
}

export interface BgmMoodRecommendation {
  readonly beat: DialogueEmotionBeat; readonly studioMusicMoodId: StudioMusicMoodId;
  readonly alternateStudioMusicMoodIds: readonly StudioMusicMoodId[]; readonly promoSoundtrackStyle: PromoSoundtrackStyle;
  readonly recommendedBpm: number; readonly intensity: StudioMusicIntensity; readonly arc: StudioMusicArc;
  readonly purpose: StudioMusicPurpose; readonly instruments: readonly StudioMusicInstrumentId[];
  readonly moodTags: readonly string[]; readonly labelKo: string; readonly labelEn: string;
  readonly rationaleKo: string; readonly rationaleEn: string; readonly studioMusicBriefPatch: StudioMusicBriefPatch;
}

export interface AnalyzeDialogueEmotionInput {
  readonly text: string; readonly emotionHint?: EmotionTone; readonly isNarration?: boolean;
}

export interface DialogueEmotionCue {
  readonly beat: DialogueEmotionBeat; readonly secondaryBeat: DialogueEmotionBeat | null;
  readonly confidence: number; readonly intensity: number; readonly pacing: DialoguePacing;
  readonly recommendedBalloonKind: SmartBalloonKind; readonly recommendedEmotionTone: EmotionTone;
  readonly matchedKeywords: readonly string[]; readonly beatScores: Readonly<Record<DialogueEmotionBeat, number>>;
  readonly labelKo: string; readonly labelEn: string; readonly rationaleKo: string; readonly rationaleEn: string;
}

export interface DialogueCueInput {
  readonly id?: string; readonly text: string; readonly emotion?: EmotionTone; readonly isNarration?: boolean;
}

export interface RecommendCutSfxAndBgmInput {
  readonly dialogues: readonly DialogueCueInput[]; readonly overrideBeat?: DialogueEmotionBeat; readonly intensityBoost?: number;
}

export interface CutSfxAndBgmRecommendation {
  readonly dominantBeat: DialogueEmotionBeat; readonly secondaryBeat: DialogueEmotionBeat | null;
  readonly pacing: DialoguePacing; readonly intensity: number; readonly confidence: number;
  readonly hasEmotionalShift: boolean; readonly beatTrajectory: readonly DialogueEmotionBeat[];
  readonly lineCues: readonly DialogueEmotionCue[];
  readonly primarySfx: KoreanSfxStampRecommendation; readonly alternateSfxStamps: readonly KoreanSfxStampRecommendation[];
  readonly effectLinePreset: EffectLinePresetRecommendation; readonly bgm: BgmMoodRecommendation;
  readonly directingSummaryKo: string; readonly directingSummaryEn: string;
}

export const EMOTION_BEAT_META: Readonly<Record<DialogueEmotionBeat, EmotionBeatMeta>> = {
  flutter: { beat: "flutter", labelKo: "설렘·두근거림", labelEn: "Flutter & Heartbeat", defaultBalloonKind: "thought", defaultEmotionTone: "thought", defaultPacing: "lingering", dramaticPriority: 3 },
  shock: { beat: "shock", labelKo: "충격·놀람", labelEn: "Shock & Reveal", defaultBalloonKind: "shout", defaultEmotionTone: "shout", defaultPacing: "staccato", dramaticPriority: 5 },
  anger: { beat: "anger", labelKo: "분노·격앙", labelEn: "Anger & Clash", defaultBalloonKind: "shout", defaultEmotionTone: "shout", defaultPacing: "rapid", dramaticPriority: 6 },
  comic: { beat: "comic", labelKo: "코믹·재치", labelEn: "Comic & Playful", defaultBalloonKind: "normal", defaultEmotionTone: "normal", defaultPacing: "staccato", dramaticPriority: 4 },
  tension: { beat: "tension", labelKo: "긴장·서스펜스", labelEn: "Tension & Suspense", defaultBalloonKind: "whisper", defaultEmotionTone: "tension", defaultPacing: "lingering", dramaticPriority: 4 },
  "calm-warmth": { beat: "calm-warmth", labelKo: "평온·따뜻함", labelEn: "Calm & Warmth", defaultBalloonKind: "normal", defaultEmotionTone: "normal", defaultPacing: "steady", dramaticPriority: 1 },
};

export const KOREAN_SFX_STAMP_CATALOG: Readonly<Record<DialogueEmotionBeat, KoreanSfxStampRecommendation>> = {
  flutter: {
    text: "두근", beat: "flutter", stampStyle: "pulse", accentStyle: "pulse", fontSize: 52, rotationDeg: -7, letterSpacingEm: 0.06,
    colorOklch: "oklch(0.58 0.17 16)", strokeOklch: "oklch(0.98 0.005 82)", labelKo: "심박 펄스 스탬프", labelEn: "Heartbeat Pulse Stamp",
    rationaleKo: "설렘과 시선 마주침의 리듬을 따뜻한 코랄 톤으로 살려요.", rationaleEn: "Highlights romantic pulse without overpowering facial expressions.",
  },
  shock: {
    text: "번쩍", beat: "shock", stampStyle: "flash", accentStyle: "impact", fontSize: 62, rotationDeg: -11, letterSpacingEm: 0.02,
    colorOklch: "oklch(0.62 0.17 58)", strokeOklch: "oklch(0.98 0.005 82)", labelKo: "섬광 충격 스탬프", labelEn: "Flash Reveal Stamp",
    rationaleKo: "갑작스러운 반전·깨달음의 순간을 밝고 날카로운 섬광 톤으로 각인해요.", rationaleEn: "Punches sudden shock and revelation beats with sharp flash emphasis.",
  },
  anger: {
    text: "콰앙!", beat: "anger", stampStyle: "impact", accentStyle: "impact", fontSize: 68, rotationDeg: -13, letterSpacingEm: -0.02,
    colorOklch: "oklch(0.54 0.19 26)", strokeOklch: "oklch(0.98 0.005 82)", labelKo: "폭발 타격 스탬프", labelEn: "Explosive Impact Stamp",
    rationaleKo: "격앙된 외침과 정면 충돌의 폭발력을 굵은 대각선 스트로크로 밀어줘요.", rationaleEn: "Projects explosive anger and impact force across open negative space.",
  },
  comic: {
    text: "탁!", beat: "comic", stampStyle: "pop", accentStyle: "pulse", fontSize: 54, rotationDeg: 8, letterSpacingEm: 0.04,
    colorOklch: "oklch(0.54 0.14 230)", strokeOklch: "oklch(0.98 0.005 82)", labelKo: "경쾌한 펀치라인 스탬프", labelEn: "Snappy Comic Stamp",
    rationaleKo: "티키타카 반응과 개그 타이밍을 경쾌한 상향 기울기로 끊어줘요.", rationaleEn: "Cuts comic reactions cleanly with upbeat angled punctuation.",
  },
  tension: {
    text: "덜덜", beat: "tension", stampStyle: "tremor", accentStyle: "tension", fontSize: 50, rotationDeg: -4, letterSpacingEm: 0.1,
    colorOklch: "oklch(0.28 0.03 55)", strokeOklch: "oklch(0.98 0.005 82)", labelKo: "긴장 전율 스탬프", labelEn: "Suspense Tremor Stamp",
    rationaleKo: "숨죽이는 위기감과 미세한 떨림을 묵직한 먹색 톤으로 눌러줘요.", rationaleEn: "Grounds creeping dread and tremor with restrained ink contrast.",
  },
  "calm-warmth": {
    text: "스윽", beat: "calm-warmth", stampStyle: "whisper", accentStyle: "whisper", fontSize: 46, rotationDeg: -5, letterSpacingEm: 0.12,
    colorOklch: "oklch(0.46 0.11 224)", strokeOklch: "oklch(0.98 0.005 82)", labelKo: "부드러운 잔향 스탬프", labelEn: "Gentle Motion Stamp",
    rationaleKo: "대화 호흡을 방해하지 않는 부드러운 공기감과 따뜻한 여운을 남겨요.", rationaleEn: "Adds soft ambient movement while preserving calm reading flow.",
  },
};

export const EFFECT_LINE_PRESET_CATALOG: Readonly<Record<DialogueEmotionBeat, EffectLinePresetRecommendation>> = {
  flutter: {
    presetId: "flutter-bokeh-rays", beat: "flutter", pattern: "sparkle-rays", labelKo: "설렘 반짝임 광선", labelEn: "Flutter Shimmer Rays",
    lineCount: 18, innerRadiusRatio: 0.62, strokeWidthPx: 1.6, opacity: 0.42, angleDeg: -18, colorOklch: "oklch(0.72 0.12 24)", seed: 104729,
    rationaleKo: "얼굴 바깥 둘레에만 은은한 방사 광선을 배치해 표정을 살려요.", rationaleEn: "Frames the outer perimeter with delicate warm sparkle rays.",
  },
  shock: {
    presetId: "shock-flash-burst", beat: "shock", pattern: "flash-burst", labelKo: "충격 플래시 집중선", labelEn: "Shock Flash Burst",
    lineCount: 44, innerRadiusRatio: 0.48, strokeWidthPx: 2.6, opacity: 0.82, angleDeg: 0, colorOklch: "oklch(0.24 0.02 55)", seed: 209317,
    rationaleKo: "중심 인물로 시선을 즉각 빨아들이는 대비 강한 섬광 집중선을 깔아요.", rationaleEn: "Snaps viewer gaze inward with high-contrast radial flash spikes.",
  },
  anger: {
    presetId: "anger-focus-speedlines", beat: "anger", pattern: "concentration-lines", labelKo: "격앙 고속 집중선", labelEn: "High-Energy Focus Speedlines",
    lineCount: 56, innerRadiusRatio: 0.44, strokeWidthPx: 3.1, opacity: 0.88, angleDeg: -12, colorOklch: "oklch(0.22 0.03 32)", seed: 318541,
    rationaleKo: "굵고 촘촘한 방사 집중선으로 폭발 직전의 압력을 한껏 끌어올려요.", rationaleEn: "Amplifies explosive confrontation with dense tapered speedlines.",
  },
  comic: {
    presetId: "comic-snap-burst", beat: "comic", pattern: "comic-pop", labelKo: "코믹 팝 반응선", labelEn: "Comic Pop Burst",
    lineCount: 14, innerRadiusRatio: 0.66, strokeWidthPx: 2.4, opacity: 0.72, angleDeg: 14, colorOklch: "oklch(0.48 0.14 230)", seed: 427193,
    rationaleKo: "짧고 경쾌한 팝 반응선으로 개그 컷의 리듬을 또렷하게 살려요.", rationaleEn: "Punctuates comedic timing with crisp outer pop accent ticks.",
  },
  tension: {
    presetId: "tension-tremor-lines", beat: "tension", pattern: "vertical-dread-lines", labelKo: "서스펜스 세로 압박선", labelEn: "Vertical Dread Lines",
    lineCount: 32, innerRadiusRatio: 0.58, strokeWidthPx: 1.8, opacity: 0.68, angleDeg: 90, colorOklch: "oklch(0.26 0.02 65)", seed: 536021,
    rationaleKo: "세로 스크롤 결을 따라 내려앉는 음영선으로 숨 막히는 긴장감을 조성해요.", rationaleEn: "Builds creeping suspense with vertical shadow pressure lines.",
  },
  "calm-warmth": {
    presetId: "calm-warm-halo", beat: "calm-warmth", pattern: "soft-atmosphere", labelKo: "따뜻한 공기감 헤일로", labelEn: "Warm Atmosphere Halo",
    lineCount: 10, innerRadiusRatio: 0.72, strokeWidthPx: 1.2, opacity: 0.28, angleDeg: -8, colorOklch: "oklch(0.76 0.08 75)", seed: 641287,
    rationaleKo: "과한 선을 빼고 따뜻한 빛결만 살짝 얹어 편안한 대화 여백을 지켜요.", rationaleEn: "Keeps visual noise low with soft warm ambient light strokes.",
  },
};

interface BgmProfileSpec {
  readonly studioMusicMoodId: StudioMusicMoodId; readonly alternateStudioMusicMoodIds: readonly StudioMusicMoodId[];
  readonly promoSoundtrackStyle: PromoSoundtrackStyle; readonly baseBpm: number;
  readonly defaultIntensity: StudioMusicIntensity; readonly defaultArc: StudioMusicArc;
  readonly purpose: StudioMusicPurpose; readonly instruments: readonly StudioMusicInstrumentId[];
  readonly moodTags: readonly string[]; readonly labelKo: string; readonly labelEn: string;
  readonly rationaleKo: string; readonly rationaleEn: string;
}

const BGM_PROFILES: Readonly<Record<DialogueEmotionBeat, BgmProfileSpec>> = {
  flutter: {
    studioMusicMoodId: "romance", alternateStudioMusicMoodIds: ["office", "school", "youth"], promoSoundtrackStyle: "ambient",
    baseBpm: 80, defaultIntensity: "subtle", defaultArc: "build", purpose: "bgm", instruments: ["piano", "strings", "bells"],
    moodTags: ["romance", "flutter", "warm-pulse"], labelKo: "설레는 로맨스 언더스코어", labelEn: "Tender Romance Underscore",
    rationaleKo: "피아노와 스트링의 잔잔한 상승감으로 말풍선 사이의 떨림을 받쳐줘요.", rationaleEn: "Supports delicate heartbeat moments with piano and warm strings.",
  },
  shock: {
    studioMusicMoodId: "mystery", alternateStudioMusicMoodIds: ["regression", "thriller", "epic"], promoSoundtrackStyle: "suspense",
    baseBpm: 112, defaultIntensity: "cinematic", defaultArc: "twist", purpose: "ost", instruments: ["strings", "electronic", "drums"],
    moodTags: ["mystery", "shock-reveal", "sudden-turn"], labelKo: "반전·충격 리빌 트랙", labelEn: "Shock Reveal Theme",
    rationaleKo: "예상 밖 전개에 맞춘 반전 아크와 타격감 있는 리듬 전환을 추천해요.", rationaleEn: "Matches sudden plot turns with a sharp twist arc and crisp rhythmic hit.",
  },
  anger: {
    studioMusicMoodId: "action", alternateStudioMusicMoodIds: ["hunter", "epic", "martial"], promoSoundtrackStyle: "pulse",
    baseBpm: 144, defaultIntensity: "cinematic", defaultArc: "build", purpose: "ost", instruments: ["drums", "guitar", "bass", "brass"],
    moodTags: ["action", "confrontation", "high-energy"], labelKo: "질주하는 액션·충돌 테마", labelEn: "Driving Action Clash Theme",
    rationaleKo: "빠른 퍼커션과 강한 저음 추진력으로 격앙된 대치 장면을 밀어 올려요.", rationaleEn: "Drives confrontation beats with tight percussion and bold brass.",
  },
  comic: {
    studioMusicMoodId: "comedy", alternateStudioMusicMoodIds: ["school", "youth"], promoSoundtrackStyle: "pulse",
    baseBpm: 120, defaultIntensity: "balanced", defaultArc: "twist", purpose: "bgm", instruments: ["woodwind", "strings", "piano"],
    moodTags: ["comedy", "playful-beat", "snappy"], labelKo: "통통 튀는 코미디 리듬", labelEn: "Playful Comic Rhythm",
    rationaleKo: "경쾌한 목관·피치카토 리듬으로 재치 있는 반응 컷을 살려요.", rationaleEn: "Highlights comedic back-and-forth with buoyant playful phrasing.",
  },
  tension: {
    studioMusicMoodId: "thriller", alternateStudioMusicMoodIds: ["horror", "noir", "mystery"], promoSoundtrackStyle: "suspense",
    baseBpm: 98, defaultIntensity: "subtle", defaultArc: "build", purpose: "bgm", instruments: ["strings", "electronic", "piano"],
    moodTags: ["thriller", "suspense", "taut-breath"], labelKo: "숨죽이는 스릴러 서스펜스", labelEn: "Restrained Thriller Suspense",
    rationaleKo: "절제된 저음 펄스로 대사 몰입을 방해하지 않으면서 압박감을 누적해요.", rationaleEn: "Builds silent pressure with muted pulses while keeping dialogue clear.",
  },
  "calm-warmth": {
    studioMusicMoodId: "healing", alternateStudioMusicMoodIds: ["sad", "romance", "youth"], promoSoundtrackStyle: "ambient",
    baseBpm: 74, defaultIntensity: "subtle", defaultArc: "steady", purpose: "bgm", instruments: ["guitar", "piano", "woodwind"],
    moodTags: ["healing", "warm-calm", "cozy-daily"], labelKo: "포근한 일상 힐링 앰비언트", labelEn: "Cozy Warmth Ambient",
    rationaleKo: "어쿠스틱 기타와 부드러운 피아노로 따뜻한 여운과 휴식 호흡을 채워요.", rationaleEn: "Wraps gentle dialogue in cozy acoustic guitar and mellow piano.",
  },
};

interface LexicalRule { readonly beat: DialogueEmotionBeat; readonly keyword: string; readonly pattern: RegExp; readonly weight: number }

const LEXICAL_RULES: readonly LexicalRule[] = [
  { beat: "flutter", keyword: "두근", pattern: /두근/u, weight: 3.2 },
  { beat: "flutter", keyword: "심장", pattern: /심장/u, weight: 2.8 },
  { beat: "flutter", keyword: "설레", pattern: /설레|설렘/u, weight: 3.1 },
  { beat: "flutter", keyword: "고백", pattern: /고백|좋아해|사랑해/u, weight: 3.0 },
  { beat: "flutter", keyword: "손이 떨리", pattern: /손이.{0,8}떨리|얼굴이\s*빨/u, weight: 2.6 },
  { beat: "flutter", keyword: "눈빛/숨결", pattern: /눈맞춤|숨결|입술|가까워/u, weight: 1.9 },
  { beat: "flutter", keyword: "heart", pattern: /\b(?:heart|heartbeat|butterflies)\b/iu, weight: 2.8 },
  { beat: "flutter", keyword: "blush", pattern: /\b(?:blush(?:ing)?|flutter(?:ing)?|crush|confess(?:ion)?)\b/iu, weight: 3.0 },
  { beat: "flutter", keyword: "pounding", pattern: /\b(?:pounding|racing|breathless|love\s+you)\b/iu, weight: 2.4 },
  { beat: "shock", keyword: "설마", pattern: /설마/u, weight: 2.7 },
  { beat: "shock", keyword: "말도 안 돼", pattern: /말도\s*안|믿을\s*수\s*없/u, weight: 3.2 },
  { beat: "shock", keyword: "뭐라고", pattern: /뭐라고|뭐\?!|어떻게\s*이런/u, weight: 3.0 },
  { beat: "shock", keyword: "헉/세상에", pattern: /헉|세상에|갑자기|충격|번쩍/u, weight: 2.7 },
  { beat: "shock", keyword: "진짜였어", pattern: /진짜.{0,6}(?:였어|라고|인가)/u, weight: 2.3 },
  { beat: "shock", keyword: "no way", pattern: /\b(?:no\s+way|impossible|unbelievable|shocked?|gasp)\b/iu, weight: 3.2 },
  { beat: "shock", keyword: "what?!", pattern: /\b(?:what\?!|wait\s+what|oh\s+my\s+god|suddenly)\b/iu, weight: 2.9 },
  { beat: "anger", keyword: "끝장", pattern: /끝장|용서\s*(?:못|안)/u, weight: 3.2 },
  { beat: "anger", keyword: "닥쳐/꺼져", pattern: /닥쳐|꺼져|비켜|감히/u, weight: 3.4 },
  { beat: "anger", keyword: "도망칠 생각 마", pattern: /도망칠\s*생각\s*마|거기\s*서|막아라/u, weight: 2.9 },
  { beat: "anger", keyword: "뚫는다/정면", pattern: /정면으로\s*뚫|전세를\s*뒤집|열받|화나|짜증/u, weight: 2.6 },
  { beat: "anger", keyword: "그만/당장", pattern: /그만해|당장\s*멈춰/u, weight: 2.5 },
  { beat: "anger", keyword: "shut up", pattern: /\b(?:shut\s+up|how\s+dare|get\s+out|never\s+forgive)\b/iu, weight: 3.3 },
  { beat: "anger", keyword: "furious", pattern: /\b(?:furious|rage|angry|damn\s+it|pay\s+for\s+this|enough!?)\b/iu, weight: 2.9 },
  { beat: "comic", keyword: "ㅋㅋ/ㅎㅎ", pattern: /ㅋ{2,}|ㅎ{2,}|푸흡/u, weight: 3.4 },
  { beat: "comic", keyword: "어이없/장난", pattern: /어이없|장난|실화|헛소리|망했/u, weight: 2.8 },
  { beat: "comic", keyword: "헐/에이", pattern: /헐|에이|배고파|도시락|바보|멍청/u, weight: 2.5 },
  { beat: "comic", keyword: "웃기", pattern: /웃기|대박|어쩌지/u, weight: 2.2 },
  { beat: "comic", keyword: "haha/lol", pattern: /\b(?:haha+|lol|lmao|hilarious|funny)\b/iu, weight: 3.4 },
  { beat: "comic", keyword: "oops/seriously", pattern: /\b(?:oops|uh\s+oh|seriously\?!|kidding\s+me|ridiculous|awkward|bruh)\b/iu, weight: 2.8 },
  { beat: "tension", keyword: "발소리", pattern: /발소리|기척|그림자/u, weight: 3.0 },
  { beat: "tension", keyword: "들키면", pattern: /들킬|들키면|숨어|조용히/u, weight: 3.0 },
  { beat: "tension", keyword: "돌아갈 수 없", pattern: /돌아갈\s*수\s*없|패를|함정|위험/u, weight: 2.9 },
  { beat: "tension", keyword: "떨려/덜덜", pattern: /덜덜|서늘|어둠|쫓아|추격|비밀/u, weight: 2.6 },
  { beat: "tension", keyword: "귓가/조심", pattern: /귓가에\s*맴|조심해|뒤를\s*조심|누구야/u, weight: 2.4 },
  { beat: "tension", keyword: "footsteps", pattern: /\b(?:footsteps|behind\s+(?:you|us)|shadow|trap|danger)\b/iu, weight: 3.0 },
  { beat: "tension", keyword: "suspense", pattern: /\b(?:shh+|quiet|hide|don'?t\s+move|too\s+late|trembl(?:e|ing)|shiver|secret)\b/iu, weight: 2.7 },
  { beat: "calm-warmth", keyword: "괜찮아", pattern: /괜찮아|다행|걱정\s*마/u, weight: 3.1 },
  { beat: "calm-warmth", keyword: "고마워", pattern: /고마워|고맙|감사/u, weight: 3.0 },
  { beat: "calm-warmth", keyword: "천천히/따뜻", pattern: /천천히|따뜻|포근|편안|쉬어/u, weight: 2.9 },
  { beat: "calm-warmth", keyword: "함께/안녕", pattern: /함께|좋은\s*아침|기다릴게|미안해|웃어/u, weight: 2.2 },
  { beat: "calm-warmth", keyword: "it's okay", pattern: /\b(?:it'?s\s+okay|don'?t\s+worry|thank\s+you|thanks)\b/iu, weight: 3.1 },
  { beat: "calm-warmth", keyword: "warm/gentle", pattern: /\b(?:warm|gentle|peaceful|calm|cozy|take\s+a\s+breath|staying\s+with|slowly|good\s+morning)\b/iu, weight: 2.8 },
];

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const round2 = (value: number): number => Math.round(value * 100) / 100;

function countGraphemes(text: string): number {
  const trimmed = text.trim();
  return trimmed ? Array.from(new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(trimmed)).length : 0;
}

function createZeroScores(): Record<DialogueEmotionBeat, number> {
  return { flutter: 0, shock: 0, anger: 0, comic: 0, tension: 0, "calm-warmth": 0 };
}

function applyEmotionHint(scores: Record<DialogueEmotionBeat, number>, hint: EmotionTone | undefined): void {
  if (hint === "shout") { scores.anger += 1.6; scores.shock += 1.1; }
  else if (hint === "tension") scores.tension += 1.9;
  else if (hint === "thought") { scores.flutter += 1.0; scores.tension += 0.9; }
  else if (hint === "whisper") { scores.tension += 1.1; scores.flutter += 1.0; scores["calm-warmth"] += 0.4; }
  else if (hint === "normal") scores["calm-warmth"] += 0.8;
}

function determinePacing(
  graphemeLen: number, exclamations: number, hasEllipsis: boolean, hasInterrobang: boolean, beat: DialogueEmotionBeat,
): DialoguePacing {
  if (hasInterrobang || (graphemeLen > 0 && graphemeLen <= 14 && exclamations >= 1)) return "staccato";
  if (exclamations >= 2 || (beat === "anger" && graphemeLen <= 28)) return "rapid";
  if (hasEllipsis || graphemeLen >= 34 || beat === "flutter" || beat === "tension") return "lingering";
  return EMOTION_BEAT_META[beat].defaultPacing;
}

function determineBalloonKind(
  beat: DialogueEmotionBeat, intensity: number, hint: EmotionTone | undefined, isNarration: boolean | undefined,
): SmartBalloonKind {
  if (isNarration) return "narration";
  if (hint === "thought" || hint === "whisper" || hint === "shout") return hint;
  if (beat === "anger" || (beat === "shock" && intensity >= 0.58)) return "shout";
  if (beat === "tension" && intensity < 0.65) return "whisper";
  if (beat === "flutter" && intensity < 0.62) return "thought";
  return EMOTION_BEAT_META[beat].defaultBalloonKind;
}

/** 한국어·영어 대사 한 줄의 감정 비트·강도·호흡(페이싱)·추천 말풍선 형태를 분석한다. */
export function analyzeDialogueEmotionCue(input: AnalyzeDialogueEmotionInput | string): DialogueEmotionCue {
  const normalized: AnalyzeDialogueEmotionInput = typeof input === "string" ? { text: input } : input;
  if (typeof normalized.text !== "string" || normalized.text.length > 8192) {
    throw new RangeError("대사 텍스트는 8192자 이하의 문자열이어야 해요.");
  }
  const trimmed = normalized.text.trim();
  const graphemeLen = countGraphemes(trimmed);
  const scores = createZeroScores();
  const matchedKeywords: string[] = [];

  for (const rule of LEXICAL_RULES) {
    if (rule.pattern.test(trimmed)) {
      scores[rule.beat] += rule.weight;
      if (!matchedKeywords.includes(rule.keyword)) matchedKeywords.push(rule.keyword);
    }
  }

  const exclamations = (trimmed.match(/!/gu) ?? []).length;
  const hasDoubleExclaim = /!{2,}/u.test(trimmed);
  const hasInterrobang = /\?!|!\?/u.test(trimmed);
  const hasEllipsis = /…|\.{3,}/u.test(trimmed);
  const hasAllCapsWord = /\b[A-Z]{3,}\b/u.test(trimmed);

  if (hasInterrobang) { scores.shock += 2.6; scores.comic += 0.6; }
  if (hasDoubleExclaim) { scores.anger += 1.8; scores.shock += 1.2; }
  else if (exclamations === 1) { scores.anger += 0.5; scores.shock += 0.45; scores.comic += 0.35; }
  if (hasAllCapsWord) { scores.anger += 1.3; scores.shock += 1.1; }
  if (hasEllipsis) { scores.tension += 0.9; scores.flutter += 0.85; scores["calm-warmth"] += 0.35; }
  applyEmotionHint(scores, normalized.emotionHint);

  const ranked = [...DIALOGUE_EMOTION_BEATS].sort(
    (a, b) => scores[b] - scores[a] || EMOTION_BEAT_META[b].dramaticPriority - EMOTION_BEAT_META[a].dramaticPriority,
  );
  const topBeat = scores[ranked[0] ?? "calm-warmth"] > 0 ? (ranked[0] ?? "calm-warmth") : "calm-warmth";
  const runnerUp = ranked[1] ?? null;
  const topScore = scores[topBeat];
  const secondaryBeat = runnerUp && scores[runnerUp] >= Math.max(1.2, topScore * 0.48) ? runnerUp : null;

  const totalPositive = DIALOGUE_EMOTION_BEATS.reduce((sum, beat) => sum + scores[beat], 0);
  const confidence = topScore <= 0
    ? 0.35
    : round2(clamp(0.42 + Math.min(0.35, topScore * 0.08) + (totalPositive > 0 ? topScore / totalPositive : 0) * 0.23, 0.35, 0.99));

  const baseIntensity = topBeat === "anger" ? 0.72 : topBeat === "shock" ? 0.68 : topBeat === "tension" ? 0.56 : topBeat === "comic" ? 0.55 : topBeat === "flutter" ? 0.5 : 0.34;
  const intensity = round2(clamp(
    baseIntensity + Math.min(0.22, exclamations * 0.09) + (hasInterrobang ? 0.12 : 0) +
      (hasAllCapsWord ? 0.1 : 0) + (matchedKeywords.length >= 2 ? 0.08 : 0) - (hasEllipsis && exclamations === 0 ? 0.08 : 0),
    0.15, 1,
  ));

  const pacing = determinePacing(graphemeLen, exclamations, hasEllipsis, hasInterrobang, topBeat);
  const recommendedBalloonKind = determineBalloonKind(topBeat, intensity, normalized.emotionHint, normalized.isNarration);
  const meta = EMOTION_BEAT_META[topBeat];
  const beatScores: Record<DialogueEmotionBeat, number> = {
    flutter: round2(scores.flutter), shock: round2(scores.shock), anger: round2(scores.anger),
    comic: round2(scores.comic), tension: round2(scores.tension), "calm-warmth": round2(scores["calm-warmth"]),
  };
  const keywordSummary = matchedKeywords.length > 0 ? matchedKeywords.slice(0, 3).join(", ") : "문장 호흡";

  return {
    beat: topBeat, secondaryBeat, confidence, intensity, pacing, recommendedBalloonKind,
    recommendedEmotionTone: normalized.emotionHint ?? meta.defaultEmotionTone, matchedKeywords, beatScores,
    labelKo: meta.labelKo, labelEn: meta.labelEn,
    rationaleKo: `${meta.labelKo} 비트 감지(${keywordSummary} · 강도 ${Math.round(intensity * 100)}%).`,
    rationaleEn: `Classified as ${meta.labelEn} (${Math.round(intensity * 100)}% intensity).`,
  };
}

function buildScaledEffectLinePreset(beat: DialogueEmotionBeat, intensity: number): EffectLinePresetRecommendation {
  const base = EFFECT_LINE_PRESET_CATALOG[beat];
  return {
    ...base,
    lineCount: Math.max(8, Math.round(base.lineCount * (0.8 + intensity * 0.45))),
    strokeWidthPx: round2(clamp(base.strokeWidthPx * (0.85 + intensity * 0.3), 1, 4.5)),
    opacity: round2(clamp(base.opacity * (0.85 + intensity * 0.25), 0.2, 0.96)),
  };
}

function buildScaledSfxStamp(beat: DialogueEmotionBeat, intensity: number): KoreanSfxStampRecommendation {
  const base = KOREAN_SFX_STAMP_CATALOG[beat];
  return { ...base, fontSize: Math.round(clamp(base.fontSize * (0.9 + intensity * 0.2), 40, 76)) };
}

function buildBgmRecommendation(
  beat: DialogueEmotionBeat, intensity: number, pacing: DialoguePacing, hasEmotionalShift: boolean,
): BgmMoodRecommendation {
  const profile = BGM_PROFILES[beat];
  const pacingDelta = pacing === "staccato" ? 8 : pacing === "rapid" ? 6 : pacing === "lingering" ? -6 : 0;
  const recommendedBpm = Math.round(clamp(profile.baseBpm + pacingDelta, 60, 180));
  const resolvedIntensity: StudioMusicIntensity = intensity >= 0.78
    ? "cinematic"
    : intensity >= 0.48 ? (profile.defaultIntensity === "subtle" ? "balanced" : profile.defaultIntensity) : "subtle";
  const resolvedArc: StudioMusicArc = hasEmotionalShift && beat !== "calm-warmth" ? "twist" : profile.defaultArc;

  return {
    beat, studioMusicMoodId: profile.studioMusicMoodId, alternateStudioMusicMoodIds: profile.alternateStudioMusicMoodIds,
    promoSoundtrackStyle: profile.promoSoundtrackStyle, recommendedBpm, intensity: resolvedIntensity, arc: resolvedArc,
    purpose: profile.purpose, instruments: profile.instruments, moodTags: profile.moodTags,
    labelKo: profile.labelKo, labelEn: profile.labelEn, rationaleKo: profile.rationaleKo, rationaleEn: profile.rationaleEn,
    studioMusicBriefPatch: { mood: profile.studioMusicMoodId, purpose: profile.purpose, bpm: recommendedBpm, intensity: resolvedIntensity, arc: resolvedArc, instruments: profile.instruments },
  };
}

/** 한 컷의 대사 감정 흐름을 종합해 한글 SFX 스탬프·효과선 프리셋·StudioMusic/PromoSoundtrack 호환 BGM을 추천한다. */
export function recommendCutSfxAndBgm(input: RecommendCutSfxAndBgmInput): CutSfxAndBgmRecommendation {
  if (!Array.isArray(input.dialogues) || input.dialogues.length > 64) {
    throw new RangeError("대사 목록은 최대 64개 배열이어야 해요.");
  }
  if (input.intensityBoost !== undefined && (!Number.isFinite(input.intensityBoost) || Math.abs(input.intensityBoost) > 1)) {
    throw new RangeError("intensityBoost 값은 -1~1 범위의 유한 숫자여야 해요.");
  }

  const lineCues = input.dialogues.map((item) =>
    analyzeDialogueEmotionCue({ text: item.text, emotionHint: item.emotion, isNarration: item.isNarration }),
  );
  const beatTotals = createZeroScores();
  for (const cue of lineCues) {
    beatTotals[cue.beat] += (cue.confidence + cue.intensity) * (1 + EMOTION_BEAT_META[cue.beat].dramaticPriority * 0.08);
    if (cue.secondaryBeat) beatTotals[cue.secondaryBeat] += cue.confidence * 0.35;
  }

  const rankedBeats = [...DIALOGUE_EMOTION_BEATS].sort(
    (a, b) => beatTotals[b] - beatTotals[a] || EMOTION_BEAT_META[b].dramaticPriority - EMOTION_BEAT_META[a].dramaticPriority,
  );
  const computedDominant: DialogueEmotionBeat = lineCues.length > 0 && beatTotals[rankedBeats[0] ?? "calm-warmth"] > 0
    ? (rankedBeats[0] ?? "calm-warmth")
    : "calm-warmth";
  const dominantBeat: DialogueEmotionBeat = input.overrideBeat ?? computedDominant;
  const secondaryCandidate = rankedBeats.find((beat) => beat !== dominantBeat && beatTotals[beat] > 0) ?? null;
  const secondaryBeat: DialogueEmotionBeat | null =
    secondaryCandidate ?? (lineCues[0]?.secondaryBeat && lineCues[0].secondaryBeat !== dominantBeat ? lineCues[0].secondaryBeat : null);

  const peakIntensity = lineCues.length > 0 ? Math.max(...lineCues.map((c) => c.intensity)) : 0.32;
  const meanIntensity = lineCues.length > 0 ? lineCues.reduce((s, c) => s + c.intensity, 0) / lineCues.length : 0.32;
  const intensity = round2(clamp(peakIntensity * 0.65 + meanIntensity * 0.35 + (input.intensityBoost ?? 0), 0.15, 1));
  const confidence = lineCues.length > 0 ? round2(clamp(lineCues.reduce((s, c) => s + c.confidence, 0) / lineCues.length, 0.35, 0.99)) : 0.4;

  const beatTrajectory = lineCues.map((c) => c.beat);
  const hasEmotionalShift = new Set(beatTrajectory).size >= 2;
  const pacing: DialoguePacing = lineCues.find((c) => c.beat === dominantBeat)?.pacing ?? EMOTION_BEAT_META[dominantBeat].defaultPacing;

  const primarySfx = buildScaledSfxStamp(dominantBeat, intensity);
  const alternateOrder: readonly DialogueEmotionBeat[] = [
    ...(secondaryBeat ? [secondaryBeat] : []),
    ...DIALOGUE_EMOTION_BEATS.filter((beat) => beat !== dominantBeat && beat !== secondaryBeat),
  ];
  const alternateSfxStamps = alternateOrder.slice(0, 2).map((beat) => buildScaledSfxStamp(beat, clamp(intensity - 0.1, 0.2, 1)));
  const effectLinePreset = buildScaledEffectLinePreset(dominantBeat, intensity);
  const bgm = buildBgmRecommendation(dominantBeat, intensity, pacing, hasEmotionalShift);
  const beatMeta = EMOTION_BEAT_META[dominantBeat];

  return {
    dominantBeat, secondaryBeat, pacing, intensity, confidence, hasEmotionalShift, beatTrajectory, lineCues,
    primarySfx, alternateSfxStamps, effectLinePreset, bgm,
    directingSummaryKo: `${beatMeta.labelKo} 연출: 효과음 '${primarySfx.text}', ${effectLinePreset.labelKo}, BGM '${bgm.labelKo}'(${bgm.recommendedBpm} BPM) 추천.`,
    directingSummaryEn: `${beatMeta.labelEn} beat: SFX '${primarySfx.text}', ${effectLinePreset.labelEn}, BGM '${bgm.labelEn}' (${bgm.recommendedBpm} BPM).`,
  };
}
