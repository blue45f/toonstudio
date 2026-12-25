/**
 * 마켓 상거래·브랜드 정책·기술 벤치마크·커뮤니티 실습 24개 정적 화면
 * 시청각 미디어 카탈로그.
 * Google Flow 16:9 쇼케이스 릴 10편(Veo 3.1 Lite),
 * NotebookLM ULTRA 한국어 동영상 개요 4편·심층 오디오 가이드 4편(-16 LUFS)·
 * 인포그래픽 4종·슬라이드 표지 4종·학습 만화 표지 4종,
 * Gemini Ultra 작업실 비네트·무드 스터디 16종을 클릭 후 마운트(preload="none")로 제공한다.
 * 24종 페이지 히어로는 `atelier-ultra-page-heroes.ts`에서 관리한다.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export {
  ATELIER_ULTRA_PAGE_HEROES_24,
  resolveAtelierUltraHeroLocale,
  type AtelierUltraHeroChip,
  type AtelierUltraHeroKey,
  type AtelierUltraPageHero,
  type ResolvedAtelierUltraHeroCopy,
} from "./atelier-ultra-page-heroes";

export interface FlowShowcaseReel {
  readonly id:
    | "showcase-reel-benchmark-dial"
    | "showcase-reel-blueprint-compass"
    | "showcase-reel-brand-cinema"
    | "showcase-reel-calendar-folio"
    | "showcase-reel-cloud-vault"
    | "showcase-reel-eng-prism"
    | "showcase-reel-market-curio"
    | "showcase-reel-pencafe-tea"
    | "showcase-reel-seller-counter"
    | "showcase-reel-trace-vellum";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly durationLabel: "0:08";
  readonly videoSrc: string;
  readonly posterSrc: string;
}

export interface NotebookLmAtlasVideo {
  readonly id:
    | "nbvid-atlas-market-commerce"
    | "nbvid-atlas-brand-business"
    | "nbvid-atlas-eng-benchmarks"
    | "nbvid-atlas-community-learn";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly durationLabel: string;
  readonly videoSrc: string;
  readonly posterSrc: string;
}

export interface NotebookLmAtlasAudioGuide {
  readonly id:
    | "guide-atlas-market-commerce"
    | "guide-atlas-brand-business"
    | "guide-atlas-eng-benchmarks"
    | "guide-atlas-community-learn";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly cover: string;
  readonly src: string;
  readonly captionsSrc: string;
}

export interface NotebookLmAtlasInfographic {
  readonly id:
    | "studio-atlas-market-commerce"
    | "studio-atlas-brand-business"
    | "studio-atlas-eng-benchmarks"
    | "studio-atlas-community-learn";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export interface NotebookLmAtlasSlideOrComic {
  readonly id:
    | "slide-atlas-market-commerce-cover"
    | "slide-atlas-brand-business-cover"
    | "slide-atlas-eng-benchmarks-cover"
    | "slide-atlas-community-learn-cover"
    | "comic-atlas-market-commerce-cover"
    | "comic-atlas-brand-business-cover"
    | "comic-atlas-eng-benchmarks-cover"
    | "comic-atlas-community-learn-cover";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export interface GeminiStudioVignette {
  readonly id:
    | "vignette-market-basket"
    | "vignette-cloud-drawers"
    | "vignette-brand-diorama"
    | "vignette-charter-seal"
    | "vignette-system-joinery"
    | "vignette-benchmark-brass"
    | "vignette-pencafe-table"
    | "vignette-trace-calendar"
    | "mood-plate-morning-ink"
    | "mood-plate-rainy-window"
    | "mood-plate-golden-draft"
    | "mood-plate-botanical-palette"
    | "mood-plate-wooden-maquette"
    | "mood-plate-evening-lantern"
    | "mood-plate-paper-mill"
    | "mood-plate-gallery-wall";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly tagKo: string;
  readonly tagEn: string;
  readonly src: string;
  readonly width: 800;
  readonly height: 600;
}

export const FLOW_ATELIER_SHOWCASE_REELS_10: readonly FlowShowcaseReel[] = Object.freeze([
  {
    id: "showcase-reel-market-curio",
    titleKo: "마켓 소재 선반과 도자기 브러시 진열대",
    titleEn: "Market Curio Shelf & Ceramic Brush Tray",
    badgeKo: "마켓 릴",
    badgeEn: "Market Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-market-curio.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-market-curio-poster.webp",
  },
  {
    id: "showcase-reel-cloud-vault",
    titleKo: "아침 햇살이 드는 원목 보관함 서랍",
    titleEn: "Sunlit Wooden Archive Vault Drawer",
    badgeKo: "보관함 릴",
    badgeEn: "Vault Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-cloud-vault.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-cloud-vault-poster.webp",
  },
  {
    id: "showcase-reel-seller-counter",
    titleKo: "셀러 작업대와 황동 저울 포장 테이블",
    titleEn: "Seller Counter & Brass Balance Scale",
    badgeKo: "셀러 릴",
    badgeEn: "Seller Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-seller-counter.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-seller-counter-poster.webp",
  },
  {
    id: "showcase-reel-brand-cinema",
    titleKo: "따뜻한 조명의 종이극장 디오라마 무대",
    titleEn: "Warm Paper Theater Diorama Stage",
    badgeKo: "브랜드 릴",
    badgeEn: "Brand Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-brand-cinema.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-brand-cinema-poster.webp",
  },
  {
    id: "showcase-reel-blueprint-compass",
    titleKo: "설계 도면 위의 황동 컴퍼스와 녹색 잉크",
    titleEn: "Brass Compass & Green Ink on Blueprint",
    badgeKo: "제휴·계획 릴",
    badgeEn: "Plan Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-blueprint-compass.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-blueprint-compass-poster.webp",
  },
  {
    id: "showcase-reel-eng-prism",
    titleKo: "광학 프리즘과 정밀 황동 톱니바퀴",
    titleEn: "Optical Prism & Precision Brass Gears",
    badgeKo: "아키텍처 릴",
    badgeEn: "Engine Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-eng-prism.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-eng-prism-poster.webp",
  },
  {
    id: "showcase-reel-benchmark-dial",
    titleKo: "황동 수평계와 프레임 측정 작업대",
    titleEn: "Brass Spirit Level & Frame Gauge Bench",
    badgeKo: "벤치마크 릴",
    badgeEn: "Benchmark Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-benchmark-dial.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-benchmark-dial-poster.webp",
  },
  {
    id: "showcase-reel-pencafe-tea",
    titleKo: "청자 찻주전자와 열린 스케치북 창가",
    titleEn: "Celadon Teapot & Open Sketchbook Window",
    badgeKo: "펜카페 릴",
    badgeEn: "Pencafe Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-pencafe-tea.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-pencafe-tea-poster.webp",
  },
  {
    id: "showcase-reel-trace-vellum",
    titleKo: "반투명 트레이싱지 아래 잎맥 선화 습작",
    titleEn: "Botanical Line Study Under Translucent Vellum",
    badgeKo: "트레이스 릴",
    badgeEn: "Trace Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-trace-vellum.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-trace-vellum-poster.webp",
  },
  {
    id: "showcase-reel-calendar-folio",
    titleKo: "은행잎 책갈피와 린넨 연재 일정표",
    titleEn: "Ginkgo Bookmark & Linen Schedule Folio",
    badgeKo: "캘린더 릴",
    badgeEn: "Calendar Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-calendar-folio.mp4",
    posterSrc: "/brand/flow-atelier-showcase-reels/showcase-reel-calendar-folio-poster.webp",
  },
]);

export const NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4: readonly NotebookLmAtlasVideo[] = Object.freeze([
  {
    id: "nbvid-atlas-market-commerce",
    titleKo: "마켓 장바구니·보관함·핏 랩·셀러 흐름 한눈에 보기",
    titleEn: "Market Cart, Cloud Vault, Fit Lab & Seller Overview",
    badgeKo: "마켓·보관",
    badgeEn: "Market Vault",
    durationLabel: "1:15",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-atlas-market-commerce.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-atlas-market-commerce-poster.webp",
  },
  {
    id: "nbvid-atlas-brand-business",
    titleKo: "브랜드 필름·비즈니스 제휴·경쟁 비교·멤버십 핵심 안내",
    titleEn: "Brand Film, Partnerships, Comparison & Membership Overview",
    badgeKo: "브랜드·정책",
    badgeEn: "Brand & Policy",
    durationLabel: "1:07",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-atlas-brand-business.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-atlas-brand-business-poster.webp",
  },
  {
    id: "nbvid-atlas-eng-benchmarks",
    titleKo: "시스템 아키텍처·모듈 도감·벤치마크 투명 공개 해설",
    titleEn: "System Architecture, Module Atlas & Benchmarks Overview",
    badgeKo: "기술·성능",
    badgeEn: "Architecture",
    durationLabel: "1:19",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-atlas-eng-benchmarks.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-atlas-eng-benchmarks-poster.webp",
  },
  {
    id: "nbvid-atlas-community-learn",
    titleKo: "스토리 도구·펜카페·작화 레시피·연출·연재 캘린더 개요",
    titleEn: "Story Tools, Pencafe, Recipes, Direction & Calendar Overview",
    badgeKo: "실습·소통",
    badgeEn: "Craft & Cafe",
    durationLabel: "1:11",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-atlas-community-learn.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-atlas-community-learn-poster.webp",
  },
]);

export const NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4: readonly NotebookLmAtlasAudioGuide[] = Object.freeze([
  {
    id: "guide-atlas-market-commerce",
    titleKo: "마켓 장바구니·클라우드 보관함·보유 소재·핏 랩·셀러 가이드",
    titleEn: "Market Cart, Cloud Library, Owned Assets, Fit Lab & Seller Guide",
    badgeKo: "마켓·보관",
    badgeEn: "Market Vault",
    cover: "/brand/notebooklm-studio-av/studio-atlas-market-commerce.webp",
    src: "/audio/notebooklm-guides/guide-atlas-market-commerce.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-atlas-market-commerce.vtt",
  },
  {
    id: "guide-atlas-brand-business",
    titleKo: "브랜드 필름·비즈니스 제휴·사업 계획·경쟁 비교·멤버십 가이드",
    titleEn: "Brand Film, Partnerships, Business Plan, Comparison & Membership Guide",
    badgeKo: "브랜드·정책",
    badgeEn: "Brand & Policy",
    cover: "/brand/notebooklm-studio-av/studio-atlas-brand-business.webp",
    src: "/audio/notebooklm-guides/guide-atlas-brand-business.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-atlas-brand-business.vtt",
  },
  {
    id: "guide-atlas-eng-benchmarks",
    titleKo: "시스템 아키텍처·모듈 아틀라스·용어 사전·플레이북·벤치마크 가이드",
    titleEn: "System Architecture, Module Atlas, Glossary, Playbook & Benchmarks Guide",
    badgeKo: "기술·성능",
    badgeEn: "Architecture",
    cover: "/brand/notebooklm-studio-av/studio-atlas-eng-benchmarks.webp",
    src: "/audio/notebooklm-guides/guide-atlas-eng-benchmarks.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-atlas-eng-benchmarks.vtt",
  },
  {
    id: "guide-atlas-community-learn",
    titleKo: "스토리 도구·펜카페·작화 레시피·트레이스·연출·연재 캘린더 가이드",
    titleEn: "Story Tools, Pencafe, Craft Recipes, Trace, Direction & Calendar Guide",
    badgeKo: "실습·소통",
    badgeEn: "Craft & Cafe",
    cover: "/brand/notebooklm-studio-av/studio-atlas-community-learn.webp",
    src: "/audio/notebooklm-guides/guide-atlas-community-learn.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-atlas-community-learn.vtt",
  },
]);

export const NOTEBOOKLM_ATLAS_INFOGRAPHICS_4: readonly NotebookLmAtlasInfographic[] = Object.freeze([
  {
    id: "studio-atlas-market-commerce",
    titleKo: "마켓·클라우드 보관함·핏 랩·셀러 통합 인포그래픽",
    titleEn: "Market, Cloud Vault, Fit Lab & Seller Infographic",
    src: "/brand/notebooklm-studio-av/studio-atlas-market-commerce.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-atlas-brand-business",
    titleKo: "브랜드 필름·비즈니스 제휴·멤버십 정책 인포그래픽",
    titleEn: "Brand Film, Partnerships & Membership Policy Infographic",
    src: "/brand/notebooklm-studio-av/studio-atlas-brand-business.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-atlas-eng-benchmarks",
    titleKo: "시스템 아키텍처·용어 사전·벤치마크 인포그래픽",
    titleEn: "System Architecture, Glossary & Benchmarks Infographic",
    src: "/brand/notebooklm-studio-av/studio-atlas-eng-benchmarks.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-atlas-community-learn",
    titleKo: "스토리 도구·트레이스·펜카페·연재 캘린더 인포그래픽",
    titleEn: "Story Tools, Trace, Pencafe & Release Calendar Infographic",
    src: "/brand/notebooklm-studio-av/studio-atlas-community-learn.webp",
    width: 1200,
    height: 675,
  },
]);

export const NOTEBOOKLM_ATLAS_SLIDES_4: readonly NotebookLmAtlasSlideOrComic[] = Object.freeze([
  {
    id: "slide-atlas-market-commerce-cover",
    titleKo: "마켓·보관함·셀러 생태계 요약 슬라이드",
    titleEn: "Market, Cloud Vault & Seller Overview Slides",
    badgeKo: "슬라이드",
    badgeEn: "Slides",
    src: "/brand/notebooklm-comics/slide-atlas-market-commerce-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-atlas-brand-business-cover",
    titleKo: "브랜드·비즈니스 제휴·정책 요약 슬라이드",
    titleEn: "Brand, Business & Policy Overview Slides",
    badgeKo: "슬라이드",
    badgeEn: "Slides",
    src: "/brand/notebooklm-comics/slide-atlas-brand-business-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-atlas-eng-benchmarks-cover",
    titleKo: "엔지니어링 아틀라스·실측 벤치마크 슬라이드",
    titleEn: "Engineering Atlas & Benchmarks Slides",
    badgeKo: "슬라이드",
    badgeEn: "Slides",
    src: "/brand/notebooklm-comics/slide-atlas-eng-benchmarks-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-atlas-community-learn-cover",
    titleKo: "작화 실습·펜카페·연재 일정 요약 슬라이드",
    titleEn: "Craft Study, Pencafe & Calendar Overview Slides",
    badgeKo: "슬라이드",
    badgeEn: "Slides",
    src: "/brand/notebooklm-comics/slide-atlas-community-learn-cover.webp",
    width: 1200,
    height: 675,
  },
]);

export const NOTEBOOKLM_ATLAS_COMICS_4: readonly NotebookLmAtlasSlideOrComic[] = Object.freeze([
  {
    id: "comic-atlas-market-commerce-cover",
    titleKo: "그림 소재도 입어 보고 사세요 — 마켓 핏 랩 만화",
    titleEn: "Try Assets Before Buying — Market Fit Lab Comic",
    badgeKo: "학습 만화",
    badgeEn: "Comic",
    src: "/brand/notebooklm-comics/comic-atlas-market-commerce-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "comic-atlas-brand-business-cover",
    titleKo: "웹에서 바로 그리고 내 그림 지키는 법 — 브랜드 만화",
    titleEn: "Draw in Browser & Protect Your Art — Brand Comic",
    badgeKo: "학습 만화",
    badgeEn: "Comic",
    src: "/brand/notebooklm-comics/comic-atlas-brand-business-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "comic-atlas-eng-benchmarks-cover",
    titleKo: "선 넘지 않는 웹툰 도구의 비밀 — 아키텍처 만화",
    titleEn: "Inside Clean Studio Boundaries — Architecture Comic",
    badgeKo: "학습 만화",
    badgeEn: "Comic",
    src: "/brand/notebooklm-comics/comic-atlas-eng-benchmarks-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "comic-atlas-community-learn-cover",
    titleKo: "밋밋한 컷을 살리는 작화 레시피 — 실습 만화",
    titleEn: "Craft Recipes That Bring Flat Panels Alive — Study Comic",
    badgeKo: "학습 만화",
    badgeEn: "Comic",
    src: "/brand/notebooklm-comics/comic-atlas-community-learn-cover.webp",
    width: 1200,
    height: 675,
  },
]);

export const GEMINI_ULTRA_STUDIO_VIGNETTES_16: readonly GeminiStudioVignette[] = Object.freeze([
  {
    id: "vignette-market-basket",
    titleKo: "수제 브러시와 마켓 장바구니 트레이",
    titleEn: "Handcrafted Brushes & Market Basket Tray",
    tagKo: "마켓",
    tagEn: "Market",
    src: "/brand/gemini-ultra-studio-vignettes/vignette-market-basket.webp",
    width: 800,
    height: 600,
  },
  {
    id: "vignette-cloud-drawers",
    titleKo: "열린 원목 보관함 서랍과 원고 꾸러미",
    titleEn: "Open Cedar Archive Drawers & Bundles",
    tagKo: "보관함",
    tagEn: "Vault",
    src: "/brand/gemini-ultra-studio-vignettes/vignette-cloud-drawers.webp",
    width: 800,
    height: 600,
  },
  {
    id: "vignette-brand-diorama",
    titleKo: "한옥 창살 프레임 종이극장 디오라마",
    titleEn: "Hanok Lattice Paper Theater Diorama",
    tagKo: "브랜드",
    tagEn: "Brand",
    src: "/brand/gemini-ultra-studio-vignettes/vignette-brand-diorama.webp",
    width: 800,
    height: 600,
  },
  {
    id: "vignette-charter-seal",
    titleKo: "초록 리본 멤버십 헌장과 황동 인장",
    titleEn: "Green-Ribbon Charter & Brass Wax Seal",
    tagKo: "정책",
    tagEn: "Policy",
    src: "/brand/gemini-ultra-studio-vignettes/vignette-charter-seal.webp",
    width: 800,
    height: 600,
  },
  {
    id: "vignette-system-joinery",
    titleKo: "짜맞춤 원목 모듈과 광학 프리즘",
    titleEn: "Interlocking Wood Joinery & Optical Prisms",
    tagKo: "아키텍처",
    tagEn: "Modules",
    src: "/brand/gemini-ultra-studio-vignettes/vignette-system-joinery.webp",
    width: 800,
    height: 600,
  },
  {
    id: "vignette-benchmark-brass",
    titleKo: "황동 크로노미터와 기포 수평계",
    titleEn: "Brass Chronometer & Spirit Level",
    tagKo: "벤치마크",
    tagEn: "Metrics",
    src: "/brand/gemini-ultra-studio-vignettes/vignette-benchmark-brass.webp",
    width: 800,
    height: 600,
  },
  {
    id: "vignette-pencafe-table",
    titleKo: "햇살 창가 펜카페 스케치 테이블",
    titleEn: "Sunlit Pencafe Window Sketch Table",
    tagKo: "펜카페",
    tagEn: "Pencafe",
    src: "/brand/gemini-ultra-studio-vignettes/vignette-pencafe-table.webp",
    width: 800,
    height: 600,
  },
  {
    id: "vignette-trace-calendar",
    titleKo: "식물 선화 트레이스 시트와 일정 수첩",
    titleEn: "Botanical Trace Sheets & Schedule Pad",
    tagKo: "실습·일정",
    tagEn: "Practice",
    src: "/brand/gemini-ultra-studio-vignettes/vignette-trace-calendar.webp",
    width: 800,
    height: 600,
  },
  {
    id: "mood-plate-morning-ink",
    titleKo: "한옥 창호 아침 빛과 벼루 먹물 습작",
    titleEn: "Morning Lattice Light & Inkstone Study",
    tagKo: "채광 습작",
    tagEn: "Lighting",
    src: "/brand/gemini-ultra-studio-vignettes/mood-plate-morning-ink.webp",
    width: 800,
    height: 600,
  },
  {
    id: "mood-plate-rainy-window",
    titleKo: "비 오는 날 램프 불빛 아래 작업대",
    titleEn: "Rainy Window Desk Under Brass Lamp",
    tagKo: "분위기 습작",
    tagEn: "Mood Study",
    src: "/brand/gemini-ultra-studio-vignettes/mood-plate-rainy-window.webp",
    width: 800,
    height: 600,
  },
  {
    id: "mood-plate-golden-draft",
    titleKo: "오후 노을 빛이 감도는 세로 콘티 용지",
    titleEn: "Golden-Hour Vertical Storyboard Sheets",
    tagKo: "연출 습작",
    tagEn: "Framing",
    src: "/brand/gemini-ultra-studio-vignettes/mood-plate-golden-draft.webp",
    width: 800,
    height: 600,
  },
  {
    id: "mood-plate-botanical-palette",
    titleKo: "도자기 수채 팔레트와 식물 색감 견본",
    titleEn: "Ceramic Watercolor Palette & Botanical Swatch",
    tagKo: "색채 습작",
    tagEn: "Palette",
    src: "/brand/gemini-ultra-studio-vignettes/mood-plate-botanical-palette.webp",
    width: 800,
    height: 600,
  },
  {
    id: "mood-plate-wooden-maquette",
    titleKo: "미니어처 원목 건축 모형과 투시 도면",
    titleEn: "Miniature Timber Building Maquette & Plans",
    tagKo: "배경 습작",
    tagEn: "3D Stage",
    src: "/brand/gemini-ultra-studio-vignettes/mood-plate-wooden-maquette.webp",
    width: 800,
    height: 600,
  },
  {
    id: "mood-plate-evening-lantern",
    titleKo: "해 질 녘 툇마루 등불과 스케치북",
    titleEn: "Dusk Veranda Paper Lantern & Sketchbooks",
    tagKo: "야경 습작",
    tagEn: "Dusk Study",
    src: "/brand/gemini-ultra-studio-vignettes/mood-plate-evening-lantern.webp",
    width: 800,
    height: 600,
  },
  {
    id: "mood-plate-paper-mill",
    titleKo: "면지 묶음과 대나무 접지칼 질감 연구",
    titleEn: "Deckled Cotton Paper Bundle & Bone Folder",
    tagKo: "지질 습작",
    tagEn: "Paper Grain",
    src: "/brand/gemini-ultra-studio-vignettes/mood-plate-paper-mill.webp",
    width: 800,
    height: 600,
  },
  {
    id: "mood-plate-gallery-wall",
    titleKo: "따뜻한 원목 액자가 걸린 전시 벽면",
    titleEn: "Warm Timber Framed Gallery Wall",
    tagKo: "전시 습작",
    tagEn: "Showcase",
    src: "/brand/gemini-ultra-studio-vignettes/mood-plate-gallery-wall.webp",
    width: 800,
    height: 600,
  },
]);
