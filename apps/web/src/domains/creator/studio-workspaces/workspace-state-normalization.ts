import { DEFAULT_STUDIO_DRAWING_PALETTE_LAYOUT } from "../brush/studio-drawing-palettes";
import {
  DEFAULT_STUDIO_INSPECTOR_LAYOUT,
  normalizeStudioInspectorLayout,
} from "../studio-inspector-layout";
import {
  DEFAULT_STUDIO_QUICK_ACTIONS,
  normalizeStudioQuickActionsPreferences,
} from "../studio-quick-actions";
import {
  DEFAULT_ID_SET,
  EMPTY_DEVICE_OVERRIDES,
  MOBILE_CONTROL_SIDE_SET,
  OWNER_SCOPE_PATTERN,
  STUDIO_WORKSPACE_LEFT_PANEL_WIDTH,
  STUDIO_WORKSPACE_PAYLOAD_VERSION,
  STUDIO_WORKSPACE_RAW_MAX_BYTES,
  STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH,
  STUDIO_WORKSPACE_STATE_VERSION,
  WORKSPACE_ENVELOPE_KIND,
  decodeBoundedRaw,
  getStateOwnerScope,
  isRecord,
  rawUtf8ByteLength,
  setStateOwnerScope,
  studioWorkspaceOwnerScope,
  type StudioCustomWorkspace,
  type StudioDefaultWorkspace,
  type StudioMobileControlSide,
  type StudioWorkspaceId,
  type StudioWorkspaceLayout,
  type StudioWorkspaceLoadResult,
  type StudioWorkspaceLoadSource,
  type StudioWorkspaceMigrationInput,
  type StudioWorkspacePersistenceFailure,
  type StudioWorkspacePersistenceStatus,
  type StudioWorkspaceSaveResult,
  type StudioWorkspaceState,
} from "./workspace-contracts";
import {
  clampPanelWidth,
  freezeLayout,
  normalizeCustomWorkspaces,
  normalizeWorkspaceLayout,
} from "./workspace-layout-normalization";
import {
  STUDIO_DEFAULT_WORKSPACES,
  defaultWorkspace,
} from "./default-workspace-catalog";

export function createState(
  state: StudioWorkspaceState,
  ownerScope = getStateOwnerScope(state),
): StudioWorkspaceState {
  const normalized = Object.freeze({
    version: STUDIO_WORKSPACE_STATE_VERSION,
    activeWorkspaceId: state.activeWorkspaceId,
    liveLayout: freezeLayout(state.liveLayout),
    customWorkspaces: Object.freeze(
      state.customWorkspaces.map((workspace) =>
        Object.freeze({
          id: workspace.id,
          name: workspace.name,
          layout: freezeLayout(workspace.layout),
        }),
      ),
    ),
    mobileControlSide: state.mobileControlSide,
    applyQuickActionsOnSwitch: state.applyQuickActionsOnSwitch,
  });
  if (ownerScope) setStateOwnerScope(normalized, ownerScope);
  return normalized;
}

export function createDefaultState(ownerScope?: string): StudioWorkspaceState {
  return createState({
    version: STUDIO_WORKSPACE_STATE_VERSION,
    activeWorkspaceId: "lineart",
    liveLayout: defaultWorkspace("lineart").layout,
    customWorkspaces: [],
    mobileControlSide: "right",
    applyQuickActionsOnSwitch: true,
  }, ownerScope);
}

export function createDerivedState(
  source: StudioWorkspaceState,
  state: StudioWorkspaceState,
): StudioWorkspaceState {
  return createState(state, getStateOwnerScope(source));
}

export const DEFAULT_STUDIO_WORKSPACE_STATE: StudioWorkspaceState = createDefaultState();

/** Creates a canonical immutable workspace layout from UI state. */
export function normalizeStudioWorkspaceLayout(
  value: unknown,
  fallback: StudioWorkspaceLayout = defaultWorkspace("storyboard").layout,
): StudioWorkspaceLayout {
  return normalizeWorkspaceLayout(value, fallback);
}

