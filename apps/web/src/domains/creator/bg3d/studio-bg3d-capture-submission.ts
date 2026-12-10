import { captureStudioBg3dRaster, type StudioBg3dCaptureAdapter, type StudioBg3dCaptureOperationOptions, type StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import { acquireStudioBg3dCaptureEnvironmentForAdapter, registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { StudioBg3dCaptureEnvironmentError } from "./studio-bg3d-capture-environment-receipt";

/** 제출만 관측한다. 타일의 환경 영수증처럼 호출자가 이미 소유한 권위를 새로 만들지 않는다. */
export function observeStudioBg3dCaptureSubmission(capture: StudioBg3dCaptureAdapter["capture"]): {
  readonly capture: StudioBg3dCaptureAdapter["capture"];
  readonly wait: () => Promise<void>;
} {
  const pending = new Set<Promise<void>>();
  return {
    capture(request) {
      const submitted = capture(request);
      const settled = submitted.then(() => undefined, () => undefined);
      pending.add(settled);
      void settled.then(() => { pending.delete(settled); });
      return submitted;
    },
    async wait() {
      while (pending.size > 0) await Promise.all(pending);
    },
  };
}

/** 취소 알림과 GPU 제출의 완료를 구별하고 원본 adapter의 환경 권위를 승계한다. */
export function observeStudioBg3dCaptureSettlement(adapter: StudioBg3dCaptureAdapter): {
  readonly adapter: StudioBg3dCaptureAdapter;
  readonly wait: () => Promise<void>;
} {
  const submission = observeStudioBg3dCaptureSubmission(request => adapter.capture(request));
  const observed: StudioBg3dCaptureAdapter = {
    ...adapter,
    getSourceSize: () => adapter.getSourceSize(),
    capture: submission.capture,
  };
  registerStudioBg3dCaptureEnvironmentAdapter(observed, options => {
    const authority = acquireStudioBg3dCaptureEnvironmentForAdapter(adapter, options);
    if (!authority) throw new StudioBg3dCaptureEnvironmentError("missing");
    return authority;
  });
  return { adapter: observed, wait: submission.wait };
}

/** host의 frame·장면·잠금은 빠른 취소 통지 뒤에도 제출이 정착할 때까지 유지한다. */
export async function captureStudioBg3dRasterSettled(
  adapter: StudioBg3dCaptureAdapter,
  request: StudioBg3dCaptureRequest,
  options: StudioBg3dCaptureOperationOptions = {},
) {
  const observed = observeStudioBg3dCaptureSettlement(adapter);
  try { return await captureStudioBg3dRaster(observed.adapter, request, options); }
  finally { await observed.wait(); }
}
