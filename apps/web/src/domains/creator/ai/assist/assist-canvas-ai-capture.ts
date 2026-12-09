import type { El } from "../../studio-element-model";

/** 사용자에게 보이는 입력 범위. 선택 이미지는 문서 좌표에서 단독으로 렌더한다. */
export type StudioAiCanvasInputScope = "visible" | { readonly imageId: string };
export interface StudioAiCanvasCaptureRequest {
  readonly pageId: string;
  readonly elements: readonly El[];
  readonly excludedIds: ReadonlySet<string>;
  readonly scope: StudioAiCanvasInputScope;
  readonly background: "white" | "transparent";
  readonly frameTheme: "classic" | "soft" | "vivid";
  readonly maxEdge: number;
  readonly signal: AbortSignal;
}
export interface StudioAiCanvasCapture {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly documentWidth: number;
  readonly documentHeight: number;
  /** 캡처한 페이지·마스터·문서 수명이 현재 편집기에 여전히 속하는지 검사한다. */
  readonly isCurrent: () => boolean;
}
export type StudioAiCanvasCaptureProvider = (
  request: StudioAiCanvasCaptureRequest,
) => Promise<StudioAiCanvasCapture>;

let provider: StudioAiCanvasCaptureProvider | null = null;

/** 설치한 편집기만 자기 캡처를 해제할 수 있다. 교체 전의 지연 결과는 재사용하지 않는다. */
export function installStudioAiCanvasCapture(capture: StudioAiCanvasCaptureProvider): () => void {
  const owned: StudioAiCanvasCaptureProvider = async (request) => {
    if (provider !== owned || request.signal.aborted) throw new DOMException("Capture cancelled", "AbortError");
    const result = await capture(request);
    if (provider !== owned || request.signal.aborted) throw new DOMException("Capture cancelled", "AbortError");
    return { ...result, isCurrent: () => provider === owned && result.isCurrent() };
  };
  provider = owned;
  return () => { if (provider === owned) provider = null; };
}

export function getStudioAiCanvasCapture(): StudioAiCanvasCaptureProvider | null {
  return provider;
}
