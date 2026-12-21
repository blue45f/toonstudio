/**
 * Google Flow Music (Lyria 4 · Veo Music Video) 5종 확장 팩 통합 카탈로그.
 *
 * - 기존 16종 표준 큐(`flow-music-cue-catalog.ts`) 계약은 변경하지 않고 그대로 유지한다.
 * - 확장 5종 팩:
 *   1) `FLOW_VOCAL_OST_12`: 보컬 OST 12곡 (`/audio/flow-vocal-ost/<id>.mp3`)
 *   2) `FLOW_STEM_PACKS_4`: 4스템 멀티트랙 4팩 · 16트랙 (`/audio/flow-stems/<id>/{drums,bass,harmony,lead}.mp3`)
 *   3) `FLOW_STINGERS_12`: 컷 전환 스팅어 6종 + 공간 앰비언스 6종 (`/audio/flow-stingers/<id>.mp3`)
 *   4) `FLOW_FOCUS_RADIO_8`: 작업실 집중 라디오 8곡 (`/audio/flow-radio/<id>.mp3`)
 *   5) `FLOW_VEO_MUSIC_VIDEOS_8`: 16:9 OST 뮤직비디오 8종 (`/brand/flow-music-videos/<id>.mp4`)
 * - 자동 로드·자동 재생 금지: 소비 컴포넌트는 사용자 클릭 이후에만 `<audio>`/`<video>`를 마운트한다.
 */

import {
  FLOW_MUSIC_16_CUES,
  getFlowMusicCueById,
  type FlowMusicCueTrack,
} from "./flow-music-cue-catalog";

export const FLOW_VOCAL_OST_BASE_PATH = "/audio/flow-vocal-ost";
export const FLOW_STEMS_BASE_PATH = "/audio/flow-stems";
export const FLOW_STINGERS_BASE_PATH = "/audio/flow-stingers";
export const FLOW_FOCUS_RADIO_BASE_PATH = "/audio/flow-radio";
export const FLOW_VEO_MUSIC_VIDEOS_BASE_PATH = "/brand/flow-music-videos";

export type FlowVocalLangTag = "KO" | "JA" | "EN" | "CHORAL" | "KO/EN" | "JA/EN";

export interface FlowMusicVocalOstTrack {
  readonly id: string;
  readonly src: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly langTag: FlowVocalLangTag;
  readonly roleKo: string;
  readonly roleEn: string;
  readonly bpm: string;
  readonly durationSec: number;
  readonly lufsTarget: -14;
}

export type FlowStemRole = "drums" | "bass" | "harmony" | "lead";

export const FLOW_STEM_ROLES: readonly FlowStemRole[] = Object.freeze([
  "drums",
  "bass",
  "harmony",
  "lead",
]);

export const FLOW_STEM_DIALOGUE_DUCK_DB = -9 as const;

export interface FlowStemRoleMeta {
  readonly role: FlowStemRole;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly duckWithDialogue: boolean;
  readonly dialogueDuckDb: number;
}

export const FLOW_STEM_ROLE_META: Readonly<Record<FlowStemRole, FlowStemRoleMeta>> = Object.freeze({
  drums: Object.freeze({
    role: "drums",
    labelKo: "드럼·타악",
    labelEn: "Drums & Percussion",
    duckWithDialogue: false,
    dialogueDuckDb: 0,
  }),
  bass: Object.freeze({
    role: "bass",
    labelKo: "베이스",
    labelEn: "Bass",
    duckWithDialogue: false,
    dialogueDuckDb: 0,
  }),
  harmony: Object.freeze({
    role: "harmony",
    labelKo: "화성·코드",
    labelEn: "Harmony & Chords",
    duckWithDialogue: true,
    dialogueDuckDb: FLOW_STEM_DIALOGUE_DUCK_DB,
  }),
  lead: Object.freeze({
    role: "lead",
    labelKo: "리드·멜로디",
    labelEn: "Lead & Melody",
    duckWithDialogue: true,
    dialogueDuckDb: FLOW_STEM_DIALOGUE_DUCK_DB,
  }),
});

export interface FlowMusicStemPaths {
  readonly drums: string;
  readonly bass: string;
  readonly harmony: string;
  readonly lead: string;
}

export interface FlowMusicStemPack {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly genreKo: string;
  readonly genreEn: string;
  readonly bpm: string;
  readonly durationSec: number;
  readonly stems: FlowMusicStemPaths;
}

