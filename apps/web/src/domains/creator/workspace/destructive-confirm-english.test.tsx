// @vitest-environment jsdom

/** 영어 화면에서 지우거나 바꾸기 전에 묻는 창과, 끝난 뒤 상태 줄에 뜨는 결과에 한국어가 남지 않는지 지킨다. */

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";

import * as commands from "./destructive-command-catalog";
import {
  formatStudioDestructivePreview,
  getStudioDestructiveActionRecord,
  recordStudioDestructiveOutcome,
  resetStudioDestructiveActionLedger,
  runStudioDestructiveAction,
  setStudioDestructiveConfirmPresenter,
} from "./destructive-action-preview";
import * as edits from "./destructive-editor-requests";
import { StudioDestructiveConfirmDialog } from "./StudioDestructiveConfirmDialog";
import { destructiveRequestSamples } from "./destructive-confirm-test-support";

import type { StudioDestructiveActionRequest } from "./destructive-action-preview";

const HANGUL = /[가-힣]/u;
/** 공유 동의 창의 권리 문구는 별도 typed fixture에서 함께 검사한다. */
const CONSENT = /Share(Pose|Vrm|Rendered)|UseContext|PoseShare/u;
function requests(): (readonly [string, StudioDestructiveActionRequest])[] {
  return Object.entries(destructiveRequestSamples)
    .filter(([name]) => !CONSENT.test(name))
    .flatMap(([name, make]) => make().map(request => [name, request] as const));
}

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  resetStudioDestructiveActionLedger();
  showStudioIn("ko");
});

describe("영어 화면의 지우기 전 확인", () => {
  it("묻는 창의 제목·사라지는 것·단추가 모두 영어다", () => {
    const all = requests();
    expect(all.length).toBeGreaterThan(25);
    for (const [name, request] of all) {
      render(<StudioDestructiveConfirmDialog request={request} onConfirm={vi.fn()} onCancel={vi.fn()} onDismiss={vi.fn()} queuedCount={2} />);
      expect([name, hangulOnScreen(document.body)]).toEqual([name, []]);
      expect(formatStudioDestructivePreview(request)).not.toMatch(HANGUL);
      cleanup();
    }
  });

  it("끝난 일·막힌 일·실패한 일의 결과도 영어로 남긴다", async () => {
    const request = edits.studioStartFromExampleRequest(12);
    recordStudioDestructiveOutcome({ request, outcome: "committed" });
    expect(getStudioDestructiveActionRecord()?.summary).toBe("Cleared. Elements on this page: 12");
    recordStudioDestructiveOutcome({ request, outcome: "refused" });
    expect(getStudioDestructiveActionRecord()?.summary).toBe("“Load the example” was not applied. The document may be locked or still saving.");
    setStudioDestructiveConfirmPresenter(() => true);
    await act(async () => { await runStudioDestructiveAction({ request, execute: () => { throw new Error("한국어로 적힌 까닭"); } }); });
    expect(getStudioDestructiveActionRecord()?.summary).toBe("“Load the example” stopped because of an error: Unknown error");
    recordStudioDestructiveOutcome({ request: commands.studioDeleteWorkRequest("My comic"), outcome: "committed" });
    expect(getStudioDestructiveActionRecord()?.summary).toBe("Permanently deleted. The manuscript, pages, and public link of “My comic” on the server");
  });

  it("한국어 화면의 결과는 조사까지 전과 같다", () => {
    act(() => showStudioIn("ko"));
    const request = edits.studioStartFromExampleRequest(12);
    recordStudioDestructiveOutcome({ request, outcome: "committed" });
    expect(getStudioDestructiveActionRecord()?.summary).toBe("현재 페이지의 요소 12개를 정리했어요.");
  });
});
