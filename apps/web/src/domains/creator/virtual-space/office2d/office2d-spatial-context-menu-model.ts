import type { StudioSpaceEmoteId } from "../studio-virtual-space-emote-catalog";
import type { StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import type { Office2dHoverTarget } from "./office2d-seat-selection";

export type Office2dSpatialMenuTarget =
  | Office2dHoverTarget
  | {
      readonly kind: "floor";
      readonly id: "floor";
      readonly x: number;
      readonly y: number;
      readonly labelKo: string;
      readonly labelEn: string;
    };

export interface Office2dSpatialMenuSnapshot {
  readonly screenX: number;
  readonly screenY: number;
  readonly containerWidth: number;
  readonly containerHeight: number;
  readonly world: StudioVirtualSpacePoint;
  readonly target: Office2dSpatialMenuTarget;
  readonly claimedSeatId: string;
  readonly canKickPropImmediately: boolean;
}

export type Office2dSpatialActionId =
  | "floor-walk"
  | "floor-sprint"
  | "camera-home"
  | "seat-sit"
  | "seat-claim"
  | "interaction-approach"
  | "interaction-sprint"
  | "interaction-modal"
  | "toggle-activate"
  | "peer-profile"
  | "peer-approach"
  | "peer-wave"
  | "npc-talk"
  | "npc-sprint-talk"
  | "prop-kick";

export interface Office2dSpatialMenuAction {
  readonly id: Office2dSpatialActionId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly hint?: string;
  readonly accent?: boolean;
}

export interface Office2dSpatialQuickEmote {
  readonly id: StudioSpaceEmoteId;
  readonly glyph: string;
  readonly labelKo: string;
  readonly labelEn: string;
}

export const OFFICE2D_SPATIAL_MENU_EMOTES: readonly Office2dSpatialQuickEmote[] = Object.freeze([
  { id: "wave", glyph: "👋", labelKo: "인사", labelEn: "Wave" },
  { id: "sparkles", glyph: "⭐", labelKo: "응원", labelEn: "Cheer" },
  { id: "thumbs-up", glyph: "👍", labelKo: "승인", labelEn: "Approve" },
  { id: "idea", glyph: "💡", labelKo: "아이디어", labelEn: "Idea" },
  { id: "party", glyph: "🎉", labelKo: "축하", labelEn: "Celebrate" },
  { id: "coffee", glyph: "☕", labelKo: "커피", labelEn: "Coffee" },
]);

export const OFFICE2D_SPATIAL_MENU_WIDTH = 296;
export const OFFICE2D_SPATIAL_MENU_ESTIMATED_HEIGHT = 280;
const SIDE_MARGIN = 16;
const TOP_MARGIN = 64;
const BOTTOM_MARGIN = 156;
const CURSOR_GAP = 10;

/**
 * 데스크톱(1440×900)과 모바일(375×812)에서 상단 위치 칩, 하단 도크, 우하단 줌 알약(- 100% +)과
 * 겹치거나 캔버스 밖으로 잘리지 않도록 커서 좌/상단 플립과 안전 여백 클램프를 적용한다.
 */
export function clampOffice2dSpatialMenuPosition(
  screenX: number,
  screenY: number,
  containerWidth: number,
  containerHeight: number,
  menuWidth = OFFICE2D_SPATIAL_MENU_WIDTH,
  menuHeight = OFFICE2D_SPATIAL_MENU_ESTIMATED_HEIGHT,
): { readonly left: number; readonly top: number } {
  const effectiveWidth = Math.min(menuWidth, Math.max(220, containerWidth - SIDE_MARGIN * 2));
  const maxLeft = Math.max(SIDE_MARGIN, containerWidth - effectiveWidth - SIDE_MARGIN);
  const fitsStandardHud = containerHeight >= menuHeight + TOP_MARGIN + BOTTOM_MARGIN;
  const effectiveTopMargin = fitsStandardHud ? TOP_MARGIN : SIDE_MARGIN;
  const effectiveBottomMargin = fitsStandardHud
    ? BOTTOM_MARGIN
    : Math.max(SIDE_MARGIN, Math.min(BOTTOM_MARGIN, containerHeight - menuHeight - effectiveTopMargin));
  const maxTop = Math.max(effectiveTopMargin, containerHeight - menuHeight - effectiveBottomMargin);

  const nearRightHud = screenX + CURSOR_GAP + effectiveWidth > containerWidth - SIDE_MARGIN;
  const nearBottomHud = screenY + CURSOR_GAP + menuHeight > containerHeight - effectiveBottomMargin;

  const rawLeft = nearRightHud ? screenX - effectiveWidth - CURSOR_GAP : screenX + CURSOR_GAP;
  const rawTop = nearBottomHud ? screenY - menuHeight - CURSOR_GAP : screenY + CURSOR_GAP;

  return {
    left: Math.round(Math.max(SIDE_MARGIN, Math.min(maxLeft, rawLeft))),
    top: Math.round(Math.max(effectiveTopMargin, Math.min(maxTop, rawTop))),
  };
}

export function office2dSpatialTargetKindBadge(kind: Office2dSpatialMenuTarget["kind"]): {
  readonly ko: string;
  readonly en: string;
} {
  switch (kind) {
    case "peer":
      return { ko: "동료", en: "Teammate" };
    case "npc":
      return { ko: "크루 NPC", en: "Crew NPC" };
    case "seat":
      return { ko: "작업 좌석", en: "Work Desk" };
    case "interaction":
      return { ko: "워크스테이션", en: "Workstation" };
    case "toggle-object":
      return { ko: "오브젝트", en: "Studio Object" };
    case "prop":
      return { ko: "스튜디오 소품", en: "Studio Prop" };
    case "portal":
      return { ko: "이동 게이트", en: "Portal" };
    case "floor":
      return { ko: "스튜디오 바닥", en: "Studio Floor" };
  }
}

export function buildOffice2dSpatialMenuActions(
  snapshot: Office2dSpatialMenuSnapshot,
): readonly Office2dSpatialMenuAction[] {
  const { target, claimedSeatId } = snapshot;
  switch (target.kind) {
    case "peer":
      return [
        { id: "peer-profile", labelKo: "프로필 · 대화 열기", labelEn: "Open profile & chat", accent: true },
        { id: "peer-approach", labelKo: "곁으로 걸어가기", labelEn: "Walk over" },
        { id: "peer-wave", labelKo: "손 흔들어 인사하기", labelEn: "Wave hello", hint: "👋" },
      ];
    case "npc":
      return [
        { id: "npc-talk", labelKo: "다가가서 대화하기", labelEn: "Walk & talk", hint: "E", accent: true },
        { id: "npc-sprint-talk", labelKo: "빠르게 다가가 대화", labelEn: "Sprint & talk", hint: "⚡" },
      ];
    case "seat": {
      const isClaimed = claimedSeatId === target.id;
      return [
        { id: "seat-sit", labelKo: "이 자리에 착석하기", labelEn: "Sit at this desk", accent: true },
        {
          id: "seat-claim",
          labelKo: isClaimed ? "내 지정석 (등록됨)" : "내 지정석으로 등록",
          labelEn: isClaimed ? "My claimed desk" : "Claim as my desk",
          hint: "H",
        },
      ];
    }
    case "interaction":
      return [
        { id: "interaction-approach", labelKo: "이동 후 작업대 사용", labelEn: "Walk & use station", hint: "E", accent: true },
        { id: "interaction-sprint", labelKo: "질주 이동 후 사용", labelEn: "Sprint & use", hint: "⚡" },
        { id: "interaction-modal", labelKo: "협업 워크스테이션 창 열기", labelEn: "Open workstation hub" },
      ];
    case "toggle-object":
      return [
        { id: "toggle-activate", labelKo: "지금 바로 작동하기", labelEn: "Activate right now", accent: true },
        { id: "floor-walk", labelKo: "가까이 걸어가기", labelEn: "Walk nearby" },
      ];
    case "prop":
      return [
        {
          id: "prop-kick",
          labelKo: snapshot.canKickPropImmediately ? "살짝 밀어 동선 비우기" : "다가가서 살짝 밀기",
          labelEn: snapshot.canKickPropImmediately ? "Nudge aside" : "Walk over & nudge",
          accent: true,
        },
        { id: "floor-walk", labelKo: "소품 앞으로 걸어가기", labelEn: "Walk to prop" },
        { id: "camera-home", labelKo: "내 캐릭터 시점 중앙 정렬", labelEn: "Center camera on me", hint: "Home" },
      ];
    case "portal":
    case "floor":
      return [
        { id: "floor-walk", labelKo: "여기로 걸어가기", labelEn: "Walk here", accent: true },
        { id: "floor-sprint", labelKo: "여기로 전력 질주", labelEn: "Sprint here", hint: "⚡" },
        { id: "camera-home", labelKo: "내 캐릭터 시점 중앙 정렬", labelEn: "Center camera on me", hint: "Home" },
      ];
  }
}
