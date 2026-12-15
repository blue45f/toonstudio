import { isStudioEditorMutationContinuationAllowed } from "../../workspace/editor-scope";

import type { StudioEditorMutationState, StudioEditorMutationTicket } from "../../workspace/editor-scope";

/** 실제 권한 세대 판정을 사용하며 UI props가 같은 상태로 돌아온 경우도 재현한다. */
export function createStudioMutationAuthorityTestHarness() {
  let state: StudioEditorMutationState = {
    authScopeKey: "test-actor", workId: null, accessGeneration: 0, documentGeneration: 0,
    locked: false, mounted: true, aborted: false,
  };
  let captureCount = 0;
  return {
    handlers: {
      captureStudioMutationTicket(): StudioEditorMutationTicket {
        captureCount += 1;
        const { authScopeKey, workId, accessGeneration, documentGeneration } = state;
        return { authScopeKey, workId, accessGeneration, documentGeneration };
      },
      canApplyStudioMutation(ticket: StudioEditorMutationTicket): boolean {
        return isStudioEditorMutationContinuationAllowed(ticket, state);
      },
    },
    setLocked(locked: boolean): void {
      if (state.locked !== locked) state = { ...state, locked, accessGeneration: state.accessGeneration + 1 };
    },
    get captureCount() { return captureCount; },
  };
}
