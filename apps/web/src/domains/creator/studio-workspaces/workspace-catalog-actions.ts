import {
  DEFAULT_ID_SET,
  MOBILE_CONTROL_SIDE_SET,
  STUDIO_WORKSPACE_MAX_CUSTOM,
  STUDIO_WORKSPACE_NAME_MAX_LENGTH,
  type StudioCustomWorkspace,
  type StudioMobileControlSide,
  type StudioWorkspaceId,
  type StudioWorkspaceLayout,
  type StudioWorkspaceMoveDirection,
  type StudioWorkspaceState,
} from "./workspace-contracts";
import {
  freezeLayout,
  normalizeStudioWorkspaceName,
  normalizeWorkspaceLayout,
} from "./workspace-layout-normalization";
import {
  STUDIO_DEFAULT_WORKSPACES,
  defaultWorkspace,
} from "./default-workspace-catalog";
import {
  createDerivedState,
  normalizeStudioWorkspaceState,
  resolveStudioWorkspace,
} from "./workspace-state-normalization";

function nextCustomId(workspaces: readonly StudioCustomWorkspace[]): string {
  const ids = new Set(workspaces.map((workspace) => workspace.id));
  let sequence = 1;
  while (ids.has(`custom-${sequence}`)) sequence += 1;
  return `custom-${sequence}`;
}

const DUPLICATE_NAME_SUFFIX_PATTERN = / 복사본(?: [1-9][0-9]*)?$/u;

function workspaceNameCollisionKey(name: string): string {
  return name.normalize("NFKC").toLowerCase();
}

/**
 * Truncates by the model's code-point limit without cutting a user-perceived grapheme in half.
 * The code-point fallback still preserves surrogate pairs in engines without Intl.Segmenter.
 */
function truncateWorkspaceNameBase(name: string, maximumCodePoints: number): string {
  if (maximumCodePoints <= 0) return "";
  if (typeof Intl.Segmenter !== "function") {
    return Array.from(name).slice(0, maximumCodePoints).join("");
  }

  let result = "";
  let codePointCount = 0;
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const { segment } of segmenter.segment(name)) {
    const segmentCodePoints = Array.from(segment).length;
    if (codePointCount + segmentCodePoints > maximumCodePoints) break;
    result += segment;
    codePointCount += segmentCodePoints;
  }
  return result;
}

function duplicateWorkspaceName(
  sourceName: string,
  customWorkspaces: readonly StudioCustomWorkspace[],
): string {
  const occupiedNames = new Set(
    [...STUDIO_DEFAULT_WORKSPACES, ...customWorkspaces].map((workspace) =>
      workspaceNameCollisionKey(workspace.name),
    ),
  );
  const strippedBase = sourceName.replace(DUPLICATE_NAME_SUFFIX_PATTERN, "").trim();
  const base = strippedBase || sourceName;

  // There are at most 30 occupied built-in/custom names. Since every suffix is distinct,
  // one more candidate than the occupied-key count guarantees a collision-free result.
  for (let sequence = 1; sequence <= occupiedNames.size + 1; sequence += 1) {
    const suffix = sequence === 1 ? " 복사본" : ` 복사본 ${sequence}`;
    const availableBaseLength =
      STUDIO_WORKSPACE_NAME_MAX_LENGTH - Array.from(suffix).length;
    const candidate = normalizeStudioWorkspaceName(
      `${truncateWorkspaceNameBase(base, availableBaseLength)}${suffix}`,
    );
    if (!occupiedNames.has(workspaceNameCollisionKey(candidate))) return candidate;
  }

  // The finite catalog bound makes this unreachable, but fail closed if that invariant changes.
  throw new RangeError("Unable to create a unique Studio workspace name.");
}

/** Captures the current live layout as a new custom workspace and activates it. */
export function saveStudioWorkspace(
  state: StudioWorkspaceState,
  name: string,
  layout: StudioWorkspaceLayout = state.liveLayout,
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  if (normalized.customWorkspaces.length >= STUDIO_WORKSPACE_MAX_CUSTOM) {
    throw new RangeError(`Studio supports at most ${STUDIO_WORKSPACE_MAX_CUSTOM} custom workspaces.`);
  }
  const workspace: StudioCustomWorkspace = Object.freeze({
    id: nextCustomId(normalized.customWorkspaces),
    name: normalizeStudioWorkspaceName(name),
    layout: normalizeWorkspaceLayout(layout, normalized.liveLayout),
  });
  return createDerivedState(normalized, {
    ...normalized,
    activeWorkspaceId: workspace.id,
    liveLayout: workspace.layout,
    customWorkspaces: [...normalized.customWorkspaces, workspace],
  });
}

