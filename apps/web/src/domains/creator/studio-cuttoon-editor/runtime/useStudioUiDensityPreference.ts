import { useCallback, useEffect, useRef, useState } from "react";

import {
  defaultStudioAppSettings,
  type StudioAppSettings,
} from "../../studio-app-settings";
import { setStudioCanvasFocusMode } from "../../studio-shell/studio-canvas-focus-mode";
import {
  applyStudioLaunchDensity,
  type StudioLaunchDensity,
} from "../../workspace/launch-mode";
import {
  loadStudioUiDensityState,
  saveStudioUiDensityState,
  studioUiDensityAdvancedExpanded,
  studioUiDensityFirstScreenExposure,
  type StudioUiChromeRegion,
  type StudioUiDensityMode,
  type StudioUiFirstScreenExposure,
} from "../../studio-ui-density";

interface UseStudioUiDensityPreferenceOptions {
  /** Explicit launch hint captured once by the preferences runtime. */
  readonly launchDensity: StudioLaunchDensity | null;
  readonly appSettingsRef: { current: StudioAppSettings };
  /**
   * Replaces the shared app-settings ref and React state together. The parent runtime owns both,
   * so this module writes through it instead of mutating the ref it receives as an argument.
   */
  readonly replaceAppSettings: (next: StudioAppSettings) => void;
  readonly persistAppSettings: (next: StudioAppSettings) => void;
  readonly closeRightPanelForFocusModeRef: { current: () => void };
}

/**
 * Owns the UI-density slice of Studio preferences: the current density mode,
 * the simple-mode advanced-tools expansion (persisted in the density
 * preference storage, independent of the document), and the first-screen
 * exposure projection. Extracted from useStudioPreferencesRuntime so each
 * runtime module stays inside the host-architecture line budget; the parent
 * runtime keeps owning app-settings state, persistence, and hydration.
 */
export function useStudioUiDensityPreference({
  launchDensity,
  appSettingsRef,
  replaceAppSettings,
  persistAppSettings,
  closeRightPanelForFocusModeRef,
}: UseStudioUiDensityPreferenceOptions) {
  const [uiDensityMode, setUiDensityMode] = useState<StudioUiDensityMode>(
    () => applyStudioLaunchDensity(defaultStudioAppSettings(), launchDensity).general.densityMode,
  );
  const densityModeRef = useRef<StudioUiDensityMode>(uiDensityMode);
  densityModeRef.current = uiDensityMode;
  // First-screen diet: in simple mode the advanced toolbar clusters start folded behind
  // one expander. The choice persists in the density preference storage, independent of
  // the document, and defaults to folded for anyone who never expanded them.
  const [uiAdvancedToolsExpanded, setUiAdvancedToolsExpandedState] = useState<boolean>(() => {
    try {
      return studioUiDensityAdvancedExpanded(
        loadStudioUiDensityState(typeof window === "undefined" ? null : window.localStorage),
      );
    } catch {
      return false;
    }
  });

  const applyDensityPreference = useCallback((mode: StudioUiDensityMode): void => {
    if (mode === "focus" && !appSettingsRef.current.general.colorPanelPinned) closeRightPanelForFocusModeRef.current();
    densityModeRef.current = mode;
    setUiDensityMode(mode);
    const current = appSettingsRef.current;
    const next = current.general.densityMode === mode
      ? current
      : { ...current, general: { ...current.general, densityMode: mode } };
    if (next !== current) replaceAppSettings(next);
    persistAppSettings(next);
  }, [appSettingsRef, closeRightPanelForFocusModeRef, persistAppSettings, replaceAppSettings]);

  const setStudioUiDensity = useCallback((mode: StudioUiDensityMode): void => {
    applyDensityPreference(mode);
    setStudioCanvasFocusMode(mode === "focus" ? "focus" : "full-tools");
  }, [applyDensityPreference]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onSyncDensity = (event: Event) => {
      const detail = (event as CustomEvent<{ readonly mode?: StudioUiDensityMode; readonly onlyIfFocus?: boolean }>).detail;
      const mode = detail?.mode;
      if (mode !== "focus" && mode !== "simple" && mode !== "full") return;
      if (detail?.onlyIfFocus && densityModeRef.current !== "focus") return;
      applyDensityPreference(mode);
    };
    window.addEventListener("toonstudio:sync-ui-density", onSyncDensity);
    return () => window.removeEventListener("toonstudio:sync-ui-density", onSyncDensity);
  }, [applyDensityPreference]);

  const setUiAdvancedToolsExpanded = useCallback((expanded: boolean): void => {
    setUiAdvancedToolsExpandedState(expanded);
    try {
      saveStudioUiDensityState(
        typeof window === "undefined" ? null : window.localStorage,
        { mode: appSettingsRef.current.general.densityMode, advancedExpanded: expanded },
      );
    } catch {
      // Storage unavailable (private mode etc.) — the in-memory choice still applies.
    }
  }, [appSettingsRef]);

  /** First-screen exposure for a chrome region under the current mode + expansion choice. */
  const uiFirstScreenExposure = useCallback(
    (region: StudioUiChromeRegion): StudioUiFirstScreenExposure =>
      studioUiDensityFirstScreenExposure(uiDensityMode, region, uiAdvancedToolsExpanded),
    [uiDensityMode, uiAdvancedToolsExpanded],
  );

  return {
    setStudioUiDensity,
    setUiAdvancedToolsExpanded,
    setUiDensityMode,
    uiAdvancedToolsExpanded,
    uiDensityMode,
    uiFirstScreenExposure,
  } as const;
}
