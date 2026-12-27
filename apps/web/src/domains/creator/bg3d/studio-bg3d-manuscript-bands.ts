import type { StudioBg3dBandProgress, StudioBg3dCapturedRaster, StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import { STUDIO_BG3D_TILE_HALO, STUDIO_BG3D_TILE_PROFILE, STUDIO_BG3D_TILED_OUTPUT_MAX_EDGE } from "./studio-bg3d-tile-plan";
import type { StudioBg3dTiledCaptureSession } from "./studio-bg3d-tiled-session";

// 소프트웨어 렌더러의 4K HDR·4배 MSAA 버퍼를 한꺼번에 잡지 않는다. 각 구간은 약 Full HD 크기다.
const BAND_PIXELS = 1920 * 1080;

export function softwareManuscriptBands({ width, height }: StudioBg3dCaptureRequest): number {
  return Math.ceil(width * height / BAND_PIXELS);
}

/** 분할을 시작한 뒤에는 미리보기로 원고를 대신할 수 없다. */
export class StudioBg3dManuscriptCaptureError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : "분할 원고 촬영을 완료하지 못했어요.", { cause });
    this.name = "StudioBg3dManuscriptCaptureError";
  }
}

/** 같은 카메라의 연속된 가로 띠를 한 장으로 잇는다. 셰이더 미분은 이웃 픽셀까지 그리고 경계에서 잘라 낸다. */
export async function captureSoftwareManuscript(
  request: StudioBg3dCaptureRequest,
  checkpoint: () => void,
  createSession: () => StudioBg3dTiledCaptureSession | null,
  fullFrame: () => Promise<StudioBg3dCapturedRaster>,
  report?: StudioBg3dBandProgress,
): Promise<StudioBg3dCapturedRaster> {
  const { width, height } = request;
  const count = softwareManuscriptBands(request);
  checkpoint();
  if (count <= 1 || Math.max(width, height) > STUDIO_BG3D_TILED_OUTPUT_MAX_EDGE
    || request.includeDepth || request.includeNormals || request.measureFrozenCast || request.includeSixPass) return fullFrame();
  try {
    const session = createSession();
    // 제출 전 지원 불가로 확인한 장면만 원래 렌더러를 쓴다. 세션을 열고 나면 대체 화면으로 전환하지 않는다.
    if (!session) {
      checkpoint();
      return fullFrame();
    }
    return await joinBands(session, request, count, checkpoint, report);
  } catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) throw error;
    throw new StudioBg3dManuscriptCaptureError(error);
  }
}

async function joinBands(
  session: StudioBg3dTiledCaptureSession, request: StudioBg3dCaptureRequest, count: number, checkpoint: () => void,
  report?: StudioBg3dBandProgress,
): Promise<StudioBg3dCapturedRaster> {
  const { width, height } = request;
  try {
    if (session.profile !== STUDIO_BG3D_TILE_PROFILE) throw new Error("원고와 호환되지 않는 타일 형식이에요.");
    const rgba = new Uint8ClampedArray(width * height * 4);
    // WebGL은 아래쪽이 원점이다. 2×2 프래그먼트 묶음을 지키고 홀수 높이는 맨 위에서 처리한다.
    const step = 2 * Math.ceil(height / (2 * count));
    const stride = width * 4;
    const total = Math.ceil(height / step);
    report?.(0, total);
    for (let end = height; end > 0; end -= step) {
      checkpoint();
      const start = Math.max(0, end - step);
      const y = Math.max(0, start - STUDIO_BG3D_TILE_HALO);
      const rows = Math.min(height, end + STUDIO_BG3D_TILE_HALO) - y;
      const frame = await session.capture({ ...request, height: rows }, {
        fullWidth: width, fullHeight: height, x: 0, y, width, height: rows,
      });
      checkpoint();
      if (frame.width !== width || frame.height !== rows || frame.rgba.length !== rows * stride
        || !(frame.rgba instanceof Uint8Array || frame.rgba instanceof Uint8ClampedArray)
        || frame.unprocessedRgba || frame.depth || frame.normalRgba || frame.flatColorRgba || frame.shadowRgba
        || frame.linearDepth || frame.frozenCastPixels || frame.depthProjection) {
        throw new Error("분할한 원고의 색상 또는 크기가 맞지 않아요.");
      }
      rgba.set(frame.rgba.subarray((start - y) * stride, (end - y) * stride), start * stride);
      report?.(total - Math.ceil(start / step), total);
    }
    return { width, height, rgba };
  } finally {
    session.dispose();
  }
}