export type FlowStingerKind = "stinger" | "ambience";

export type FlowStingerMoodTag =
  | "tension"
  | "nostalgia"
  | "comedy"
  | "mystery"
  | "romance"
  | "triumph";

export type FlowReferenceAudioCategory = "hanok" | "cafe" | "bridge" | "greenhouse-coast";

export interface FlowMusicStingerTrack {
  readonly id: string;
  readonly src: string;
  readonly kind: FlowStingerKind;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly durationSec: number;
  readonly lufsTarget: -14;
  readonly moodTag?: FlowStingerMoodTag;
  readonly referenceCategory?: FlowReferenceAudioCategory;
}

export interface FlowMusicFocusRadioTrack {
  readonly id: string;
  readonly src: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly taskKo: string;
  readonly taskEn: string;
  readonly bpm: string;
  readonly durationSec: number;
  readonly lufsTarget: -14;
}

export interface FlowVeoMusicVideoItem {
  readonly id: string;
  readonly videoSrc: string;
  readonly posterSrc: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly genreKo: string;
  readonly genreEn: string;
  readonly durationSec: number;
}

export type FlowAudioPreviewTrack =
  | FlowMusicCueTrack
  | FlowMusicVocalOstTrack
  | FlowMusicFocusRadioTrack;

export interface FlowBgmMoodAudioPreview {
  readonly track: FlowAudioPreviewTrack;
  readonly stinger: FlowMusicStingerTrack;
}

function makeVocalTrack(
  id: string,
  labelKo: string,
  labelEn: string,
  langTag: FlowVocalLangTag,
  roleKo: string,
  roleEn: string,
  bpm: string,
): FlowMusicVocalOstTrack {
  return Object.freeze({
    id,
    src: `${FLOW_VOCAL_OST_BASE_PATH}/${id}.mp3`,
    labelKo,
    labelEn,
    langTag,
    roleKo,
    roleEn,
    bpm,
    durationSec: 45,
    lufsTarget: -14,
  });
}

function makeStemPack(
  id: string,
  labelKo: string,
  labelEn: string,
  genreKo: string,
  genreEn: string,
  bpm: string,
): FlowMusicStemPack {
  return Object.freeze({
    id,
    labelKo,
    labelEn,
    genreKo,
    genreEn,
    bpm,
    durationSec: 24,
    stems: Object.freeze({
      drums: `${FLOW_STEMS_BASE_PATH}/${id}/drums.mp3`,
      bass: `${FLOW_STEMS_BASE_PATH}/${id}/bass.mp3`,
      harmony: `${FLOW_STEMS_BASE_PATH}/${id}/harmony.mp3`,
      lead: `${FLOW_STEMS_BASE_PATH}/${id}/lead.mp3`,
    }),
  });
}

function makeCutStinger(
  id: string,
  labelKo: string,
  labelEn: string,
  moodTag: FlowStingerMoodTag,
): FlowMusicStingerTrack {
  return Object.freeze({
    id,
    src: `${FLOW_STINGERS_BASE_PATH}/${id}.mp3`,
    kind: "stinger",
    labelKo,
    labelEn,
    durationSec: 10,
    lufsTarget: -14,
    moodTag,
  });
}

function makeSpatialAmbience(
  id: string,
  labelKo: string,
  labelEn: string,
  referenceCategory: FlowReferenceAudioCategory,
): FlowMusicStingerTrack {
  return Object.freeze({
    id,
    src: `${FLOW_STINGERS_BASE_PATH}/${id}.mp3`,
    kind: "ambience",
    labelKo,
    labelEn,
    durationSec: 22,
    lufsTarget: -14,
    referenceCategory,
  });
}

function makeFocusRadioTrack(
  id: string,
  labelKo: string,
  labelEn: string,
  taskKo: string,
  taskEn: string,
  bpm: string,
): FlowMusicFocusRadioTrack {
  return Object.freeze({
    id,
    src: `${FLOW_FOCUS_RADIO_BASE_PATH}/${id}.mp3`,
    labelKo,
    labelEn,
    taskKo,
    taskEn,
    bpm,
    durationSec: 45,
    lufsTarget: -14,
  });
}

