import { getLang } from "@/shared/lib/i18n";

import type { PaletteCommand } from "./command-palette-types";

/** ⌘K 창에서 한국어 자료로만 오는 고정 이름의 영어 짝. 한국어 정본은 각 자료 파일에 있다. */
type CommandCopy = Readonly<Pick<PaletteCommand, "title" | "subtitle"> & { description: string }>;

const COMMAND_EN: Readonly<Record<string, CommandCopy>> = {
  "cmd-toggle-sfx": { title: "Turn sound effects on or off", subtitle: "Sounds for buttons and opening or closing windows", description: "Turn the sound effects (SFX) across ToonStudio on or off." },
  "cmd-toggle-bgm": { title: "Turn background music on or off", subtitle: "Background sound matched to this page and its webtoon theme", description: "Turn the site's background music on or off, including page picks, genre themes and vocal tracks." },
  "cmd-copy-link": { title: "Copy link to this page", subtitle: "Copy the current address to the clipboard", description: "Copy the address of this page to the clipboard so you can share it." },
  "cmd-random-pick": { title: "Pick a random webtoon", subtitle: "Draw your next series at random", description: "Draw random picks from thousands of titles in the catalog and preview them before you choose." },
  "cmd-new-canvas-webtoon": { title: "New webtoon canvas (800 × 12800)", subtitle: "Create a standard vertical-scroll page for mobile", description: "Create a studio canvas at the 800 px width Naver and Kakao use for vertical scrolling." },
  "cmd-new-canvas-4cut": { title: "New 4-panel comic canvas (1600 × 2400)", subtitle: "Template for Instagram, social comics and shorts", description: "Open the studio with a 4-panel frame sized for social series and short comics." },
  "cmd-new-canvas-illustration": { title: "New illustration canvas (2048 × 2048)", subtitle: "High-resolution square for covers and characters", description: "Open a 2K square canvas for webtoon covers, character sheets and high-resolution graphics." },
  "cmd-open-market": { title: "Asset market", subtitle: "Browse free brushes, palettes, 3D props and templates", description: "Browse creative resources and 3D assets for webtoons and bring them into the studio." },
  "cmd-open-cuts": { title: "Open Cuts", subtitle: "Watch vertical webtoon highlight clips and make remixes", description: "Watch webtoon highlights as short vertical clips and make your own fan remix." },
  "cmd-open-character-chat": { title: "Open Character Talk", subtitle: "Chat with story characters using author-approved settings", description: "Chat one-on-one with story characters in the personality, voice and world their author approved." },
  "cmd-open-fit-lab": { title: "Asset Fit Lab (try on your page)", subtitle: "Check that an asset suits your page before you buy or apply it", description: "Place a market asset on a real webtoon page and check its line weight, lighting and color." },
  "cmd-open-studio-manual": { title: "Open the 5-step production manual", subtitle: "Checklists and controls for script, 3D, drawing, lettering and delivery", description: "Open the 5-step manual, from your first panel to 3D line extraction, lettering and rights checks before delivery." },
  "cmd-open-preflight-manual": { title: "Pre-delivery slicing and rights (Rights BOM) guide", subtitle: "Page widths, safe slice lines and commercial license checks", description: "Open the pre-delivery steps for mobile readability, slicing around speech balloons and commercial rights." },
  "cmd-clear-history": { title: "Clear all recent searches", subtitle: "Remove every recent search saved on this device", description: "Clear the recent searches kept by this window and the search page." },
};

/** 켜짐·꺼짐 표시와 실행 뒤 알림. */
const COMMAND_STATUS_EN: Readonly<Record<string, string>> = {
  켜짐: "On", 꺼짐: "Off", "재생 중": "Playing", 정지: "Stopped",
  "효과음을 켰어요.": "Sound effects are on.", "효과음을 껐어요.": "Sound effects are off.",
  "배경음악을 켰어요.": "Background music is on.", "배경음악을 멈췄어요.": "Background music is off.",
  "페이지 링크를 복사했어요.": "Page link copied.", "최근 검색 기록을 모두 지웠어요.": "Recent searches cleared.",
};

const statusEn = (text: string) => COMMAND_STATUS_EN[text] ?? text;
const isKorean = (locale: string) => locale.startsWith("ko");

