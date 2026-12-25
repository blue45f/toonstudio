/**
 * 구인 광장 무대 카탈로그: 캐릭터 프리셋 · 바탕 무늬 · 반응 · 명소(하는 일) · 작업 요청 팁.
 * 순수 데이터와 계산 함수만 두어 React Fast Refresh 경계를 지킨다.
 * 색은 테마 의미 토큰(`var(--color-…)`)만 쓴다.
 */

import { ClipboardList, DoorOpen, Lightbulb, MessagesSquare } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { PlazaCopyKey } from "../plaza-copy";
import { zoneOfRole } from "../plaza-guild-icons";
import type { FloorPoint, FloorWorld } from "../floor/plaza-floor-world";
import { FLOOR_EDGE, FLOOR_GUTTER, FLOOR_OUTER, FLOOR_SIGN_BAND, defaultStart } from "../floor/plaza-floor-world";
import type {
  ExtendedWebtoonRoleCode,
  PlazaAvatarArchetypeId,
  PlazaEmoteId,
  PlazaFacing,
  PlazaLandmarkId,
  PlazaStageThemeId,
} from "../plaza-types";

export interface PlazaAvatarArchetypeSpec {
  readonly id: PlazaAvatarArchetypeId;
  readonly copyKey: PlazaCopyKey;
  readonly propKind: "stylus" | "visor" | "beret" | "espresso" | "glasses" | "mocap" | "headphones" | "cat";
  readonly coatFill: string;
  readonly hairFill: string;
  readonly accentFill: string;
  readonly skinFill: string;
}

/** 바탕 무늬: 만화 원고 재료(망점·격자·집중선·빗금)를 손으로 그린 SVG로 깐다. 생성 그림은 쓰지 않는다. */
export type PlazaStagePattern = "halftone" | "grid" | "speed" | "hatch" | "cross" | "gradient";

export interface PlazaStageThemeSpec {
  readonly id: PlazaStageThemeId;
  readonly copyKey: PlazaCopyKey;
  readonly pattern: PlazaStagePattern;
}

export interface PlazaEmoteSpec {
  readonly id: PlazaEmoteId;
  readonly copyKey: PlazaCopyKey;
  readonly shortcut: string;
  readonly toneVar: string;
}

export interface PlazaTownLandmarkSpec {
  readonly id: PlazaLandmarkId;
  readonly labelKey: PlazaCopyKey;
  readonly hintKey: PlazaCopyKey;
}

export interface PositionedPlazaLandmark extends PlazaTownLandmarkSpec {
  /** 세계 좌표(단추 가운데). */
  readonly x: number;
  readonly y: number;
}

/** 같은 브라우저의 내 다른 탭 하나. 사람이 아니므로 이름·캐릭터·말풍선이 없다. */
export interface PlazaOtherTab {
  readonly tabId: string;
  readonly x: number;
  readonly y: number;
  readonly facing: PlazaFacing;
  readonly updatedAtMs: number;
}

const SKIN = "var(--color-card)";
const HAIR = "var(--color-fg)";

