const pendingCommitFlushers = new WeakMap<object, () => void>();

export function registerStudioPendingStrokeCommitFlusher(
  scopeKey: object,
  flush: () => void,
): void {
  pendingCommitFlushers.set(scopeKey, flush);
}

export function flushRegisteredStudioPendingStrokeCommits(
  scopeKey: object | null | undefined,
): void {
  if (!scopeKey) return;
  pendingCommitFlushers.get(scopeKey)?.();
}
