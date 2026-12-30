import {
  STUDIO_COMIC_OCR_LIMITS,
  type StudioComicOcrBlock, type StudioComicOcrBox, type StudioComicOcrResult,
} from "../../onnx-comic-ocr/studio-comic-ocr-types";
import type { DetectedPanel, PanelDetectResult, PanelRect } from "../../panel-detect/panel-detect-types";
import { readSubplotCues } from "../story-subplots";
import type { ReferenceEpisode, ReferencePage, ReferencePanel } from "./episode-reference";

type Frame = Pick<DetectedPanel, "order" | "level" | "warnings" | keyof PanelRect>;
type Layout = Pick<PanelDetectResult, "width" | "height" | "level" | "undetectable"> & { readonly panels: readonly Frame[] };
export type ReadBubbles = Pick<StudioComicOcrResult, "width" | "height" | "bubbles" | "skippedEmpty" | "skippedVertical"> & {
  readonly blocks: readonly Pick<StudioComicOcrBlock, "kind" | "text" | "textBox" | "confidence">[];
};

function locateBox(box: StudioComicOcrBox, frames: readonly Frame[]) {
  const width = box.x2 - box.x1;
  const height = box.y2 - box.y1;
  if (width <= 0 || height <= 0) return -1;
  let found = -1;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (!frame) continue;
    const w = Math.min(frame.x + frame.width, box.x2) - Math.max(frame.x, box.x1);
    const h = Math.min(frame.y + frame.height, box.y2) - Math.max(frame.y, box.y1);
    if (w <= 0 || h <= 0) continue;
    // 한 컷에 70% 이상 들어가고, 다른 컷에 15% 넘게 걸치지 않아야 한다.
    const coverage = w * h / (width * height);
    if (coverage <= 0.15) continue;
    if (coverage < 0.7 || found !== -1) return -1;
    found = i;
  }
  return found;
}

export interface PageAnalysis {
  readonly page: ReferencePage;
  readonly panels: readonly ReferencePanel[];
  readonly check: boolean;
}

export function measurePage(
  name: string, layout: Layout, read?: ReadBubbles | "failed", onDialogue?: (panel: number, text: string) => void,
  onGroup?: (panel: number, bubbles: readonly string[]) => void,
): PageAnalysis {
  const frames = [...layout.panels].sort((a, b) => a.order - b.order);
  const counts = frames.map(() => ({ dialogue: 0, characters: 0, cues: new Set<string>() }));
  let ocr: ReferencePage["ocr"];
  if (!read || read === "failed") ocr = read;
  else if (read.width !== layout.width || read.height !== layout.height) ocr = "dimensions";
  else {
    let weak = 0, unplaced = 0, freeText = 0;
    const groups = onGroup && !layout.undetectable.length && !read.skippedEmpty && !read.skippedVertical
      ? new Map<number, string[]>() : undefined;
    for (const block of read.blocks) {
      if (block.kind !== "bubble-text") { freeText++; continue; }
      if (!Number.isFinite(block.confidence) || block.confidence > 1
        || block.confidence < STUDIO_COMIC_OCR_LIMITS.lowConfidence || !block.text.trim()) { weak++; continue; }
      const index = locateBox(block.textBox, frames);
      const frame = frames[index], tally = counts[index];
      if (!frame || !tally) { unplaced++; continue; }
      if (layout.level !== "low" && frame.level !== "low" && !frame.warnings.length) {
        onDialogue?.(index + 1, block.text);
        if (groups) {
          const group = groups.get(index) ?? [];
          group.push(block.text);
          groups.set(index, group);
        }
      }
      tally.dialogue++;
      tally.characters += Array.from(block.text.replace(/\s/gu, "")).length;
      for (const word of readSubplotCues(block.text)) tally.cues.add(word);
    }
    // 위치를 모르는 말풍선이 사이에 있었을 수 있으면 그 장에서는 한 줄을 추정하지 않는다.
    if (groups && onGroup && !weak && !unplaced) {
      for (const [index, bubbles] of groups) if (bubbles.length > 1) onGroup(index + 1, bubbles);
    }
    ocr = { bubbles: read.bubbles, weak, unplaced, freeText, skippedEmpty: read.skippedEmpty, skippedVertical: read.skippedVertical };
  }
  let bottom = 0;
  const panels = frames.map((frame, i) => {
    // 나란한 칸 다음의 여백은 앞줄에서 가장 아래까지 내려온 칸을 기준으로 잰다.
    const gap = i ? Math.max(0, frame.y - bottom) : undefined;
    bottom = Math.max(bottom, frame.y + frame.height);
    const uncertain = layout.level === "low" || frame.level === "low" || frame.warnings.length > 0;
    const tally = typeof ocr === "object" ? counts[i] : undefined;
    return {
      number: i + 1,
      height: frame.height,
      gap,
      uncertain,
      dialogue: tally?.dialogue,
      characters: tally?.characters,
      cues: tally && !uncertain ? [...tally.cues] : undefined,
    };
  });
  const uncertain = panels.filter(panel => panel.uncertain).length;
  const unresolved = layout.undetectable.length;
  return {
    page: { name, count: panels.length, uncertain, unresolved, ocr },
    panels,
    check: !panels.length || !!uncertain || !!unresolved || layout.level === "low",
  };
}

export function combinePages(title: string, pages: readonly PageAnalysis[]): ReferenceEpisode {
  const panels = pages.flatMap(item => item.panels).map((panel, i) => ({ ...panel, number: i + 1 }));
  return { title, panels, count: panels.length, check: pages.some(item => item.check), pages: pages.map(item => item.page) };
}