function makeVeoMusicVideo(
  id: string,
  labelKo: string,
  labelEn: string,
  genreKo: string,
  genreEn: string,
): FlowVeoMusicVideoItem {
  return Object.freeze({
    id,
    videoSrc: `${FLOW_VEO_MUSIC_VIDEOS_BASE_PATH}/${id}.mp4`,
    posterSrc: `${FLOW_VEO_MUSIC_VIDEOS_BASE_PATH}/${id}-poster.webp`,
    labelKo,
    labelEn,
    genreKo,
    genreEn,
    durationSec: 14,
  });
}

export const FLOW_VOCAL_OST_12: readonly FlowMusicVocalOstTrack[] = Object.freeze([
  makeVocalTrack("shonen-sky-op", "하늘 너머 오프닝", "Beyond The Sky OP", "KO", "소년 액션 OP", "Shonen Action OP", "172"),
  makeVocalTrack("rofan-starlight-ed", "별빛 정원 엔딩", "Starlight Garden ED", "KO", "로판 발라드 ED", "Rofan Ballad ED", "84"),
  makeVocalTrack("tokyo-twilight-op", "노을 역 오프닝", "Sunset Rails OP", "JA", "청춘 애니 OP", "Youth Anime OP", "158"),
  makeVocalTrack("cyber-overdrive-anthem", "네온 방화벽 배틀", "Neon Firewall Anthem", "EN", "사이버 배틀곡", "Cyber Battle Anthem", "138"),
  makeVocalTrack("murim-moonblade-theme", "월하검무 보컬 테마", "Blade of Moonlight", "KO", "무협 주제가", "Martial Arts Theme", "116"),
  makeVocalTrack("cafe-rainletter-song", "빗속 북카페 캐릭터송", "Rainy Wooden Cafe", "KO", "일상 캐릭터송", "Cozy Character Song", "92"),
  makeVocalTrack("villain-throne-aria", "최종 보스 대성당 아리아", "Cathedral Boss Aria", "CHORAL", "보스 합창곡", "Boss Choral Aria", "112"),
  makeVocalTrack("magical-ribbon-op", "프리즘 리본 오프닝", "Magical Sky Ribbons", "KO", "판타지 팝 OP", "Fantasy Pop OP", "162"),
  makeVocalTrack("seoul-midnight-citypop", "한강 야경 시티팝", "Amber Bridge City Pop", "KO/EN", "야경 엔딩곡", "Night City Pop ED", "114"),
  makeVocalTrack("dungeon-raid-guild-song", "던전 게이트 출격가", "Dungeon Gate Raid", "KO", "레이드 출격곡", "Raid Guild Anthem", "146"),
  makeVocalTrack("summer-coast-encore", "해안 온실 여름 앙코르", "Coastal Summer Encore", "JA/EN", "여름 힐링 ED", "Summer Healing ED", "104"),
  makeVocalTrack("atelier-curtain-call", "마지막 페이지 커튼콜", "Final Page Curtain Call", "KO", "시즌 피날레", "Season Finale", "98"),
]);

export const FLOW_STEM_PACKS_4: readonly FlowMusicStemPack[] = Object.freeze([
  makeStemPack("shonen-sky-stems", "소년 액션 OP · 4스템", "Shonen Action OP · 4 Stems", "애니 록", "Anime Rock", "172"),
  makeStemPack("seoul-citypop-stems", "한강 시티팝 · 4스템", "Seoul City Pop · 4 Stems", "시티팝", "City Pop", "114"),
  makeStemPack("murim-moonblade-stems", "무협 월하검무 · 4스템", "Martial Arts Theme · 4 Stems", "국악 관현악", "Eastern Orchestral", "116"),
  makeStemPack("cyber-overdrive-stems", "사이버 배틀 · 4스템", "Cyber Battle · 4 Stems", "신스 록", "Synth Rock", "138"),
]);

