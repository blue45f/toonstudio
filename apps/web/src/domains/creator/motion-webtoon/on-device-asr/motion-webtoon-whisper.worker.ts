/// <reference lib="webworker" />
/**
 * 모션 웹툰 음성 인식 전용 모듈 워커(REA 15회차). 다른 기기 안 AI 기능과 WASM 힙을 나누지 않는다. WASM 메모리는
 * 줄어들지 않으므로 클라이언트가 워커를 끝내야(terminate) 메모리를 돌려받는다.
 *
 * 모듈 최상위에는 `?url` 문자열만 있고 런타임(onnxruntime-web, transformers.js)은 첫 요청 때 동적 import한다. 그래서
 * 평가가 끝나자마자 `ready`를 보낸다. 흐름과 오류 분류는 `motion-webtoon-whisper-worker-core.ts`에 있다. DOM을 쓰지 않는다.
 */
import { loadMotionWebtoonWhisperPipeline } from "./motion-webtoon-whisper-runtime-assets";
import { createMotionWebtoonWhisperWorkerCore } from "./motion-webtoon-whisper-worker-core";
import {
  MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION,
  type MotionWebtoonWhisperWorkerResponse,
} from "./motion-webtoon-whisper-worker-protocol";

const scope = self as unknown as DedicatedWorkerGlobalScope;

function post(message: MotionWebtoonWhisperWorkerResponse): void {
  scope.postMessage(message);
}

const core = createMotionWebtoonWhisperWorkerCore({
  post,
  loadPipeline: loadMotionWebtoonWhisperPipeline,
  now: () => performance.now(),
});

scope.onmessage = (event: MessageEvent<unknown>) => {
  void core.handle(event.data);
};

post({ type: "ready", protocol: MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION });
