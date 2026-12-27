import { registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { acquireStudioBg3dCaptureEnvironmentReceipt, publishStudioBg3dCaptureEnvironment } from "./studio-bg3d-capture-environment-receipt";
import type { StudioBg3dCaptureAdapter } from "./studio-bg3d-capture-adapter";

export function deferredCapture<Value>() {
  let resolve: (value: Value) => void = () => { throw new Error("캡처 회귀 Promise가 준비되지 않았어요."); };
  let reject: (reason: unknown) => void = () => { throw new Error("캡처 회귀 Promise가 준비되지 않았어요."); };
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

/** 실제 환경 게시·획득·세대 검증을 사용하며 캡처 계약을 mock하지 않는다. */
export function installCaptureSubmissionEnvironment(adapter: StudioBg3dCaptureAdapter, fingerprint = "capture-submission-fixture") {
  const scene = {}, renderer = {};
  const publish = (ready = Promise.resolve(true)) => publishStudioBg3dCaptureEnvironment(scene, renderer, {
    fingerprint, ready, isApplied: () => true,
  });
  const producer = publish();
  registerStudioBg3dCaptureEnvironmentAdapter(adapter,
    options => acquireStudioBg3dCaptureEnvironmentReceipt(scene, renderer, options));
  return { fingerprint, publish, dispose: () => producer.dispose() };
}
