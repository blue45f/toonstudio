import type {
  Dispatch,
  MutableRefObject,
  SetStateAction,
} from "react";
import {
  areStudioDrawingAssistDocumentsEqual,
  normalizeStudioDrawingAssistDocument,
  type StudioDrawingAssistDocument,
} from "../brush/studio-drawing-assist-document";
import { remapStudioBg3dLtCopiedBundles } from "../contracts/studio-bg3d-lt-copy-remap";
import { remapStudioAutoColorLayerPairCopies } from "../contracts/studio-auto-color-layer-pair-copy";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { CANVAS_W } from "../studio-assets";
import type { StudioClip } from "../workspace/clips";
import { inspectStudioClipMembers } from "../workspace/clip-selection";
import { translateNow } from "@/shared/lib/i18n";
import type { StudioMenu } from "../workspace/editor-tool-model";
import { elBounds } from "../workspace/element-geometry";
import { followStudioElementLinks } from "../workspace/element-links";
import type { El } from "../studio-element-model";
import { projectStudioDocumentRectToViewRect, type StudioViewRotation } from "../studio-view-controls";
import { appendStudioCutRows } from "../canvas/studio-cut-rows";
import { uid } from "../workspace/studio-id";
import {
  createLayerGroup,
  missingLayerGroupIds,
  type LayerGroup,
} from "../layer/layers";
import type { PageState } from "../project/page-state";
import { unionBounds } from "../selection/selection";
import { copyStudioSmartShapeSnapshot } from "../workspace/smart-shape-copy";

/** 새로 넣은 컷이 차지하는 세로 자리(원고 좌표). 화면을 그 자리로 옮길 때만 쓴다. */
export interface StudioInsertedRow {
  readonly top: number;
  readonly height: number;
  readonly columns?: { readonly left: number; readonly width: number; readonly documentWidth: number };
}

/**
 * 새 컷은 맨 아래에 놓여서, 긴 페이지의 위쪽을 보던 중이면 화면에 아무 일도 없어 보인다.
 * 넣은 자리가 다 보이면 null(보던 자리를 그대로 둔다), 아니면 옮길 스크롤 값을 돌려준다.
 */
export function studioInsertedRowScrollTop(
  row: StudioInsertedRow,
  view: { readonly scale: number; readonly scrollTop: number; readonly clientHeight: number },
): number | null {
  const top = row.top * view.scale;
  const bottom = top + row.height * view.scale;
  if (top >= view.scrollTop && bottom <= view.scrollTop + view.clientHeight) return null;
  return Math.max(0, top - 24);
}

interface StudioInsertedRowView {
  readonly wrap: Pick<HTMLElement, "scrollTop" | "scrollLeft" | "clientWidth" | "clientHeight">;
  readonly scale: number;
  readonly rotation: StudioViewRotation;
  readonly flipH: boolean;
}

/** 저장 직후의 페이지가 그대로일 때만, 화면에 그려진 배율과 방향으로 새 컷을 찾는다. */
export function revealStudioInsertedRow(
  row: StudioInsertedRow,
  readPage: () => Pick<PageState, "canvasH"> | undefined,
  readView: () => StudioInsertedRowView | null,
) {
  const page = readPage();
  if (!page) return;
  globalThis.requestAnimationFrame?.(() => {
    if (readPage() !== page) return;
    const view = readView();
    if (!view) return;
    const { wrap, scale, rotation, flipH } = view;
    if (!(scale > 0 && wrap.clientWidth > 0 && wrap.clientHeight > 0)) return;
    const horizontal = rotation === 90 || rotation === 270;
    const projected = projectStudioDocumentRectToViewRect({
      documentWidth: row.columns?.documentWidth ?? 1, documentHeight: page.canvasH,
      x: row.columns?.left ?? 0, width: row.columns?.width ?? 1,
      y: row.top, height: row.height, canvasRotation: rotation, canvasFlipH: flipH,
    });
    // 한 줄 전체를 추가했다면 읽는 방향만 옮긴다. 특정 컷은 화면에서 벗어난 축만 옮긴다.
    if (horizontal || row.columns) {
      const left = studioInsertedRowScrollTop(
        { top: projected.x, height: projected.width },
        { scale, scrollTop: wrap.scrollLeft, clientHeight: wrap.clientWidth },
      );
      if (left !== null) wrap.scrollLeft = left;
    }
    if (!horizontal || row.columns) {
      const top = studioInsertedRowScrollTop(
        { top: projected.y, height: projected.height },
        { scale, scrollTop: wrap.scrollTop, clientHeight: wrap.clientHeight },
      );
      if (top !== null) wrap.scrollTop = top;
    }
  });
}

