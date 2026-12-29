import { captureStudioBg3dRasterSettled } from "./studio-bg3d-capture-submission";
import { withStudioBg3dShotCaptureFrame } from "./studio-bg3d-shot-capture-frame";
import type { StudioBg3dCaptureAdapter } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dCaptureFrameViewCamera } from "./studio-bg3d-capture-frame-view-offset";
import type { StudioBg3dOutputSettings } from "./studio-bg3d-scene-document";
import type { StudioBg3dShotBatchCaptureOwner, StudioBg3dShotBatchPlannedShot, StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-plan";
import type { StudioBg3dShotBatchRuntime } from "./studio-bg3d-shot-batch-runtime-loader";

export async function captureStudioBg3dFramedBatchShot(input: {
  readonly runtime: Pick<StudioBg3dShotBatchRuntime, "studioBg3dBatchNeedsTiles" | "studioBg3dTilePipelineId" | "resolveStudioBg3dBatchTileShape" | "buildStudioBg3dTiledShotArtifacts">;
  readonly adapter: StudioBg3dCaptureAdapter;
  readonly camera: StudioBg3dCaptureFrameViewCamera | null;
  readonly owner: StudioBg3dShotBatchCaptureOwner;
  readonly shot: StudioBg3dShotBatchPlannedShot;
  readonly output: StudioBg3dOutputSettings;
  readonly maxRenderPixels: number;
  readonly passes: readonly StudioBg3dShotBatchPass[];
  readonly includeLayeredPsd: boolean;
  readonly committedArtifactBytes: number;
  readonly signal: AbortSignal;
  readonly expectedEnvironmentFingerprint: string;
  readonly assertCurrent: () => void | Promise<void>;
  readonly onProgress: (completed: number, total: number) => void;
}) {
  const { runtime, adapter, shot, output, signal, expectedEnvironmentFingerprint } = input;
  return withStudioBg3dShotCaptureFrame({ owner: input.owner, capture: shot.capture, camera: input.camera, signal }, async () => {
    await input.assertCurrent();
    const includeNormals = Boolean(adapter.normalProfile && shot.capture.includeDepth
      && ((output.line.depthEnabled && !output.line.depthOutlineOnly) || input.passes.includes("normal")));
    const ink = input.owner.manuscriptCastInk && !output.sixPassLt ? { manuscriptCastInk: true as const } : {};
    if (runtime.studioBg3dBatchNeedsTiles(adapter, shot.capture.width * shot.capture.height, input.maxRenderPixels, includeNormals)) {
      if (input.owner.ltPipelineId !== runtime.studioBg3dTilePipelineId(input.maxRenderPixels)) throw new Error("Tiled output is not part of the frozen recovery plan.");
      const tiledArtifacts = await runtime.buildStudioBg3dTiledShotArtifacts({
        tileShape: runtime.resolveStudioBg3dBatchTileShape(input.maxRenderPixels), adapter, shot,
        settings: { line: output.line, tone: output.tone }, passes: input.passes,
        includeLayeredPsd: input.includeLayeredPsd, committedArtifactBytes: input.committedArtifactBytes,
        ...ink,
        includeNormals, signal, expectedEnvironmentFingerprint, assertCurrent: input.assertCurrent, onProgress: input.onProgress,
      });
      return { captured: null, tiledArtifacts };
    }
    const captured = await captureStudioBg3dRasterSettled(adapter, {
      width: shot.capture.width, height: shot.capture.height, background: shot.capture.background,
      includeDepth: shot.capture.includeDepth, ...(includeNormals ? { includeNormals: true } : {}),
      ...ink,
    }, { signal, timeoutMs: 30_000, expectedEnvironmentFingerprint });
    return { captured, tiledArtifacts: null };
  });
}