function requireCustomWorkspaceIndex(state: StudioWorkspaceState, id: string): number {
  if (DEFAULT_ID_SET.has(id)) throw new TypeError("Built-in workspaces are immutable.");
  const index = state.customWorkspaces.findIndex((workspace) => workspace.id === id);
  if (index < 0) throw new RangeError(`Unknown custom workspace: ${id}`);
  return index;
}

/**
 * Duplicates a custom workspace's saved snapshot directly beside its source.
 * Catalog duplication is intentionally non-destructive: the active id and current live (including
 * dirty) layout are preserved. Use switchStudioWorkspace explicitly to activate the new copy.
 */
export function duplicateStudioWorkspace(
  state: StudioWorkspaceState,
  id: string,
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  const sourceIndex = requireCustomWorkspaceIndex(normalized, id);
  if (normalized.customWorkspaces.length >= STUDIO_WORKSPACE_MAX_CUSTOM) {
    throw new RangeError(`Studio supports at most ${STUDIO_WORKSPACE_MAX_CUSTOM} custom workspaces.`);
  }

  const source = normalized.customWorkspaces[sourceIndex]!;
  const duplicate: StudioCustomWorkspace = Object.freeze({
    id: nextCustomId(normalized.customWorkspaces),
    name: duplicateWorkspaceName(source.name, normalized.customWorkspaces),
    layout: freezeLayout(source.layout),
  });
  const customWorkspaces = [...normalized.customWorkspaces];
  customWorkspaces.splice(sourceIndex + 1, 0, duplicate);
  return createDerivedState(normalized, { ...normalized, customWorkspaces });
}

/**
 * Moves a custom workspace to an exact final index in the custom-only catalog.
 * Built-ins remain immutable and outside this index space. Active/live state is never changed.
 */
export function reorderStudioWorkspace(
  state: StudioWorkspaceState,
  id: string,
  targetIndex: number,
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  const sourceIndex = requireCustomWorkspaceIndex(normalized, id);
  if (!Number.isInteger(targetIndex)) {
    throw new TypeError("Studio workspace target index must be an integer.");
  }
  if (targetIndex < 0 || targetIndex >= normalized.customWorkspaces.length) {
    throw new RangeError(`Studio workspace target index is out of range: ${targetIndex}`);
  }
  if (targetIndex === sourceIndex) return normalized;

  const customWorkspaces = [...normalized.customWorkspaces];
  const workspace = customWorkspaces[sourceIndex]!;
  customWorkspaces.splice(sourceIndex, 1);
  customWorkspaces.splice(targetIndex, 0, workspace);
  return createDerivedState(normalized, { ...normalized, customWorkspaces });
}

/** Moves a custom workspace by one position; first-up and last-down are canonical no-ops. */
export function moveStudioWorkspace(
  state: StudioWorkspaceState,
  id: string,
  direction: StudioWorkspaceMoveDirection,
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  const sourceIndex = requireCustomWorkspaceIndex(normalized, id);
  if (direction !== "up" && direction !== "down") {
    throw new TypeError(`Unknown Studio workspace move direction: ${String(direction)}`);
  }
  const targetIndex = sourceIndex + (direction === "up" ? -1 : 1);
  if (targetIndex < 0 || targetIndex >= normalized.customWorkspaces.length) {
    return normalized;
  }
  return reorderStudioWorkspace(normalized, id, targetIndex);
}

/** Replaces a custom workspace snapshot with the current live layout. */
export function overwriteStudioWorkspace(
  state: StudioWorkspaceState,
  id: string,
  layout: StudioWorkspaceLayout = state.liveLayout,
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  const index = requireCustomWorkspaceIndex(normalized, id);
  const existing = normalized.customWorkspaces[index];
  const nextLayout = normalizeWorkspaceLayout(layout, normalized.liveLayout);
  const customWorkspaces = normalized.customWorkspaces.map((workspace, candidateIndex) =>
    candidateIndex === index
      ? Object.freeze({ ...existing, layout: nextLayout })
      : workspace,
  );
  return createDerivedState(normalized, {
    ...normalized,
    activeWorkspaceId: id,
    liveLayout: nextLayout,
    customWorkspaces,
  });
}

