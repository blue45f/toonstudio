/**
 * 3D 주얼 아이콘 12종 · 아틀리에 16:9 페이지 히어로 12종 ·
 * Google Flow Veo 3.1 Lite 앰비언트 릴 10편 · Flow Music 90초 BGM 7곡 ·
 * NotebookLM ULTRA 한국어 오디오·동영상 개요 2세트 정적 카탈로그.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 * 모든 오디오/비디오 요소는 클릭 후 마운트(preload="none")로만 재생한다.
 */

export interface AtelierJewelIconAsset {
  readonly id:
    | "discover"
    | "ranking"
    | "cuts"
    | "music"
    | "motion"
    | "publish"
    | "learn"
    | "guide"
    | "collab"
    | "notifications"
    | "analytics"
    | "library"
    | "brush"
    | "poser"
    | "sculpt"
    | "convert"
    | "spatial"
    | "templates"
    | "mcp"
    | "promo"
    | "wallet"
    | "messages"
    | "workflow"
    | "market";
  readonly src: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly route: string;
}

export interface AtelierJewelHeroAsset {
  readonly id:
    | "easy-comic-studio"
    | "lift3d-sculpt"
    | "motion-webtoon-stage"
    | "studio-music-room"
    | "pdf-workbench-desk"
    | "studio-generative-atelier"
    | "personal-inference-deck"
    | "creator-analytics-folio"
    | "creator-growth-ip"
    | "create-challenges-stage"
    | "collaboration-board-salon"
    | "recruiting-board-studio"
    | "brush-lab-pigment-atelier"
    | "character-convert-prism-atelier"
    | "character-sculpt-bust-atelier"
    | "poser-lighting-rig-atelier"
    | "story-tools-pacing-atelier"
    | "spatial-reader-stage-atelier"
    | "studio-asset-drawer-atelier"
    | "studio-templates-desk-atelier"
    | "mcp-automation-relay-atelier"
    | "studio-promo-screening-atelier"
    | "trace-direction-vellum-atelier"
    | "market-fit-workbench-atelier";
  readonly src: string;
  readonly iconId: AtelierJewelIconAsset["id"];
  readonly reelId?: FlowJewelStudioReel["id"];
  readonly bgmId?: FlowMusicJewelBgm["id"];
  readonly guideId?: NotebookLmJewelAudioGuide["id"];
  readonly videoId?: NotebookLmJewelVideo["id"];
}

export interface FlowJewelStudioReel {
  readonly id:
    | "reel-easy-comic-studio"
    | "reel-lift3d-sculpt"
    | "reel-motion-webtoon-stage"
    | "reel-pdf-workbench-desk"
    | "reel-studio-generative-atelier"
    | "reel-personal-inference-deck"
    | "reel-creator-analytics-folio"
    | "reel-creator-growth-ip"
    | "reel-create-challenges-stage"
    | "reel-collaboration-salon"
    | "reel-gemini-brush-pigment";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly durationLabel: "0:08" | "0:10";
  readonly videoSrc: string;
  readonly posterSrc: string;
}

export interface FlowMusicJewelBgm {
  readonly id:
    | "bgm-easy-comic-morning-storyboard"
    | "bgm-lift3d-ceramic-maquette"
    | "bgm-motion-vellum-parallax"
    | "bgm-pdf-printmaker-folio"
    | "bgm-generative-optical-prism"
    | "bgm-inference-quiet-desk-tea"
    | "bgm-collab-salon-correspondence";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly bpm: number;
  readonly durationLabel: string;
  readonly src: string;
}

export interface NotebookLmJewelAudioGuide {
  readonly id:
    | "guide-operability-icons"
    | "guide-workflow-3d-collab"
    | "guide-craft-brush-character-3d"
    | "guide-automation-templates-market";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly cover: string;
  readonly src: string;
  readonly captionsSrc: string;
}

