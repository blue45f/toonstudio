import { getAudioState, setBgmEnabled, setSfxEnabled } from "@/shared/fx";
import { SlidersHorizontal, Volume2, Music, Copy, Shuffle, Trash2, Paintbrush, Palette, Layers, Type, Eraser, MousePointer, ZoomIn, Hand, TrendingUp, Library, CalendarDays, Swords, Compass, BarChart3, Moon, Film, Store, HelpCircle, MessageSquare, Star, FileCode, Sliders, Pipette, Images, Lasso, CircleDashed, SquareDashed } from "lucide-react";

import type { PaletteCommand, PalettePage, PaletteStudioTool, PaletteMode } from "./command-palette-types";
import { COMPETITOR_PALETTE_STUDIO_TOOLS, EXISTING_TOOL_COMPETITOR_ALIASES, EXISTING_TOOL_STUDIO_COMMAND_IDS } from "./command-palette-competitor-aliases";

import { useApp } from "@/shared/lib/store";
import { r5SharedStatusText } from "../r5-cat1-status-i18n";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import { SITE_TOOL_DESTINATIONS, siteTaskNames } from "./site-tool-catalog";
import {
  SITE_NAVIGATION_GROUPS,
  SITE_NAVIGATION_ITEMS,
  siteNavigationGroupForPath,
  siteNavigationLocale,
  siteNavigationText,
} from "./site-navigation";
import { resolveNavigationOrder } from "./site-navigation-order";

export const PALETTE_MODE_TABS: { id: PaletteMode; label: string; prefix?: string }[] = [
  { id: "all", label: "전체" },
  { id: "titles", label: "작품", prefix: "@" },
  { id: "commands", label: "명령어", prefix: ">" },
  { id: "studio", label: "스튜디오", prefix: "/" },
  { id: "pages", label: "페이지" },
  { id: "shortcuts", label: "단축키", prefix: "?" },
];

export const TRENDING_TAGS = [
  { tag: "로맨스판타지", label: "#로맨스판타지", color: "oklch(0.78 0.16 340)" },
  { tag: "먼치킨", label: "#먼치킨", color: "oklch(0.74 0.135 245)" },
  { tag: "사이다", label: "#사이다", color: "oklch(0.78 0.15 222)" },
  { tag: "스릴러", label: "#스릴러", color: "oklch(0.78 0.12 195)" },
  { tag: "힐링", label: "#힐링", color: "oklch(0.78 0.12 162)" },
  { tag: "성장물", label: "#성장물", color: "oklch(0.78 0.16 138)" },
  { tag: "회빙환", label: "#회빙환", color: "oklch(0.78 0.17 22)" },
  { tag: "학원", label: "#학원", color: "oklch(0.78 0.15 78)" },
];

