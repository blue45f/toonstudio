import { STUDIO_INSPECTOR_LAYOUT_STORAGE_KEY } from "./studio-inspector-layout";
import { STUDIO_QUICK_ACTIONS_STORAGE_KEY } from "./studio-quick-actions";
import {
  LEGACY_V1_STORAGE_PREFIX,
  STORAGE_KEY_MAX_LENGTH,
  STUDIO_LEGACY_LEFT_PANEL_WIDTH_STORAGE_KEY,
  STUDIO_LEGACY_RIGHT_PANEL_WIDTH_STORAGE_KEY,
  decodeBoundedRaw,
  getStateOwnerScope,
  isRecord,
  ownerHash,
  setStateOwnerScope,
  studioWorkspaceOwnerScope,
  type StudioWorkspaceLoadResult,
  type StudioWorkspaceLoadStorage,
  type StudioWorkspaceSaveOptions,
  type StudioWorkspaceSaveResult,
  type StudioWorkspaceState,
  type StudioWorkspaceStorage,
} from "./studio-workspaces/workspace-contracts";
import {
  createDefaultState,
  decodeWorkspaceEnvelope,
  loadResult,
  migrateLegacyStudioWorkspaceState,
  normalizeDecodedStudioWorkspaceState,
  normalizeStudioWorkspaceState,
  persistenceResult,
  serializeWorkspaceEnvelope,
} from "./studio-workspaces/workspace-state-normalization";

export {
  DEFAULT_STUDIO_DRAWING_PALETTE_LAYOUT,
  STUDIO_DRAWING_PALETTE_MAX_PERCENT,
  STUDIO_DRAWING_PALETTE_MIN_PERCENT,
  moveStudioDrawingPalette,
  normalizeStudioDrawingPaletteLayout,
  resizeStudioDrawingPalettes,
  toggleStudioDrawingPalette,
} from "./brush/studio-drawing-palettes";
export type {
  StudioCanonicalDrawingPaletteLayout,
  StudioDrawingPaletteId,
  StudioDrawingPaletteLayout,
  StudioDrawingPaletteLockKind,
  StudioDrawingPaletteLocks,
  StudioDrawingPaletteLockState,
  StudioDrawingPaletteMoveDirection,
} from "./brush/studio-drawing-palettes";

export {
  DEFAULT_STUDIO_COMMAND_BAR,
  STUDIO_CLASSIC_WORKSPACE_IDS,
  STUDIO_COMMAND_BAR_COMMAND_IDS,
  STUDIO_COMMAND_BAR_SLOT_COUNT,
  STUDIO_DEFAULT_WORKSPACE_IDS,
  STUDIO_EXPANDED_WORKSPACE_IDS,
  STUDIO_LEGACY_LEFT_PANEL_WIDTH_STORAGE_KEY,
  STUDIO_LEGACY_RIGHT_PANEL_WIDTH_STORAGE_KEY,
  STUDIO_MOBILE_CONTROL_SIDES,
  STUDIO_PRO_COMIC_PALETTE_PRIORITY,
  STUDIO_WORKSPACE_DEVICE_KINDS,
  STUDIO_WORKSPACE_LEFT_PANEL_WIDTH,
  STUDIO_WORKSPACE_MAX_CUSTOM,
  STUDIO_WORKSPACE_NAME_MAX_LENGTH,
  STUDIO_WORKSPACE_PAYLOAD_VERSION,
  STUDIO_WORKSPACE_RAW_MAX_BYTES,
  STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH,
  STUDIO_WORKSPACE_STATE_VERSION,
  normalizeStudioCommandBarPreferences,
  setStudioCommandBarVisible,
  studioWorkspaceLaunchSurface,
  studioWorkspaceOwnerScope,
  studioWorkspaceStateOwnerScope,
  updateStudioCommandBarSlot,
} from "./studio-workspaces/workspace-contracts";
export type {
  StudioClassicWorkspaceId,
  StudioCommandBarCommandId,
  StudioCommandBarPreferences,
  StudioCommandBarSlot,
  StudioCustomWorkspace,
  StudioDefaultWorkspace,
  StudioDefaultWorkspaceId,
  StudioExpandedWorkspaceId,
  StudioMobileControlSide,
  StudioProComicPalettePriority,
  StudioWorkspaceCatalogueCoverageEntry,
  StudioWorkspaceDesktopLayout,
  StudioWorkspaceDeviceKind,
  StudioWorkspaceDeviceOverride,
  StudioWorkspaceDeviceOverrides,
  StudioWorkspaceDeviceSignals,
  StudioWorkspaceId,
  StudioWorkspaceLaunchSurface,
  StudioWorkspaceLayout,
  StudioWorkspaceLoadResult,
  StudioWorkspaceLoadSource,
  StudioWorkspaceLoadStorage,
  StudioWorkspaceMigrationInput,
  StudioWorkspaceMoveDirection,
  StudioWorkspacePersistenceFailure,
  StudioWorkspacePersistenceStatus,
  StudioWorkspaceSaveOptions,
  StudioWorkspaceSaveResult,
  StudioWorkspaceState,
  StudioWorkspaceStorage,
} from "./studio-workspaces/workspace-contracts";

