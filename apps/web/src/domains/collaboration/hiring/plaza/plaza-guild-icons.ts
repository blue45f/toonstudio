/**
 * 분야(바닥 칸) → 선 아이콘·바닥 무늬·칸 순서. 간판·토큰·직군 고르개가 같은 아이콘을 쓴다.
 */

import { Box, Briefcase, Clapperboard, Palette, PenTool, Type, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { getDetailedWebtoonRole } from "../mmorpg-plaza-matching";

import type { ExtendedWebtoonRoleCode, PlazaZoneId } from "./plaza-types";

/**
 * 칸 순서. 가로형 3×2(왼→오, 위→아래), 세로형 2×3도 같은 배열을 두 열로 접는다.
 * 키보드 1–6, 직군 고르개 3×2도 이 순서.
 */
export const PLAZA_ZONE_ORDER: readonly PlazaZoneId[] = Object.freeze([
  "story-directing",
  "character-art",
  "coloring-vfx",
  "bg3d-rigging",
  "lettering-global",
  "production-ip",
]);

export const PLAZA_GUILD_ICONS: Readonly<Record<PlazaZoneId, LucideIcon>> = Object.freeze({
  "story-directing": Clapperboard,
  "character-art": PenTool,
  "coloring-vfx": Palette,
  "bg3d-rigging": Box,
  "lettering-global": Type,
  "production-ip": Briefcase,
});

/** 직군을 모를 때(내 상태를 아직 올리지 않은 '나'). */
export const PLAZA_UNKNOWN_ROLE_ICON: LucideIcon = User;

export type PlazaZonePattern = "storyboard-grid" | "hatching" | "screentone" | "isometric" | "ruled" | "desk";

export const PLAZA_ZONE_PATTERN: Readonly<Record<PlazaZoneId, PlazaZonePattern>> = Object.freeze({
  "story-directing": "storyboard-grid",
  "character-art": "hatching",
  "coloring-vfx": "screentone",
  "bg3d-rigging": "isometric",
  "lettering-global": "ruled",
  "production-ip": "desk",
});

export const PLAZA_ZONE_PIGMENT: Readonly<Record<PlazaZoneId, string>> = Object.freeze({
  "story-directing": "var(--color-pigment-character)",
  "character-art": "var(--color-pigment-draw)",
  "coloring-vfx": "var(--color-accent)",
  "bg3d-rigging": "var(--color-pigment-3d)",
  "lettering-global": "var(--color-pigment-collab)",
  "production-ip": "var(--color-pigment-market)",
});

export function zoneOfRole(code: ExtendedWebtoonRoleCode): PlazaZoneId {
  return getDetailedWebtoonRole(code).guild;
}

export function iconForRole(code: ExtendedWebtoonRoleCode | null): LucideIcon {
  return code ? PLAZA_GUILD_ICONS[zoneOfRole(code)] : PLAZA_UNKNOWN_ROLE_ICON;
}

const ZONE_ALIAS: Readonly<Record<string, PlazaZoneId>> = Object.freeze({
  story: "story-directing",
  ink: "character-art",
  color: "coloring-vfx",
  bg3d: "bg3d-rigging",
  lettering: "lettering-global",
  release: "production-ip",
});

/** 주소의 `zone` 값(별칭 또는 분야 id) → 분야. 모르는 값은 null. */
export function resolvePlazaZoneParam(value: string | null | undefined): PlazaZoneId | null {
  if (!value) return null;
  const key = value.trim();
  if ((PLAZA_ZONE_ORDER as readonly string[]).includes(key)) return key as PlazaZoneId;
  return Object.prototype.hasOwnProperty.call(ZONE_ALIAS, key) ? ZONE_ALIAS[key] : null;
}
