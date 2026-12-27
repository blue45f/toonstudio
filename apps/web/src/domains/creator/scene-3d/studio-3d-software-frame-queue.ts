import type { WebGLRenderer } from "three";

type Display = Pick<WebGLRenderer, "getRenderTarget">;
type FenceContext = Pick<WebGL2RenderingContext,
  "fenceSync" | "flush" | "clientWaitSync" | "deleteSync" | "isContextLost"
  | "SYNC_GPU_COMMANDS_COMPLETE" | "TIMEOUT_EXPIRED" | "WAIT_FAILED"
>;
const displays = new WeakMap<Display, (refresh: boolean) => boolean>();
// 구도 사진이 화면 복사를 기다리는 8초 안에 마지막 편집을 다시 그릴 시간을 남긴다.
const MAX_FRAME_WAIT_MS = 4_000;
const POLL_MS = 16;

/** 이미 제출한 프레임이 있으면 편집 화면만 미룬다. 별도 타깃에는 관여하지 않는다. */
export function deferBusyStageDisplay(renderer: Display, refresh = false): boolean {
  const busy = displays.get(renderer);
  return Boolean(busy && renderer.getRenderTarget() === null && busy(refresh));
}

/**
 * 소프트웨어 WebGL2에서 인물·머리카락·배경의 중간 포즈가 수 초씩 쌓이지 않게 한다.
 * 한 프레임의 지우기와 모든 뷰를 함께 제출한다. 대기 중인 편집은 한 번의 다시 그리기로 모은다.
 */
export function limitStageSoftwareFrames(renderer: Display, gl: FenceContext, invalidate: () => void) {
  let disposed = false;
  let submitting = false;
  let dirty = false;
  let sync: WebGLSync | null = null;
  let submittedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clearFence() {
    const previous = sync;
    sync = null;
    if (!previous) return true;
    try {
      gl.deleteSync(previous);
      return true;
    } catch {
      // 소실된 컨텍스트의 신호를 다시 해제하거나 다음 프레임에서 기다리지 않는다.
      return false;
    }
  }

  function release() {
    if (disposed) return;
    disposed = true;
    if (displays.get(renderer) === busy) displays.delete(renderer);
    if (timer !== undefined) clearTimeout(timer);
    clearFence();
  }

  function poll() {
    timer = undefined;
    if (disposed || !sync) return;
    // 메인 스레드를 기다리게 하지 않는다. 동기화 기능에 문제가 생기면 기존 그리기로 복귀한다.
    let status: number;
    try {
      status = gl.isContextLost() ? gl.WAIT_FAILED : gl.clientWaitSync(sync, 0, 0);
    } catch {
      status = gl.WAIT_FAILED;
    }
    if (status === gl.TIMEOUT_EXPIRED && performance.now() - submittedAt < MAX_FRAME_WAIT_MS) {
      timer = setTimeout(poll, POLL_MS);
      return;
    }
    const cleared = clearFence();
    // 느린 장면에서도 다음 편집부터는 다시 한 프레임씩 제출한다. 신호 자체가 고장 난 경우에만 해제한다.
    if (!cleared || status === gl.WAIT_FAILED) release();
    if (dirty) {
      dirty = false;
      invalidate();
    }
  }

  function submitted() {
    submitting = false;
    if (disposed) return;
    try {
      sync = gl.isContextLost() ? null : gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) return release();
      submittedAt = performance.now();
      gl.flush();
      timer = setTimeout(poll, POLL_MS);
    } catch {
      release();
    }
  }

  function busy(refresh: boolean) {
    if (sync && !refresh) {
      dirty = true;
      return true;
    }
    // 화면 크기나 카메라가 달라졌다면 빈 버퍼를 바로 채운다. 새 제출이 이전 수정까지 반영한다.
    if (sync) {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      dirty = false;
      if (!clearFence()) { release(); return false; }
    }
    if (!submitting) {
      submitting = true;
      queueMicrotask(submitted);
    }
    return false;
  }

  displays.set(renderer, busy);
  return release;
}

/** 같은 렌더러에서 WebGL을 복구해도 이전 컨텍스트의 신호는 이어 쓰지 않는다. */
export function watchStageSoftwareFrames(
  renderer: WebGLRenderer, invalidate: () => void, admit?: (context: WebGL2RenderingContext) => boolean,
) {
  if (!("isWebGLRenderer" in renderer) || renderer.isWebGLRenderer !== true) return;
  const canvas = renderer.domElement;
  let release: (() => void) | undefined;
  const stop = () => {
    release?.();
    release = undefined;
  };
  const start = () => {
    stop();
    let context: ReturnType<typeof renderer.getContext>;
    try {
      context = renderer.getContext();
    } catch {
      // 복구 중에는 제한을 두지 않고 다음 복구 알림을 기다린다.
      return;
    }
    if (context && "fenceSync" in context && (!admit || admit(context))) {
      release = limitStageSoftwareFrames(renderer, context, invalidate);
    }
  };
  canvas.addEventListener("webglcontextlost", stop);
  canvas.addEventListener("webglcontextrestored", start);
  start();
  return () => {
    canvas.removeEventListener("webglcontextlost", stop);
    canvas.removeEventListener("webglcontextrestored", start);
    stop();
  };
}
