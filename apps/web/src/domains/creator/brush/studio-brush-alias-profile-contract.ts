/**
 * Contract types, identity pressure curve, watercolor dab scaling, and pencil
 * soft-edge shell expansion helpers for named brush alias profiles.
 */

import type { StudioEraserPressureId } from "./studio-eraser-render-profiles";

export const STUDIO_BRUSH_ALIAS_PROFILE_VERSION = "brush-alias-profile-v1" as const;

export type StudioBrushAliasProfileVersion =
  typeof STUDIO_BRUSH_ALIAS_PROFILE_VERSION;

export type StudioBrushAliasId =
  | "pen"
  | "fineliner"
  | "ballpoint"
  | "gel-pen"
  | "glass-pen"
  | "ruling-pen"
  | "technical-pen"
  | "marker"
  | "felt-tip"
  | "marker-bold"
  | "alcohol-marker"
  | "gpen"
  | "school-pen"
  | "maru-pen"
  | "mapping-pen"
  | "kaburapen"
  | "liner"
  | "calligraphy"
  | "fountain-pen"
  | "parallel-pen"
  | "brush-pen"
  | StudioEraserPressureId
  | "highlighter"
  | "chisel-highlighter"
  | "pastel-highlighter"
  | "glitter"
  | "sparkle-star"
  | "brush"
  | "flat-brush"
  | "watercolor"
  | "ink-wash"
  | "inkwash-pen"
  | "inkwash-water-brush"
  | "inkwash-bleed-wash"
  | "inkwash-white-ink"
  | "gouache"
  | "oil"
  | "acrylic"
  | "airbrush"
  | "splatter"
  | "pencil"
  | "pencil-2b"
  | "pencil-6b"
  | "soft-pencil"
  | "pencil--side-shade"
  | "colored-pencil"
  | "pastel"
  | "oil-pastel"
  | "screentone"
  | "crosshatch";

export type StudioBrushAliasFamily =
  | "causal-ink"
  | "gpen"
  | "calligraphy"
  | "highlighter"
  | "glitter"
  | "brush"
  | "watercolor"
  | "oil"
  | "airbrush"
  | "pencil"
  | "dry-media"
  | "pastel"
  | "ink-particle"
  | "screentone";

export interface StudioBrushAliasPressureCurve {
  /** Output at a zero-pressure sample. */
  readonly minimum: number;
  /** Output at a full-pressure sample. */
  readonly maximum: number;
  /** Values above one feel firmer; below one respond earlier. */
  readonly exponent: number;
}

export interface StudioBrushAliasWatercolorMaterial {
  /** Dab station distance as a ratio of the already-scaled base width. */
  readonly spacingRatio: number;
  readonly coreRadiusScale: number;
  readonly coreOpacityScale: number;
  readonly diffuseRadiusScale: number;
  readonly diffuseOpacityScale: number;
}

export type StudioBrushAliasPencilPassRole = "soft-edge" | "core";

export interface StudioBrushAliasPencilPass {
  readonly role: StudioBrushAliasPencilPassRole;
  /** Multiplied after the profile-level diameter scale. */
  readonly widthScale: number;
  /** Multiplied by the element's user-selected opacity. */
  readonly opacityScale: number;
  /** Maximum deterministic x/y displacement in document pixels. */
  readonly jitterRadius: number;
}

export interface StudioBrushAliasProfile {
  readonly version: StudioBrushAliasProfileVersion;
  readonly id: StudioBrushAliasId;
  readonly family: StudioBrushAliasFamily;
  /** Multiplied by the size shown in the toolbar before pressure is applied. */
  readonly diameterScale: number;
  readonly pressure: StudioBrushAliasPressureCurve;
  readonly watercolor?: StudioBrushAliasWatercolorMaterial;
  readonly pencilPasses?: readonly StudioBrushAliasPencilPass[];
}

export interface StudioBrushAliasWatercolorPlanSettings {
  readonly baseWidth: number;
  readonly spacing: number;
}

export interface StudioBrushAliasWatercolorDab {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly opacity: number;
  readonly role: "core" | "diffuse";
}

export interface StudioBrushAliasWatercolorMaterialStage {
  readonly material: StudioBrushAliasWatercolorMaterial | null;
  readonly wetEdgeBloomProgramId: string | null;
  readonly livingInkBakeProgramId: string | null;
}

export const IDENTITY_ALIAS_PRESSURE = {
  minimum: 0,
  maximum: 1,
  exponent: 1,
} as const satisfies StudioBrushAliasPressureCurve;

export function clampAliasValue(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function finiteAliasOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * 재질 스케일 한 dab 분 — 배치 map 본문과 같은 함수라서 배치/증분 결과가 바이트 동일하다.
 * 중심 좌표는 절대 움직이지 않는다(재질은 반지름/안료만 다르게 한다).
 */
export function scaleStudioBrushAliasWatercolorMaterialDab(
  material: StudioBrushAliasWatercolorMaterial,
  dab: StudioBrushAliasWatercolorDab,
): StudioBrushAliasWatercolorDab {
  const core = dab.role === "core";
  return {
    ...dab,
    radius: Math.max(
      0.05,
      finiteAliasOr(dab.radius, 0.05)
        * (core ? material.coreRadiusScale : material.diffuseRadiusScale)
    ),
    opacity: clampAliasValue(
      finiteAliasOr(dab.opacity, 0)
        * (core ? material.coreOpacityScale : material.diffuseOpacityScale),
      0,
      1
    ),
  };
}

const PENCIL_SOFT_EDGE_SHELLS = 8;

/**
 * 연필의 `soft-edge` 패스를 여러 겹의 껍질로 펼쳐 가장자리 기울기를 만든다.
 * 안쪽 끝에서 원래 선언한 불투명도에 도달하도록 delta = 1 - (1 - A)^(1/K) 를 사용한다.
 */
export function expandStudioBrushAliasPencilSoftEdge(
  pass: StudioBrushAliasPencilPass,
  innerWidthScale: number,
): readonly StudioBrushAliasPencilPass[] {
  if (pass.role !== "soft-edge" || PENCIL_SOFT_EDGE_SHELLS < 2) return [pass];
  const delta = 1 - (1 - clampAliasValue(pass.opacityScale, 0, 1)) ** (1 / PENCIL_SOFT_EDGE_SHELLS);
  if (!(delta > 0)) return [pass];
  const shells: StudioBrushAliasPencilPass[] = [];
  for (let index = 0; index < PENCIL_SOFT_EDGE_SHELLS; index += 1) {
    const t = index / (PENCIL_SOFT_EDGE_SHELLS - 1);
    shells.push(Object.freeze({
      role: pass.role,
      widthScale: pass.widthScale + (innerWidthScale - pass.widthScale) * t,
      opacityScale: delta,
      jitterRadius: pass.jitterRadius,
    }));
  }
  return Object.freeze(shells);
}
