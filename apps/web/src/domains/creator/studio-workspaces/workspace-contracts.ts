import type { StudioDrawingPaletteLayout } from "../brush/studio-drawing-palettes";
import type { StudioInspectorLayout } from "../studio-inspector-layout";
import type { StudioQuickActionsPreferences } from "../studio-quick-actions";
import {
  STUDIO_WORKSPACE_LEFT_PANEL_DEFAULT_WIDTH,
  STUDIO_WORKSPACE_LEFT_PANEL_MAX_WIDTH,
  STUDIO_WORKSPACE_LEFT_PANEL_MIN_WIDTH,
  STUDIO_WORKSPACE_RIGHT_PANEL_DEFAULT_WIDTH,
  STUDIO_WORKSPACE_RIGHT_PANEL_MAX_WIDTH,
  STUDIO_WORKSPACE_RIGHT_PANEL_MIN_WIDTH,
} from "../project/workspace-layout-metrics";

/**
 * Studio workspace persistence intentionally contains UI layout only.
 *
 * Project content, asset payloads, AI requests, provider settings, and credentials do not belong in
 * this model. Normalization rebuilds a field allowlist, so unrelated keys from untrusted storage are
 * discarded before the value can be returned or saved again.
 */

export const STUDIO_WORKSPACE_STATE_VERSION = 4 as const;
/**
 * Compatibility-envelope version for explicitly injected test/rollback adapters.
 * Product code never selects this browser-KV seam; SQLite/OPFS owns V12 workspaces.
 */
export const STUDIO_WORKSPACE_PAYLOAD_VERSION = 4 as const;
export const STUDIO_WORKSPACE_MAX_CUSTOM = 24;
export const STUDIO_WORKSPACE_NAME_MAX_LENGTH = 48;
export const STUDIO_WORKSPACE_RAW_MAX_BYTES = 64 * 1024;
export const STUDIO_WORKSPACE_LEFT_PANEL_WIDTH = Object.freeze({
  minimum: STUDIO_WORKSPACE_LEFT_PANEL_MIN_WIDTH,
  default: STUDIO_WORKSPACE_LEFT_PANEL_DEFAULT_WIDTH,
  maximum: STUDIO_WORKSPACE_LEFT_PANEL_MAX_WIDTH,
});
export const STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH = Object.freeze({
  minimum: STUDIO_WORKSPACE_RIGHT_PANEL_MIN_WIDTH,
  default: STUDIO_WORKSPACE_RIGHT_PANEL_DEFAULT_WIDTH,
  maximum: STUDIO_WORKSPACE_RIGHT_PANEL_MAX_WIDTH,
});

export const STUDIO_LEGACY_LEFT_PANEL_WIDTH_STORAGE_KEY = "studio:leftW";
export const STUDIO_LEGACY_RIGHT_PANEL_WIDTH_STORAGE_KEY = "studio:rightW";

/** The original six presets remain stable for existing shortcuts, help copy, and saved state. */
export const STUDIO_CLASSIC_WORKSPACE_IDS = [
  "storyboard",
  "lineart",
  "coloring",
  "lettering",
  "review",
  "publish",
] as const;

/**
 * Workspaces added for the twelve-profile catalogue.
 *
 * The seven ids above are never renamed or dropped: a saved `activeWorkspaceId` and every custom
 * workspace derived from one of them must keep resolving after this expansion.
 */
export const STUDIO_EXPANDED_WORKSPACE_IDS = [
  "quick-sketch",
  "csp-migration",
  "pen-display",
  "mobile-draw",
  "photo-edit",
  "vector-design",
  "slides-deck",
  "animation",
  "pose-3d",
] as const;

export const STUDIO_DEFAULT_WORKSPACE_IDS = [
  ...STUDIO_CLASSIC_WORKSPACE_IDS,
  "pro-comic",
  ...STUDIO_EXPANDED_WORKSPACE_IDS,
] as const;

