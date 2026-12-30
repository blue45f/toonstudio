import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { confirmStudioDestructiveAction } from "../workspace/destructive-action-preview";
import { destructiveCommandText } from "../workspace/destructive-command-i18n";
import {
  settleStudioDestructiveCommit,
  studioQuickComicReplaceRequest,
  studioSceneSnapshotReplaceRequest,
  studioStartFromExampleRequest,
} from "../workspace/destructive-editor-requests";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { comipoSeedsToPage } from "../project/page-quick-comic-seeds";
import { loadStudioComipoAssembly } from "../studio-page-lazy-ui";
import { hasCustomPageName, pageDisplayName } from "../studio-page-meta";
import {
  QUICK_SAMPLE_CANVAS_H,
  createQuickSampleFrames,
} from "../project/page-shell-runtime";

import type { TemplateSpec } from "../assets/studio-page-templates";
import type { ComipoAssemblyInput } from "../workspace/quick-comic-assembly";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { StudioMenu, Tool } from "../workspace/editor-tool-model";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioSceneSnapshot } from "../workspace/scene-snapshot-library";

export interface StudioQuickComicOptions {
  elements: El[];
  pages: PageState[];
  activePage: PageState;
  activePageIndex: number;
  currentPageIdRef: React.MutableRefObject<string>;
  masterEditModeRef: React.MutableRefObject<boolean>;
  collaborationDocumentLocked: boolean;
  collaborationLockMessage: () => string;
  pagesHistoryRef: React.MutableRefObject<PageState[][]>;
  pagesHiRef: React.MutableRefObject<number>;
  comipoActionBusyRef: React.MutableRefObject<boolean>;
  captureStudioMutationTicket: () => StudioEditorMutationTicket;
  canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  setWebtoonTheme: (theme: "soft" | "classic" | "vivid") => void;
  setCurrentTemplate: (tpl: TemplateSpec | null) => void;
  setTool: (tool: Tool) => void;
  setMenu: (menu: StudioMenu | null) => void;
  setSelectedId: (id: string | null) => void;
  setMarqueeIds: (ids: string[]) => void;
  setQuickComicOpen: (open: boolean) => void;
  setSceneSnapshotOpen: (open: boolean) => void;
  dismissQuickStart: () => void;
  commit: (els: El[], page: Pick<PageState, "canvasH" | "bg" | "bgGrad">) => boolean;
  commitPages: (pages: PageState[]) => boolean;
  undo: () => void;
  announceDrawingShortcut: (msg: string) => void;
  setError: (err: string | null) => void;
}