export function normalizeDecodedStudioWorkspaceState(
  decoded: unknown,
  ownerScope?: string,
): StudioWorkspaceState | null {
  if (
    !isRecord(decoded) ||
    (decoded.version !== 1 &&
      decoded.version !== 2 &&
      decoded.version !== 3 &&
      decoded.version !== STUDIO_WORKSPACE_STATE_VERSION)
  ) {
    return null;
  }

  // Stored payloads older than the device axis are migrated to "no adaptation" rather than
  // inheriting the storyboard profile's adaptations: an artist's own saved layout must not
  // silently gain per-device behaviour they never configured. A current payload always carries
  // the key explicitly, so this fallback only ever applies to v1-v3.
  const fallback = freezeLayout({
    ...defaultWorkspace("storyboard").layout,
    deviceOverrides: EMPTY_DEVICE_OVERRIDES,
  });
  const liveLayout = normalizeWorkspaceLayout(decoded.liveLayout, fallback);
  const customWorkspaces = normalizeCustomWorkspaces(decoded.customWorkspaces, fallback);
  const customIds = new Set(customWorkspaces.map((workspace) => workspace.id));
  const activeWorkspaceId =
    typeof decoded.activeWorkspaceId === "string" &&
    (DEFAULT_ID_SET.has(decoded.activeWorkspaceId) || customIds.has(decoded.activeWorkspaceId))
      ? decoded.activeWorkspaceId
      : "storyboard";
  const mobileControlSide =
    typeof decoded.mobileControlSide === "string" &&
    MOBILE_CONTROL_SIDE_SET.has(decoded.mobileControlSide)
      ? (decoded.mobileControlSide as StudioMobileControlSide)
      : "right";

  return createState({
    version: STUDIO_WORKSPACE_STATE_VERSION,
    activeWorkspaceId,
    liveLayout,
    customWorkspaces,
    mobileControlSide,
    applyQuickActionsOnSwitch:
      typeof decoded.applyQuickActionsOnSwitch === "boolean"
        ? decoded.applyQuickActionsOnSwitch
        : true,
  }, ownerScope);
}

/**
 * Strict state normalizer for untrusted storage and previous workspace payloads.
 *
 * Unknown versions, malformed roots, cyclic values, and values over 64 KiB reset to defaults.
 * Known v1/v2 fields recover independently, while every unrecognized field is deliberately
 * omitted from the returned allowlisted object. Missing palette state receives bounded v3 defaults.
 */
export function normalizeStudioWorkspaceState(raw: unknown): StudioWorkspaceState {
  const ownerScope = isRecord(raw) ? getStateOwnerScope(raw) : undefined;
  const decoded = decodeBoundedRaw(raw);
  return normalizeDecodedStudioWorkspaceState(decoded, ownerScope) ?? createDefaultState(ownerScope);
}

/** Returns a fresh immutable default tagged for one owner-scoped persistence session. */
export function createStudioWorkspaceDefaultState(
  userId: string | null | undefined,
): StudioWorkspaceState {
  return createDefaultState(studioWorkspaceOwnerScope(userId));
}

/**
 * Canonicalizes an untrusted value and binds every derived state to one opaque owner scope.
 * SQLite repositories use this boundary after validating their envelope. It performs no legacy
 * browser-KV discovery or migration.
 */
export function normalizeStudioWorkspaceStateForOwner(
  raw: unknown,
  ownerScope: string,
): StudioWorkspaceState {
  if (!OWNER_SCOPE_PATTERN.test(ownerScope)) {
    throw new TypeError("Studio workspace owner scope is invalid.");
  }
  const normalized = normalizeStudioWorkspaceState(raw);
  setStateOwnerScope(normalized, ownerScope);
  return normalized;
}

export function resolveStudioWorkspace(
  state: StudioWorkspaceState,
  id: StudioWorkspaceId,
): StudioDefaultWorkspace | StudioCustomWorkspace | null {
  if (DEFAULT_ID_SET.has(id)) {
    return STUDIO_DEFAULT_WORKSPACES.find((workspace) => workspace.id === id) ?? null;
  }
  return state.customWorkspaces.find((workspace) => workspace.id === id) ?? null;
}

export function listStudioWorkspaces(
  state: StudioWorkspaceState,
): readonly (StudioDefaultWorkspace | StudioCustomWorkspace)[] {
  const normalized = normalizeStudioWorkspaceState(state);
  return Object.freeze([...STUDIO_DEFAULT_WORKSPACES, ...normalized.customWorkspaces]);
}

export interface StudioWorkspaceEnvelope {
  readonly kind: typeof WORKSPACE_ENVELOPE_KIND;
  readonly payloadVersion: 1 | 2 | 3 | typeof STUDIO_WORKSPACE_PAYLOAD_VERSION;
  readonly ownerScope: string;
  readonly state: unknown;
}

export interface DecodedWorkspaceEnvelope {
  readonly state: StudioWorkspaceState;
  readonly needsMigration: boolean;
  readonly migrationSource: Extract<
    StudioWorkspaceLoadSource,
    "legacy-v1" | "legacy-v2"
  > | null;
}

