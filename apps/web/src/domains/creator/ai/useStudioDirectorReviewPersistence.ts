import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { readDirectorDeviceDraft, saveReviewedDirectorSession } from "./studio-director-device-draft";
import { updateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import type { StudioAiComicDirectorSessionDocument, StudioAiVisualBibleDocument } from "./studio-ai-comic-director-session";

type Session = StudioAiComicDirectorSessionDocument;
const FIELDS = ["scenes", "storyText", "jobs", "stage", "status", "baseDocumentRevision"] as const;
const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const scope = (session: Session) => JSON.stringify([session.id, session.workId, session.remixSourceWorkId]);

/** 현재 편집기의 변경분만 저장하고, 장소 저장과 검수 저장을 하나의 큐로 직렬화한다. */
export function useStudioDirectorReviewPersistence({ open, session, setSession }: {
  readonly open: boolean;
  readonly session: Session;
  readonly setSession: Dispatch<SetStateAction<Session>>;
}) {
  const current = useRef({ open, session, epoch: 0 });
  if (current.current.open !== open || scope(current.current.session) !== scope(session)) current.current.epoch += 1;
  current.current = { open, session, epoch: current.current.epoch };
  const epoch = current.current.epoch;
  const context = useRef<{ epoch: number; observed: Session; persisted: Session } | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const savingBible = useRef<symbol | null>(null);
  const mounted = useRef(true);
  const [loadedEpoch, setLoadedEpoch] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const ready = open && loadedEpoch === epoch;
  const isCurrent = (issued: number) => mounted.current && current.current.open && current.current.epoch === issued;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const issued = epoch;
    const opened = current.current.session;
    setLoadedEpoch(null);
    // 닫기 직전에 시작한 저장이 끝난 다음 읽어 과거 장소로 되돌아가지 않는다.
    void queue.current.then(() => readDirectorDeviceDraft(session.id)).then(({ session: saved }) => {
      if (!active || !isCurrent(issued)) return;
      const value = current.current.session;
      if (saved && scope(saved) !== scope(value)) throw new Error("다른 작품의 제작 기준이에요.");
      const next = saved ? { ...value, visualBible: saved.visualBible, revision: Math.max(value.revision, saved.revision) } : value;
      current.current.session = next;
      // 최초 열기는 저장본의 대사나 후보를 덮지 않는다. 이후 사용자가 고친 필드만 병합한다.
      context.current = { epoch: issued, observed: { ...opened, visualBible: next.visualBible }, persisted: saved ?? next };
      setSession(next);
      setFailed(false);
      setLoadedEpoch(issued);
    }).catch(() => { if (active && isCurrent(issued)) setFailed(true); });
    return () => { active = false; };
  }, [open, session.id, epoch, readAttempt, setSession]);

  useEffect(() => {
    if (!ready) return;
    const issued = epoch;
    const scopeContext = context.current;
    if (!scopeContext || scopeContext.epoch !== issued) return;
    queue.current = queue.current.then(async () => {
      // 이미 입력한 변경은 닫기 후에도 원래 작품에 저장하고 UI 완료만 현재 화면에 알린다.
      const changed = FIELDS.filter(key => !equal(scopeContext.observed[key], session[key]));
      if (!changed.length) return;
      const patch = Object.fromEntries(changed.map(key => [key, session[key]]));
      const before = scopeContext.persisted;
      const next = { ...before, ...patch, updatedAt: session.updatedAt };
      try {
        await saveReviewedDirectorSession(before, next);
        scopeContext.persisted = next;
        scopeContext.observed = { ...scopeContext.observed, ...patch };
        if (isCurrent(issued)) setFailed(false);
      } catch { if (isCurrent(issued)) setFailed(true); }
    });
  }, [ready, epoch, session, saveAttempt]);

  async function saveBible(next: StudioAiVisualBibleDocument, expectedRevision: number): Promise<void> {
    if (!ready || !isCurrent(epoch) || savingBible.current) throw new Error("제작 기준을 확인하는 중이에요.");
    const issued = epoch;
    const scopeContext = context.current;
    if (!scopeContext || scopeContext.epoch !== issued) throw new Error("제작 기준을 불러오는 중이에요.");
    const operationKey = Symbol("bible-save");
    savingBible.current = operationKey;
    const operation = queue.current.then(async () => {
      const before = scopeContext.observed;
      if (before.visualBible.revision !== expectedRevision) throw new Error("다른 곳에서 제작 기준을 바꿨어요.");
      const changed = updateStudioAiComicDirectorSession(scopeContext.persisted, { visualBible: next, approval: null });
      await saveReviewedDirectorSession(scopeContext.persisted, changed);
      scopeContext.persisted = changed;
      scopeContext.observed = { ...scopeContext.observed, visualBible: next };
      if (!isCurrent(issued)) return;
      const latest = updateStudioAiComicDirectorSession(current.current.session, { visualBible: next, approval: null });
      current.current.session = latest;
      setSession(latest);
      setFailed(false);
    });
    queue.current = operation.catch(() => { if (isCurrent(issued)) setFailed(true); });
    try { await operation; }
    finally { if (savingBible.current === operationKey) savingBible.current = null; }
  }

  function retry() {
    if (ready) setSaveAttempt(value => value + 1);
    else setReadAttempt(value => value + 1);
  }

  return { ready, failed, retry, saveBible };
}