export function runStudioAddFrame({
  elements, groups, canvasH, canvasW = CANVAS_W, updateActivePage, setSelectedId, setTool,
}: {
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly canvasH: number; readonly canvasW?: number;
  readonly updateActivePage: (patch: Partial<PageState>) => void;
  readonly setSelectedId: Dispatch<SetStateAction<string | null>>;
  readonly setTool: (tool: "select" | "draw") => void;
}): StudioInsertedRow {
  const { added, patch } = appendStudioCutRows(elements, groups, canvasW, canvasH, 1);
  const frame = added[0]!;
  updateActivePage(patch);
  setSelectedId(frame.id);
  setTool("select");
  return { top: frame.y, height: frame.height };
}

export function runStudioEcosystemSampleImportEffect({
  params, ecosystemSampleImportRef, workId, remixId, workHydrated, autosaveChecked,
  hasAutosave, sourceHydrationPending, pagesLength, elementsLength, commitPages,
  setCurrentPageId, setTitle, setQuickStartOpen, setTutorialInitialId,
  setTutorialHubOpen, setError, loadFailedMessage,
}: {
  readonly params: URLSearchParams;
  readonly ecosystemSampleImportRef: MutableRefObject<string | null>;
  readonly workId: string | null;
  readonly remixId: string | null;
  readonly workHydrated: boolean;
  readonly autosaveChecked: boolean;
  readonly hasAutosave: boolean;
  readonly sourceHydrationPending: boolean;
  readonly pagesLength: number;
  readonly elementsLength: number;
  readonly commitPages: (next: PageState[]) => boolean;
  readonly setCurrentPageId: (next: string) => void;
  readonly setTitle: Dispatch<SetStateAction<string>>;
  readonly setQuickStartOpen: Dispatch<SetStateAction<boolean>>;
  readonly setTutorialInitialId: Dispatch<SetStateAction<string | null>>;
  readonly setTutorialHubOpen: Dispatch<SetStateAction<boolean>>;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly loadFailedMessage?: string;
}): (() => void) | undefined {
  const sampleId = params.get("sample");
  if (!sampleId || ecosystemSampleImportRef.current === sampleId) return undefined;
  if (workId || remixId || !workHydrated || !autosaveChecked || hasAutosave || sourceHydrationPending) return undefined;
  if (pagesLength !== 1 || elementsLength > 0) return undefined;
  let cancelled = false;
  void import("../ecosystem/ecosystem-content")
    .then(({ createOriginalSample }) => {
      if (cancelled || ecosystemSampleImportRef.current === sampleId) return;
      const sample = createOriginalSample(sampleId, CANVAS_W, "final", uid);
      if (!commitPages([sample])) return;
      ecosystemSampleImportRef.current = sampleId;
      setCurrentPageId(sample.id);
      setTitle(sample.name ?? "예제 작품");
      setQuickStartOpen(false);
      const tutorialId = params.get("tutorial");
      if (tutorialId) {
        setTutorialInitialId(tutorialId);
        setTutorialHubOpen(true);
      }
      setError(null);
    })
    .catch((cause) => {
      if (cancelled) return;
      ecosystemSampleImportRef.current = sampleId;
      setError(
        cause instanceof Error
          ? cause.message
          : loadFailedMessage ?? "예제 작품을 불러오지 못했어요.",
      );
    });
  return () => {
    cancelled = true;
  };
}

