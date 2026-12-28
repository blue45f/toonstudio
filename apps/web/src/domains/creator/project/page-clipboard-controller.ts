import { useEffect, useRef, useState, type RefObject } from "react";

import { studioBg3dSixPassCopyUnavailableReason } from "../studio-cuttoon-editor/runtime/bg3d-six-pass/studio-bg3d-six-pass-copy-guard";
import { remapStudioBg3dLtCopiedBundles } from "../contracts/studio-bg3d-lt-copy-remap";
import { hasTrack, normalizeAnimationTimelineDoc } from "../timeline/anim-tracks";
import {
  isStudioPasteScopeCurrent,
  shouldHandleStudioEditEvent,
} from "../studio-edit-controls";
import { planAtomicSelectionTranslation } from "../workspace/group-selection";
import { uid } from "../workspace/studio-id";
import { STUDIO_INSERT_BATCH_MAX_ITEMS } from "../workspace/insert-batch-limits";
import { createLayerGroup, missingLayerGroupIds, type LayerGroup } from "../layer/layers";
import {
  isStudioOpenRasterDropFile,
  loadStudioCanvasImageFile,
} from "../studio-legacy-editor-runtime-helpers";
import {
  buildClipboardPayload,
  clipboardPayloadMatchesMembers,
  collectCopyElements,
  parseClipboardPayload,
  planClipboardPaste,
  readClipboardFallback,
  serializeClipboardPayload,
  studioClipboardFallbackStorageKey,
  withPageMeta,
  writeClipboardFallback,
  type StudioClipboardPayload,
} from "../studio-page-meta";
import { osClipboardImageFileFromItems, readOsClipboardImageFile } from "../clipboard/studio-clipboard-image";
import { withShotTag } from "../canvas/panel-shot-tags";

import type { AnimationTimelineDoc } from "../timeline/anim-tracks";
import { acrossStudioStrokes, type StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { Tool } from "../workspace/editor-tool-model";
import type { El, ImageEl } from "../studio-element-model";
import {
  createCanvasImageElement,
  type CanvasImagePlacement,
} from "../studio-image-placement";
import type { PageState } from "./page-state";

export interface StudioDuplicateSelectionOptions {
  readonly placement?: "cascade" | "in-place";
  readonly patch?: Partial<El>;
  readonly translation?: {
    readonly deltaX: number;
    readonly deltaY: number;
  };
  readonly announcement?: string;
}

const STUDIO_CLIPBOARD_IMAGE_EXTENSION =
  /\.(?:avif|apng|bmp|dib|gif|hdr|jpe?g|png|tga|icb|vda|vst|ppm|pam|qoi|tif|tiff|webp)$/iu;

function isStudioClipboardImageFile(file: File): boolean {
  return (
    file.type.trim().toLowerCase().startsWith("image/") ||
    STUDIO_CLIPBOARD_IMAGE_EXTENSION.test(file.name) ||
    isStudioOpenRasterDropFile(file)
  );
}

function studioClipboardFileFingerprint(file: File): string {
  return [file.name, file.type, file.size].join(":");
}

/**
 * Clipboard implementations are inconsistent: Chromium usually exposes copied images through
 * DataTransfer.items, while Safari/WebKit and OS file-copy paths can surface them only in files.
 * Merge both sources and de-duplicate so one Cmd/Ctrl+V never creates the same layer twice.
 * 크로미움은 두 목록을 읽을 때마다 File을 새로 만들어 lastModified가 읽은 시각이 된다. 시각은 비교하지 않고,
 * 이름과 크기가 같은 다른 그림은 살도록 items의 파일 하나가 files의 파일 하나만 지운다.
 */
export function studioClipboardImageFiles(
  clipboardData: Pick<DataTransfer, "items" | "files"> | null | undefined,
): File[] {
  if (!clipboardData) return [];
  const itemFiles: File[] = [];
  for (const item of Array.from(clipboardData.items ?? [])) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file && isStudioClipboardImageFile(file)) itemFiles.push(file);
  }
  const itemFingerprints = itemFiles.map(studioClipboardFileFingerprint);
  const fileFallbacks = Array.from(clipboardData.files ?? []).filter((file) => {
    if (!isStudioClipboardImageFile(file)) return false;
    const seen = itemFingerprints.indexOf(studioClipboardFileFingerprint(file));
    if (seen >= 0) itemFingerprints.splice(seen, 1);
    return seen < 0;
  });
  return [...itemFiles, ...fileFallbacks];
}

