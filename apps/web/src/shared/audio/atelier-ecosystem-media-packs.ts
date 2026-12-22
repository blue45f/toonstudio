/**
 * 발견·프로덕션·리서치·생태계·계정·연동 영역 정적 시청각 미디어 카탈로그.
 * NotebookLM ULTRA 한국어 동영상 개요 5편, 한국어 심층 오디오 브리핑 4편(-16 LUFS),
 * 인포그래픽 2종, 슬라이드 커버 4종, Gemini Ultra 생태계 원화 8종을 클릭 후
 * 마운트(preload="none")로 제공한다. 24종 페이지 히어로는
 * `atelier-ecosystem-page-heroes.ts`에서 관리한다.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  type AtelierEcosystemHeroChip,
  type AtelierEcosystemHeroKey,
  type AtelierEcosystemPageHero,
} from "./atelier-ecosystem-page-heroes";

export interface AtelierEcosystemShowcaseArt {
  readonly id:
    | "ecosystem-discover-compass"
    | "ecosystem-cuts-storyboard"
    | "ecosystem-production-ledger"
    | "ecosystem-seller-packaging"
    | "ecosystem-research-desk"
    | "ecosystem-collab-relay"
    | "ecosystem-ai-guardrail"
    | "ecosystem-webhook-console";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly tagKo: string;
  readonly tagEn: string;
  readonly src: string;
  readonly width: 800;
  readonly height: 600;
}

export interface NotebookLmEcosystemVideo {
  readonly id:
    | "nbvid-motion-camera"
    | "nbvid-brush-spatial"
    | "nbvid-market-fit-collab"
    | "nbvid-catalog-reading"
    | "nbvid-community-career";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly durationLabel: string;
  readonly videoSrc: string;
  readonly posterSrc: string;
}

export interface NotebookLmEcosystemAudioGuide {
  readonly id:
    | "guide-production-serialization"
    | "guide-discover-ranking-cuts"
    | "guide-ecosystem-research-fandom"
    | "guide-automation-developer-api";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly cover: string;
  readonly src: string;
  readonly captionsSrc: string;
}

export interface NotebookLmEcosystemInfographic {
  readonly id:
    | "studio-production-serialization"
    | "studio-discover-ranking-cuts";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export interface NotebookLmEcosystemSlide {
  readonly id:
    | "slide-production-serialization"
    | "slide-discover-ranking-cuts"
    | "slide-ecosystem-research-fandom"
    | "slide-automation-developer-api";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export const ATELIER_ECOSYSTEM_SHOWCASE_8: readonly AtelierEcosystemShowcaseArt[] = Object.freeze([
  {
    id: "ecosystem-discover-compass",
    titleKo: "취향 발견 나침반과 선반 큐레이션",
    titleEn: "Discovery Compass & Shelf Curation",
    tagKo: "작품 탐색",
    tagEn: "Discovery",
    src: "/brand/gemini-ultra-ecosystem-craft/ecosystem-discover-compass.webp",
    width: 800,
    height: 600,
  },
  {
    id: "ecosystem-cuts-storyboard",
    titleKo: "세로 숏폼 3컷 리듬 콘티 보드",
    titleEn: "Vertical Short-Form 3-Cut Storyboard",
    tagKo: "컷 스튜디오",
    tagEn: "Cuts Studio",
    src: "/brand/gemini-ultra-ecosystem-craft/ecosystem-cuts-storyboard.webp",
    width: 800,
    height: 600,
  },
  {
    id: "ecosystem-production-ledger",
    titleKo: "주간 연재 원고 벽과 마감 관리",
    titleEn: "Weekly Serialization Wall & Schedule",
    tagKo: "연재 관리",
    tagEn: "Production",
    src: "/brand/gemini-ultra-ecosystem-craft/ecosystem-production-ledger.webp",
    width: 800,
    height: 600,
  },
  {
    id: "ecosystem-seller-packaging",
    titleKo: "소재 패키지 검수와 라이선스 봉인",
    titleEn: "Asset Pack Packaging & Rights Seal",
    tagKo: "판매자 센터",
    tagEn: "Seller Hub",
    src: "/brand/gemini-ultra-ecosystem-craft/ecosystem-seller-packaging.webp",
    width: 800,
    height: 600,
  },
  {
    id: "ecosystem-research-desk",
    titleKo: "합법 건축·질감 고증 리서치 데스크",
    titleEn: "Verified Architecture & Texture Research Desk",
    tagKo: "리서치 데스크",
    tagEn: "Research",
    src: "/brand/gemini-ultra-ecosystem-craft/ecosystem-research-desk.webp",
    width: 800,
    height: 600,
  },
  {
    id: "ecosystem-collab-relay",
    titleKo: "4인 분업 스튜디오 릴레이 작업대",
    titleEn: "Four-Seat Studio Relay Collaboration Desk",
    tagKo: "팀 협업",
    tagEn: "Collaboration",
    src: "/brand/gemini-ultra-ecosystem-craft/ecosystem-collab-relay.webp",
    width: 800,
    height: 600,
  },
  {
    id: "ecosystem-ai-guardrail",
    titleKo: "로컬 우선 AI 제어 다이얼과 가드레일",
    titleEn: "Local-First AI Control Dial & Guardrails",
    tagKo: "AI 설정",
    tagEn: "AI Guardrails",
    src: "/brand/gemini-ultra-ecosystem-craft/ecosystem-ai-guardrail.webp",
    width: 800,
    height: 600,
  },
  {
    id: "ecosystem-webhook-console",
    titleKo: "개방형 외부 연동·웹훅 연결 구조",
    titleEn: "Open Integration & Webhook Joinery",
    tagKo: "연동·개발자",
    tagEn: "Integrations",
    src: "/brand/gemini-ultra-ecosystem-craft/ecosystem-webhook-console.webp",
    width: 800,
    height: 600,
  },
]);

export const NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5: readonly NotebookLmEcosystemVideo[] = Object.freeze([
  {
    id: "nbvid-motion-camera",
    titleKo: "모션 웹툰 카메라 연출·숏폼 리듬 개요",
    titleEn: "Motion Webtoon Camera & Short-Form Rhythm Overview",
    badgeKo: "동영상 브리핑",
    badgeEn: "Video Brief",
    durationLabel: "1:15",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-motion-camera.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-motion-camera-poster.webp",
  },
  {
    id: "nbvid-brush-spatial",
    titleKo: "브러시 감성과 버추얼 공간 연출 핵심",
    titleEn: "Brush Tactility & Virtual Studio Space Essentials",
    badgeKo: "동영상 브리핑",
    badgeEn: "Video Brief",
    durationLabel: "1:27",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-brush-spatial.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-brush-spatial-poster.webp",
  },
  {
    id: "nbvid-market-fit-collab",
    titleKo: "소재 마켓 핏 검증과 팀 연재 협업 흐름",
    titleEn: "Asset Market Fit Checks & Team Serialization Flow",
    badgeKo: "동영상 브리핑",
    badgeEn: "Video Brief",
    durationLabel: "1:20",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-market-fit-collab.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-market-fit-collab-poster.webp",
  },
  {
    id: "nbvid-catalog-reading",
    titleKo: "결정 피로를 줄이는 작품 탐색·서재 큐레이션",
    titleEn: "Calm Webtoon Discovery & Shelf Curation Walkthrough",
    badgeKo: "동영상 브리핑",
    badgeEn: "Video Brief",
    durationLabel: "0:56",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-catalog-reading.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-catalog-reading-poster.webp",
  },
  {
    id: "nbvid-community-career",
    titleKo: "창작자 커뮤니티·커리어·표준 계약 실전 키트",
    titleEn: "Creator Community, Career & Contract Readiness Kit",
    badgeKo: "동영상 브리핑",
    badgeEn: "Video Brief",
    durationLabel: "1:19",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-community-career.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-community-career-poster.webp",
  },
]);

export const NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4: readonly NotebookLmEcosystemAudioGuide[] = Object.freeze([
  {
    id: "guide-production-serialization",
    titleKo: "주간 연재 프로덕션·판매자·얼리액세스 운영 가이드",
    titleEn: "Weekly Production, Seller & Early Access Guide",
    badgeKo: "연재·판매",
    badgeEn: "Production",
    cover: "/brand/notebooklm-studio-av/studio-production-serialization.webp",
    src: "/audio/notebooklm-guides/guide-production-serialization.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-production-serialization.vtt",
  },
  {
    id: "guide-discover-ranking-cuts",
    titleKo: "작품 발견·투명 랭킹·컷 스튜디오 가이드",
    titleEn: "Discovery, Transparent Ranking & Cuts Studio Guide",
    badgeKo: "발견·랭킹",
    badgeEn: "Discovery",
    cover: "/brand/notebooklm-studio-av/studio-discover-ranking-cuts.webp",
    src: "/audio/notebooklm-guides/guide-discover-ranking-cuts.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-discover-ranking-cuts.vtt",
  },
  {
    id: "guide-ecosystem-research-fandom",
    titleKo: "리서치 데스크·창작 교육·협업 및 팬덤 가이드",
    titleEn: "Research Desk, Education, Collaboration & Fandom Guide",
    badgeKo: "생태계·협업",
    badgeEn: "Ecosystem",
    cover: "/brand/notebooklm-comics/slide-ecosystem-research-fandom-cover.webp",
    src: "/audio/notebooklm-guides/guide-ecosystem-research-fandom.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-ecosystem-research-fandom.vtt",
  },
  {
    id: "guide-automation-developer-api",
    titleKo: "내 공간·AI 가드레일·자동화·개발자 API 가이드",
    titleEn: "My Space, AI Guardrails, Automation & Developer API Guide",
    badgeKo: "연동·API",
    badgeEn: "Integrations",
    cover: "/brand/notebooklm-comics/slide-automation-developer-api-cover.webp",
    src: "/audio/notebooklm-guides/guide-automation-developer-api.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-automation-developer-api.vtt",
  },
]);

export const NOTEBOOKLM_ECOSYSTEM_INFOGRAPHICS_2: readonly NotebookLmEcosystemInfographic[] = Object.freeze([
  {
    id: "studio-production-serialization",
    titleKo: "주간 연재 프로덕션 · 판매자 센터 · 얼리액세스 인포그래픽",
    titleEn: "Weekly Production, Seller Center & Early Access Infographic",
    src: "/brand/notebooklm-studio-av/studio-production-serialization.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-discover-ranking-cuts",
    titleKo: "작품 발견 · 투명 랭킹 · 컷 스튜디오 인포그래픽",
    titleEn: "Discovery, Transparent Ranking & Cuts Studio Infographic",
    src: "/brand/notebooklm-studio-av/studio-discover-ranking-cuts.webp",
    width: 1200,
    height: 675,
  },
]);

export const NOTEBOOKLM_ECOSYSTEM_SLIDES_4: readonly NotebookLmEcosystemSlide[] = Object.freeze([
  {
    id: "slide-production-serialization",
    titleKo: "제로 장벽 웹툰 창작·연재 에코시스템 슬라이드",
    titleEn: "Zero-Friction Webtoon Creation & Production Slides",
    badgeKo: "연재 슬라이드",
    badgeEn: "Production",
    src: "/brand/notebooklm-comics/slide-production-serialization-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-discover-ranking-cuts",
    titleKo: "발견·랭킹·컷 스튜디오 플랫폼 플레이북",
    titleEn: "Discovery, Ranking & Cuts Platform Playbook",
    badgeKo: "발견 슬라이드",
    badgeEn: "Discovery",
    src: "/brand/notebooklm-comics/slide-discover-ranking-cuts-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-ecosystem-research-fandom",
    titleKo: "리서치·협업·팬덤 3축 생태계 플레이북",
    titleEn: "Research, Collaboration & Fandom Ecosystem Playbook",
    badgeKo: "생태계 슬라이드",
    badgeEn: "Ecosystem",
    src: "/brand/notebooklm-comics/slide-ecosystem-research-fandom-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-automation-developer-api",
    titleKo: "AI 가드레일·자동화·개발자 확장 아키텍처 슬라이드",
    titleEn: "AI Guardrails, Automation & Developer API Architecture Slides",
    badgeKo: "개발자 슬라이드",
    badgeEn: "Developer",
    src: "/brand/notebooklm-comics/slide-automation-developer-api-cover.webp",
    width: 1200,
    height: 675,
  },
]);
