/** 페이지에 그린 획을 SVG 한 장으로 만들어 복사한다. 내보내기와 같은 직렬화기를 쓴다. */
import { isStudioFrameClipHidden } from "@toonstudio/studio-project-model/frame-clip";

import { loadStudioSvgExportWorkerClientModule } from "../export/studio-document-export-loaders";

import { isEffectivelyHidden, type LayerGroup } from "./layers";

import type { SvgExportEl, SvgExportResult, SvgExportTheme, SvgFrameElLike } from "../export/studio-svg-export-types";
import type { DrawEl, El } from "../studio-element-model";

import { copyText } from "@/shared/lib/copy-text";

export interface LineArtSource {
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly width: number;
  readonly height: number;
  readonly theme?: SvgExportTheme;
  /** 고른 레이어. 그 안에 획이 있으면 그 획만 담는다. */
  readonly selectedIds: readonly string[];
  /** 방금 그어 아직 `elements`에 없는 획을 원고에 먼저 넣는다. 부르고 나면 새 목록이 온다. */
  readonly settleStrokes?: () => void;
}

export type LineArtCopyResult =
  | { readonly kind: "copied"; readonly strokes: number; /** 화면과 조금 다른 획 */ readonly changed: number; /** 옮기지 못한 획 */ readonly dropped: number }
  | { readonly kind: "denied" | "failed" };

const panelsOf = (elements: readonly El[]) => elements.filter(({ type }) => type === "frame");

/** 담을 획을 레이어 순서대로 고른다. 지우개는 제 아래 획의 모양이라 함께 담고 개수에는 넣지 않는다. */
export function lineArtToCopy({ elements, groups, selectedIds }: Pick<LineArtSource, "elements" | "groups" | "selectedIds">): {
  readonly parts: readonly DrawEl[]; readonly strokes: number;
} {
  const panels = panelsOf(elements);
  const visible = elements.filter((el): el is DrawEl =>
    el.type === "draw" && !isEffectivelyHidden(el, groups) && !isStudioFrameClipHidden(el, panels));
  const drawn = visible.filter(({ mode }) => mode !== "eraser");
  const picked = drawn.filter(({ id }) => selectedIds.includes(id));
  const kept = picked.length > 0 ? picked : drawn;
  const lowest = kept[0] ? visible.indexOf(kept[0]) : visible.length;
  return { parts: visible.filter((el, index) => kept.includes(el) || (el.mode === "eraser" && index > lowest)), strokes: kept.length };
}

async function exportLineArt(source: LineArtSource, parts: readonly DrawEl[]): Promise<SvgExportResult> {
  const { runStudioSvgExportWorker } = await loadStudioSvgExportWorkerClientModule();
  const { result } = await runStudioSvgExportWorker({
    width: source.width, height: source.height, theme: source.theme, transparentBg: true, groups: source.groups,
    elements: parts as unknown as readonly SvgExportEl[],
    clipPanels: panelsOf(source.elements) as unknown as readonly SvgFrameElLike[],
  });
  return result;
}

/** 사파리는 누른 그 순간에 쓰기를 시작해야 허락한다. 글이 아직 없으니 약속을 먼저 건네고, 안 되면 다 된 글을 쓴다. */
async function copyWhenReady(text: Promise<string>): Promise<boolean> {
  const clipboard = globalThis.navigator?.clipboard;
  if (typeof clipboard?.write === "function" && typeof ClipboardItem === "function") {
    try {
      await clipboard.write([new ClipboardItem({ "text/plain": text.then((svg) => new Blob([svg], { type: "text/plain" })) })]);
      return true;
    } catch {
      // 약속을 받지 않는 브라우저이거나 만들지 못했다. 아래에서 다시 가른다.
    }
  }
  return copyText(await text);
}

export async function copyLineArtSvg(source: LineArtSource): Promise<LineArtCopyResult> {
  const { parts, strokes } = lineArtToCopy(source);
  const exporting = exportLineArt(source, parts);
  try {
    const copied = await copyWhenReady(exporting.then(({ svg }) => svg));
    if (!copied) return { kind: "denied" };
    const { skipped } = await exporting;
    const dropped = new Set(skipped.filter(({ mode }) => mode === "skipped").map(({ id }) => id));
    const changed = new Set(skipped.filter(({ id, mode }) => mode === "approximated" && !dropped.has(id)).map(({ id }) => id));
    return { kind: "copied", strokes, changed: changed.size, dropped: dropped.size };
  } catch {
    return { kind: "failed" };
  }
}