export const FLOW_STINGERS_12: readonly FlowMusicStingerTrack[] = Object.freeze([
  makeCutStinger("cliffhanger-impact", "엔딩 절단신공 임팩트", "Cliffhanger Impact", "tension"),
  makeCutStinger("flashback-harp-ripple", "회상 진입 하프 파동", "Flashback Harp Ripple", "nostalgia"),
  makeCutStinger("comic-pizzicato-pop", "개그 컷 피치카토 톡", "Comic Pizzicato Pop", "comedy"),
  makeCutStinger("mystery-chill-stinger", "반전 미스터리 오한", "Mystery Plot Twist", "mystery"),
  makeCutStinger("heart-flutter-chime", "심쿵 눈맞춤 차임", "Heart Flutter Chime", "romance"),
  makeCutStinger("quest-clear-fanfare", "퀘스트 달성 팡파레", "Quest Clear Fanfare", "triumph"),
  makeSpatialAmbience("bukchon-hanok-windchimes", "북촌 한옥 처마 풍경", "Bukchon Hanok Windchimes", "hanok"),
  makeSpatialAmbience("seongsu-wood-cafe-murmur", "성수 원목 북카페 공기", "Seongsu Wood Cafe Air", "cafe"),
  makeSpatialAmbience("han-river-night-breeze", "한강 대교 야경 강바람", "Han River Night Breeze", "bridge"),
  makeSpatialAmbience("coastal-glasshouse-waves", "해안 유리온실 파도결", "Coastal Glasshouse Waves", "greenhouse-coast"),
  makeSpatialAmbience("rainy-alley-neon-drip", "빗속 네온 골목 물방울", "Rainy Neon Alley Ambience", "bridge"),
  makeSpatialAmbience("ancient-library-clockwork", "고대 도서관 시계추 공간", "Ancient Library Clockwork", "hanok"),
]);

export const FLOW_FOCUS_RADIO_8: readonly FlowMusicFocusRadioTrack[] = Object.freeze([
  makeFocusRadioTrack("ink-lineart-lofi", "펜선 집중 로파이", "Inking Lineart Lo-Fi", "선화", "Inking", "80"),
  makeFocusRadioTrack("coloring-warm-rhodes", "채색 웜 로즈", "Coloring Warm Rhodes", "채색", "Coloring", "86"),
  makeFocusRadioTrack("storyboard-rain-piano", "콘티 빗소리 피아노", "Storyboard Rain Piano", "콘티", "Storyboard", "72"),
  makeFocusRadioTrack("night-deadline-synthwave", "야간 마감 신스웨이브", "Deadline Night Synthwave", "마감", "Deadline", "108"),
  makeFocusRadioTrack("morning-tea-bossa", "아침 티타임 보사노바", "Morning Tea Bossa", "스케치", "Sketching", "98"),
  makeFocusRadioTrack("background-3d-ambient", "3D 배경 조형 앰비언트", "3D Stage Modeling Ambient", "3D 배경", "3D Stage", "76"),
  makeFocusRadioTrack("hanok-courtyard-gayageum", "한옥 중정 가야금 퓨전", "Hanok Courtyard Gayageum", "사극 작화", "Historical", "82"),
  makeFocusRadioTrack("deep-focus-cello-drone", "딥 포커스 솔로 첼로", "Deep Focus Solo Cello", "원고 몰입", "Deep Focus", "70"),
]);

export const FLOW_VEO_MUSIC_VIDEOS_8: readonly FlowVeoMusicVideoItem[] = Object.freeze([
  makeVeoMusicVideo("rofan-ballroom-mv", "로판 황실 무도회", "Royal Ballroom Suite", "로판 왈츠", "Rofan Waltz"),
  makeVeoMusicVideo("cyber-pursuit-mv", "네온 스카이브릿지 추격", "Neon Pursuit", "사이버 액션", "Cyber Action"),
  makeVeoMusicVideo("murim-showdown-mv", "대나무 능선 월하비무", "Peak of Blades", "무협 액션", "Martial Arts"),
  makeVeoMusicVideo("sunlit-atelier-mv", "햇살 드로잉 작업실", "Drawing Studio", "작업실 로파이", "Studio Lo-Fi"),
  makeVeoMusicVideo("palace-dawn-mv", "북촌 궁궐 새벽 안개", "Palace Dawn", "궁중 사극", "Historical Palace"),
  makeVeoMusicVideo("coastal-train-mv", "해안 절벽 열차와 온실", "Coastal Train", "청춘 일상", "Coastal Slice"),
  makeVeoMusicVideo("noir-alley-mv", "자정 빗속 탐정 골목", "Midnight Shadow", "느와르 추리", "Noir Detective"),
  makeVeoMusicVideo("fantasy-overture-mv", "운해 위 부유 성채 여명", "Dawn's Awakening", "판타지 서곡", "Fantasy Overture"),
]);

export const FLOW_MUSIC_SUITE_TOTALS = Object.freeze({
  cues: 16,
  vocalOst: 12,
  stemPacks: 4,
  stemTracks: 16,
  stingersAndAmbience: 12,
  focusRadio: 8,
  veoMusicVideos: 8,
} as const);