export { normalizeStudioWorkspaceName } from "./studio-workspaces/workspace-layout-normalization";

export {
  STUDIO_DEFAULT_WORKSPACES,
  STUDIO_WORKSPACE_ABSENT_CATALOGUE_REQUIREMENTS,
  STUDIO_WORKSPACE_CATALOGUE_COVERAGE,
} from "./studio-workspaces/default-workspace-catalog";

export {
  DEFAULT_STUDIO_WORKSPACE_STATE,
  createStudioWorkspaceDefaultState,
  listStudioWorkspaces,
  migrateLegacyStudioWorkspaceState,
  normalizeStudioWorkspaceLayout,
  normalizeStudioWorkspaceState,
  normalizeStudioWorkspaceStateForOwner,
  resolveStudioWorkspace,
} from "./studio-workspaces/workspace-state-normalization";

export {
  deleteStudioWorkspace,
  duplicateStudioWorkspace,
  moveStudioWorkspace,
  overwriteStudioWorkspace,
  reloadStudioWorkspace,
  renameStudioWorkspace,
  reorderStudioWorkspace,
  saveStudioWorkspace,
  switchStudioWorkspace,
  updateStudioWorkspaceLiveLayout,
  updateStudioWorkspacePreferences,
} from "./studio-workspaces/workspace-catalog-actions";

export {
  areStudioWorkspaceLayoutsEqual,
  captureStudioWorkspaceDeviceLayout,
  isStudioWorkspaceDirty,
  resolveStudioWorkspaceControlSide,
  resolveStudioWorkspaceDeviceKind,
  resolveStudioWorkspaceDeviceLayout,
  setStudioWorkspaceDeviceOverride,
} from "./studio-workspaces/workspace-device-adaptation";

/** @deprecated Explicit compatibility seam only; not a product authority. */
export const STUDIO_WORKSPACE_STORAGE_KEY = "toonspectrum:studio:workspaces-v12";

/** Anonymous and authenticated owners receive stable, version-independent, opaque keys. */
export function studioWorkspaceStorageKey(userId: string | null | undefined): string {
  return `${STUDIO_WORKSPACE_STORAGE_KEY}:${studioWorkspaceOwnerScope(userId)}`.slice(
    0,
    STORAGE_KEY_MAX_LENGTH,
  );
}

function legacyV1StorageKey(userId: string | null | undefined): string {
  const normalizedUserId = userId?.trim() ?? "";
  if (!normalizedUserId) return `${LEGACY_V1_STORAGE_PREFIX}:guest`;
  let preview = "invalid-unicode";
  try {
    preview = encodeURIComponent(normalizedUserId).slice(0, 72);
  } catch {
    // Preserve the exact v1 fallback used for invalid Unicode owner identifiers.
  }
  return `${LEGACY_V1_STORAGE_PREFIX}:user:${preview}-${ownerHash(normalizedUserId)}`.slice(
    0,
    STORAGE_KEY_MAX_LENGTH,
  );
}

function scopedState(state: StudioWorkspaceState, ownerScope: string): StudioWorkspaceState {
  setStateOwnerScope(state, ownerScope);
  return state;
}

/**
 * @deprecated Explicit injected compatibility write. Product code uses SQLite/OPFS and never
 * obtains ambient localStorage here. Kept only for bounded rollback/tests.
 */
