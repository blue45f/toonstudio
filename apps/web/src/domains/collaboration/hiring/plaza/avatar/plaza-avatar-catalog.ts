/**
 * 구인 광장 전신 크리에이터 아바타 · 가상 스튜디오 배경 테마 · 감정 표현 · 4대 명소 카탈로그.
 * 순수 데이터와 계산 함수만 두어 React Fast Refresh 경계를 지킨다.
 */

import type { PlazaCopyKey } from "../plaza-copy";
import { zoneOfRole } from "../plaza-guild-icons";
import type { FloorPoint, FloorWorld } from "../floor/plaza-floor-world";
import { FLOOR_GUTTER, FLOOR_OUTER } from "../floor/plaza-floor-world";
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

export interface PlazaStageThemeSpec {
  readonly id: PlazaStageThemeId;
  readonly copyKey: PlazaCopyKey;
  readonly assetUrl: string;
  readonly scrimOpacity: number;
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
  readonly radiusPx: number;
}

export interface PositionedPlazaLandmark extends PlazaTownLandmarkSpec {
  readonly x: number;
  readonly y: number;
}

export interface LiveWalkingPeer {
  readonly peerId: string;
  readonly name: string;
  readonly archetypeId: PlazaAvatarArchetypeId;
  readonly x: number;
  readonly y: number;
  readonly facing: PlazaFacing;
  readonly headline?: string;
  readonly emoteId?: PlazaEmoteId;
  readonly updatedAtMs: number;
}

export const PLAZA_AVATAR_ARCHETYPES: readonly PlazaAvatarArchetypeSpec[] = Object.freeze([
  {
    id: "line-artist",
    copyKey: "avatar.lineArtist",
    propKind: "stylus",
    coatFill: "oklch(0.55 0.16 258)",
    hairFill: "oklch(0.28 0.05 262)",
    accentFill: "var(--color-accent)",
    skinFill: "oklch(0.91 0.04 68)",
  },
  {
    id: "cgi-director",
    copyKey: "avatar.cgiDirector",
    propKind: "visor",
    coatFill: "oklch(0.48 0.13 222)",
    hairFill: "oklch(0.32 0.04 235)",
    accentFill: "var(--color-cool)",
    skinFill: "oklch(0.89 0.04 65)",
  },
  {
    id: "colorist",
    copyKey: "avatar.colorist",
    propKind: "beret",
    coatFill: "oklch(0.64 0.16 342)",
    hairFill: "oklch(0.45 0.09 45)",
    accentFill: "var(--color-warn)",
    skinFill: "oklch(0.92 0.035 72)",
  },
  {
    id: "chief-pd",
    copyKey: "avatar.chiefPd",
    propKind: "espresso",
    coatFill: "oklch(0.38 0.05 255)",
    hairFill: "oklch(0.24 0.03 255)",
    accentFill: "var(--color-good)",
    skinFill: "oklch(0.88 0.04 64)",
  },
  {
    id: "story-writer",
    copyKey: "avatar.storyWriter",
    propKind: "glasses",
    coatFill: "oklch(0.58 0.11 78)",
    hairFill: "oklch(0.35 0.06 52)",
    accentFill: "var(--color-warn)",
    skinFill: "oklch(0.91 0.035 70)",
  },
  {
    id: "action-mocap",
    copyKey: "avatar.actionMocap",
    propKind: "mocap",
    coatFill: "oklch(0.46 0.15 162)",
    hairFill: "oklch(0.26 0.04 210)",
    accentFill: "var(--color-good)",
    skinFill: "oklch(0.87 0.045 62)",
  },
  {
    id: "sound-letterer",
    copyKey: "avatar.soundLetterer",
    propKind: "headphones",
    coatFill: "oklch(0.52 0.17 298)",
    hairFill: "oklch(0.31 0.08 295)",
    accentFill: "var(--color-cool)",
    skinFill: "oklch(0.91 0.04 68)",
  },
  {
    id: "cat-mascot",
    copyKey: "avatar.catMascot",
    propKind: "cat",
    coatFill: "oklch(0.68 0.15 65)",
    hairFill: "oklch(0.52 0.13 55)",
    accentFill: "var(--color-accent)",
    skinFill: "oklch(0.93 0.04 75)",
  },
]);

export const PLAZA_STAGE_THEMES: readonly PlazaStageThemeSpec[] = Object.freeze([
  {
    id: "creator-plaza",
    copyKey: "theme.creatorPlaza",
    assetUrl: "/assets/virtual-studio/imagegen25-v7/places/creator-plaza.webp",
    scrimOpacity: 0.72,
  },
  {
    id: "seoul-editorial",
    copyKey: "theme.seoulEditorial",
    assetUrl: "/assets/virtual-studio/studio-art-v11/themes/seoul-editorial-hq.webp",
    scrimOpacity: 0.74,
  },
  {
    id: "cyber-neon",
    copyKey: "theme.cyberNeon",
    assetUrl: "/assets/virtual-studio/studio-art-v11/themes/cyber-neon-lab.webp",
    scrimOpacity: 0.7,
  },
  {
    id: "hanok-atelier",
    copyKey: "theme.hanokAtelier",
    assetUrl: "/assets/virtual-studio/studio-art-v11/themes/hanok-botanical-atelier.webp",
    scrimOpacity: 0.74,
  },
  {
    id: "romance-conservatory",
    copyKey: "theme.romanceConservatory",
    assetUrl: "/assets/virtual-studio/studio-art-v12/themes/romance-palace-conservatory.webp",
    scrimOpacity: 0.75,
  },
  {
    id: "sunset-rooftop",
    copyKey: "theme.sunsetRooftop",
    assetUrl: "/assets/virtual-studio/studio-art-v13/themes/rooftop-sunset-screening-stage.webp",
    scrimOpacity: 0.72,
  },
]);

