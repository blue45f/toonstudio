import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  scenarioNodeGraphDocumentSchema,
  type ScenarioNodeGraphDocument,
  type ScenarioNodeProjectListResponse,
} from "@toonstudio/contracts/scenario-node-pipeline";

import { createScenarioNodeApiClient, type ScenarioNodeApiClient } from "./scenario-node-api";
import { scenarioStorageFailureMessage, ScenarioStorageUserError } from "./scenario-storage-error";
import {
  emptyScenarioDraft, scenarioNodeStorage, ScenarioDraftConflictError,
  type SavedScenarioDraft, type ScenarioNodeStorage, type ScenarioDraftSnapshot,
} from "./scenario-node-storage";

interface LocalSession {
  readonly actorId: string | null;
  readonly writerId: string;
  readonly generations: Map<string, number>;
  latest: SavedScenarioDraft;
  editSequence: number;
  committedSequence: number;
  needsSave: boolean;
  ready: boolean;
  tail: Promise<void>;
}
const defaultApi = createScenarioNodeApiClient();
const localFailure = (cause: unknown): string => scenarioStorageFailureMessage(cause, "draft");
export function useScenarioProject(
  actorId: string | null,
  api: ScenarioNodeApiClient = defaultApi,
  storage: ScenarioNodeStorage = scenarioNodeStorage,
) {
  const [draft, setDraft] = useState<SavedScenarioDraft>(() => emptyScenarioDraft());
  const current = useRef(draft);
  const actor = useRef(actorId);
  const alive = useRef(true);
  const local = useRef<LocalSession | null>(null);
  const pending = useRef<AbortController | null>(null);
  const listRequest = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localWarning, setLocalWarning] = useState<string | null>(null);
  const [hydrating, setHydrating] = useState(Boolean(actorId));
  const [hydrationSequence, setHydrationSequence] = useState(0);
  const [localSaving, setLocalSaving] = useState(false);
  const [localSaved, setLocalSaved] = useState(false);
  const [importingLegacy, setImportingLegacy] = useState(false);
  const [projects, setProjects] = useState<ScenarioNodeProjectListResponse["projects"]>([]);
  const [listing, setListing] = useState(false);
  const visible = useCallback((session: LocalSession): boolean =>
    alive.current && local.current === session && actor.current === session.actorId, []);

  const persist = useCallback((session: LocalSession): Promise<void> => {
    if (!session.actorId || !session.ready || !session.needsSave) return session.tail;
    const savingActor = session.actorId;
    const snapshot = session.latest;
    const sequence = session.editSequence;
    if (visible(session)) setLocalSaving(true);
    const execute = async (): Promise<void> => {
      try {
        if (session.committedSequence >= sequence) return;
        let generation = session.generations.get(snapshot.graph.projectId);
        if (generation === undefined) {
          const stored = await storage.loadDraft(savingActor, snapshot.graph.projectId);
          generation = stored.storageRevision;
          session.generations.set(snapshot.graph.projectId, generation);
        }
        const receipt = await storage.saveDraft(savingActor, snapshot, generation);
        session.generations.set(snapshot.graph.projectId, receipt.storageRevision);
        if (receipt.warning === null) session.committedSequence = Math.max(session.committedSequence, sequence);
        if (session.editSequence === sequence) session.needsSave = receipt.warning !== null;
        if (visible(session) && current.current === snapshot) {
          setLocalSaved(receipt.warning === null);
          setLocalWarning(receipt.warning);
        }
      } catch (cause) {
        if (visible(session) && current.current === snapshot) {
          setLocalSaved(false);
          setLocalWarning(localFailure(cause));
        }
      } finally {
        if (visible(session) && session.editSequence === sequence) setLocalSaving(false);
      }
    };
    session.tail = session.tail.then(execute, execute);
    return session.tail;
  }, [storage, visible]);

  const publish = (next: SavedScenarioDraft): void => {
    const session = local.current;
    if (!session) return;
    const owned = { ...next, writerId: session.writerId };
    current.current = owned;
    session.latest = owned;
    session.editSequence += 1;
    session.needsSave = true;
    setLocalSaved(false);
    setDraft(owned);
  };

  useLayoutEffect(() => {
    alive.current = true;
    if (actor.current !== actorId) {
      actor.current = actorId;
      current.current = emptyScenarioDraft();
      setDraft(current.current);
      setError(null);
      setProjects([]);
      setBusy(false);
    }
    const session: LocalSession = {
      actorId, writerId: crypto.randomUUID(), generations: new Map(),
      latest: current.current, editSequence: 0, committedSequence: -1, needsSave: false, ready: !actorId, tail: Promise.resolve(),
    };
    local.current = session;
    setHydrating(Boolean(actorId));
    setImportingLegacy(false);
    setListing(false);
    setLocalSaving(false);
    setLocalSaved(false);
    setLocalWarning(null);
    if (actorId) {
      void (async () => {
        try {
          const loaded = await storage.loadDraft(actorId);
          if (!visible(session)) return;
          const owned = await storage.claimDraft(actorId, loaded, session.writerId);
          if (!visible(session)) return;
          session.generations.set(owned.draft.graph.projectId, owned.storageRevision);
          session.latest = owned.draft;
          session.ready = true;
          current.current = owned.draft;
          setDraft(owned.draft);
          setHydrationSequence((value) => value + 1);
          setLocalSaved(owned.storageRevision > 0);
          setLocalWarning(owned.warning);
        } catch (cause) {
          if (visible(session)) setLocalWarning(localFailure(cause));
        } finally {
          if (visible(session)) setHydrating(false);
        }
      })();
    }
    return () => {
      void persist(session);
      alive.current = false;
      pending.current?.abort();
      pending.current = null;
      listRequest.current?.abort();
      listRequest.current = null;
    };
  }, [actorId, storage, persist, visible]);

  useEffect(() => {
    const session = local.current;
    if (!session?.actorId || !session.ready || !session.needsSave) return;
    const timer = setTimeout(() => { if (visible(session)) void persist(session); }, 250);
    return () => clearTimeout(timer);
  }, [actorId, draft, persist, visible]);

  useEffect(() => {
    const flush = (): void => { if (local.current) void persist(local.current); };
    const guard = (event: BeforeUnloadEvent): void => {
      if (!local.current?.actorId || !local.current.needsSave) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", guard);
    };
  }, [persist]);

  const retryLocalStorage = async (): Promise<void> => {
    const session = local.current;
    if (!session?.actorId || importingLegacy) return;
    setLocalSaving(true);
    const snapshot = session.latest;
    try {
      await session.tail;
      await storage.retry();
      if (!session.ready) {
        const previous = await storage.loadDraft(session.actorId);
        if (!visible(session) || session.latest !== snapshot) return;
        if (session.editSequence === 0) {
          const owned = await storage.claimDraft(session.actorId, previous, session.writerId);
          if (!visible(session) || session.latest !== snapshot) return;
          session.latest = owned.draft;
          session.generations.set(owned.draft.graph.projectId, owned.storageRevision);
          session.ready = true;
          current.current = owned.draft;
          setDraft(owned.draft);
          setHydrationSequence((value) => value + 1);
          setLocalSaved(owned.storageRevision > 0);
          setLocalWarning(owned.warning);
          return;
        }
        if (snapshot.dirty && previous.storageRevision > 0 && previous.draft.graph.projectId !== snapshot.graph.projectId) {
          throw new ScenarioStorageUserError("기기에 다른 최근 원고가 있어 자동 교체하지 않았어요. 현재 편집을 서버나 JSON에 보관한 뒤 화면을 다시 열어 주세요.");
        }
      }
      const stored = await storage.loadDraft(session.actorId, snapshot.graph.projectId);
      if (!visible(session) || session.latest !== snapshot) return;
      if (stored.storageRevision > 0 && stored.draft.writerId !== session.writerId) throw new ScenarioDraftConflictError();
      session.generations.set(snapshot.graph.projectId, stored.storageRevision);
      session.ready = true;
      session.needsSave = true;
      await persist(session);
    } catch (cause) {
      if (visible(session)) setLocalWarning(localFailure(cause));
    } finally {
      if (visible(session)) setLocalSaving(false);
    }
  };
  const canLeave = (session: LocalSession): boolean =>
    !session.actorId || !session.needsSave || (!session.latest.dirty && session.latest.revision > 0);
  const preserveBeforeSwitch = async (session: LocalSession, before: SavedScenarioDraft): Promise<boolean> => {
    await persist(session);
    if (!visible(session) || current.current !== before) return false;
    if (canLeave(session)) return true;
    setError("현재 원고의 기기 저장을 완료하지 못해 전환하지 않았어요. 서버 저장 또는 JSON 다운로드로 먼저 보관해 주세요.");
    return false;
  };
  const importLegacyDraft = async (): Promise<ScenarioNodeGraphDocument | null> => {
    const session = local.current;
    if (!session?.actorId || hydrating || importingLegacy) return null;
    const before = current.current;
    setImportingLegacy(true);
    try {
      if (!await preserveBeforeSwitch(session, before)) return null;
      const legacy = await import("./scenario-node-legacy-import");
      const imported = legacy.readLegacyScenarioDraftForImport(session.actorId);
      if (!visible(session) || current.current !== before) return null;
      if (!imported) throw new ScenarioStorageUserError("이 계정의 이전 기기 원고가 없어요. 원고 JSON 파일로도 가져올 수 있어요.");
      const graph = {
        ...imported.graph, projectId: crypto.randomUUID(),
        title: imported.graph.title.slice(0, 110) + " 가져온 사본",
      };
      publish({ version: 1, graph, revision: 0, dirty: true });
      await persist(session);
      return visible(session) && current.current.graph.projectId === graph.projectId ? graph : null;
    } catch (cause) {
      if (visible(session)) setLocalWarning(localFailure(cause));
      return null;
    } finally {
      if (visible(session)) setImportingLegacy(false);
    }
  };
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

  const edit = (graph: ScenarioNodeGraphDocument): boolean => {
    if (hydrating) { setError("기기 원고를 불러온 뒤 편집해 주세요."); return false; }
    const session = local.current;
    if (session && current.current.graph.projectId !== graph.projectId && !canLeave(session)) {
      setError("현재 원고의 기기 저장이 끝난 뒤 새 원고를 열어 주세요. 저장 실패 시 서버나 JSON으로 먼저 보관해 주세요.");
      return false;
    }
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
    if (hydrating || importingLegacy) return false;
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
    if (hydrating || importingLegacy) return null;
    const before = current.current;
    const session = local.current;
    if (!session || !session.actorId || !await preserveBeforeSwitch(session, before)) return null;
    const response = await run((signal) => api.load(projectId, signal));
    if (!response || !visible(session)) return null;
    if (current.current !== before) {
      setError("불러오는 동안 원고가 바뀌어 현재 편집본을 유지했어요.");
      return null;
    }
    let stored: ScenarioDraftSnapshot;
    try {
      stored = await storage.loadDraft(session.actorId, projectId);
    } catch (cause) {
      if (!visible(session) || current.current !== before) return null;
      // 기기 원고를 확인할 수 없으면 쓰지 않고, 선택한 서버 원고만 세션에서 연다.
      session.ready = false;
      publish({ version: 1, graph: response.graph, revision: response.revision, dirty: false });
      setLocalWarning("기기 원고를 확인하지 못해 서버 원고를 이 화면에만 열었어요. " + localFailure(cause));
      return response.graph;
    }
    if (!visible(session) || current.current !== before) return null;
    try {
      if (stored.storageRevision > 0) {
        const owned = await storage.claimDraft(session.actorId, stored, session.writerId);
        if (!visible(session) || current.current !== before) return null;
        session.generations.set(projectId, owned.storageRevision);
        session.ready = true;
        const preserveLocal = owned.draft.revision > response.revision
          || (owned.draft.dirty && JSON.stringify(owned.draft.graph) !== JSON.stringify(response.graph));
        if (preserveLocal) {
          current.current = owned.draft;
          session.latest = owned.draft;
          session.editSequence += 1;
          session.committedSequence = session.editSequence;
          session.needsSave = false;
          setDraft(owned.draft);
          setLocalSaved(true);
          setLocalWarning("서버보다 앞서 있거나 아직 전송하지 않은 기기 원고를 열었어요. 편집을 확인한 뒤 서버에 저장해 주세요.");
          return owned.draft.graph;
        }
      } else {
        session.generations.set(projectId, 0);
        session.ready = true;
      }
    } catch (cause) {
      if (visible(session) && current.current === before) setLocalWarning(localFailure(cause));
      return null;
    }
    publish({ version: 1, graph: response.graph, revision: response.revision, dirty: false });
    return response.graph;
  };
  const copy = async (): Promise<ScenarioNodeGraphDocument | null> => {
    if (hydrating || importingLegacy) return null;
    const before = current.current;
    const session = local.current;
    if (session && !await preserveBeforeSwitch(session, before)) return null;
    const graph = {
      ...current.current.graph,
      projectId: crypto.randomUUID(),
      title: `${current.current.graph.title.slice(0, 110)} 사본`,
    };
    return edit(graph) ? graph : null;
  };
  return {
    graph: draft.graph,
    revision: draft.revision,
    dirty: draft.dirty,
    busy,
    error,
    localWarning,
    hydrating,
    hydrationSequence,
    localSaving,
    localSaved,
    importingLegacy,
    retryLocalStorage,
    importLegacyDraft,
    projects,
    listing,
    edit,
    save,
    load,
    copy,
    refresh,
    cancel,
    isCurrentGraph: (graph: ScenarioNodeGraphDocument) => current.current.graph === graph,
    clearError: () => setError(null),
  };
}
