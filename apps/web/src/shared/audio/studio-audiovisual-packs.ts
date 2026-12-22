/**
 * Wave 7 스튜디오 시청각(Audio-Visual) 연출 정본 정적 카탈로그.
 * Gemini Ultra 웹 앱 8종 연출 레퍼런스 원화와 기수록 -14/-16 LUFS 실음원·Veo 스터디·
 * 9:16 숏폼 훅을 묶어 스튜디오 패널과 제작 허브에 클릭 기반(preload="none")으로 제공한다.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export interface StudioAudiovisualArtwork {
  readonly id:
    | "av-foley-desk"
    | "av-ducking-stage"
    | "av-camera-dolly"
    | "av-lighting-shift"
    | "av-shortform-beat"
    | "av-voice-cadence"
    | "av-spatial-lounge"
    | "av-brush-pigment";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly tagKo: string;
  readonly tagEn: string;
  readonly captionKo: string;
  readonly captionEn: string;
  readonly src: string;
  readonly width: 960;
  readonly height: 540;
}

export interface StudioAudiovisualPreset {
  readonly id: string;
  readonly artworkId: StudioAudiovisualArtwork["id"];
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly audioSrc: string;
  readonly audioLabelKo: string;
  readonly audioLabelEn: string;
  readonly duckingDb: -9;
  readonly loudnessLufs: -14 | -16;
  readonly videoSrc?: string;
  readonly videoPoster?: string;
}

export const GEMINI_ULTRA_AUDIOVISUAL_8: readonly StudioAudiovisualArtwork[] = Object.freeze([
  {
    id: "av-foley-desk",
    titleKo: "폴리 효과음·컷 징글 데스크",
    titleEn: "Foley & Cut Stinger Desk",
    tagKo: "폴리 · 컷 전환",
    tagEn: "Foley & Stingers",
    captionKo: "종·종이 결·황동 벨 등 실물 Foley 질감으로 감정 전환점을 또렷하게 잡아요.",
    captionEn: "Anchor panel transitions with crisp acoustic foley and short stingers.",
    src: "/brand/gemini-ultra-audiovisual/av-foley-desk.webp",
    width: 960,
    height: 540,
  },
  {
    id: "av-ducking-stage",
    titleKo: "-9 dB 대사 더킹 믹싱 스테이지",
    titleEn: "-9 dB Dialogue Ducking Stage",
    tagKo: "-14 LUFS · -9 dB",
    tagEn: "-14 LUFS · -9 dB",
    captionKo: "대사·내레이션이 나오는 구간만 배경음을 -9 dB 낮춰 가독성과 몰입을 동시에 지켜요.",
    captionEn: "Duck BGM by -9 dB during dialogue beats so voice and speech stay clear.",
    src: "/brand/gemini-ultra-audiovisual/av-ducking-stage.webp",
    width: 960,
    height: 540,
  },
  {
    id: "av-camera-dolly",
    titleKo: "24mm 카메라 달리 · 투시 레일",
    titleEn: "24mm Camera Dolly & Rail",
    tagKo: "카메라 워킹",
    tagEn: "Camera Motion",
    captionKo: "수평 달리 팬과 수직 틸트로 세로 스크롤 공간의 깊이감을 자연스럽게 이어 줘요.",
    captionEn: "Blend horizontal dolly pans and vertical tilts for natural scroll depth.",
    src: "/brand/gemini-ultra-audiovisual/av-camera-dolly.webp",
    width: 960,
    height: 540,
  },
  {
    id: "av-lighting-shift",
    titleKo: "주간·황혼 광원 전환 스터디",
    titleEn: "Daylight to Dusk Lighting Shift",
    tagKo: "조명 무드",
    tagEn: "Lighting Mood",
    captionKo: "한낮의 맑은 창광에서 저녁 램프 빛으로 색온도를 옮겨 회차의 감정 곡선을 설계해요.",
    captionEn: "Shift color temperature from sunlit morning to amber dusk across story beats.",
    src: "/brand/gemini-ultra-audiovisual/av-lighting-shift.webp",
    width: 960,
    height: 540,
  },
  {
    id: "av-shortform-beat",
    titleKo: "9:16 숏폼 비트·타임랩스 싱크",
    titleEn: "9:16 Shortform Beat Sync",
    tagKo: "9:16 숏폼 · 비트",
    tagEn: "9:16 Reels · Beat",
    captionKo: "첫 3초 훅 컷 전환을 음악 다운비트에 맞춰 세로 예고편 몰입을 높여요.",
    captionEn: "Align the opening 3-second hook cuts to musical downbeats for vertical reels.",
    src: "/brand/gemini-ultra-audiovisual/av-shortform-beat.webp",
    width: 960,
    height: 540,
  },
  {
    id: "av-voice-cadence",
    titleKo: "보이스 케이던스 · 호흡 부스",
    titleEn: "Voice Cadence & Breathing Booth",
    tagKo: "음성 · 말풍선",
    tagEn: "Voice & Balloons",
    captionKo: "속삭임·외침·독백의 호흡 길이에 맞춰 말풍선 여백과 줄바꿈 리듬을 다듬어요.",
    captionEn: "Match speech balloon padding and line breaks to natural spoken pacing.",
    src: "/brand/gemini-ultra-audiovisual/av-voice-cadence.webp",
    width: 960,
    height: 540,
  },
  {
    id: "av-spatial-lounge",
    titleKo: "버추얼 작업실 공간 음향 라운지",
    titleEn: "Virtual Atelier Spatial Lounge",
    tagKo: "공간음 · 라디오",
    tagEn: "Ambience · Radio",
    captionKo: "작업 구역에 어울리는 포커스 라디오와 공간 환경음으로 팀 집중 흐름을 유지해요.",
    captionEn: "Pair focus radio and room ambience across co-working studio zones.",
    src: "/brand/gemini-ultra-audiovisual/av-spatial-lounge.webp",
    width: 960,
    height: 540,
  },
  {
    id: "av-brush-pigment",
    titleKo: "먹물·G펜·화지 질감 팔레트",
    titleEn: "Sumi Ink, G-Pen & Paper Palette",
    tagKo: "브러시 · 질감",
    tagEn: "Brush & Grain",
    captionKo: "필압 곡선과 한지·코튼지 표면 질감을 함께 테스트해 손맛 있는 선화를 만들어요.",
    captionEn: "Test pressure curves alongside mulberry and cotton grain for organic linework.",
    src: "/brand/gemini-ultra-audiovisual/av-brush-pigment.webp",
    width: 960,
    height: 540,
  },
]);

export const STUDIO_AUDIOVISUAL_PRESETS_6: readonly StudioAudiovisualPreset[] = Object.freeze([
  {
    id: "preset-foley-turn",
    artworkId: "av-foley-desk",
    titleKo: "컷 전환 징글 · 서스펜스 호흡",
    titleEn: "Panel Turn Stinger & Tension Cue",
    badgeKo: "징글 · -14 LUFS",
    badgeEn: "Stinger · -14 LUFS",
    audioSrc: "/audio/flow-cues/atelier-focus.mp3",
    audioLabelKo: "아틀리에 포커스 큐 청음",
    audioLabelEn: "Audition Atelier Focus cue",
    duckingDb: -9,
    loudnessLufs: -14,
  },
  {
    id: "preset-ducking-guide",
    artworkId: "av-ducking-stage",
    titleKo: "대사 명료도 · -9 dB 더킹 기준",
    titleEn: "Dialogue Clarity & -9 dB Ducking",
    badgeKo: "오디오 브리핑",
    badgeEn: "Audio Briefing",
    audioSrc: "/audio/notebooklm-guides/guide-storyboard-pacing.mp3",
    audioLabelKo: "여백·오디오 연출 가이드 듣기",
    audioLabelEn: "Listen to Pacing & Audio guide",
    duckingDb: -9,
    loudnessLufs: -16,
  },
  {
    id: "preset-camera-dolly",
    artworkId: "av-camera-dolly",
    titleKo: "한옥 중정 24mm 달리 스터디",
    titleEn: "Hanok Courtyard 24mm Dolly Study",
    badgeKo: "16:9 Veo 스터디",
    badgeEn: "16:9 Veo Study",
    audioSrc: "/audio/flow-radio/hanok-courtyard-gayageum.mp3",
    audioLabelKo: "한옥 산들바람 BGM 청음",
    audioLabelEn: "Audition Hanok Breeze BGM",
    duckingDb: -9,
    loudnessLufs: -14,
    videoSrc: "/brand/gemini-veo-studies/study-hanok-dolly.mp4",
    videoPoster: "/brand/gemini-veo-studies/study-hanok-dolly.webp",
  },
  {
    id: "preset-lighting-dusk",
    artworkId: "av-lighting-shift",
    titleKo: "골목 노을 · 황혼 광원 전환",
    titleEn: "Hillside Dusk Lighting Shift",
    badgeKo: "조명 전환 · 8s",
    badgeEn: "Lighting · 8s",
    audioSrc: "/audio/flow-cues/ending-afterglow.mp3",
    audioLabelKo: "노을 옥상 테마 청음",
    audioLabelEn: "Audition Sunset Rooftop theme",
    duckingDb: -9,
    loudnessLufs: -14,
    videoSrc: "/brand/gemini-veo-studies/study-dusk-lighting.mp4",
    videoPoster: "/brand/gemini-veo-studies/study-dusk-lighting.webp",
  },
  {
    id: "preset-shortform-hook",
    artworkId: "av-shortform-beat",
    titleKo: "9:16 벚꽃 돌담길 오프닝 훅",
    titleEn: "9:16 Cherry Alley Opening Hook",
    badgeKo: "9:16 숏폼 · 8s",
    badgeEn: "9:16 Reel · 8s",
    audioSrc: "/audio/flow-cues/school-breeze.mp3",
    audioLabelKo: "봄 로맨스 훅 BGM 청음",
    audioLabelEn: "Audition Spring Romance BGM",
    duckingDb: -9,
    loudnessLufs: -14,
    videoSrc: "/brand/flow-social-hooks/hook-cherry-alley.mp4",
    videoPoster: "/brand/flow-social-hooks/hook-cherry-alley.webp",
  },
  {
    id: "preset-spatial-radio",
    artworkId: "av-spatial-lounge",
    titleKo: "심야 아틀리에 공간 라운지 큐",
    titleEn: "Midnight Atelier Spatial Lounge",
    badgeKo: "공간음 · 집중",
    badgeEn: "Spatial · Focus",
    audioSrc: "/audio/flow-cues/citypop-night.mp3",
    audioLabelKo: "심야 작업실 큐 청음",
    audioLabelEn: "Audition Midnight Night cue",
    duckingDb: -9,
    loudnessLufs: -14,
    videoSrc: "/brand/gemini-veo-studies/study-atelier-tilt.mp4",
    videoPoster: "/brand/gemini-veo-studies/study-atelier-tilt.webp",
  },
]);

export interface StudioAudiovisualInfographic {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly width: number;
  readonly height: number;
  readonly src: string;
}

export const NOTEBOOKLM_STUDIO_AV_INFOGRAPHICS_3: readonly StudioAudiovisualInfographic[] = Object.freeze([
  {
    id: "studio-av-foley-ducking",
    titleKo: "웹툰 오디오 연출 및 -9 dB 더킹 실전 가이드",
    titleEn: "Webtoon Audio & -9 dB Ducking Guide",
    badgeKo: "오디오 · 더킹",
    badgeEn: "Audio · Ducking",
    width: 1200,
    height: 675,
    src: "/brand/notebooklm-studio-av/studio-av-foley-ducking.webp",
  },
  {
    id: "studio-av-motion-camera",
    titleKo: "모션 웹툰 카메라 연출 · 숏폼 비트 싱크 가이드",
    titleEn: "Motion Camera & Shortform Beat Sync Guide",
    badgeKo: "카메라 · 숏폼",
    badgeEn: "Camera · Reels",
    width: 1200,
    height: 675,
    src: "/brand/notebooklm-studio-av/studio-av-motion-camera.webp",
  },
  {
    id: "studio-av-brush-spatial",
    titleKo: "브러시 · 3D 규격 · 작업실 공간 음향 통합 가이드",
    titleEn: "Brush, 3D Spec & Spatial Sound Guide",
    badgeKo: "2D·3D · 공간음",
    badgeEn: "2D/3D · Spatial",
    width: 1200,
    height: 675,
    src: "/brand/notebooklm-studio-av/studio-av-brush-spatial.webp",
  },
]);

export const NOTEBOOKLM_COMIC_CRDT_COLLAB: StudioAudiovisualInfographic = Object.freeze({
  id: "comic-crdt-collab",
  titleKo: "동시에 그려도 안 엉키는 CRDT 협업 만화",
  titleEn: "Conflict-Free CRDT Team Editing Comic",
  badgeKo: "학습 만화",
  badgeEn: "Comic",
  width: 768,
  height: 432,
  src: "/brand/notebooklm-comics/crdt-collab-comic-cover.webp",
});

export function findStudioAudiovisualArtwork(
  id: StudioAudiovisualArtwork["id"],
): StudioAudiovisualArtwork {
  return GEMINI_ULTRA_AUDIOVISUAL_8.find((item) => item.id === id) ?? GEMINI_ULTRA_AUDIOVISUAL_8[0]!;
}