export function decodeWorkspaceEnvelope(
  raw: string,
  expectedOwnerScope: string,
): DecodedWorkspaceEnvelope | StudioWorkspacePersistenceFailure {
  const decoded = decodeBoundedRaw(raw);
  if (!isRecord(decoded)) return "invalid-payload";

  // Bare prior-version states are accepted only as migration sources. Current storage always
  // writes an owner-scoped envelope and verifies the exact serialized value.
  if (decoded.version === 1 || decoded.version === 2 || decoded.version === 3) {
    const state = normalizeDecodedStudioWorkspaceState(decoded, expectedOwnerScope);
    return state
      ? {
          state,
          needsMigration: true,
          migrationSource: decoded.version === 1 ? "legacy-v1" : "legacy-v2",
        }
      : "invalid-payload";
  }

  if (
    decoded.kind !== WORKSPACE_ENVELOPE_KIND ||
    (decoded.payloadVersion !== 1 &&
      decoded.payloadVersion !== 2 &&
      decoded.payloadVersion !== 3 &&
      decoded.payloadVersion !== STUDIO_WORKSPACE_PAYLOAD_VERSION) ||
    typeof decoded.ownerScope !== "string"
  ) {
    return "invalid-payload";
  }
  if (decoded.ownerScope !== expectedOwnerScope) return "owner-mismatch";

  const state = normalizeDecodedStudioWorkspaceState(decoded.state, expectedOwnerScope);
  if (!state) return "invalid-payload";
  const stateVersion = isRecord(decoded.state) ? decoded.state.version : null;
  const needsMigration =
    decoded.payloadVersion !== STUDIO_WORKSPACE_PAYLOAD_VERSION ||
    stateVersion !== STUDIO_WORKSPACE_STATE_VERSION;
  return {
    state,
    needsMigration,
    migrationSource: needsMigration
      ? decoded.payloadVersion === 1 && stateVersion === 1
        ? "legacy-v1"
        : "legacy-v2"
      : null,
  };
}

export function persistenceResult(
  state: StudioWorkspaceState,
  ownerScope: string,
  status: StudioWorkspacePersistenceStatus,
  failure: StudioWorkspacePersistenceFailure | null,
): StudioWorkspaceSaveResult {
  return Object.freeze({ state, ownerScope, status, failure });
}

export function loadResult(
  state: StudioWorkspaceState,
  ownerScope: string,
  source: StudioWorkspaceLoadSource,
  status: StudioWorkspacePersistenceStatus,
  failure: StudioWorkspacePersistenceFailure | null,
): StudioWorkspaceLoadResult {
  return Object.freeze({ state, ownerScope, source, status, failure });
}

export function serializeWorkspaceEnvelope(
  state: StudioWorkspaceState,
  ownerScope: string,
): string | null {
  try {
    const envelope: StudioWorkspaceEnvelope = {
      kind: WORKSPACE_ENVELOPE_KIND,
      payloadVersion: STUDIO_WORKSPACE_PAYLOAD_VERSION,
      ownerScope,
      state,
    };
    const serialized = JSON.stringify(envelope);
    return rawUtf8ByteLength(serialized) <= STUDIO_WORKSPACE_RAW_MAX_BYTES
      ? serialized
      : null;
  } catch {
    return null;
  }
}

/**
 * One-time bridge from the pre-workspace inspector and quick-action storage values.
 * The legacy values become live layout only; no document or provider data is accepted.
 */
export function migrateLegacyStudioWorkspaceState(
  input: StudioWorkspaceMigrationInput,
): StudioWorkspaceState {
  const decodedInspector = decodeBoundedRaw(
    input.inspector ?? DEFAULT_STUDIO_INSPECTOR_LAYOUT,
  );
  const decodedQuickActions = decodeBoundedRaw(
    input.quickActions ?? DEFAULT_STUDIO_QUICK_ACTIONS,
  );
  const inspector = normalizeStudioInspectorLayout(
    decodedInspector ?? DEFAULT_STUDIO_INSPECTOR_LAYOUT,
  );
  const quickActions = normalizeStudioQuickActionsPreferences(
    decodedQuickActions ?? DEFAULT_STUDIO_QUICK_ACTIONS,
  );
  const lineart = defaultWorkspace("lineart");

  return createState({
    version: STUDIO_WORKSPACE_STATE_VERSION,
    activeWorkspaceId: lineart.id,
    liveLayout: freezeLayout({
      inspector,
      desktop: {
        leftPanelOpen:
          typeof input.leftPanelOpen === "boolean" ? input.leftPanelOpen : true,
        rightPanelOpen:
          typeof input.rightPanelOpen === "boolean" ? input.rightPanelOpen : true,
        leftPanelWidth: clampPanelWidth(
          input.leftPanelWidth,
          STUDIO_WORKSPACE_LEFT_PANEL_WIDTH.default,
          STUDIO_WORKSPACE_LEFT_PANEL_WIDTH.minimum,
          STUDIO_WORKSPACE_LEFT_PANEL_WIDTH.maximum,
        ),
        rightPanelWidth: clampPanelWidth(
          input.rightPanelWidth,
          STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.default,
          STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.minimum,
          STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.maximum,
        ),
      },
      drawingPalettes: DEFAULT_STUDIO_DRAWING_PALETTE_LAYOUT,
      quickActions,
      // Pre-workspace preferences predate the device axis entirely, so the migrated live layout
      // starts with no per-device adaptation and inherits whichever profile the artist switches to.
      deviceOverrides: EMPTY_DEVICE_OVERRIDES,
    }),
    customWorkspaces: [],
    mobileControlSide:
      typeof input.mobileControlSide === "string" &&
      MOBILE_CONTROL_SIDE_SET.has(input.mobileControlSide)
        ? (input.mobileControlSide as StudioMobileControlSide)
        : "right",
    applyQuickActionsOnSwitch:
      typeof input.applyQuickActionsOnSwitch === "boolean"
        ? input.applyQuickActionsOnSwitch
        : true,
  });
}
