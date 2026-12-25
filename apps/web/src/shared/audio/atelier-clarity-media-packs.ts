/**
 * 계정·포인트·메시지·캐릭터·뉴스레터·만화 서재·소재 도감·오픈 자료·출처·소식·스토리 랩·
 * 컷 피드·협업·홍보·출고·결제·놀이터·학습·공정·작가 지원·디자인·드로잉 비교 영역
 * 정적 시청각 미디어 카탈로그.
 * Google Flow 16:9 앰비언트 클립 10편(Veo 3.1 Lite), Flow Music 오리지널 BGM 7곡(-14 LUFS),
 * NotebookLM ULTRA 한국어 동영상 개요 4편·심층 오디오 브리핑 4편(-16 LUFS)·인포그래픽 2종·슬라이드 4종,
 * Gemini Ultra 시각 요약 카드 8종을 클릭 후 마운트(preload="none")로 제공한다.
 * 24종 페이지 히어로는 `atelier-clarity-page-heroes.ts`에서 관리한다.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export {
  ATELIER_CLARITY_PAGE_HEROES_24,
  resolveAtelierClarityHeroLocale,
  type AtelierClarityHeroChip,
  type AtelierClarityHeroKey,
  type AtelierClarityPageHero,
  type ResolvedAtelierClarityHeroCopy,
} from "./atelier-clarity-page-heroes";

export interface FlowSimplicityVideoClip {
  readonly id:
    | "simplicity-clip-account-ledger"
    | "simplicity-clip-collab-table"
    | "simplicity-clip-correspondence"
    | "simplicity-clip-design-tiles"
    | "simplicity-clip-desk-glide"
    | "simplicity-clip-library-shelf"
    | "simplicity-clip-publish-parcel"
    | "simplicity-clip-swatch-tray"
    | "simplicity-clip-vertical-cuts"
    | "simplicity-clip-workflow-steps";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly durationLabel: "0:08";
  readonly videoSrc: string;
  readonly posterSrc: string;
}

export interface FlowClarityBgmTrack {
  readonly id:
    | "clarity-account-morning"
    | "clarity-cuts-rhythm"
    | "clarity-design-evening"
    | "clarity-library-pages"
    | "clarity-publish-horizon"
    | "clarity-salon-correspondence"
    | "clarity-workflow-focus";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly moodKo: string;
  readonly moodEn: string;
  readonly durationLabel: "1:30";
  readonly src: string;
}

export interface NotebookLmClarityVideo {
  readonly id:
    | "nbvid-clarity-account-messages"
    | "nbvid-clarity-library-materials"
    | "nbvid-clarity-cuts-publish"
    | "nbvid-clarity-workflow-engineering";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly durationLabel: string;
  readonly videoSrc: string;
  readonly posterSrc: string;
}

export interface NotebookLmClarityAudioGuide {
  readonly id:
    | "guide-clarity-account-messages"
    | "guide-clarity-library-materials"
    | "guide-clarity-cuts-publish"
    | "guide-clarity-workflow-engineering";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly cover: string;
  readonly src: string;
  readonly captionsSrc: string;
}

export interface NotebookLmClarityInfographic {
  readonly id:
    | "studio-clarity-library-materials"
    | "studio-clarity-workflow-engineering";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export interface NotebookLmClaritySlide {
  readonly id:
    | "slide-clarity-account-messages-cover"
    | "slide-clarity-library-materials-cover"
    | "slide-clarity-cuts-publish-cover"
    | "slide-clarity-workflow-engineering-cover";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export interface GeminiClarityQuickCard {
  readonly id:
    | "clarity-card-account-desk"
    | "clarity-card-salon-letter"
    | "clarity-card-edition-atlas"
    | "clarity-card-source-workbench"
    | "clarity-card-cuts-collab"
    | "clarity-card-publish-checkout"
    | "clarity-card-classes-workflow"
    | "clarity-card-care-engine";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly tagKo: string;
  readonly tagEn: string;
  readonly src: string;
  readonly width: 800;
  readonly height: 600;
}

export const FLOW_SIMPLICITY_VIDEO_CLIPS_10: readonly FlowSimplicityVideoClip[] = Object.freeze([
  {
    id: "simplicity-clip-desk-glide",
    titleKo: "아침 햇살이 스치는 작화 책상",
    titleEn: "Sunlit Drafting Desk Glide",
    badgeKo: "아틀리에 릴",
    badgeEn: "Atelier Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-desk-glide.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-desk-glide-poster.webp",
  },
  {
    id: "simplicity-clip-swatch-tray",
    titleKo: "수제 종이·잉크 질감 스와치 쟁반",
    titleEn: "Handmade Paper & Ink Swatch Tray",
    badgeKo: "소재 릴",
    badgeEn: "Material Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-swatch-tray.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-swatch-tray-poster.webp",
  },
  {
    id: "simplicity-clip-vertical-cuts",
    titleKo: "세로 원목 컷 프레임 무대",
    titleEn: "Vertical Wooden Cut Frames",
    badgeKo: "컷 피드 릴",
    badgeEn: "Cuts Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-vertical-cuts.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-vertical-cuts-poster.webp",
  },
  {
    id: "simplicity-clip-workflow-steps",
    titleKo: "기획부터 단행본까지 5단계 작업대",
    titleEn: "Five-Station Production Workbench",
    badgeKo: "제작 공정 릴",
    badgeEn: "Workflow Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-workflow-steps.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-workflow-steps-poster.webp",
  },
  {
    id: "simplicity-clip-correspondence",
    titleKo: "밀랍 인장 편지와 청자 찻잔",
    titleEn: "Wax-Sealed Letter & Celadon Tea",
    badgeKo: "대화 릴",
    badgeEn: "Salon Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-correspondence.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-correspondence-poster.webp",
  },
  {
    id: "simplicity-clip-library-shelf",
    titleKo: "삼나무 서재의 천 양장 단행본",
    titleEn: "Sunlit Cedar Comic Library",
    badgeKo: "서재 릴",
    badgeEn: "Library Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-library-shelf.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-library-shelf-poster.webp",
  },
  {
    id: "simplicity-clip-account-ledger",
    titleKo: "황동 코인과 포인트 원장 트레이",
    titleEn: "Brass Tokens & Ledger Tray",
    badgeKo: "포인트 릴",
    badgeEn: "Ledger Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-account-ledger.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-account-ledger-poster.webp",
  },
  {
    id: "simplicity-clip-collab-table",
    titleKo: "햇살 드는 4인 공동 작화 테이블",
    titleEn: "Four-Seat Collaboration Table",
    badgeKo: "협업 릴",
    badgeEn: "Collab Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-collab-table.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-collab-table-poster.webp",
  },
  {
    id: "simplicity-clip-publish-parcel",
    titleKo: "린넨 포장 소재 꾸러미와 출고 카운터",
    titleEn: "Linen Asset Parcel & Dispatch Desk",
    badgeKo: "출고 릴",
    badgeEn: "Release Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-publish-parcel.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-publish-parcel-poster.webp",
  },
  {
    id: "simplicity-clip-design-tiles",
    titleKo: "유약 색 타일과 정밀 황동 컴퍼스",
    titleEn: "Glazed Color Tiles & Brass Compasses",
    badgeKo: "디자인 토큰 릴",
    badgeEn: "Tokens Reel",
    durationLabel: "0:08",
    videoSrc: "/brand/flow-simplicity-clips/simplicity-clip-design-tiles.mp4",
    posterSrc: "/brand/flow-simplicity-clips/simplicity-clip-design-tiles-poster.webp",
  },
]);

export const FLOW_CLARITY_BGM_7: readonly FlowClarityBgmTrack[] = Object.freeze([
  {
    id: "clarity-account-morning",
    titleKo: "아침 작업실 정리 — 펠트 피아노 & 기타",
    titleEn: "Morning Atelier Desk — Felt Piano & Guitar",
    moodKo: "차분한 시작",
    moodEn: "Calm Start",
    durationLabel: "1:30",
    src: "/audio/flow-atelier-bgm/clarity-account-morning.mp3",
  },
  {
    id: "clarity-library-pages",
    titleKo: "햇살 서재 책장 넘김 — 첼로 & 첼레스타",
    titleEn: "Sunlit Bookshop Pages — Cello & Celesta",
    moodKo: "서재 탐색",
    moodEn: "Library Browse",
    durationLabel: "1:30",
    src: "/audio/flow-atelier-bgm/clarity-library-pages.mp3",
  },
  {
    id: "clarity-cuts-rhythm",
    titleKo: "세로 컷 리듬 스케치 — 로즈 & 업라이트 베이스",
    titleEn: "Vertical Cut Sketch — Rhodes & Upright Bass",
    moodKo: "경쾌한 호흡",
    moodEn: "Crisp Rhythm",
    durationLabel: "1:30",
    src: "/audio/flow-atelier-bgm/clarity-cuts-rhythm.mp3",
  },
  {
    id: "clarity-workflow-focus",
    titleKo: "5단계 공정 몰입 — 그랜드 피아노 & 하프",
    titleEn: "Five-Stage Deep Focus — Grand Piano & Harp",
    moodKo: "깊은 집중",
    moodEn: "Deep Focus",
    durationLabel: "1:30",
    src: "/audio/flow-atelier-bgm/clarity-workflow-focus.mp3",
  },
  {
    id: "clarity-salon-correspondence",
    titleKo: "티 살롱 안부 편지 — 솔로 바이올린 & 어쿠스틱",
    titleEn: "Tea Salon Letter — Solo Violin & Acoustic",
    moodKo: "따뜻한 대화",
    moodEn: "Warm Salon",
    durationLabel: "1:30",
    src: "/audio/flow-atelier-bgm/clarity-salon-correspondence.mp3",
  },
  {
    id: "clarity-publish-horizon",
    titleKo: "연재 출고 이정표 — 어쿠스틱 기타 & 현악",
    titleEn: "Release Milestone — Acoustic Guitar & Strings",
    moodKo: "밝은 마무리",
    moodEn: "Bright Release",
    durationLabel: "1:30",
    src: "/audio/flow-atelier-bgm/clarity-publish-horizon.mp3",
  },
  {
    id: "clarity-design-evening",
    titleKo: "저녁 디자인 테이블 — 첼로 & 하모닉스",
    titleEn: "Evening Design Table — Cello & Harmonics",
    moodKo: "고요한 정돈",
    moodEn: "Quiet Order",
    durationLabel: "1:30",
    src: "/audio/flow-atelier-bgm/clarity-design-evening.mp3",
  },
]);

export const NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4: readonly NotebookLmClarityVideo[] = Object.freeze([
  {
    id: "nbvid-clarity-account-messages",
    titleKo: "계정·포인트·메시지·캐릭터·뉴스레터 초간편 개요",
    titleEn: "Account, Points, Messages & Newsletter Overview",
    badgeKo: "계정·대화",
    badgeEn: "Account & Mail",
    durationLabel: "1:13",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-clarity-account-messages.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-clarity-account-messages-poster.webp",
  },
  {
    id: "nbvid-clarity-library-materials",
    titleKo: "만화 서재·소재 도감·출처 원장·스토리 랩 개요",
    titleEn: "Library, Material Atlas, Sources & Story Lab Overview",
    badgeKo: "서재·자료",
    badgeEn: "Library & Atlas",
    durationLabel: "1:17",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-clarity-library-materials.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-clarity-library-materials-poster.webp",
  },
  {
    id: "nbvid-clarity-cuts-publish",
    titleKo: "세로 컷·협업 모집·출고·마켓 결제·놀이터 개요",
    titleEn: "Cuts, Collab Draft, Publish, Checkout & Play Overview",
    badgeKo: "컷·출고",
    badgeEn: "Cuts & Release",
    durationLabel: "1:21",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-clarity-cuts-publish.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-clarity-cuts-publish-poster.webp",
  },
  {
    id: "nbvid-clarity-workflow-engineering",
    titleKo: "클래스·학습 키트·5단계 공정·작가 지원·비교 개요",
    titleEn: "Classes, Workflow, Creator Support & Compare Overview",
    badgeKo: "학습·공정",
    badgeEn: "Learn & Specs",
    durationLabel: "1:21",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-clarity-workflow-engineering.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-clarity-workflow-engineering-poster.webp",
  },
]);

export const NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4: readonly NotebookLmClarityAudioGuide[] = Object.freeze([
  {
    id: "guide-clarity-account-messages",
    titleKo: "계정·포인트·메시지·캐릭터 설정·뉴스레터 초간편 가이드",
    titleEn: "Account, Points, Messages, Character & Newsletter Guide",
    badgeKo: "계정·대화",
    badgeEn: "Account & Mail",
    cover: "/brand/notebooklm-comics/slide-clarity-account-messages-cover.webp",
    src: "/audio/notebooklm-guides/guide-clarity-account-messages.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-clarity-account-messages.vtt",
  },
  {
    id: "guide-clarity-library-materials",
    titleKo: "만화 서재·소재 도감·오픈 자료·출처 원장·스토리 랩 가이드",
    titleEn: "Comic Library, Material Atlas, Sources & Story Lab Guide",
    badgeKo: "서재·자료",
    badgeEn: "Library & Atlas",
    cover: "/brand/notebooklm-studio-av/studio-clarity-library-materials.webp",
    src: "/audio/notebooklm-guides/guide-clarity-library-materials.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-clarity-library-materials.vtt",
  },
  {
    id: "guide-clarity-cuts-publish",
    titleKo: "세로 컷 피드·협업 모집·홍보·출고·마켓 결제·놀이터 가이드",
    titleEn: "Cuts Feed, Collab Draft, Publish Center, Checkout & Play Guide",
    badgeKo: "컷·출고",
    badgeEn: "Cuts & Release",
    cover: "/brand/notebooklm-comics/slide-clarity-cuts-publish-cover.webp",
    src: "/audio/notebooklm-guides/guide-clarity-cuts-publish.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-clarity-cuts-publish.vtt",
  },
  {
    id: "guide-clarity-workflow-engineering",
    titleKo: "아틀리에 클래스·학습 키트·5단계 공정·작가 지원·디자인·비교 가이드",
    titleEn: "Classes, Study Kits, Workflow, Support, Design & Compare Guide",
    badgeKo: "학습·공정",
    badgeEn: "Learn & Specs",
    cover: "/brand/notebooklm-studio-av/studio-clarity-workflow-engineering.webp",
    src: "/audio/notebooklm-guides/guide-clarity-workflow-engineering.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-clarity-workflow-engineering.vtt",
  },
]);

export const NOTEBOOKLM_CLARITY_INFOGRAPHICS_2: readonly NotebookLmClarityInfographic[] = Object.freeze([
  {
    id: "studio-clarity-library-materials",
    titleKo: "서재·소재 도감·오픈 자료 핵심 흐름 인포그래픽",
    titleEn: "Library, Material Atlas & Open Resources Infographic",
    src: "/brand/notebooklm-studio-av/studio-clarity-library-materials.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-clarity-workflow-engineering",
    titleKo: "웹툰 5단계 제작 공정·창작자 지원 인포그래픽",
    titleEn: "5-Stage Webtoon Production & Creator Support Infographic",
    src: "/brand/notebooklm-studio-av/studio-clarity-workflow-engineering.webp",
    width: 1200,
    height: 675,
  },
]);

export const NOTEBOOKLM_CLARITY_SLIDES_4: readonly NotebookLmClaritySlide[] = Object.freeze([
  {
    id: "slide-clarity-account-messages-cover",
    titleKo: "계정·메시지·뉴스레터 간결 설계 블루프린트",
    titleEn: "Account, Messaging & Newsletter Clarity Blueprint",
    badgeKo: "슬라이드",
    badgeEn: "Slides",
    src: "/brand/notebooklm-comics/slide-clarity-account-messages-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-clarity-library-materials-cover",
    titleKo: "서재·소재 아틀라스·디자인 체계 슬라이드",
    titleEn: "Library, Material Atlas & Design System Slides",
    badgeKo: "슬라이드",
    badgeEn: "Slides",
    src: "/brand/notebooklm-comics/slide-clarity-library-materials-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-clarity-cuts-publish-cover",
    titleKo: "세로 컷·협업·출고 투명 설계도 슬라이드",
    titleEn: "Cuts, Collaboration & Release Blueprint Slides",
    badgeKo: "슬라이드",
    badgeEn: "Slides",
    src: "/brand/notebooklm-comics/slide-clarity-cuts-publish-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-clarity-workflow-engineering-cover",
    titleKo: "웹툰 5단계 공정과 플랫폼 아키텍처 슬라이드",
    titleEn: "5-Stage Workflow & Platform Architecture Slides",
    badgeKo: "슬라이드",
    badgeEn: "Slides",
    src: "/brand/notebooklm-comics/slide-clarity-workflow-engineering-cover.webp",
    width: 1200,
    height: 675,
  },
]);

export const GEMINI_CLARITY_QUICK_CARDS_8: readonly GeminiClarityQuickCard[] = Object.freeze([
  {
    id: "clarity-card-account-desk",
    titleKo: "창작자 인장과 포인트 트레이",
    titleEn: "Creator Seal & Points Tray",
    tagKo: "계정·포인트",
    tagEn: "Account",
    src: "/brand/gemini-ultra-simplicity-cards/clarity-card-account-desk.webp",
    width: 800,
    height: 600,
  },
  {
    id: "clarity-card-salon-letter",
    titleKo: "첫 연락 봉인과 캐릭터 두상",
    titleEn: "Sealed First Letter & Persona Bust",
    tagKo: "메시지·캐릭터",
    tagEn: "Messaging",
    src: "/brand/gemini-ultra-simplicity-cards/clarity-card-salon-letter.webp",
    width: 800,
    height: 600,
  },
  {
    id: "clarity-card-edition-atlas",
    titleKo: "양장 단행본과 스크린톤 서랍",
    titleEn: "Bound Edition & Screentone Drawer",
    tagKo: "서재·소재",
    tagEn: "Library",
    src: "/brand/gemini-ultra-simplicity-cards/clarity-card-edition-atlas.webp",
    width: 800,
    height: 600,
  },
  {
    id: "clarity-card-source-workbench",
    titleKo: "고증 돋보기와 스토리 카드 책상",
    titleEn: "Archive Loupe & Story Card Desk",
    tagKo: "자료·스토리",
    tagEn: "Research",
    src: "/brand/gemini-ultra-simplicity-cards/clarity-card-source-workbench.webp",
    width: 800,
    height: 600,
  },
  {
    id: "clarity-card-cuts-collab",
    titleKo: "세로 컷 프레임과 4인 딥펜 쟁반",
    titleEn: "Vertical Cut Frames & Collab Trays",
    tagKo: "컷·협업",
    tagEn: "Cuts & Team",
    src: "/brand/gemini-ultra-simplicity-cards/clarity-card-cuts-collab.webp",
    width: 800,
    height: 600,
  },
  {
    id: "clarity-card-publish-checkout",
    titleKo: "출고 꾸러미와 권리 결제 트레이",
    titleEn: "Release Parcel & Checkout Trays",
    tagKo: "출고·결제",
    tagEn: "Release",
    src: "/brand/gemini-ultra-simplicity-cards/clarity-card-publish-checkout.webp",
    width: 800,
    height: 600,
  },
  {
    id: "clarity-card-classes-workflow",
    titleKo: "5단계 제작 공정 원목 코스터",
    titleEn: "Five-Stage Craft Coasters",
    tagKo: "학습·공정",
    tagEn: "Workflow",
    src: "/brand/gemini-ultra-simplicity-cards/clarity-card-classes-workflow.webp",
    width: 800,
    height: 600,
  },
  {
    id: "clarity-card-care-engine",
    titleKo: "OKLCH 색 타일과 전통 작화 펜촉",
    titleEn: "OKLCH Glaze Tiles & Classic Nibs",
    tagKo: "지원·디자인",
    tagEn: "Design & Tools",
    src: "/brand/gemini-ultra-simplicity-cards/clarity-card-care-engine.webp",
    width: 800,
    height: 600,
  },
]);