type LoadedStudioClipboardImage = Awaited<ReturnType<typeof loadStudioCanvasImageFile>>;

async function loadStudioClipboardImages(
  files: readonly File[],
): Promise<PromiseSettledResult<LoadedStudioClipboardImage>[]> {
  const results = new Array<PromiseSettledResult<LoadedStudioClipboardImage>>(files.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < files.length) {
      const index = nextIndex;
      nextIndex += 1;
      const file = files[index]!;
      try {
        results[index] = {
          status: "fulfilled",
          value: await loadStudioCanvasImageFile(file),
        };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(2, files.length) }, () => worker()),
  );
  return results;
}

export interface UseStudioPageClipboardOptions {
  readonly activePage: PageState;
  readonly pages: PageState[];
  readonly masterEditMode: boolean;
  readonly activeSurfaceReviewLocked: boolean;
  readonly activeSurfaceReviewLockedRef: RefObject<boolean>;
  readonly collaborationDocumentLocked: boolean;
  readonly collaborationLockMessage: () => string;
  readonly elements: El[];
  readonly selectedId: string | null;
  readonly marqueeIds: string[];
  readonly groups: LayerGroup[];
  readonly animTimeline: AnimationTimelineDoc;
  readonly canvasW: number;
  readonly canvasH: number;
  readonly editing: { id: string } | null;
  readonly timelapseCapturing: boolean;
  readonly studioAuthUserId: string | null;
  readonly workId: string | null;
  readonly currentPageIdRef: RefObject<string>;
  readonly masterEditModeRef: RefObject<boolean>;
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly deleteLayerElements: (ids: string[], keepGroups?: boolean) => boolean;
  readonly commit: (
    nextElements: El[],
    extraPatch?: Partial<Omit<PageState, "id" | "elements">>,
  ) => boolean;
  readonly commitPages: (nextPages: PageState[]) => boolean;
  readonly nextAssetInsertionPlacement: () => CanvasImagePlacement;
  /** 렌더를 기다리지 않은 지금의 요소. 연달아 붙인 그림이 서로를 덮지 않게 한다. */
  readonly readCurrentElements: () => readonly El[];
  readonly setMarqueeIds: (ids: string[]) => void;
  readonly setSelectedId: (id: string | null) => void;
  readonly setTool: (tool: Tool) => void;
  readonly announceDrawingShortcut: (text: string) => void;
  readonly setError: (error: string | null) => void;
}

