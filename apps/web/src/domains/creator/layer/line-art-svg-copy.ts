/** 페이지에 그린 획을 SVG 한 장으로 만들어 복사한다. 내보내기와 같은 직렬화기를 쓴다. */
import { isStudioFrameClipHidden } from "@toonstudio/studio-project-model/frame-clip";

import { countVisibleStudioDrafts, exportWithStudioDraftChoice, STUDIO_DRAFT_EXPORT_DISMISSED, studioExportedPage } from "../export/studio-draft-export";
import { loadStudioSvgExportWorkerClientModule } from "../export/studio-document-export-loaders";

import { isEffectivelyHidden, LAYER_SELECTION_LIMIT, type LayerGroup } from "./layers";

import type { SvgExportEl, SvgExportResult, SvgExportSkipLabel, SvgExportTheme, SvgFrameElLike } from "../export/studio-svg-export-types";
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
  /** «나만 숨기기»와 레이어 하나만 보기로 이 화면에서만 숨긴 것. */
  readonly localHiddenIds?: ReadonlySet<string>;
  /** 방금 그어 아직 `elements`에 없는 획을 원고에 먼저 넣는다. 부르고 나면 새 목록이 온다. */
  readonly settleStrokes?: () => void;
}

export type LineArtCopyResult =
  | {
      readonly kind: "copied"; /** SVG에 들어간 획 */ readonly strokes: number; /** 옮기지 못한 획 */ readonly dropped: number;
      /** 화면과 조금 다른 곳 */ readonly changed: number; /** 아래 레이어로 자른 것이 잘리지 않은 채 담겼는지 */ readonly isUnclipped: boolean;
      /** 작가가 고른 대로 뺀 밑그림 */ readonly drafts: number;
    }
  /** `dismissed`는 밑그림을 어떻게 할지 고르지 않고 닫은 것, `only-drafts`는 밑그림을 빼면 남는 획이 없는 것, `unwritable`은 담을 획을 하나도 옮기지 못한 것이다. */
  | { readonly kind: "denied" | "failed" | "dismissed" | "only-drafts" | "unwritable" };

const panelsOf = (elements: readonly El[]) => elements.filter(({ type }) => type === "frame");

/** 골라 둘 수 있는 만큼 꽉 찼으면 레이어를 통째로 고르다 잘린 것이다. 그 레이어의 나머지도 고른 것으로 본다. */
function pickedIds(elements: readonly El[], selectedIds: readonly string[]): ReadonlySet<string> {
  const ids = new Set(selectedIds);
  if (selectedIds.length !== LAYER_SELECTION_LIMIT) return ids;
  const layers = new Set(elements.flatMap(({ id, groupId }) => (groupId && ids.has(id) ? [groupId] : [])));
  for (const { id, groupId } of elements) if (groupId && layers.has(groupId)) ids.add(id);
  return ids;
}

/** 담을 획을 레이어 순서대로 고른다. 지우개는 제 아래 획의 모양이라 함께 담고 개수에는 넣지 않는다. */
export function lineArtToCopy({ elements, groups, selectedIds, localHiddenIds }: Pick<LineArtSource, "elements" | "groups" | "selectedIds" | "localHiddenIds">): {
  readonly parts: readonly DrawEl[]; readonly strokes: number; /** 작가가 고른 획만 담는지 */ readonly isPicked: boolean;
} {
  const panels = panelsOf(elements);
  const visible = elements.filter((el): el is DrawEl =>
    el.type === "draw" && !isEffectivelyHidden(el, groups) && !localHiddenIds?.has(el.id) && !isStudioFrameClipHidden(el, panels));
  const drawn = visible.filter(({ mode }) => mode !== "eraser");
  const chosen = pickedIds(elements, selectedIds);
  const picked = drawn.filter(({ id }) => chosen.has(id));
  const kept = picked.length > 0 ? picked : drawn;
  const lowest = kept[0] ? visible.indexOf(kept[0]) : visible.length;
  const keep = new Set(kept);
  return { parts: visible.filter((el, index) => keep.has(el) || (el.mode === "eraser" && index > lowest)), strokes: kept.length, isPicked: picked.length > 0 };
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

/** 다른 내보내기와 같은 답으로 밑그림을 빼거나 담는다. 작가가 직접 고른 획은 밑그림이어도 묻지 않고 담는다. */
export async function copyLineArtSvg(source: LineArtSource): Promise<LineArtCopyResult> {
  const { parts, isPicked } = lineArtToCopy(source);
  if (isPicked) return copyParts(source, 0);
  const drafts = countVisibleStudioDrafts([{ elements: parts.filter(({ mode }) => mode !== "eraser"), groups: source.groups }]);
  const result = await exportWithStudioDraftChoice(drafts, () => {
    const page = studioExportedPage(source);
    return copyParts(page, page === source ? 0 : drafts);
  });
  return result === STUDIO_DRAFT_EXPORT_DISMISSED ? { kind: "dismissed" } : result;
}

async function copyParts(source: LineArtSource, drafts: number): Promise<LineArtCopyResult> {
  const { parts, strokes } = lineArtToCopy(source);
  if (strokes === 0) return { kind: "only-drafts" };
  const drawn = new Set(parts.filter(({ mode }) => mode !== "eraser").map(({ id }) => id));
  const outcome = exportLineArt(source, parts).then(({ svg, skipped }) => {
    const dropped = new Set(skipped.filter(({ id, mode }) => mode === "skipped" && drawn.has(id)).map(({ id }) => id));
    const kept = skipped.filter(({ id, mode }) => mode === "approximated" && !dropped.has(id));
    const changed = new Set(kept.filter(({ label }) => !isClipNotice(label)).map(({ id }) => id));
    return { svg, strokes: strokes - dropped.size, dropped: dropped.size, changed: changed.size, isUnclipped: kept.some(({ label }) => isClipNotice(label)) };
  });
  try {
    // 옮긴 획이 없으면 클립보드에 빈 그림을 쓰지 않는다.
    const copied = await copyWhenReady(outcome.then((made) => {
      if (made.strokes === 0) throw new Error("옮길 수 있는 획이 없어요.");
      return made.svg;
    }));
    if (!copied) return { kind: "denied" };
    const { svg: _svg, ...counts } = await outcome;
    return { kind: "copied", ...counts, drafts };
  } catch {
    const made = await outcome.catch(() => null);
    return { kind: made?.strokes === 0 ? "unwritable" : "failed" };
  }
}

const isClipNotice = (label: SvgExportSkipLabel) => typeof label !== "string" && label.code === "clipMaskUnsupported";