/**
 * Input surfaces a workspace may adapt to.
 *
 * `keyboard` is a genuine surface here rather than a pointing device: a keyboard-driven session
 * navigates by shortcut and wants both docks visible, where a pointer-driven one trades dock width
 * for canvas. The list is closed so persisted overrides can be validated against it.
 */
export const STUDIO_WORKSPACE_DEVICE_KINDS = [
  "pen-display",
  "mobile",
  "keyboard",
  "mouse",
  "touch",
] as const;

export const STUDIO_PRO_COMIC_PALETTE_PRIORITY = [
  "tool-properties",
  "layers",
  "pages",
  "materials-quick-access",
] as const;

export type StudioClassicWorkspaceId = (typeof STUDIO_CLASSIC_WORKSPACE_IDS)[number];
export const STUDIO_MOBILE_CONTROL_SIDES = ["left", "right"] as const;

export type StudioExpandedWorkspaceId = (typeof STUDIO_EXPANDED_WORKSPACE_IDS)[number];
export type StudioDefaultWorkspaceId = (typeof STUDIO_DEFAULT_WORKSPACE_IDS)[number];
export type StudioProComicPalettePriority =
  (typeof STUDIO_PRO_COMIC_PALETTE_PRIORITY)[number];
export type StudioMobileControlSide = (typeof STUDIO_MOBILE_CONTROL_SIDES)[number];
export type StudioWorkspaceDeviceKind = (typeof STUDIO_WORKSPACE_DEVICE_KINDS)[number];
export type StudioWorkspaceId = StudioDefaultWorkspaceId | string;
export type StudioWorkspaceMoveDirection = "up" | "down";
export type StudioWorkspaceLaunchSurface =
  | "vector-design"
  | "animation"
  | "pose-3d";

const STUDIO_WORKSPACE_LAUNCH_SURFACES = Object.freeze({
  "vector-design": "vector-design",
  animation: "animation",
  "pose-3d": "pose-3d",
} as const satisfies Partial<Record<StudioDefaultWorkspaceId, StudioWorkspaceLaunchSurface>>);

/**
 * Returns the concrete production surface a built-in workspace must open after its dock layout is
 * applied. Most workspaces need no one-shot surface; custom ids deliberately return null.
 */
export function studioWorkspaceLaunchSurface(
  workspaceId: StudioWorkspaceId,
): StudioWorkspaceLaunchSurface | null {
  return Object.prototype.hasOwnProperty.call(STUDIO_WORKSPACE_LAUNCH_SURFACES, workspaceId)
    ? STUDIO_WORKSPACE_LAUNCH_SURFACES[
        workspaceId as keyof typeof STUDIO_WORKSPACE_LAUNCH_SURFACES
      ]
    : null;
}

/* ------------------------------------------------------------- command bar */

/**
 * Menubar command bar (§15.3 Window ▸ Action Bar — CSP 커맨드 바 parity).
 *
 * Same shape of pure preference model as `studio-quick-actions.ts`: a fixed slot list, a closed
 * command vocabulary, per-slot recovery from untrusted storage. Every command id here maps onto an
 * executor seam the menubar already owns — the bar never grows its own dispatch path.
 */
export const STUDIO_COMMAND_BAR_SLOT_COUNT = 8;

export const STUDIO_COMMAND_BAR_COMMAND_IDS = [
  "undo",
  "redo",
  "save",
  "publish",
  "download",
  "export-open",
  "zoom-fit",
  "assets",
  "bubbles",
  "project",
  "correct-current-stroke",
] as const;

export type StudioCommandBarCommandId = (typeof STUDIO_COMMAND_BAR_COMMAND_IDS)[number];
/** `null` is an intentionally empty slot, preserved so custom arrangements keep their spacing. */
export type StudioCommandBarSlot = StudioCommandBarCommandId | null;

export interface StudioCommandBarPreferences {
  readonly version: 1;
  /** Whether the slot strip renders. The fixed history/customize controls stay regardless. */
  readonly visible: boolean;
  /** Always exactly `STUDIO_COMMAND_BAR_SLOT_COUNT` entries after normalization. */
  readonly slots: readonly StudioCommandBarSlot[];
}

