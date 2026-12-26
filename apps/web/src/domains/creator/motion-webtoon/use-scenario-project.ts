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
  defaultScenarioDraft,
  importLegacyScenarioDraft,
  loadSavedScenarioDraft,
  saveScenarioDraft,
  type SavedScenarioDraft,
  type ScenarioDraftStorageReceipt,
} from "./scenario-node-storage";

import { scenarioStorageFailureMessage } from "./scenario-storage-error";
import { useScenarioDeviceScope, type ScenarioDeviceGuard } from "./scenario-device-store";
import { restoreScenarioRecoveryCandidate, preserveActiveScenarioDraft, type ScenarioRecoveryPreview } from "./scenario-storage-recovery";
import { savedScenarioDraftSchema } from "./scenario-storage-contract";

const defaultApi = createScenarioNodeApiClient();
const LOCAL_SAVE_FAILED = "기기 저장을 완료하지 못했어요. 현재 편집본은 유지했으며 서버 저장 또는 JSON 다운로드로 보관해 주세요.";
const RECOVERED_PENDING_DRAFT = "이 계정의 저장 미확정 편집본을 복구했어요. 기기 저장 확인 전까지 현재 원고를 유지해요.";
type PendingDraft = { readonly draft: SavedScenarioDraft; readonly warning: string | null };
type UnconfirmedLocalWrite = { readonly draft: SavedScenarioDraft; readonly before: ScenarioDraftStorageReceipt | null };