export const PLAZA_EMOTE_SPECS: readonly PlazaEmoteSpec[] = Object.freeze([
  { id: "sparkle-focus", copyKey: "emote.sparkleFocus", shortcut: "1", toneVar: "var(--color-accent)" },
  { id: "ink-slash", copyKey: "emote.inkSlash", shortcut: "2", toneVar: "var(--color-cool)" },
  { id: "coffee-cheers", copyKey: "emote.coffeeCheers", shortcut: "3", toneVar: "var(--color-warn)" },
  { id: "heart-synergy", copyKey: "emote.heartSynergy", shortcut: "4", toneVar: "var(--color-accent)" },
  { id: "victory-jump", copyKey: "emote.victoryJump", shortcut: "5", toneVar: "var(--color-good)" },
  { id: "pd-stamp", copyKey: "emote.pdStamp", shortcut: "6", toneVar: "var(--color-good)" },
]);

export const PLAZA_TOWN_LANDMARKS: readonly PlazaTownLandmarkSpec[] = Object.freeze([
  {
    id: "inspiration-fountain",
    labelKey: "landmark.fountain",
    hintKey: "landmark.fountainHint",
    radiusPx: 44,
  },
  {
    id: "campfire-coffee",
    labelKey: "landmark.campfire",
    hintKey: "landmark.campfireHint",
    radiusPx: 40,
  },
  {
    id: "fortune-capsule",
    labelKey: "landmark.capsule",
    hintKey: "landmark.capsuleHint",
    radiusPx: 40,
  },
  {
    id: "interview-conservatory",
    labelKey: "landmark.conservatory",
    hintKey: "landmark.conservatoryHint",
    radiusPx: 42,
  },
]);

export const FORTUNE_COPY_KEYS: readonly PlazaCopyKey[] = Object.freeze([
  "fortune.item1",
  "fortune.item2",
  "fortune.item3",
  "fortune.item4",
]);

export function getArchetypeSpec(id: PlazaAvatarArchetypeId): PlazaAvatarArchetypeSpec {
  return PLAZA_AVATAR_ARCHETYPES.find((item) => item.id === id) ?? PLAZA_AVATAR_ARCHETYPES[0];
}

export function getStageThemeSpec(id: PlazaStageThemeId): PlazaStageThemeSpec {
  return PLAZA_STAGE_THEMES.find((item) => item.id === id) ?? PLAZA_STAGE_THEMES[0];
}

/** 직군 코드에 가장 잘 어울리는 기본 전신 아바타 프리셋을 고른다. */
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

/**
 * 구역 사이 교차로 길목에 4대 상호작용 명소를 배치한다.
 * 좌석·쪽지 영역과 겹치지 않는 도로 교차점만 사용한다.
 */
export function computeLandmarkWorldPositions(world: FloorWorld): readonly PositionedPlazaLandmark[] {
  const gutterXs: number[] = [];
  const gutterYs: number[] = [];
  for (const zone of world.zones) {
    if (zone.rect.x > FLOOR_OUTER) {
      const gx = Math.round(zone.rect.x - FLOOR_GUTTER / 2);
      if (!gutterXs.includes(gx)) gutterXs.push(gx);
    }
    if (zone.rect.y > FLOOR_OUTER) {
      const gy = Math.round(zone.rect.y - FLOOR_GUTTER / 2);
      if (!gutterYs.includes(gy)) gutterYs.push(gy);
    }
  }
  gutterXs.sort((a, b) => a - b);
  gutterYs.sort((a, b) => a - b);

  const cx = world.width / 2;
  const cy = world.height / 2;
  const points: readonly FloorPoint[] =
    world.layout === "landscape"
      ? [
          { x: gutterXs[0] ?? cx - 180, y: gutterYs[0] ?? cy },
          { x: gutterXs[1] ?? cx + 180, y: gutterYs[0] ?? cy },
          { x: cx, y: gutterYs[0] ?? cy },
          { x: gutterXs[1] ?? cx + 180, y: world.height - FLOOR_OUTER - 18 },
        ]
      : [
          { x: gutterXs[0] ?? cx, y: gutterYs[0] ?? cy - 180 },
          { x: gutterXs[0] ?? cx, y: gutterYs[1] ?? cy + 180 },
          { x: cx - 140, y: gutterYs[0] ?? cy - 180 },
          { x: cx + 140, y: gutterYs[1] ?? cy + 180 },
        ];

  return PLAZA_TOWN_LANDMARKS.map((spec, index) => {
    const pt = points[index] ?? { x: cx, y: cy };
    return {
      ...spec,
      x: Math.max(40, Math.min(world.width - 40, Math.round(pt.x))),
      y: Math.max(40, Math.min(world.height - 40, Math.round(pt.y))),
    };
  });
}

export function normalizeSpeakerKey(nameOrId: string): string {
  return nameOrId.trim().toLowerCase();
}