export interface NotebookLmJewelVideo {
  readonly id:
    | "nbvid-operability-icons"
    | "nbvid-workflow-3d-collab"
    | "nbvid-craft-brush-character-3d"
    | "nbvid-automation-templates-market";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly durationLabel: string;
  readonly videoSrc: string;
  readonly posterSrc: string;
  readonly captionsSrc?: string;
}

export const ATELIER_JEWEL_ICONS_12: readonly AtelierJewelIconAsset[] = [
  { id: "discover", src: "/brand/toonstudio-premium-icons/discover.webp", labelKo: "작품 탐색", labelEn: "Discover", route: "/discover" },
  { id: "ranking", src: "/brand/toonstudio-premium-icons/ranking.webp", labelKo: "인기 랭킹", labelEn: "Rankings", route: "/ranking" },
  { id: "cuts", src: "/brand/toonstudio-premium-icons/cuts.webp", labelKo: "컷·콘티", labelEn: "Cuts", route: "/cuts" },
  { id: "music", src: "/brand/toonstudio-premium-icons/music.webp", labelKo: "스튜디오 음악", labelEn: "Studio Music", route: "/studio/assets/audio" },
  { id: "motion", src: "/brand/toonstudio-premium-icons/motion.webp", labelKo: "모션 웹툰", labelEn: "Motion Webtoon", route: "/studio/motion-webtoon" },
  { id: "publish", src: "/brand/toonstudio-premium-icons/publish.webp", labelKo: "출고·인쇄", labelEn: "Publish", route: "/studio/pdf-workbench" },
  { id: "learn", src: "/brand/toonstudio-premium-icons/learn.webp", labelKo: "배움·레시피", labelEn: "Learn", route: "/learn" },
  { id: "guide", src: "/brand/toonstudio-premium-icons/guide.webp", labelKo: "도움말", labelEn: "Guide", route: "/guide" },
  { id: "collab", src: "/brand/toonstudio-premium-icons/collab.webp", labelKo: "협업·구인", labelEn: "Collaborate", route: "/collaborate" },
  { id: "notifications", src: "/brand/toonstudio-premium-icons/notifications.webp", labelKo: "알림", labelEn: "Notifications", route: "/notifications" },
  { id: "analytics", src: "/brand/toonstudio-premium-icons/analytics.webp", labelKo: "독자 분석", labelEn: "Analytics", route: "/creator/analytics" },
  { id: "library", src: "/brand/toonstudio-premium-icons/library.webp", labelKo: "내 서재", labelEn: "Library", route: "/library" },
];

export const ATELIER_JEWEL_ICONS_24: readonly AtelierJewelIconAsset[] = [
  ...ATELIER_JEWEL_ICONS_12,
  { id: "brush", src: "/brand/toonstudio-premium-icons/brush.webp", labelKo: "브러시 랩", labelEn: "Brush Lab", route: "/studio/brush-lab" },
  { id: "poser", src: "/brand/toonstudio-premium-icons/poser.webp", labelKo: "3D 포저", labelEn: "3D Poser", route: "/studio/poser" },
  { id: "sculpt", src: "/brand/toonstudio-premium-icons/sculpt.webp", labelKo: "캐릭터 조형", labelEn: "Character Sculpt", route: "/studio/character" },
  { id: "convert", src: "/brand/toonstudio-premium-icons/convert.webp", labelKo: "2D·3D 변환", labelEn: "2D-3D Convert", route: "/studio/character/convert" },
  { id: "spatial", src: "/brand/toonstudio-premium-icons/spatial.webp", labelKo: "공간 리더", labelEn: "Spatial Reader", route: "/studio/spatial-reader" },
  { id: "templates", src: "/brand/toonstudio-premium-icons/templates.webp", labelKo: "장면 템플릿", labelEn: "Templates", route: "/studio/templates" },
  { id: "mcp", src: "/brand/toonstudio-premium-icons/mcp.webp", labelKo: "MCP 자동화", labelEn: "MCP Automation", route: "/studio/mcp" },
  { id: "promo", src: "/brand/toonstudio-premium-icons/promo.webp", labelKo: "예고편 제작", labelEn: "Trailer Studio", route: "/showcase/promo" },
  { id: "wallet", src: "/brand/toonstudio-premium-icons/wallet.webp", labelKo: "활동 포인트", labelEn: "Points Wallet", route: "/account/points" },
  { id: "messages", src: "/brand/toonstudio-premium-icons/messages.webp", labelKo: "메시지", labelEn: "Messages", route: "/messages" },
  { id: "workflow", src: "/brand/toonstudio-premium-icons/workflow.webp", labelKo: "제작 공정", labelEn: "Workflow", route: "/about/workflow" },
  { id: "market", src: "/brand/toonstudio-premium-icons/market.webp", labelKo: "소재 마켓", labelEn: "Asset Market", route: "/market/fit-lab" },
];

