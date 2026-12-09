import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useUserAi } from "@/shared/ai/user-ai-store";
import { UserAiTransportError } from "@/shared/ai/user-ai-transport-error";
import { listAssistRoutes, managedAssistRoute } from "@/shared/ai/assist/assist-route";
import { AssistBudgetError } from "@/shared/ai/assist/assist-transport";

import type { ReferencePaletteRegion } from "./studio-reference-palette";
import { ReferencePaletteAiError, type ReferencePaletteAiErrorCode } from "./studio-reference-palette-ai";

type State =
  | { readonly phase: "idle" | "reading" }
  | { readonly phase: "done"; readonly count: number; readonly model: string }
  | { readonly phase: "error"; readonly code: ReferencePaletteAiErrorCode; readonly detail?: string };

export interface ReferencePaletteAiOptions {
  readonly file: File | null;
  readonly regions: readonly ReferencePaletteRegion[];
  readonly targetKey?: string;
  readonly disabled: boolean;
  readonly onResult: (regions: readonly ReferencePaletteRegion[]) => void;
}

/** 이미지·부위·원고·연결 변경, 취소, 언마운트 뒤의 응답은 초안에도 반영하지 않는다. */
export function useReferencePaletteAi(options: ReferencePaletteAiOptions) {
  const snapshot = useUserAi();
  const routes = useMemo(() => [...listAssistRoutes(snapshot), managedAssistRoute(snapshot)], [snapshot]);
  const [selectedRouteId, setSelectedRouteId] = useState(() => listAssistRoutes(snapshot)[0]?.routeId ?? "");
  const route = routes.find((candidate) => candidate.routeId === selectedRouteId) ?? null;
  const [state, setState] = useState<State>({ phase: "idle" });
  const token = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const regionKey = JSON.stringify(options.regions.map((entry) => entry.region));
  const latest = useRef({ ...options, regionKey, revision: snapshot.revision, selectedRouteId });
  latest.current = { ...options, regionKey, revision: snapshot.revision, selectedRouteId };
  const stop = useCallback((clear: boolean) => {
    token.current += 1;
    controller.current?.abort();
    controller.current = null;
    if (clear) setState({ phase: "idle" });
  }, []);
  const cancel = useCallback(() => stop(true), [stop]);
  useEffect(() => {
    cancel();
    return () => stop(false);
  }, [options.file, options.targetKey, options.disabled, regionKey, selectedRouteId, snapshot.revision, cancel, stop]);

  async function read() {
    cancel();
    if (options.disabled) return;
    if (!options.file) { setState({ phase: "error", code: "aiMissingImage" }); return; }
    if (!route) { setState({ phase: "error", code: "aiConnectionRequired" }); return; }
    if (!options.regions.length) { setState({ phase: "error", code: "aiNoRegions" }); return; }
    const mine = ++token.current;
    const abort = new AbortController();
    controller.current = abort;
    const capture = latest.current;
    const current = () => mine === token.current && !abort.signal.aborted
      && latest.current.file === capture.file && latest.current.targetKey === capture.targetKey
      && latest.current.regionKey === capture.regionKey && latest.current.revision === capture.revision
      && latest.current.selectedRouteId === capture.selectedRouteId && !latest.current.disabled;
    setState({ phase: "reading" });
    try {
      const { runReferencePaletteAi } = await import("./studio-reference-palette-ai-client");
      if (!current()) return;
      const result = await runReferencePaletteAi({ file: options.file, regions: options.regions, route, signal: abort.signal });
      if (!current()) return;
      latest.current.onResult(result.regions);
      setState({ phase: "done", count: result.regions.length, model: result.model });
    } catch (error) {
      if (!current()) return;
      const code = error instanceof ReferencePaletteAiError ? error.code : "aiFailed";
      const detail = error instanceof UserAiTransportError || error instanceof AssistBudgetError ? error.message : undefined;
      setState({ phase: "error", code, ...(detail ? { detail } : {}) });
    } finally {
      if (mine === token.current) controller.current = null;
    }
  }

  return {
    state, routes, selectedRouteId, busy: state.phase === "reading", configured: route !== null,
    read, cancel,
    chooseRoute: (id: string) => { cancel(); setSelectedRouteId(id); },
  };
}
