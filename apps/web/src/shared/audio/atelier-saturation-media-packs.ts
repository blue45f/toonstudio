/**
 * 카탈로그·마켓·커뮤니티·학습·리서치 시청각 에셋 정적 카탈로그.
 * Google Flow Veo 3.1 Lite 모션 릴 10편, Flow Music 오리지널 스튜디오 BGM 6곡(-14 LUFS),
 * NotebookLM ULTRA 한국어 동영상 개요 3편·오디오 브리핑 3편(-16 LUFS)·인포그래픽 3종·
 * 슬라이드 커버 3종, Gemini Ultra 아틀리에 쇼케이스 8종을 클릭 후 마운트(preload="none")로
 * 제공한다. 24종 페이지 히어로는 `atelier-domain-page-heroes.ts`에서 관리한다.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  type AtelierDomainPageHero,
  type AtelierHeroChipCopy,
  type AtelierPageHeroKey,
} from "./atelier-domain-page-heroes";

export interface AtelierShowcaseCard {
  readonly id:
    | "showcase-genre-radar"
    | "showcase-reading-shelf"
    | "showcase-asset-license-bom"
    | "showcase-revenue-ledger"
    | "showcase-critique-salon"
    | "showcase-career-portfolio"
    | "showcase-contract-shield"
    | "showcase-open-data-atlas";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly tagKo: string;
  readonly tagEn: string;
  readonly src: string;
  readonly width: 800;
  readonly height: 600;
}

export interface FlowAtelierBgmTrack {
  readonly id:
    | "catalog-morning-browsing"
    | "market-atelier-curio"
    | "community-salon-tea"
    | "revenue-ledger-calm"
    | "story-lab-midnight-draft"
    | "career-portfolio-horizon";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly moodKo: string;
  readonly moodEn: string;
  readonly src: string;
  readonly durationLabel: "1:15";
  readonly lufsTarget: -14;
}

export interface AtelierVideoBriefing {
  readonly id: string;
  readonly kind: "notebooklm-overview" | "flow-motion-reel";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly videoSrc: string;
  readonly posterSrc: string;
  readonly durationLabel: string;
  readonly mutedDefault: boolean;
}

export interface DomainDeepAudioGuide {
  readonly id: "guide-catalog-reading" | "guide-market-revenue" | "guide-community-career";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly cover: string;
  readonly src: string;
  readonly captionsSrc: string;
  readonly durationSec: 120;
  readonly lufsTarget: -16;
}

export interface DomainInfographicSheet {
  readonly id: "studio-3d-poser-lift3d" | "studio-market-revenue" | "studio-community-career";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export interface DomainSlideCover {
  readonly id: "slide-catalog-reading" | "slide-market-revenue" | "slide-community-career";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export const GEMINI_ULTRA_ATELIER_SHOWCASE_8: readonly AtelierShowcaseCard[] = Object.freeze([
  {
    id: "showcase-genre-radar",
    titleKo: "장르 취향 나침반 · 무드 메달리온",
    titleEn: "Genre Taste Compass & Mood Medallions",
    tagKo: "탐색 · 추천",
    tagEn: "Discover",
    src: "/brand/gemini-ultra-atelier-showcase/showcase-genre-radar.webp",
    width: 800,
    height: 600,
  },
  {
    id: "showcase-reading-shelf",
    titleKo: "삼나무 개인 서재 · 로컬 감상 보관",
    titleEn: "Cedar Personal Shelf & Local Archive",
    tagKo: "서재 · 기록",
    tagEn: "Library",
    src: "/brand/gemini-ultra-atelier-showcase/showcase-reading-shelf.webp",
    width: 800,
    height: 600,
  },
  {
    id: "showcase-asset-license-bom",
    titleKo: "소재 라이선스 견본함 · Rights BOM",
    titleEn: "Asset Swatch Tray & Rights BOM",
    tagKo: "마켓 · 권리",
    tagEn: "Market BOM",
    src: "/brand/gemini-ultra-atelier-showcase/showcase-asset-license-bom.webp",
    width: 800,
    height: 600,
  },
  {
    id: "showcase-revenue-ledger",
    titleKo: "투명 정산 데스크 · 기간별 수익 장부",
    titleEn: "Transparent Settlement Desk & Ledger",
    tagKo: "정산 · 수익",
    tagEn: "Revenue",
    src: "/brand/gemini-ultra-atelier-showcase/showcase-revenue-ledger.webp",
    width: 800,
    height: 600,
  },
  {
    id: "showcase-critique-salon",
    titleKo: "원목 합평 살롱 · 콘티 피드백 테이블",
    titleEn: "Oak Critique Salon & Storyboard Table",
    tagKo: "커뮤니티",
    tagEn: "Community",
    src: "/brand/gemini-ultra-atelier-showcase/showcase-critique-salon.webp",
    width: 800,
    height: 600,
  },
  {
    id: "showcase-career-portfolio",
    titleKo: "창작자 포트폴리오 케이스 · 역할 이력",
    titleEn: "Creator Portfolio Case & Role Track",
    tagKo: "커리어",
    tagEn: "Careers",
    src: "/brand/gemini-ultra-atelier-showcase/showcase-career-portfolio.webp",
    width: 800,
    height: 600,
  },
  {
    id: "showcase-contract-shield",
    titleKo: "표준 계약 검토 · MG·RS 권리 체크",
    titleEn: "Contract Review & MG/RS Rights Shield",
    tagKo: "계약 · 권리",
    tagEn: "Contracts",
    src: "/brand/gemini-ultra-atelier-showcase/showcase-contract-shield.webp",
    width: 800,
    height: 600,
  },
  {
    id: "showcase-open-data-atlas",
    titleKo: "고증 아카이브 · 공공 데이터 도면실",
    titleEn: "Open Data Heritage & Reference Atlas",
    tagKo: "고증 · 자료",
    tagEn: "Open Data",
    src: "/brand/gemini-ultra-atelier-showcase/showcase-open-data-atlas.webp",
    width: 800,
    height: 600,
  },
]);

export const FLOW_ATELIER_BGM_6: readonly FlowAtelierBgmTrack[] = Object.freeze([
  {
    id: "catalog-morning-browsing",
    titleKo: "서점 아침 탐색 · 펠트 피아노 & 기타",
    titleEn: "Morning Bookshop Browse · Felt Piano & Guitar",
    moodKo: "탐색 · 86 BPM",
    moodEn: "Browse · 86 BPM",
    src: "/audio/flow-atelier-bgm/catalog-morning-browsing.mp3",
    durationLabel: "1:15",
    lufsTarget: -14,
  },
  {
    id: "market-atelier-curio",
    titleKo: "소재 공방 로파이 · 로즈 피아노 & 베이스",
    titleEn: "Atelier Curio Lo-Fi · Rhodes & Upright Bass",
    moodKo: "마켓 · 84 BPM",
    moodEn: "Market · 84 BPM",
    src: "/audio/flow-atelier-bgm/market-atelier-curio.mp3",
    durationLabel: "1:15",
    lufsTarget: -14,
  },
  {
    id: "community-salon-tea",
    titleKo: "창작자 살롱 보사노바 · 어쿠스틱 & 플루트",
    titleEn: "Creator Salon Bossa · Guitar & Flute",
    moodKo: "커뮤니티 · 92 BPM",
    moodEn: "Community · 92 BPM",
    src: "/audio/flow-atelier-bgm/community-salon-tea.mp3",
    durationLabel: "1:15",
    lufsTarget: -14,
  },
  {
    id: "revenue-ledger-calm",
    titleKo: "정산 집중 앙상블 · 첼로 & 업라이트 피아노",
    titleEn: "Ledger Chamber Focus · Cello & Piano",
    moodKo: "정산 · 82 BPM",
    moodEn: "Revenue · 82 BPM",
    src: "/audio/flow-atelier-bgm/revenue-ledger-calm.mp3",
    durationLabel: "1:15",
    lufsTarget: -14,
  },
  {
    id: "story-lab-midnight-draft",
    titleKo: "심야 콘티 집필 · 빗소리와 펠트 피아노",
    titleEn: "Midnight Storyboard Draft · Rain & Piano",
    moodKo: "스토리 · 78 BPM",
    moodEn: "Story Lab · 78 BPM",
    src: "/audio/flow-atelier-bgm/story-lab-midnight-draft.mp3",
    durationLabel: "1:15",
    lufsTarget: -14,
  },
  {
    id: "career-portfolio-horizon",
    titleKo: "포트폴리오 지평선 · 어쿠스틱 스트링",
    titleEn: "Portfolio Horizon · Acoustic & Strings",
    moodKo: "커리어 · 96 BPM",
    moodEn: "Careers · 96 BPM",
    src: "/audio/flow-atelier-bgm/career-portfolio-horizon.mp3",
    durationLabel: "1:15",
    lufsTarget: -14,
  },
]);

export const NOTEBOOKLM_STUDIO_VIDEO_OVERVIEWS_3: readonly AtelierVideoBriefing[] = Object.freeze([
  {
    id: "nbvid-foley-ducking",
    kind: "notebooklm-overview",
    titleKo: "독자 몰입을 높이는 웹툰 오디오 연출과 -9 dB 더킹",
    titleEn: "Webtoon Audio Directing & -9 dB Dialogue Ducking",
    badgeKo: "한국어 동영상 개요",
    badgeEn: "Video Overview (KO)",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-foley-ducking.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-foley-ducking-poster.webp",
    durationLabel: "1:16",
    mutedDefault: false,
  },
  {
    id: "nbvid-3d-poser-lift3d",
    kind: "notebooklm-overview",
    titleKo: "웹툰 연출을 바꾸는 3D 포저·Lift3D·공간 리더 3종",
    titleEn: "3D Poser, Lift3D & Spatial Reader Pipeline",
    badgeKo: "한국어 동영상 개요",
    badgeEn: "Video Overview (KO)",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-3d-poser-lift3d.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-3d-poser-lift3d-poster.webp",
    durationLabel: "1:17",
    mutedDefault: false,
  },
  {
    id: "nbvid-mcp-print-preflight",
    kind: "notebooklm-overview",
    titleKo: "마감 시간을 줄이는 49종 MCP 자동화와 단행본 인쇄 검수",
    titleEn: "49 MCP Automation Tools & Print PDF Preflight",
    badgeKo: "한국어 동영상 개요",
    badgeEn: "Video Overview (KO)",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-mcp-print-preflight.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-mcp-print-preflight-poster.webp",
    durationLabel: "1:11",
    mutedDefault: false,
  },
]);

export const FLOW_ATELIER_VIDEO_CLIPS_10: readonly AtelierVideoBriefing[] = Object.freeze([
  {
    id: "flow-discover-reading-reel",
    kind: "flow-motion-reel",
    titleKo: "햇살 독서 책상 모션 릴",
    titleEn: "Sunlit Reading Desk Motion Reel",
    badgeKo: "탐색 모션",
    badgeEn: "Discover Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-discover-reading-reel.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-discover-reading-reel-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
  {
    id: "flow-market-atelier-reel",
    kind: "flow-motion-reel",
    titleKo: "소재 공방 선반 모션 릴",
    titleEn: "Asset Studio Shelf Motion Reel",
    badgeKo: "마켓 모션",
    badgeEn: "Market Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-market-atelier-reel.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-market-atelier-reel-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
  {
    id: "flow-community-critique-reel",
    kind: "flow-motion-reel",
    titleKo: "창작자 합평 살롱 모션 릴",
    titleEn: "Creator Critique Salon Motion Reel",
    badgeKo: "커뮤니티 모션",
    badgeEn: "Salon Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-community-critique-reel.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-community-critique-reel-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
  {
    id: "flow-creator-revenue-reel",
    kind: "flow-motion-reel",
    titleKo: "출판 정산 데스크 모션 릴",
    titleEn: "Publishing Settlement Desk Motion Reel",
    badgeKo: "정산 모션",
    badgeEn: "Revenue Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-creator-revenue-reel.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-creator-revenue-reel-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
  {
    id: "flow-story-lab-boarding",
    kind: "flow-motion-reel",
    titleKo: "스토리보드 코르크 보드 모션 릴",
    titleEn: "Storyboard Index Wall Motion Reel",
    badgeKo: "스토리 모션",
    badgeEn: "Story Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-story-lab-boarding.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-story-lab-boarding-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
  {
    id: "flow-career-portfolio-reel",
    kind: "flow-motion-reel",
    titleKo: "일러스트 포트폴리오 개봉 모션 릴",
    titleEn: "Illustrator Portfolio Folio Motion Reel",
    badgeKo: "커리어 모션",
    badgeEn: "Portfolio Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-career-portfolio-reel.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-career-portfolio-reel-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
  {
    id: "flow-open-data-research",
    kind: "flow-motion-reel",
    titleKo: "고증 도면 아카이브 모션 릴",
    titleEn: "Heritage Reference Desk Motion Reel",
    badgeKo: "고증 모션",
    badgeEn: "Archive Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-open-data-research.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-open-data-research-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
  {
    id: "flow-benchmark-canvas-reel",
    kind: "flow-motion-reel",
    titleKo: "액정 펜 디스플레이 작업실 모션 릴",
    titleEn: "Pen Display Drafting Studio Motion Reel",
    badgeKo: "비교 모션",
    badgeEn: "Canvas Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-benchmark-canvas-reel.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-benchmark-canvas-reel-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
  {
    id: "flow-library-shelf-motion",
    kind: "flow-motion-reel",
    titleKo: "삼나무 단행본 서재 모션 릴",
    titleEn: "Cedar Comic Library Shelf Motion Reel",
    badgeKo: "서재 모션",
    badgeEn: "Shelf Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-library-shelf-motion.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-library-shelf-motion-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
  {
    id: "flow-contract-shield-motion",
    kind: "flow-motion-reel",
    titleKo: "계약서 검토 데스크 모션 릴",
    titleEn: "Creator Rights Folio Motion Reel",
    badgeKo: "계약 모션",
    badgeEn: "Rights Reel",
    videoSrc: "/brand/flow-atelier-clips/flow-contract-shield-motion.mp4",
    posterSrc: "/brand/flow-atelier-clips/flow-contract-shield-motion-poster.webp",
    durationLabel: "0:08",
    mutedDefault: true,
  },
]);

export const NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3: readonly DomainDeepAudioGuide[] = Object.freeze([
  {
    id: "guide-catalog-reading",
    titleKo: "작품 탐색·비교·개인 서재 큐레이션 브리핑",
    titleEn: "Catalog Search, Comparison & Shelf Briefing",
    badgeKo: "탐색·서재",
    badgeEn: "Catalog & Shelf",
    cover: "/brand/notebooklm-comics/slide-catalog-reading-cover.webp",
    src: "/audio/notebooklm-guides/guide-catalog-reading.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-catalog-reading.vtt",
    durationSec: 120,
    lufsTarget: -16,
  },
  {
    id: "guide-market-revenue",
    titleKo: "소재 마켓·Rights BOM·창작자 정산 브리핑",
    titleEn: "Asset Market, Rights BOM & Settlement Briefing",
    badgeKo: "마켓·정산",
    badgeEn: "Market & Revenue",
    cover: "/brand/notebooklm-studio-av/studio-market-revenue.webp",
    src: "/audio/notebooklm-guides/guide-market-revenue.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-market-revenue.vtt",
    durationSec: 120,
    lufsTarget: -16,
  },
  {
    id: "guide-community-career",
    titleKo: "커뮤니티·웹툰 커리어·계약 체크리스트 브리핑",
    titleEn: "Community, Webtoon Career & Contract Briefing",
    badgeKo: "커리어·계약",
    badgeEn: "Career & Contract",
    cover: "/brand/notebooklm-studio-av/studio-community-career.webp",
    src: "/audio/notebooklm-guides/guide-community-career.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-community-career.vtt",
    durationSec: 120,
    lufsTarget: -16,
  },
]);

export const NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3: readonly DomainInfographicSheet[] = Object.freeze([
  {
    id: "studio-3d-poser-lift3d",
    titleKo: "3D 포저·Lift3D·공간 리더 실전 파이프라인",
    titleEn: "3D Poser, Lift3D & Spatial Reader Pipeline",
    src: "/brand/notebooklm-studio-av/studio-3d-poser-lift3d.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-market-revenue",
    titleKo: "소재 마켓·Rights BOM·정산 생태계 가이드",
    titleEn: "Asset Market, Rights BOM & Revenue Guide",
    src: "/brand/notebooklm-studio-av/studio-market-revenue.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-community-career",
    titleKo: "커뮤니티·커리어·표준 계약 점검 가이드",
    titleEn: "Community, Career & Contract Checklist Guide",
    src: "/brand/notebooklm-studio-av/studio-community-career.webp",
    width: 1200,
    height: 675,
  },
]);

export const NOTEBOOKLM_DOMAIN_SLIDES_3: readonly DomainSlideCover[] = Object.freeze([
  {
    id: "slide-catalog-reading",
    titleKo: "툰스튜디오 탐색·독서 큐레이션 설계도",
    titleEn: "ToonStudio Discovery & Reading Blueprint",
    badgeKo: "탐색 슬라이드",
    badgeEn: "Catalog Slides",
    src: "/brand/notebooklm-comics/slide-catalog-reading-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-market-revenue",
    titleKo: "통합 창작·수익화 마켓 에코시스템",
    titleEn: "Unified Creation & Monetization Ecosystem",
    badgeKo: "마켓 슬라이드",
    badgeEn: "Market Slides",
    src: "/brand/notebooklm-comics/slide-market-revenue-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-community-career",
    titleKo: "창작자 협업·커리어 블루프린트",
    titleEn: "Creator Collaboration & Career Blueprint",
    badgeKo: "커리어 슬라이드",
    badgeEn: "Career Slides",
    src: "/brand/notebooklm-comics/slide-community-career-cover.webp",
    width: 1200,
    height: 675,
  },
]);