export const PALETTE_COMMANDS: PaletteCommand[] = [
  {
    id: "cmd-toggle-sfx",
    title: "효과음(SFX) 켜고 끄기",
    subtitle: "버튼을 누르거나 창을 열고 닫을 때 나는 소리",
    category: "audio",
    icon: Volume2,
    keywords: ["소리", "사운드", "효과음", "음향", "sfx", "sound", "audio", "volume", "mute"],
    description: "ToonStudio 전체에서 조작할 때 나는 효과음(SFX)을 켜거나 꺼요.",
    getState: () => {
      const state = getAudioState();
      return {
        active: state.sfxEnabled && !state.muted,
        label: state.sfxEnabled && !state.muted ? "켜짐" : "꺼짐",
      };
    },
    action: (ctx) => {
      const current = getAudioState().sfxEnabled && !getAudioState().muted;
      const next = !current;
      setSfxEnabled(next);
      ctx.showToast(next ? "효과음을 켰어요." : "효과음을 껐어요.", { tone: next ? "success" : "default" });
      if (next) ctx.playSfx("success");
    },
  },
  {
    id: "cmd-toggle-bgm",
    title: "배경음악(BGM) 켜고 끄기",
    subtitle: "지금 페이지와 웹툰 테마에 맞춘 배경 소리",
    category: "audio",
    icon: Music,
    keywords: ["음악", "bgm", "배경음", "노래", "music", "ambient", "ost"],
    description: "페이지별 자동 선곡, 장르 테마, 보컬 OST가 나오는 사이트 배경음악을 켜거나 꺼요.",
    getState: () => {
      const state = getAudioState();
      return {
        active: state.bgmEnabled && !state.muted,
        label: state.bgmEnabled && !state.muted ? "재생 중" : "정지",
      };
    },
    action: (ctx) => {
      const current = getAudioState().bgmEnabled && !getAudioState().muted;
      const next = !current;
      setBgmEnabled(next);
      ctx.showToast(next ? "배경음악을 켰어요." : "배경음악을 멈췄어요.", { tone: next ? "success" : "default" });
      if (next) ctx.playSfx("pop");
    },
  },
  {
    id: "cmd-copy-link",
    title: "현재 페이지 링크 복사",
    subtitle: "클립보드에 현재 주소 복사하기",
    category: "system",
    icon: Copy,
    keywords: ["링크", "복사", "공유", "url", "share", "copy"],
    description: "지금 보는 페이지 주소를 클립보드에 복사해 다른 사람과 나눠요.",
    action: async (ctx) => {
      try {
        if (typeof window !== "undefined" && navigator.clipboard) {
          await navigator.clipboard.writeText(window.location.href);
          ctx.showToast("페이지 링크를 복사했어요.", { tone: "success" });
          ctx.playSfx("success");
          ctx.closePalette();
        }
      } catch {
        ctx.showToast(r5SharedStatusText("r5cat1.shared.commandPalette.linkCopyFailed", "링크 복사에 실패했어요."));
      }
    },
  },
  {
    id: "cmd-random-pick",
    title: "랜덤 웹툰 뽑기",
    subtitle: "다음에 정주행할 작품을 무작위로 뽑기",
    category: "navigation",
    icon: Shuffle,
    keywords: ["랜덤", "뽑기", "무작위", "추천", "발견", "random", "shuffle"],
    description: "카탈로그 수천 편 가운데 추천 웹툰을 무작위로 뽑아 미리 보고 고를 수 있어요.",
    action: (ctx) => {
      ctx.playSfx("pop");
      ctx.closePalette();
      ctx.router.push("/random");
    },
  },
  {
    id: "cmd-new-canvas-webtoon",
    title: "새 웹툰 캔버스 (800 × 12800)",
    subtitle: "모바일 표준 세로 스크롤 웹툰 문서 만들기",
    category: "studio",
    icon: FileCode,
    keywords: ["웹툰", "스크롤", "캔버스", "새작업", "도화지", "만화", "webtoon", "canvas"],
    description: "네이버와 카카오의 모바일 세로 스크롤 규격(800px 너비)으로 스튜디오 캔버스를 바로 만들어요.",
    action: (ctx) => {
      ctx.playSfx("pop");
      ctx.closePalette();
      ctx.router.push("/studio/new?preset=webtoon");
    },
  },
  {
    id: "cmd-new-canvas-4cut",
    title: "새 4컷 만화 캔버스 (1600 × 2400)",
    subtitle: "인스타그램과 SNS용 컷툰, 단편 템플릿",
    category: "studio",
    icon: Sliders,
    keywords: ["4컷", "컷툰", "만화", "인스타", "sns", "comic", "cut"],
    description: "SNS 연재와 단편 웹툰에 맞춘 4컷 만화 프레임 규격으로 스튜디오를 열어요.",
    action: (ctx) => {
      ctx.playSfx("pop");
      ctx.closePalette();
      ctx.router.push("/studio/new?preset=4cut");
    },
  },
  {
    id: "cmd-new-canvas-illustration",
    title: "새 일러스트 캔버스 (2048 × 2048)",
    subtitle: "고해상도 정사각 표지와 캐릭터 일러스트",
    category: "studio",
    icon: Paintbrush,
    keywords: ["일러스트", "표지", "정사각", "그림", "드로잉", "illustration"],
    description: "웹툰 표지, 캐릭터 시트, 고해상도 그래픽 작업에 쓰는 2K 정사각 캔버스를 열어요.",
    action: (ctx) => {
      ctx.playSfx("pop");
      ctx.closePalette();
      ctx.router.push("/studio/new?preset=illustration");
    },
  },
  {
    id: "cmd-open-market",
    title: "소재 마켓",
    subtitle: "무료 브러시와 팔레트, 3D 소품, 템플릿 둘러보기",
    category: "studio",
    icon: Store,
    keywords: ["마켓", "소재", "에셋", "브러시", "팔레트", "3d", "market", "asset"],
    description: "웹툰 제작에 필요한 창작 리소스와 3D 소재를 둘러보고 스튜디오로 가져와요.",
    action: (ctx) => {
      ctx.playSfx("pop");
      ctx.closePalette();
      ctx.router.push("/market");
    },
  },
  {
    id: "cmd-open-cuts",
    title: "컷츠 열기",
    subtitle: "세로형 웹툰 명장면 클립을 보고 리믹스 만들기",
    category: "navigation",
    icon: Film,
    keywords: ["컷츠", "숏폼", "클립", "리믹스", "릴스", "쇼츠", "cuts", "short", "remix"],
    description: "웹툰 명장면을 세로형 짧은 클립으로 보고 직접 팬 리믹스를 만들어요.",
    action: (ctx) => {
      ctx.playSfx("pop");
      ctx.closePalette();
      ctx.router.push("/cuts");
    },
  },
  {
    id: "cmd-open-character-chat",
    title: "AI 캐릭터 토크 열기",
    subtitle: "작가가 승인한 설정으로 작품 속 캐릭터와 대화",
    category: "navigation",
    icon: MessageSquare,
    keywords: ["캐릭터", "토크", "채팅", "대화", "챗봇", "character", "chat", "talk"],
    description: "작가가 승인한 성격과 말투, 세계관 그대로 작품 속 인물과 1:1로 대화해요.",
    action: (ctx) => {
      ctx.playSfx("pop");
      ctx.closePalette();
      ctx.router.push("/character-chat");
    },
  },
  {
    id: "cmd-open-fit-lab",
    title: "소재 Fit Lab (원고 위 시험)",
    subtitle: "사거나 적용하기 전에 내 원고 톤과 소재가 어울리는지 비교",
    category: "studio",
    icon: Layers,
    keywords: ["핏랩", "fit lab", "fit", "에셋 시험", "비교", "미리보기", "적합성"],
    description: "마켓 소재를 실제 웹툰 원고 위에 올려 선 굵기와 조명, 색감이 어울리는지 바로 시험해요.",
    action: (ctx) => {
      ctx.playSfx("pop");
      ctx.closePalette();
      ctx.router.push("/market/fit");
    },
  },
  { id: "cmd-open-studio-manual", title: "5단계 제작 공정 매뉴얼 열기", subtitle: "콘티·3D·작화·식자·출고 단계별 체크리스트와 조작 설명서", category: "studio", icon: HelpCircle, keywords: ["매뉴얼", "공정", "작업 순서", "사용법", "설명서", "가이드", "5단계", "manual", "workflow", "guide"], description: "처음 한 컷부터 3D 배경 선화 추출, 말풍선 식자, 상업 출고 권리 점검까지 5단계 공정 매뉴얼을 열어요.", action: (ctx) => { ctx.playSfx("pop"); ctx.closePalette(); ctx.router.push("/studio/manual"); } },
  { id: "cmd-open-preflight-manual", title: "출고 전 규격 분할·권리(Rights BOM) 가이드", subtitle: "연재처별 가로 폭·분할 안전선·상업 라이선스 점검 기준", category: "studio", icon: Layers, keywords: ["프리플라이트", "권리 원장", "rights bom", "슬라이서", "출고 가이드", "상업 이용", "preflight", "export guide"], description: "출고 직전 모바일 가독성, 말풍선 잘림 방지 분할, 상업 출고 권리 확인표 점검 순서를 바로 열어요.", action: (ctx) => { ctx.playSfx("pop"); ctx.closePalette(); ctx.router.push("/studio/manual/export#platform-slicer-rights-bom"); } },
  {
    id: "cmd-clear-history",
    title: "최근 검색 기록 전체 삭제",
    subtitle: "이 기기에 저장된 최근 검색어 모두 비우기",
    category: "history",
    icon: Trash2,
    destructive: true,
    keywords: ["기록", "삭제", "비우기", "검색어", "clear", "history", "delete"],
    description: "팔레트와 검색 화면에 쌓인 최근 검색어 기록을 모두 지워요.",
    action: (ctx) => {
      useApp.getState().clearRecentSearches();
      ctx.showToast("최근 검색 기록을 모두 지웠어요.", { tone: "info" });
      ctx.playSfx("tick");
    },
  },
];

