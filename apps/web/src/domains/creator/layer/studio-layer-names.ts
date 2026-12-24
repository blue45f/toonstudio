/**
 * 레이어 패널 이름표의 영어 짝.
 *
 * 한국어는 저마다의 이름표(`STUDIO_LAYER_KIND_LABELS` 등)에서 온다. 화면에 그릴 때만 여기서 짝을 찾는다.
 */
import {
  STUDIO_LAYER_COLOR_LABELS,
  STUDIO_LAYER_FLAG_LABELS,
  STUDIO_LAYER_KIND_LABELS,
  STUDIO_LAYER_ROLE_LABELS,
  STUDIO_LAYER_SMART_VIEW_DESCRIPTIONS,
  STUDIO_LAYER_SMART_VIEW_LABELS,
} from "./studio-layer-navigator";
import { STUDIO_LAYER_SEMANTIC_KIND_LABELS } from "./studio-layer-palette-visual";

import type { StudioLayerFlag, StudioLayerKind, StudioLayerSmartView } from "./studio-layer-navigator";
import type { StudioLayerPaletteStatus, StudioLayerPaletteStatusKind, StudioLayerSemanticKind } from "./studio-layer-palette-visual";
import type { StudioLayerColor, StudioLayerRole } from "./studio-layer-role-color";

type Bilingual = (ko: string, en: string) => string;

const KINDS_EN: Readonly<Record<StudioLayerKind, string>> = {
  all: "All", image: "Image", text: "Text", bubble: "Balloon", draw: "Line art", frame: "Cut", sticker: "Sticker", effect: "Effect", other: "Other",
};
const SEMANTIC_KINDS_EN: Readonly<Record<StudioLayerSemanticKind, string>> = {
  raster: "Raster", vector: "Vector", text: "Text", bubble: "Balloon", "three-d": "3D", frame: "Cut", asset: "Asset", effect: "Effect", other: "Other",
};
const FLAGS_EN: Readonly<Record<StudioLayerFlag, string>> = {
  reference: "Fill reference", "alpha-locked": "Alpha lock", masked: "Mask", ai: "AI work", clipped: "Clipped below", animated: "Animation",
};
const ROLES_EN: Readonly<Record<StudioLayerRole, string>> = {
  storyboard: "Storyboard", rough: "Sketch", lineart: "Line art", color: "Color", tone: "Tone", lettering: "Lettering", effect: "Effect", reference: "Reference",
};
const COLORS_EN: Readonly<Record<StudioLayerColor, string>> = {
  red: "Red", orange: "Orange", yellow: "Yellow", green: "Green", blue: "Blue", violet: "Purple",
};
const STATUSES_EN: Readonly<Record<StudioLayerPaletteStatusKind, string>> = {
  "local-hidden": "Hidden on this device only",
  hidden: "Hidden",
  locked: "Locked",
  reference: "Fill reference layer",
  mask: "Layer mask",
  "mask-disabled": "Layer mask off",
  clipping: "Clipped to layer below",
  "alpha-locked": "Transparent pixels locked",
  ai: "Contains AI work",
  animated: "Animated layer",
};
const SMART_VIEWS_EN: Readonly<Record<StudioLayerSmartView, { readonly name: string; readonly description: string }>> = {
  all: { name: "All", description: "Shows every layer." },
  editable: { name: "Ready to edit", description: "Shows only layers that are visible and unlocked." },
  attention: { name: "Needs a check", description: "Layers to look over: default names, masks turned off, 0% opacity, or links to missing groups." },
  output: { name: "Final output", description: "Visible layers above 0% opacity that aren't storyboards, sketches, or references." },
  unclassified: { name: "Not sorted yet", description: "Layers with no role or color label yet." },
  advanced: { name: "Blending · motion", description: "Layers with a mask, clipping, fill reference, alpha lock, AI work, animation, or changed opacity." },
};

export const studioLayerKindName = (bt: Bilingual, kind: StudioLayerKind) => bt(STUDIO_LAYER_KIND_LABELS[kind], KINDS_EN[kind]);
export const studioLayerSemanticKindName = (bt: Bilingual, kind: StudioLayerSemanticKind) =>
  bt(STUDIO_LAYER_SEMANTIC_KIND_LABELS[kind], SEMANTIC_KINDS_EN[kind]);
export const studioLayerFlagName = (bt: Bilingual, flag: StudioLayerFlag) => bt(STUDIO_LAYER_FLAG_LABELS[flag], FLAGS_EN[flag]);
export const studioLayerRoleName = (bt: Bilingual, role: StudioLayerRole) => bt(STUDIO_LAYER_ROLE_LABELS[role], ROLES_EN[role]);
export const studioLayerColorName = (bt: Bilingual, color: StudioLayerColor) => bt(STUDIO_LAYER_COLOR_LABELS[color], COLORS_EN[color]);
export const studioLayerStatusName = (bt: Bilingual, { kind, label }: StudioLayerPaletteStatus) => bt(label, STATUSES_EN[kind]);
export const studioLayerSmartViewName = (bt: Bilingual, view: StudioLayerSmartView) => bt(STUDIO_LAYER_SMART_VIEW_LABELS[view], SMART_VIEWS_EN[view].name);
export const studioLayerSmartViewDescription = (bt: Bilingual, view: StudioLayerSmartView) =>
  bt(STUDIO_LAYER_SMART_VIEW_DESCRIPTIONS[view], SMART_VIEWS_EN[view].description);