const CUE_BY_ID = new Map<string, FlowMusicCueTrack>(
  FLOW_MUSIC_16_CUES.map((item) => [item.id, item]),
);
const VOCAL_BY_ID = new Map<string, FlowMusicVocalOstTrack>(
  FLOW_VOCAL_OST_12.map((item) => [item.id, item]),
);
const STEM_PACK_BY_ID = new Map<string, FlowMusicStemPack>(
  FLOW_STEM_PACKS_4.map((item) => [item.id, item]),
);
const STINGER_BY_ID = new Map<string, FlowMusicStingerTrack>(
  FLOW_STINGERS_12.map((item) => [item.id, item]),
);
const FOCUS_RADIO_BY_ID = new Map<string, FlowMusicFocusRadioTrack>(
  FLOW_FOCUS_RADIO_8.map((item) => [item.id, item]),
);
const VEO_VIDEO_BY_ID = new Map<string, FlowVeoMusicVideoItem>(
  FLOW_VEO_MUSIC_VIDEOS_8.map((item) => [item.id, item]),
);

const PRIMARY_AMBIENCE_BY_CATEGORY: Readonly<Record<FlowReferenceAudioCategory, string>> =
  Object.freeze({
    hanok: "bukchon-hanok-windchimes",
    cafe: "seongsu-wood-cafe-murmur",
    bridge: "han-river-night-breeze",
    "greenhouse-coast": "coastal-glasshouse-waves",
  });

interface MoodPreviewSpec {
  readonly pack: "cue" | "vocal" | "radio";
  readonly trackId: string;
  readonly stingerId: string;
}

const BGM_MOOD_PREVIEW_MAP: Readonly<Record<string, MoodPreviewSpec>> = Object.freeze({
  // 스튜디오 컷툰/효과툰 BGM 무드 (7종)
  calm: { pack: "radio", trackId: "ink-lineart-lofi", stingerId: "flashback-harp-ripple" },
  romance: { pack: "vocal", trackId: "rofan-starlight-ed", stingerId: "heart-flutter-chime" },
  tense: { pack: "cue", trackId: "cyber-chase", stingerId: "cliffhanger-impact" },
  sad: { pack: "cue", trackId: "sad-rain", stingerId: "flashback-harp-ripple" },
  epic: { pack: "vocal", trackId: "shonen-sky-op", stingerId: "quest-clear-fanfare" },
  mystery: { pack: "cue", trackId: "noir-alley", stingerId: "mystery-chill-stinger" },
  cheerful: { pack: "cue", trackId: "comedy-bounce", stingerId: "comic-pizzicato-pop" },

  // 페이지 앰비언트 BGM 무드 (6종)
  home: { pack: "cue", trackId: "world-opening", stingerId: "quest-clear-fanfare" },
  studio: { pack: "radio", trackId: "ink-lineart-lofi", stingerId: "flashback-harp-ripple" },
  draw: { pack: "radio", trackId: "coloring-warm-rhodes", stingerId: "heart-flutter-chime" },
  virtual: { pack: "vocal", trackId: "seoul-midnight-citypop", stingerId: "comic-pizzicato-pop" },
  pricing: { pack: "radio", trackId: "morning-tea-bossa", stingerId: "quest-clear-fanfare" },
  material: { pack: "cue", trackId: "fantasy-library", stingerId: "mystery-chill-stinger" },

  // 전역 FX BGM 프리셋 (15종) 및 모션 웹툰 무드 별칭
  pop: { pack: "vocal", trackId: "tokyo-twilight-op", stingerId: "quest-clear-fanfare" },
  chiptune: { pack: "vocal", trackId: "magical-ribbon-op", stingerId: "heart-flutter-chime" },
  funky: { pack: "cue", trackId: "school-breeze", stingerId: "heart-flutter-chime" },
  synthwave: { pack: "radio", trackId: "night-deadline-synthwave", stingerId: "cliffhanger-impact" },
  happy: { pack: "vocal", trackId: "atelier-curtain-call", stingerId: "quest-clear-fanfare" },
  battle: { pack: "vocal", trackId: "shonen-sky-op", stingerId: "cliffhanger-impact" },
  slice_of_life: { pack: "vocal", trackId: "cafe-rainletter-song", stingerId: "comic-pizzicato-pop" },
  citypop: { pack: "vocal", trackId: "seoul-midnight-citypop", stingerId: "heart-flutter-chime" },
  climax: { pack: "cue", trackId: "boss-climax", stingerId: "quest-clear-fanfare" },
  atelier_focus: { pack: "radio", trackId: "ink-lineart-lofi", stingerId: "flashback-harp-ripple" },
  library_night: { pack: "radio", trackId: "storyboard-rain-piano", stingerId: "mystery-chill-stinger" },
  royal_waltz: { pack: "cue", trackId: "rofan-waltz", stingerId: "heart-flutter-chime" },
  mystery_noir: { pack: "cue", trackId: "noir-alley", stingerId: "mystery-chill-stinger" },
  healing_walk: { pack: "cue", trackId: "healing-cafe", stingerId: "flashback-harp-ripple" },
  worldbuilding: { pack: "cue", trackId: "world-opening", stingerId: "quest-clear-fanfare" },
  tension: { pack: "cue", trackId: "cyber-chase", stingerId: "cliffhanger-impact" },
  daily: { pack: "cue", trackId: "school-breeze", stingerId: "comic-pizzicato-pop" },
  comedy: { pack: "cue", trackId: "comedy-bounce", stingerId: "comic-pizzicato-pop" },
  horror: { pack: "cue", trackId: "horror-corridor", stingerId: "mystery-chill-stinger" },
});

