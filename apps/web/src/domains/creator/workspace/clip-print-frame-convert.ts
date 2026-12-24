/** `.clip`의 재단 설정을 새 페이지의 재단 안내선으로 바꾼다. 설계 문서 3.28절과 5.5절. */
import { isStudioPrintFrames, type StudioPrintFrame } from "@toonstudio/contracts/studio-print-frame";

import type { ClipDocumentImportResult } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipPrintBox } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-print-frame";

/** 가져온 재단 안내선을 어디서 숨기는지 알리는 말. */
export const CLIP_PRINT_FRAME_NOTICE = "재단선·도련선·기본 틀을 안내선으로 가져와요. 내보내는 그림에는 나오지 않고, 설정의 페이지 탭에서 ‘재단선 보기’를 끄면 숨겨져요.";

/** 페이지에 100분의 1px까지 적는다. -0은 0으로 적는다. */
const round = (value: number): number => Math.round(value * 100) / 100 + 0;

/** 자와 같은 비율로 페이지의 크기에 맞춘다. 줄이면 크기가 남지 않는 상자처럼 페이지에 적을 수 없는 것이 있으면 null이다. */
export function convertClipPrintFrames(
  { canvas, printFrames }: Pick<ClipDocumentImportResult, "canvas" | "printFrames">,
  { canvasWidth }: { readonly canvasWidth: number },
): readonly StudioPrintFrame[] | null {
  const scale = Math.min(1, canvasWidth / Math.max(1, canvas.width));
  const place = ({ x, y, width, height }: ClipPrintBox): ClipPrintBox => ({ x: round(x * scale), y: round(y * scale), width: round(width * scale), height: round(height * scale) });
  const placed = printFrames?.map(({ trim, bleed, inner }) => ({ trim: place(trim), bleed: round(bleed * scale), inner: inner === null ? null : place(inner) }));
  return isStudioPrintFrames(placed) ? placed : null;
}
