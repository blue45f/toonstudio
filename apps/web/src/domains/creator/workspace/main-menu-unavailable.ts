import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioMainMenuBuilderState } from "../studio-main-menu-contract";
import type {
  StudioMainMenuGroup,
  StudioMainMenuItem,
} from "./main-menu-model";

/** 영어 화면에서는 영어 문장으로. 로케일 팩에 `…unavailable` 키가 있으면 메뉴 현지화가 그 키를 먼저 쓴다. */
const reason = (ko: string, en: string): string => translateBilingualPair("studio.mainMenu.unavailable", ko, en);

/** 행을 만드는 모듈이 스스로 적는 이유도 같은 방식으로 화면 언어에 맞춘다. 메뉴를 만들 때마다 불러야 언어가 바뀐다. */
export { reason as studioMainMenuReason };

/**
 * Keyed by the item's **authoring** path (`legacyPath` when the §15.3 regroup
 * moved it), so relocating a command never changes the sentence a blocked user
 * reads.
 */
function unavailableReasonForDisabledMainMenuItem(
  groupId: string,
  itemId: string,
  state: StudioMainMenuBuilderState,
): string {
  if (groupId === "file") {
    if ((itemId === "export-json" || itemId === "export-archive") && state.projectBackupUnavailableReason) {
      return state.projectBackupUnavailableReason;
    }
    if (state.collaborationDocumentLocked && !(itemId === "save-draft" && state.scopedDraftSaveAvailable)) {
      return reason("현재 문서가 협업 잠금 상태라 이 명령을 쓸 수 없어요.", "This document is locked for collaboration, so this command is unavailable.");
    }
    if (itemId === "save-draft" || itemId === "publish") {
      if (state.saving) return reason("현재 저장 작업이 끝난 뒤 다시 시도하세요.", "Try again after the current save finishes.");
      if (itemId === "publish" && state.sharedNonOwnerSave) {
        return reason("공동 문서는 소유자만 게시할 수 있어요.", "Only the owner can publish a shared document.");
      }
    }
    if (itemId === "export-archive" && state.projectArchiveBusy) {
      return reason("아카이브 백업을 만들고 있어요.", "Creating the archive backup.");
    }
    if (itemId === "import-psd" && state.psdImportBusy) {
      return reason("PSD 문서를 검사하고 있어요.", "Checking the PSD file.");
    }
    if (itemId === "import-ora-cbz" && state.interchangeImportBusy) {
      return reason("OpenRaster, CBZ, WILL v1, CLIP 문서를 읽고 있어요.", "Reading the OpenRaster, CBZ, WILL v1, or CLIP file.");
    }
  }

  if (groupId === "edit") {
    if (itemId === "undo") return reason("되돌릴 편집이 없거나 문서 편집이 잠겨 있어요.", "Nothing to undo, or editing is locked.");
    if (itemId === "redo") return reason("다시 적용할 편집이 없거나 문서 편집이 잠겨 있어요.", "Nothing to redo, or editing is locked.");
    if (itemId === "select-all") {
      return reason("현재 페이지에 선택할 요소가 없거나 조작이 잠겨 있어요.", "Nothing to select on this page, or editing is locked.");
    }
    if (itemId === "deselect") return reason("지금 해제할 요소나 픽셀 선택이 없어요.", "There is no element or pixel selection to clear.");
    if (itemId === "invert-selection") {
      return reason("편집할 수 있는 이미지에서 픽셀 선택 영역을 먼저 만드세요.", "Make a pixel selection on an editable image first.");
    }
    if (itemId === "clear-selection") {
      return reason("지울 요소나 픽셀 선택 영역이 있어야 하고, 진행 중인 픽셀 작업이 끝나야 해요.", "Select an element or pixels to delete, and wait for the current pixel task to finish.");
    }
    if (itemId === "crop-layer") return reason("편집할 수 있는 이미지 레이어를 먼저 선택하세요.", "Select an editable image layer first.");
    if (itemId.startsWith("paste")) {
      return reason("현재 문서 편집이 잠겨 있어 붙여 넣을 수 없어요.", "Editing is locked, so you can't paste.");
    }
    if (
      itemId === "bring-front"
      || itemId === "bring-forward"
      || itemId === "send-back"
      || itemId === "send-backward"
    ) {
      return reason("순서를 바꿀 요소 하나를 선택하고 문서 편집 잠금을 해제하세요.", "Select one element to reorder and unlock editing.");
    }
    return reason("편집할 요소를 선택하거나 현재 문서 잠금을 해제하세요.", "Select an element to edit, or unlock this document.");
  }

  if (itemId === "add-cut") {
    return state.collaborationDocumentLocked
      ? reason("현재 문서가 협업 잠금 상태라 컷을 추가할 수 없어요.", "This document is locked for collaboration, so you can't add a cut.")
      : reason("마스터를 편집하는 중에는 컷을 넣을 수 없어요. 페이지로 돌아온 뒤 넣어 주세요.", "You can't add cuts to the master. Go back to a page first.");
  }

  if (groupId === "insert" && itemId === "page") {
    return reason("현재 문서가 협업 잠금 상태라 새 페이지를 추가할 수 없어요.", "This document is locked for collaboration, so you can't add a page.");
  }

  if (groupId === "view") {
    if (state.viewTransformSuppressed) {
      return reason("재생·캡처 등 보기 변환을 잠근 작업을 먼저 종료하세요.", "Finish playback or capture first; it locks the view.");
    }
    if (itemId === "reset-rotation") return reason("캔버스 보기가 이미 0°예요.", "The canvas view is already at 0°.");
    if (itemId === "restore-view") return reason("먼저 ‘현재 보기 저장’을 실행하세요.", "Run “Save current view” first.");
    if (itemId === "reset-local-visibility") return reason("나만 숨긴 레이어가 없어요.", "No layers are hidden just for you.");
    if (itemId === "quick-access-palette") {
      return reason("빠른 액세스 팔레트를 불러오고 있어요.", "Loading the quick access palette.");
    }
  }

  return reason("현재 편집 상태에서는 이 명령을 쓸 수 없어요.", "This command is unavailable in the current editing state.");
}

export function withDisabledMainMenuReasons(
  groups: readonly StudioMainMenuGroup[],
  state: StudioMainMenuBuilderState,
): StudioMainMenuGroup[] {
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item): StudioMainMenuItem => {
      if (!item.disabled || item.unavailableReason) return item;
      const [authoredGroup = group.id, authoredItem = item.id] = item.legacyPath
        ? item.legacyPath.split("/")
        : [];
      return {
        ...item,
        unavailableReason: unavailableReasonForDisabledMainMenuItem(
          authoredGroup,
          authoredItem,
          state,
        ),
      };
    }),
  }));
}
