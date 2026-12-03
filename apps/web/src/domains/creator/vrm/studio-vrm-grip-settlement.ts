import type { VRM } from "@pixiv/three-vrm";

type Wait = (signal?: AbortSignal) => Promise<void> | undefined;
const active = new WeakMap<VRM, Set<Wait>>();

function aborted() {
  return new DOMException("소품 장착 상태가 바뀌거나 캡처가 취소됐어요.", "AbortError");
}

/** 이미 준비된 프레임은 클릭 시점에 곧바로 동결하고, 미완료 장착 세대만 기다린다. */
export function pendingStudioVrmGripSettlement(vrm: VRM | null | undefined, signal?: AbortSignal): Promise<void> | undefined {
  if (signal?.aborted) return Promise.reject(aborted());
  const pending: Promise<void>[] = [];
  if (vrm) for (const wait of active.get(vrm) ?? []) {
    const job = wait(signal);
    if (job) pending.push(job);
  }
  return pending.length ? Promise.all(pending).then(() => undefined) : undefined;
}

export async function waitForStudioVrmGripSettlement(vrm: VRM | null | undefined, signal?: AbortSignal): Promise<void> {
  await pendingStudioVrmGripSettlement(vrm, signal);
}

/** 편집기 DOM이 발행한 의도와 별도 Canvas 루트가 완료한 프레임을 한 세대로 연결한다. */
export function createStudioVrmGripIntent(vrm: VRM) {
  let settled = false;
  let renderer: { invalidate(): void } | undefined;
  let rendererRemoved = false;
  const waiters = new Set<(error?: Error) => void>();
  const wait: Wait = signal => {
    if (rendererRemoved) return Promise.reject(aborted());
    if (settled) return undefined;
    return new Promise<void>((resolve, reject) => {
      const abort = () => finish(aborted());
      const finish = (error?: Error) => {
        waiters.delete(finish);
        signal?.removeEventListener("abort", abort);
        if (error) reject(error); else resolve();
      };
      waiters.add(finish);
      signal?.addEventListener("abort", abort, { once: true });
      renderer?.invalidate();
    });
  };
  const cancel = () => {
    settled = false;
    for (const finish of waiters) finish(aborted());
  };
  return {
    publish() {
      const jobs = active.get(vrm) ?? new Set<Wait>();
      active.set(vrm, jobs);
      jobs.add(wait);
      return () => {
        jobs.delete(wait);
        if (!jobs.size && active.get(vrm) === jobs) active.delete(vrm);
        cancel();
      };
    },
    attach(invalidate: () => void) {
      const attached = { invalidate };
      renderer = attached;
      rendererRemoved = false;
      settled = false;
      if (waiters.size) invalidate();
      return {
        ready(done: boolean) {
          if (renderer !== attached) return;
          settled = done;
          if (done) for (const finish of waiters) finish();
        },
        dispose() {
          if (renderer !== attached) return;
          renderer = undefined;
          rendererRemoved = true;
          cancel();
        },
      };
    },
  };
}

/** DOM과 독립적으로 마운트하는 원고 뷰와 검수 화면은 Canvas에서 의도를 직접 발행한다. */
export function createStudioVrmGripSettlement(vrm: VRM, invalidate: () => void) {
  const intent = createStudioVrmGripIntent(vrm);
  const unpublish = intent.publish();
  const attached = intent.attach(invalidate);
  return {
    ready: attached.ready,
    dispose() { unpublish(); attached.dispose(); },
  };
}