const BASE_PALETTE_STUDIO_TOOLS: PaletteStudioTool[] = [
  {
    id: "tool-pen",
    name: "G펜 / 잉크 브러시",
    shortcutKey: "B",
    category: "draw",
    icon: Paintbrush,
    tip: "필압에 맞춰 펜선을 그어요.",
    keywords: ["펜", "브러시", "선화", "스케치", "pen", "brush", "draw"],
  },
  {
    id: "tool-eraser",
    name: "지우개",
    shortcutKey: "E",
    category: "draw",
    icon: Eraser,
    tip: "지울 선 위로 문질러요.",
    keywords: ["지우개", "삭제", "지우기", "eraser", "clear"],
  },
  {
    id: "tool-fill",
    name: "페인트 버킷 (채우기)",
    shortcutKey: "G",
    category: "edit",
    icon: Palette,
    tip: "색을 채울 곳을 눌러요.",
    keywords: ["채우기", "페인트", "버킷", "색칠", "fill", "bucket", "paint"],
  },
  {
    id: "tool-eyedropper",
    name: "스포이드",
    shortcutKey: "I",
    category: "edit",
    icon: Pipette,
    tip: "그림에서 원하는 색을 찍어요.",
    keywords: ["스포이드", "색추출", "컬러픽커", "eyedropper", "picker", "sample"],
  },
  {
    id: "tool-select",
    name: "대상 선택 · 이동",
    shortcutKey: "V",
    category: "edit",
    icon: MousePointer,
    tip: "그림이나 말풍선을 골라 옮겨요.",
    keywords: ["선택", "이동", "개체", "오브젝트", "select", "move", "object"],
  },
  {
    id: "tool-lasso", name: "올가미 선택", shortcutKey: "L", category: "edit", icon: Lasso,
    tip: "원하는 부분을 선으로 둘러싸요.",
    keywords: ["올가미", "자유 선택", "영역 선택", "lasso", "freehand selection"],
  },
  {
    id: "tool-marquee", name: "사각 선택", shortcutKey: "M", category: "edit", icon: SquareDashed,
    tip: "모서리에서 대각선으로 끌어요.",
    keywords: ["사각형", "마키", "영역 선택", "네모", "marquee", "rectangle", "rectangular selection"],
  },
  {
    id: "tool-marquee-circle", name: "원형 선택", shortcutKey: "Shift+M", category: "edit", icon: CircleDashed,
    tip: "캔버스를 끌어 동그랗게 선택해요.",
    keywords: ["동그라미", "정원", "원형", "영역 선택", "원형 마키", "circle", "circular selection"],
  },
  {
    id: "tool-text",
    name: "텍스트 & 말풍선",
    shortcutKey: "T",
    category: "canvas",
    icon: Type,
    tip: "말풍선 모양을 고르고 대사를 넣어요.",
    keywords: ["텍스트", "대사", "말풍선", "글자", "폰트", "text", "balloon", "bubble"],
  },
  {
    id: "tool-hand",
    name: "손 도구 (팬 이동)",
    shortcutKey: "H",
    category: "canvas",
    icon: Hand,
    tip: "잠깐 이동하려면 Space를 누른 채 끌어요.",
    keywords: ["손", "팬", "이동", "스크롤", "화면", "hand", "pan"],
  },
  {
    id: "tool-zoom",
    name: "돋보기 줌",
    shortcutKey: "Z",
    category: "canvas",
    icon: ZoomIn,
    tip: "배율을 바꾸거나 화면에 맞춰요.",
    keywords: ["줌", "확대", "축소", "돋보기", "zoom", "fit"],
  },
  {
    // ⌘K 팔레트는 스튜디오 F1 통합 검색과 별개의 목록이라, 한쪽에만 넣으면 다른 쪽에서 0건이
    // 된다. 형제인 "레이어 패널"만 여기 있고 그 옆 패널이 빠져 있었다.
    id: "tool-work-panel",
    name: "작업 패널",
    shortcutKey: "",
    category: "panel",
    icon: SlidersHorizontal,
    tip: "선택한 대상의 속성과 그리기 도구 설정을 한곳에서 조절해요.",
    // "속성 패널"은 이 패널의 옛 이름이다 — 손버릇이 끊기지 않게 검색어로 남긴다.
    // 구(句) 전체를 한 항목으로 넣는다: matchesCommandSearch 는 키워드 **하나가** 질의 전체를
    // 포함하는지 보므로, "속성"·"패널"로 쪼개 두면 "속성 패널"이라고 친 사람은 0건을 본다.
    keywords: [
      "속성 패널",
      "properties panel",
      "작업",
      "속성",
      "패널",
      "대상",
      "인스펙터",
      "properties",
      "inspector",
      "panel",
    ],
  },
  {
    id: "tool-character-shaper",
    name: "3D 캐릭터 작업실",
    shortcutKey: "",
    category: "panel",
    icon: Layers,
    actionPath: "/studio/assets/characters/new?editor=open",
    tip: "프리셋 카드로 3D 캐릭터를 만들고 포즈를 잡아 투명 PNG나 레이어 PSD로 내보내요.",
    keywords: ["셰이퍼", "쉐이퍼", "shaper", "캐릭터", "프리셋", "3d", "vrm", "포즈", "의상", "character"],
  },
  {
    id: "tool-layers",
    name: "레이어 패널",
    shortcutKey: "",
    category: "panel",
    icon: Layers,
    tip: "선화, 채색, 말풍선, 배경 레이어의 순서와 블렌드 모드를 관리해요.",
    keywords: ["레이어", "패널", "합성", "블렌드", "layer", "opacity"],
  },
];