/** 화면 언어에 맞춘 명령 목록. 한국어 이름은 검색어로 남겨 두 언어로 찾는다. */
export function localizePaletteCommands(commands: PaletteCommand[], locale: string): PaletteCommand[] {
  if (isKorean(locale)) return commands;
  return commands.map((command) => {
    const { getState } = command;
    return {
      ...command,
      ...COMMAND_EN[command.id],
      keywords: [...command.keywords, command.title, command.subtitle],
      ...(getState ? { getState: () => { const state = getState(); return { ...state, label: statusEn(state.label) }; } } : {}),
      action: (ctx) => command.action({ ...ctx, showToast: (message, options) => ctx.showToast(statusEn(message), options) }),
    };
  });
}

export const TRENDING_TAG_EN: Readonly<Record<string, string>> = {
  로맨스판타지: "#Romance fantasy", 먼치킨: "#Overpowered hero", 사이다: "#Satisfying payback", 스릴러: "#Thriller",
  힐링: "#Healing", 성장물: "#Coming of age", 회빙환: "#Regression & reincarnation", 학원: "#School",
};

/** 자연어 바로 실행(STUDIO_FEATURE_NODES)의 이름·단추·설명. */
export const INTENT_EN: Readonly<Record<string, { readonly title: string; readonly action: string; readonly summary: string }>> = {
  "creator-start-hub": { title: "New work and templates", action: "Open start hub", summary: "Start a new webtoon, use a template or pick up where you left off." },
  "story-script-lab": { title: "Story and script lab", action: "Open story lab", summary: "Organize the synopsis, episode scripts and panel beats, then move on to storyboards." },
  "character-3d-studio": { title: "3D character and pose studio", action: "Open character studio", summary: "Set body, expression and pose in 3D, then export line reference or a transparent layer." },
  "stage-3d-background-character": { title: "Place 3D background and characters", action: "Open 3D staging", summary: "Put the 3D background and posed characters together, then set the camera and extract lines." },
  "market-fit-lab": { title: "Asset Fit Lab (try on your page)", action: "Open Fit Lab", summary: "Place a market asset on your page to check its line weight and color first." },
  "ai-creative-director": { title: "AI creative director", action: "Open AI director", summary: "Get ideas for staging, dialogue tone and color from your story notes, free options first." },
  "draw-webtoon-panels": { title: "Draw webtoon panels (ink and watercolor)", action: "Open webtoon canvas", summary: "Draw vertical webtoon pages with pressure-sensitive pens, watercolor and gap-closing fill." },
  "comic-panel-layout": { title: "Panel layout and lettering", action: "Open panels and lettering", summary: "Arrange panel spacing, balloon tails and sound effects for mobile reading." },
  "virtual-studio-meeting": { title: "Virtual studio team meeting", action: "Enter meeting room", summary: "Meet as avatars and view the same pages, episode board and shared screen live." },
  "soundproof-focus-booth": { title: "Soundproof booth and quiet desk", action: "Enter the booth", summary: "Sit down in a virtual soundproof booth and turn on focus mode for your deadline." },
  "credit-subscription-forecast": { title: "Credit and subscription forecast", action: "View credit forecast", summary: "Estimate AI usage against your free allowance and plan, with extra charges blocked at ₩0." },
  "pricing-tier-matcher": { title: "Compare plans for your work", action: "Compare plans", summary: "Compare storage, AI tokens and credits by plan for your style and team size." },
  "auto-deadline-preflight": { title: "Deadline and delivery check", action: "Start check", summary: "Check page width, slice lines around balloons and commercial rights (Rights BOM) before delivery." },
  "production-safety-toolchain": { title: "Production safety, ratings and tools", action: "Open safety desk", summary: "Check age ratings, story review, asset locks and the local runner (ToonBridge) in one place." },
};

/** 다음 공정으로 넘기는 단추(STUDIO_PIPELINE_HANDOFF_ACTIONS). */
export const HANDOFF_EN: Readonly<Record<string, string>> = {
  "send-cut-to-3d-stage": "Send this panel to the 3D stage",
  "apply-3d-render-to-drawing-layer": "Place the 3D render on this drawing layer",
  "move-to-review-stage": "Hand over to review and serial",
  "open-publish-preflight": "Open delivery prep",
};

/** 화면 밖(알림)에서 쓰는 두 언어 고르기. */
export function paletteText(ko: string, en: string): string {
  return isKorean(getLang()) ? ko : en;
}