export function useStudioQuickComic(options: StudioQuickComicOptions) {
  const {
    elements,
    pages,
    activePage,
    activePageIndex,
    currentPageIdRef,
    masterEditModeRef,
    collaborationDocumentLocked,
    collaborationLockMessage,
    pagesHistoryRef,
    pagesHiRef,
    comipoActionBusyRef,
    captureStudioMutationTicket,
    canApplyStudioMutation,
    setWebtoonTheme,
    setCurrentTemplate,
    setTool,
    setMenu,
    setSelectedId,
    setMarqueeIds,
    setQuickComicOpen,
    setSceneSnapshotOpen,
    dismissQuickStart,
    commit,
    commitPages,
    undo,
    announceDrawingShortcut,
    setError,
  } = options;

  function captureDeferredComipoAction() {
    return {
      mutationTicket: captureStudioMutationTicket(),
      history: pagesHistoryRef.current,
      historyIndex: pagesHiRef.current,
    };
  }

  function canApplyDeferredComipoAction(
    action: ReturnType<typeof captureDeferredComipoAction>
  ): boolean {
    if (!canApplyStudioMutation(action.mutationTicket)) return false;
    if (
      pagesHistoryRef.current !== action.history ||
      pagesHiRef.current !== action.historyIndex
    ) {
      setError("원고가 바뀌어 오래된 템플릿 결과를 적용하지 않았어요. 다시 실행해 주세요.");
      return false;
    }
    return true;
  }

  function canReplaceComicPage() {
    if (collaborationDocumentLocked) {
      setError(collaborationLockMessage());
      return false;
    }
    if (masterEditModeRef.current) {
      setError(translateBilingualPair(
        "studio.quickComic", "마스터 편집을 끝낸 뒤 일반 페이지에서 시작해 주세요.",
        "Finish editing the master, then start on a regular page.",
      ));
      return false;
    }
    if (currentPageIdRef.current !== activePage.id) {
      setError(translateBilingualPair(
        "studio.quickComic", "페이지가 바뀌어 적용하지 않았어요. 다시 시도해 주세요.",
        "The page changed. Try again on the intended page.",
      ));
      return false;
    }
    return true;
  }

  function commitComicPage(page: Pick<PageState, "elements" | "canvasH">) {
    return commit(page.elements, { canvasH: page.canvasH, bg: "#ffffff", bgGrad: null });
  }

  function showComicPage() {
    setWebtoonTheme("soft");
    setTool("select");
    setMenu(null);
    setSelectedId(null);
    setMarqueeIds([]);
  }

  async function applyQuickComicInput(input: ComipoAssemblyInput) {
    if (comipoActionBusyRef.current || !canReplaceComicPage()) return;
    const quickComicRequest = studioQuickComicReplaceRequest(elements.length);
    const deferredAction = captureDeferredComipoAction();
    comipoActionBusyRef.current = true;
    try {
      if (elements.length > 0 && !(await confirmStudioDestructiveAction(quickComicRequest))) return;
      const { assembleComipoPage } = await loadStudioComipoAssembly();
      if (!canApplyDeferredComipoAction(deferredAction) || !canReplaceComicPage()) return;
      const assembled = assembleComipoPage(input);
      if (!assembled?.composable) {
        setError("컷 안에 장면과 대사를 배치하지 못했어요. 이전 단계에서 구성을 조정해 주세요.");
        return;
      }
      const fitted = comipoSeedsToPage(assembled.seeds, assembled.canvasH, studioPageCanvasWidth(activePage));
      if (!settleStudioDestructiveCommit(quickComicRequest, commitComicPage(fitted), undo)) return;
      showComicPage();
      setCurrentTemplate(null);
      setQuickComicOpen(false);
      announceDrawingShortcut(
        `빠른 웹툰 완성 · ${assembled.frameCount}컷 · 말풍선 ${assembled.bubbleCount}개`
      );
    } catch (error) {
      console.error("Failed to apply the Quick Comic assembly:", error);
      if (canApplyDeferredComipoAction(deferredAction)) {
        setError("빠른 웹툰 조립 엔진을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
      }
    } finally {
      comipoActionBusyRef.current = false;
    }
  }

  async function applySceneSnapshot(snapshot: StudioSceneSnapshot) {
    if (collaborationDocumentLocked) {
      setError(collaborationLockMessage());
      return;
    }
    const sceneSnapshotRequest = studioSceneSnapshotReplaceRequest({
      pageName: hasCustomPageName(activePage)
        ? pageDisplayName(activePage, activePageIndex)
        : destructiveCommandText("name.page", { number: activePageIndex + 1 }),
      sceneName: snapshot.name,
      currentElementCount: activePage.elements.length,
      incomingElementCount: snapshot.page.elements.length,
    });
    if (!(await confirmStudioDestructiveAction(sceneSnapshotRequest))) return;
    const restoredPage: PageState = {
      ...snapshot.page,
      id: activePage.id,
    };
    const nextPages = pages.map((page) =>
      page.id === activePage.id ? restoredPage : page
    );
    if (
      !settleStudioDestructiveCommit(
        sceneSnapshotRequest,
        commitPages(nextPages),
        undo
      )
    ) return;
    setWebtoonTheme(snapshot.theme);
    setSelectedId(null);
    setMarqueeIds([]);
    setTool("select");
    setMenu(null);
    setSceneSnapshotOpen(false);
    announceDrawingShortcut(
      `장면 스냅샷 적용 · ${snapshot.name} · 레이어 ${restoredPage.elements.length}개`
    );
  }

  async function assembleExample() {
    try {
      const { assembleComipoPage } = await loadStudioComipoAssembly();
      return assembleComipoPage({
        layoutId: "layout_talk_2_bubbles",
        sceneTemplateId: "confession",
        dialogueScript: "민수: 스튜디오에 오신 걸 환영해요!\n지영: 3D 캐릭터·말풍선·컷 템플릿을 바로 써 보세요.",
      });
    } catch (error) {
      console.error("Failed to load the Studio example assembler:", error);
      return null;
    }
  }

  async function startFromExample() {
    if (comipoActionBusyRef.current || !canReplaceComicPage()) return;
    const exampleRequest = studioStartFromExampleRequest(elements.length);
    const deferredAction = captureDeferredComipoAction();
    comipoActionBusyRef.current = true;
    try {
      if (elements.length > 0 && !(await confirmStudioDestructiveAction(exampleRequest))) return;
      const assembled = await assembleExample();
      if (!canApplyDeferredComipoAction(deferredAction) || !canReplaceComicPage()) return;
      if (assembled && !assembled.composable) {
        setError("예시 페이지를 조립하지 못했어요. 레이아웃을 다시 시도해 주세요.");
        return;
      }
      const width = studioPageCanvasWidth(activePage);
      const sample = assembled
        ? comipoSeedsToPage(assembled.seeds, assembled.canvasH, width)
        : { elements: createQuickSampleFrames(width), canvasH: QUICK_SAMPLE_CANVAS_H };
      if (!settleStudioDestructiveCommit(exampleRequest, commitComicPage(sample), undo)) return;
      showComicPage();
      if (!assembled) setError("고급 예시 장면을 불러오지 못해 기본 컷으로 시작했어요.");
      dismissQuickStart();
    } finally {
      comipoActionBusyRef.current = false;
    }
  }

  return {
    captureDeferredComipoAction,
    canApplyDeferredComipoAction,
    applyQuickComicInput,
    applySceneSnapshot,
    startFromExample,
  };
}