export const PALETTE_STUDIO_TOOLS: PaletteStudioTool[] = [
  ...BASE_PALETTE_STUDIO_TOOLS.map((tool) => ({
    ...tool, ...(EXISTING_TOOL_COMPETITOR_ALIASES[tool.id] ? { competitorAliases: EXISTING_TOOL_COMPETITOR_ALIASES[tool.id] } : {}),
    ...(EXISTING_TOOL_STUDIO_COMMAND_IDS[tool.id] ? { studioCommandId: EXISTING_TOOL_STUDIO_COMMAND_IDS[tool.id] } : {}),
  })),
  ...COMPETITOR_PALETTE_STUDIO_TOOLS,
];

const CURATED_PALETTE_PAGES: PalettePage[] = [
  {
    id: "page-home",
    href: "/",
    title: "홈",
    subtitle: "이어하기와 목적별 시작",
    icon: Compass,
    category: "main",
    keywords: ["홈", "메인", "이어하기", "시작", "home", "main"],
  },
  {
    id: "page-discover-hub",
    href: "/discover",
    title: "찾기",
    subtitle: "검색, 취향 탐색, 추천, 랭킹, 캘린더 중 목적에 맞게 고르기",
    icon: Compass,
    category: "main",
    keywords: ["찾기", "검색", "탐색", "추천", "랭킹", "discover", "find", "search"],
  },
  {
    id: "page-make-hub",
    href: "/create",
    title: "만들기",
    subtitle: "프로젝트, 캔버스, 캐릭터, 소재, 리서치에서 창작 시작",
    icon: Palette,
    category: "creator",
    keywords: ["만들기", "창작", "프로젝트", "캔버스", "create", "make", "project", "새 작품", "New work"],
  },
  {
    id: "page-my-space",
    href: "/my",
    title: "내 공간",
    subtitle: "프로젝트, 내 작품, 서재, 소재, 활동, 프로필, 설정",
    icon: Library,
    category: "main",
    keywords: ["내공간", "내 공간", "프로젝트", "서재", "에셋", "프로필", "my", "account"],
  },
  {
    id: "page-help-center",
    href: "/help",
    title: "도움말 센터",
    subtitle: "작업 목적이나 문제로 기능과 가이드, 복구 방법 찾기",
    icon: HelpCircle,
    category: "main",
    keywords: ["도움말", "문의", "문제", "복구", "가이드", "help", "support", "recovery"],
  },
  {
    id: "page-ranking",
    href: "/ranking",
    title: "다축 통합 랭킹",
    subtitle: "인기, 별점, 정주행, 성장세 기준 랭킹",
    icon: TrendingUp,
    category: "discover",
    keywords: ["랭킹", "순위", "차트", "인기", "인기순", "ranking", "top"],
  },
  {
    id: "page-discover",
    href: "/discover",
    title: "작품 찾기",
    subtitle: "인기 작품, 신작, 추천 웹툰을 한곳에서 둘러보기",
    icon: Compass,
    category: "discover",
    keywords: ["발견", "작품 찾기", "둘러보기", "탐색", "discover", "browse"],
  },
  {
    id: "page-explore",
    href: "/explore",
    title: "장르 스펙트럼 탐색",
    subtitle: "장르 색상환과 키워드 필터",
    icon: Compass,
    category: "discover",
    keywords: ["탐색", "장르", "스펙트럼", "분류", "explore", "genre"],
  },
  {
    id: "page-library",
    href: "/library",
    title: "내 서재",
    subtitle: "찜한 작품, 별점 준 작품, 최근 본 작품",
    icon: Library,
    category: "main",
    keywords: ["서재", "보관함", "내서재", "북마크", "library", "bookmarks"],
  },
  {
    id: "page-recommend",
    href: "/recommend",
    title: "취향 맞춤 추천",
    subtitle: "내가 본 작품과 평가를 바탕으로 한 맞춤 추천",
    icon: SlidersHorizontal,
    category: "discover",
    keywords: ["추천", "맞춤", "취향", "개인화", "recommend", "curation"],
  },
  {
    id: "page-calendar",
    href: "/calendar",
    title: "요일별 발행 캘린더",
    subtitle: "월요일부터 일요일까지 요일별 연재작과 신작 일정",
    icon: CalendarDays,
    category: "discover",
    keywords: ["캘린더", "달력", "요일", "신작", "연재", "calendar", "schedule"],
  },
  {
    id: "page-compare",
    href: "/compare",
    title: "작품 1:1 비교 분석",
    subtitle: "두 작품의 지표와 평점, 독자 스펙트럼 비교",
    icon: Swords,
    category: "discover",
    keywords: ["비교", "대결", "분석", "스펙트럼", "compare", "vs"],
  },
  { id: "page-fortune", href: "/fortune", title: "사주 & 타로 운세 추천", subtitle: "오늘의 일진에 어울리는 이야기 추천", icon: Moon, category: "discover", keywords: ["운세", "사주", "타로", "별자리", "오늘의운세", "fortune", "tarot"] },
  { id: "page-insights", href: "/insights", title: "시장 트렌드 인사이트", subtitle: "장르 점유율과 플랫폼 흐름을 데이터로 보기", icon: BarChart3, category: "discover", keywords: ["인사이트", "통계", "트렌드", "차트", "분석", "insights", "analytics"] },
  {
    id: "page-studio",
    href: "/studio",
    title: "내 작업",
    subtitle: "브라우저에서 2D와 3D를 함께 쓰는 만화 제작 작업실",
    icon: Paintbrush,
    category: "creator",
    keywords: ["스튜디오", "그리기", "캔버스", "제작", "창작", "내 프로젝트", "이어하기", "studio", "creator", "projects", "resume"],
  },
  { id: "page-production", href: "/production", title: "연재 관리", subtitle: "회차 마감, 팀 검수, 분업 보드를 한곳에서 관리", icon: Layers, category: "creator", keywords: ["연재 관리", "제작 관리", "프로덕션", "회차 마감", "팀 검수", "production", "episodes", "deadline"] },
  { id: "page-nav-learn", href: "/learn", title: "배우기", subtitle: "5단계 제작 공정, 따라 그리기 실습, 매뉴얼", icon: HelpCircle, category: "main", keywords: ["배우기", "학습", "튜토리얼", "강좌", "클래스룸", "learn", "tutorials"] },
  { id: "page-shaper", href: "/shaper", title: "3D 캐릭터 작업실 소개", subtitle: "프리셋, AI 추천, 표면 드로잉, PSD 내보내기 사용 안내", icon: Layers, category: "creator", keywords: ["셰이퍼", "쉐이퍼", "shaper", "캐릭터", "프리셋", "3d", "가이드", "character"] },
  {
    id: "page-market",
    href: "/market",
    title: "소재 마켓",
    subtitle: "브러시와 팔레트, 3D 소재 같은 커뮤니티 리소스",
    icon: Store,
    category: "creator",
    keywords: ["마켓", "소재", "에셋", "리소스", "브러시", "팔레트", "market", "assets"],
  },
  {
    id: "page-community",
    href: "/community",
    title: "독자 & 작가 커뮤니티",
    subtitle: "작품 토론, 팬아트, 창작자 팬카페 소통",
    icon: MessageSquare,
    category: "community",
    keywords: ["커뮤니티", "게시판", "토론", "팬카페", "소통", "community", "forum"],
  },
  {
    id: "page-reviews",
    href: "/reviews",
    title: "실시간 독자 리뷰",
    subtitle: "검증된 별점과 깊이 있는 작품 서평 모아 보기",
    icon: Star,
    category: "community",
    keywords: ["리뷰", "서평", "평가", "별점", "한줄평", "reviews", "ratings"],
  },
  {
    id: "page-guide",
    href: "/guide",
    title: "서비스 이용 가이드",
    subtitle: "플랫폼 비교와 스튜디오 제작 튜토리얼",
    icon: HelpCircle,
    category: "main",
    keywords: ["가이드", "도움말", "설명서", "튜토리얼", "guide", "help"],
  },
  {
    id: "page-cuts",
    href: "/cuts",
    title: "컷츠",
    subtitle: "세로형 웹툰 명장면 클립 감상과 리믹스",
    icon: Film,
    category: "discover",
    keywords: ["컷츠", "숏폼", "클립", "리믹스", "릴스", "쇼츠", "cuts", "shorts", "reels"],
  },
  {
    id: "page-cuts-studio",
    href: "/cuts/studio",
    title: "컷츠 클립 스튜디오",
    subtitle: "웹툰 컷에 자막·모션을 더해 숏폼 클립 제작",
    icon: Film,
    category: "creator",
    keywords: ["컷츠 스튜디오", "클립 만들기", "숏폼 제작", "cuts studio", "clip maker"],
  },
  {
    id: "page-character-chat",
    href: "/character-chat",
    title: "AI 캐릭터 토크",
    subtitle: "작가가 승인한 캐논 설정으로 작품 속 캐릭터와 대화",
    icon: MessageSquare,
    category: "community",
    keywords: ["캐릭터 토크", "캐릭터 챗", "대화", "character chat", "character talk"],
  },
  {
    id: "page-showcase",
    href: "/showcase",
    title: "창작 쇼케이스",
    subtitle: "다른 창작자의 작품과 제작 흐름",
    icon: Images,
    category: "community",
    keywords: ["창작 갤러리", "갤러리", "쇼케이스", "gallery", "showcase"],
  },
  {
    id: "page-showcase-promo",
    href: "/showcase/promo",
    title: "홍보 영상·소재 스튜디오",
    subtitle: "작품 홍보 영상과 트레일러, 카드뉴스 소재 만들기",
    icon: Film,
    category: "creator",
    keywords: ["홍보 영상", "트레일러", "티저", "프로모션", "영상 홍보", "promo video", "trailer"],
  },
  {
    id: "page-promo-library",
    href: "/promo-library",
    title: "홍보 영상 자료실",
    subtitle: "생성형 AI 홍보 영상 219편을 분류별로 보고 내려받기",
    icon: Film,
    category: "discover",
    keywords: ["홍보 영상 자료실", "영상 홍보", "브랜드 영상", "219편", "promo library", "video library"],
  },
  {
    id: "page-community-promote",
    href: "/community/promote",
    title: "작품·작가 홍보 게시판",
    subtitle: "신작과 연재, 트레일러를 독자와 동료에게 소개",
    icon: MessageSquare,
    category: "community",
    keywords: ["홍보 게시판", "작품 홍보", "신작 홍보", "promote", "promotion board"],
  },
  {
    id: "page-creator-revenue",
    href: "/creator/revenue",
    title: "창작자 수익·정산 대시보드",
    subtitle: "후원, 멤버십, 얼리 액세스, 마켓 수익과 정산 내역",
    icon: BarChart3,
    category: "creator",
    keywords: ["수익", "정산", "매출", "출금", "창작자 수익", "revenue", "payout", "earnings"],
  },
  {
    id: "page-creator-membership",
    href: "/creator/membership",
    title: "창작자 멤버십 설정",
    subtitle: "후원 티어를 만들고 고치며 월 정기 수익 관리",
    icon: Star,
    category: "creator",
    keywords: ["창작자 멤버십", "후원 티어", "구독 설정", "creator membership", "tiers"],
  },
  {
    id: "page-creator-early-access",
    href: "/creator/early-access",
    title: "얼리 액세스 관리",
    subtitle: "작품별 얼리 액세스 기간과 정책 관리",
    icon: CalendarDays,
    category: "creator",
    keywords: ["미리보기", "선공개", "얼리 액세스", "유료분", "early access", "paywall"],
  },
  {
    id: "page-my-memberships",
    href: "/memberships",
    title: "내 구독 멤버십",
    subtitle: "가입 중인 창작자 멤버십과 혜택 관리",
    icon: Star,
    category: "main",
    keywords: ["내 멤버십", "구독 멤버십", "후원 내역", "my memberships", "subscriptions"],
  },
  {
    id: "page-newsletter",
    href: "/newsletter",
    title: "내 뉴스레터 구독",
    subtitle: "구독한 작가의 새 화 소식지 받는 주기와 해지 관리",
    icon: MessageSquare,
    category: "community",
    keywords: ["뉴스레터", "소식지", "이메일 구독", "newsletter", "digest"],
  },
  {
    id: "page-newsletter-compose",
    href: "/newsletter/compose",
    title: "작가용 뉴스레터 발송",
    subtitle: "내 구독자에게 새 화 소식과 근황을 이메일로 보내기",
    icon: MessageSquare,
    category: "creator",
    keywords: ["뉴스레터 발송", "뉴스레터 작성", "구독자 메일", "send newsletter", "compose newsletter"],
  },
  {
    id: "page-features",
    href: "/features",
    title: "전체 기능 보기",
    subtitle: "툰스튜디오 기능을 분류별로 둘러보기",
    icon: Compass,
    category: "main",
    keywords: ["기능 한눈에", "전체 기능", "기능 소개", "features", "overview"],
  },
  {
    id: "page-product-tour",
    href: "/product-tour",
    title: "전체 제품 투어 영상",
    subtitle: "9분 18초 장편 영상으로 살펴보는 전체 제작 흐름",
    icon: Film,
    category: "main",
    keywords: ["제품 투어", "소개 영상", "투어", "product tour", "walkthrough"],
  },
  {
    id: "page-brand-film",
    href: "/brand-film",
    title: "브랜드 필름",
    subtitle: "24초 브랜드 필름으로 보는 핵심 창작 경험",
    icon: Film,
    category: "main",
    keywords: ["브랜드 필름", "홍보영상", "brand film", "commercial"],
  },
];

