/**
 * Character Shaper — shell state model and pure UI helpers.
 *
 * Everything here is renderer-neutral: reducer-style updaters for `CharacterShaperUiState`,
 * roving-focus math for the 2-column card grid, slot hotkeys, availability badges, icon
 * resolution for slot metas, breakpoints, and the keydown layer registry the shell uses to run
 * ahead of the poser runtime's own window listener. No React, no DOM access except through
 * an `EventTarget` handed in by the caller (so the registry is testable under `environment: node`).
 */
import {
  Activity,
  Aperture,
  Baby,
  Brush,
  Circle,
  CircleDot,
  CircleUserRound,
  Crown,
  Drama,
  Ear,
  Eye,
  Footprints,
  Frown,
  Gem,
  Glasses,
  Hand,
  Heart,
  Laugh,
  Layers,
  Layers2,
  Move,
  Paintbrush,
  Palette,
  Pencil,
  PersonStanding,
  RectangleVertical,
  Ruler,
  Scan,
  ScanFace,
  Scissors,
  Shapes,
  Shirt,
  Smile,
  Sparkle,
  Sparkles,
  Spline,
  Star,
  Triangle,
  User,
  UserRound,
  VenetianMask,
  Wand,
  WandSparkles,
} from "lucide-react";

import { STUDIO_3D_TOOL_ICONS } from "../studio-3d-ui/studio-3d-tool-icon-registry";

import { CHARACTER_MULTI_SLOT_KINDS, CHARACTER_SLOT_KINDS } from "./character-shaper-contract";

import type {
  CharacterGenreTag,
  CharacterHandSide,
  CharacterRecipe,
  CharacterSlotAvailability,
  CharacterSlotEntry,
  CharacterSlotKind,
  CharacterSlotMeta,
} from "./character-shaper-contract";
import type { CharacterShaperDrawerMode, CharacterShaperUiState } from "./character-shaper-ui-contract";
import type { LucideIcon } from "lucide-react";

/* -------------------------------------------------------------------------- */
/* Breakpoints                                                                  */
/* -------------------------------------------------------------------------- */

/** 일반 포인터 기준 작업 공간 배치 폭. 터치 기기는 방향과 가용 높이도 함께 고려한다. */
export const CHARACTER_SHAPER_BREAKPOINTS = Object.freeze({ desktop: 1280, tablet: 768 });

export const CHARACTER_SHAPER_DESKTOP_QUERY = `(min-width: ${CHARACTER_SHAPER_BREAKPOINTS.desktop}px)`;
export const CHARACTER_SHAPER_TABLET_QUERY = `(min-width: ${CHARACTER_SHAPER_BREAKPOINTS.tablet}px)`;
/** 짧은 터치 가로 화면에서는 폭과 관계없이 모델 중심 모바일 작업면을 쓴다. */
export const CHARACTER_SHAPER_TOUCH_LANDSCAPE_QUERY = "(pointer: coarse) and (orientation: landscape) and (min-width: 600px) and (max-height: 500px)";

export const CHARACTER_SHAPER_TOUCH_PORTRAIT_QUERY = "(pointer: coarse) and (orientation: portrait) and (max-width: 1023px)";

export type CharacterShaperLayout = "desktop" | "tablet" | "mobile";

export function resolveCharacterShaperLayout(width: number): CharacterShaperLayout {
  if (!Number.isFinite(width)) return "desktop";
  if (width >= CHARACTER_SHAPER_BREAKPOINTS.desktop) return "desktop";
  if (width >= CHARACTER_SHAPER_BREAKPOINTS.tablet) return "tablet";
  return "mobile";
}

/* -------------------------------------------------------------------------- */
/* Shell state                                                                  */
/* -------------------------------------------------------------------------- */

export const DEFAULT_CHARACTER_SHAPER_SLOT: CharacterSlotKind = "face-shape";

export type CharacterShaperSheetState = CharacterShaperUiState["mobileSheet"];

export const CHARACTER_SHAPER_SHEET_STATES: readonly CharacterShaperSheetState[] = ["collapsed", "half", "full"];