const COMMAND_BAR_COMMAND_ID_SET = new Set<string>(STUDIO_COMMAND_BAR_COMMAND_IDS);

export function freezeCommandBar(
  preferences: StudioCommandBarPreferences,
): StudioCommandBarPreferences {
  return Object.freeze({
    version: 1,
    visible: preferences.visible,
    slots: Object.freeze([...preferences.slots]),
  });
}

export const DEFAULT_STUDIO_COMMAND_BAR: StudioCommandBarPreferences = freezeCommandBar({
  version: 1,
  visible: true,
  slots: ["undo", "redo", "save", "export-open", "zoom-fit", null, null, null],
});

/**
 * Normalizes untrusted command bar preferences. Slots recover field by field — one corrupt slot
 * never discards the rest of a customization — and the list is always rebuilt to exactly
 * `STUDIO_COMMAND_BAR_SLOT_COUNT` entries. Duplicate commands across slots are preserved.
 */
export function normalizeStudioCommandBarPreferences(
  raw: unknown,
  fallback: StudioCommandBarPreferences = DEFAULT_STUDIO_COMMAND_BAR,
): StudioCommandBarPreferences {
  if (!isRecord(raw) || raw.version !== 1) return freezeCommandBar(fallback);
  const rawSlots = Array.isArray(raw.slots) ? raw.slots : null;
  const slots: StudioCommandBarSlot[] = [];
  for (let index = 0; index < STUDIO_COMMAND_BAR_SLOT_COUNT; index += 1) {
    const candidate = rawSlots?.[index];
    if (candidate === null) {
      slots.push(null);
    } else if (
      typeof candidate === "string"
      && COMMAND_BAR_COMMAND_ID_SET.has(candidate)
    ) {
      slots.push(candidate as StudioCommandBarCommandId);
    } else {
      slots.push(fallback.slots[index] ?? null);
    }
  }
  return freezeCommandBar({
    version: 1,
    visible: typeof raw.visible === "boolean" ? raw.visible : fallback.visible,
    slots,
  });
}

/** Returns new preferences with one slot replaced. The input and its slots stay untouched. */
export function updateStudioCommandBarSlot(
  preferences: StudioCommandBarPreferences,
  slotIndex: number,
  command: StudioCommandBarSlot,
): StudioCommandBarPreferences {
  if (
    !Number.isInteger(slotIndex)
    || slotIndex < 0
    || slotIndex >= STUDIO_COMMAND_BAR_SLOT_COUNT
  ) {
    throw new RangeError(`Studio command bar slot index is out of range: ${slotIndex}`);
  }
  if (command !== null && !COMMAND_BAR_COMMAND_ID_SET.has(command)) {
    throw new TypeError(`Unknown Studio command bar command: ${String(command)}`);
  }
  const normalized = normalizeStudioCommandBarPreferences(preferences);
  const slots = [...normalized.slots];
  slots[slotIndex] = command;
  return freezeCommandBar({ version: 1, visible: normalized.visible, slots });
}

/** Returns new preferences with visibility set; identical visibility returns the normalized input. */
export function setStudioCommandBarVisible(
  preferences: StudioCommandBarPreferences,
  visible: boolean,
): StudioCommandBarPreferences {
  const normalized = normalizeStudioCommandBarPreferences(preferences);
  if (normalized.visible === visible) return normalized;
  return freezeCommandBar({ version: 1, visible, slots: [...normalized.slots] });
}

export interface StudioWorkspaceDesktopLayout {
  readonly leftPanelOpen: boolean;
  readonly rightPanelOpen: boolean;
  readonly leftPanelWidth: number;
  readonly rightPanelWidth: number;
}

