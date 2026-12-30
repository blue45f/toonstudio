import type { StudioComicOcrProgress } from "../../onnx-comic-ocr/studio-comic-ocr-types";
import { detectPanelsInBackground } from "../../panel-detect/panel-detect-client";
import type { PanelDetectSensitivity } from "../../panel-detect/panel-detect-types";
import { loadPanelSourceImage, PanelSourceError } from "../../panel-detect/panel-source-image";
import { MAX_STORY_CHAPTERS } from "../story-adaptation";
import { combinePages, measurePage, type PageAnalysis, type ReadBubbles } from "./image-reference";
import type { ComparisonSession } from "./script-comparison";
import type { ReferenceEpisode } from "./episode-reference";
import type { ImageGroup } from "./reference-image-groups";

export interface ImageProgress {
  readonly index: number;
  readonly stage?: StudioComicOcrProgress;
}

interface ReadOptions {
  readonly signal: AbortSignal;
  readonly licensed: boolean;
  readonly sensitivity: PanelDetectSensitivity;
  readonly recognize: boolean;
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

export async function readImageReference(groups: readonly ImageGroup[], options: ReadOptions) {
  const { signal, licensed, onProgress, comparison, onDialogue } = options;
  const total = groups.reduce((count, group) => count + group.files.length, 0);
  if (!licensed || !total || total > MAX_STORY_CHAPTERS || groups.some(group => !group.files.length)) {
    throw new RangeError("Invalid selection");
  }
  const episodes: ReferenceEpisode[] = [];
  let index = 0;
  for (const [episode, group] of groups.entries()) {
    const pages: PageAnalysis[] = [];
    let offset = 0;
    // 이미지는 한 장씩 처리한다. 파일 진행 순번은 전체에서, 컷 번호는 회차 안에서만 이어진다.
    for (const file of group.files) {
      signal.throwIfAborted();
      onProgress({ index });
      const layout = await readLayout(file, options);
      signal.throwIfAborted();
      const read = options.recognize ? await readText(file, options, index) : undefined;
      signal.throwIfAborted();
      const page = measurePage(file.name, layout, read, comparison || onDialogue ? (panel, text) => {
        comparison?.read(episode, offset + panel, text);
        onDialogue?.(episode, offset + panel, text);
      } : undefined, comparison && ((panel, bubbles) => comparison.readGroup(episode, offset + panel, bubbles)));
      pages.push(page);
      offset += page.panels.length;
      index++;
    }
    const merged = combinePages(group.title, pages);
    episodes.push(group.incomplete ? { ...merged, missingPages: true, check: true } : merged);
  }
  return comparison ? episodes.map((episode, i) => ({ ...episode, comparison: comparison.report(i) })) : episodes;
}

export function imageFailure(error: unknown) {
  return error instanceof PanelSourceError ? error.code : "detect";
}
