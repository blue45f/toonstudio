import type { StudioComicOcrProgress } from "../../onnx-comic-ocr/studio-comic-ocr-types";
import { detectPanelsInBackground } from "../../panel-detect/panel-detect-client";
import type { PanelDetectSensitivity } from "../../panel-detect/panel-detect-types";
import { loadPanelSourceImage, PanelSourceError } from "../../panel-detect/panel-source-image";
import { MAX_STORY_CHAPTERS } from "../story-adaptation";
import { combinePages, measurePage, type PageAnalysis, type ReadBubbles } from "./image-reference";
import type { ComparisonSession } from "./script-comparison";

export interface ImageProgress {
  readonly index: number;
  readonly stage?: StudioComicOcrProgress;
}

interface ReadOptions {
  readonly signal: AbortSignal;
  readonly licensed: boolean;
  readonly sensitivity: PanelDetectSensitivity;
  readonly recognize: boolean;
  readonly combine: boolean;
  readonly title: string;
  readonly comparison?: ComparisonSession;
  readonly onDialogue?: ComparisonSession["read"];
  readonly onProgress: (progress: ImageProgress) => void;
}

async function readLayout(file: File, { signal, sensitivity }: ReadOptions) {
  const image = await loadPanelSourceImage(file, { signal });
  try {
    const raster = await image.readRaster(signal);
    signal.throwIfAborted();
    return await detectPanelsInBackground(raster, { signal, transferInput: true, readingOrder: "webtoon", sensitivity });
  } finally {
    image.dispose();
  }
}

async function readText(file: File, { signal, onProgress }: ReadOptions, index: number): Promise<ReadBubbles | "failed"> {
  try {
    const { readStudioComicOcrImage } = await import("../../onnx-comic-ocr/studio-comic-ocr-runtime");
    signal.throwIfAborted();
    const url = URL.createObjectURL(file);
    try {
      return await readStudioComicOcrImage(url, { signal, onProgress: stage => onProgress({ index, stage }) });
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    signal.throwIfAborted();
    // 글자를 읽지 못해도 컷 간격은 남기고 화면에 실패한 파일을 표시한다.
    return "failed";
  }
}

export async function readImageReference(files: readonly File[], options: ReadOptions) {
  const { signal, licensed, combine, title, onProgress, comparison, onDialogue } = options;
  if (!licensed || !files.length || files.length > MAX_STORY_CHAPTERS) throw new RangeError("Invalid selection");
  const pages: PageAnalysis[] = [];
  let offset = 0;
  // 앞 장의 원본 픽셀과 인식 세션을 모두 돌려준 뒤 다음 장을 연다.
  for (const [index, file] of files.entries()) {
    signal.throwIfAborted();
    onProgress({ index });
    const layout = await readLayout(file, options);
    signal.throwIfAborted();
    const read = options.recognize ? await readText(file, options, index) : undefined;
    signal.throwIfAborted();
    const episode = combine ? 0 : index;
    const page = measurePage(file.name, layout, read, comparison || onDialogue ? (panel, text) => {
      comparison?.read(episode, offset + panel, text);
      onDialogue?.(episode, offset + panel, text);
    } : undefined, comparison && ((panel, bubbles) => comparison.readGroup(episode, offset + panel, bubbles)));
    pages.push(page);
    if (combine) offset += page.panels.length;
  }
  const episodes = combine ? [combinePages(title, pages)] : pages.map(page => combinePages(page.page.name, [page]));
  return comparison ? episodes.map((episode, i) => ({ ...episode, comparison: comparison.report(i) })) : episodes;
}

export function imageFailure(error: unknown) {
  return error instanceof PanelSourceError ? error.code : "detect";
}