/** 페이지가 전체 메뉴 지도에서 속한 구간 이름. 지도에 없는 페이지는 undefined. */
function palettePageTrail(href: string, locale: string): string | undefined {
  const tool = SITE_TOOL_DESTINATIONS.find((entry) => entry.href === href);
  const group = tool
    ? SITE_NAVIGATION_GROUPS.find((entry) => entry.id === tool.groupId)
    : siteNavigationGroupForPath(canonicalSitePath(href));
  return group ? siteNavigationText(group.label, locale) : undefined;
}

const navigationDestinations = Object.values(SITE_NAVIGATION_ITEMS);
const curatedByPath = new Map(
  CURATED_PALETTE_PAGES.map((page) => [canonicalSitePath(page.href), page] as const),
);
const registryPaths = new Set(navigationDestinations.map((item) => item.href));

/**
 * 메뉴의 현재 명칭·목적지를 검색에도 공유하고 예전 명칭은 검색어로 보존한다.
 *
 * S1-3: 페이지 순서는 모바일 메뉴·푸터와 같은 정책 함수
 * (resolveNavigationOrder: tier → 정본 디렉터리 순서)를 따른다. 이전에는
 * 큐레이션 목록이 먼저, 나머지는 레지스트리 선언 순서로 붙어 표면마다
 * 같은 목적지의 상대 순서가 달랐다. 큐레이션 항목은 이제 순서가 아니라
 * 아이콘·단축키·검색어 보강만 맡고, 지도에 없는 큐레이션 전용 페이지
 * (장르 탐색·비교·셰이퍼 소개·가이드)는 뒤에 큐레이션 순서 그대로 붙는다.
 * 제작 도구의 이름과 별칭은 전체 메뉴와 공용으로 관리한다.
 */