export function useStudioPageClipboard({
  activePage,
  pages,
  masterEditMode,
  activeSurfaceReviewLocked,
  activeSurfaceReviewLockedRef,
  collaborationDocumentLocked,
  collaborationLockMessage,
  elements,
  selectedId,
  marqueeIds,
  groups,
  animTimeline,
  canvasW,
  canvasH,
  editing,
  timelapseCapturing,
  studioAuthUserId,
  workId,
  currentPageIdRef,
  masterEditModeRef,
  captureStudioMutationTicket,
  canApplyStudioMutation,
  deleteLayerElements,
  commit,
  commitPages,
  nextAssetInsertionPlacement,
  readCurrentElements,
  setMarqueeIds,
  setSelectedId,
  setTool,
  announceDrawingShortcut,
  setError,
}: UseStudioPageClipboardOptions) {
  const [metaEditPageId, setMetaEditPageId] = useState<string | null>(null);

  function commitPageMeta(pageId: string, patch: { name?: string | null; note?: string | null }) {
    const next = withPageMeta(pages, pageId, patch);
    if (next !== pages) commitPages(next);
  }

  function commitShotTag(
    pageId: string,
    patch: { shotType?: string | null; cameraAngle?: string | null },
  ) {
    const next = withShotTag(pages, pageId, patch);
    if (next !== pages) commitPages(next);
  }

  const pendingImagePastesRef = useRef(new Map<StudioEditorMutationTicket, { pageId: string; master: boolean }>());
  const pasteSeqRef = useRef<{ key: string; count: number }>({ key: "", count: 0 });
  const studioClipboardPayloadRef = useRef<StudioClipboardPayload | null>(null);
  const studioClipboardScopeKey = studioClipboardFallbackStorageKey({
    authScopeKey: studioAuthUserId,
    workId,
  });
  const studioClipboardScopeRef = useRef(studioClipboardScopeKey);
  if (studioClipboardScopeRef.current !== studioClipboardScopeKey) {
    studioClipboardScopeRef.current = studioClipboardScopeKey;
    studioClipboardPayloadRef.current = null;
    pasteSeqRef.current = { key: "", count: 0 };
  }

  function studioClipboardSessionStorage(): Storage | null {
    try {
      return typeof globalThis.sessionStorage === "undefined" ? null : globalThis.sessionStorage;
    } catch {
      return null;
    }
  }

  function captureSelectedStudioClipboard(): {
    payload: StudioClipboardPayload;
    memberIds: string[];
  } | null {
    const members = collectCopyElements(elements, selectedId, marqueeIds);
    if (members.length === 0) return null;
    const unavailable = studioBg3dSixPassCopyUnavailableReason(members);
    if (unavailable) { setError(unavailable); return null; }
    const memberIds = members.map((member) => member.id);
    const expectedGroupIds = masterEditMode
      ? []
      : [
          ...new Set(
            members.flatMap((member) =>
              member.groupId && groups.some((group) => group.id === member.groupId)
                ? [member.groupId]
                : [],
            ),
          ),
        ];
    const expectedTrackIds = masterEditMode
      ? []
      : members
          .filter((member) => member.type === "image" && hasTrack(animTimeline, member.id))
          .map((member) => member.id);
    const payload = buildClipboardPayload(
      members,
      {
        canvasW,
        canvasH,
        pageId: activePage.id,
      },
      Date.now(),
      masterEditMode
        ? undefined
        : {
            groups,
            animationTimeline: animTimeline,
          },
    );
    if (
      !clipboardPayloadMatchesMembers(payload, memberIds, {
        groupIds: expectedGroupIds,
        trackIds: expectedTrackIds,
      })
    ) {
      setError("선택한 레이어에 안전하게 복사할 수 없는 데이터가 있어 작업을 취소했어요.");
      return null;
    }
    return {
      payload,
      memberIds,
    };
  }

  function persistStudioClipboardPayload(payload: StudioClipboardPayload) {
    studioClipboardPayloadRef.current = payload;
    writeClipboardFallback(studioClipboardSessionStorage(), payload, studioClipboardScopeKey);
    void globalThis.navigator?.clipboard?.writeText(serializeClipboardPayload(payload)).catch(() => {});
    pasteSeqRef.current = { key: "", count: 0 };
  }

  function copySelectedElements(): boolean {
    const captured = captureSelectedStudioClipboard();
    if (!captured) return false;
    persistStudioClipboardPayload(captured.payload);
    return true;
  }

  function cutSelectedElements(): boolean {
    if (activeSurfaceReviewLocked) return false;
    const captured = captureSelectedStudioClipboard();
    if (!captured) return false;
    persistStudioClipboardPayload(captured.payload);
    if (!deleteLayerElements(captured.memberIds, false)) return false; // 레이어째 옮기는 일이므로 빈 레이어를 남기지 않는다.
    announceDrawingShortcut("잘라내기");
    return true;
  }

  function applyStudioClipboardPayload(
    payload: StudioClipboardPayload,
    placement: "cascade" | "in-place",
    announcement?: string,
    singleElementPatch?: Partial<El>,
    translation?: StudioDuplicateSelectionOptions["translation"],
  ): boolean {
    if (activeSurfaceReviewLocked) return false;
    const samePage = payload.source.pageId === activePage.id;
    const seqKey = `${payload.copiedAt}:${activePage.id}`;
    let nextPasteSequence: { key: string; count: number } | null = null;
    let offsetSteps: number | undefined;
    if (placement === "in-place") {
      offsetSteps = 0;
    } else if (samePage) {
      const count = pasteSeqRef.current.key === seqKey ? pasteSeqRef.current.count + 1 : 1;
      nextPasteSequence = { key: seqKey, count };
      offsetSteps = count;
    }
    const plan = planClipboardPaste(
      payload,
      { canvasW, canvasH, pageId: activePage.id },
      uid,
      offsetSteps === undefined ? undefined : { offsetSteps },
    );
    if (!plan) return false;
    const plannedElements = plan.els as unknown as El[];
    const unavailable = studioBg3dSixPassCopyUnavailableReason(plannedElements);
    if (unavailable) { setError(unavailable); return false; }
    const patchedPlannedElements = singleElementPatch && plannedElements.length === 1
      ? [{
          ...plannedElements[0],
          ...singleElementPatch,
          // The clipboard planner owns identity remapping; gesture patches may never restore the source id.
          id: plannedElements[0]!.id,
        } as El]
      : plannedElements;
    if (
      translation
      && (!Number.isFinite(translation.deltaX) || !Number.isFinite(translation.deltaY))
    ) {
      return false;
    }
    const placedPlannedElements = translation
      ? planAtomicSelectionTranslation({
          items: patchedPlannedElements,
          selectedIds: patchedPlannedElements.map((element) => element.id),
          deltaX: translation.deltaX,
          deltaY: translation.deltaY,
          isLocked: () => false,
        })
      : patchedPlannedElements;
    // Place the selected anchor before bundle remapping so linked 3D companions inherit it too.
    const copiedIdMap = new Map(
      payload.els.flatMap((el, index) => (plan.ids[index] ? [[el.id, plan.ids[index]]] : [])),
    );
    const insertedElements = remapStudioBg3dLtCopiedBundles(
      placedPlannedElements,
      masterEditMode,
      copiedIdMap,
    );
    const insertedGroupIds = new Set(
      insertedElements.flatMap((element) => (element.groupId ? [element.groupId] : [])),
    );
    const preservedPastedGroups = plan.groups.filter((group) => insertedGroupIds.has(group.id));
    const pastedGroups = masterEditMode
      ? []
      : [
          ...preservedPastedGroups,
          ...missingLayerGroupIds(insertedElements, [...groups, ...preservedPastedGroups]).map(
            (groupId, index) =>
              createLayerGroup(
                groupId,
                `붙여넣은 그룹 ${groups.length + preservedPastedGroups.length + index + 1}`,
              ),
          ),
        ];
    const hasPastedAnimationTracks = !masterEditMode && Object.keys(plan.animationTracks).length > 0;
    const nextAnimationTimeline = hasPastedAnimationTracks
      ? normalizeAnimationTimelineDoc({
          ...animTimeline,
          frameCount: Math.max(animTimeline.frameCount, plan.animationFrameCount ?? 1),
          tracks: { ...animTimeline.tracks, ...plan.animationTracks },
        })
      : animTimeline;
    const extraPatch: Partial<Omit<PageState, "id" | "elements">> = {
      ...(pastedGroups.length > 0 ? { groups: [...groups, ...pastedGroups] } : {}),
      ...(hasPastedAnimationTracks ? { animTimeline: nextAnimationTimeline } : {}),
    };
    if (
      !commit(
        [...elements, ...insertedElements],
        Object.keys(extraPatch).length > 0 ? extraPatch : undefined,
      )
    ) {
      return false;
    }
    if (nextPasteSequence) pasteSeqRef.current = nextPasteSequence;
    setMarqueeIds(plan.ids.length > 1 ? plan.ids : []);
    setSelectedId(plan.ids.length === 1 ? plan.ids[0] : null);
    setTool("select");
    announceDrawingShortcut(
      announcement ?? (placement === "in-place" ? "현재 위치에 붙여넣기" : "붙여넣기"),
    );
    return true;
  }

  /** 붙인 순간의 페이지와 자리에 그림을 넣는다. 그림을 푸는 사이 원고가 바뀌므로 넣을 때 원고를 다시 읽는다. */
  async function insertClipboardImages(files: readonly File[], mutationTicket = acrossStudioStrokes(captureStudioMutationTicket())): Promise<boolean> {
    if (files.length === 0) return false;
    if (activeSurfaceReviewLockedRef.current) {
      setError(
        collaborationDocumentLocked
          ? collaborationLockMessage()
          : "이 페이지는 검토 잠금 상태예요. 잠금을 해제한 뒤 이미지를 붙여넣어 주세요.",
      );
      return false;
    }
    const clipboardImages = files.slice(0, STUDIO_INSERT_BATCH_MAX_ITEMS);
    const omittedCount = files.length - clipboardImages.length;
    const targetPageId = activePage.id;
    const targetMasterEditMode = masterEditMode;
    const placements = clipboardImages.map(() => nextAssetInsertionPlacement());
    pendingImagePastesRef.current.set(mutationTicket, { pageId: targetPageId, master: targetMasterEditMode });
    try {
      const decoded = await loadStudioClipboardImages(clipboardImages);
      if (
        !isStudioPasteScopeCurrent({
          mutationAllowed: canApplyStudioMutation(mutationTicket),
          reviewLocked: activeSurfaceReviewLockedRef.current,
          targetPageId,
          currentPageId: currentPageIdRef.current,
          targetMasterEditMode,
          currentMasterEditMode: masterEditModeRef.current,
        })
      ) {
        announceDrawingShortcut("페이지나 원고 상태가 바뀌어 이미지 붙여 넣기를 취소했어요");
        return false;
      }

      const failures: string[] = [];
      const prepared = decoded.flatMap((result, index) => {
        const file = clipboardImages[index]!;
        if (result.status === "rejected") {
          const message = result.reason instanceof Error ? result.reason.message : "이미지 준비 실패";
          failures.push(`${file.name || "클립보드 이미지"}: ${message}`);
          return [];
        }
        return [{ file, placement: placements[index]!, image: result.value, index }];
      });
      const omittedMessage = omittedCount > 0
        ? `최대 ${STUDIO_INSERT_BATCH_MAX_ITEMS}개 제한으로 ${omittedCount}개 제외`
        : null;
      if (prepared.length === 0) {
        setError(
          [failures[0] ?? "붙여 넣을 수 있는 이미지를 찾지 못했어요.", omittedMessage].filter(Boolean).join(" · "),
        );
        return false;
      }

      const inserted = prepared.map(({ file, image, index, placement }) => ({
        ...createCanvasImageElement({
          id: uid(),
          src: image.src,
          canvasWidth: canvasW,
          canvasHeight: canvasH,
          sourceWidth: image.width,
          sourceHeight: image.height,
          placement,
        }),
        ...(image.isAnimatedGif ? { isAnimatedGif: true } : {}),
        name: file.name.trim() || (prepared.length > 1 ? `클립보드 이미지 ${index + 1}` : "클립보드 이미지"),
        ...(image.frames && image.frames.length > 1
          ? {
              frames: image.frames,
              frameFps: image.frameFps,
              frameLoop: image.frameLoop,
              activeFrameId: image.frames[0]!.id,
            }
          : {}),
      } as ImageEl));
      // Only an admitted mutation from this paste can advance another pending paste's ticket.
      // The generation cannot be inferred from unchanged element IDs (metadata/restore also changes it).
      const companions = [...pendingImagePastesRef.current].filter(([ticket, target]) =>
        target.pageId === targetPageId && target.master === targetMasterEditMode && canApplyStudioMutation(ticket));
      setError(null);
      const committed = commit([...readCurrentElements(), ...inserted]);
      if (committed) {
        const received = new Set(readCurrentElements().map(({ id }) => id));
        if (inserted.every(({ id }) => received.has(id))) {
          const latest = captureStudioMutationTicket();
          for (const [ticket] of companions) ticket.documentGeneration = latest.documentGeneration;
        }

        if (inserted.length > 1) setMarqueeIds(inserted.map((element) => element.id));
        setSelectedId(inserted.length === 1 ? inserted[0]!.id : null);
        setTool("select");
        announceDrawingShortcut(
          inserted.length === 1
            ? "클립보드 이미지 붙여넣기"
            : `클립보드 이미지 ${inserted.length}개 붙여넣기`,
        );
      }
      const issues = [
        ...(failures.length > 0 ? [`${failures.length}개 실패 · ${failures[0]}`] : []),
        ...(omittedMessage ? [omittedMessage] : []),
      ];
      if (issues.length > 0) {
        setError(`${committed ? inserted.length : 0}개 삽입 · ${issues.join(" · ")}`);
      } else if (!committed) {
        setError("이미지를 캔버스에 넣지 못했어요.");
      }
      return committed;
    } finally { pendingImagePastesRef.current.delete(mutationTicket); }
  }

  async function pasteStudioElementsFromClipboard(placement: "cascade" | "in-place"): Promise<boolean> {
    if (activeSurfaceReviewLocked) {
      setError(
        collaborationDocumentLocked
          ? collaborationLockMessage()
          : "이 페이지는 검토 잠금 상태예요. 잠금을 해제한 뒤 붙여넣어 주세요.",
      );
      return false;
    }
    const mutationTicket = acrossStudioStrokes(captureStudioMutationTicket());
    const targetPageId = activePage.id;
    const targetMasterEditMode = masterEditMode;

    let systemInspected = false;
    let unsupportedSystemContent = false;
    let systemPayload: StudioClipboardPayload | null = null;
    let systemImage: File | null = null;
    const clipboard = globalThis.navigator?.clipboard;
    try {
      if (clipboard && typeof clipboard.read === "function") {
        const items = await clipboard.read();
        systemInspected = true;
        for (const item of items) {
          if (item.types.includes("text/plain")) {
            const text = await (await item.getType("text/plain")).text();
            systemPayload = parseClipboardPayload(text);
            if (!systemPayload && text.trim()) unsupportedSystemContent = true;
          }
          if (item.types.some((type) => type.startsWith("image/"))) {
            unsupportedSystemContent = true;
          }
          if (systemPayload) break;
        }
        if (!systemPayload && placement === "cascade") systemImage = await osClipboardImageFileFromItems(items);
      } else if (clipboard && typeof clipboard.readText === "function") {
        const text = await clipboard.readText();
        systemInspected = true;
        systemPayload = parseClipboardPayload(text);
        unsupportedSystemContent = !systemPayload && text.trim().length > 0;
      }
    } catch {
      // Clipboard read permission is optional. The in-memory/session fallback remains authoritative.
    }

    if (
      !isStudioPasteScopeCurrent({
        mutationAllowed: canApplyStudioMutation(mutationTicket),
        reviewLocked: activeSurfaceReviewLockedRef.current,
        targetPageId,
        currentPageId: currentPageIdRef.current,
        targetMasterEditMode,
        currentMasterEditMode: masterEditModeRef.current,
      })
    ) {
      announceDrawingShortcut("페이지나 원고 상태가 바뀌어 붙여 넣기를 취소했어요");
      return false;
    }

    if (systemPayload) return applyStudioClipboardPayload(systemPayload, placement);
    if (systemImage) return insertClipboardImages([systemImage], mutationTicket);
    if (systemInspected && unsupportedSystemContent) {
      announceDrawingShortcut("외부 이미지·텍스트는 ⌘V 또는 이미지 파일 붙여넣기를 사용하세요");
      return false;
    }
    const fallback =
      studioClipboardPayloadRef.current ??
      readClipboardFallback(studioClipboardSessionStorage(), studioClipboardScopeKey);
    if (fallback) return applyStudioClipboardPayload(fallback, placement);
    announceDrawingShortcut("붙여 넣을 Studio 요소가 없어요");
    return false;
  }

  function duplicateSelected(options?: StudioDuplicateSelectionOptions): boolean {
    const captured = captureSelectedStudioClipboard();
    if (!captured) return false;
    // Keep the established keyboard/menu path byte-for-byte visible to boundary tests and callers.
    if (!options) {
      return applyStudioClipboardPayload(captured.payload, "cascade", "복제");
    }
    return applyStudioClipboardPayload(
      captured.payload,
      options.placement ?? "cascade",
      options.announcement ?? "복제",
      options.patch,
      options.translation,
    );
  }

  const pasteRef = useRef<(e: ClipboardEvent) => void>(() => {});
  useEffect(() => {
    pasteRef.current = (e: ClipboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.getAttribute("role") === "textbox");
      const insideShortcutBoundary =
        target !== null &&
        target.closest("[data-studio-shortcut-boundary='true'], [aria-modal='true']") !== null;
      const modalOpen =
        typeof document !== "undefined" &&
        [...document.querySelectorAll<HTMLElement>("[aria-modal='true']")].some(
          (modal) => !modal.hidden && !modal.inert && modal.getClientRects().length > 0,
        );
      if (
        !e.isTrusted ||
        !shouldHandleStudioEditEvent({
          defaultPrevented: e.defaultPrevented,
          typing,
          editing: Boolean(editing),
          insideShortcutBoundary,
          modalOpen,
          timelapseCapturing,
        })
      ) {
        return;
      }
      const clipboardText = e.clipboardData?.getData("text/plain") ?? "";
      const allClipboardImages = studioClipboardImageFiles(e.clipboardData);
      const hasClipboardImage = allClipboardImages.length > 0;
      const elementPayload =
        parseClipboardPayload(clipboardText) ??
        (clipboardText.trim() || hasClipboardImage
          ? null
          : studioClipboardPayloadRef.current ??
            readClipboardFallback(studioClipboardSessionStorage(), studioClipboardScopeKey));
      if (elementPayload && applyStudioClipboardPayload(elementPayload, "cascade")) {
        e.preventDefault();
        return;
      }
      if (allClipboardImages.length > 0) {
        e.preventDefault();
        void insertClipboardImages(allClipboardImages);
        return;
      }
      if (!clipboardText.trim()) {
        const ticket = acrossStudioStrokes(captureStudioMutationTicket());
        pendingImagePastesRef.current.set(ticket, { pageId: activePage.id, master: masterEditMode });
        void readOsClipboardImageFile().then(async (result) => {
          if (result.ok) await insertClipboardImages([result.file], ticket);
        }).finally(() => pendingImagePastesRef.current.delete(ticket));
      }
    };
  });

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => pasteRef.current(e);
    globalThis.addEventListener("paste", onPaste);
    return () => globalThis.removeEventListener("paste", onPaste);
  }, []);

  return {
    metaEditPageId,
    setMetaEditPageId,
    commitPageMeta,
    commitShotTag,
    copySelectedElements,
    cutSelectedElements,
    applyStudioClipboardPayload,
    pasteStudioElementsFromClipboard,
    duplicateSelected,
  };
}