export function saveStudioWorkspaceState(
  storage: StudioWorkspaceStorage | null | undefined,
  userId: string | null | undefined,
  state: unknown,
  options: StudioWorkspaceSaveOptions = {},
): StudioWorkspaceSaveResult {
  const targetOwnerScope = studioWorkspaceOwnerScope(userId);
  const stateOwnerScope = isRecord(state) ? getStateOwnerScope(state) : undefined;
  const sourceOwnerScopes = [stateOwnerScope, options.sourceOwnerScope].filter(
    (scope): scope is string => typeof scope === "string",
  );
  const normalized = normalizeStudioWorkspaceState(state);
  if (sourceOwnerScopes.some((scope) => scope !== targetOwnerScope)) {
    return persistenceResult(
      normalized,
      targetOwnerScope,
      "session-only",
      "owner-mismatch",
    );
  }
  scopedState(normalized, targetOwnerScope);
  if (!storage) {
    return persistenceResult(
      normalized,
      targetOwnerScope,
      "session-only",
      "storage-unavailable",
    );
  }

  const serialized = serializeWorkspaceEnvelope(normalized, targetOwnerScope);
  if (!serialized) {
    return persistenceResult(
      normalized,
      targetOwnerScope,
      "session-only",
      "payload-too-large",
    );
  }

  const key = studioWorkspaceStorageKey(userId);
  try {
    storage.setItem(key, serialized);
  } catch {
    return persistenceResult(normalized, targetOwnerScope, "session-only", "write-failed");
  }

  try {
    if (storage.getItem(key) !== serialized) {
      return persistenceResult(
        normalized,
        targetOwnerScope,
        "session-only",
        "verification-failed",
      );
    }
  } catch {
    return persistenceResult(
      normalized,
      targetOwnerScope,
      "session-only",
      "verification-failed",
    );
  }
  return persistenceResult(normalized, targetOwnerScope, "persisted", null);
}

function removeLegacyKeysAfterVerifiedWrite(
  storage: StudioWorkspaceLoadStorage,
  keys: readonly string[],
  write: StudioWorkspaceSaveResult,
): void {
  if (write.status !== "persisted" || !storage.removeItem) return;
  for (const key of new Set(keys)) {
    try {
      storage.removeItem(key);
    } catch {
      // Cleanup failure does not invalidate the verified current payload.
    }
  }
}