export const PALETTE_PAGES: PalettePage[] = [
  ...resolveNavigationOrder().map((item): PalettePage => {
    const curated = curatedByPath.get(item.href);
    if (!curated) {
      return {
        id: `page-nav-${item.id}`,
        href: item.href,
        title: item.label.ko,
        subtitle: item.description.ko,
        icon: item.icon,
        category: "main",
        trail: palettePageTrail(item.href, "ko"),
        keywords: [item.label.en, item.description.en, item.href, ...siteTaskNames(item.href), ...(item.id === "all-menu" ? ["전체 기능", "서비스 메뉴", "all tools", "sitemap"] : [])],
      };
    }
    return {
      ...curated,
      href: item.href,
      title: item.label.ko,
      subtitle: item.description.ko,
      trail: palettePageTrail(item.href, "ko"),
      keywords: [...curated.keywords, curated.title, curated.subtitle, item.label.en, item.description.en, item.href, ...siteTaskNames(item.href)],
    };
  }),
  ...CURATED_PALETTE_PAGES.filter((page) => !registryPaths.has(canonicalSitePath(page.href))).map((page) => {
    const href = canonicalSitePath(page.href);
    return { ...page, href, trail: palettePageTrail(href, "ko") };
  }),
  ...SITE_TOOL_DESTINATIONS.filter((item) => !registryPaths.has(item.href) && !curatedByPath.has(item.href))
    .map((item): PalettePage => ({
      id: `page-studio-${item.id}`,
      href: item.href,
      title: item.label.ko,
      subtitle: item.description.ko,
      icon: item.icon,
      category: "creator",
      trail: palettePageTrail(item.href, "ko"),
      keywords: [item.label.en, item.description.en, item.href, ...item.keywords],
    })),
];

