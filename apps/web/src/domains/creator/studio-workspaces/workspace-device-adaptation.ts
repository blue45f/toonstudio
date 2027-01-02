import { QUICK_ACTION_SLOTS } from "../studio-quick-actions";
import {
  MOBILE_CONTROL_SIDE_SET,
  STUDIO_WORKSPACE_DEVICE_KINDS,
  type StudioMobileControlSide,
  type StudioWorkspaceDesktopLayout,
  type StudioWorkspaceDeviceKind,
  type StudioWorkspaceDeviceOverride,
  type StudioWorkspaceDeviceSignals,
  type StudioWorkspaceLayout,
  type StudioWorkspaceState,
} from "./workspace-contracts";
import {
  freezeLayout,
  normalizeDesktopLayout,
  normalizeWorkspaceLayout,
  sameDesktopLayout,
  sameDeviceOverrides,
} from "./workspace-layout-normalization";
import { defaultWorkspace } from "./default-workspace-catalog";
import {
  normalizeStudioWorkspaceState,
  resolveStudioWorkspace,
} from "./workspace-state-normalization";

/**
 * Resolve the dock geometry a workspace should present on one input surface.
 *
 * Returns the layout unchanged when the device has no override, so a caller can always render the
 * result without asking whether an override existed. Passing no device is the desktop default.
 */
export function resolveStudioWorkspaceDeviceLayout(
  layout: StudioWorkspaceLayout,
  device?: StudioWorkspaceDeviceKind | null,
): StudioWorkspaceLayout {
  const normalized = normalizeWorkspaceLayout(layout, defaultWorkspace("storyboard").layout);
  const override = device ? normalized.deviceOverrides[device] : undefined;
  if (!override || sameDesktopLayout(override.desktop, normalized.desktop)) return normalized;
  return freezeLayout({ ...normalized, desktop: override.desktop });
}

/**
 * Which side the on-canvas command surfaces belong on for one input surface.
 *
 * `StudioWorkspaceState.mobileControlSide` stays the owner-wide preference; a device override only
 * wins where a workspace deliberately set one (a left-handed pen-display grip, for instance).
 */
export function resolveStudioWorkspaceControlSide(
  state: StudioWorkspaceState,
  layout: StudioWorkspaceLayout,
  device?: StudioWorkspaceDeviceKind | null,
): StudioMobileControlSide {
  const normalized = normalizeWorkspaceLayout(layout, defaultWorkspace("storyboard").layout);
  const override = device ? normalized.deviceOverrides[device] : undefined;
  return override?.controlSide
    ?? (MOBILE_CONTROL_SIDE_SET.has(state.mobileControlSide) ? state.mobileControlSide : "right");
}

/**
 * Fold a layout as it was presented on one device back into the layout an artist authored.
 *
 * "Save this arrangement" means the arrangement on screen — but on a device that overrides the docks
 * the screen is showing the override, not the authored geometry. Writing what is on screen straight
 * back is what permanently overwrites a workspace with whatever device it was last opened on: save
 * once from a pen display and the desktop docks the artist authored are gone for good. The presented
 * dock geometry lands in that device's override slot instead, leaving the authored `desktop`
 * untouched, while everything deliberately device-independent — inspector, palettes, quick actions —
 * saves exactly as presented.
 *
 * Returns the presented layout unchanged when there was nothing to undo — no device, or a device
 * this profile does not override — because then the screen was already showing authored geometry.
 */
