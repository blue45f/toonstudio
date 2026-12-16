/**
 * 스테이징 OPFS `FileSystemSyncAccessHandle` 수명 풀.
 *
 * 활성 스트로크의 연속 `appendStaging` 배치 동안 핸들을 열어 재사용하고,
 * `removeStaging`, `close`, 오류 시점에 `flush()` 후 안전하게 닫는다.
 */

export interface OpfsSyncStagingHandle {
  flush(): void;
  close(): void;
}

const DEFAULT_MAX_OPEN_HANDLES = 16;

function flushAndCloseStagingHandle(handle: OpfsSyncStagingHandle): unknown {
  let caught: unknown = null;
  try {
    handle.flush();
  } catch (error) {
    caught = error;
  } finally {
    try {
      handle.close();
    } catch (closeError) {
      if (caught === null) caught = closeError;
    }
  }
  return caught;
}

function closeStagingHandleQuietly(handle: OpfsSyncStagingHandle): void {
  try {
    handle.close();
  } catch {
    // Error-path eviction must not mask the primary operation failure.
  }
}

export class OpfsStagingHandlePool<Handle extends OpfsSyncStagingHandle> {
  readonly #handles = new Map<string, Handle>();
  readonly #inflight = new Map<string, Promise<Handle>>();
  readonly #maxOpenHandles: number;
  #epoch = 0;

  public constructor(maxOpenHandles = DEFAULT_MAX_OPEN_HANDLES) {
    this.#maxOpenHandles = Math.max(1, maxOpenHandles);
  }

  public get openCount(): number {
    return this.#handles.size;
  }

  public async acquire(
    strokeId: string,
    open: () => Promise<Handle>,
  ): Promise<Handle> {
    const existing = this.#handles.get(strokeId);
    if (existing) {
      // Refresh LRU order on active writes.
      this.#handles.delete(strokeId);
      this.#handles.set(strokeId, existing);
      return existing;
    }
    const pending = this.#inflight.get(strokeId);
    if (pending) {
      return pending;
    }
    const acquireEpoch = this.#epoch;
    const opening = (async () => {
      try {
        this.#evictOldestIfFull();
        const opened = await open();
        if (acquireEpoch !== this.#epoch) {
          closeStagingHandleQuietly(opened);
          throw new Error("OPFS staging pool reset during handle acquire");
        }
        const raced = this.#handles.get(strokeId);
        if (raced) {
          closeStagingHandleQuietly(opened);
          this.#handles.delete(strokeId);
          this.#handles.set(strokeId, raced);
          return raced;
        }
        this.#handles.set(strokeId, opened);
        this.#evictOverflowAboveCap(strokeId);
        return opened;
      } finally {
        if (acquireEpoch === this.#epoch) {
          this.#inflight.delete(strokeId);
        }
      }
    })();
    this.#inflight.set(strokeId, opening);
    return opening;
  }

  #evictOverflowAboveCap(keepStrokeId: string): void {
    while (this.#handles.size > this.#maxOpenHandles) {
      let evictKey: string | undefined;
      for (const candidate of this.#handles.keys()) {
        if (candidate !== keepStrokeId) {
          evictKey = candidate;
          break;
        }
      }
      if (!evictKey) break;
      const oldest = this.#handles.get(evictKey);
      this.#handles.delete(evictKey);
      if (oldest) closeStagingHandleQuietly(oldest);
    }
  }

  public discardOnError(strokeId: string): void {
    const existing = this.#handles.get(strokeId);
    if (!existing) return;
    this.#handles.delete(strokeId);
    closeStagingHandleQuietly(existing);
  }

  public releaseOne(strokeId: string): void {
    const existing = this.#handles.get(strokeId);
    if (!existing) return;
    this.#handles.delete(strokeId);
    const error = flushAndCloseStagingHandle(existing);
    if (error !== null) throw error;
  }

  public releaseAll(): void {
    this.#epoch += 1;
    this.#inflight.clear();
    if (this.#handles.size === 0) return;
    const handles = [...this.#handles.values()];
    this.#handles.clear();
    let firstError: unknown = null;
    for (const handle of handles) {
      const error = flushAndCloseStagingHandle(handle);
      if (error !== null && firstError === null) firstError = error;
    }
    if (firstError !== null) throw firstError;
  }

  #evictOldestIfFull(): void {
    while (this.#handles.size >= this.#maxOpenHandles) {
      const oldestKey = this.#handles.keys().next().value;
      if (oldestKey === undefined) return;
      this.releaseOne(oldestKey);
    }
  }
}