const SHEET_LABELS: Readonly<Record<CharacterShaperSheetState, string>> = {
  collapsed: "접힘",
  half: "반쯤 열림",
  full: "전체",
};

export function characterSheetStateLabel(state: CharacterShaperSheetState): string {
  return SHEET_LABELS[state];
}

export function characterSheetStateIndex(state: CharacterShaperSheetState): number {
  const index = CHARACTER_SHAPER_SHEET_STATES.indexOf(state);
  return index < 0 ? 0 : index;
}

export function expandCharacterSheet(state: CharacterShaperSheetState): CharacterShaperSheetState {
  const index = characterSheetStateIndex(state);
  return CHARACTER_SHAPER_SHEET_STATES[Math.min(index + 1, CHARACTER_SHAPER_SHEET_STATES.length - 1)] ?? state;
}

export function collapseCharacterSheet(state: CharacterShaperSheetState): CharacterShaperSheetState {
  const index = characterSheetStateIndex(state);
  return CHARACTER_SHAPER_SHEET_STATES[Math.max(index - 1, 0)] ?? state;
}

/** A handle tap cycles through all three sizes. */
export function cycleCharacterSheet(state: CharacterShaperSheetState): CharacterShaperSheetState {
  const index = characterSheetStateIndex(state);
  return CHARACTER_SHAPER_SHEET_STATES[(index + 1) % CHARACTER_SHAPER_SHEET_STATES.length] ?? state;
}

export function createCharacterShaperUiState(
  overrides: Partial<CharacterShaperUiState> = {},
): CharacterShaperUiState {
  return {
    activeSlot: DEFAULT_CHARACTER_SHAPER_SLOT,
    hoveredEntryId: null,
    query: "",
    tag: null,
    drawer: null,
    paintActive: false,
    inspectorOpen: true,
    advanced: false,
    mobileSheet: "half",
    ...overrides,
  };
}

export type CharacterShaperUiAction =
  | { readonly type: "select-slot"; readonly slot: CharacterSlotKind }
  | { readonly type: "hover-entry"; readonly entryId: string | null }
  | { readonly type: "set-query"; readonly query: string }
  | { readonly type: "set-tag"; readonly tag: string | null }
  | { readonly type: "open-drawer"; readonly mode: Exclude<CharacterShaperDrawerMode, null> }
  | { readonly type: "close-drawer" }
  | { readonly type: "set-paint"; readonly active: boolean }
  | { readonly type: "set-inspector"; readonly open: boolean }
  | { readonly type: "set-advanced"; readonly advanced: boolean }
  | { readonly type: "set-mobile-sheet"; readonly sheet: CharacterShaperSheetState }
  /** Esc: closes the topmost layer (drawer → expanded sheet → paint). Returns the same state when nothing is open. */
  | { readonly type: "escape"; readonly layout: CharacterShaperLayout };

/**
 * Returns the *same* object when an action changes nothing, so callers can detect "no layer was
 * closed" (the dialog then hands Esc to the host close).
 */
export function reduceCharacterShaperUiState(
  state: CharacterShaperUiState,
  action: CharacterShaperUiAction,
): CharacterShaperUiState {
  switch (action.type) {
    case "select-slot":
      if (state.activeSlot === action.slot) return state;
      return {
        ...state,
        activeSlot: action.slot,
        hoveredEntryId: null,
        query: "",
        tag: null,
        mobileSheet: state.mobileSheet === "collapsed" ? "half" : state.mobileSheet,
      };
    case "hover-entry":
      return state.hoveredEntryId === action.entryId ? state : { ...state, hoveredEntryId: action.entryId };
    case "set-query":
      return state.query === action.query ? state : { ...state, query: action.query };
    case "set-tag":
      return state.tag === action.tag ? state : { ...state, tag: action.tag };
    case "open-drawer":
      return state.drawer === action.mode ? state : { ...state, drawer: action.mode };
    case "close-drawer":
      return state.drawer === null ? state : { ...state, drawer: null };
    case "set-paint":
      return state.paintActive === action.active ? state : { ...state, paintActive: action.active };
    case "set-inspector":
      return state.inspectorOpen === action.open ? state : { ...state, inspectorOpen: action.open };
    case "set-advanced":
      return state.advanced === action.advanced ? state : { ...state, advanced: action.advanced };
    case "set-mobile-sheet":
      return state.mobileSheet === action.sheet ? state : { ...state, mobileSheet: action.sheet };
    case "escape":
      if (state.drawer !== null) return { ...state, drawer: null };
      if (action.layout === "mobile" && state.mobileSheet !== "collapsed") {
        return { ...state, mobileSheet: "collapsed" };
      }
      if (state.paintActive) return { ...state, paintActive: false };
      return state;
    default:
      return state;
  }
}