export function captureStudioWorkspaceDeviceLayout(
  authored: StudioWorkspaceLayout,
  presented: StudioWorkspaceLayout,
  device?: StudioWorkspaceDeviceKind | null,
): StudioWorkspaceLayout {
  const base = normalizeWorkspaceLayout(authored, defaultWorkspace("storyboard").layout);
  const shown = normalizeWorkspaceLayout(presented, base);
  // A device the profile does not override showed the authored geometry unchanged, so what came
  // back is authored geometry too — editing docks on a plain desktop must still move the profile,
  // not quietly mint an override for a surface nobody adapted.
  if (!device || !base.deviceOverrides[device]) return shown;
  const overrides: Record<string, StudioWorkspaceDeviceOverride> = {};
  for (const kind of STUDIO_WORKSPACE_DEVICE_KINDS) {
    // The presented layout carries the authored overrides through `resolveStudioWorkspaceDeviceLayout`,
    // but preferring it keeps an override the artist edited in this same session from being reverted.
    const existing = shown.deviceOverrides[kind] ?? base.deviceOverrides[kind];
    if (existing) overrides[kind] = existing;
  }
  if (sameDesktopLayout(shown.desktop, base.desktop)) {
    // Docks dragged back to the authored geometry read as clearing the override, not as pinning a
    // duplicate of it — otherwise a device could never return to inheriting. A handedness override
    // is a separate deliberate choice and survives: geometry matching again is not a reason to
    // un-flip the grip someone set for this device.
    const controlSide = overrides[device]?.controlSide ?? null;
    if (controlSide === null) delete overrides[device];
    else overrides[device] = Object.freeze({ desktop: base.desktop, controlSide });
  } else {
    overrides[device] = Object.freeze({
      desktop: shown.desktop,
      controlSide: overrides[device]?.controlSide ?? null,
    });
  }
  return freezeLayout({
    ...shown,
    desktop: base.desktop,
    deviceOverrides: Object.freeze(overrides),
  });
}

/**
 * Write one device's override onto a layout, or clear it so the device inherits again.
 *
 * The editing counterpart to `captureStudioWorkspaceDeviceLayout`: that one infers an override from
 * what happened to be on screen, this one takes a deliberate choice from the workspace menu. Passing
 * `null` removes the override rather than storing a copy of the authored geometry, so "inherits" and
 * "pinned to the same values" stay distinguishable.
 */
export function setStudioWorkspaceDeviceOverride(
  layout: StudioWorkspaceLayout,
  device: StudioWorkspaceDeviceKind,
  override: {
    readonly desktop?: StudioWorkspaceDesktopLayout;
    readonly controlSide?: StudioMobileControlSide | null;
  } | null,
): StudioWorkspaceLayout {
  const normalized = normalizeWorkspaceLayout(layout, defaultWorkspace("storyboard").layout);
  const overrides: Record<string, StudioWorkspaceDeviceOverride> = {};
  for (const kind of STUDIO_WORKSPACE_DEVICE_KINDS) {
    const existing = normalized.deviceOverrides[kind];
    if (existing) overrides[kind] = existing;
  }
  if (override === null) {
    delete overrides[device];
  } else {
    const existing = overrides[device];
    const controlSide = override.controlSide === undefined
      ? existing?.controlSide ?? null
      : override.controlSide;
    overrides[device] = Object.freeze({
      desktop: normalizeDesktopLayout(
        override.desktop ?? existing?.desktop ?? normalized.desktop,
        normalized.desktop,
      ),
      controlSide,
    });
  }
  return freezeLayout({ ...normalized, deviceOverrides: Object.freeze(overrides) });
}

/**
 * Classify the current input surface from observable runtime signals.
 *
 * Order matters and is deliberate: an explicit keyboard-driven session wins because it is a stated
 * intent rather than a hardware guess; a pen on a large coarse-pointer screen is a pen display; a
 * narrow viewport is mobile before it is merely touch. `null` means "no adaptation" and leaves the
 * workspace on its desktop geometry.
 */
export function resolveStudioWorkspaceDeviceKind(
  signals: StudioWorkspaceDeviceSignals,
): StudioWorkspaceDeviceKind | null {
  if (signals.keyboardDriven === true) return "keyboard";
  const touchCapable = (signals.maxTouchPoints ?? 0) > 0 || signals.coarsePointer === true;
  const narrow = typeof signals.viewportWidth === "number"
    && Number.isFinite(signals.viewportWidth)
    && signals.viewportWidth < 1_024;
  if (signals.pointerType === "pen") return narrow ? "mobile" : "pen-display";
  if (narrow && touchCapable) return "mobile";
  // An observed press outranks the hardware census. `maxTouchPoints > 0` says the panel *can* be
  // touched, which is true of most laptops now; believing it over a mouse the artist just clicked
  // handed every touchscreen laptop the handheld layout with both docks shut.
  if (signals.pointerType === "touch") return "touch";
  if (signals.pointerType === "mouse") return "mouse";
  // With nothing observed yet, only a coarse *primary* pointer is evidence of a finger-first
  // surface; touch points alone are not, and guessing wrong here lands on first paint.
  if (signals.coarsePointer === true) return "touch";
  return null;
}

