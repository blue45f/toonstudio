import { captureStudioBg3dRaster, type StudioBg3dBandProgress, type StudioBg3dCaptureAdapter, type StudioBg3dCaptureOperationOptions, type StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import { acquireStudioBg3dCaptureEnvironmentForAdapter, registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { softwareManuscriptBands } from "./studio-bg3d-manuscript-bands";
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
export function observeStudioBg3dCaptureSettlement(
  adapter: StudioBg3dCaptureAdapter,
  submit: StudioBg3dCaptureAdapter["capture"] = request => adapter.capture(request),
): {
  readonly adapter: StudioBg3dCaptureAdapter;
  readonly wait: () => Promise<void>;
} {
  const submission = observeStudioBg3dCaptureSubmission(submit);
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
  options: StudioBg3dCaptureOperationOptions & { readonly manuscript?: boolean; readonly onBand?: StudioBg3dBandProgress } = {},
) {
  const software = options.manuscript && adapter.backend === "three-webgl"
    ? adapter.captureSoftwareManuscript : undefined;
  const bands = software ? softwareManuscriptBands(request) : 1;
  let stopped = false;
  const checkpoint = () => {
    if (stopped || options.signal?.aborted) throw new StudioBg3dCaptureEnvironmentError("aborted");
  };
  const observed = observeStudioBg3dCaptureSettlement(adapter, software && bands > 1
    ? snapshot => software(snapshot, checkpoint, options.onBand) : undefined);
  // 1개 구간당 기존 30초, 전체 최대 2분. 환경 로딩과 작은 화면의 대기 시간은 바꾸지 않는다.
  const budget = bands > 1 && options.timeoutMs !== undefined
    ? { ...options, rasterTimeoutMs: Math.min(120_000, bands * options.timeoutMs) } : options;
  try { return await captureStudioBg3dRaster(observed.adapter, request, budget); }
  finally {
    stopped = true;
    await observed.wait();
  }
}
