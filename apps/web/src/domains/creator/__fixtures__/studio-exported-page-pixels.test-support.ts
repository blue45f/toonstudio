import { vi } from "vitest";

import { studioExportedPictureSource, type StudioExportedLook } from "../export/studio-exported-look";
import { finishStudioExportedPage } from "../export/studio-exported-page-finish";
import { summarizeStudioExportLayerVisibility, type StudioExportPreviewPageLike } from "../export/studio-export-composite-preview";
import { DEFAULT_WATERMARK } from "../publishing/watermark";
import { drawStudioPagePicture } from "../reader-preview/page-picture/draw-studio-page-picture";

import type { ExportFormat } from "../export/studio-export";

/** 화소가 성긴 화면에서도 자리 폭의 이만큼으로 그린다. */
const DENSITY = 1.5;

/**
 * 내보내기 창이 보여 주는 그림을 화소로 읽는다. 창과 같은 길로 그리되 원고 1px을 화소 하나로 둔다.
 *
 * jsdom에서 부른다. `at`은 원고 좌표의 색과 불투명도다.
 */
export async function readStudioExportedPage(page: StudioExportPreviewPageLike, { width, height, exportFormat = "png", exportTransparent = false, look = {} }: {
  readonly width: number; readonly height: number; readonly exportFormat?: ExportFormat; readonly exportTransparent?: boolean;
  readonly look?: Partial<Pick<StudioExportedLook, "ownElementCount" | "theme">>;
}) {
  const summary = summarizeStudioExportLayerVisibility(page, exportFormat, exportTransparent);
  let drawn: HTMLCanvasElement | null = null;
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done) {
    keep(this);
    done(new Blob(["png"], { type: "image/png" }));
  });
  const keep = (canvas: HTMLCanvasElement) => { drawn = canvas; };
  try {
    await drawStudioPagePicture(studioExportedPictureSource(
      { page, ownElementCount: page.elements.length, theme: "classic", ...look },
      { size: { width, height }, isTransparent: summary.effectiveTransparent, frameWidth: width / DENSITY },
    ), new AbortController().signal);
  } finally {
    encode.mockRestore();
  }
  const shown = document.createElement("canvas");
  finishStudioExportedPage(shown, drawn!, { grade: page.grade, watermark: DEFAULT_WATERMARK, width, height });
  const context = shown.getContext("2d", { willReadFrequently: true })!;
  const { data } = context.getImageData(0, 0, shown.width, shown.height);
  return {
    summary, data, width: shown.width, height: shown.height,
    at: (x: number, y: number): number[] => [...data.slice((y * shown.width + x) * 4, (y * shown.width + x) * 4 + 4)],
  };
}