const ENGLISH_EXTRA_PAGES: Record<string, { title: string; subtitle: string }> = {
  "/explore": { title: "Explore genres", subtitle: "Find stories by genre, color and keywords" },
  "/compare": { title: "Compare stories", subtitle: "Compare ratings, metrics and reader preferences side by side" },
  "/guide": { title: "Service guide", subtitle: "Explore platform features and Studio tutorials" },
  "/cuts": { title: "Cuts short-form feed", subtitle: "Watch vertical webtoon highlight clips and remixes" },
  "/cuts/studio": { title: "Cuts clip studio", subtitle: "Add captions and motion to panels to create short clips" },
  "/character-chat": { title: "Character Talk", subtitle: "Chat with story characters using author-approved canon settings" },
  "/showcase/promo": { title: "Promo video & asset studio", subtitle: "Create promotional videos, trailers and social cards" },
  "/promo-library": { title: "Promo video library", subtitle: "Preview and download 219 AI-generated promo clips by category" },
  "/community/promote": { title: "Work & creator promotion board", subtitle: "Introduce new works, episodes and trailers to the community" },
  "/creator/revenue": { title: "Creator revenue & payouts", subtitle: "Track tips, memberships, early access and market revenue" },
  "/creator/membership": { title: "Creator membership tiers", subtitle: "Create and manage supporter tiers and recurring revenue" },
  "/creator/early-access": { title: "Creator early access settings", subtitle: "Configure supporter early-access windows per title" },
  "/memberships": { title: "My active memberships", subtitle: "Manage your creator memberships and supporter perks" },
  "/newsletter": { title: "My newsletter subscriptions", subtitle: "Manage author newsletter subscriptions and delivery cadence" },
  "/newsletter/compose": { title: "Send author newsletter", subtitle: "Compose and send new-episode updates to your subscribers" },
  "/features": { title: "Features at a glance", subtitle: "Browse every ToonStudio feature by category" },
  "/product-tour": { title: "Full product tour video", subtitle: "Follow the complete production workflow in a 9m 18s tour" },
  "/brand-film": { title: "Brand film", subtitle: "Watch the 24-second brand film for a quick overview" },
  ...Object.fromEntries(SITE_TOOL_DESTINATIONS.map((item) => [item.href, { title: item.label.en, subtitle: item.description.en }])),
};

/** 화면 언어가 바뀌어도 두 언어와 기존 메뉴 이름으로 같은 목적지를 찾는다. */
export function palettePagesForLocale(locale: string): PalettePage[] {
  if (siteNavigationLocale(locale) === "ko") return PALETTE_PAGES;
  return PALETTE_PAGES.map((page) => {
    const destination = navigationDestinations.find((item) => item.href === page.href);
    const english = destination
      ? { title: destination.label.en, subtitle: destination.description.en }
      : ENGLISH_EXTRA_PAGES[page.href];
    return {
      ...page,
      ...english,
      trail: palettePageTrail(page.href, locale),
      keywords: [...page.keywords, page.title, page.subtitle],
    };
  });
}
