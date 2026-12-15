/**
 * 실시간 창 백플레이트 — 사용자가 직접 누른 뒤 `getDisplayMedia` 로 고른 창(그리던 작업 프로그램)을
 * 셰이퍼 뒤에 띄운다.
 *
 * - 상태 전이는 가상 공간의 로컬 화면 공유 상태 기계(`reduceStudioLocalScreenShare`)를 그대로 쓴다.
 *   idle → requesting → previewing / failed, 어디서든 stop → idle.
 * - 녹화(MediaRecorder) · 저장 · 전송(RTC · 업로드)은 하지 않는다. 스트림은 화면의 video 요소에만 붙는다.
 * - 끄기, 셰이퍼 닫기, 사용자가 브라우저 공유 표시줄에서 멈추기(트랙 ended) 모두 모든 트랙을 멈춘다.
 *   권한 창이 열려 있는 동안 끄면, 나중에 도착한 스트림도 바로 멈춘다.
 */
import {
  INITIAL_STUDIO_LOCAL_SCREEN_SHARE_STATE,
  reduceStudioLocalScreenShare,
  type StudioLocalScreenShareEvent,
  type StudioLocalScreenShareState,
} from "../../virtual-space/studio-virtual-space-screen-share";

export const BACKPLATE_WINDOW_SCREEN_ID = "character-backplate";

export interface BackplateWindowCaptureDependencies {
  readonly getDisplayMedia?: (constraints: DisplayMediaStreamOptions) => Promise<MediaStream>;
  readonly now?: () => number;
}

export interface BackplateWindowCapture {
  readonly state: () => StudioLocalScreenShareState;
  readonly stream: () => MediaStream | null;
  /** 반드시 사용자 클릭 처리기 안에서 부른다. */
  readonly start: () => Promise<MediaStream | null>;
  readonly stop: () => void;
}

function stopAllTracks(stream: MediaStream | null): void {
  for (const track of stream?.getTracks() ?? []) {
    try { track.stop(); } catch { /* 이미 멈춘 트랙 */ }
  }
}

function errorCode(error: unknown): "denied" | "failed" {
  const name = error && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : "";
  return name === "NotAllowedError" || name === "SecurityError" || name === "AbortError" ? "denied" : "failed";
}

export function createBackplateWindowCapture(
  onChange: (state: StudioLocalScreenShareState, stream: MediaStream | null) => void,
  dependencies: BackplateWindowCaptureDependencies = {},
): BackplateWindowCapture {
  let state = INITIAL_STUDIO_LOCAL_SCREEN_SHARE_STATE;
  let current: MediaStream | null = null;
  let generation = 0;
  const now = dependencies.now ?? (() => Date.now());
  // 권한 창을 기다리는 사이 다른 처리기가 상태를 바꿀 수 있어 좁혀진 값 대신 늘 지금 값을 읽는다.
  const status = (): StudioLocalScreenShareState["status"] => state.status;
  const dispatch = (event: StudioLocalScreenShareEvent) => {
    const next = reduceStudioLocalScreenShare(state, event);
    if (next === state) return;
    state = next;
    onChange(state, current);
  };
  const stop = () => {
    generation += 1;
    const stream = current;
    current = null;
    stopAllTracks(stream);
    dispatch({ type: "stop" });
  };
  const start = async () => {
    if (state.status === "requesting" || state.status === "previewing") return current;
    const getDisplayMedia = dependencies.getDisplayMedia
      ?? (typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function"
        ? navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
        : null);
    dispatch({ type: "request" });
    if (!getDisplayMedia) {
      dispatch({ type: "fail", error: "unsupported" });
      return null;
    }
    const ticket = ++generation;
    let stream: MediaStream;
    try {
      stream = await getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 } }, audio: false });
    } catch (error) {
      if (ticket === generation) dispatch({ type: "fail", error: errorCode(error) });
      return null;
    }
    // 권한 창이 열려 있는 동안 끄거나 닫았다면 받은 스트림을 쓰지 않고 바로 멈춘다.
    if (ticket !== generation || status() !== "requesting") {
      stopAllTracks(stream);
      return null;
    }
    // 오디오는 요청하지 않았지만, 들어왔다면 쓰지 않으므로 멈춘다.
    for (const track of stream.getAudioTracks()) track.stop();
    const [video] = stream.getVideoTracks();
    if (!video) {
      stopAllTracks(stream);
      dispatch({ type: "fail", error: "failed" });
      return null;
    }
    current = stream;
    video.addEventListener("ended", () => { if (current === stream) stop(); }, { once: true });
    dispatch({ type: "preview-ready", screenId: BACKPLATE_WINDOW_SCREEN_ID, startedAt: now() });
    return stream;
  };
  return { state: () => state, stream: () => current, start, stop };
}

export const BACKPLATE_WINDOW_ERROR_TEXT: Readonly<Record<"unsupported" | "denied" | "failed", string>> = {
  unsupported: "이 브라우저는 창 화면 공유를 지원하지 않아요. 이미지를 끌어다 놓거나 붙여 넣어 주세요.",
  denied: "창 선택을 취소했거나 권한이 거절됐어요. 다시 누르면 창을 고를 수 있어요.",
  failed: "창 화면을 가져오지 못했어요. 다른 창을 고르거나 이미지를 넣어 주세요.",
};
