/**
 * 스튜디오 3D·공간·AI·툴체인·마켓 시각화 및 오디오 브리핑 정적 카탈로그.
 * Gemini Ultra Studio Craft 원화 8종, NotebookLM ULTRA 한국어 심층 오디오 브리핑 6편,
 * 인포그래픽 2종, 슬라이드 커버 3종, -14/-16 LUFS 실음원 프리셋 6종을
 * 클릭 후 마운트(preload="none") 원칙으로 제공한다.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export interface StudioCraftArtwork {
  readonly id:
    | "craft-3d-poser-rig"
    | "craft-lift3d-maquette"
    | "craft-spatial-depth-scroll"
    | "craft-cmyk-print-bleed"
    | "craft-local-ai-workbench"
    | "craft-mcp-automation-loom"
    | "craft-multidevice-pen-display"
    | "craft-market-fit-atelier";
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

export interface StudioDeepAudioGuide {
  readonly id:
    | "guide-foley-ducking"
    | "guide-motion-camera"
    | "guide-brush-spatial"
    | "guide-3d-poser-lift3d"
    | "guide-mcp-print-preflight"
    | "guide-market-fit-collab";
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

export interface StudioCraftInfographic {
  readonly id: "studio-mcp-print-preflight" | "studio-market-fit-collab";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export interface StudioCraftSlideCover {
  readonly id:
    | "slide-3d-poser-lift3d"
    | "slide-mcp-print-preflight"
    | "slide-market-fit-collab";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly src: string;
  readonly width: 1200;
  readonly height: 675;
}

export interface StudioCraftAudiovisualPreset {
  readonly id: string;
  readonly artworkId: StudioCraftArtwork["id"];
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly audioSrc: string;
  readonly captionsSrc?: string;
  readonly audioLabelKo: string;
  readonly audioLabelEn: string;
  readonly loudnessLufs: -14 | -16;
}

export const GEMINI_ULTRA_STUDIO_CRAFT_8: readonly StudioCraftArtwork[] = Object.freeze([
  {
    id: "craft-3d-poser-rig",
    titleKo: "3D 포저 5렌즈 · 관절 리깅 스튜디오",
    titleEn: "3D Poser 5-Lens & Articulated Rig Studio",
    tagKo: "3D 포저 · 5렌즈",
    tagEn: "3D Poser · 5-Lens",
    captionKo: "24mm 광각부터 85mm 망원까지 관절 포즈와 3점 림라이트를 한 화면에서 맞춰요.",
    captionEn: "Compose articulated poses and three-point rim lighting from 24mm to 85mm lenses.",
    src: "/brand/gemini-ultra-studio-craft/craft-3d-poser-rig.webp",
    width: 960,
    height: 540,
  },
  {
    id: "craft-lift3d-maquette",
    titleKo: "Lift3D 2D 평면도 → 3D 배경 마케트",
    titleEn: "Lift3D 2D Plan to 3D Room Maquette",
    tagKo: "2D → 3D 변환",
    tagEn: "2D to 3D Lift",
    captionKo: "스케치 한 장에서 깊이 구조와 건축 투시를 세워 여러 컷에서 같은 공간을 재사용해요.",
    captionEn: "Extrude architectural perspective from one sketch to reuse consistent angles across cuts.",
    src: "/brand/gemini-ultra-studio-craft/craft-lift3d-maquette.webp",
    width: 960,
    height: 540,
  },
  {
    id: "craft-spatial-depth-scroll",
    titleKo: "공간 리더 3단 시차 깊이 프레임",
    titleEn: "Spatial Reader 3-Plane Parallax Depth",
    tagKo: "시차 스크롤 · 공간음",
    tagEn: "Parallax · Ambience",
    captionKo: "전경·인물·배경을 3단 평면으로 나눠 스크롤 시 입체 깊이와 공간음을 함께 연출해요.",
    captionEn: "Separate foreground, character, and backdrop layers for calm depth and spatial audio.",
    src: "/brand/gemini-ultra-studio-craft/craft-spatial-depth-scroll.webp",
    width: 960,
    height: 540,
  },
  {
    id: "craft-cmyk-print-bleed",
    titleKo: "단행본 인쇄 3mm 도련 · CMYK 검수대",
    titleEn: "Print Tankobon 3mm Bleed & CMYK Proofing",
    tagKo: "3mm 도련 · K100 먹",
    tagEn: "3mm Bleed · K100 Ink",
    captionKo: "재단선 바깥 3mm 도련과 K100 단색 먹 선화를 300 DPI 기준으로 출고 전 점검해요.",
    captionEn: "Verify 3mm trim bleed, safe margins, and pure K100 linework at 300 DPI before press.",
    src: "/brand/gemini-ultra-studio-craft/craft-cmyk-print-bleed.webp",
    width: 960,
    height: 540,
  },
  {
    id: "craft-local-ai-workbench",
    titleKo: "로컬 우선 AI 보조 · 개인 런타임 데스크",
    titleEn: "Local-First AI Assist & Personal Runtime Desk",
    tagKo: "로컬 런타임 · ₩0 가드",
    tagEn: "Local Runtime · $0 Guard",
    captionKo: "기기 내 추론과 암호화 키 경계를 분리해 원고 유출 없이 필요한 단계만 보조해요.",
    captionEn: "Keep on-device inference and encrypted keys separated while assisting only chosen steps.",
    src: "/brand/gemini-ultra-studio-craft/craft-local-ai-workbench.webp",
    width: 960,
    height: 540,
  },
  {
    id: "craft-mcp-automation-loom",
    titleKo: "49종 MCP 자동화 · CLI 파이프라인 베틀",
    titleEn: "49 MCP Tools & CLI Production Loom",
    tagKo: "49종 MCP · 자동화",
    tagEn: "49 MCP · Automation",
    captionKo: "회차 분할·식자 검증·Rights BOM 점검을 반복 클릭 없이 CLI와 MCP로 이어 줘요.",
    captionEn: "Chain episode slicing, lettering checks, and Rights BOM verification via MCP and CLI.",
    src: "/brand/gemini-ultra-studio-craft/craft-mcp-automation-loom.webp",
    width: 960,
    height: 540,
  },
  {
    id: "craft-multidevice-pen-display",
    titleKo: "액정 태블릿 · 보조 화면 멀티디바이스 셋업",
    titleEn: "Pen Display & Companion Tablet Multi-Device Setup",
    tagKo: "필압 보정 · 색역 일치",
    tagEn: "Pressure · Color Sync",
    captionKo: "데스크톱 액정 태블릿과 모바일 검수 뷰어 사이의 필압 곡선과 sRGB 색역을 맞춰요.",
    captionEn: "Align stylus pressure curves and sRGB color accuracy across pen displays and tablets.",
    src: "/brand/gemini-ultra-studio-craft/craft-multidevice-pen-display.webp",
    width: 960,
    height: 540,
  },
  {
    id: "craft-market-fit-atelier",
    titleKo: "소재 마켓 프로덕션 핏 · 질감 대조 보드",
    titleEn: "Asset Market Production Fit & Swatch Board",
    tagKo: "핏 랩 · Rights BOM",
    tagEn: "Fit Lab · Rights BOM",
    captionKo: "3D 소품·브러시·배경 소재의 선화 밀도와 상업 연재 권리를 원고 적용 전 확인해요.",
    captionEn: "Check 3D props, brushes, and paper swatches for line weight and commercial rights fit.",
    src: "/brand/gemini-ultra-studio-craft/craft-market-fit-atelier.webp",
    width: 960,
    height: 540,
  },
]);

export const NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6: readonly StudioDeepAudioGuide[] = Object.freeze([
  {
    id: "guide-foley-ducking",
    titleKo: "웹툰 오디오 큐·폴리·대사 더킹 실전",
    titleEn: "Webtoon Audio Cues, Foley & -9 dB Ducking",
    badgeKo: "오디오·더킹",
    badgeEn: "Audio & Ducking",
    cover: "/brand/notebooklm-studio-av/studio-av-foley-ducking.webp",
    src: "/audio/notebooklm-guides/guide-foley-ducking.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-foley-ducking.vtt",
    durationSec: 120,
    lufsTarget: -16,
  },
  {
    id: "guide-motion-camera",
    titleKo: "모션 웹툰 카메라 워킹과 9:16 숏폼 싱크",
    titleEn: "Motion Webtoon Camera & 9:16 Beat Sync",
    badgeKo: "모션·숏폼",
    badgeEn: "Motion & Reels",
    cover: "/brand/notebooklm-studio-av/studio-av-motion-camera.webp",
    src: "/audio/notebooklm-guides/guide-motion-camera.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-motion-camera.vtt",
    durationSec: 120,
    lufsTarget: -16,
  },
  {
    id: "guide-brush-spatial",
    titleKo: "브러시 질감·3D Live Ink·버추얼 작업실",
    titleEn: "Brush Grain, 3D Live Ink & Virtual Atelier",
    badgeKo: "브러시·공간",
    badgeEn: "Brush & Space",
    cover: "/brand/notebooklm-studio-av/studio-av-brush-spatial.webp",
    src: "/audio/notebooklm-guides/guide-brush-spatial.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-brush-spatial.vtt",
    durationSec: 120,
    lufsTarget: -16,
  },
  {
    id: "guide-3d-poser-lift3d",
    titleKo: "3D 포저 5렌즈·Lift3D·공간 리더 연출",
    titleEn: "3D Poser 5-Lens, Lift3D & Spatial Reader",
    badgeKo: "3D·공간",
    badgeEn: "3D & Spatial",
    cover: "/brand/notebooklm-comics/slide-3d-poser-lift3d-cover.webp",
    src: "/audio/notebooklm-guides/guide-3d-poser-lift3d.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-3d-poser-lift3d.vtt",
    durationSec: 120,
    lufsTarget: -16,
  },
  {
    id: "guide-mcp-print-preflight",
    titleKo: "49종 MCP 자동화·멀티디바이스·단행본 PDF",
    titleEn: "49 MCP Tools, Multi-Device & Print PDF",
    badgeKo: "MCP·인쇄",
    badgeEn: "MCP & Print",
    cover: "/brand/notebooklm-studio-av/studio-mcp-print-preflight.webp",
    src: "/audio/notebooklm-guides/guide-mcp-print-preflight.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-mcp-print-preflight.vtt",
    durationSec: 120,
    lufsTarget: -16,
  },
  {
    id: "guide-market-fit-collab",
    titleKo: "소재 마켓 핏 랩·팀 분업·연출 트레이싱",
    titleEn: "Market Fit Lab, Team Collab & Tracing",
    badgeKo: "마켓·협업",
    badgeEn: "Market & Collab",
    cover: "/brand/notebooklm-studio-av/studio-market-fit-collab.webp",
    src: "/audio/notebooklm-guides/guide-market-fit-collab.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-market-fit-collab.vtt",
    durationSec: 120,
    lufsTarget: -16,
  },
]);

export const NOTEBOOKLM_WAVE8_INFOGRAPHICS_2: readonly StudioCraftInfographic[] = Object.freeze([
  {
    id: "studio-mcp-print-preflight",
    titleKo: "웹툰 MCP 자동화 · 단행본 인쇄 프리플라이트",
    titleEn: "Webtoon MCP Automation & Print Preflight",
    src: "/brand/notebooklm-studio-av/studio-mcp-print-preflight.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "studio-market-fit-collab",
    titleKo: "소재 마켓 프로덕션 핏 · 팀 협업 가이드",
    titleEn: "Market Production Fit & Team Collab Guide",
    src: "/brand/notebooklm-studio-av/studio-market-fit-collab.webp",
    width: 1200,
    height: 675,
  },
]);

export const NOTEBOOKLM_WAVE8_SLIDES_3: readonly StudioCraftSlideCover[] = Object.freeze([
  {
    id: "slide-3d-poser-lift3d",
    titleKo: "3D 시네마틱 웹툰 연출 파이프라인",
    titleEn: "3D Cinematic Webtoon Directing Pipeline",
    badgeKo: "3D 슬라이드",
    badgeEn: "3D Slides",
    src: "/brand/notebooklm-comics/slide-3d-poser-lift3d-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-mcp-print-preflight",
    titleKo: "툰스튜디오 MCP 창작 파이프라인",
    titleEn: "ToonStudio MCP Authoring Pipeline",
    badgeKo: "MCP 슬라이드",
    badgeEn: "MCP Slides",
    src: "/brand/notebooklm-comics/slide-mcp-print-preflight-cover.webp",
    width: 1200,
    height: 675,
  },
  {
    id: "slide-market-fit-collab",
    titleKo: "모던 웹툰 스튜디오 오퍼레이션 플레이북",
    titleEn: "Modern Webtoon Studio Operations Playbook",
    badgeKo: "협업 슬라이드",
    badgeEn: "Ops Slides",
    src: "/brand/notebooklm-comics/slide-market-fit-collab-cover.webp",
    width: 1200,
    height: 675,
  },
]);

export const STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6: readonly StudioCraftAudiovisualPreset[] = Object.freeze([
  {
    id: "preset-3d-poser-lens",
    artworkId: "craft-3d-poser-rig",
    titleKo: "3D 포저 5렌즈 · 공간 연출 브리핑",
    titleEn: "3D Poser 5-Lens & Spatial Briefing",
    badgeKo: "3D · -16 LUFS",
    badgeEn: "3D · -16 LUFS",
    audioSrc: "/audio/notebooklm-guides/guide-3d-poser-lift3d.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-3d-poser-lift3d.vtt",
    audioLabelKo: "3D 포저·Lift3D 오디오 브리핑",
    audioLabelEn: "3D Poser & Lift3D Audio Briefing",
    loudnessLufs: -16,
  },
  {
    id: "preset-spatial-parallax",
    artworkId: "craft-spatial-depth-scroll",
    titleKo: "공간 리더 시차 스크롤 앰비언스",
    titleEn: "Spatial Reader Parallax Ambience",
    badgeKo: "공간음 · -14 LUFS",
    badgeEn: "Ambience · -14 LUFS",
    audioSrc: "/audio/flow-radio/background-3d-ambient.mp3",
    audioLabelKo: "3D 공간 배경 앰비언스",
    audioLabelEn: "3D Spatial Backdrop Ambience",
    loudnessLufs: -14,
  },
  {
    id: "preset-story-pacing-cue",
    artworkId: "craft-local-ai-workbench",
    titleKo: "이야기 호흡 · 콘티 피아노 앰비언스",
    titleEn: "Story Pacing & Storyboard Piano Ambience",
    badgeKo: "집필 · -14 LUFS",
    badgeEn: "Story · -14 LUFS",
    audioSrc: "/audio/flow-radio/storyboard-rain-piano.mp3",
    audioLabelKo: "콘티 집중 레인 피아노",
    audioLabelEn: "Storyboard Rain Piano Focus",
    loudnessLufs: -14,
  },
  {
    id: "preset-mcp-print-guide",
    artworkId: "craft-mcp-automation-loom",
    titleKo: "MCP 자동화 · 단행본 인쇄 오디오 가이드",
    titleEn: "MCP Automation & Print Audio Guide",
    badgeKo: "MCP · -16 LUFS",
    badgeEn: "MCP · -16 LUFS",
    audioSrc: "/audio/notebooklm-guides/guide-mcp-print-preflight.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-mcp-print-preflight.vtt",
    audioLabelKo: "MCP·단행본 PDF 오디오 브리핑",
    audioLabelEn: "MCP & Print PDF Audio Briefing",
    loudnessLufs: -16,
  },
  {
    id: "preset-market-collab-brief",
    artworkId: "craft-market-fit-atelier",
    titleKo: "소재 핏 랩 · 팀 협업 오디오 가이드",
    titleEn: "Market Fit Lab & Team Collab Audio Guide",
    badgeKo: "협업 · -16 LUFS",
    badgeEn: "Collab · -16 LUFS",
    audioSrc: "/audio/notebooklm-guides/guide-market-fit-collab.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-market-fit-collab.vtt",
    audioLabelKo: "마켓 핏·팀 협업 오디오 브리핑",
    audioLabelEn: "Market Fit & Collab Audio Briefing",
    loudnessLufs: -16,
  },
  {
    id: "preset-ink-lineart-focus",
    artworkId: "craft-multidevice-pen-display",
    titleKo: "선화·트레이싱 집중 로파이 사운드",
    titleEn: "Ink Lineart & Tracing Lo-Fi Focus",
    badgeKo: "작화 · -14 LUFS",
    badgeEn: "Inking · -14 LUFS",
    audioSrc: "/audio/flow-radio/ink-lineart-lofi.mp3",
    audioLabelKo: "선화 집중 로파이 라디오",
    audioLabelEn: "Ink Lineart Focus Lo-Fi Radio",
    loudnessLufs: -14,
  },
]);