export const PLAZA_AVATAR_ARCHETYPES: readonly PlazaAvatarArchetypeSpec[] = Object.freeze([
  { id: "line-artist", copyKey: "avatar.lineArtist", propKind: "stylus", coatFill: "var(--color-pigment-3d)", hairFill: HAIR, accentFill: "var(--color-accent)", skinFill: SKIN },
  { id: "cgi-director", copyKey: "avatar.cgiDirector", propKind: "visor", coatFill: "var(--color-pigment-collab)", hairFill: "var(--color-fg-2)", accentFill: "var(--color-cool)", skinFill: SKIN },
  { id: "colorist", copyKey: "avatar.colorist", propKind: "beret", coatFill: "var(--color-pigment-draw)", hairFill: "var(--color-pigment-character)", accentFill: "var(--color-warn)", skinFill: SKIN },
  { id: "chief-pd", copyKey: "avatar.chiefPd", propKind: "espresso", coatFill: "var(--color-fg-3)", hairFill: HAIR, accentFill: "var(--color-good)", skinFill: SKIN },
  { id: "story-writer", copyKey: "avatar.storyWriter", propKind: "glasses", coatFill: "var(--color-pigment-character)", hairFill: "var(--color-fg-2)", accentFill: "var(--color-warn)", skinFill: SKIN },
  { id: "action-mocap", copyKey: "avatar.actionMocap", propKind: "mocap", coatFill: "var(--color-pigment-market)", hairFill: HAIR, accentFill: "var(--color-good)", skinFill: SKIN },
  { id: "sound-letterer", copyKey: "avatar.soundLetterer", propKind: "headphones", coatFill: "var(--color-cool)", hairFill: "var(--color-pigment-draw)", accentFill: "var(--color-cool)", skinFill: SKIN },
  { id: "cat-mascot", copyKey: "avatar.catMascot", propKind: "cat", coatFill: "var(--color-warn)", hairFill: "var(--color-accent)", accentFill: "var(--color-accent)", skinFill: SKIN },
]);

export const PLAZA_STAGE_THEMES: readonly PlazaStageThemeSpec[] = Object.freeze([
  { id: "creator-plaza", copyKey: "theme.creatorPlaza", pattern: "halftone" },
  { id: "seoul-editorial", copyKey: "theme.seoulEditorial", pattern: "grid" },
  { id: "cyber-neon", copyKey: "theme.cyberNeon", pattern: "speed" },
  { id: "hanok-atelier", copyKey: "theme.hanokAtelier", pattern: "hatch" },
  { id: "romance-conservatory", copyKey: "theme.romanceConservatory", pattern: "cross" },
  { id: "sunset-rooftop", copyKey: "theme.sunsetRooftop", pattern: "gradient" },
]);

export const PLAZA_EMOTE_SPECS: readonly PlazaEmoteSpec[] = Object.freeze([
  { id: "sparkle-focus", copyKey: "emote.sparkleFocus", shortcut: "1", toneVar: "var(--color-accent)" },
  { id: "ink-slash", copyKey: "emote.inkSlash", shortcut: "2", toneVar: "var(--color-cool)" },
  { id: "coffee-cheers", copyKey: "emote.coffeeCheers", shortcut: "3", toneVar: "var(--color-warn)" },
  { id: "heart-synergy", copyKey: "emote.heartSynergy", shortcut: "4", toneVar: "var(--color-accent)" },
  { id: "victory-jump", copyKey: "emote.victoryJump", shortcut: "5", toneVar: "var(--color-good)" },
  { id: "pd-stamp", copyKey: "emote.pdStamp", shortcut: "6", toneVar: "var(--color-good)" },
]);

/** 명소는 실제 일을 한다: 모집 목록 · 광장 전체 대화 · 작업 요청 팁 · 면접실. 순서가 자리 순서다. */
export const PLAZA_TOWN_LANDMARKS: readonly PlazaTownLandmarkSpec[] = Object.freeze([
  { id: "inspiration-fountain", labelKey: "landmark.fountain", hintKey: "landmark.fountainHint" },
  { id: "campfire-coffee", labelKey: "landmark.campfire", hintKey: "landmark.campfireHint" },
  { id: "fortune-capsule", labelKey: "landmark.capsule", hintKey: "landmark.capsuleHint" },
  { id: "interview-conservatory", labelKey: "landmark.conservatory", hintKey: "landmark.conservatoryHint" },
]);

/** 명소 선 아이콘(하는 일을 그린다). */
export const PLAZA_LANDMARK_ICONS: Readonly<Record<PlazaLandmarkId, LucideIcon>> = Object.freeze({
  "inspiration-fountain": ClipboardList,
  "campfire-coffee": MessagesSquare,
  "fortune-capsule": Lightbulb,
  "interview-conservatory": DoorOpen,
});