export const FLOW_JEWEL_STUDIO_REELS_10: readonly FlowJewelStudioReel[] = [
  { id: "reel-easy-comic-studio", titleKo: "햇살 콘티 데스크 릴", titleEn: "Sunlit Storyboard Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-easy-comic-studio.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-easy-comic-studio.webp" },
  { id: "reel-lift3d-sculpt", titleKo: "한옥 마케트 입체 릴", titleEn: "Hanok Maquette 3D Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-lift3d-sculpt.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-lift3d-sculpt.webp" },
  { id: "reel-motion-webtoon-stage", titleKo: "시차 무대 카메라 릴", titleEn: "Parallax Stage Camera Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-motion-webtoon-stage.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-motion-webtoon-stage.webp" },
  { id: "reel-pdf-workbench-desk", titleKo: "단행본 교정 데스크 릴", titleEn: "Print Folio Proof Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-pdf-workbench-desk.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-pdf-workbench-desk.webp" },
  { id: "reel-studio-generative-atelier", titleKo: "광학 프리즘 아틀리에 릴", titleEn: "Optical Prism Atelier Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-studio-generative-atelier.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-studio-generative-atelier.webp" },
  { id: "reel-personal-inference-deck", titleKo: "로컬 작업실 차 한 잔 릴", titleEn: "Quiet Local Desk Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-personal-inference-deck.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-personal-inference-deck.webp" },
  { id: "reel-creator-analytics-folio", titleKo: "모래시계 원장 분석 릴", titleEn: "Hourglass Ledger Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-creator-analytics-folio.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-creator-analytics-folio.webp" },
  { id: "reel-creator-growth-ip", titleKo: "IP 확장 진열대 릴", titleEn: "Story IP Shelf Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-creator-growth-ip.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-creator-growth-ip.webp" },
  { id: "reel-create-challenges-stage", titleKo: "챌린지 이젤 광선 릴", titleEn: "Challenge Easel Prism Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-create-challenges-stage.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-create-challenges-stage.webp" },
  { id: "reel-collaboration-salon", titleKo: "협업 티 테이블 릴", titleEn: "Collaboration Salon Tea Reel", durationLabel: "0:08", videoSrc: "/brand/flow-jewel-studio-reels/reel-collaboration-salon.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-collaboration-salon.webp" },
];

export const FLOW_JEWEL_STUDIO_REELS_11: readonly FlowJewelStudioReel[] = [
  ...FLOW_JEWEL_STUDIO_REELS_10,
  { id: "reel-gemini-brush-pigment", titleKo: "청자 안료와 붓 결 릴", titleEn: "Celadon Pigment & Brush Reel", durationLabel: "0:10", videoSrc: "/brand/flow-jewel-studio-reels/reel-gemini-brush-pigment.mp4", posterSrc: "/brand/flow-jewel-studio-reels/reel-gemini-brush-pigment.webp" },
];

