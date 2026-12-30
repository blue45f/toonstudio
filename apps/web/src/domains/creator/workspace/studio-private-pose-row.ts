import { useSyncExternalStore } from "react";

import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { StudioLocalDatabase } from "./local-database";
import { getAuthUserId, subscribeAuthSession } from "@/platform/auth-session-bridge";

export interface StudioPoseAccount {
  readonly userId: string | null;
  readonly generation: number;
  readonly isCurrent: () => boolean;
  readonly check: () => void;
}

// 프로필 갱신은 편집을 유지한다. 로그아웃 후 같은 계정으로 돌아와도 이전 작업은 끝낸다.
let generation = 0;
let current: StudioPoseAccount | undefined;
subscribeAuthSession(session => {
  if (current?.userId !== (session?.user.id ?? null)) current = undefined;
});

export function readStudioPoseAccount(): StudioPoseAccount {
  const userId = getAuthUserId();
  if (current?.userId === userId) return current;
  const account: StudioPoseAccount = {
    userId,
    generation: ++generation,
    isCurrent: () => getAuthUserId() === userId && current === account,
    check() {
      if (!account.isCurrent()) throw new DOMException("계정이 바뀌어 포즈 작업을 중단했어요.", "AbortError");
    },
  };
  current = account;
  return account;
}

export function useStudioPoseAccount(): StudioPoseAccount {
  return useSyncExternalStore(subscribeAuthSession, readStudioPoseAccount, readStudioPoseAccount);
}

/** 이전의 소유자 없는 키는 그대로 두고, 새 비로그인 자료도 별도 칸을 쓴다. */
export function studioPoseRowKey(base: string, account = readStudioPoseAccount()): string {
  return `${base}/${JSON.stringify(account.userId)}`;
}

export class StudioPoseRowConflict extends Error {
  readonly code = "conflict";
  constructor() {
    super("다른 창에서 포즈를 변경했어요. 현재 작업을 내보낸 뒤 다시 열어 주세요.");
  }
}

/** 창마다 자신이 직접 읽거나 저장한 원문만 교체한다. 다른 창의 삭제를 재시도로 되돌리지 않는다. */
export function createStudioPrivatePoseRow(
  acquireDatabase: () => Promise<StudioLocalDatabase>,
  namespace: string,
  base: string,
) {
  const account = readStudioPoseAccount();
  const key = studioPoseRowKey(base, account);
  let observed: string | null = null;
  let conflicted = false;
  let tail = Promise.resolve();

  function enqueue<T>(operation: (database: StudioLocalDatabase) => Promise<T>): Promise<T> {
    const result = tail.then(async () => {
      account.check();
      const database = await acquireDatabase();
      account.check();
      return operation(database);
    });
    tail = result.then(() => undefined, () => undefined);
    return result;
  }

  return {
    load<T>(parse: (raw: string | null) => T) {
      return enqueue(async database => {
        const raw = await database.kvGet(namespace, key);
        account.check();
        const value = parse(raw);
        observed = raw;
        conflicted = false;
        return value;
      });
    },
    checkSnapshot() {
      return enqueue(async database => {
        const raw = await database.kvGet(namespace, key);
        account.check();
        if (conflicted || raw !== observed) {
          conflicted = true;
          throw new StudioPoseRowConflict();
        }
      });
    },
    save(raw: string) {
      return enqueue(async database => {
        if (conflicted) throw new StudioPoseRowConflict();
        const committed = await requireStudioAtomicKeyValueDatabase(database).kvCompareAndSet(namespace, key, observed, raw);
        account.check();
        if (!committed) {
          conflicted = true;
          throw new StudioPoseRowConflict();
        }
        observed = raw;
      });
    },
  };
}