/**
 * Layout equality for workspace dirtiness and autosave guards.
 *
 * `commandBar` is deliberately not compared: switching a workspace never rewrites it (see
 * `applyWorkspaceLayout`), so a customized bar must not make every workspace read as modified —
 * that badge sits in front of a button that overwrites the authored profile.
 */
export function areStudioWorkspaceLayoutsEqual(
  first: StudioWorkspaceLayout,
  second: StudioWorkspaceLayout,
  includeQuickActions = true,
): boolean {
  const left = normalizeWorkspaceLayout(first, defaultWorkspace("storyboard").layout);
  const right = normalizeWorkspaceLayout(second, defaultWorkspace("storyboard").layout);
  if (!sameDeviceOverrides(left.deviceOverrides, right.deviceOverrides)) return false;
  if (
    left.inspector.primary !== right.inspector.primary ||
    left.inspector.image !== right.inspector.image ||
    left.inspector.document !== right.inspector.document ||
    left.desktop.leftPanelOpen !== right.desktop.leftPanelOpen ||
    left.desktop.rightPanelOpen !== right.desktop.rightPanelOpen ||
    left.desktop.leftPanelWidth !== right.desktop.leftPanelWidth ||
    left.desktop.rightPanelWidth !== right.desktop.rightPanelWidth ||
    left.drawingPalettes.libraryDockOpen !== right.drawingPalettes.libraryDockOpen ||
    left.drawingPalettes.order.some(
      (id, index) => right.drawingPalettes.order[index] !== id,
    ) ||
    left.drawingPalettes.collapsed["sub-tools"] !==
      right.drawingPalettes.collapsed["sub-tools"] ||
    left.drawingPalettes.collapsed["tool-properties"] !==
      right.drawingPalettes.collapsed["tool-properties"] ||
    left.drawingPalettes.sizes["sub-tools"] !==
      right.drawingPalettes.sizes["sub-tools"] ||
    left.drawingPalettes.sizes["tool-properties"] !==
      right.drawingPalettes.sizes["tool-properties"] ||
    left.drawingPalettes.locks?.["sub-tools"].position !==
      right.drawingPalettes.locks?.["sub-tools"].position ||
    left.drawingPalettes.locks?.["sub-tools"].height !==
      right.drawingPalettes.locks?.["sub-tools"].height ||
    left.drawingPalettes.locks?.["tool-properties"].position !==
      right.drawingPalettes.locks?.["tool-properties"].position ||
    left.drawingPalettes.locks?.["tool-properties"].height !==
      right.drawingPalettes.locks?.["tool-properties"].height
  ) {
    return false;
  }
  if (!includeQuickActions) return true;
  return QUICK_ACTION_SLOTS.every(
    (slot) => left.quickActions.slots[slot] === right.quickActions.slots[slot],
  );
}

/**
 * Whether the live layout has drifted from the workspace it was applied from.
 *
 * Both sides are authored-form layouts: the live layout keeps device adaptation in its own
 * `deviceOverrides` slot rather than folded into `desktop` (see
 * `captureStudioWorkspaceDeviceLayout`), so this compares like with like. Were the live layout ever
 * stored device-resolved, every workspace would read as modified the moment it was opened on a pen
 * display — an edit nobody made, in front of a button that writes it over the authored docks.
 */
export function isStudioWorkspaceDirty(state: StudioWorkspaceState): boolean {
  const normalized = normalizeStudioWorkspaceState(state);
  const active = resolveStudioWorkspace(normalized, normalized.activeWorkspaceId);
  if (!active) return true;
  return !areStudioWorkspaceLayoutsEqual(
    normalized.liveLayout,
    active.layout,
    normalized.applyQuickActionsOnSwitch,
  );
}
