import {
  DEFAULT_STUDIO_DRAWING_PALETTE_LAYOUT,
  normalizeStudioDrawingPaletteLayout,
} from "../brush/studio-drawing-palettes";
import {
  STUDIO_DOCUMENT_INSPECTOR_SECTIONS,
  STUDIO_IMAGE_INSPECTOR_SECTIONS,
  STUDIO_INSPECTOR_PRIMARY_SECTIONS,
  normalizeStudioInspectorLayout,
  type StudioInspectorLayout,
} from "../studio-inspector-layout";
import {
  QUICK_ACTION_IDS,
  QUICK_ACTION_SLOTS,
  normalizeStudioQuickActionsPreferences,
  type StudioQuickActionId,
  type StudioQuickActionsPreferences,
} from "../studio-quick-actions";
import {
  CUSTOM_ID_MAX_LENGTH,
  CUSTOM_ID_PATTERN,
  DEFAULT_ID_SET,
  DEFAULT_STUDIO_COMMAND_BAR,
  EMPTY_DEVICE_OVERRIDES,
  MOBILE_CONTROL_SIDE_SET,
  STUDIO_WORKSPACE_DEVICE_KINDS,
  STUDIO_WORKSPACE_LEFT_PANEL_WIDTH,
  STUDIO_WORKSPACE_MAX_CUSTOM,
  STUDIO_WORKSPACE_NAME_MAX_LENGTH,
  STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH,
  freezeCommandBar,
  isRecord,
  normalizeStudioCommandBarPreferences,
  type StudioCustomWorkspace,
  type StudioMobileControlSide,
  type StudioWorkspaceDesktopLayout,
  type StudioWorkspaceDeviceKind,
  type StudioWorkspaceDeviceOverride,
  type StudioWorkspaceDeviceOverrides,
  type StudioWorkspaceLayout,
} from "./workspace-contracts";

const PRIMARY_SECTION_SET = new Set<string>(STUDIO_INSPECTOR_PRIMARY_SECTIONS);
const IMAGE_SECTION_SET = new Set<string>(STUDIO_IMAGE_INSPECTOR_SECTIONS);
const DOCUMENT_SECTION_SET = new Set<string>(STUDIO_DOCUMENT_INSPECTOR_SECTIONS);
const QUICK_ACTION_ID_SET = new Set<string>(QUICK_ACTION_IDS);