/**
 * What one input surface may change about a workspace.
 *
 * Deliberately only the dock geometry and the handedness of the on-canvas controls. Inspector
 * sections, palette order and quick actions stay device-independent so a workspace keeps one
 * muscle memory wherever it is opened; a pen display and a laptop differ in how much room the
 * hand needs, not in which tool lives where.
 */
export interface StudioWorkspaceDeviceOverride {
  readonly desktop: StudioWorkspaceDesktopLayout;
  /** `null` inherits `StudioWorkspaceState.mobileControlSide`. */
  readonly controlSide: StudioMobileControlSide | null;
}

export type StudioWorkspaceDeviceOverrides = Readonly<
  Partial<Record<StudioWorkspaceDeviceKind, StudioWorkspaceDeviceOverride>>
>;

export interface StudioWorkspaceLayout {
  readonly inspector: StudioInspectorLayout;
  readonly desktop: StudioWorkspaceDesktopLayout;
  readonly drawingPalettes: StudioDrawingPaletteLayout;
  readonly quickActions: StudioQuickActionsPreferences;
  /**
   * Menubar command bar — app chrome that rides in the live layout. Device-independent like
   * `quickActions`, so it never folds into `deviceOverrides` and the authored-form invariant
   * holds untouched. Optional only because pre-command-bar payloads and layout literals omit it;
   * every normalized layout carries it (see `normalizeWorkspaceLayout`).
   */
  readonly commandBar?: StudioCommandBarPreferences;
  /** Absent devices fall through to `desktop`; an empty map is the documented default. */
  readonly deviceOverrides: StudioWorkspaceDeviceOverrides;
}

/** Runtime signals a caller can observe without importing any workspace state. */
export interface StudioWorkspaceDeviceSignals {
  /** `PointerEvent.pointerType` of the most recent input, when one is known. */
  readonly pointerType?: "pen" | "touch" | "mouse" | "unknown" | null;
  /** `(pointer: coarse)` — a finger-sized primary pointer. */
  readonly coarsePointer?: boolean;
  readonly maxTouchPoints?: number;
  readonly viewportWidth?: number;
  /** True while the session is being driven by keyboard navigation. */
  readonly keyboardDriven?: boolean;
}

export interface StudioDefaultWorkspace {
  readonly id: StudioDefaultWorkspaceId;
  readonly name: string;
  readonly description: string;
  readonly layout: StudioWorkspaceLayout;
}

export interface StudioCustomWorkspace {
  readonly id: string;
  readonly name: string;
  readonly layout: StudioWorkspaceLayout;
}

export interface StudioWorkspaceState {
  readonly version: typeof STUDIO_WORKSPACE_STATE_VERSION;
  readonly activeWorkspaceId: StudioWorkspaceId;
  readonly liveLayout: StudioWorkspaceLayout;
  readonly customWorkspaces: readonly StudioCustomWorkspace[];
  readonly mobileControlSide: StudioMobileControlSide;
  readonly applyQuickActionsOnSwitch: boolean;
}

/**
 * @deprecated Explicitly injected compatibility codec used by tests and emergency rollback only.
 * The product runtime never obtains ambient localStorage through this interface.
 */
export interface StudioWorkspaceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type StudioWorkspaceLoadStorage = Pick<StudioWorkspaceStorage, "getItem"> &
  Partial<Pick<StudioWorkspaceStorage, "setItem" | "removeItem">>;

export interface StudioWorkspaceMigrationInput {
  readonly inspector?: unknown;
  readonly quickActions?: unknown;
  readonly leftPanelOpen?: unknown;
  readonly rightPanelOpen?: unknown;
  readonly leftPanelWidth?: unknown;
  readonly rightPanelWidth?: unknown;
  readonly mobileControlSide?: unknown;
  readonly applyQuickActionsOnSwitch?: unknown;
}

export type StudioWorkspacePersistenceStatus = "persisted" | "session-only";
export type StudioWorkspacePersistenceFailure =
  | "storage-unavailable"
  | "ownership-busy"
  | "read-failed"
  | "write-failed"
  | "verification-failed"
  | "owner-mismatch"
  | "invalid-payload"
  | "payload-too-large";