export const FLOW_MUSIC_JEWEL_BGM_7: readonly FlowMusicJewelBgm[] = [
  { id: "bgm-easy-comic-morning-storyboard", titleKo: "아침 콘티 스케치 (88 BPM)", titleEn: "Morning Storyboard (88 BPM)", bpm: 88, durationLabel: "1:30", src: "/audio/flow-atelier-bgm/easy-comic-morning-storyboard.mp3" },
  { id: "bgm-lift3d-ceramic-maquette", titleKo: "도자기 마케트 (82 BPM)", titleEn: "Ceramic Maquette (82 BPM)", bpm: 82, durationLabel: "1:29", src: "/audio/flow-atelier-bgm/lift3d-ceramic-maquette.mp3" },
  { id: "bgm-motion-vellum-parallax", titleKo: "트레이싱 시차 (96 BPM)", titleEn: "Vellum Parallax (96 BPM)", bpm: 96, durationLabel: "1:30", src: "/audio/flow-atelier-bgm/motion-vellum-parallax.mp3" },
  { id: "bgm-pdf-printmaker-folio", titleKo: "인쇄 교정 폴리오 (76 BPM)", titleEn: "Printmaker Folio (76 BPM)", bpm: 76, durationLabel: "1:30", src: "/audio/flow-atelier-bgm/pdf-printmaker-folio.mp3" },
  { id: "bgm-generative-optical-prism", titleKo: "광학 프리즘 (104 BPM)", titleEn: "Optical Prism (104 BPM)", bpm: 104, durationLabel: "1:28", src: "/audio/flow-atelier-bgm/generative-optical-prism.mp3" },
  { id: "bgm-inference-quiet-desk-tea", titleKo: "조용한 책상 차 (72 BPM)", titleEn: "Quiet Desk Tea (72 BPM)", bpm: 72, durationLabel: "1:29", src: "/audio/flow-atelier-bgm/inference-quiet-desk-tea.mp3" },
  { id: "bgm-collab-salon-correspondence", titleKo: "살롱 서신 (90 BPM)", titleEn: "Salon Correspondence (90 BPM)", bpm: 90, durationLabel: "1:28", src: "/audio/flow-atelier-bgm/collab-salon-correspondence.mp3" },
];

export const NOTEBOOKLM_JEWEL_GUIDES_2: readonly NotebookLmJewelAudioGuide[] = [
  {
    id: "guide-operability-icons",
    titleKo: "조작성·컬러풀 아이콘·단축키 가이드",
    titleEn: "Operability, Colorful Icons & Shortcuts Guide",
    badgeKo: "조작성 · -16 LUFS",
    badgeEn: "Operability · -16 LUFS",
    cover: "/brand/atelier-page-heroes/easy-comic-studio-hero.webp",
    src: "/audio/notebooklm-guides/guide-operability-icons.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-operability-icons.vtt",
  },
  {
    id: "guide-workflow-3d-collab",
    titleKo: "3D·모션웹툰·PDF·협업 워크플로우",
    titleEn: "3D, Motion, PDF & Collab Workflow",
    badgeKo: "3D·협업 · -16 LUFS",
    badgeEn: "3D & Collab · -16 LUFS",
    cover: "/brand/atelier-page-heroes/lift3d-sculpt-hero.webp",
    src: "/audio/notebooklm-guides/guide-workflow-3d-collab.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-workflow-3d-collab.vtt",
  },
];

export const NOTEBOOKLM_JEWEL_GUIDES_4: readonly NotebookLmJewelAudioGuide[] = [
  ...NOTEBOOKLM_JEWEL_GUIDES_2,
  {
    id: "guide-craft-brush-character-3d",
    titleKo: "브러시·캐릭터 조형·포즈 조명·공간 리더 가이드",
    titleEn: "Brush, Sculpt, Poser & Spatial Reader Guide",
    badgeKo: "작화·3D · -16 LUFS",
    badgeEn: "Craft & 3D · -16 LUFS",
    cover: "/brand/atelier-page-heroes/brush-lab-pigment-atelier-hero.webp",
    src: "/audio/notebooklm-guides/guide-craft-brush-character-3d.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-craft-brush-character-3d.vtt",
  },
  {
    id: "guide-automation-templates-market",
    titleKo: "템플릿·소재 서랍·MCP·마켓 적합성 가이드",
    titleEn: "Templates, Assets, MCP & Market Fit Guide",
    badgeKo: "자동화·마켓 · -16 LUFS",
    badgeEn: "MCP & Market · -16 LUFS",
    cover: "/brand/atelier-page-heroes/mcp-automation-relay-atelier-hero.webp",
    src: "/audio/notebooklm-guides/guide-automation-templates-market.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-automation-templates-market.vtt",
  },
];

