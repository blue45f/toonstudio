import { acquireStudioBg3dCaptureAdapterAfterViewTransition, getStudioBg3dCaptureSourceSize } from "./studio-bg3d-capture-adapter";
import { captureStudioBg3dRasterSettled } from "./studio-bg3d-capture-submission";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset, studioBg3dDisplayLensDuringCapture } from "./studio-bg3d-capture-frame-view-offset";
import { studioBg3dLineNeedsDepth, studioBg3dToneNeedsDepth } from "./studio-bg3d-line-output-rules";
import { renderStudioBg3dLtLayersInWorker } from "./studio-bg3d-lt-render-worker-client";
import { studioBg3dLtInputFromCapture } from "./studio-bg3d-lt-capture-input";
import type { CaptureState } from "./StudioBackground3DTypes";
import type { StudioBg3dLtRenderResult, StudioBg3dLtRenderSettings } from "./studio-bg3d-lt-render";
import type { StudioBg3dCameraSettings, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";

export interface StudioBg3dLtStylePreviewHost {
  readonly render: (document: StudioBg3dSceneDocument, signal: AbortSignal) => Promise<StudioBg3dLtRenderResult>;
  readonly readView: () => StudioBg3dCameraSettings;
  readonly readReferenceHeight: () => number;
}

/** 촬영용 창이 그대로일 때만 편집 화면의 렌즈 이동량을 사용한다. 위치와 시선은 항상 현재 값이다. */
export function studioBg3dLtPreviewView(view: StudioBg3dCameraSettings, camera: CaptureState["camera"]): StudioBg3dCameraSettings {
  const lens = camera && studioBg3dDisplayLensDuringCapture(camera);
  if (!lens) return view;
  const original = lens.view;
  return { ...view, lensShift: original?.enabled && original.fullWidth > 0 && original.fullHeight > 0
    ? [original.offsetX / original.fullWidth, original.offsetY / original.fullHeight] : [0, 0] };
}

function abort(): Error { return Object.assign(new Error("LT 미리보기가 취소됐어요."), { name: "AbortError" }); }

/** 기존 출력과 같은 캡처→LT Worker를 사용한다. 화면 합성용 결과만 반환하고 문서는 변경하지 않는다. */
export async function captureStudioBg3dLtStylePreview(input: {
  readonly document: StudioBg3dSceneDocument;
  readonly signal: AbortSignal;
  readonly readCapture: () => CaptureState;
  readonly isActive: () => boolean;
  readonly waitForPaint: () => Promise<void>;
  /** 장면의 캡처 잠금·셰이딩 전환을 소유하며, 돌려준 해제 함수는 성공·실패 모두 호출된다. */
  readonly acquire: () => (() => void) | null;
}): Promise<StudioBg3dLtRenderResult> {
  const release = input.acquire();
  if (!release) throw new Error("다른 장면 작업이 끝난 뒤 미리보기를 갱신해 주세요.");
  let restoreFrame: (() => void) | null = null;
  const current = () => !input.signal.aborted && input.isActive();
  try {
    const adapter = await acquireStudioBg3dCaptureAdapterAfterViewTransition({
      readAdapter: () => input.readCapture().adapter, isActive: current, waitForPaintFrame: input.waitForPaint,
      signal: input.signal, timeoutMs: 15_000,
    });
    if (!adapter) throw new Error("현재 화면에서 LT 미리보기용 캡처를 준비하지 못했어요.");
    const source = await getStudioBg3dCaptureSourceSize(adapter);
    if (!current() || input.readCapture().adapter !== adapter) throw abort();
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: source.width, viewportHeight: source.height,
      aspectRatio: input.document.output.exportAspectRatio });
    if (!frame) throw new Error("미리보기의 출력 구도를 계산하지 못했어요.");
    const height = Math.max(1, Math.floor(Math.min(640, input.document.output.exportHeight, 1024 / frame.aspectRatio)));
    const width = Math.max(1, Math.round(height * frame.aspectRatio));
    restoreFrame = applyStudioBg3dCaptureFrameViewOffset(input.readCapture().camera, frame, source);
    if (!restoreFrame) throw new Error("현재 카메라에 출력 구도를 적용할 수 없어요.");
    const { line, tone, sixPassLt } = input.document.output;
    const settings: StudioBg3dLtRenderSettings = { line: structuredClone(line), tone: structuredClone(tone),
      ...(sixPassLt ? { sixPassLt: { ...sixPassLt } } : {}) };
    const captured = await captureStudioBg3dRasterSettled(adapter, { width, height,
      background: { color: input.document.background.color,
        alpha: input.document.output.transparentBackground || input.document.background.mode === "transparent" ? 0 : 1 },
      includeDepth: Boolean(sixPassLt) || studioBg3dLineNeedsDepth(line) || studioBg3dToneNeedsDepth(tone),
      ...(adapter.normalProfile && line.depthEnabled && !line.depthOutlineOnly ? { includeNormals: true } : {}),
      ...(sixPassLt ? { includeSixPass: true } : {}),
    }, { signal: input.signal, timeoutMs: 30_000 });
    restoreFrame(); restoreFrame = null;
    if (!current() || input.readCapture().adapter !== adapter) throw abort();
    const rendered = await renderStudioBg3dLtLayersInWorker(studioBg3dLtInputFromCapture(captured), settings, { signal: input.signal });
    if (!current() || input.readCapture().adapter !== adapter) throw abort();
    return rendered;
  } finally {
    try { restoreFrame?.(); } finally { release(); }
  }
}
