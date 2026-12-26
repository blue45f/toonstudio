import type { StudioBg3dCapturedRaster, StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import { STUDIO_BG3D_TILE_HALO, STUDIO_BG3D_TILE_PROFILE, STUDIO_BG3D_TILED_OUTPUT_MAX_EDGE } from "./studio-bg3d-tile-plan";
import type { StudioBg3dTiledCaptureSession } from "./studio-bg3d-tiled-session";

// 소프트웨어 렌더러의 4K HDR·4배 MSAA 버퍼를 한꺼번에 잡지 않는다. 각 구간은 약 Full HD 크기다.
const BAND_PIXELS = 1920 * 1080;

export function softwareManuscriptBands({ width, height }: StudioBg3dCaptureRequest): number {
  return Math.ceil(width * height / BAND_PIXELS);
}

/** 같은 카메라의 연속된 가로 띠를 한 장으로 잇는다. 셰이더 미분은 이웃 픽셀까지 그리고 경계에서 잘라 낸다. */
export async function captureSoftwareManuscript(
  request: StudioBg3dCaptureRequest,
  checkpoint: () => void,
  createSession: () => StudioBg3dTiledCaptureSession,
  fullFrame: () => Promise<StudioBg3dCapturedRaster>,
): Promise<StudioBg3dCapturedRaster> {
  const { width, height } = request;
  const count = softwareManuscriptBands(request);
  checkpoint();
  if (count <= 1 || Math.max(width, height) > STUDIO_BG3D_TILED_OUTPUT_MAX_EDGE
    || request.includeDepth || request.includeNormals || request.measureFrozenCast || request.includeSixPass) return fullFrame();
  let session: StudioBg3dTiledCaptureSession;
  try {
    session = createSession();
  } catch (error) {
    // 전체 화면에 의존하는 셰이더와 효과는 기존 단일 타깃에서 같은 해상도로 그린다.
    // 첫 제출 뒤에는 재시도하지 않는다. 변경된 장면과 앞서 그린 구간을 섞지 않기 위함이다.
    if (!(error instanceof Error) || error.name === "AbortError" || error.name === "TimeoutError") throw error;
    checkpoint();
    return fullFrame();
  }
  try {
    if (session.profile !== STUDIO_BG3D_TILE_PROFILE) throw new Error("원고와 호환되지 않는 타일 형식이에요.");
    const rgba = new Uint8ClampedArray(width * height * 4);
    // WebGL은 아래쪽이 원점이다. 2×2 프래그먼트 묶음을 지키고 홀수 높이는 맨 위에서 처리한다.
    const step = 2 * Math.ceil(height / (2 * count));
    const stride = width * 4;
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
        || frame.unprocessedRgba || frame.depth || frame.normalRgba) {
        throw new Error("분할한 원고의 색상 또는 크기가 맞지 않아요.");
      }
      rgba.set(frame.rgba.subarray((start - y) * stride, (end - y) * stride), start * stride);
    }
    return { width, height, rgba };
  } finally {
    session.dispose();
  }
}