export const PLAZA_REQUEST_TIP_KEYS: readonly PlazaCopyKey[] = Object.freeze(["tip.item1", "tip.item2", "tip.item3", "tip.item4"]);

export function getArchetypeSpec(id: PlazaAvatarArchetypeId): PlazaAvatarArchetypeSpec {
  return PLAZA_AVATAR_ARCHETYPES.find((item) => item.id === id) ?? PLAZA_AVATAR_ARCHETYPES[0];
}

export function getStageThemeSpec(id: PlazaStageThemeId): PlazaStageThemeSpec {
  return PLAZA_STAGE_THEMES.find((item) => item.id === id) ?? PLAZA_STAGE_THEMES[0];
}

/** 직군 코드에 가장 잘 어울리는 기본 캐릭터 프리셋을 고른다. */
export function resolveArchetypeForRole(
  roleCode: ExtendedWebtoonRoleCode | null | undefined,
  explicit?: PlazaAvatarArchetypeId,
): PlazaAvatarArchetypeId {
  if (explicit && PLAZA_AVATAR_ARCHETYPES.some((item) => item.id === explicit)) {
    return explicit;
  }
  if (!roleCode) return "line-artist";
  const zone = zoneOfRole(roleCode);
  switch (zone) {
    case "story-directing":
      return roleCode === "001.002" ? "action-mocap" : "story-writer";
    case "character-art":
      return "line-artist";
    case "coloring-vfx":
      return "colorist";
    case "bg3d-rigging":
      return "cgi-director";
    case "lettering-global":
      return "sound-letterer";
    case "production-ip":
      return "chief-pd";
    default:
      return "line-artist";
  }
}

/** 명소 단추의 화면 크기(px). 가로형은 아이콘 칸 44 + 아래 이름(폭 최대 92), 세로형은 아이콘 44만. */
export const LANDMARK_BOX_PX: Readonly<Record<FloorWorld["layout"], { readonly w: number; readonly h: number }>> = Object.freeze({
  landscape: Object.freeze({ w: 92, h: 68 }),
  portrait: Object.freeze({ w: 44, h: 44 }),
});
/** 같은 칸에 두 명소를 쌓을 때 사이 간격(px). */
const LANDMARK_STACK_GAP_PX = 8;
/** 칸 간판 단추 높이(px): 간판 띠 높이와 44 중 큰 값(PlazaFloorLayer와 같은 규칙). */
const SIGN_MIN_PX = 44;

interface LandmarkRow {
  readonly from: number;
  readonly to: number;
}

/**
 * 명소는 칸 사이 세로 길(홈)의 가운데 줄 위, 칸 간판(띠 또는 44px 중 큰 값) 바로 아래에 놓는다.
 * 출발점이 그 길 위에 있는 줄(세로형 가운데 줄)은 비운다. 칸 하나에 명소가 둘 이상이면 아래로 쌓는다.
 * 배율(scale)이 단추의 세계 크기를 정한다. 사람 자리와의 겹침은 자리 배치가 `dropSeatsUnderLandmarks`로 그 자리만 비워 피한다.
 */