export function getFlowVocalOstById(id: string | null | undefined): FlowMusicVocalOstTrack {
  if (id && VOCAL_BY_ID.has(id)) {
    return VOCAL_BY_ID.get(id)!;
  }
  return FLOW_VOCAL_OST_12[0]!;
}

export function getFlowStemPackById(id: string | null | undefined): FlowMusicStemPack {
  if (id && STEM_PACK_BY_ID.has(id)) {
    return STEM_PACK_BY_ID.get(id)!;
  }
  return FLOW_STEM_PACKS_4[0]!;
}

export function getFlowStingerById(id: string | null | undefined): FlowMusicStingerTrack {
  if (id && STINGER_BY_ID.has(id)) {
    return STINGER_BY_ID.get(id)!;
  }
  return FLOW_STINGERS_12[0]!;
}

export function getFlowFocusRadioById(id: string | null | undefined): FlowMusicFocusRadioTrack {
  if (id && FOCUS_RADIO_BY_ID.has(id)) {
    return FOCUS_RADIO_BY_ID.get(id)!;
  }
  return FLOW_FOCUS_RADIO_8[0]!;
}

export function getFlowVeoMusicVideoById(id: string | null | undefined): FlowVeoMusicVideoItem {
  if (id && VEO_VIDEO_BY_ID.has(id)) {
    return VEO_VIDEO_BY_ID.get(id)!;
  }
  return FLOW_VEO_MUSIC_VIDEOS_8[0]!;
}

export function listFlowStingersByKind(kind: FlowStingerKind): readonly FlowMusicStingerTrack[] {
  return FLOW_STINGERS_12.filter((item) => item.kind === kind);
}

export function getFlowAmbienceForReferenceCategory(
  category: FlowReferenceAudioCategory,
): FlowMusicStingerTrack {
  const id = PRIMARY_AMBIENCE_BY_CATEGORY[category];
  return STINGER_BY_ID.get(id) ?? FLOW_STINGERS_12.find((item) => item.kind === "ambience")!;
}

export function getFlowAudioPreviewForBgmMood(moodId: string): FlowBgmMoodAudioPreview {
  const normalized = moodId.trim().toLowerCase();
  const mapped = BGM_MOOD_PREVIEW_MAP[normalized];

  if (mapped) {
    const track: FlowAudioPreviewTrack =
      mapped.pack === "vocal"
        ? getFlowVocalOstById(mapped.trackId)
        : mapped.pack === "radio"
          ? getFlowFocusRadioById(mapped.trackId)
          : getFlowMusicCueById(mapped.trackId);
    return {
      track,
      stinger: getFlowStingerById(mapped.stingerId),
    };
  }

  const directTrack =
    CUE_BY_ID.get(normalized) ?? VOCAL_BY_ID.get(normalized) ?? FOCUS_RADIO_BY_ID.get(normalized);
  if (directTrack) {
    return {
      track: directTrack,
      stinger: getFlowStingerById("flashback-harp-ripple"),
    };
  }

  return {
    track: getFlowMusicCueById("atelier-focus"),
    stinger: getFlowStingerById("flashback-harp-ripple"),
  };
}
