import type { StudioMannequinCaptureResult } from "../scene-3d/studio-mannequin-capture-result";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";

/** 기존 문서 권한 검사를 거쳐 캡처·생성 결과의 픽셀과 출처를 함께 삽입한다. */
export function insertStudioMannequinResult<Ticket>(input: {
  readonly result: StudioMannequinCaptureResult;
  readonly ticket: Ticket | null;
  readonly canApply: (ticket: Ticket) => boolean;
  readonly addRenderedImage: (
    dataUrl: string, width: number, height: number,
    aiProvenance: StudioPublishAiProvenance | undefined,
    preferFrameBg: false, meta: { name: string },
  ) => boolean;
}): boolean {
  if (!input.ticket || !input.canApply(input.ticket)) return false;
  const { result } = input;
  return input.addRenderedImage(
    result.pngDataUrl,
    result.displayWidth ?? result.width,
    result.displayHeight ?? result.height,
    result.aiProvenance,
    false,
    { name: result.aiProvenance?.action === "generated" ? "AI 구도 참조 이미지" : "3D 데생 인형(마네킹)" },
  );
}
