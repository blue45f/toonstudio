/**
 * Copy-on-Write (CoW) Branch Isolation Store, Kahn + 3-Color DFS Cycle Verifier,
 * and Abort/Timeout Circuit Breaker primitives for `@toonstudio/studio-swarm-workflow`.
 */

import type {
  CowBranchLifecycleRecord,
  CowBranchStatus,
  CowMemoryBranchHandle,
  CowStatePatch,
  StudioDagEdge,
  StudioSwarmErrorCode,
} from "./studio-dynamic-dag-types";

export const nowPerfMs = (): number => performance.now();
export const dagEdgeKey = (from: string, to: string): string => `${from}-->${to}`;

const cloneVal = <T>(val: T): T =>
  val === undefined || val === null || typeof val !== "object"
    ? val
    : structuredClone(val);

export class StudioSwarmWorkflowError extends Error {
  constructor(
    public readonly code: StudioSwarmErrorCode,
    message: string,
    public readonly nodeId?: string,
  ) {
    super(message);
    this.name = "StudioSwarmWorkflowError";
  }
}

export class IsolatedCowBranch<TState extends Record<string, unknown>>
  implements CowMemoryBranchHandle<TState>
{
  readonly createdAtMs = nowPerfMs();
  private state: CowBranchStatus = "active";
  private sealedAtMs: number | null = null;
  private discardNote?: string;
  private readonly base: Readonly<Record<string, unknown>>;
  private readonly writes = new Map<string, unknown>();
  private readonly deletes = new Set<string>();
  private readonly children: IsolatedCowBranch<TState>[] = [];

  constructor(
    public readonly branchId: string,
    public readonly ownerNodeId: string,
    public readonly attempt: number,
    public readonly baseRevision: number,
    baseSnapshot: Readonly<Record<string, unknown>>,
  ) {
    this.base = cloneVal(baseSnapshot);
  }

  get status(): CowBranchStatus {
    return this.state;
  }

  read<K extends keyof TState>(key: K): TState[K] | undefined {
    return this.readValue<TState[K]>(String(key));
  }

  readValue<V = unknown>(key: string): V | undefined {
    if (this.deletes.has(key)) return undefined;
    if (this.writes.has(key)) return cloneVal(this.writes.get(key) as V);
    return Object.prototype.hasOwnProperty.call(this.base, key)
      ? cloneVal(this.base[key] as V)
      : undefined;
  }

  write<K extends keyof TState>(key: K, value: TState[K]): void {
    this.writeValue(String(key), value);
  }

  writeValue(key: string, value: unknown): void {
    this.ensureActive();
    this.deletes.delete(key);
    this.writes.set(key, cloneVal(value));
  }

  delete(key: keyof TState | string): void {
    this.ensureActive();
    const k = String(key);
    this.writes.delete(k);
    this.deletes.add(k);
  }

  has(key: keyof TState | string): boolean {
    const k = String(key);
    return (
      !this.deletes.has(k) &&
      (this.writes.has(k) || Object.prototype.hasOwnProperty.call(this.base, k))
    );
  }

  snapshot(): Readonly<TState> {
    const out: Record<string, unknown> = cloneVal(this.base as Record<string, unknown>);
    for (const k of this.deletes) delete out[k];
    for (const [k, v] of this.writes.entries()) out[k] = cloneVal(v);
    return Object.freeze(out) as Readonly<TState>;
  }

  diffPatch(): CowStatePatch {
    const updatedEntries: Record<string, unknown> = {};
    for (const [k, v] of this.writes.entries()) updatedEntries[k] = cloneVal(v);
    return { updatedEntries, deletedKeys: Array.from(this.deletes) };
  }

  mutatedKeys(): readonly string[] {
    return Array.from(new Set([...this.writes.keys(), ...this.deletes])).sort();
  }

  forkChildBranch(subOwnerId: string): CowMemoryBranchHandle<TState> {
    this.ensureActive();
    const id = `${this.branchId}::sub-${this.children.length + 1}`;
    const child = new IsolatedCowBranch<TState>(
      id,
      subOwnerId,
      this.attempt,
      this.baseRevision,
      this.snapshot(),
    );
    this.children.push(child);
    return child;
  }

  seal(
    target: "committed" | "discarded",
    rev: number | null,
    reason?: string,
  ): CowBranchLifecycleRecord {
    if (target === "committed") this.ensureActive();
    const mutatedKeys = this.state === "active" ? this.mutatedKeys() : [];
    if (this.state === "active") {
      this.state = target;
      this.sealedAtMs = nowPerfMs();
      if (target === "discarded") {
        this.discardNote = reason;
        this.writes.clear();
        this.deletes.clear();
      }
      for (const child of this.children) {
        if (child.status === "active") {
          child.seal("discarded", null, reason ?? "parent-sealed");
        }
      }
    }
    const effectiveReason = this.discardNote ?? reason;
    return {
      branchId: this.branchId,
      ownerNodeId: this.ownerNodeId,
      attempt: this.attempt,
      baseRevision: this.baseRevision,
      committedRevision: target === "committed" ? rev : null,
      status: this.state,
      mutatedKeys,
      ...(target === "discarded" && effectiveReason
        ? { discardReason: effectiveReason }
        : {}),
      createdAtMs: this.createdAtMs,
      sealedAtMs: this.sealedAtMs,
    };
  }

  private ensureActive(): void {
    if (this.state !== "active") {
      throw new StudioSwarmWorkflowError(
        "COW_BRANCH_SEALED",
        `CoW branch "${this.branchId}" is already ${this.state}.`,
        this.ownerNodeId,
      );
    }
  }
}

