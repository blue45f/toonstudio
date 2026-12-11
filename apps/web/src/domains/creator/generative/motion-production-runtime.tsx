import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";
import { motionScope } from "./motion-production-contract";
import { createMotionProductionManager, type MotionProductionSnapshot } from "./motion-production-manager";
import { motionProductionRepository } from "./motion-production-store";
import { MotionProductionContext } from "./motion-production-context";
import type { MotionWorkflowExecutionState, MotionWorkflowJobReference } from "./motion-workflow-execution";

const EMPTY: MotionProductionSnapshot = { ready: false, busy: false, jobs: [], error: "" };
const getEmpty = () => EMPTY;
const noSubscribe = () => () => undefined;
function subscribeAuth(listener: () => void) {
  const changed = () => listener();
  authListeners.add(changed);
  return () => { authListeners.delete(changed); };
}
interface Props { readonly ownerId: string; readonly projectId: string; readonly children: ReactNode }
/** 탭 사이에는 같은 실행기 하나를 공유하고 인증 세대가 바뀌면 키·대기 화면을 분리한다. */
export function MotionProductionRuntimeProvider(props: Props) {
  const revision = useSyncExternalStore(subscribeAuth, getAuthSessionRevision, getAuthSessionRevision);
  return <RuntimeSession key={JSON.stringify([props.ownerId, props.projectId, revision])} {...props} revision={revision} />;
}
function RuntimeSession({ ownerId, projectId, revision, children }: Props & { readonly revision: number }) {
  const [connection, setConnection] = useState({ key: "", epoch: 0 });
  const apiKey = connection.key;
  const setApiKey = useCallback((key: string) => setConnection((previous) => previous.key === key ? previous : { key, epoch: previous.epoch + 1 }), []);
  const activeConnection = useRef(connection); activeConnection.current = connection;
  const scope = useMemo(() => { try { return apiKey ? motionScope(ownerId, projectId, apiKey) : null; } catch { return null; } }, [ownerId, projectId, apiKey]);
  const activeScope = useRef(scope); activeScope.current = scope;
  const mounted = useRef(true);
  const current = useCallback(() => mounted.current && scope !== null && activeScope.current === scope
    && activeConnection.current === connection && getAuthUserId() === ownerId && getAuthSessionRevision() === revision, [ownerId, revision, scope, connection]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const manager = useMemo(() => scope ? createMotionProductionManager({ ownerId, scope, apiKey, isCurrent: current }) : null, [ownerId, scope, apiKey, current]);
  const state = useSyncExternalStore(manager?.subscribe ?? noSubscribe, manager?.getSnapshot ?? getEmpty, getEmpty);
  useEffect(() => { void manager?.initialize(); return () => manager?.dispose(); }, [manager]);
  const referenceReadSequence = useRef(0);
  const [referenceState, setReferenceState] = useState<{ scope: string | null; epoch: number; ready: boolean; values: readonly MotionWorkflowJobReference[]; error: string }>({ scope: null, epoch: -1, ready: false, values: [], error: "" });
  const readWorkflowState = useCallback(async (): Promise<MotionWorkflowExecutionState> => {
    if (!scope || !current()) throw new DOMException("Aborted", "AbortError");
    const sequence = ++referenceReadSequence.current;
    const latest = () => current() && sequence === referenceReadSequence.current;
    try {
      const references = await motionProductionRepository.listWorkflowReferences(scope);
      if (!latest()) throw new DOMException("Aborted", "AbortError");
      const jobs = await motionProductionRepository.list(scope);
      if (!latest()) throw new DOMException("Aborted", "AbortError");
      setReferenceState({ scope, epoch: connection.epoch, ready: true, values: references, error: "" });
      return { scope, jobs, references };
    } catch (cause) {
      if (!latest()) throw new DOMException("Aborted", "AbortError");
      setReferenceState({ scope, epoch: connection.epoch, ready: false, values: [], error: "흐름의 실행 연결을 읽지 못했어요. 기존 기록을 보존했으니 다시 읽어 주세요." });
      throw cause;
    }
  }, [scope, current, connection.epoch]);
  const reloadReferences = useCallback(async () => {
    if (!scope || !current()) return;
    try { await readWorkflowState(); }
    catch {
      // 최신 조회의 오류만 readWorkflowState에서 표시한다. 취소된 이전 조회는 조용히 끝낸다.
      return;
    }
  }, [scope, current, readWorkflowState]);
  useEffect(() => { void reloadReferences(); }, [reloadReferences]);
  const bindWorkflowReference = useCallback(async (reference: MotionWorkflowJobReference) => {
    if (!scope || !current()) throw new DOMException("Aborted", "AbortError");
    // 새 연결을 쓰기 시작하면 같은 계정·키에서 먼저 시작한 조회도 무효화한다.
    const sequence = ++referenceReadSequence.current;
    await motionProductionRepository.bindWorkflowReference(scope, reference);
    if (!current() || sequence !== referenceReadSequence.current) throw new DOMException("Aborted", "AbortError");
    await readWorkflowState();
  }, [scope, current, readWorkflowState]);
  const refresh = useCallback(async () => { await Promise.all([manager?.initialize(), reloadReferences()]); }, [manager, reloadReferences]);
  const sameReferenceSession = referenceState.scope === scope && referenceState.epoch === connection.epoch;
  const references = sameReferenceSession ? referenceState.values : [];
  return <MotionProductionContext.Provider value={{ ownerId, projectId, apiKey, setApiKey, connectionRevision: connection.epoch, scope, manager, state, current,
    references, referencesReady: sameReferenceSession && referenceState.ready,
    referencesError: sameReferenceSession ? referenceState.error : "", readWorkflowState, bindWorkflowReference, refresh }}>{children}</MotionProductionContext.Provider>;
}
