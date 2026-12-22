/**
 * Google AI Ultra 다중 혜택(Google Flow 일일 영상 50->0cr · Flow Music 클라우드 아카이브 ·
 * NotebookLM ULTRA 한국어 오디오 오버뷰 · 심리스 스크린톤 스와치) 정본 정적 미디어 카탈로그.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export interface FlowSocialHookItem {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly genreKo: string;
  readonly genreEn: string;
  readonly origin: "flow-native-vertical" | "flowmusic-veo-reframe";
  readonly durationSec: number;
  readonly hasAudio: boolean;
  readonly src: string;
  readonly poster: string;
}

export interface VeoDirectionStudyItem {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly noteKo: string;
  readonly noteEn: string;
  readonly durationSec: number;
  readonly src: string;
  readonly poster: string;
}

export interface NotebookLmAudioGuideItem {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly durationSec: number;
  readonly cover: string;
  readonly src: string;
  readonly captionsSrc: string;
  readonly highlightsKo: readonly string[];
  readonly highlightsEn: readonly string[];
}

export interface AtelierScreentoneSwatchItem {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly categoryKo: string;
  readonly categoryEn: string;
  readonly usageKo: string;
  readonly usageEn: string;
  readonly src: string;
  readonly width: 512;
  readonly height: 512;
}

export const FLOW_SOCIAL_HOOKS_10: readonly FlowSocialHookItem[] = Object.freeze([
  {
    id: "hook-cherry-alley",
    titleKo: "벚꽃 돌담길 로맨스",
    titleEn: "Cherry Alley Romance",
    genreKo: "로맨스 · Flow 9:16",
    genreEn: "Romance · Flow 9:16",
    origin: "flow-native-vertical",
    durationSec: 8,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-cherry-alley.mp4",
    poster: "/brand/flow-social-hooks/hook-cherry-alley.webp",
  },
  {
    id: "hook-rooftop-sunset",
    titleKo: "노을 옥상 소년만화",
    titleEn: "Sunset Rooftop Shonen",
    genreKo: "소년만화 · Flow 9:16",
    genreEn: "Shonen · Flow 9:16",
    origin: "flow-native-vertical",
    durationSec: 8,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-rooftop-sunset.mp4",
    poster: "/brand/flow-social-hooks/hook-rooftop-sunset.webp",
  },
  {
    id: "hook-lantern-market",
    titleKo: "초롱불 야시장 판타지",
    titleEn: "Lantern Market Fantasy",
    genreKo: "판타지 · Flow 9:16",
    genreEn: "Fantasy · Flow 9:16",
    origin: "flow-native-vertical",
    durationSec: 8,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-lantern-market.mp4",
    poster: "/brand/flow-social-hooks/hook-lantern-market.webp",
  },
  {
    id: "hook-bamboo-mist",
    titleKo: "대숲 안개 무협 정자",
    titleEn: "Bamboo Mist Murim",
    genreKo: "무협 · Flow 9:16",
    genreEn: "Murim · Flow 9:16",
    origin: "flow-native-vertical",
    durationSec: 8,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-bamboo-mist.mp4",
    poster: "/brand/flow-social-hooks/hook-bamboo-mist.webp",
  },
  {
    id: "hook-ost-prelude",
    titleKo: "오케스트라 서곡 OST 훅",
    titleEn: "Orchestral Prelude OST Hook",
    genreKo: "로판 OST · 9:16",
    genreEn: "Romance OST · 9:16",
    origin: "flowmusic-veo-reframe",
    durationSec: 12,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-ost-prelude.mp4",
    poster: "/brand/flow-social-hooks/hook-ost-prelude.webp",
  },
  {
    id: "hook-ost-spotlight",
    titleKo: "클라이맥스 오프닝 OST 훅",
    titleEn: "Climax Opening OST Hook",
    genreKo: "액션 OST · 9:16",
    genreEn: "Action OST · 9:16",
    origin: "flowmusic-veo-reframe",
    durationSec: 12,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-ost-spotlight.mp4",
    poster: "/brand/flow-social-hooks/hook-ost-spotlight.webp",
  },
  {
    id: "hook-ost-twilight",
    titleKo: "황혼 테라스 서정 OST 훅",
    titleEn: "Twilight Terrace OST Hook",
    genreKo: "일상 OST · 9:16",
    genreEn: "Slice OST · 9:16",
    origin: "flowmusic-veo-reframe",
    durationSec: 12,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-ost-twilight.mp4",
    poster: "/brand/flow-social-hooks/hook-ost-twilight.webp",
  },
  {
    id: "hook-ost-midnight",
    titleKo: "심야 아틀리에 느와르 훅",
    titleEn: "Midnight Atelier Noir Hook",
    genreKo: "느와르 OST · 9:16",
    genreEn: "Noir OST · 9:16",
    origin: "flowmusic-veo-reframe",
    durationSec: 12,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-ost-midnight.mp4",
    poster: "/brand/flow-social-hooks/hook-ost-midnight.webp",
  },
  {
    id: "hook-ost-curtain",
    titleKo: "시즌 엔딩 커튼콜 OST 훅",
    titleEn: "Season Finale Curtain Hook",
    genreKo: "엔딩 OST · 9:16",
    genreEn: "Finale OST · 9:16",
    origin: "flowmusic-veo-reframe",
    durationSec: 12,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-ost-curtain.mp4",
    poster: "/brand/flow-social-hooks/hook-ost-curtain.webp",
  },
  {
    id: "hook-ost-palace",
    titleKo: "궁궐 새벽 오케스트라 훅",
    titleEn: "Palace Dawn Orchestra Hook",
    genreKo: "사극 OST · 9:16",
    genreEn: "Historical OST · 9:16",
    origin: "flowmusic-veo-reframe",
    durationSec: 12,
    hasAudio: true,
    src: "/brand/flow-social-hooks/hook-ost-palace.mp4",
    poster: "/brand/flow-social-hooks/hook-ost-palace.webp",
  },
]);

export const GEMINI_VEO_STUDIES_5: readonly VeoDirectionStudyItem[] = Object.freeze([
  {
    id: "study-hanok-dolly",
    titleKo: "한옥 중정 수평 달리 팬",
    titleEn: "Hanok Courtyard Dolly Pan",
    noteKo: "24mm 건축 투시 고정 수평 이동",
    noteEn: "Locked 24mm architectural horizontal dolly",
    durationSec: 8,
    src: "/brand/gemini-veo-studies/study-hanok-dolly.mp4",
    poster: "/brand/gemini-veo-studies/study-hanok-dolly.webp",
  },
  {
    id: "study-atelier-tilt",
    titleKo: "아틀리에 로프트 수직 틸트",
    titleEn: "Atelier Loft Vertical Tilt",
    noteKo: "세로 스크롤 공간 깊이 연출",
    noteEn: "Vertical scroll spatial depth study",
    durationSec: 8,
    src: "/brand/gemini-veo-studies/study-atelier-tilt.mp4",
    poster: "/brand/gemini-veo-studies/study-atelier-tilt.webp",
  },
  {
    id: "study-dusk-lighting",
    titleKo: "골목 노을·초저녁 광원 전환",
    titleEn: "Hillside Dusk Lighting Shift",
    noteKo: "주간에서 황혼으로 무드 조명 변화",
    noteEn: "Golden hour to twilight lighting transition",
    durationSec: 8,
    src: "/brand/gemini-veo-studies/study-dusk-lighting.mp4",
    poster: "/brand/gemini-veo-studies/study-dusk-lighting.webp",
  },
  {
    id: "study-nib-macro",
    titleKo: "G펜 닙·먹물 클로즈업 호흡",
    titleEn: "G-Pen Nib Macro Calm",
    noteKo: "감정 정지 컷 인서트 예시",
    noteEn: "Quiet emotional beat insert reference",
    durationSec: 8,
    src: "/brand/gemini-veo-studies/study-nib-macro.mp4",
    poster: "/brand/gemini-veo-studies/study-nib-macro.webp",
  },
  {
    id: "study-spring-breeze",
    titleKo: "봄바람 벚꽃잎 전경 시차",
    titleEn: "Spring Petal Foreground Parallax",
    noteKo: "전경과 배경 2레이어 시차 스터디",
    noteEn: "Two-layer foreground and backdrop parallax",
    durationSec: 8,
    src: "/brand/gemini-veo-studies/study-spring-breeze.mp4",
    poster: "/brand/gemini-veo-studies/study-spring-breeze.webp",
  },
]);

export const NOTEBOOKLM_AUDIO_GUIDES_6: readonly NotebookLmAudioGuideItem[] = Object.freeze([
  {
    id: "guide-platform-preflight",
    titleKo: "웹툰 출고 전 필수 프리플라이트 점검",
    titleEn: "6-Platform Webtoon Preflight Briefing",
    badgeKo: "출고 규격",
    badgeEn: "Preflight",
    summaryKo: "6대 연재 플랫폼 가로 폭·분할 높이·sRGB·모바일 375px 가독성 핵심 요약",
    summaryEn: "Key width, slice height, sRGB, and 375px mobile readability checks across 6 platforms",
    durationSec: 126,
    cover: "/brand/notebooklm-guide-covers/cover-01.webp",
    src: "/audio/notebooklm-guides/guide-platform-preflight.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-platform-preflight.vtt",
    highlightsKo: ["가로 690~1600px", "sRGB 프로필", "375px 말풍선 여백"],
    highlightsEn: ["690-1600px width", "sRGB profile", "375px balloon margin"],
  },
  {
    id: "guide-live-ink-pipeline",
    titleKo: "마감을 줄이는 3D · Live Ink 작화",
    titleEn: "3D Background & VRM to Live Ink Pipeline",
    badgeKo: "3D → 선화",
    badgeEn: "Live Ink",
    summaryKo: "3D 배경·VRM 포저에서 실루엣·기하 선화·2단 셀 음영·수작업 펜터치 마감까지",
    summaryEn: "Four-step bridge from 3D scenes and VRM posers to cel shadows and hand-inked linework",
    durationSec: 134,
    cover: "/brand/notebooklm-guide-covers/cover-02.webp",
    src: "/audio/notebooklm-guides/guide-live-ink-pipeline.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-live-ink-pipeline.vtt",
    highlightsKo: ["수밀 3D 투시", "4단계 Live Ink", "배경 0.5단 얇은 선"],
    highlightsEn: ["Manifold 3D", "4-step Live Ink", "Softer backdrop lines"],
  },
  {
    id: "guide-rights-c2pa",
    titleKo: "저작권을 지키는 C2PA · Rights BOM",
    titleEn: "Copyright Protection with C2PA & Rights BOM",
    badgeKo: "저작권·BOM",
    badgeEn: "Rights BOM",
    summaryKo: "폰트·3D·텍스처·BGM 상업 권리 명세서 관리와 로컬 SQLite OPFS 원본 증빙",
    summaryEn: "Commercial license BOM auditing for fonts, 3D sets, audio, and local OPFS provenance",
    durationSec: 136,
    cover: "/brand/notebooklm-guide-covers/cover-03.webp",
    src: "/audio/notebooklm-guides/guide-rights-c2pa.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-rights-c2pa.vtt",
    highlightsKo: ["CC0·OFL 분류", "BOM 리포트", "C2PA 창작 증빙"],
    highlightsEn: ["CC0/OFL audit", "BOM export", "C2PA provenance"],
  },
  {
    id: "guide-storyboard-pacing",
    titleKo: "엄지를 이끄는 웹툰 여백과 오디오 연출",
    titleEn: "Vertical Scroll Pacing & Audio Cue Directing",
    badgeKo: "콘티·오디오",
    badgeEn: "Pacing & SFX",
    summaryKo: "세로 스크롤 컷 간격 호흡, 샷 크기 교차, -14 LUFS 오디오 큐와 -9 dB 더킹",
    summaryEn: "Scroll gutter rhythm, shot alternation, -14 LUFS cue loudness, and -9 dB vocal ducking",
    durationSec: 130,
    cover: "/brand/notebooklm-guide-covers/cover-04.webp",
    src: "/audio/notebooklm-guides/guide-storyboard-pacing.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-storyboard-pacing.vtt",
    highlightsKo: ["1컷 1초점", "마지막 3컷 훅", "-14 LUFS · -9 dB"],
    highlightsEn: ["1 focal beat", "Final 3-panel hook", "-14 LUFS · -9 dB"],
  },
  {
    id: "guide-crdt-collab",
    titleKo: "충돌 없는 Yjs CRDT 팀 실시간 분업",
    titleEn: "Real-Time CRDT Webtoon Team Collaboration",
    badgeKo: "팀 분업",
    badgeEn: "CRDT Collab",
    summaryKo: "콘티·선화·채색·배경 동시 편집 병합과 팀 컬러 팔레트 고정 운영법",
    summaryEn: "Conflict-free multi-role layer editing with shared color sheets and pin review",
    durationSec: 75,
    cover: "/brand/notebooklm-guide-covers/cover-05.webp",
    src: "/audio/notebooklm-guides/guide-crdt-collab.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-crdt-collab.vtt",
    highlightsKo: ["Yjs 레이어 병합", "공용 컬러 시트", "핀 피드백 점검"],
    highlightsEn: ["Yjs layer merge", "Shared palette", "Pin feedback"],
  },
  {
    id: "guide-global-lettering",
    titleKo: "글로벌 6개국어 식자·효과음 현지화",
    titleEn: "6-Language Lettering & SFX Localization",
    badgeKo: "글로벌 현지화",
    badgeEn: "Localization",
    summaryKo: "원화·말풍선·효과음 레이어 분리와 다국어 텍스트 팽창 375px 검수 기준",
    summaryEn: "Separating art, lettering, and SFX layers for 6-language expansion and 375px checks",
    durationSec: 75,
    cover: "/brand/notebooklm-guide-covers/cover-06.webp",
    src: "/audio/notebooklm-guides/guide-global-lettering.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-global-lettering.vtt",
    highlightsKo: ["원화·식자 분리", "텍스트 팽창 대비", "6개국어 검수"],
    highlightsEn: ["Clean art layer", "Text expansion", "6-lang review"],
  },
]);

export const ATELIER_SCREENTONE_SWATCHES_8: readonly AtelierScreentoneSwatchItem[] = Object.freeze([
  {
    id: "tone-halftone-60lpi",
    titleKo: "60LPI 45° 정통 망점",
    titleEn: "60LPI 45-Deg Halftone",
    categoryKo: "스크린톤",
    categoryEn: "Screentone",
    usageKo: "인물 의상·그림자 기본 톤",
    usageEn: "Classic uniform shadow & clothing dot tone",
    src: "/assets/atelier/screentone-swatches/tone-halftone-60lpi.webp",
    width: 512,
    height: 512,
  },
  {
    id: "tone-gradient-dot",
    titleKo: "그라데이션 망점 톤",
    titleEn: "Gradient Dot Screentone",
    categoryKo: "스크린톤",
    categoryEn: "Screentone",
    usageKo: "하늘·배경 원근 음영 전환",
    usageEn: "Smooth vertical sky and atmosphere fade",
    src: "/assets/atelier/screentone-swatches/tone-gradient-dot.webp",
    width: 512,
    height: 512,
  },
  {
    id: "tone-cross-hatch",
    titleKo: "펜 교차 해칭 톤",
    titleEn: "Pen Cross-Hatching",
    categoryKo: "선화 해칭",
    categoryEn: "Hatching",
    usageKo: "긴장감·어두운 실내 음영",
    usageEn: "Dramatic ink cross-hatching for tense shadows",
    src: "/assets/atelier/screentone-swatches/tone-cross-hatch.webp",
    width: 512,
    height: 512,
  },
  {
    id: "tone-vertical-speedlines",
    titleKo: "세로 액션 집중선",
    titleEn: "Vertical Action Speedlines",
    categoryKo: "효과선",
    categoryEn: "Speedlines",
    usageKo: "세로 스크롤 추락·돌진 연출",
    usageEn: "Seamless vertical momentum and dash streaks",
    src: "/assets/atelier/screentone-swatches/tone-vertical-speedlines.webp",
    width: 512,
    height: 512,
  },
  {
    id: "tone-hanji-fiber",
    titleKo: "전통 한지 닥섬유 타일",
    titleEn: "Korean Hanji Fiber Tile",
    categoryKo: "종이 질감",
    categoryEn: "Paper Grain",
    usageKo: "사극·동양풍 원고 오버레이",
    usageEn: "Organic mulberry fiber paper overlay",
    src: "/assets/atelier/screentone-swatches/tone-hanji-fiber.webp",
    width: 512,
    height: 512,
  },
  {
    id: "tone-sand-stipple",
    titleKo: "모래 점묘 텍스처",
    titleEn: "Warm Sand Stipple",
    categoryKo: "질감 톤",
    categoryEn: "Grain Tone",
    usageKo: "돌벽·회상 컷 입자감 표현",
    usageEn: "Subtle mezzotint stipple for stone & memory cuts",
    src: "/assets/atelier/screentone-swatches/tone-sand-stipple.webp",
    width: 512,
    height: 512,
  },
  {
    id: "tone-ink-wash",
    titleKo: "수묵 번짐 구름 타일",
    titleEn: "Sumi Ink-Wash Cloud",
    categoryKo: "수묵 질감",
    categoryEn: "Ink Wash",
    usageKo: "무협·판타지 안개 배경 레이어",
    usageEn: "Seamless ink-wash mist backdrop texture",
    src: "/assets/atelier/screentone-swatches/tone-ink-wash.webp",
    width: 512,
    height: 512,
  },
  {
    id: "tone-npr-cel-matcap",
    titleKo: "2단 NPR 셀 맷캡",
    titleEn: "2-Step NPR Cel Matcap",
    categoryKo: "3D 셰이더",
    categoryEn: "3D Matcap",
    usageKo: "3D 소품·배경 2단 셀 음영 기준",
    usageEn: "Reference matcap sphere for 2-step cel shading",
    src: "/assets/atelier/screentone-swatches/tone-npr-cel-matcap.webp",
    width: 512,
    height: 512,
  },
]);

export interface NotebookLmVideoGuideEntry {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly durationLabel: string;
  readonly videoSrc: string;
  readonly posterSrc: string;
}

export const NOTEBOOKLM_VIDEO_GUIDES_6: readonly NotebookLmVideoGuideEntry[] = Object.freeze([
  { id: "live-ink-pipeline", titleKo: "3D 작화 파이프라인 4단계", titleEn: "4-Stage 3D Live Ink Pipeline", durationLabel: "1:23", videoSrc: "/brand/notebooklm-video-guides/live-ink-pipeline.mp4", posterSrc: "/brand/notebooklm-video-guides/live-ink-pipeline.webp" },
  { id: "global-lettering", titleKo: "글로벌 웹툰 필수 식자 원칙", titleEn: "Global Webtoon Lettering Essentials", durationLabel: "1:14", videoSrc: "/brand/notebooklm-video-guides/global-lettering.mp4", posterSrc: "/brand/notebooklm-video-guides/global-lettering.webp" },
  { id: "crdt-collab", titleKo: "웹툰 팀 실시간 CRDT 협업", titleEn: "Realtime CRDT Team Collaboration", durationLabel: "1:19", videoSrc: "/brand/notebooklm-video-guides/crdt-collab.mp4", posterSrc: "/brand/notebooklm-video-guides/crdt-collab.webp" },
  { id: "rights-c2pa", titleKo: "저작권·Rights BOM 보호", titleEn: "Copyright & Rights BOM Protection", durationLabel: "1:28", videoSrc: "/brand/notebooklm-video-guides/rights-c2pa.mp4", posterSrc: "/brand/notebooklm-video-guides/rights-c2pa.webp" },
  { id: "platform-preflight", titleKo: "플랫폼 출고 프리플라이트", titleEn: "Platform Preflight Checklist", durationLabel: "1:31", videoSrc: "/brand/notebooklm-video-guides/platform-preflight.mp4", posterSrc: "/brand/notebooklm-video-guides/platform-preflight.webp" },
  { id: "storyboard-pacing", titleKo: "세로 스크롤 연출 4원칙", titleEn: "4 Vertical Scroll Pacing Secrets", durationLabel: "1:36", videoSrc: "/brand/notebooklm-video-guides/storyboard-pacing.mp4", posterSrc: "/brand/notebooklm-video-guides/storyboard-pacing.webp" },
]);

export interface GeminiUltraProcessStepEntry {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly src: string;
}

export const GEMINI_ULTRA_PROCESS_STEPS_5: readonly GeminiUltraProcessStepEntry[] = Object.freeze([
  { id: "step-01-plan", titleKo: "스토리보드 기획", titleEn: "Storyboard Planning", src: "/brand/gemini-ultra-process/step-01-plan.webp" },
  { id: "step-02-thumbnail", titleKo: "세로 컷 콘티", titleEn: "Vertical Panel Thumbnails", src: "/brand/gemini-ultra-process/step-02-thumbnail.webp" },
  { id: "step-03-stage3d", titleKo: "3D 공간 모형", titleEn: "3D Spatial Maquette", src: "/brand/gemini-ultra-process/step-03-stage3d.webp" },
  { id: "step-04-color", titleKo: "채색·질감 마감", titleEn: "Color & Paper Finish", src: "/brand/gemini-ultra-process/step-04-color.webp" },
  { id: "step-05-publish", titleKo: "단행본·연재 출고", titleEn: "Print & Serial Release", src: "/brand/gemini-ultra-process/step-05-publish.webp" },
]);

export interface GeminiUltraShowcaseEntry {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly src: string;
}

export const GEMINI_ULTRA_COMMUNITY_4: readonly GeminiUltraShowcaseEntry[] = Object.freeze([
  { id: "showcase-community-table", titleKo: "루프탑 동인지 카페 모임", titleEn: "Rooftop Zine Cafe Gathering", src: "/brand/gemini-ultra-community/showcase-community-table.webp" },
  { id: "showcase-play-dice", titleKo: "스토리 주사위와 카드 놀이", titleEn: "Story Dice & Prompt Cards", src: "/brand/gemini-ultra-community/showcase-play-dice.webp" },
  { id: "showcase-member-atelier", titleKo: "창작자 전용 가죽 스케치북", titleEn: "Creator Leather Sketchbook Desk", src: "/brand/gemini-ultra-community/showcase-member-atelier.webp" },
  { id: "showcase-eng-blueprint", titleKo: "기술 자료실과 롤 도면", titleEn: "Engineering Reference Archive", src: "/brand/gemini-ultra-community/showcase-eng-blueprint.webp" },
]);

export interface NotebookLmVisualSheetEntry {
  readonly id: string;
  readonly kind: "infographic" | "comic" | "slides";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly width: number;
  readonly height: number;
  readonly src: string;
}

export const NOTEBOOKLM_INFOGRAPHICS_6: readonly NotebookLmVisualSheetEntry[] = Object.freeze([
  { id: "info-live-ink", kind: "infographic", titleKo: "4단계 Live Ink 작화 파이프라인", titleEn: "4-Stage Live Ink Pipeline", badgeKo: "인포그래픽", badgeEn: "Infographic", width: 1200, height: 675, src: "/brand/notebooklm-infographics/live-ink-pipeline.webp" },
  { id: "info-global-lettering", kind: "infographic", titleKo: "글로벌 식자·효과음 현지화", titleEn: "Global Lettering & SFX Guide", badgeKo: "인포그래픽", badgeEn: "Infographic", width: 1200, height: 675, src: "/brand/notebooklm-infographics/global-lettering.webp" },
  { id: "info-crdt-collab", kind: "infographic", titleKo: "웹툰 팀 실시간 CRDT 협업", titleEn: "Realtime CRDT Collaboration", badgeKo: "인포그래픽", badgeEn: "Infographic", width: 1200, height: 675, src: "/brand/notebooklm-infographics/crdt-collab.webp" },
  { id: "info-rights-c2pa", kind: "infographic", titleKo: "Rights BOM · C2PA 권리 증빙", titleEn: "Rights BOM & C2PA Provenance", badgeKo: "인포그래픽", badgeEn: "Infographic", width: 1200, height: 675, src: "/brand/notebooklm-infographics/rights-c2pa.webp" },
  { id: "info-platform-preflight", kind: "infographic", titleKo: "플랫폼 출고 프리플라이트 4단계", titleEn: "4-Step Platform Preflight", badgeKo: "인포그래픽", badgeEn: "Infographic", width: 1200, height: 675, src: "/brand/notebooklm-infographics/platform-preflight.webp" },
  { id: "info-storyboard-pacing", kind: "infographic", titleKo: "세로 스크롤 연출·오디오 마스터", titleEn: "Vertical Scroll & Audio Pacing", badgeKo: "인포그래픽", badgeEn: "Infographic", width: 1200, height: 675, src: "/brand/notebooklm-infographics/storyboard-pacing.webp" },
]);

export const NOTEBOOKLM_COMICS_AND_SLIDES_7: readonly NotebookLmVisualSheetEntry[] = Object.freeze([
  { id: "comic-live-ink", kind: "comic", titleKo: "3D가 손그림 웹툰이 되는 4단계", titleEn: "4 Steps from 3D to Hand-Inked", badgeKo: "학습 만화", badgeEn: "Comic", width: 768, height: 432, src: "/brand/notebooklm-comics/live-ink-pipeline-comic-cover.webp" },
  { id: "comic-global-lettering", kind: "comic", titleKo: "식자·레이어 분리 에피소드", titleEn: "Layer Separation Story", badgeKo: "학습 만화", badgeEn: "Comic", width: 768, height: 432, src: "/brand/notebooklm-comics/global-lettering-comic-cover.webp" },
  { id: "comic-rights-c2pa", kind: "comic", titleKo: "작가와 PD의 권리 명세서 점검", titleEn: "Rights BOM Check Episode", badgeKo: "학습 만화", badgeEn: "Comic", width: 768, height: 432, src: "/brand/notebooklm-comics/rights-c2pa-comic-cover.webp" },
  { id: "comic-platform-preflight", kind: "comic", titleKo: "마감 10분 전 프리플라이트 구조", titleEn: "10-Minute Preflight Rescue", badgeKo: "학습 만화", badgeEn: "Comic", width: 768, height: 432, src: "/brand/notebooklm-comics/platform-preflight-comic-cover.webp" },
  { id: "comic-storyboard-pacing", kind: "comic", titleKo: "엄지 속도를 조절하는 여백의 비밀", titleEn: "Scroll Gutter Rhythm Story", badgeKo: "학습 만화", badgeEn: "Comic", width: 768, height: 432, src: "/brand/notebooklm-comics/storyboard-pacing-comic-cover.webp" },
  { id: "slides-live-ink", kind: "slides", titleKo: "디지털 그리드에서 종이 질감으로", titleEn: "Grid to Paper: Live Ink Deck", badgeKo: "슬라이드", badgeEn: "Slides", width: 960, height: 540, src: "/brand/notebooklm-comics/live-ink-pipeline-slides-cover.webp" },
  { id: "slides-platform-preflight", kind: "slides", titleKo: "6대 플랫폼 출고 체크리스트 덱", titleEn: "6-Platform Preflight Deck", badgeKo: "슬라이드", badgeEn: "Slides", width: 960, height: 540, src: "/brand/notebooklm-comics/platform-preflight-slides-cover.webp" },
]);

export const GOOGLE_ULTRA_MEDIA_PACK_TOTALS = Object.freeze({
  socialHooks: FLOW_SOCIAL_HOOKS_10.length,
  veoStudies: GEMINI_VEO_STUDIES_5.length,
  audioGuides: NOTEBOOKLM_AUDIO_GUIDES_6.length,
  videoGuides: NOTEBOOKLM_VIDEO_GUIDES_6.length,
  processSteps: GEMINI_ULTRA_PROCESS_STEPS_5.length,
  communityShowcases: GEMINI_ULTRA_COMMUNITY_4.length,
  infographics: NOTEBOOKLM_INFOGRAPHICS_6.length,
  comicsAndSlides: NOTEBOOKLM_COMICS_AND_SLIDES_7.length,
  screentoneSwatches: ATELIER_SCREENTONE_SWATCHES_8.length,
});