export function renameStudioWorkspace(
  state: StudioWorkspaceState,
  id: string,
  name: string,
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  const index = requireCustomWorkspaceIndex(normalized, id);
  const normalizedWorkspaceName = normalizeStudioWorkspaceName(name);
  return createDerivedState(normalized, {
    ...normalized,
    customWorkspaces: normalized.customWorkspaces.map((workspace, candidateIndex) =>
      candidateIndex === index
        ? Object.freeze({ ...workspace, name: normalizedWorkspaceName })
        : workspace,
    ),
  });
}

function applyWorkspaceLayout(
  liveLayout: StudioWorkspaceLayout,
  workspaceLayout: StudioWorkspaceLayout,
  applyQuickActions: boolean,
): StudioWorkspaceLayout {
  return freezeLayout({
    inspector: workspaceLayout.inspector,
    desktop: workspaceLayout.desktop,
    drawingPalettes: workspaceLayout.drawingPalettes,
    quickActions: applyQuickActions
      ? workspaceLayout.quickActions
      : liveLayout.quickActions,
    // The command bar is app chrome, not task layout: an artist arranges it once and expects it
    // wherever they work, so switching (and reloading) a workspace never rewrites it from the
    // target profile's snapshot.
    commandBar: liveLayout.commandBar ?? workspaceLayout.commandBar,
    // Device adaptations belong to the workspace being switched to, never to the live layout the
    // artist is leaving: keeping the old ones would silently apply one profile's pen-display
    // geometry to another profile's docks.
    deviceOverrides: workspaceLayout.deviceOverrides,
  });
}

/** Switches the active workspace, optionally preserving the user's live radial quick actions. */
export function switchStudioWorkspace(
  state: StudioWorkspaceState,
  id: StudioWorkspaceId,
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  const workspace = resolveStudioWorkspace(normalized, id);
  if (!workspace) throw new RangeError(`Unknown workspace: ${id}`);
  // Re-selecting the current workspace is non-destructive. Reload is the explicit discard action.
  if (workspace.id === normalized.activeWorkspaceId) return normalized;
  return createDerivedState(normalized, {
    ...normalized,
    activeWorkspaceId: workspace.id,
    liveLayout: applyWorkspaceLayout(
      normalized.liveLayout,
      workspace.layout,
      normalized.applyQuickActionsOnSwitch,
    ),
  });
}

/** Reloads the saved snapshot of the active workspace and discards unsaved layout changes. */
export function reloadStudioWorkspace(state: StudioWorkspaceState): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  const workspace = resolveStudioWorkspace(normalized, normalized.activeWorkspaceId);
  if (!workspace) return normalized;
  return createDerivedState(normalized, {
    ...normalized,
    liveLayout: applyWorkspaceLayout(
      normalized.liveLayout,
      workspace.layout,
      normalized.applyQuickActionsOnSwitch,
    ),
  });
}

export function deleteStudioWorkspace(
  state: StudioWorkspaceState,
  id: string,
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  const index = requireCustomWorkspaceIndex(normalized, id);
  const customWorkspaces = normalized.customWorkspaces.filter(
    (_, candidateIndex) => candidateIndex !== index,
  );
  if (normalized.activeWorkspaceId !== id) {
    return createDerivedState(normalized, { ...normalized, customWorkspaces });
  }

  const fallback = defaultWorkspace("storyboard");
  return createDerivedState(normalized, {
    ...normalized,
    activeWorkspaceId: fallback.id,
    liveLayout: applyWorkspaceLayout(
      normalized.liveLayout,
      fallback.layout,
      normalized.applyQuickActionsOnSwitch,
    ),
    customWorkspaces,
  });
}

export function updateStudioWorkspaceLiveLayout(
  state: StudioWorkspaceState,
  liveLayout: StudioWorkspaceLayout,
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  return createDerivedState(normalized, {
    ...normalized,
    liveLayout: normalizeWorkspaceLayout(liveLayout, normalized.liveLayout),
  });
}

export function updateStudioWorkspacePreferences(
  state: StudioWorkspaceState,
  preferences: {
    readonly mobileControlSide?: StudioMobileControlSide;
    readonly applyQuickActionsOnSwitch?: boolean;
  },
): StudioWorkspaceState {
  const normalized = normalizeStudioWorkspaceState(state);
  return createDerivedState(normalized, {
    ...normalized,
    mobileControlSide: MOBILE_CONTROL_SIDE_SET.has(preferences.mobileControlSide ?? "")
      ? (preferences.mobileControlSide as StudioMobileControlSide)
      : normalized.mobileControlSide,
    applyQuickActionsOnSwitch:
      typeof preferences.applyQuickActionsOnSwitch === "boolean"
        ? preferences.applyQuickActionsOnSwitch
        : normalized.applyQuickActionsOnSwitch,
  });
}
