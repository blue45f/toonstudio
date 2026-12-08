import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  scenarioNodeGraphDocumentSchema,
  type ScenarioNodeGraphDocument,
  type ScenarioNodeProjectListResponse,
} from "@toonstudio/contracts/scenario-node-pipeline";

import {
  createScenarioNodeApiClient,
  type ScenarioNodeApiClient,
} from "./scenario-node-api";
import {
  claimScenarioDraft,
  loadSavedScenarioDraft,
  saveScenarioDraft,
  type SavedScenarioDraft,
} from "./scenario-node-storage";

const defaultApi = createScenarioNodeApiClient();
export function useScenarioProject(
  actorId: string | null,
  api: ScenarioNodeApiClient = defaultApi
) {
  const [initial] = useState(() => loadSavedScenarioDraft(actorId));
  const [draft, setDraft] = useState(initial.draft);
  const current = useRef(draft);
  const writerId = useRef(crypto.randomUUID());
  const actor = useRef(actorId);
  const alive = useRef(true);
  const pending = useRef<AbortController | null>(null);
  const listRequest = useRef<AbortController | null>(null);
  const persistNeeded = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localWarning, setLocalWarning] = useState(initial.warning);
  const [projects, setProjects] = useState<
    ScenarioNodeProjectListResponse["projects"]
  >([]);
  const [listing, setListing] = useState(false);

  const publish = (next: SavedScenarioDraft): void => {
    const owned = { ...next, writerId: writerId.current };
    current.current = owned;
    persistNeeded.current = true;
    setDraft(owned);
  };
  useLayoutEffect(() => {
    alive.current = true;
    if (actor.current !== actorId) {
      actor.current = actorId;
      writerId.current = crypto.randomUUID();
      const next = loadSavedScenarioDraft(actorId);
      current.current = next.draft;
      setDraft(next.draft);
      setLocalWarning(next.warning);
      setError(null);
      setProjects([]);
      setBusy(false);
      persistNeeded.current = false;
    }
    if (actorId) claimScenarioDraft(actorId, current.current, writerId.current);
    return () => {
      if (actorId && actor.current === actorId && persistNeeded.current)
        saveScenarioDraft(actorId, current.current);
      alive.current = false;
      pending.current?.abort();
      pending.current = null;
      listRequest.current?.abort();
      listRequest.current = null;
    };
  }, [actorId]);

  useEffect(() => {
    if (!persistNeeded.current || !actorId) return;
    const timer = setTimeout(() => {
      if (!alive.current || actor.current !== actorId) return;
      if (saveScenarioDraft(actorId, current.current)) setLocalWarning(null);
      else
        setLocalWarning(
          "다른 탭의 복구본 또는 저장 공간 때문에 로컬 저장을 완료하지 못했어요. 서버 저장 또는 JSON 다운로드로 현재 원고를 보관해 주세요."
        );
      persistNeeded.current = false;
    }, 250);
    return () => clearTimeout(timer);
  }, [actorId, draft]);

  const refresh = useCallback(async (): Promise<void> => {
    if (!actorId) return;
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setListing(true);
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await api.list(controller.signal);
      if (
        alive.current &&
        actor.current === actorId &&
        !controller.signal.aborted &&
        listRequest.current === controller
      )
        setProjects(response.projects);
    } catch (cause) {
      if (
        alive.current &&
        actor.current === actorId &&
        !controller.signal.aborted
      )
        setError(
          cause instanceof Error
            ? cause.message
            : "서버 작품 목록을 읽지 못했어요."
        );
    } finally {
      clearTimeout(timer);
      if (
        alive.current &&
        actor.current === actorId &&
        listRequest.current === controller
      ) {
        listRequest.current = null;
        setListing(false);
      }
    }
  }, [actorId, api]);
  useEffect(() => {
    void refresh();
    return () => listRequest.current?.abort();
  }, [refresh]);

  useEffect(() => {
    const flush = (): void => {
      if (actorId && actor.current === actorId && persistNeeded.current)
        saveScenarioDraft(actorId, current.current);
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [actorId]);

  const edit = (graph: ScenarioNodeGraphDocument): boolean => {
    const parsed = scenarioNodeGraphDocumentSchema.safeParse(graph);
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? "원고 형식이 올바르지 않아요."
      );
      return false;
    }
    const revision =
      current.current.graph.projectId === graph.projectId
        ? current.current.revision
        : 0;
    publish({ version: 1, graph: parsed.data, revision, dirty: true });
    setError(null);
    return true;
  };
  const cancel = (): void => {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setError(
      "저장 요청을 중단했어요. 서버 반영 여부는 작품 목록에서 확인할 수 있어요."
    );
  };
  const run = async <T>(
    operation: (signal: AbortSignal) => Promise<T>
  ): Promise<T | null> => {
    if (!actorId || pending.current) return null;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    const timer = setTimeout(
      () =>
        controller.abort(
          new DOMException("서버 응답 시간이 초과되었어요.", "TimeoutError")
        ),
      30_000
    );
    try {
      const result = await operation(controller.signal);
      return alive.current &&
        actor.current === actorId &&
        !controller.signal.aborted
        ? result
        : null;
    } catch (cause) {
      if (
        alive.current &&
        actor.current === actorId &&
        (!controller.signal.aborted ||
          controller.signal.reason?.name === "TimeoutError")
      )
        setError(
          cause instanceof Error
            ? cause.message
            : "저장 요청을 처리하지 못했어요. 현재 원고는 보존했어요."
        );
      return null;
    } finally {
      clearTimeout(timer);
      if (
        alive.current &&
        actor.current === actorId &&
        pending.current === controller
      ) {
        pending.current = null;
        setBusy(false);
      }
    }
  };
  const save = async (): Promise<boolean> => {
    const submitted = current.current;
    const response = await run((signal) =>
      api.save(submitted.graph, submitted.revision, signal)
    );
    if (
      !response ||
      current.current.graph.projectId !== submitted.graph.projectId
    )
      return false;
    publish({
      ...current.current,
      revision: response.revision,
      dirty:
        JSON.stringify(current.current.graph) !==
        JSON.stringify(submitted.graph),
    });
    void refresh();
    return true;
  };
  const load = async (
    projectId: string
  ): Promise<ScenarioNodeGraphDocument | null> => {
    const before = current.current;
    const response = await run((signal) => api.load(projectId, signal));
    if (!response) return null;
    if (current.current !== before) {
      setError("불러오는 동안 원고가 바뀌어 현재 편집본을 유지했어요.");
      return null;
    }
    publish({
      version: 1,
      graph: response.graph,
      revision: response.revision,
      dirty: false,
    });
    return response.graph;
  };
  const copy = (): ScenarioNodeGraphDocument => {
    const graph = {
      ...current.current.graph,
      projectId: crypto.randomUUID(),
      title: `${current.current.graph.title.slice(0, 110)} 사본`,
    };
    edit(graph);
    return graph;
  };
  return {
    graph: draft.graph,
    revision: draft.revision,
    dirty: draft.dirty,
    busy,
    error,
    localWarning,
    projects,
    listing,
    edit,
    save,
    load,
    copy,
    refresh,
    cancel,
    clearError: () => setError(null),
  };
}