export interface StudioWorkspaceSaveResult {
  readonly state: StudioWorkspaceState;
  readonly ownerScope: string;
  readonly status: StudioWorkspacePersistenceStatus;
  readonly failure: StudioWorkspacePersistenceFailure | null;
}

export type StudioWorkspaceLoadSource =
  | "current"
  | "legacy-v1"
  | "legacy-v2"
  | "legacy-preferences"
  | "default";

export interface StudioWorkspaceLoadResult {
  readonly state: StudioWorkspaceState;
  readonly ownerScope: string;
  readonly source: StudioWorkspaceLoadSource;
  /** Whether an accepted value already resides under the stable owner key. */
  readonly status: StudioWorkspacePersistenceStatus;
  readonly failure: StudioWorkspacePersistenceFailure | null;
}

/** @deprecated Compatibility adapter guard; product writes use StudioWorkspacePersistenceRuntime. */
export interface StudioWorkspaceSaveOptions {
  readonly sourceOwnerScope?: string;
}

/**
 * Where each requested workspace profile landed. `workspaceId: null` remains part of the audit
 * schema so a future unavailable profile cannot be silently omitted; this build ships all twelve.
 * Specialist profiles also have an explicit one-shot product-surface launch contract above.
 */
export interface StudioWorkspaceCatalogueCoverageEntry {
  readonly requirement: string;
  readonly workspaceId: StudioDefaultWorkspaceId | null;
  readonly absence: string | null;
}

export const LEGACY_V1_STORAGE_PREFIX = "toonstudio-studio-workspaces:v1";
export const WORKSPACE_ENVELOPE_KIND = "toonstudio.studio-workspaces";
export const STORAGE_KEY_MAX_LENGTH = 160;
export const CUSTOM_ID_MAX_LENGTH = 80;
export const CUSTOM_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/u;
export const OWNER_SCOPE_PATTERN = /^(?:guest|owner-[0-9a-f]{16})$/u;

export const DEFAULT_ID_SET = new Set<string>(STUDIO_DEFAULT_WORKSPACE_IDS);
export const MOBILE_CONTROL_SIDE_SET = new Set<string>(STUDIO_MOBILE_CONTROL_SIDES);
export const EMPTY_DEVICE_OVERRIDES: StudioWorkspaceDeviceOverrides = Object.freeze({});
const STATE_OWNER_SCOPES = new WeakMap<object, string>();

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function rawUtf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
    if (bytes > STUDIO_WORKSPACE_RAW_MAX_BYTES) return bytes;
  }
  return bytes;
}

export function decodeBoundedRaw(raw: unknown): unknown {
  if (typeof raw === "string") {
    if (rawUtf8ByteLength(raw) > STUDIO_WORKSPACE_RAW_MAX_BYTES) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  try {
    const encoded = JSON.stringify(raw);
    if (
      typeof encoded !== "string" ||
      rawUtf8ByteLength(encoded) > STUDIO_WORKSPACE_RAW_MAX_BYTES
    ) {
      return null;
    }
  } catch {
    return null;
  }
  return raw;
}

export function ownerHash(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

/** Opaque deterministic namespace used by both the stable key and payload envelope. */
export function studioWorkspaceOwnerScope(userId: string | null | undefined): string {
  const normalizedUserId = userId?.trim() ?? "";
  return normalizedUserId ? `owner-${ownerHash(normalizedUserId)}` : "guest";
}

export function getStateOwnerScope(state: object): string | undefined {
  return STATE_OWNER_SCOPES.get(state);
}

export function setStateOwnerScope(state: object, ownerScope: string): void {
  STATE_OWNER_SCOPES.set(state, ownerScope);
}

/** Owner provenance is intentionally process-local and never serialized outside its envelope. */
export function studioWorkspaceStateOwnerScope(
  state: StudioWorkspaceState,
): string | null {
  return STATE_OWNER_SCOPES.get(state) ?? null;
}
