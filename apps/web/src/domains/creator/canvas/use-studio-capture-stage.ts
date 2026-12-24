import { useMemo, useSyncExternalStore } from "react";

import { isExcludingStudioDrafts, subscribeStudioDraftExport, visibleStudioDraftIds, type StudioDraftExportPage } from "../export/studio-draft-export";
import { isStudioDraftElement } from "../layer/studio-draft-layers";
import { isTakingStudioAsSeenPicture, subscribeStudioAsSeenPicture } from "./studio-capture-view";

import type { El } from "../studio-element-model";

const NOTHING: ReadonlySet<string> = new Set();

/** 캔버스가 원고와 달리 숨길 요소와, 그릴 공통 요소. 그림으로 뜨는 동안에는 나만 숨긴 것을 그리고, 빼기로 한 밑그림을 숨긴다. */
export function useStudioCaptureStage({ hiddenForMe, page, masterElements, capturing, exporting }: {
  readonly hiddenForMe: ReadonlySet<string>;
  readonly page: StudioDraftExportPage;
  readonly masterElements: El[];
  /** 그림으로 뜨는 중인지. 내보내기, 저장, 그리기 과정 타임랩스가 모두 든다. */
  readonly capturing: boolean;
  /** 그 가운데 내보내기와 저장인지. 밑그림은 이때만 뺀다. */
  readonly exporting: boolean;
}): { readonly hiddenIds: ReadonlySet<string>; readonly masterElements: El[] } {
  const excluding = useSyncExternalStore(subscribeStudioDraftExport, isExcludingStudioDrafts, isExcludingStudioDrafts);
  const asSeen = useSyncExternalStore(subscribeStudioAsSeenPicture, isTakingStudioAsSeenPicture, isTakingStudioAsSeenPicture);
  const hiddenIds = capturing && !asSeen ? NOTHING : hiddenForMe;
  const leavesDraftsOut = excluding && exporting;
  return useMemo(() => (leavesDraftsOut
    ? {
        hiddenIds: new Set([...hiddenIds, ...visibleStudioDraftIds(page)]),
        masterElements: masterElements.filter((element) => !isStudioDraftElement(element, [])),
      }
    : { hiddenIds, masterElements }), [leavesDraftsOut, hiddenIds, masterElements, page]);
}
