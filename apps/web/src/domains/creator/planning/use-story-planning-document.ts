import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { isFreshIdeasAccountCurrent, useFreshIdeasAccountScope, type FreshIdeasAccountScope } from "../editorial-remix/use-action-authority";
import { loadPlotrDocument, STUDIO_PLOTR_UPDATED_EVENT } from "./story-beats/story-beat-device-store";
import type { PlotrDocumentState } from "./story-beats/story-beat-types";
import { validateStoryDocument } from "./story-beats/story-document-validation";

interface Scope extends FreshIdeasAccountScope { readonly projectId: string }
interface State {
  readonly scope: Scope;
  readonly document: PlotrDocumentState | null;
  readonly status: "loading" | "ready" | "error";
  readonly error: string | null;
}
const text = (ko: string, en: string) => translateBilingualPair("StudioProjectStoryPlanning.document", ko, en);

function errorMessage(cause: unknown): string {
  if (cause && typeof cause === "object") {
    try {
      const message: unknown = Reflect.get(cause, "message");
      if (typeof message === "string" && message.trim()) return message;
    } catch { /* 오류 객체를 읽지 못해도 원고를 비우거나 저장하지 않는다. */ }
  }
  return text("컷 원고를 불러오지 못했어요. 원본을 유지했어요.", "The panel document could not be loaded. Its original was retained.");
}

/** 읽기 전용 구독이다. 로드 실패·다른 프로젝트·늦은 응답을 빈 원고 저장으로 바꾸지 않는다. */
export function useStoryPlanningDocument(projectId: string) {
  const account = useFreshIdeasAccountScope();
  const scope = useMemo<Scope>(() => ({ projectId, ...account }), [projectId, account]);
  const active = useRef(scope); active.current = scope;
  const mounted = useRef(false);
  const request = useRef(0);
  const actionGeneration = useRef(0);
  const readiness = useRef<{ scope: Scope; ready: boolean }>({ scope, ready: false });
  const [state, setState] = useState<State>(() => ({ scope, document: null, status: "loading", error: null }));

  const current = useCallback(() => mounted.current && active.current === scope && isFreshIdeasAccountCurrent(scope), [scope]);
  const isReady = useCallback(() => current() && readiness.current.scope === scope && readiness.current.ready, [current, scope]);
  const captureAuthority = useCallback(() => {
    if (!isReady()) return null;
    const generation = actionGeneration.current;
    return () => isReady() && actionGeneration.current === generation;
  }, [isReady]);
  const fail = useCallback((cause: unknown) => {
    if (!current()) return;
    actionGeneration.current += 1;
    readiness.current = { scope, ready: false };
    setState((previous) => ({ scope, document: previous.scope === scope ? previous.document : null, status: "error", error: errorMessage(cause) }));
  }, [current, scope]);

  const acceptDocument = useCallback((value: unknown): boolean => {
    if (!current()) return false;
    try {
      const document = validateStoryDocument(value, projectId);
      // 저장 이벤트가 먼저 도착했다면 그 이전에 시작한 읽기로 최신 편집을 되돌리지 않는다.
      request.current += 1;
      readiness.current = { scope, ready: true };
      setState({ scope, document, status: "ready", error: null });
      return true;
    } catch (cause) {
      request.current += 1;
      fail(cause);
      return false;
    }
  }, [current, fail, projectId, scope]);

  const reload = useCallback(async (): Promise<boolean> => {
    if (!current()) return false;
    const attempt = ++request.current;
    actionGeneration.current += 1;
    readiness.current = { scope, ready: false };
    setState((previous) => ({ scope, document: previous.scope === scope ? previous.document : null, status: "loading", error: null }));
    try {
      const document = await loadPlotrDocument(projectId);
      if (!current() || request.current !== attempt) return false;
      return acceptDocument(document);
    } catch (cause) {
      if (current() && request.current === attempt) fail(cause);
      return false;
    }
  }, [acceptDocument, current, fail, projectId, scope]);

  useEffect(() => {
    mounted.current = true;
    const onUpdated = (event: Event) => {
      if (!(event instanceof CustomEvent) || !current()) return;
      const value: unknown = event.detail;
      if (value && typeof value === "object" && "projectId" in value && value.projectId === projectId) acceptDocument(value);
    };
    window.addEventListener(STUDIO_PLOTR_UPDATED_EVENT, onUpdated);
    void reload();
    return () => {
      mounted.current = false;
      request.current += 1;
      actionGeneration.current += 1;
      readiness.current = { scope, ready: false };
      window.removeEventListener(STUDIO_PLOTR_UPDATED_EVENT, onUpdated);
    };
  }, [acceptDocument, current, projectId, reload, scope]);

  const visible = state.scope === scope && isFreshIdeasAccountCurrent(scope) ? state : null;
  return { document: visible?.document ?? null, ready: visible?.status === "ready", loading: !visible || visible.status === "loading",
    error: visible?.error ?? null, reload, acceptDocument, isReady, captureAuthority };
}