export const NOTEBOOKLM_JEWEL_VIDEOS_2: readonly NotebookLmJewelVideo[] = [
  {
    id: "nbvid-operability-icons",
    titleKo: "마감 시간을 줄이는 툰스튜디오 설계 (1:29)",
    titleEn: "Core ToonStudio Design Overview (1:29)",
    durationLabel: "1:29",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-operability-icons.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-operability-icons-poster.webp",
    captionsSrc: "/brand/notebooklm-studio-videos/nbvid-operability-icons.vtt",
  },
  {
    id: "nbvid-workflow-3d-collab",
    titleKo: "Lift3D 2D→3D 변환 원리 (1:25)",
    titleEn: "How Lift3D Turns 2D into 3D (1:25)",
    durationLabel: "1:25",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-workflow-3d-collab.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-workflow-3d-collab-poster.webp",
    captionsSrc: "/brand/notebooklm-studio-videos/nbvid-workflow-3d-collab.vtt",
  },
];

export const NOTEBOOKLM_JEWEL_VIDEOS_4: readonly NotebookLmJewelVideo[] = [
  ...NOTEBOOKLM_JEWEL_VIDEOS_2,
  {
    id: "nbvid-craft-brush-character-3d",
    titleKo: "작화·캐릭터·공간 연출 핵심 요약 (1:26)",
    titleEn: "Brush, Sculpt & Spatial Overview (1:26)",
    durationLabel: "1:26",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-craft-brush-character-3d.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-craft-brush-character-3d-poster.webp",
    captionsSrc: "/brand/notebooklm-studio-videos/nbvid-craft-brush-character-3d.vtt",
  },
  {
    id: "nbvid-automation-templates-market",
    titleKo: "마감을 지키는 MCP 자동화 원리 (1:38)",
    titleEn: "MCP Automation & Market Fit Overview (1:38)",
    durationLabel: "1:38",
    videoSrc: "/brand/notebooklm-studio-videos/nbvid-automation-templates-market.mp4",
    posterSrc: "/brand/notebooklm-studio-videos/nbvid-automation-templates-market-poster.webp",
    captionsSrc: "/brand/notebooklm-studio-videos/nbvid-automation-templates-market.vtt",
  },
];