export function runStudioInsertClip({
  clip, setError, spawnCenter, shiftEl, masterEditMode, groups, elements,
  commit, setMenu, setTool,
}: {
  readonly clip: StudioClip;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly spawnCenter: (options: { width: number; height: number; margin?: number }) => [number, number];
  readonly shiftEl: (el: El, dx: number, dy: number) => El;
  readonly masterEditMode: boolean;
  readonly groups: readonly LayerGroup[];
  readonly elements: readonly El[];
  readonly commit: (next: El[], extra?: Partial<PageState>) => boolean;
  readonly setMenu: (update: SetStateAction<StudioMenu | null>) => void;
  readonly setTool: (tool: "select" | "draw") => void;
}): void {
  const plan = inspectStudioClipMembers(clip.els);
  if (!plan.ok) {
    setError(plan.reason);
    return;
  }
  if (masterEditMode && plan.members.some((el) => el.groupId)) {
    setError(translateNow("studio.clip.masterGroup", "그룹을 그대로 쓰려면 마스터 편집을 마친 뒤 원고에 넣어 주세요."));
    return;
  }
  // 원고에서 삽입본의 대사·포즈·재질을 바꿔도 보관한 클립에는 영향을 주지 않는다.
  const clipElements = structuredClone(plan.members);
  const clipBounds = unionBounds(clipElements.map((element) => elBounds(element)));
  const [cx, cy] = spawnCenter({
    width: clipBounds.w,
    height: clipBounds.h,
    margin: 8,
  });
  const dx = cx - (clipBounds.x + clipBounds.w / 2);
  const dy = cy - (clipBounds.y + clipBounds.h / 2);
  const groupMap = new Map<string, string>();
  const idMap = new Map<string, string>();
  const newIds = clipElements.map((e) => { const id = uid(); idMap.set(e.id, id); return id; });
  const newEls = clipElements.map((e, index) => {
    let groupId = e.groupId;
    if (groupId) {
      if (!groupMap.has(groupId)) groupMap.set(groupId, uid());
      groupId = groupMap.get(groupId);
    }
    const shifted = shiftEl(e, dx, dy);
    const copied = { ...shifted, id: newIds[index] ?? e.id, groupId, hidden: false, locked: false };
    return copyStudioSmartShapeSnapshot(shifted, followStudioElementLinks(copied, idMap, false));
  });
  const insertedElements = remapStudioBg3dLtCopiedBundles(remapStudioAutoColorLayerPairCopies(newEls, idMap), masterEditMode, idMap);
  const clipGroups = masterEditMode
    ? []
    : missingLayerGroupIds(insertedElements, groups).map((groupId, index) =>
        createLayerGroup(
          groupId,
          groupMap.size > 1 ? `${clip.name} ${index + 1}` : clip.name,
        ),
      );
  const inserted = commit(
    [...elements, ...insertedElements],
    clipGroups.length > 0 ? { groups: [...groups, ...clipGroups] } : undefined,
  );
  if (!inserted) {
    setError(translateNow("studio.clip.insertFailed", "클립을 넣지 못했어요. 원고의 편집 상태를 확인하고 다시 시도해 주세요."));
    return;
  }
  setMenu(null);
  setTool("select");
}

export function runStudioCommitDrawingAssistDocument({
  update, masterEditMode, currentStudioDrawingAssistDocument, setDrawingAssistPreview, commitPages,
}: {
  readonly update: (current: StudioDrawingAssistDocument) => StudioDrawingAssistDocument;
  readonly masterEditMode: boolean;
  readonly currentStudioDrawingAssistDocument: () => {
    pages: PageState[];
    page: PageState;
    document: StudioDrawingAssistDocument;
    persistedDocument: StudioDrawingAssistDocument;
  } | null;
  readonly setDrawingAssistPreview: (next: null) => void;
  readonly commitPages: (next: PageState[]) => boolean;
}): boolean {
  if (masterEditMode) return false;
  const current = currentStudioDrawingAssistDocument();
  if (!current) return false;
  const next = normalizeStudioDrawingAssistDocument(update(current.document), {
    canvasWidth: studioPageCanvasWidth(current.page),
    canvasHeight: current.page.canvasH,
  });
  if (areStudioDrawingAssistDocumentsEqual(current.persistedDocument, next)) {
    setDrawingAssistPreview(null);
    return true;
  }
  const committed = commitPages(
    current.pages.map((page) => (page.id === current.page.id ? { ...page, drawingAssist: next } : page)),
  );
  setDrawingAssistPreview(null);
  return committed;
}