/* -------------------------------------------------------------------------- */
/* Roving focus — 2-column card grid                                           */
/* -------------------------------------------------------------------------- */

export type CharacterGridDirection = "left" | "right" | "up" | "down" | "home" | "end";

export const CHARACTER_SHELF_COLUMNS = 2;

/**
 * Next focus index for arrow/Home/End navigation. Moving down past the last row lands on the last
 * card (never wraps); moving up from the first row stays put. Always returns a valid index.
 */
export function moveCharacterGridIndex(
  index: number,
  count: number,
  direction: CharacterGridDirection,
  columns: number = CHARACTER_SHELF_COLUMNS,
): number {
  if (count <= 0) return 0;
  const cols = Math.max(1, Math.floor(columns));
  const last = count - 1;
  const current = Math.min(Math.max(0, Math.floor(index)), last);
  switch (direction) {
    case "left":
      return Math.max(0, current - 1);
    case "right":
      return Math.min(last, current + 1);
    case "up":
      return current - cols >= 0 ? current - cols : current;
    case "down":
      return current + cols <= last ? current + cols : Math.max(current, last);
    case "home":
      return 0;
    case "end":
      return last;
    default:
      return current;
  }
}

export function characterGridDirectionForKey(key: string): CharacterGridDirection | null {
  switch (key) {
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    case "Home":
      return "home";
    case "End":
      return "end";
    default:
      return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Slot hotkeys — 1–9, 0 → first ten slots (digits only)                       */
/* -------------------------------------------------------------------------- */

export const CHARACTER_SLOT_HOTKEYS: readonly string[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

export function characterSlotHotkeyLabel(index: number): string | null {
  return CHARACTER_SLOT_HOTKEYS[index] ?? null;
}

export function characterSlotForHotkey(
  key: string,
  slots: readonly CharacterSlotKind[] = CHARACTER_SLOT_KINDS,
): CharacterSlotKind | null {
  const index = CHARACTER_SLOT_HOTKEYS.indexOf(key);
  if (index < 0) return null;
  return slots[index] ?? null;
}

/* -------------------------------------------------------------------------- */
/* Availability badge                                                           */
/* -------------------------------------------------------------------------- */

export type CharacterAvailabilityTone = "good" | "warn" | "bad";

export interface CharacterAvailabilityBadge {
  readonly label: string;
  readonly tone: CharacterAvailabilityTone;
  /** Plain-language reason; `null` for fully available entries. */
  readonly detail: string | null;
}

export function describeAvailabilityBadge(availability: CharacterSlotAvailability): CharacterAvailabilityBadge {
  switch (availability.status) {
    case "partial":
      return {
        label: "일부 적용",
        tone: "warn",
        detail: availability.reason ?? "이 모델에서는 일부 값만 적용돼요.",
      };
    case "unavailable":
      return {
        label: "적용 불가",
        tone: "bad",
        detail: availability.reason ?? "이 모델에서는 적용할 수 없어요.",
      };
    default:
      return { label: "적용 가능", tone: "good", detail: null };
  }
}

/* -------------------------------------------------------------------------- */
/* Slot icons                                                                    */
/* -------------------------------------------------------------------------- */

export const CHARACTER_SHAPER_ICON_REGISTRY: Readonly<Record<string, LucideIcon>> = Object.freeze({
  activity: Activity,
  aperture: Aperture,
  baby: Baby,
  brush: Brush,
  circle: Circle,
  circledot: CircleDot,
  circleuserround: CircleUserRound,
  crown: Crown,
  drama: Drama,
  ear: Ear,
  eye: Eye,
  footprints: Footprints,
  frown: Frown,
  gem: Gem,
  glasses: Glasses,
  hand: Hand,
  heart: Heart,
  laugh: Laugh,
  layers: Layers,
  layers2: Layers2,
  move: Move,
  paintbrush: Paintbrush,
  palette: Palette,
  pencil: Pencil,
  personstanding: PersonStanding,
  rectanglevertical: RectangleVertical,
  ruler: Ruler,
  scan: Scan,
  scanface: ScanFace,
  scissors: Scissors,
  shapes: Shapes,
  shirt: Shirt,
  smile: Smile,
  sparkle: Sparkle,
  sparkles: Sparkles,
  spline: Spline,
  star: Star,
  triangle: Triangle,
  user: User,
  userround: UserRound,
  venetianmask: VenetianMask,
  wand: Wand,
  wandsparkles: WandSparkles,
  studio3dfaceshape: STUDIO_3D_TOOL_ICONS["face-shape"],
  studio3deyes: STUDIO_3D_TOOL_ICONS.eyes,
  studio3dirises: STUDIO_3D_TOOL_ICONS.irises,
  studio3dnose: STUDIO_3D_TOOL_ICONS.nose,
  studio3dmouth: STUDIO_3D_TOOL_ICONS.mouth,
  studio3dears: STUDIO_3D_TOOL_ICONS.ears,
  studio3dhair: STUDIO_3D_TOOL_ICONS.hair,
  studio3dbody: STUDIO_3D_TOOL_ICONS.body,
  studio3dtop: STUDIO_3D_TOOL_ICONS.top,
  studio3dbottom: STUDIO_3D_TOOL_ICONS.bottom,
  studio3dshoes: STUDIO_3D_TOOL_ICONS.shoes,
  studio3daccessory: STUDIO_3D_TOOL_ICONS.accessory,
  studio3dexpression: STUDIO_3D_TOOL_ICONS.expression,
  studio3dpose: STUDIO_3D_TOOL_ICONS.pose,
  studio3dhandpose: STUDIO_3D_TOOL_ICONS["hand-pose"],
  studio3dcamera: STUDIO_3D_TOOL_ICONS.camera,
  studio3dscene: STUDIO_3D_TOOL_ICONS.scene,
  studio3dsurfaceink: STUDIO_3D_TOOL_ICONS["surface-ink"],
  studio3dlayers: STUDIO_3D_TOOL_ICONS.layers,
  studio3dexport: STUDIO_3D_TOOL_ICONS.export,
  studio3dorbit: STUDIO_3D_TOOL_ICONS.orbit,
});

const SLOT_FALLBACK_ICON: Readonly<Record<CharacterSlotKind, LucideIcon>> = STUDIO_3D_TOOL_ICONS;

/**
 * 명시한 Lucide/Studio3d 이름을 먼저 찾고, 알 수 없는 이름만 슬롯 기본 벡터로 표시한다.
 * PascalCase·camelCase·kebab-case·snake_case는 같은 이름으로 취급한다.
 */
export function characterShaperSlotIcon(name: string | null | undefined, slot?: CharacterSlotKind): LucideIcon {
  const key = (name ?? "").replace(/[^a-z0-9]/giu, "").toLowerCase();
  const icon = Object.hasOwn(CHARACTER_SHAPER_ICON_REGISTRY, key) ? CHARACTER_SHAPER_ICON_REGISTRY[key] : undefined;
  if (icon) return icon;
  return slot ? SLOT_FALLBACK_ICON[slot] : Shapes;
}

/* -------------------------------------------------------------------------- */
/* Rail groups                                                                   */
/* -------------------------------------------------------------------------- */

export type CharacterSlotGroup = CharacterSlotMeta["group"];

export const CHARACTER_SLOT_GROUP_LABELS: Readonly<Record<CharacterSlotGroup, string>> = {
  identity: "얼굴",
  figure: "몸·옷",
  performance: "표정·포즈",
};

export interface CharacterSlotMetaGroup {
  readonly group: CharacterSlotGroup;
  readonly label: string;
  readonly metas: readonly CharacterSlotMeta[];
}

/** Groups metas in first-appearance order of their `group`, preserving meta order inside a group. */
export function groupCharacterSlotMetas(metas: readonly CharacterSlotMeta[]): readonly CharacterSlotMetaGroup[] {
  const groups: CharacterSlotMetaGroup[] = [];
  const bucket = new Map<CharacterSlotGroup, CharacterSlotMeta[]>();
  for (const meta of metas) {
    let list = bucket.get(meta.group);
    if (!list) {
      list = [];
      bucket.set(meta.group, list);
      groups.push({ group: meta.group, label: CHARACTER_SLOT_GROUP_LABELS[meta.group], metas: list });
    }
    list.push(meta);
  }
  return groups;
}

/* -------------------------------------------------------------------------- */
/* Recipe helpers                                                               */
/* -------------------------------------------------------------------------- */

export function isCharacterMultiSlot(slot: CharacterSlotKind): boolean {
  return (CHARACTER_MULTI_SLOT_KINDS as readonly CharacterSlotKind[]).includes(slot);
}

/** Selected entry ids for a slot as an array (single slots yield zero or one id). */
export function characterSlotSelection(recipe: CharacterRecipe, slot: CharacterSlotKind): readonly string[] {
  const value: readonly string[] | string | null = recipe.slots[slot];
  if (value === null || value === undefined) return [];
  return typeof value === "string" ? [value] : value;
}

export function isCharacterEntrySelected(recipe: CharacterRecipe, entry: CharacterSlotEntry): boolean {
  return characterSlotSelection(recipe, entry.slot).includes(entry.id);
}

export function characterSlotDiffersFromBaseline(
  recipe: CharacterRecipe,
  baseline: CharacterRecipe,
  slot: CharacterSlotKind,
): boolean {
  const current = characterSlotSelection(recipe, slot);
  const base = characterSlotSelection(baseline, slot);
  if (current.length !== base.length) return true;
  const baseSet = new Set(base);
  return current.some((id) => !baseSet.has(id));
}

export const CHARACTER_HAND_SIDE_OPTIONS: readonly { readonly value: CharacterHandSide; readonly label: string }[] = [
  { value: "left", label: "왼손" },
  { value: "right", label: "오른손" },
  { value: "both", label: "양손" },
];

/* -------------------------------------------------------------------------- */
/* Shelf listing / filtering (through binding.catalog)                          */
/* -------------------------------------------------------------------------- */

export const CHARACTER_GENRE_TAG_ORDER: readonly CharacterGenreTag[] = [
  "romance",
  "school",
  "action",
  "fantasy",
  "modern",
  "comedy",
  "noir",
  "medical",
  "daily",
];

export function listShelfEntries(
  entries: readonly CharacterSlotEntry[],
  slot: CharacterSlotKind,
): readonly CharacterSlotEntry[] {
  return entries
    .filter((entry) => entry.slot === slot)
    .slice()
    .sort((left, right) => left.order - right.order || left.label.localeCompare(right.label, "ko"));
}

export function normalizeShelfQuery(query: string): string {
  return query.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

function entryMatchesQuery(
  entry: CharacterSlotEntry,
  query: string,
  tagLabels: Readonly<Partial<Record<CharacterGenreTag, string>>>,
): boolean {
  if (!query) return true;
  const haystack = [
    entry.label,
    entry.labelEn ?? "",
    entry.hint,
    ...entry.keywords,
    ...entry.tags,
    ...entry.tags.map((genre) => tagLabels[genre] ?? ""),
    entry.id.slice(entry.id.indexOf(":") + 1),
  ]
    .join(" ")
    .normalize("NFKC")
    .toLowerCase();
  return query.split(" ").every((term) => haystack.includes(term));
}

/**
 * Case-insensitive AND search over label / hint / keywords / tags (ids and, when given, their
 * Korean labels) plus the id suffix; `tag` narrows to one genre. Mirrors `searchCharacterSlotEntries`
 * but runs over `binding.catalog` so tests can stub the catalog.
 */
export function filterShelfEntries(
  entries: readonly CharacterSlotEntry[],
  query: string,
  tag: string | null,
  tagLabels: Readonly<Partial<Record<CharacterGenreTag, string>>> = {},
): readonly CharacterSlotEntry[] {
  const normalized = normalizeShelfQuery(query);
  return entries.filter(
    (entry) =>
      (tag ? (entry.tags as readonly string[]).includes(tag) : true) && entryMatchesQuery(entry, normalized, tagLabels),
  );
}

/** Genre tags present in the given entries, in canonical order. */
export function collectShelfTags(entries: readonly CharacterSlotEntry[]): readonly CharacterGenreTag[] {
  const present = new Set<CharacterGenreTag>();
  for (const entry of entries) for (const tag of entry.tags) present.add(tag);
  return CHARACTER_GENRE_TAG_ORDER.filter((tag) => present.has(tag));
}

/* -------------------------------------------------------------------------- */
/* Viewport HUD tables                                                          */
/* -------------------------------------------------------------------------- */

/** Subset of `CAMERA_PRESETS` ids shown in the HUD, in display order. */
export const CHARACTER_SHAPER_CAMERA_PRESET_IDS: readonly string[] = ["front", "threeQuarter", "bust", "fullBody", "closeup"];

export interface CharacterShaperLightingTone {
  readonly id: "morning" | "sunset" | "night" | "studio";
  readonly label: string;
}

export const CHARACTER_SHAPER_LIGHTING_TONES: readonly CharacterShaperLightingTone[] = [
  { id: "morning", label: "아침" },
  { id: "sunset", label: "노을" },
  { id: "night", label: "밤" },
  { id: "studio", label: "스튜디오" },
];

export function characterLightingToneLabel(id: string | null | undefined): string {
  return CHARACTER_SHAPER_LIGHTING_TONES.find((tone) => tone.id === id)?.label ?? "아침";
}

export function nextCharacterLightingTone(id: string | null | undefined): CharacterShaperLightingTone["id"] {
  const index = CHARACTER_SHAPER_LIGHTING_TONES.findIndex((tone) => tone.id === id);
  const next = CHARACTER_SHAPER_LIGHTING_TONES[(index + 1) % CHARACTER_SHAPER_LIGHTING_TONES.length];
  return next?.id ?? "morning";
}

/* -------------------------------------------------------------------------- */
/* Typing guard for single-key hotkeys                                          */
/* -------------------------------------------------------------------------- */

export function isCharacterShaperTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const element = target as { tagName?: unknown; isContentEditable?: unknown };
  const tag = typeof element.tagName === "string" ? element.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return element.isContentEditable === true;
}

/* -------------------------------------------------------------------------- */
/* Keydown layers                                                               */
/* -------------------------------------------------------------------------- */

/** Returns `true` when the layer consumed the event; later (older) layers are then skipped. */
export type CharacterShaperKeyLayer = (event: KeyboardEvent) => boolean;

const keyLayers: CharacterShaperKeyLayer[] = [];
const installedTargets = new WeakSet<EventTarget>();

function dispatchCharacterShaperKeyLayers(event: Event): void {
  for (let index = keyLayers.length - 1; index >= 0; index -= 1) {
    const layer = keyLayers[index];
    if (layer && layer(event as KeyboardEvent)) return;
  }
}

/**
 * Registers a keydown layer (newest first). The capture-phase listener is installed on the target
 * the first time and deliberately never removed: the poser runtime installs its own capture
 * listener when the dialog mounts, and same-phase listeners fire in registration order, so
 * re-installing ours later would put it *behind* the runtime's Esc/⌘Z handling. With no layers
 * registered the listener is a no-op.
 */
export function pushCharacterShaperKeyLayer(layer: CharacterShaperKeyLayer, target: EventTarget): () => void {
  if (!installedTargets.has(target)) {
    installedTargets.add(target);
    target.addEventListener("keydown", dispatchCharacterShaperKeyLayers, true);
  }
  keyLayers.push(layer);
  return () => {
    const index = keyLayers.lastIndexOf(layer);
    if (index >= 0) keyLayers.splice(index, 1);
  };
}

/** Test seam: number of active layers. */
export function countCharacterShaperKeyLayers(): number {
  return keyLayers.length;
}

/* -------------------------------------------------------------------------- */
/* SHAPER reverse-engineered UI/UX tokens, 3-style camera, Hangul IME, status */
/* -------------------------------------------------------------------------- */

export type ShaperCameraControlStyle = "unity" | "blender" | "max";
export type ShaperCameraDragAction = "orbit" | "pan" | "zoom" | "none";

export interface ShaperContextKeycapGuideItem {
  readonly keycap: string;
  readonly widthPx: 16 | 24;
  readonly heightPx: 16;
  readonly actionKo: string;
}

/**
 * SHAPER `UIManager` (`0x02000068`), `UIImageView` (`0x02000060`), `UIButtonHelper` (`0x0200005c`),
 * `UILayerToggleHelper` (`0x02000066`), `UITextKeycap` (`0x02000075`) 실측 디자인 토큰.
 */
export const SHAPER_STUDIO_UI_DESIGN_TOKENS = Object.freeze({
  colors: Object.freeze({
    canvasDarkHex: "#121212", // (0.07, 0.07, 0.07, 1.0)
    cardHoverScrimRgba: "rgba(18, 18, 18, 0.5)", // (0.07, 0.07, 0.07, 0.5)
    defaultControlHex: "#333333", // (0.2, 0.2, 0.2, 1.0)
    studioYellowAccentHex: "#ffff00", // (1.0, 1.0, 0.0, 1.0)
    layerToggleMutedHex: "#666666", // (0.4, 0.4, 0.4, 1.0)
    iconActiveHex: "#fafafa", // (0.98, 0.98, 0.98, 1.0)
    iconInactiveHex: "#737373", // (0.45, 0.45, 0.45, 1.0)
    keycapNeutralHex: "#b0b0b0", // (0.69, 0.69, 0.69, 1.0)
  }),
  layout: Object.freeze({
    leftRailWidthPx: 170,
    rightInspectorWidthPx: 330,
    topHeaderHeightPx: 60,
    bottomStatusBarHeightPx: 24,
    presetGridCardSizePx: 100,
    presetGridStridePx: 122,
  }),
});

/**
 * SHAPER `CameraController` (`0x0200002d`) 3종 DCC 카메라 조작 프리셋(`Unity` / `Blender` / `3ds Max`) 매핑.
 */
export function resolveShaperThreeStyleCameraAction(input: {
  readonly style: ShaperCameraControlStyle;
  readonly button: "left" | "middle" | "right";
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
}): ShaperCameraDragAction {
  const alt = input.altKey === true;
  const shift = input.shiftKey === true;
  const ctrl = input.ctrlKey === true;
  if (input.style === "unity") {
    if (alt && input.button === "left") return "orbit";
    if (alt && input.button === "middle") return "pan";
    if (alt && input.button === "right") return "zoom";
    if (input.button === "middle") return "pan";
    if (input.button === "right") return "orbit";
    return "none";
  }
  if (input.style === "blender") {
    if (input.button === "middle" && shift) return "pan";
    if (input.button === "middle" && ctrl) return "zoom";
    if (input.button === "middle") return "orbit";
    return "none";
  }
  // 3ds Max
  if (input.button === "middle" && ctrl && alt) return "zoom";
  if (input.button === "middle" && alt) return "orbit";
  if (input.button === "middle") return "pan";
  return "none";
}

/**
 * SHAPER `ColorPalettePicker0` (`0x06000127..0x06000129`) 2D SV 사각형 핸들 `[4, size - 4]` 클램핑.
 */
export function clampShaperColorPalettePicker2d(input: {
  readonly pointerX: number;
  readonly pointerY: number;
  readonly boxSizePx: number;
}): {
  readonly clampedX: number;
  readonly clampedY: number;
  readonly saturation: number;
  readonly value: number;
} {
  const size = Math.max(16, input.boxSizePx);
  const clampedX = Math.max(4, Math.min(size - 4, input.pointerX));
  const clampedY = Math.max(4, Math.min(size - 4, input.pointerY));
  const span = Math.max(1, size - 8);
  return Object.freeze({
    clampedX,
    clampedY,
    saturation: Number(((clampedX - 4) / span).toFixed(4)),
    value: Number((1 - (clampedY - 4) / span).toFixed(4)),
  });
}

const HANGUL_CHO = ["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"] as const;
const HANGUL_JUNG = ["ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ", "ㅙ", "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ"] as const;
const HANGUL_JONG = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"] as const;

/**
 * SHAPER `UnicodeHandler::GetKoreanString` (`0x060003bf`) 내재화:
 * 유니코드 한글 음절 조합 공식 `0xAC00 + (cho * 21 + jung) * 28 + jong`을 통해 자모를 완성형 음절로 합성한다.
 */
export function composeShaperKoreanJamoInput(
  cho: string,
  jung: string,
  jong: string = "",
): string {
  const choIdx = HANGUL_CHO.indexOf(cho as (typeof HANGUL_CHO)[number]);
  const jungIdx = HANGUL_JUNG.indexOf(jung as (typeof HANGUL_JUNG)[number]);
  const jongIdx = HANGUL_JONG.indexOf(jong as (typeof HANGUL_JONG)[number]);
  if (choIdx < 0 || jungIdx < 0 || jongIdx < 0) return `${cho}${jung}${jong}`;
  return String.fromCharCode(0xac00 + (choIdx * 21 + jungIdx) * 28 + jongIdx);
}

/**
 * SHAPER `UIManager::SetDefaultToolTip` (`0x0600032e`) & `UITextKeycap::SetKeyCap` (`0x06000384`)
 * 하단 24px 컨텍스트 단축키 상태바 가이드 리졸버.
 */
export function resolveShaperContextKeycapStatusGuide(input: {
  readonly tab: string;
  readonly drawingActive?: boolean;
  readonly cameraStyle?: ShaperCameraControlStyle;
}): readonly ShaperContextKeycapGuideItem[] {
  if (input.drawingActive) {
    return Object.freeze([
      { keycap: "LMB", widthPx: 24, heightPx: 16, actionKo: "3D 표면 무게중심 스트로크" },
      { keycap: "Shift", widthPx: 24, heightPx: 16, actionKo: "직선 스텝 보간 (0.033s 예산)" },
      { keycap: "X", widthPx: 16, heightPx: 16, actionKo: "좌우 대칭 미러링" },
    ]);
  }
  if (input.tab === "pose") {
    return Object.freeze([
      { keycap: "Alt", widthPx: 24, heightPx: 16, actionKo: "클릭 시 포즈 좌우 반전" },
      { keycap: "R", widthPx: 16, heightPx: 16, actionKo: "관절 회전 기즈모" },
      { keycap: "F10", widthPx: 24, heightPx: 16, actionKo: "카메라 응시 고정" },
    ]);
  }
  if (input.tab === "groom") {
    return Object.freeze([
      { keycap: "Shift", widthPx: 24, heightPx: 16, actionKo: "휠 스크롤 길이 ±0.2" },
      { keycap: "Alt", widthPx: 24, heightPx: 16, actionKo: "휠 스크롤 굽힘 ±0.05" },
      { keycap: "=", widthPx: 16, heightPx: 16, actionKo: "가닥 폭 +0.01m" },
    ]);
  }
  const styleLabel = input.cameraStyle === "blender" ? "중간 버튼" : input.cameraStyle === "max" ? "Alt+중간" : "우클릭 · Alt+드래그";
  const styleAction = input.cameraStyle === "blender" ? "카메라 회전 (Blender)" : input.cameraStyle === "max" ? "카메라 회전 (3ds Max)" : "카메라 회전 · 휠 이동";
  return Object.freeze([
    { keycap: styleLabel, widthPx: 24, heightPx: 16, actionKo: styleAction },
    { keycap: "Ctrl", widthPx: 24, heightPx: 16, actionKo: "프리셋 재질·컬러 유지 교체" },
    { keycap: "F10", widthPx: 24, heightPx: 16, actionKo: "안구 카메라 응시 고정" },
  ]);
}