export const ATELIER_JEWEL_PAGE_HEROES_12: readonly AtelierJewelHeroAsset[] = [
  { id: "easy-comic-studio", src: "/brand/atelier-page-heroes/easy-comic-studio-hero.webp", iconId: "cuts", reelId: "reel-easy-comic-studio", bgmId: "bgm-easy-comic-morning-storyboard", guideId: "guide-operability-icons", videoId: "nbvid-operability-icons" },
  { id: "lift3d-sculpt", src: "/brand/atelier-page-heroes/lift3d-sculpt-hero.webp", iconId: "library", reelId: "reel-lift3d-sculpt", bgmId: "bgm-lift3d-ceramic-maquette", guideId: "guide-workflow-3d-collab", videoId: "nbvid-workflow-3d-collab" },
  { id: "motion-webtoon-stage", src: "/brand/atelier-page-heroes/motion-webtoon-stage-hero.webp", iconId: "motion", reelId: "reel-motion-webtoon-stage", bgmId: "bgm-motion-vellum-parallax", videoId: "nbvid-workflow-3d-collab" },
  { id: "studio-music-room", src: "/brand/atelier-page-heroes/studio-music-room-hero.webp", iconId: "music", bgmId: "bgm-motion-vellum-parallax", guideId: "guide-workflow-3d-collab" },
  { id: "pdf-workbench-desk", src: "/brand/atelier-page-heroes/pdf-workbench-desk-hero.webp", iconId: "publish", reelId: "reel-pdf-workbench-desk", bgmId: "bgm-pdf-printmaker-folio", guideId: "guide-workflow-3d-collab" },
  { id: "studio-generative-atelier", src: "/brand/atelier-page-heroes/studio-generative-atelier-hero.webp", iconId: "discover", reelId: "reel-studio-generative-atelier", bgmId: "bgm-generative-optical-prism", guideId: "guide-operability-icons" },
  { id: "personal-inference-deck", src: "/brand/atelier-page-heroes/personal-inference-deck-hero.webp", iconId: "guide", reelId: "reel-personal-inference-deck", bgmId: "bgm-inference-quiet-desk-tea", guideId: "guide-operability-icons" },
  { id: "creator-analytics-folio", src: "/brand/atelier-page-heroes/creator-analytics-folio-hero.webp", iconId: "analytics", reelId: "reel-creator-analytics-folio", guideId: "guide-operability-icons" },
  { id: "creator-growth-ip", src: "/brand/atelier-page-heroes/creator-growth-ip-hero.webp", iconId: "learn", reelId: "reel-creator-growth-ip", guideId: "guide-workflow-3d-collab" },
  { id: "create-challenges-stage", src: "/brand/atelier-page-heroes/create-challenges-stage-hero.webp", iconId: "ranking", reelId: "reel-create-challenges-stage", videoId: "nbvid-operability-icons" },
  { id: "collaboration-board-salon", src: "/brand/atelier-page-heroes/collaboration-board-salon-hero.webp", iconId: "collab", reelId: "reel-collaboration-salon", bgmId: "bgm-collab-salon-correspondence", guideId: "guide-workflow-3d-collab" },
  { id: "recruiting-board-studio", src: "/brand/atelier-page-heroes/recruiting-board-studio-hero.webp", iconId: "notifications", bgmId: "bgm-collab-salon-correspondence", guideId: "guide-workflow-3d-collab" },
];

