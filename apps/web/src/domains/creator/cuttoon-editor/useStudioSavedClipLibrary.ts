import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { StudioClip } from "../workspace/clips";
import type { StudioSavedClipSqliteRepository } from "../workspace/saved-clip-sqlite-repository";
import { translateNow } from "@/shared/lib/i18n";
import { getAuthUserId, subscribeAuthSession } from "@/platform/auth-session-bridge";

type WriteResult = "durable" | "memory" | "rejected";
type Options = {
  readonly ownerId: string | null;
  readonly ownerScope: string;
  readonly documentKey: string;
  readonly ready: boolean;
  readonly open: boolean;
  readonly setError: (message: string) => void;
};
interface Session {
  readonly identity: object;
  readonly current: () => boolean;
  items: StudioClip[];
  revision: number;
  memory: boolean;
  tail: Promise<void>;
}

// 보관함은 계정 단위로 공유하되, 원고·로그인 세대가 바뀌면 이전 탭의 요청과 메모리 대체본은 폐기한다.
export function useStudioSavedClipLibrary({ ownerId, ownerScope, documentKey, ready, open, setError }: Options) {
  const [account, setAccount] = useState(() => ({ userId: getAuthUserId() }));
  const identity = useMemo(() => ({ ownerId, ownerScope, account, documentKey, ready }),
    [ownerId, ownerScope, account, documentKey, ready]);
  const active = useRef<Session | null>(null);
  const [snapshot, setSnapshot] = useState<{ identity: object; items: StudioClip[] } | null>(null);

  useLayoutEffect(() => {
    const sync = () => {
      const userId = getAuthUserId();
      // 로그아웃 직후 같은 계정이 다시 연결돼도 대기 중이던 요청과 임시 보관함을 넘기지 않는다.
      // 프로필 변경·창 전환 같은 동일 세션의 알림은 편집 중인 클립을 유지한다.
      if (active.current && !active.current.current()) active.current = null;
      setAccount(previous => previous.userId === userId ? previous : { userId });
    };
    const unsubscribe = subscribeAuthSession(sync);
    sync();
    return unsubscribe;
  }, []);

  useLayoutEffect(() => {
    setSnapshot(null);
    if (!identity.ready || identity.account.userId !== identity.ownerId || getAuthUserId() !== identity.ownerId) return;
    const session: Session = {
      identity, items: [], revision: 0, memory: false, tail: Promise.resolve(),
      current: () => active.current === session && getAuthUserId() === identity.ownerId,
    };
    active.current = session;
    return () => { active.current = null; };
  }, [identity]);

  useEffect(() => {
    const session = active.current;
    if (!open || !session?.current() || session.memory) return;
    let subscribed = true;
    let unsubscribe: (() => void) | undefined;
    const valid = () => subscribed && session.current() && !session.memory;
    const report = (cause: unknown) => {
      if (valid()) setError(translateNow("studio.hostStatus.clipStorageOpenFailed", {
        detail: cause instanceof Error ? cause.message : String(cause),
      }, "클립 보관함을 열지 못했어요. 다시 열어 주세요. {detail}"));
    };
    void import("../workspace/saved-clip-sqlite-repository").then((module) => {
      if (!valid()) return;
      const repository = module.getProductStudioSavedClipSqliteRepository(identity.ownerScope);
      const reload = async () => {
        if (!valid()) return;
        const revision = ++session.revision;
        try {
          const items = await repository.list();
          if (!valid() || revision !== session.revision) return;
          session.items = items;
          setSnapshot({ identity, items });
        } catch (cause) {
          if (revision === session.revision) report(cause);
        }
      };
      unsubscribe = repository.subscribe(() => { void reload(); });
      return reload();
    }).catch(report);
    return () => {
      subscribed = false;
      unsubscribe?.();
    };
  }, [identity, open, setError]);

  function isClipLibraryCurrent(clip?: StudioClip) {
    const session = active.current;
    return session?.identity === identity && session.current() && (!clip || session.items.includes(clip));
  }

  function commitSavedClipMutation(
    persisted: (repository: StudioSavedClipSqliteRepository) => Promise<StudioClip[]>,
    memoryUpdate: (current: readonly StudioClip[]) => StudioClip[],
  ): Promise<WriteResult> {
    const session = active.current;
    if (!session || session.identity !== identity || !session.current()) return Promise.resolve("rejected");

    function publish(current: Session, items: StudioClip[], mode: "durable" | "memory"): WriteResult {
      if (!current.current()) return "rejected";
      current.revision++;
      current.memory = mode === "memory";
      current.items = items;
      setSnapshot({ identity, items });
      return mode;
    }

    const run = async (): Promise<WriteResult> => {
      if (!session.current()) return "rejected";
      session.revision++;
      let module: typeof import("../workspace/saved-clip-sqlite-repository") | undefined;
      let storageError: unknown;
      if (!session.memory) {
        try {
          module = await import("../workspace/saved-clip-sqlite-repository");
          if (!session.current()) return "rejected";
          const repository = module.getProductStudioSavedClipSqliteRepository(identity.ownerScope);
          return publish(session, await persisted(repository), "durable");
        } catch (cause) {
          if (!session.current()) return "rejected";
          if (module && cause instanceof module.StudioSavedClipSqliteRepositoryError && cause.code !== "unavailable") {
            setError(cause.message);
            return "rejected";
          }
          storageError = cause;
        }
      }
      try {
        const next = memoryUpdate(session.items);
        if (storageError) setError(translateNow("studio.hostStatus.clipSaveFallback", {
          detail: storageError instanceof Error ? storageError.message : String(storageError),
        }, "클립을 이 탭의 메모리에만 저장했어요. 새로고침하면 사라져요. {detail}"));
        return publish(session, next, "memory");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : translateNow("studio.hostStatus.clipChangeApplyFailed", "클립 변경을 적용하지 못했어요."));
        return "rejected";
      }
    };
    const result = session.tail.then(run, run);
    session.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  return { clips: snapshot?.identity === identity ? snapshot.items : [], commitSavedClipMutation, isClipLibraryCurrent };
}