export class MainlineCowStore<TState extends Record<string, unknown>> {
  private readonly store: Record<string, unknown>;
  revision = 0;
  private seq = 0;
  readonly ledger: CowBranchLifecycleRecord[] = [];

  constructor(initial: TState) {
    this.store = cloneVal(initial as Record<string, unknown>);
  }

  snapshot(): Readonly<TState> {
    return Object.freeze(cloneVal(this.store)) as Readonly<TState>;
  }

  fork(nodeId: string, attempt: number): IsolatedCowBranch<TState> {
    this.seq += 1;
    return new IsolatedCowBranch<TState>(
      `cow-${nodeId}-r${this.revision}-a${attempt}-${this.seq}`,
      nodeId,
      attempt,
      this.revision,
      this.store,
    );
  }

  commit(branch: IsolatedCowBranch<TState>): CowBranchLifecycleRecord {
    const patch = branch.diffPatch();
    for (const k of patch.deletedKeys) delete this.store[k];
    for (const [k, v] of Object.entries(patch.updatedEntries)) {
      this.store[k] = cloneVal(v);
    }
    this.revision += 1;
    const rec = branch.seal("committed", this.revision);
    this.ledger.push(rec);
    return rec;
  }

  discard(branch: IsolatedCowBranch<TState>, reason: string): CowBranchLifecycleRecord {
    const rec = branch.seal("discarded", null, reason);
    this.ledger.push(rec);
    return rec;
  }
}

export function verifyAcyclicTopologicalOrder(
  nodeIds: readonly string[],
  edges: readonly StudioDagEdge[],
):
  | { readonly ok: true; readonly order: readonly string[] }
  | { readonly ok: false; readonly cyclePath: readonly string[] } {
  const deg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) {
    deg.set(id, 0);
    adj.set(id, []);
  }
  for (const e of edges) {
    adj.get(e.from)?.push(e.to);
    deg.set(e.to, (deg.get(e.to) ?? 0) + 1);
  }
  const queue: string[] = [];
  for (const [id, d] of deg.entries()) {
    if (d === 0) queue.push(id);
  }
  const order: string[] = [];
  for (let i = 0; i < queue.length; i += 1) {
    const u = queue[i]!;
    order.push(u);
    for (const v of adj.get(u) ?? []) {
      const next = (deg.get(v) ?? 1) - 1;
      deg.set(v, next);
      if (next === 0) queue.push(v);
    }
  }
  if (order.length === nodeIds.length) {
    return { ok: true, order };
  }

  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  let cyclePath: string[] = [];
  const dfs = (u: string): boolean => {
    color.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u) ?? []) {
      const st = color.get(v) ?? 0;
      if (st === 1) {
        cyclePath = [...stack.slice(Math.max(0, stack.indexOf(v))), v];
        return true;
      }
      if (st === 0 && dfs(v)) return true;
    }
    stack.pop();
    color.set(u, 2);
    return false;
  };
  for (const id of nodeIds) {
    if ((color.get(id) ?? 0) === 0 && dfs(id)) break;
  }
  return { ok: false, cyclePath };
}

export function runWithTimeoutAndAbort<T>(
  operation: (signal: AbortSignal) => Promise<T> | T,
  parentSignal: AbortSignal,
  timeoutMs: number,
  timeoutCode: "NODE_TIMEOUT_EXCEEDED" | "EVALUATOR_TIMEOUT_EXCEEDED",
  nodeId: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const toAbortErr = (reason: unknown): StudioSwarmWorkflowError =>
      reason instanceof StudioSwarmWorkflowError
        ? reason
        : new StudioSwarmWorkflowError(
            "WORKFLOW_ABORTED",
            String(reason ?? "Workflow aborted"),
            nodeId,
          );

    if (parentSignal.aborted) {
      reject(toAbortErr(parentSignal.reason));
      return;
    }

    const ctrl = new AbortController();
    let settled = false;
    const finish = (cb: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      parentSignal.removeEventListener("abort", onParentAbort);
      cb();
    };

    const onParentAbort = (): void => {
      const err = toAbortErr(parentSignal.reason);
      ctrl.abort(err);
      finish(() => reject(err));
    };

    const timer = setTimeout(() => {
      const err = new StudioSwarmWorkflowError(
        timeoutCode,
        `Node "${nodeId}" exceeded SLA timeout (${timeoutMs}ms).`,
        nodeId,
      );
      ctrl.abort(err);
      finish(() => reject(err));
    }, timeoutMs);

    parentSignal.addEventListener("abort", onParentAbort, { once: true });
    Promise.resolve()
      .then(() => operation(ctrl.signal))
      .then(
        (val) => finish(() => resolve(val)),
        (err) => finish(() => reject(err)),
      );
  });
}