export const ATELIER_JEWEL_PAGE_HEROES_24: readonly AtelierJewelHeroAsset[] = [
  ...ATELIER_JEWEL_PAGE_HEROES_12,
  { id: "brush-lab-pigment-atelier", src: "/brand/atelier-page-heroes/brush-lab-pigment-atelier-hero.webp", iconId: "brush", reelId: "reel-gemini-brush-pigment", bgmId: "bgm-easy-comic-morning-storyboard", guideId: "guide-craft-brush-character-3d", videoId: "nbvid-craft-brush-character-3d" },
  { id: "character-convert-prism-atelier", src: "/brand/atelier-page-heroes/character-convert-prism-atelier-hero.webp", iconId: "convert", reelId: "reel-studio-generative-atelier", bgmId: "bgm-generative-optical-prism", guideId: "guide-craft-brush-character-3d", videoId: "nbvid-craft-brush-character-3d" },
  { id: "character-sculpt-bust-atelier", src: "/brand/atelier-page-heroes/character-sculpt-bust-atelier-hero.webp", iconId: "sculpt", reelId: "reel-lift3d-sculpt", bgmId: "bgm-lift3d-ceramic-maquette", guideId: "guide-craft-brush-character-3d", videoId: "nbvid-craft-brush-character-3d" },
  { id: "poser-lighting-rig-atelier", src: "/brand/atelier-page-heroes/poser-lighting-rig-atelier-hero.webp", iconId: "poser", reelId: "reel-motion-webtoon-stage", bgmId: "bgm-lift3d-ceramic-maquette", guideId: "guide-craft-brush-character-3d", videoId: "nbvid-craft-brush-character-3d" },
  { id: "story-tools-pacing-atelier", src: "/brand/atelier-page-heroes/story-tools-pacing-atelier-hero.webp", iconId: "workflow", reelId: "reel-easy-comic-studio", bgmId: "bgm-easy-comic-morning-storyboard", guideId: "guide-craft-brush-character-3d" },
  { id: "spatial-reader-stage-atelier", src: "/brand/atelier-page-heroes/spatial-reader-stage-atelier-hero.webp", iconId: "spatial", reelId: "reel-motion-webtoon-stage", bgmId: "bgm-motion-vellum-parallax", guideId: "guide-craft-brush-character-3d", videoId: "nbvid-craft-brush-character-3d" },
  { id: "studio-asset-drawer-atelier", src: "/brand/atelier-page-heroes/studio-asset-drawer-atelier-hero.webp", iconId: "market", reelId: "reel-creator-growth-ip", bgmId: "bgm-pdf-printmaker-folio", guideId: "guide-automation-templates-market", videoId: "nbvid-automation-templates-market" },
  { id: "studio-templates-desk-atelier", src: "/brand/atelier-page-heroes/studio-templates-desk-atelier-hero.webp", iconId: "templates", reelId: "reel-pdf-workbench-desk", bgmId: "bgm-pdf-printmaker-folio", guideId: "guide-automation-templates-market", videoId: "nbvid-automation-templates-market" },
  { id: "mcp-automation-relay-atelier", src: "/brand/atelier-page-heroes/mcp-automation-relay-atelier-hero.webp", iconId: "mcp", reelId: "reel-personal-inference-deck", bgmId: "bgm-inference-quiet-desk-tea", guideId: "guide-automation-templates-market", videoId: "nbvid-automation-templates-market" },
  { id: "studio-promo-screening-atelier", src: "/brand/atelier-page-heroes/studio-promo-screening-atelier-hero.webp", iconId: "promo", reelId: "reel-create-challenges-stage", bgmId: "bgm-motion-vellum-parallax", guideId: "guide-automation-templates-market", videoId: "nbvid-automation-templates-market" },
  { id: "trace-direction-vellum-atelier", src: "/brand/atelier-page-heroes/trace-direction-vellum-atelier-hero.webp", iconId: "messages", reelId: "reel-gemini-brush-pigment", bgmId: "bgm-inference-quiet-desk-tea", guideId: "guide-craft-brush-character-3d" },
  { id: "market-fit-workbench-atelier", src: "/brand/atelier-page-heroes/market-fit-workbench-atelier-hero.webp", iconId: "wallet", reelId: "reel-creator-analytics-folio", bgmId: "bgm-collab-salon-correspondence", guideId: "guide-automation-templates-market", videoId: "nbvid-automation-templates-market" },
];

export function findAtelierJewelIcon(id: AtelierJewelIconAsset["id"]): AtelierJewelIconAsset {
  return ATELIER_JEWEL_ICONS_24.find((item) => item.id === id) ?? ATELIER_JEWEL_ICONS_24[0]!;
}

export function findAtelierJewelHero(id: AtelierJewelHeroAsset["id"]): AtelierJewelHeroAsset {
  return ATELIER_JEWEL_PAGE_HEROES_24.find((item) => item.id === id) ?? ATELIER_JEWEL_PAGE_HEROES_24[0]!;
}

export function findFlowJewelReel(id: FlowJewelStudioReel["id"]): FlowJewelStudioReel | undefined {
  return FLOW_JEWEL_STUDIO_REELS_11.find((item) => item.id === id);
}

export function findFlowMusicJewelBgm(id: FlowMusicJewelBgm["id"]): FlowMusicJewelBgm | undefined {
  return FLOW_MUSIC_JEWEL_BGM_7.find((item) => item.id === id);
}

export function findNotebookLmJewelGuide(
  id: NotebookLmJewelAudioGuide["id"],
): NotebookLmJewelAudioGuide | undefined {
  return NOTEBOOKLM_JEWEL_GUIDES_4.find((item) => item.id === id);
}

export function findNotebookLmJewelVideo(
  id: NotebookLmJewelVideo["id"],
): NotebookLmJewelVideo | undefined {
  return NOTEBOOKLM_JEWEL_VIDEOS_4.find((item) => item.id === id);
}
