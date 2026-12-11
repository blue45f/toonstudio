import { assertGeneratedVideoActive, seekGeneratedVideoFrame } from "../generated-video-media";

const FRAME_PRESENTATION_WAIT_MS = 100;

/** 탐색은 끝나도 캔버스가 이전 프레임을 읽을 수 있어 새 프레임이 제출될 때까지 기다린다. */
export async function seekCreativeVideoMaskFrame(video: HTMLVideoElement, seconds: number, signal: AbortSignal): Promise<void> {
  if (video.currentTime === seconds || typeof video.requestVideoFrameCallback !== "function") {
    await seekGeneratedVideoFrame(video, seconds, signal);
    return;
  }

  assertGeneratedVideoActive(signal);
  let presented = false;
  let finishWaiting: (() => void) | undefined;
  // 프레임이 seeked보다 먼저 제출되는 경우도 있으므로 탐색을 시작하기 전에 구독한다.
  const callback = video.requestVideoFrameCallback(() => {
    presented = true;
    finishWaiting?.();
  });
  try {
    await seekGeneratedVideoFrame(video, seconds, signal);
    if (!presented) {
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", finish);
          resolve();
        };
        // 같은 프레임 안에서 이동하거나 백그라운드에 있으면 새 알림이 오지 않을 수 있다.
        const timer = setTimeout(finish, FRAME_PRESENTATION_WAIT_MS);
        finishWaiting = finish;
        signal.addEventListener("abort", finish, { once: true });
        if (signal.aborted) finish();
      });
    }
    assertGeneratedVideoActive(signal);
  } finally {
    video.cancelVideoFrameCallback(callback);
  }
}
