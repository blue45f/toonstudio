"use no memo";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { normalizeHexColor } from "../studio-color-utils";
import {
  normalizeStudioEyedropperSettings,
  type StudioEyedropperSettings,
  type StudioEyedropperTarget,
} from "../studio-eyedropper";
import {
  isStudioCanvasEyedropperScopeCurrent,
  type StudioCanvasEyedropperScope,
} from "./studio-canvas-eyedropper-scope";
import type { sampleStudioCanvasEyedropper } from "./studio-canvas-eyedropper";
import { isStudioCanvasEyedropperSurfaceCurrent, type StudioCanvasEyedropperSurface } from "./studio-canvas-eyedropper-surface";
import { studioCanvasEyedropperCopy } from "./studio-canvas-eyedropper-copy";
import type {
  StudioCanvasEyedropperContextValue,
  StudioCanvasEyedropperPick,
  StudioCanvasEyedropperState,
} from "./studio-canvas-eyedropper-context";

interface Host {
  readonly readScope: () => StudioCanvasEyedropperScope;
  readonly active: boolean;
  readonly setActive: (active: boolean) => void;
  readonly applyPrimary: (hex: string) => void;
  readonly applySecondary: (hex: string) => void;
  readonly rememberColor: (hex: string) => void;
  readonly revokeRasterHandoff: () => void;
}

interface Request {
  readonly surface: StudioCanvasEyedropperSurface | null;
  readonly id: number;
  readonly scope: StudioCanvasEyedropperScope;
  readonly settings: StudioEyedropperSettings;
  readonly temporary: boolean;
  readonly abort: AbortController;
}

const sampleOnDemand: typeof sampleStudioCanvasEyedropper = async input =>
  (await import("./studio-canvas-eyedropper")).sampleStudioCanvasEyedropper(input);