export function clampPanelWidth(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

export function normalizeDesktopLayout(
  value: unknown,
  fallback: StudioWorkspaceDesktopLayout,
): StudioWorkspaceDesktopLayout {
  if (!isRecord(value)) return Object.freeze({ ...fallback });
  return Object.freeze({
    leftPanelOpen:
      typeof value.leftPanelOpen === "boolean"
        ? value.leftPanelOpen
        : fallback.leftPanelOpen,
    rightPanelOpen:
      typeof value.rightPanelOpen === "boolean"
        ? value.rightPanelOpen
        : fallback.rightPanelOpen,
    leftPanelWidth: clampPanelWidth(
      value.leftPanelWidth,
      fallback.leftPanelWidth,
      STUDIO_WORKSPACE_LEFT_PANEL_WIDTH.minimum,
      STUDIO_WORKSPACE_LEFT_PANEL_WIDTH.maximum,
    ),
    rightPanelWidth: clampPanelWidth(
      value.rightPanelWidth,
      fallback.rightPanelWidth,
      STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.minimum,
      STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.maximum,
    ),
  });
}

export function normalizeDeviceOverrides(
  value: unknown,
  fallbackDesktop: StudioWorkspaceDesktopLayout,
): StudioWorkspaceDeviceOverrides {
  if (!isRecord(value)) return EMPTY_DEVICE_OVERRIDES;
  const overrides: Record<string, StudioWorkspaceDeviceOverride> = {};
  // Iterating the closed device list (not the payload's own keys) keeps an untrusted payload from
  // introducing a device this build does not understand.
  for (const device of STUDIO_WORKSPACE_DEVICE_KINDS) {
    const candidate = value[device];
    if (!isRecord(candidate)) continue;
    const controlSide =
      typeof candidate.controlSide === "string"
      && MOBILE_CONTROL_SIDE_SET.has(candidate.controlSide)
        ? (candidate.controlSide as StudioMobileControlSide)
        : null;
    overrides[device] = Object.freeze({
      desktop: normalizeDesktopLayout(candidate.desktop, fallbackDesktop),
      controlSide,
    });
  }
  return Object.freeze(overrides);
}

export function freezeDeviceOverrides(
  overrides: StudioWorkspaceDeviceOverrides | undefined,
  fallbackDesktop: StudioWorkspaceDesktopLayout,
): StudioWorkspaceDeviceOverrides {
  return overrides ? normalizeDeviceOverrides(overrides, fallbackDesktop) : EMPTY_DEVICE_OVERRIDES;
}

export function freezeInspector(layout: StudioInspectorLayout): StudioInspectorLayout {
  return Object.freeze({ ...layout });
}

export function freezeQuickActions(
  preferences: StudioQuickActionsPreferences,
): StudioQuickActionsPreferences {
  return Object.freeze({
    version: 1,
    slots: Object.freeze({ ...preferences.slots }),
  });
}

export function freezeLayout(layout: StudioWorkspaceLayout): StudioWorkspaceLayout {
  const desktop = normalizeDesktopLayout(layout.desktop, {
    leftPanelOpen: true,
    rightPanelOpen: true,
    leftPanelWidth: STUDIO_WORKSPACE_LEFT_PANEL_WIDTH.default,
    rightPanelWidth: STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.default,
  });
  return Object.freeze({
    inspector: freezeInspector(layout.inspector),
    desktop,
    drawingPalettes: normalizeStudioDrawingPaletteLayout(
      layout.drawingPalettes,
    ),
    quickActions: freezeQuickActions(layout.quickActions),
    commandBar: freezeCommandBar(layout.commandBar ?? DEFAULT_STUDIO_COMMAND_BAR),
    deviceOverrides: freezeDeviceOverrides(layout.deviceOverrides, desktop),
  });
}

export function createQuickActions(
  actions: readonly [
    StudioQuickActionId,
    StudioQuickActionId,
    StudioQuickActionId,
    StudioQuickActionId,
    StudioQuickActionId,
    StudioQuickActionId,
  ],
): StudioQuickActionsPreferences {
  return freezeQuickActions({
    version: 1,
    slots: {
      north: actions[0],
      northEast: actions[1],
      southEast: actions[2],
      south: actions[3],
      southWest: actions[4],
      northWest: actions[5],
    },
  });
}

export type BuiltinDesktop =
  Pick<StudioWorkspaceDesktopLayout, "leftPanelOpen" | "rightPanelOpen">
  & Partial<Pick<StudioWorkspaceDesktopLayout, "leftPanelWidth" | "rightPanelWidth">>;

export function builtinDesktop(desktop: BuiltinDesktop): StudioWorkspaceDesktopLayout {
  return {
    ...desktop,
    leftPanelWidth:
      desktop.leftPanelWidth ?? STUDIO_WORKSPACE_LEFT_PANEL_WIDTH.default,
    rightPanelWidth:
      desktop.rightPanelWidth ?? STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.default,
  };
}

export function createBuiltinLayout(
  inspector: StudioInspectorLayout,
  desktop: BuiltinDesktop,
  actions: Parameters<typeof createQuickActions>[0],
  deviceOverrides: Readonly<Partial<Record<
    StudioWorkspaceDeviceKind,
    Readonly<{ desktop: BuiltinDesktop; controlSide?: StudioMobileControlSide }>
  >>> = {},
  libraryDockOpen = false,
): StudioWorkspaceLayout {
  const overrides: Record<string, StudioWorkspaceDeviceOverride> = {};
  for (const device of STUDIO_WORKSPACE_DEVICE_KINDS) {
    const override = deviceOverrides[device];
    if (!override) continue;
    overrides[device] = Object.freeze({
      desktop: Object.freeze(builtinDesktop(override.desktop)),
      controlSide: override.controlSide ?? null,
    });
  }
  return freezeLayout({
    inspector,
    desktop: builtinDesktop(desktop),
    drawingPalettes: normalizeStudioDrawingPaletteLayout({
      ...DEFAULT_STUDIO_DRAWING_PALETTE_LAYOUT, libraryDockOpen,
    }),
    quickActions: createQuickActions(actions),
    deviceOverrides: Object.freeze(overrides),
  });
}

export function isExactInspectorLayout(value: unknown): value is StudioInspectorLayout {
  if (!isRecord(value)) return false;
  return (
    typeof value.primary === "string" &&
    PRIMARY_SECTION_SET.has(value.primary) &&
    typeof value.image === "string" &&
    IMAGE_SECTION_SET.has(value.image) &&
    typeof value.document === "string" &&
    DOCUMENT_SECTION_SET.has(value.document)
  );
}

export function isExactQuickActions(value: unknown): value is StudioQuickActionsPreferences {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.slots)) return false;
  const slots = value.slots;
  return QUICK_ACTION_SLOTS.every((slot) => {
    const action = slots[slot];
    return typeof action === "string" && QUICK_ACTION_ID_SET.has(action);
  });
}