export function useScenarioProject(
  actorId: string | null,
  api: ScenarioNodeApiClient = defaultApi
) {
  const { epoch: deviceEpoch, capture: captureDeviceScope } = useScenarioDeviceScope(actorId);
  const [draft, setDraft] = useState(defaultScenarioDraft);
  const current = useRef(draft);
  const writerId = useRef<string>(crypto.randomUUID());
  const ownedScope = useRef(deviceEpoch);
  const actor = useRef(actorId);
  const alive = useRef(true);
  const pending = useRef<AbortController | null>(null);
  const listRequest = useRef<AbortController | null>(null);
  const persistNeeded = useRef(false);
  const seasonTransition = useRef(false);
  const [switchingSeason, setSwitchingSeason] = useState(false);
  const hydrated = useRef(actorId === null);
  const persistQueue = useRef<Promise<void> | null>(null);
  const storageReceipt = useRef<ScenarioDraftStorageReceipt | null>(null);
  const unconfirmedWrite = useRef<UnconfirmedLocalWrite | null>(null);
  const queuedSnapshots = useRef(new Set<SavedScenarioDraft>());
  // 화면 수명 안의 복구 후보이며, SQLite 확인 전에는 저장 성공으로 취급하지 않는다.
  const pendingDrafts = useRef(new Map<string | null, PendingDraft>());
  const [hydrating, setHydrating] = useState(actorId !== null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localWarning, setLocalWarning] = useState<string | null>(null);
  const [localSaving, setLocalSaving] = useState(false);
  const [localSaved, setLocalSaved] = useState(false);
  const [projects, setProjects] = useState<ScenarioNodeProjectListResponse["projects"]>([]);
  const [listing, setListing] = useState(false);

  const publish = (next: SavedScenarioDraft): void => {
    const owned = { ...next, writerId: writerId.current };
    current.current = owned;
    persistNeeded.current = true;
    pendingDrafts.current.set(actorId, { draft: owned, warning: null });
    setDraft(owned);
    setLocalSaved(false);
    queueLocalSave(owned, captureDeviceScope());
  };
  // 자동 저장과 회차 전환 모두 같은 영수증으로 쓰고 SQLite 재조회로만 성공을 확정한다.
  const saveAndConfirm = useCallback(async (
    snapshot: SavedScenarioDraft, scope: ScenarioDeviceGuard, valid: ScenarioDeviceGuard = scope,
  ): Promise<boolean> => {
    if (!actorId || !valid()) return false;
    const confirm = async (issued: UnconfirmedLocalWrite): Promise<{ readonly settled: boolean; readonly committed: boolean }> => {
      // 다음 쓰기에 넘길 영수증의 수명은 계정·화면 세대에 묶고 이번 전환의 원고 검사는 따로 한다.
      const observed = await loadSavedScenarioDraft(actorId, scope);
      if (!valid() || observed.warning || observed.blocked || !observed.receipt) return { settled: false, committed: false };
      const committed = JSON.stringify(observed.draft) === JSON.stringify(savedScenarioDraftSchema.parse(issued.draft));
      const unchanged = observed.receipt.raw === (issued.before?.raw ?? null);
      if (!committed && !unchanged) return { settled: false, committed: false };
      storageReceipt.current = observed.receipt;
      if (unconfirmedWrite.current === issued) unconfirmedWrite.current = null;
      return { settled: true, committed };
    };
    // ACK와 확인 읽기가 모두 실패했어도 마지막 제출만 대조한다. 다른 탭의 새 원고는 채택하지 않는다.
    const unresolved = unconfirmedWrite.current;
    if (unresolved && !(await confirm(unresolved)).settled) return false;
    if (!valid()) return false;
    const issued = { draft: snapshot, before: storageReceipt.current };
    unconfirmedWrite.current = issued;
    await saveScenarioDraft(actorId, snapshot, valid, issued.before);
    return (await confirm(issued)).committed;
  }, [actorId]);
  const queueLocalSave = useCallback((snapshot: SavedScenarioDraft, valid: ScenarioDeviceGuard): void => {
    if (!actorId || !hydrated.current || !valid() || queuedSnapshots.current.has(snapshot)) return;
    const issuedSnapshots = queuedSnapshots.current;
    issuedSnapshots.add(snapshot);
    const write = async (): Promise<void> => {
      if (!valid()) return;
      setLocalSaving(true);
      let failure: unknown = null;
      const saved = await saveAndConfirm(snapshot, valid).catch((cause: unknown) => {
        failure = cause;
        return false;
      });
      if (!valid() || current.current !== snapshot) return;
      if (saved) {
        persistNeeded.current = false;
        pendingDrafts.current.delete(actorId);
        setLocalWarning(null);
        setLocalSaved(true);
      } else {
        const warning = scenarioStorageFailureMessage(failure, "draft", LOCAL_SAVE_FAILED);
        pendingDrafts.current.set(actorId, { draft: snapshot, warning });
        setLocalWarning(warning);
        setLocalSaved(false);
      }
      setLocalSaving(false);
    };
    // 첫 편집은 즉시 저장을 시작하고, ACK 대기 중 후속 편집은 같은 큐에서 순서대로 처리한다.
    const writing = persistQueue.current ? persistQueue.current.then(write) : write();
    const settled = writing.finally(() => {
      issuedSnapshots.delete(snapshot);
      if (persistQueue.current === settled) persistQueue.current = null;
    });
    persistQueue.current = settled;
  }, [actorId, saveAndConfirm]);
  useLayoutEffect(() => {
    alive.current = true;
    ownedScope.current = deviceEpoch;
    const valid = captureDeviceScope();
    let active = true;
    const stillCurrent = () => active && valid();
    const recovered = pendingDrafts.current.get(actorId);
    writerId.current = recovered?.draft.writerId ?? crypto.randomUUID();
    persistQueue.current = null;
    seasonTransition.current = false; setSwitchingSeason(false);
    storageReceipt.current = null;
    unconfirmedWrite.current = null;
    queuedSnapshots.current = new Set();
    if (actor.current !== actorId) {
      actor.current = actorId;
      current.current = defaultScenarioDraft();
      setError(null); setProjects([]); setBusy(false);
    }
    if (recovered) current.current = recovered.draft;
    setDraft(current.current);
    persistNeeded.current = Boolean(recovered);
    setLocalWarning(recovered ? recovered.warning ?? RECOVERED_PENDING_DRAFT : null);
    setLocalSaving(false);
    setLocalSaved(false);
    hydrated.current = actorId === null;
    setHydrating(!hydrated.current);
    const before = current.current;
    if (actorId) {
      void (async () => {
        const loaded = await loadSavedScenarioDraft(actorId, stillCurrent);
        if (!stillCurrent() || current.current !== before) return;
        storageReceipt.current = loaded.receipt;
        if (loaded.blocked) {
          if (!recovered) { current.current = loaded.draft; setDraft(loaded.draft); }
          setLocalWarning(loaded.warning);
          hydrated.current = false;
          return;
        }
        if (recovered) {
          // 이전 세대의 ACK를 새 화면에 적용하지 않고, 현재 세대의 실제 읽기로만 완료를 확인한다.
          if (!loaded.warning && JSON.stringify(loaded.draft) === JSON.stringify(recovered.draft)) {
            persistNeeded.current = false;
            pendingDrafts.current.delete(actorId);
            setLocalWarning(null);
            setLocalSaved(true);
          } else if (loaded.warning) setLocalWarning(`${RECOVERED_PENDING_DRAFT} ${loaded.warning}`);
        } else if (loaded.warning) setLocalWarning(loaded.warning);
        else {
          const claimed = await claimScenarioDraft(actorId, loaded.draft, writerId.current, stillCurrent, loaded.receipt);
          if (!stillCurrent() || current.current !== before) return;
          current.current = { ...loaded.draft, writerId: writerId.current };
          setDraft(current.current);
          if (!claimed) {
            setLocalWarning("다른 화면이 원고를 먼저 인수했어요. 현재 본문을 보존했으니 기기 저장을 다시 확인해 주세요.");
            hydrated.current = false;
            return;
          }
          if (loaded.receipt?.raw !== null) {
            const acknowledged = await loadSavedScenarioDraft(actorId, stillCurrent);
            if (!stillCurrent()) return;
            if (acknowledged.warning || acknowledged.blocked || JSON.stringify(acknowledged.draft)
              !== JSON.stringify(savedScenarioDraftSchema.parse(current.current))) {
              setLocalWarning("원고의 쓰기 소유가 바뀌었어요. 현재 본문을 보존하고 편집을 멈췄어요.");
              hydrated.current = false;
              return;
            }
            storageReceipt.current = acknowledged.receipt;
          }
          setLocalWarning(null);
          // 기기에 이미 있던 원고만 저장됨으로 표시한다. writerId가 없는 기본 원고는 아직 저장된 적이 없다.
          setLocalSaved(loaded.draft.writerId !== undefined);
        }
        if (stillCurrent()) hydrated.current = true;
      })().catch((cause: unknown) => {
        if (stillCurrent()) setLocalWarning(scenarioStorageFailureMessage(cause, "draft",
          "기기 복구본을 읽지 못해 편집과 저장을 잠시 멈췄어요. 기존 원고를 보존했으며 다시 확인할 수 있어요."));
      }).finally(() => {
        if (stillCurrent()) setHydrating(false);
      });
    }
    return () => {
      active = false;
      alive.current = false;
      pending.current?.abort(); pending.current = null;
      listRequest.current?.abort(); listRequest.current = null;
    };
  }, [actorId, deviceEpoch, captureDeviceScope, restoreAttempt]);

  useEffect(() => {
    if (persistNeeded.current && actorId && !hydrating) queueLocalSave(current.current, captureDeviceScope());
  }, [actorId, draft, hydrating, captureDeviceScope, queueLocalSave]);

  const restoreDevice = async (preview: ScenarioRecoveryPreview): Promise<ScenarioNodeGraphDocument | null> => {
    const valid = captureDeviceScope();
    if (!actorId || !valid() || pending.current || hydrating || seasonTransition.current) return null;
    if (persistNeeded.current) { setLocalWarning("현재 편집본의 저장을 먼저 확인하거나 JSON으로 내려받아 주세요. 복구 원본은 보존돼요."); return null; }
    const before = current.current;
    const resumeReady = hydrated.current;
    const stillCurrent = () => valid() && current.current === before;
    hydrated.current = false; setHydrating(true);
    try {
      const restored = await restoreScenarioRecoveryCandidate(actorId, preview, writerId.current, stillCurrent);
      if (!stillCurrent()) return null;
      const acknowledged = await loadSavedScenarioDraft(actorId, valid);
      if (!stillCurrent()) return null;
      if (acknowledged.warning || acknowledged.blocked || JSON.stringify(acknowledged.draft) !== JSON.stringify(restored)) {
        throw new Error("복구한 원고의 저장 상태가 바뀌었어요. 현재 편집과 복구 사본은 보존했어요.");
      }
      storageReceipt.current = acknowledged.receipt;
      current.current = restored; setDraft(restored);
      persistNeeded.current = false; pendingDrafts.current.delete(actorId);
      hydrated.current = true; setLocalWarning(null); setError(null); setLocalSaved(true);
      return restored.graph;
    } catch (cause) {
      if (valid()) {
        if (current.current === before) {
          try {
            const latest = await loadSavedScenarioDraft(actorId, valid);
            if (valid() && current.current === before && !latest.warning && !latest.blocked
              && JSON.stringify(latest.draft.graph) === JSON.stringify(before.graph)
              && latest.receipt?.raw === storageReceipt.current?.raw
              && latest.receipt?.actorId === storageReceipt.current?.actorId) {
              storageReceipt.current = latest.receipt;
              hydrated.current = resumeReady;
            }
          } catch { /* 저장 결과를 확인하지 못하면 편집을 재개하지 않는다. */ }
        }
        setLocalWarning(scenarioStorageFailureMessage(cause, "draft",
          cause instanceof Error && !/Worker|Sqlite|OPFS/u.test(cause.message)
            ? cause.message : "원고 복구를 확인하지 못했어요. 두 원본을 보존했어요."));
      }
      return null;
    } finally { if (valid()) setHydrating(false); }
  };

  const importLegacy = async (): Promise<boolean> => {
    const valid = captureDeviceScope();
    if (!actorId || !hydrated.current || pending.current || !valid() || seasonTransition.current) return false;
    if (persistNeeded.current) { setLocalWarning("현재 편집본을 보존했어요. 이전 기기 원고로 덮어쓰지 않았어요."); return false; }
    const before = current.current;
    hydrated.current = false; setHydrating(true);
    let canResume = false;
    try {
      if (!await importLegacyScenarioDraft(actorId, valid)) {
        canResume = true;
        if (valid()) setLocalWarning("이미 기기에 저장된 원고가 있거나 가져올 이전 원고가 없어요.");
        return false;
      }
      const loaded = await loadSavedScenarioDraft(actorId, valid);
      if (!valid() || current.current !== before) return false;
      if (loaded.warning) { setLocalWarning(loaded.warning); return false; }
      const claimed = await claimScenarioDraft(actorId, loaded.draft, writerId.current, valid, loaded.receipt);
      if (!valid() || current.current !== before) return false;
      if (!claimed) { setLocalWarning("가져온 원고의 저장 상태를 확인하지 못했어요. 현재 본문은 보존했으며 기기 저장을 다시 확인해 주세요."); return false; }
      const acknowledged = await loadSavedScenarioDraft(actorId, valid);
      if (!valid() || current.current !== before) return false;
      if (acknowledged.warning || acknowledged.blocked || JSON.stringify(acknowledged.draft)
        !== JSON.stringify(savedScenarioDraftSchema.parse({ ...loaded.draft, writerId: writerId.current }))) {
        setLocalWarning("가져온 원고를 다른 화면이 변경했어요. 현재 본문을 보존했어요."); return false;
      }
      storageReceipt.current = acknowledged.receipt;
      current.current = { ...loaded.draft, writerId: writerId.current };
      setDraft(current.current); setLocalWarning(null); setLocalSaved(true);
      canResume = true;
      return true;
    } catch (cause) {
      if (valid()) setLocalWarning(scenarioStorageFailureMessage(cause, "draft", "이전 원고를 가져오지 못했어요. 원문은 보존했어요."));
      return false;
    } finally { if (valid()) { hydrated.current = canResume; setHydrating(false); } }
  };

  const refresh = useCallback(async (): Promise<void> => {
    if (!actorId) return;
    const scopeCurrent = captureDeviceScope();
    if (!scopeCurrent()) return;
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setListing(true);
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await api.list(controller.signal);
      if (
        alive.current && scopeCurrent() &&
        actor.current === actorId &&
        !controller.signal.aborted &&
        listRequest.current === controller
      )
        setProjects(response.projects);
    } catch (cause) {
      if (
        alive.current && scopeCurrent() &&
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
        alive.current && scopeCurrent() &&
        actor.current === actorId &&
        listRequest.current === controller
      ) {
        listRequest.current = null;
        setListing(false);
      }
    }
  }, [actorId, api, captureDeviceScope]);
  useEffect(() => {
    void refresh();
    return () => listRequest.current?.abort();
  }, [refresh]);

  useEffect(() => {
    const flush = (): void => {
      if (actorId && actor.current === actorId && persistNeeded.current)
        queueLocalSave(current.current, captureDeviceScope());
    };
    const protectPending = (event: BeforeUnloadEvent): void => {
      if (!actorId || !persistNeeded.current) return;
      event.preventDefault(); event.returnValue = "";
    };
    const flushWhenHidden = (): void => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    window.addEventListener("blur", flush);
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("beforeunload", protectPending);
    return () => {
      window.removeEventListener("pagehide", flush); window.removeEventListener("blur", flush);
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("beforeunload", protectPending);
    };
  }, [actorId, queueLocalSave, captureDeviceScope]);

  const prepareEdit = (graph: ScenarioNodeGraphDocument, restore?: Pick<SavedScenarioDraft, "revision" | "dirty">): SavedScenarioDraft | null => {
    if (!captureDeviceScope()()) return null;
    if (!hydrated.current) { setError("기기 원고를 읽는 동안에는 편집을 잠시 기다려 주세요."); return null; }
    const parsed = scenarioNodeGraphDocumentSchema.safeParse(graph);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "원고 형식이 올바르지 않아요.");
      return null;
    }
    const sameProject = current.current.graph.projectId === parsed.data.projectId;
    if (actorId && !sameProject && persistNeeded.current) {
      setError("현재 기기 원고의 저장을 확인한 뒤 다른 작품으로 바꿔 주세요.");
      return null;
    }
    const revision = sameProject ? current.current.revision : 0;
    return { version: 1, graph: parsed.data, revision: restore?.revision ?? revision, dirty: restore?.dirty ?? true };
  };
  const edit = (graph: ScenarioNodeGraphDocument): boolean => {
    if (seasonTransition.current) return false;
    const next = prepareEdit(graph);
    if (!next) return false;
    publish(next);
    setError(null);
    return true;
  };
  const applySeasonEpisode = async (
    graph: ScenarioNodeGraphDocument, restore?: Pick<SavedScenarioDraft, "revision" | "dirty">,
  ): Promise<boolean> => {
    const valid = captureDeviceScope();
    const before = current.current;
    if (!valid() || !hydrated.current || pending.current || seasonTransition.current || before !== draft) return false;
    const stillCurrent = () => valid() && current.current === before;
    seasonTransition.current = true;
    setSwitchingSeason(true);
    try {
      // 회차마다 작품 ID가 달라진다. 이전 편집의 쓰기와 확인 읽기가 끝나기 전에는 교체하지 않는다.
      if (persistQueue.current) await persistQueue.current;
      if (!stillCurrent()) return false;
      if (actorId && persistNeeded.current) {
        setError("현재 원고의 기기 저장을 확인한 뒤 회차를 다시 선택해 주세요.");
        return false;
      }
      const next = prepareEdit(graph, restore);
      if (!next) return false;
      if (actorId) {
        const owned = { ...next, writerId: writerId.current };
        // 작품 ID가 다르면 saveScenarioDraft가 이전 원고를 보존한다. 같은 회차 재수신도 사본을 남긴다.
        if (before.graph.projectId === next.graph.projectId) await preserveActiveScenarioDraft(actorId, stillCurrent);
        if (!await saveAndConfirm(owned, valid, stillCurrent)) {
          if (stillCurrent()) setError("회차의 기기 저장을 확인하지 못했어요. 현재 원고는 유지했으니 다시 시도해 주세요.");
          return false;
        }
        if (!stillCurrent()) return false;
        current.current = owned;
        setDraft(owned);
        setLocalWarning(null);
      } else publish(next);
      setError(null);
      return true;
    } catch (cause) {
      if (stillCurrent()) setError(cause instanceof Error ? cause.message : "기기 저장을 확인하지 못해 현재 원고를 유지했어요.");
      return false;
    } finally {
      if (valid()) { seasonTransition.current = false; setSwitchingSeason(false); }
    }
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
    if (!actorId || pending.current || !hydrated.current || seasonTransition.current) return null;
    const scopeCurrent = captureDeviceScope();
    if (!scopeCurrent()) return null;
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
      return alive.current && scopeCurrent() &&
        actor.current === actorId &&
        !controller.signal.aborted
        ? result
        : null;
    } catch (cause) {
      if (
        alive.current && scopeCurrent() &&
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
        alive.current && scopeCurrent() &&
        actor.current === actorId &&
        pending.current === controller
      ) {
        pending.current = null;
        setBusy(false);
      }
    }
  };
  const save = async (): Promise<boolean> => {
    const valid = captureDeviceScope();
    const submitted = current.current;
    const response = await run((signal) =>
      api.save(submitted.graph, submitted.revision, signal)
    );
    if (
      !response || !valid() ||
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
    const valid = captureDeviceScope();
    const before = current.current;
    if (persistQueue.current) await persistQueue.current;
    if (!valid()) return null;
    if (current.current !== before) { setError("불러오는 동안 원고가 바뀌어 현재 편집본을 유지했어요."); return null; }
    if (persistNeeded.current) { setError("현재 원고의 기기 저장을 확인한 뒤 다른 작품을 열어 주세요."); return null; }
    const response = await run((signal) => api.load(projectId, signal));
    if (!response || !valid() || seasonTransition.current) return null;
    if (current.current !== before) {
      setError("불러오는 동안 원고가 바뀌어 현재 편집본을 유지했어요.");
      return null;
    }
    try {
      if (actorId) await preserveActiveScenarioDraft(actorId, () => valid() && current.current === before);
    } catch (cause) {
      if (valid()) setError(cause instanceof Error ? cause.message : "현재 원고의 복구 사본을 보관하지 못했어요.");
      return null;
    }
    if (!valid() || current.current !== before || seasonTransition.current) return null;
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
    if (!edit(graph)) throw new Error("원고를 읽는 동안에는 사본을 만들 수 없어요.");
    return graph;
  };
  return {
    scopeCurrent: ownedScope.current === deviceEpoch,
    graph: draft.graph,
    revision: draft.revision,
    dirty: draft.dirty,
    busy: busy || hydrating || switchingSeason,
    switchingSeason,
    hydrating,
    ready: hydrated.current,
    error,
    localWarning: [localWarning, [...pendingDrafts.current.keys()].some((pendingActor) => pendingActor !== actorId)
      ? "다른 계정에 저장을 확인하지 못한 편집본이 있어요. 해당 계정으로 돌아가 원고를 복구하고 저장을 확인해 주세요." : null].filter(Boolean).join(" ") || null,
    localSaving,
    localSaved,
    projects,
    listing,
    edit,
    applySeasonEpisode,
    save,
    load,
    copy,
    refresh,
    cancel,
    importLegacy,
    restoreDevice,
    retryLocal: () => {
      if (!captureDeviceScope()() || seasonTransition.current) return;
      if (persistNeeded.current && hydrated.current) queueLocalSave(current.current, captureDeviceScope());
      else setRestoreAttempt((attempt) => attempt + 1);
    },
    clearError: () => setError(null),
  };
}