/** One instance per editor. Tool preferences stay outside document history and autosave. */
export function useStudioCanvasEyedropper(
  host: Host,
  sample = sampleOnDemand,
): StudioCanvasEyedropperContextValue {
  const [settings, setSettings] = useState(normalizeStudioEyedropperSettings);
  const [state, setState] = useState<StudioCanvasEyedropperState>({ phase: "idle", requestId: 0 });
  const [lastSample, setLastSample] = useState<StudioCanvasEyedropperContextValue["lastSample"]>(null);
  const [preview, setPreview] = useState<StudioCanvasEyedropperContextValue["preview"]>(null);
  const settingsRef = useRef(settings);
  const latest = useRef(host);
  const sampler = useRef(sample);
  const pending = useRef<Request | null>(null);
  const surfaceRef = useRef<{ owner: object; surface: StudioCanvasEyedropperSurface } | null>(null);
  const sequence = useRef(0);
  const mounted = useRef(true);
  latest.current = host;
  sampler.current = sample;
  const scope = host.readScope();
  const previousScope = useRef(scope);

  const cancel = useCallback(() => {
    const request = pending.current;
    if (!request) return;
    pending.current = null;
    request.abort.abort();
    if (mounted.current) setState({ phase: "cancelled", requestId: request.id });
  }, []);

  const publishSurface = useCallback((owner: object, surface: StudioCanvasEyedropperSurface) => {
    surfaceRef.current = { owner, surface };
    const request = pending.current;
    if (request && !isStudioCanvasEyedropperSurfaceCurrent(request.surface, surface)) cancel();
  }, [cancel]);

  const releaseSurface = useCallback((owner: object) => {
    if (surfaceRef.current?.owner !== owner) return;
    surfaceRef.current = null;
    if (pending.current?.surface) cancel();
  }, [cancel]);

  useLayoutEffect(() => {
    const request = pending.current;
    if (request && (!isStudioCanvasEyedropperScopeCurrent(request.scope, host.readScope())
      || settingsRef.current !== request.settings || (!request.temporary && !host.active))) cancel();
    const previous = previousScope.current;
    if (previous.page !== scope.page || previous.master !== scope.master
      || previous.scopeKey !== scope.scopeKey || previous.selectedId !== scope.selectedId
      || previous.generation !== scope.generation || previous.hiddenIds !== scope.hiddenIds) {
      setPreview(null);
      setLastSample(null);
    }
    previousScope.current = scope;
  }, [host, cancel, scope]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.abort.abort();
      pending.current = null;
    };
  }, []);

  const changeSettings = useCallback((next: StudioEyedropperSettings) => {
    cancel();
    const normalized = normalizeStudioEyedropperSettings(next);
    settingsRef.current = normalized;
    setSettings(normalized);
    setPreview(null);
  }, [cancel]);

  const applyColor = useCallback((hex: string, target: StudioEyedropperTarget) => {
    if (target === "secondary") latest.current.applySecondary(hex);
    else latest.current.applyPrimary(hex);
    latest.current.rememberColor(hex);
  }, []);

  const pickRecentColor = useCallback((hex: string, target: StudioEyedropperTarget) => {
    const normalized = normalizeHexColor(hex);
    if (!normalized || latest.current.readScope().blocked) return;
    cancel();
    setPreview(null);
    applyColor(normalized, target);
  }, [applyColor, cancel]);

  const pick = useCallback<StudioCanvasEyedropperPick>(async (point, options = {}) => {
    pending.current?.abort.abort();
    const request: Request = {
      id: ++sequence.current, scope: latest.current.readScope(), settings: settingsRef.current,
      surface: surfaceRef.current?.surface ?? null,
      temporary: options.temporary === true, abort: new AbortController(),
    };
    pending.current = request;
    setState({ phase: "sampling", requestId: request.id });
    setPreview(null);
    latest.current.revokeRasterHandoff();
    const stillCurrent = () => mounted.current && pending.current === request
      && !request.abort.signal.aborted && settingsRef.current === request.settings
      && (request.temporary || latest.current.active)
      && isStudioCanvasEyedropperScopeCurrent(request.scope, latest.current.readScope())
      && isStudioCanvasEyedropperSurfaceCurrent(request.surface, surfaceRef.current?.surface ?? null);
    try {
      const result = await sampler.current({
        scope: request.scope, point, settings: request.settings, signal: request.abort.signal,
        surface: request.surface, isCurrent: stillCurrent,
      });
      if (!stillCurrent()) {
        if (pending.current === request) cancel();
        return;
      }
      if (result.status === "sampled") {
        applyColor(result.sample.hex, request.scope.inspectorTarget ? "primary" : request.settings.target);
        setLastSample({ hex: result.sample.hex, layerName: result.layerName, reference: request.settings.reference });
      }
      pending.current = null;
      setState({ phase: result.status, requestId: request.id, result });
      if (!request.scope.inspectorTarget && request.settings.showLoupe && options.pointer
        && (result.status === "sampled" || (result.status === "empty" && result.capture))) {
        setPreview({
          pointer: options.pointer, result, target: request.settings.target,
          previousColor: request.settings.target === "primary" ? request.scope.primaryColor : request.scope.secondaryColor,
        });
      }
      if (!request.temporary && (request.settings.autoReturn || request.scope.inspectorTarget)) latest.current.setActive(false);
    } catch {
      if (!stillCurrent()) {
        if (pending.current === request) cancel();
        return;
      }
      pending.current = null;
      setState({ phase: "unavailable", requestId: request.id });
      if (!request.temporary && (request.settings.autoReturn || request.scope.inspectorTarget)) latest.current.setActive(false);
    }
  }, [applyColor, cancel]);

  const selected = scope.page?.elements.find(element => element.id === scope.selectedId)
    ?? scope.master.elements.find(element => element.id === scope.selectedId);
  return {
    active: host.active, settings, primaryColor: scope.primaryColor, secondaryColor: scope.secondaryColor,
    activeLayerName: selected ? selected.name ?? studioCanvasEyedropperCopy("selectedLayer") : null,
    state, lastSample, preview, changeSettings, pickRecentColor, pick,
    surfaceRegistry: { publishSurface, releaseSurface },
  };
}
