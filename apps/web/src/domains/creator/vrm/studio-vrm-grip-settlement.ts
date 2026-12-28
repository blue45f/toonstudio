import { poserNotice } from "./studio-vrm-poser-notice-i18n";

import type { VRM } from "@pixiv/three-vrm";

type Frame = {
  status: boolean | Error;
  renderer?: { invalidate(): void };
  listeners: Set<() => void>;
};
const active = new WeakMap<VRM, Set<Frame>>();
const PROP_CAPTURE_TIMEOUT_MS = 30_000;

function aborted() {
  return new DOMException("소품 장착 상태가 바뀌거나 캡처가 취소됐어요.", "AbortError");
}

/** 이미 준비된 프레임은 클릭 시점에 곧바로 동결하고, 미완료 장착 세대만 기다린다. */
export function pendingStudioVrmGripSettlement(vrm: VRM | null | undefined, signal?: AbortSignal): Promise<void> | undefined {
  if (signal?.aborted) return Promise.reject(aborted());
  const jobs = vrm && active.get(vrm);
  if (!jobs?.size) return undefined;
  const frames = [...jobs];
  const status = () => {
    let done = true;
    for (const frame of frames) {
      if (typeof frame.status !== "boolean") return frame.status;
      if (!frame.status) done = false;
    }
    return done;
  };
  const current = status();
  if (current !== false) return current === true ? undefined : Promise.reject(current);
  // 먼저 끝난 쪽도 계속 지켜본다. 손끝과 실제 장착이 같은 프레임에 모두 준비돼야 한다.
  return new Promise<void>((resolve, reject) => {
    const abort = () => finish(aborted());
    const check = () => {
      const result = status();
      if (result !== false) finish(result === true ? undefined : result);
    };
    const timer = setTimeout(() => finish(new Error(poserNotice("propTimedOut"))), PROP_CAPTURE_TIMEOUT_MS);
    function finish(error?: Error) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      for (const frame of frames) frame.listeners.delete(check);
      if (error) reject(error); else resolve();
    }
    signal?.addEventListener("abort", abort, { once: true });
    for (const frame of frames) frame.listeners.add(check);
    for (const frame of frames) if (!frame.status) frame.renderer?.invalidate();
  });
}

export async function waitForStudioVrmGripSettlement(vrm: VRM | null | undefined, signal?: AbortSignal): Promise<void> {
  await pendingStudioVrmGripSettlement(vrm, signal);
}

/** 편집기 DOM이 발행한 의도와 별도 Canvas 루트가 완료한 프레임을 한 세대로 연결한다. */
export function createStudioVrmGripIntent(vrm: VRM) {
  const frame: Frame = { status: false, listeners: new Set() };
  const update = (status: boolean | Error) => {
    if (status === frame.status) return;
    frame.status = status;
    for (const check of frame.listeners) check();
  };
  return {
    publish() {
      const jobs = active.get(vrm) ?? new Set<Frame>();
      active.set(vrm, jobs);
      jobs.add(frame);
      return () => {
        jobs.delete(frame);
        if (!jobs.size && active.get(vrm) === jobs) active.delete(vrm);
        update(aborted());
        frame.status = false;
      };
    },
    attach(invalidate: () => void) {
      const attached = { invalidate };
      frame.renderer = attached;
      frame.status = false;
      if (frame.listeners.size) invalidate();
      return {
        ready(done: boolean) {
          if (frame.renderer === attached) update(done);
        },
        fail() {
          if (frame.renderer === attached) update(new Error(poserNotice("propUnavailable")));
        },
        dispose() {
          if (frame.renderer !== attached) return;
          delete frame.renderer;
          update(aborted());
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