export function normalizeWorkspaceLayout(
  value: unknown,
  fallback: StudioWorkspaceLayout,
): StudioWorkspaceLayout {
  if (!isRecord(value)) return freezeLayout(fallback);

  const inspector = isExactInspectorLayout(value.inspector)
    ? normalizeStudioInspectorLayout(value.inspector)
    : fallback.inspector;
  const desktop = normalizeDesktopLayout(value.desktop, fallback.desktop);
  const drawingPalettes = normalizeStudioDrawingPaletteLayout(
    value.drawingPalettes,
    fallback.drawingPalettes,
  );
  const quickActions = isExactQuickActions(value.quickActions)
    ? normalizeStudioQuickActionsPreferences(value.quickActions)
    : fallback.quickActions;
  // Payloads older than the command bar carry no `commandBar` key at all; they inherit the
  // fallback (the previous live layout, or a built-in's default) instead of resetting, exactly
  // like the device axis below. A present key recovers slot by slot.
  const commandBar = "commandBar" in value
    ? normalizeStudioCommandBarPreferences(
        value.commandBar,
        fallback.commandBar ?? DEFAULT_STUDIO_COMMAND_BAR,
      )
    : fallback.commandBar ?? DEFAULT_STUDIO_COMMAND_BAR;
  // A v1-v3 payload has no device overrides at all. Inheriting the fallback's keeps a built-in
  // profile's curated adaptations after migration instead of silently flattening them.
  const deviceOverrides = "deviceOverrides" in value
    ? normalizeDeviceOverrides(value.deviceOverrides, desktop)
    : fallback.deviceOverrides;

  return freezeLayout({
    inspector,
    desktop,
    drawingPalettes,
    quickActions,
    commandBar,
    deviceOverrides,
  });
}

export function validCustomId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= CUSTOM_ID_MAX_LENGTH &&
    CUSTOM_ID_PATTERN.test(value) &&
    !DEFAULT_ID_SET.has(value)
  );
}

export function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0x1f || codePoint === 0x7f) return true;
  }
  return false;
}

export function normalizedName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (containsControlCharacter(value)) return null;
  const name = value.trim().replace(/\s+/gu, " ");
  if (
    !name ||
    Array.from(name).length > STUDIO_WORKSPACE_NAME_MAX_LENGTH
  ) {
    return null;
  }
  return name;
}

/** Validates and canonicalizes a user-facing name, throwing before state can be changed. */
export function normalizeStudioWorkspaceName(value: string): string {
  const name = normalizedName(value);
  if (!name) {
    throw new TypeError(
      `Workspace names must contain 1-${STUDIO_WORKSPACE_NAME_MAX_LENGTH} visible characters.`,
    );
  }
  return name;
}

export function normalizeCustomWorkspaces(
  value: unknown,
  layoutFallback: StudioWorkspaceLayout,
): readonly StudioCustomWorkspace[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  const workspaces: StudioCustomWorkspace[] = [];

  for (const candidate of value) {
    if (!isRecord(candidate) || !validCustomId(candidate.id)) continue;
    const name = normalizedName(candidate.name);
    if (!name || ids.has(candidate.id) || !isRecord(candidate.layout)) continue;
    ids.add(candidate.id);
    workspaces.push(
      Object.freeze({
        id: candidate.id,
        name,
        layout: normalizeWorkspaceLayout(candidate.layout, layoutFallback),
      }),
    );
    if (workspaces.length >= STUDIO_WORKSPACE_MAX_CUSTOM) break;
  }
  return Object.freeze(workspaces);
}

export function sameDesktopLayout(
  left: StudioWorkspaceDesktopLayout,
  right: StudioWorkspaceDesktopLayout,
): boolean {
  return left.leftPanelOpen === right.leftPanelOpen
    && left.rightPanelOpen === right.rightPanelOpen
    && left.leftPanelWidth === right.leftPanelWidth
    && left.rightPanelWidth === right.rightPanelWidth;
}

export function sameDeviceOverrides(
  left: StudioWorkspaceDeviceOverrides,
  right: StudioWorkspaceDeviceOverrides,
): boolean {
  return STUDIO_WORKSPACE_DEVICE_KINDS.every((device) => {
    const first = left[device];
    const second = right[device];
    if (!first || !second) return !first && !second;
    return first.controlSide === second.controlSide
      && sameDesktopLayout(first.desktop, second.desktop);
  });
}
