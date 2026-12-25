import {
  isStudioSpaceThemeKey,
  resolveCuratedStudioSpaceTheme,
  studioSpaceTheme,
  type StudioCuratedSpaceThemeKey,
  type StudioSpaceThemeKey,
} from "../studio-virtual-space-theme";
import type { Office2dFloorKind } from "./office2d-scene";

/**
 * 기본 2D 스튜디오의 공간 테마 색 입히기.
 * 예전에는 테마를 바꿔도 방 안쪽 24% 투명 벽화만 바뀌어 13개 테마가 거의 같은 화면으로 보였다.
 * 테마가 이미 정의한 구역 톤별 바닥색(floors)을 바닥 텍스처 위에 적당한 세기로 입혀 질감은 살리고 분위기만 바꾼다.
 * 기본 테마(모던 오피스)는 지금의 기본 모습이라 입히지 않는다.
 */
export const OFFICE2D_THEME_FLOOR_ALPHA = 0.46;

/** 2D 바닥 재질 → 테마의 구역 톤. 재질의 성격(나무·카펫·석재 등)이 맞는 톤을 고른다. */
const FLOOR_TONE = {
  oak: "oak",
  walnut: "wood",
  herringbone: "wood",
  "carpet-sage": "lavender",
  "carpet-navy": "carpet",
  terrazzo: "marble",
  concrete: "stone",
  "tile-cream": "mosaic",
  cork: "cafe",
  generic: "stone",
} as const satisfies Readonly<Record<Office2dFloorKind, keyof ReturnType<typeof studioSpaceTheme>["floors"]>>;

const hex = (value: number): string => `#${value.toString(16).padStart(6, "0")}`;

/** 벽 기본색에 테마 벽색을 섞는 비율. */
export const OFFICE2D_THEME_WALL_MIX = 0.62;

function parseHex(color: string): readonly [number, number, number] | null {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/iu.exec(color);
  if (short) return [short[1], short[2], short[3]].map((digit) => Number.parseInt(`${digit}${digit}`, 16)) as unknown as readonly [number, number, number];
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/iu.exec(color);
  return long ? [Number.parseInt(long[1] ?? "0", 16), Number.parseInt(long[2] ?? "0", 16), Number.parseInt(long[3] ?? "0", 16)] : null;
}

