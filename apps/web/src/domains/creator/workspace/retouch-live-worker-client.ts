/** 픽셀 획 Worker를 빌려준다. 획을 이어 그리는 동안 하나를 계속 쓰고, 한동안 쓰지 않으면 놓아준다. */

import type { RetouchLiveWorker } from "./retouch-live-surface";

const IDLE_MS = 45_000;

interface Lease {
  readonly borrowed: RetouchLiveWorker;
}

let shared: Worker | null = null;
let lease: Lease | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function dropWorker(): void {
  if (idleTimer !== null) clearTimeout(idleTimer);
  idleTimer = null;
  shared?.terminate();
  shared = null;
  lease = null;
}

function startWorker(): Worker {
  const worker = new Worker(new URL("./retouch-live.worker.ts", import.meta.url), {
    type: "module",
    name: "toonstudio-retouch-live",
  });
  worker.onmessage = (event) => lease?.borrowed.onmessage?.(event);
  worker.onerror = (event) => {
    const { onerror } = lease?.borrowed ?? {};
    dropWorker();
    onerror?.(event);
  };
  return worker;
}

/** 그림을 펼치고 읽는 기능이 없는 브라우저에서는 null. 새로 빌리면 앞에서 빌린 쪽은 더는 답을 받지 않는다. */
export function acquireRetouchLiveWorker(): RetouchLiveWorker | null {
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function" || typeof createImageBitmap !== "function") {
    return null;
  }
  if (idleTimer !== null) clearTimeout(idleTimer);
  idleTimer = null;
  const worker = shared ?? startWorker();
  shared = worker;
  const borrowed: RetouchLiveWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (message, transfer) => { worker.postMessage(message, transfer); },
    release() {
      if (lease?.borrowed !== borrowed) return;
      lease = null;
      idleTimer = setTimeout(dropWorker, IDLE_MS);
    },
  };
  lease = { borrowed };
  return borrowed;
}

if (import.meta.hot) import.meta.hot.dispose(dropWorker);