function loadLegacyPreferences(
  storage: StudioWorkspaceLoadStorage,
): { state: StudioWorkspaceState; keys: readonly string[] } | null | "read-failed" {
  const keys = [
    STUDIO_INSPECTOR_LAYOUT_STORAGE_KEY,
    STUDIO_QUICK_ACTIONS_STORAGE_KEY,
    STUDIO_LEGACY_LEFT_PANEL_WIDTH_STORAGE_KEY,
    STUDIO_LEGACY_RIGHT_PANEL_WIDTH_STORAGE_KEY,
  ] as const;
  const values = new Map<string, string>();
  try {
    for (const key of keys) {
      const value = storage.getItem(key);
      if (value !== null) values.set(key, value);
    }
  } catch {
    return "read-failed";
  }
  if (values.size === 0) return null;

  const numericWidth = (key: string): number | undefined => {
    const raw = values.get(key);
    if (raw === undefined || !raw.trim()) return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  return {
    state: migrateLegacyStudioWorkspaceState({
      inspector: values.get(STUDIO_INSPECTOR_LAYOUT_STORAGE_KEY),
      quickActions: values.get(STUDIO_QUICK_ACTIONS_STORAGE_KEY),
      leftPanelWidth: numericWidth(STUDIO_LEGACY_LEFT_PANEL_WIDTH_STORAGE_KEY),
      rightPanelWidth: numericWidth(STUDIO_LEGACY_RIGHT_PANEL_WIDTH_STORAGE_KEY),
    }),
    keys: [...values.keys()],
  };
}

function persistMigratedWorkspace(
  storage: StudioWorkspaceLoadStorage,
  userId: string | null | undefined,
  state: StudioWorkspaceState,
  ownerScope: string,
): StudioWorkspaceSaveResult {
  if (!storage.setItem) {
    return persistenceResult(state, ownerScope, "session-only", "storage-unavailable");
  }
  return saveStudioWorkspaceState(
    {
      getItem: storage.getItem.bind(storage),
      setItem: storage.setItem.bind(storage),
      ...(storage.removeItem ? { removeItem: storage.removeItem.bind(storage) } : {}),
    },
    userId,
    state,
    { sourceOwnerScope: ownerScope },
  );
}

/**
 * @deprecated Explicit injected compatibility read. Pre-V12 discovery is disabled unless a
 * caller opts into the test/rollback import path; product boot never calls this function.
 */
export function loadStudioWorkspacePersistence(
  storage: StudioWorkspaceLoadStorage | null | undefined,
  userId: string | null | undefined,
  options: { readonly legacyDataPolicy?: "discard" | "import-explicit" } = {},
): StudioWorkspaceLoadResult {
  const ownerScope = studioWorkspaceOwnerScope(userId);
  const fallback = createDefaultState(ownerScope);
  if (!storage) {
    return loadResult(
      fallback,
      ownerScope,
      "default",
      "session-only",
      "storage-unavailable",
    );
  }

  const currentKey = studioWorkspaceStorageKey(userId);
  let invalidPayloadFound = false;
  let currentRaw: string | null;
  try {
    currentRaw = storage.getItem(currentKey);
  } catch {
    return loadResult(fallback, ownerScope, "default", "session-only", "read-failed");
  }
  if (currentRaw !== null) {
    const decoded = decodeWorkspaceEnvelope(currentRaw, ownerScope);
    if (typeof decoded === "string") {
      if (decoded === "owner-mismatch") {
        return loadResult(fallback, ownerScope, "default", "session-only", decoded);
      }
      invalidPayloadFound = true;
    } else {
      if (!decoded.needsMigration) {
        return loadResult(decoded.state, ownerScope, "current", "persisted", null);
      }
      const write = persistMigratedWorkspace(storage, userId, decoded.state, ownerScope);
      return loadResult(
        write.state,
        ownerScope,
        decoded.migrationSource ?? "legacy-v1",
        write.status,
        write.failure,
      );
    }
  }

  if (options.legacyDataPolicy !== "import-explicit") {
    return loadResult(
      fallback,
      ownerScope,
      "default",
      "session-only",
      invalidPayloadFound ? "invalid-payload" : null,
    );
  }

  const legacyKey = legacyV1StorageKey(userId);
  let legacyRaw: string | null;
  try {
    legacyRaw = storage.getItem(legacyKey);
  } catch {
    return loadResult(fallback, ownerScope, "default", "session-only", "read-failed");
  }
  if (legacyRaw !== null) {
    const decodedLegacy = decodeBoundedRaw(legacyRaw);
    const legacyState =
      isRecord(decodedLegacy) && decodedLegacy.version === 1
        ? normalizeDecodedStudioWorkspaceState(decodedLegacy, ownerScope)
        : null;
    if (legacyState) {
      const write = persistMigratedWorkspace(storage, userId, legacyState, ownerScope);
      removeLegacyKeysAfterVerifiedWrite(storage, [legacyKey], write);
      return loadResult(
        write.state,
        ownerScope,
        "legacy-v1",
        write.status,
        write.failure,
      );
    }
    invalidPayloadFound = true;
  }

  // Pre-workspace inspector/quick-action/resize keys were global, so only the guest scope may
  // claim them. Authenticated owners start clean instead of inheriting another session's layout.
  if (ownerScope === "guest") {
    const legacyPreferences = loadLegacyPreferences(storage);
    if (legacyPreferences === "read-failed") {
      return loadResult(fallback, ownerScope, "default", "session-only", "read-failed");
    }
    if (legacyPreferences) {
      scopedState(legacyPreferences.state, ownerScope);
      const write = persistMigratedWorkspace(
        storage,
        userId,
        legacyPreferences.state,
        ownerScope,
      );
      removeLegacyKeysAfterVerifiedWrite(storage, legacyPreferences.keys, write);
      return loadResult(
        write.state,
        ownerScope,
        "legacy-preferences",
        write.status,
        write.failure,
      );
    }
  }

  return loadResult(
    fallback,
    ownerScope,
    "default",
    "session-only",
    invalidPayloadFound ? "invalid-payload" : null,
  );
}

/** Backwards-compatible state-only loader. Use loadStudioWorkspacePersistence for status/source. */
export function loadStudioWorkspaceState(
  storage: StudioWorkspaceLoadStorage | null | undefined,
  userId: string | null | undefined,
): StudioWorkspaceState {
  return loadStudioWorkspacePersistence(storage, userId).state;
}