export function computeLandmarkWorldPositions(world: FloorWorld, scale = 1): readonly PositionedPlazaLandmark[] {
  const s = scale > 0 ? scale : 1;
  const columns = [...new Set(world.zones.filter((z) => z.rect.x > FLOOR_OUTER).map((z) => Math.round(z.rect.x - FLOOR_GUTTER / 2)))].sort((a, b) => a - b);
  const rowTops = [...new Set(world.zones.map((z) => z.rect.y))].sort((a, b) => a - b);
  const start = defaultStart(world);
  const box = LANDMARK_BOX_PX[world.layout];
  const boxH = box.h / s;
  const gap = LANDMARK_STACK_GAP_PX / s;
  const signReach = Math.max(FLOOR_SIGN_BAND, SIGN_MIN_PX / s);

  const rows: LandmarkRow[] = [];
  rowTops.forEach((top, i) => {
    const zone = world.zones.find((z) => z.rect.y === top);
    if (!zone) return;
    const next = rowTops[i + 1];
    const row = { from: top + signReach, to: next ?? world.height - FLOOR_EDGE };
    const startOnColumn = columns.some((x) => Math.abs(x - start.x) < 1);
    if (startOnColumn && start.y >= top && start.y <= top + zone.rect.h) return;
    rows.push(row);
  });

  const xs = columns.length > 0 ? columns : [world.width / 2];
  const usable = rows.length > 0 ? rows : [{ from: signReach, to: world.height - FLOOR_EDGE }];
  const perCell = Math.max(1, Math.ceil(PLAZA_TOWN_LANDMARKS.length / (xs.length * usable.length)));
  const slots: FloorPoint[] = [];
  for (const row of usable) {
    for (const x of xs) {
      const stack = perCell * boxH + (perCell - 1) * gap;
      const top = Math.min(row.from + gap, row.to - stack);
      for (let k = 0; k < perCell; k += 1) slots.push({ x, y: top + boxH / 2 + k * (boxH + gap) });
    }
  }

  return PLAZA_TOWN_LANDMARKS.map((spec, index) => {
    const pt = slots[index] ?? { x: world.width / 2, y: world.height / 2 };
    return {
      ...spec,
      x: Math.max(FLOOR_EDGE, Math.min(world.width - FLOOR_EDGE, Math.round(pt.x))),
      y: Math.max(FLOOR_EDGE, Math.min(world.height - FLOOR_EDGE, Math.round(pt.y))),
    };
  });
}

export interface LandmarkScreenBox {
  readonly id: PlazaLandmarkId;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** 명소 단추가 차지하는 화면 상자(px, 세계 왼쪽 위 기준). 자리 배치가 이 상자와 겹치는 자리를 건너뛸 때 쓴다. */
export function landmarkScreenBoxes(world: FloorWorld, scale: number): readonly LandmarkScreenBox[] {
  const box = LANDMARK_BOX_PX[world.layout];
  return computeLandmarkWorldPositions(world, scale).map((l) => ({
    id: l.id,
    x0: l.x * scale - box.w / 2,
    y0: l.y * scale - box.h / 2,
    x1: l.x * scale + box.w / 2,
    y1: l.y * scale + box.h / 2,
  }));
}

/** 사람 토큰이 차지하는 화면 상자(px, 자리 가운데 기준): 이름표 폭 96, 원 위 20 · 원 아래 + 이름표 40. */
const SEAT_TOKEN_PX = Object.freeze({ halfW: 48, up: 20, down: 40 });

/**
 * 명소 단추와 겹치는 사람 자리를 뺀다(세계 좌표 그대로 돌려준다). 명소는 칸 사이 길에 고정이라,
 * 배율에 따라 칸 가장자리 자리가 단추 밑으로 들어갈 때가 있다. 그 자리만 비우고 나머지 격자는 그대로 둔다.
 */
export function dropSeatsUnderLandmarks(world: FloorWorld, scale: number, seats: readonly FloorPoint[]): readonly FloorPoint[] {
  if (!(scale > 0) || seats.length === 0) return seats;
  const boxes = landmarkScreenBoxes(world, scale);
  const kept = seats.filter((seat) => {
    const x0 = seat.x * scale - SEAT_TOKEN_PX.halfW;
    const x1 = seat.x * scale + SEAT_TOKEN_PX.halfW;
    const y0 = seat.y * scale - SEAT_TOKEN_PX.up;
    const y1 = seat.y * scale + SEAT_TOKEN_PX.down;
    return !boxes.some((b) => x0 < b.x1 && b.x0 < x1 && y0 < b.y1 && b.y0 < y1);
  });
  return kept.length === seats.length ? seats : kept;
}

export function normalizeSpeakerKey(nameOrId: string): string {
  return nameOrId.trim().toLowerCase();
}
