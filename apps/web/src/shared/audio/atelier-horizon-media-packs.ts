/**
 * 태그·랜덤·레퍼런스·컷 리워드·캐릭터 챗·타임랩스·분기 컷툰·오픈 아카이브·
 * 워크스페이스·알림·API 키·투어·기술·도움말·상태 영역 정적 시청각 미디어 카탈로그.
 * NotebookLM ULTRA 한국어 동영상 개요 4편, 한국어 심층 오디오 브리핑 4편(-16 LUFS),
 * 인포그래픽 3종, 슬라이드 커버 4종, Gemini Horizon 공예 원화 8종,
 * Calm Atelier 스토리카드 11종을 클릭 후 마운트(preload="none")로 제공한다.
 * 24종 페이지 히어로는 `atelier-horizon-page-heroes.ts`에서 관리한다.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export {
  ATELIER_HORIZON_PAGE_HEROES_24,
  resolveAtelierHorizonHeroLocale,
  type AtelierHorizonHeroChip,
  type AtelierHorizonHeroKey,
  type AtelierHorizonPageHero,
  type ResolvedAtelierHorizonHeroCopy,
} from "./atelier-horizon-page-heroes";

export interface FlowAtelierStorycard {
  readonly id:
    | "storycard-tag-taxonomy"
    | "storycard-serendipity-dice"
    | "storycard-citation-folio"
    | "storycard-creator-reward-seal"
    | "storycard-persona-dialogue"
    | "storycard-branching-paths"
    | "storycard-world-bookplate"
    | "storycard-role-desk"
    | "storycard-dispatch-bell"
    | "storycard-key-vault"
    | "storycard-uptime-beacon";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly tagKo: string;
  readonly tagEn: string;
  readonly src: string;
  readonly width: 800;
  readonly height: 600;
}

export interface AtelierHorizonShowcaseArt {
  readonly id:
    | "horizon-tag-constellation"
    | "horizon-timelapse-ink"
    | "horizon-branching-scroll"
    | "horizon-global-library"
    | "horizon-role-atelier"
    | "horizon-letter-press"
    | "horizon-product-compass"
    | "horizon-status-chronometer";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly tagKo: string;
  readonly tagEn: string;
  readonly src: string;
  readonly width: 800;
  readonly height: 600;
}

export interface NotebookLmHorizonVideo {
  readonly id:
    | "nbvid-reader-tags-chat"
    | "nbvid-branching-open-archive"
    | "nbvid-workspace-alerts-apikeys"
    | "nbvid-tour-tech-reliability";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly durationLabel: string;
  readonly videoSrc: string;
  readonly posterSrc: string;
}

export interface NotebookLmHorizonAudioGuide {
  readonly id:
    | "guide-reader-tags-chat"
    | "guide-branching-open-archive"
    | "guide-workspace-alerts-apikeys"
    | "guide-tour-tech-reliability";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly cover: string;
  readonly src: string;
  readonly captionsSrc: string;
}

export interface NotebookLmHorizonInfographic {
  readonly id:
    | "studio-reader-tags-chat"
    | "studio-branching-open-archive"
    | "studio-workspace-alerts-apikeys";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export interface NotebookLmHorizonSlide {
  readonly id:
    | "slide-reader-tags-chat"
    | "slide-branching-open-archive"
    | "slide-workspace-alerts-apikeys"
    | "slide-tour-tech-reliability";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export const FLOW_ATELIER_STORYCARDS_11: readonly FlowAtelierStorycard[] = Object.freeze([
  {
    id: "storycard-tag-taxonomy",
    titleKo: "분위기·소재 태그 견본 트레이",
    titleEn: "Mood & Motif Swatch Taxonomy Tray",
    tagKo: "태그 색인",
    tagEn: "Tags",
    src: "/brand/flow-atelier-storycards/storycard-tag-taxonomy.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-serendipity-dice",
    titleKo: "호두나무 발견 주사위와 첫 화 뽑기",
    titleEn: "Walnut Serendipity Dice & First Episode Pick",
    tagKo: "랜덤 추천",
    tagEn: "Random",
    src: "/brand/flow-atelier-storycards/storycard-serendipity-dice.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-citation-folio",
    titleKo: "출처 표기 도판 바인더와 고증 루페",
    titleEn: "Citation Reference Folio & Craft Loupe",
    tagKo: "레퍼런스",
    tagEn: "References",
    src: "/brand/flow-atelier-storycards/storycard-citation-folio.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-creator-reward-seal",
    titleKo: "컷 리워드 창작자 정산 황동 씰",
    titleEn: "Cuts Creator Reward Brass Seal",
    tagKo: "컷 리워드",
    tagEn: "Rewards",
    src: "/brand/flow-atelier-storycards/storycard-creator-reward-seal.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-persona-dialogue",
    titleKo: "캐릭터 설정 대화 찻잔과 스케치북",
    titleEn: "Character Dialogue Teacups & Sketchbook",
    tagKo: "캐릭터 챗",
    tagEn: "Character Chat",
    src: "/brand/flow-atelier-storycards/storycard-persona-dialogue.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-branching-paths",
    titleKo: "원목 선택지 노드와 분기 컷툰 지도",
    titleEn: "Oak Decision Nodes & Branching Path Map",
    tagKo: "분기 컷툰",
    tagEn: "Branching",
    src: "/brand/flow-atelier-storycards/storycard-branching-paths.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-world-bookplate",
    titleKo: "글로벌 판본 장서와 황동 지구본",
    titleEn: "Global Graphic Editions & Studio Globe",
    tagKo: "글로벌 서지",
    tagEn: "Global Books",
    src: "/brand/flow-atelier-storycards/storycard-world-bookplate.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-role-desk",
    titleKo: "역할별 교체형 원목 작업실 트레이",
    titleEn: "Modular Oak Role Desk Trays",
    tagKo: "역할 설정",
    tagEn: "Role Setup",
    src: "/brand/flow-atelier-storycards/storycard-role-desk.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-dispatch-bell",
    titleKo: "집중을 지키는 탁상 종과 알림 봉투",
    titleEn: "Calm Dispatch Bell & Correspondence Envelopes",
    tagKo: "알림 관리",
    tagEn: "Notifications",
    src: "/brand/flow-atelier-storycards/storycard-dispatch-bell.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-key-vault",
    titleKo: "로컬 보안 경계 호두나무 열쇠 보관함",
    titleEn: "Local-Boundary Walnut API Key Vault",
    tagKo: "API 키",
    tagEn: "API Keys",
    src: "/brand/flow-atelier-storycards/storycard-key-vault.webp",
    width: 800,
    height: 600,
  },
  {
    id: "storycard-uptime-beacon",
    titleKo: "안정 가동 수평계와 작업실 크로노미터",
    titleEn: "Service Uptime Spirit Level & Chronometer",
    tagKo: "서비스 상태",
    tagEn: "Status",
    src: "/brand/flow-atelier-storycards/storycard-uptime-beacon.webp",
    width: 800,
    height: 600,
  },
]);

export const ATELIER_HORIZON_SHOWCASE_8: readonly AtelierHorizonShowcaseArt[] = Object.freeze([
  {
    id: "horizon-tag-constellation",
    titleKo: "도자기 장르 토큰과 태그 연결망",
    titleEn: "Ceramic Motif Tokens & Tag Constellation",
    tagKo: "태그 탐색",
    tagEn: "Tag Index",
    src: "/brand/gemini-ultra-horizon-craft/horizon-tag-constellation.webp",
    width: 800,
    height: 600,
  },
  {
    id: "horizon-timelapse-ink",
    titleKo: "밑그림에서 수채 채색까지 4단계 작화 공정",
    titleEn: "Four-Stage Sketch to Ink-and-Wash Process",
    tagKo: "작화 공정",
    tagEn: "Timelapse",
    src: "/brand/gemini-ultra-horizon-craft/horizon-timelapse-ink.webp",
    width: 800,
    height: 600,
  },
  {
    id: "horizon-branching-scroll",
    titleKo: "황동 축에서 갈라지는 세 갈래 스토리 두루마리",
    titleEn: "Three Branching Linen Story Scrolls",
    tagKo: "분기 컷툰",
    tagEn: "Branching",
    src: "/brand/gemini-ultra-horizon-craft/horizon-branching-scroll.webp",
    width: 800,
    height: 600,
  },
  {
    id: "horizon-global-library",
    titleKo: "해외 단행본 서가와 황동 천구의 독서 테이블",
    titleEn: "Global Graphic Novel Reading Table",
    tagKo: "글로벌 도서",
    tagEn: "Global Books",
    src: "/brand/gemini-ultra-horizon-craft/horizon-global-library.webp",
    width: 800,
    height: 600,
  },
  {
    id: "horizon-role-atelier",
    titleKo: "스케치·채색·콘티 3단 모듈 작업대",
    titleEn: "Three-Tray Modular Role Workstation",
    tagKo: "역할 워크스페이스",
    tagEn: "Workspace",
    src: "/brand/gemini-ultra-horizon-craft/horizon-role-atelier.webp",
    width: 800,
    height: 600,
  },
  {
    id: "horizon-letter-press",
    titleKo: "아침 작업실의 창작 뉴스레터 묶음",
    titleEn: "Morning Atelier Creator Newsletter Bundle",
    tagKo: "뉴스레터",
    tagEn: "Newsletters",
    src: "/brand/gemini-ultra-horizon-craft/horizon-letter-press.webp",
    width: 800,
    height: 600,
  },
  {
    id: "horizon-product-compass",
    titleKo: "전체 공정 설계도와 황동 제도 컴퍼스",
    titleEn: "Atelier Blueprint Desk & Drafting Compass",
    tagKo: "제품 투어",
    tagEn: "Product Tour",
    src: "/brand/gemini-ultra-horizon-craft/horizon-product-compass.webp",
    width: 800,
    height: 600,
  },
  {
    id: "horizon-status-chronometer",
    titleKo: "실시간 가동 관측 크로노미터와 수평계",
    titleEn: "Live Uptime Chronometer & Spirit Level",
    tagKo: "운영 상태",
    tagEn: "Reliability",
    src: "/brand/gemini-ultra-horizon-craft/horizon-status-chronometer.webp",
    width: 800,
    height: 600,
  },
]);

export const NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4: readonly NotebookLmHorizonVideo[] = Object.freeze([
  {
    id: "nbvid-reader-tags-chat",
    titleKo: "태그 탐색·컷 리워드·캐릭터 챗·타임랩스 핵심 개요",
    titleEn: "Tags, Cuts Rewards, Character Chat & Timelapse Overview",
    badgeKo: "동영상 브리핑",
    badgeEn: "Video Brief",
    durationLabel: "1:33",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-reader-tags-chat.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-reader-tags-chat-poster.webp",
  },
  {
    id: "nbvid-branching-open-archive",
    titleKo: "작가 디렉터리·분기 컷툰·오픈 아카이브 흐름 개요",
    titleEn: "Creator Directory, Branching Cuttoon & Open Archive Overview",
    badgeKo: "동영상 브리핑",
    badgeEn: "Video Brief",
    durationLabel: "1:37",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-branching-open-archive.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-branching-open-archive-poster.webp",
  },
  {
    id: "nbvid-workspace-alerts-apikeys",
    titleKo: "역할 워크스페이스·알림 제어·API 키 보안 개요",
    titleEn: "Role Workspace, Alert Controls & API Key Security Overview",
    badgeKo: "동영상 브리핑",
    badgeEn: "Video Brief",
    durationLabel: "1:19",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-workspace-alerts-apikeys.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-workspace-alerts-apikeys-poster.webp",
  },
  {
    id: "nbvid-tour-tech-reliability",
    titleKo: "기능 지도·제품 투어·로컬 엔진·운영 상태 개요",
    titleEn: "Feature Atlas, Tour, Local Engine & Service Status Overview",
    badgeKo: "동영상 브리핑",
    badgeEn: "Video Brief",
    durationLabel: "1:28",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-tour-tech-reliability.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-tour-tech-reliability-poster.webp",
  },
]);

export const NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4: readonly NotebookLmHorizonAudioGuide[] = Object.freeze([
  {
    id: "guide-reader-tags-chat",
    titleKo: "태그 탐색·랜덤 추천·레퍼런스·컷 리워드·캐릭터 챗 가이드",
    titleEn: "Tag Index, Random Picks, References, Rewards & Character Chat Guide",
    badgeKo: "탐색·대화",
    badgeEn: "Tags & Chat",
    cover: "/brand/notebooklm-studio-av/studio-reader-tags-chat.webp",
    src: "/audio/notebooklm-guides/guide-reader-tags-chat.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-reader-tags-chat.vtt",
  },
  {
    id: "guide-branching-open-archive",
    titleKo: "작가 디렉터리·분기 컷툰·협업 모집·오픈 창작 아카이브 가이드",
    titleEn: "Creator Directory, Branching Cuttoon, Positions & Open Archive Guide",
    badgeKo: "분기·아카이브",
    badgeEn: "Branch & Archive",
    cover: "/brand/notebooklm-studio-av/studio-branching-open-archive.webp",
    src: "/audio/notebooklm-guides/guide-branching-open-archive.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-branching-open-archive.vtt",
  },
  {
    id: "guide-workspace-alerts-apikeys",
    titleKo: "기본 설정·역할 워크스페이스·알림·뉴스레터·API 키 보안 가이드",
    titleEn: "Settings, Role Workspace, Alerts, Newsletters & API Key Security Guide",
    badgeKo: "워크스페이스",
    badgeEn: "Workspace",
    cover: "/brand/notebooklm-studio-av/studio-workspace-alerts-apikeys.webp",
    src: "/audio/notebooklm-guides/guide-workspace-alerts-apikeys.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-workspace-alerts-apikeys.vtt",
  },
  {
    id: "guide-tour-tech-reliability",
    titleKo: "기능 개요·제품 투어·이벤트·기술 구조·도움말·서비스 상태 가이드",
    titleEn: "Features, Product Tour, Events, Architecture, Help & Status Guide",
    badgeKo: "투어·기술",
    badgeEn: "Tour & Tech",
    cover: "/brand/notebooklm-comics/slide-tour-tech-reliability-cover.webp",
    src: "/audio/notebooklm-guides/guide-tour-tech-reliability.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-tour-tech-reliability.vtt",
  },
]);

export const NOTEBOOKLM_HORIZON_INFOGRAPHICS_3: readonly NotebookLmHorizonInfographic[] = Object.freeze([
  {
    id: "studio-reader-tags-chat",
    titleKo: "태그 탐색 · 레퍼런스 · 컷 리워드 · 캐릭터 챗 · 타임랩스 인포그래픽",
    titleEn: "Tags, References, Cuts Rewards, Character Chat & Timelapse Infographic",
    src: "/brand/notebooklm-studio-av/studio-reader-tags-chat.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-branching-open-archive",
    titleKo: "작가 디렉터리 · 분기 컷툰 · 글로벌 도서 · 오픈 창작 인포그래픽",
    titleEn: "Creator Directory, Branching Cuttoon & Open Archive Infographic",
    src: "/brand/notebooklm-studio-av/studio-branching-open-archive.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-workspace-alerts-apikeys",
    titleKo: "역할 워크스페이스 · 알림 제어 · API 키 보안 경계 인포그래픽",
    titleEn: "Role Workspace, Alert Controls & API Key Boundary Infographic",
    src: "/brand/notebooklm-studio-av/studio-workspace-alerts-apikeys.webp",
    width: 1200,
    height: 675,
  },
]);

export const NOTEBOOKLM_HORIZON_SLIDES_4: readonly NotebookLmHorizonSlide[] = Object.freeze([
  {
    id: "slide-reader-tags-chat",
    titleKo: "태그 탐색 · 캐릭터 대화 · 공정 공유 슬라이드",
    titleEn: "Tag Discovery, Character Chat & Process Sharing Slides",
    badgeKo: "탐색 슬라이드",
    badgeEn: "Discovery",
    src: "/brand/notebooklm-comics/slide-reader-tags-chat-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-branching-open-archive",
    titleKo: "분기 컷툰 · 오픈 아카이브 협업 플레이북",
    titleEn: "Branching Cuttoon & Open Archive Playbook",
    badgeKo: "아카이브 슬라이드",
    badgeEn: "Archive",
    src: "/brand/notebooklm-comics/slide-branching-open-archive-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-workspace-alerts-apikeys",
    titleKo: "워크스페이스 · 알림 · API 보안 통제 슬라이드",
    titleEn: "Workspace, Alerts & API Security Control Slides",
    badgeKo: "설정 슬라이드",
    badgeEn: "Workspace",
    src: "/brand/notebooklm-comics/slide-workspace-alerts-apikeys-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-tour-tech-reliability",
    titleKo: "로컬 우선 웹 창작 엔진 · 운영 신뢰성 슬라이드",
    titleEn: "Local-First Web Studio Engine & Reliability Slides",
    badgeKo: "기술 슬라이드",
    badgeEn: "Technology",
    src: "/brand/notebooklm-comics/slide-tour-tech-reliability-cover.webp",
    width: 1200,
    height: 675,
  },
]);