/** 방의 기본 벽색을 공간 테마 벽색 쪽으로 섞은 색. 기본·알 수 없는 테마이거나 색을 읽지 못하면 원래 색을 그대로 돌려준다. */
export function office2dThemeWallTone(theme: StudioSpaceThemeKey | null | undefined, baseTone: string): string {
  if (!theme || theme === "modern-office" || !isStudioSpaceThemeKey(theme)) return baseTone;
  const base = parseHex(baseTone);
  const target = parseHex(hex(studioSpaceTheme(theme).wallTints.marble));
  if (!base || !target) return baseTone;
  const mixed = base.map((channel, index) => Math.round(channel + ((target[index] ?? channel) - channel) * OFFICE2D_THEME_WALL_MIX));
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** 공간 테마가 이 재질 바닥에 입힐 색. 기본·알 수 없는 테마면 null(입히지 않는다). */
export function office2dThemeFloorColor(theme: StudioSpaceThemeKey | null | undefined, floor: Office2dFloorKind): string | null {
  if (!theme || theme === "modern-office" || !isStudioSpaceThemeKey(theme)) return null;
  return hex(studioSpaceTheme(theme).floors[FLOOR_TONE[floor]].base);
}

/** 공간 테마가 이 재질 바닥의 결·줄눈·점묘에 쓸 보조색. */
export function office2dThemeFloorAccentColor(theme: StudioSpaceThemeKey | null | undefined, floor: Office2dFloorKind): string | null {
  if (!theme || theme === "modern-office" || !isStudioSpaceThemeKey(theme)) return null;
  return hex(studioSpaceTheme(theme).floors[FLOOR_TONE[floor]].accent);
}

function mixHex(baseColor: string, targetColor: string, ratio: number): string {
  const base = parseHex(baseColor);
  const target = parseHex(targetColor);
  if (!base || !target) return baseColor;
  const clamped = Math.max(0, Math.min(1, ratio));
  const mixed = base.map((channel, index) => Math.round(channel + ((target[index] ?? channel) - channel) * clamped));
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export interface Office2dWallCapPalette {
  readonly cap: string;
  readonly capLight: string;
}

const DEFAULT_WALL_CAP_PALETTE: Office2dWallCapPalette = Object.freeze({
  cap: "#5f4c3d",
  capLight: "#7a6352",
});

/** 동·서·남 낮은 벽과 북쪽 벽 상단 몰딩 캡 색상을 공간 테마 벽 톤과 조화시킨다. */
export function office2dThemeLowWallPalette(theme: StudioSpaceThemeKey | null | undefined): Office2dWallCapPalette {
  if (!theme || theme === "modern-office" || !isStudioSpaceThemeKey(theme)) return DEFAULT_WALL_CAP_PALETTE;
  const spec = studioSpaceTheme(theme);
  const woodTone = hex(spec.wallTints.wood);
  const oakTone = hex(spec.wallTints.oak);
  return Object.freeze({
    cap: mixHex(DEFAULT_WALL_CAP_PALETTE.cap, woodTone, 0.72),
    capLight: mixHex(DEFAULT_WALL_CAP_PALETTE.capLight, oakTone, 0.68),
  });
}

/** 방 존 매트·창문 채광·액자 테두리의 악센트 색을 선택된 공간 테마와 맞춘다. */
export function office2dThemeRoomAccent(theme: StudioSpaceThemeKey | null | undefined, baseAccent: string): string {
  if (!theme || theme === "modern-office" || !isStudioSpaceThemeKey(theme)) return baseAccent;
  return mixHex(baseAccent, hex(studioSpaceTheme(theme).decorAccent), 0.58);
}

export interface Office2dThemeLightingProfile {
  readonly nightTintRgb: string;
  readonly minNightFactor: number;
  readonly windowRgb: string;
  readonly lampBoost: number;
}

const DEFAULT_LIGHTING_PROFILE: Office2dThemeLightingProfile = Object.freeze({
  nightTintRgb: "22, 28, 64",
  minNightFactor: 0,
  windowRgb: "255, 244, 214",
  lampBoost: 1,
});

const DARK_STUDIO_THEMES = new Set<StudioSpaceThemeKey>([
  "celestial-observatory",
  "orbital-observatory",
  "cinema-screening",
  "neon-night",
]);

/** 테마 성격에 맞는 창문 채광색·스탠드 광량·심야 조도 프로필을 돌려준다(화면 흐림 없음). */
export function office2dThemeLightingProfile(theme: StudioSpaceThemeKey | null | undefined): Office2dThemeLightingProfile {
  if (!theme || theme === "modern-office" || !isStudioSpaceThemeKey(theme)) return DEFAULT_LIGHTING_PROFILE;
  if (DARK_STUDIO_THEMES.has(theme)) {
    return Object.freeze({
      nightTintRgb: theme === "cinema-screening" ? "26, 20, 34" : "18, 26, 56",
      minNightFactor: 0.34,
      windowRgb: theme === "cinema-screening" ? "255, 218, 178" : "212, 224, 255",
      lampBoost: 1.38,
    });
  }
  if (theme === "garden-terrace" || theme === "forest-atelier" || theme === "sakura-campus") {
    return Object.freeze({
      nightTintRgb: "20, 38, 34",
      minNightFactor: 0,
      windowRgb: "242, 250, 228",
      lampBoost: 1.05,
    });
  }
  if (theme === "cozy-wood" || theme === "library" || theme === "sunset-harbor") {
    return Object.freeze({
      nightTintRgb: "36, 24, 20",
      minNightFactor: 0.08,
      windowRgb: "255, 232, 190",
      lampBoost: 1.22,
    });
  }
  return Object.freeze({
    nightTintRgb: "24, 30, 52",
    minNightFactor: 0,
    windowRgb: "252, 248, 236",
    lampBoost: 1.08,
  });
}

export interface Office2dRunnerPalette {
  readonly fill: string;
  readonly border: string;
  readonly doormatOuter: string;
  readonly doormatInner: string;
}

const THEME_RUNNER_PALETTES: Readonly<Record<StudioCuratedSpaceThemeKey, Office2dRunnerPalette>> = Object.freeze({
  "modern-office": Object.freeze({
    fill: "rgba(182, 148, 104, 0.14)",
    border: "rgba(166, 130, 86, 0.34)",
    doormatOuter: "#3b2f26",
    doormatInner: "#4e3e33",
  }),
  "webtoon-atelier": Object.freeze({
    fill: "rgba(110, 128, 162, 0.14)",
    border: "rgba(91, 110, 152, 0.34)",
    doormatOuter: "#263042",
    doormatInner: "#344159",
  }),
  "cozy-wood": Object.freeze({
    fill: "rgba(154, 107, 66, 0.18)",
    border: "rgba(185, 138, 46, 0.40)",
    doormatOuter: "#422c1d",
    doormatInner: "#5b3d28",
  }),
  "garden-terrace": Object.freeze({
    fill: "rgba(116, 154, 112, 0.16)",
    border: "rgba(86, 132, 92, 0.38)",
    doormatOuter: "#2f4236",
    doormatInner: "#3f5748",
  }),
  "celestial-observatory": Object.freeze({
    fill: "rgba(94, 118, 178, 0.18)",
    border: "rgba(216, 180, 92, 0.42)",
    doormatOuter: "#1d2542",
    doormatInner: "#2a355c",
  }),
});

/** 복도 러너 카펫과 문턱 도어매트 색상을 선택된 공간 테마에 맞춰 돌려준다. */
export function office2dThemeRunnerPalette(theme: StudioSpaceThemeKey | null | undefined): Office2dRunnerPalette {
  return THEME_RUNNER_PALETTES[resolveCuratedStudioSpaceTheme(theme)];
}

export interface Office2dSignPalette {
  readonly bg: string;
  readonly border: string;
  readonly text: string;
}

const THEME_SIGN_PALETTES: Readonly<Record<StudioCuratedSpaceThemeKey, Office2dSignPalette>> = Object.freeze({
  "modern-office": Object.freeze({
    bg: "#3b2f27",
    border: "#d9b98c",
    text: "#f8ecd6",
  }),
  "webtoon-atelier": Object.freeze({
    bg: "#252f42",
    border: "#c8d4e8",
    text: "#f7f4ec",
  }),
  "cozy-wood": Object.freeze({
    bg: "#4a3120",
    border: "#d8aa64",
    text: "#fdf1dc",
  }),
  "garden-terrace": Object.freeze({
    bg: "#263c30",
    border: "#9ac29d",
    text: "#eef7ee",
  }),
  "celestial-observatory": Object.freeze({
    bg: "#1b2442",
    border: "#e0bd66",
    text: "#eef3ff",
  }),
});

/** 북쪽 벽 방 명판의 바탕·테두리·글자 색을 선택된 공간 테마에 맞춰 돌려준다. */
export function office2dThemeSignPalette(theme: StudioSpaceThemeKey | null | undefined): Office2dSignPalette {
  return THEME_SIGN_PALETTES[resolveCuratedStudioSpaceTheme(theme)];
}
