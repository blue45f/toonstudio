/**
 * Google Flow Music (Lyria 4) 16종 웹툰 장면별 표준 사운드트랙 큐 카탈로그.
 *
 * - 모든 트랙은 Google Flow Music(Lyria 4)로 생성 후 FFmpeg 2-pass `-14 LUFS` (`TP=-1.0`, `LRA=11`) 마스터링.
 * - 정적 자산 위치: `apps/web/public/audio/flow-cues/<id>.mp3` (`playlist.json` 15곡과 분리 보관).
 * - 자동 로드·자동 재생 금지: 사용자가 재생 버튼을 누를 때만 `<audio>`를 마운트한다.
 */

export interface FlowMusicCueTrack {
  readonly id: string;
  readonly src: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly genreKo: string;
  readonly genreEn: string;
  readonly bpm: string;
  readonly durationSec: number;
  readonly lufsTarget: -14;
  readonly instrumentsKo: string;
  readonly instrumentsEn: string;
  readonly moodEn: string;
  readonly promoFriendly: boolean;
}

export const FLOW_MUSIC_CUE_BASE_PATH = "/audio/flow-cues";

export const FLOW_MUSIC_16_CUES: readonly FlowMusicCueTrack[] = Object.freeze([
  {
    id: "atelier-focus",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/atelier-focus.mp3`,
    labelKo: "작업실 집중 (Lo-Fi)",
    labelEn: "Atelier Focus (Lo-Fi)",
    genreKo: "로파이 재즈",
    genreEn: "Warm Lo-Fi Jazz",
    bpm: "78-86",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "펠트 피아노 · 브러시 스네어 · 업라이트 베이스",
    instrumentsEn: "warm felt piano, soft brushed snare, mellow upright bass",
    moodEn: "calm sunlit studio focus with gentle wooden acoustics",
    promoFriendly: false,
  },
  {
    id: "rofan-waltz",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/rofan-waltz.mp3`,
    labelKo: "로판 황실 왈츠",
    labelEn: "Royal Romance Waltz",
    genreKo: "실내악 왈츠",
    genreEn: "Chamber Waltz",
    bpm: "96-108",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "현악 앙상블 · 콘서트 하프 · 첼레스타 · 솔로 바이올린",
    instrumentsEn: "chamber strings, concert harp, delicate celesta, solo violin",
    moodEn: "elegant aristocratic romance waltz with luminous ballroom air",
    promoFriendly: true,
  },
  {
    id: "murim-duel",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/murim-duel.mp3`,
    labelKo: "무협 비무 대결",
    labelEn: "Martial Arts Duel",
    genreKo: "동양 액션 타악",
    genreEn: "Eastern Action Percussion",
    bpm: "132-146",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "대북 · 가야금 뜯기 · 해금 · 우드블록",
    instrumentsEn: "taiko drums, gayageum plucks, bowed haegeum, crisp woodblocks",
    moodEn: "high-stakes martial arts duel with sharp rhythmic sword energy",
    promoFriendly: true,
  },
  {
    id: "cyber-chase",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/cyber-chase.mp3`,
    labelKo: "사이버 추격전",
    labelEn: "Cyber Chase",
    genreKo: "신스 추격전",
    genreEn: "Analog Synth Pursuit",
    bpm: "128-140",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "아날로그 아르페지에이터 · 펀치 킥 · 서브 베이스 · 일렉 기타",
    instrumentsEn: "analog arpeggiator synth, tight punchy kicks, sub bass, electric guitar",
    moodEn: "kinetic urban pursuit with clean rhythmic drive",
    promoFriendly: true,
  },
  {
    id: "school-breeze",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/school-breeze.mp3`,
    labelKo: "학원 오후 바람",
    labelEn: "Campus Afternoon Breeze",
    genreKo: "어쿠스틱 일상",
    genreEn: "Acoustic Slice-of-Life",
    bpm: "102-114",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "어쿠스틱 기타 · 로즈 피아노 · 셰이커 · 베이스",
    instrumentsEn: "clean acoustic guitar, bright Rhodes piano, light shaker, warm bass",
    moodEn: "youthful breezy slice-of-life campus afternoon",
    promoFriendly: false,
  },
  {
    id: "noir-alley",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/noir-alley.mp3`,
    labelKo: "누아르 골목 수사",
    labelEn: "Noir Alley Investigation",
    genreKo: "미스터리 재즈",
    genreEn: "Mystery Noir Jazz",
    bpm: "70-82",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "뮤트 트럼펫 · 콘트라베이스 피치카토 · 라이드 심벌 · 로즈",
    instrumentsEn: "muted jazz trumpet, contrabass pizzicato, soft ride cymbal, Rhodes",
    moodEn: "rainy twilight mystery noir with understated investigative tension",
    promoFriendly: false,
  },
  {
    id: "healing-cafe",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/healing-cafe.mp3`,
    labelKo: "힐링 동네 카페",
    labelEn: "Healing Neighborhood Cafe",
    genreKo: "힐링 어쿠스틱",
    genreEn: "Cozy Cafe Acoustic",
    bpm: "82-92",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "나일론 기타 · 비브라폰 · 브러시 드럼",
    instrumentsEn: "nylon acoustic guitar, mellow vibraphone, soft brush kit",
    moodEn: "cozy heartwarming afternoon coffee shop ambience",
    promoFriendly: false,
  },
  {
    id: "boss-climax",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/boss-climax.mp3`,
    labelKo: "보스전 절정 오케스트라",
    labelEn: "Boss Battle Climax",
    genreKo: "오케스트라 절정",
    genreEn: "Orchestral Finale",
    bpm: "136-152",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "스타카토 현악 · 저음 금관 · 하이브리드 타악",
    instrumentsEn: "staccato orchestral strings, low brass swells, hybrid war drums",
    moodEn: "dramatic webtoon season-finale clash with clear percussive hits",
    promoFriendly: true,
  },
  {
    id: "sad-rain",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/sad-rain.mp3`,
    labelKo: "빗속 이별 서정",
    labelEn: "Rainy Farewell",
    genreKo: "서정 피아노·첼로",
    genreEn: "Lyrical Piano & Cello",
    bpm: "64-74",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "솔로 펠트 피아노 · 솔로 첼로 · 스트링 패드",
    instrumentsEn: "solo felt piano, expressive solo cello, subtle airy string pad",
    moodEn: "tender melancholic farewell under quiet evening rain",
    promoFriendly: false,
  },
  {
    id: "comedy-bounce",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/comedy-bounce.mp3`,
    labelKo: "개그 일상 바운스",
    labelEn: "Comedy Bounce",
    genreKo: "피치카토 코미디",
    genreEn: "Playful Pizzicato",
    bpm: "114-126",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "피치카토 현악 · 마림바 · 바순 · 핑거 스냅",
    instrumentsEn: "pizzicato strings, playful marimba, bouncy bassoon, finger snaps",
    moodEn: "witty upbeat webtoon gag timing with light syncopation",
    promoFriendly: false,
  },
  {
    id: "horror-corridor",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/horror-corridor.mp3`,
    labelKo: "공포 복도 서스펜스",
    labelEn: "Horror Corridor Suspense",
    genreKo: "심리 스릴러",
    genreEn: "Psychological Suspense",
    bpm: "60-72",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "저음 첼로 드론 · 불협 피아노 배음 · 금속 잔향",
    instrumentsEn: "low cello drone, sparse dissonant piano harmonics, distant metallic scrape",
    moodEn: "chilling quiet psychological dread with wide negative space",
    promoFriendly: false,
  },
  {
    id: "world-opening",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/world-opening.mp3`,
    labelKo: "세계관 오프닝 메인",
    labelEn: "Story World Opening",
    genreKo: "판타지 오프닝",
    genreEn: "Fantasy Overture",
    bpm: "92-106",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "그랜드 피아노 · 와이드 스트링 · 호른 · 팀파니",
    instrumentsEn: "grand piano motif, sweeping string ensemble, French horn, soft timpani",
    moodEn: "expansive fantasy adventure opening revealing a vast world",
    promoFriendly: true,
  },
  {
    id: "trailer-hook",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/trailer-hook.mp3`,
    labelKo: "10초 쇼츠 훅 비트",
    labelEn: "10s Shorts Hook Beat",
    genreKo: "쇼츠 트레일러 훅",
    genreEn: "Short-Form Hook Beat",
    bpm: "124-136",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "서브 드롭 · 타악 라이저 · 플럭 신스",
    instrumentsEn: "crisp sub-drop, tight percussion risers, modern pluck synth",
    moodEn: "immediate opening hook tailored for short-form webtoon trailers",
    promoFriendly: true,
  },
  {
    id: "ending-afterglow",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/ending-afterglow.mp3`,
    labelKo: "회차 엔딩 여운",
    labelEn: "Episode Ending Afterglow",
    genreKo: "어쿠스틱 아웃트로",
    genreEn: "Acoustic Outro",
    bpm: "76-88",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "일렉 피아노 · 핑거스타일 기타 · 첼로 여운",
    instrumentsEn: "warm electric piano, fingerpicked acoustic guitar, gentle cello tail",
    moodEn: "reflective resolving outro leaving anticipation for next episode",
    promoFriendly: false,
  },
  {
    id: "fantasy-library",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/fantasy-library.mp3`,
    labelKo: "고대 도서관 탐험",
    labelEn: "Ancient Library Discovery",
    genreKo: "판타지 아카이브",
    genreEn: "Arcane Archive",
    bpm: "84-96",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "하프 · 목관 플루트 · 첼로 오스티나토 · 글로켄슈필",
    instrumentsEn: "plucked harp, wooden flute, warm cello ostinato, soft glockenspiel",
    moodEn: "curious arcane archive atmosphere with wonder and quiet mystery",
    promoFriendly: false,
  },
  {
    id: "citypop-night",
    src: `${FLOW_MUSIC_CUE_BASE_PATH}/citypop-night.mp3`,
    labelKo: "도시 야경 시티팝",
    labelEn: "Midnight City Pop",
    genreKo: "레트로 시티팝",
    genreEn: "Midnight City Pop",
    bpm: "108-118",
    durationSec: 35,
    lufsTarget: -14,
    instrumentsKo: "슬랩 베이스 · 코러스 기타 · FM 신스 브라스 · 스네어",
    instrumentsEn: "funky slap bass, chorus electric guitar, warm FM synth brass, crisp snare",
    moodEn: "nostalgic late-night city drive with stylish groove",
    promoFriendly: true,
  },
]);

const CUE_BY_ID = new Map<string, FlowMusicCueTrack>(
  FLOW_MUSIC_16_CUES.map((cue) => [cue.id, cue]),
);

export function getFlowMusicCueById(id: string | null | undefined): FlowMusicCueTrack {
  if (id && CUE_BY_ID.has(id)) {
    return CUE_BY_ID.get(id)!;
  }
  return FLOW_MUSIC_16_CUES[0]!;
}

export function listPromoFlowMusicCues(): readonly FlowMusicCueTrack[] {
  return FLOW_MUSIC_16_CUES.filter((cue) => cue.promoFriendly);
}
