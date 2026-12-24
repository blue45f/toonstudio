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

import type { StudioDestructiveActionRequest } from "./destructive-action-preview";

const HANGUL = /[가-힣]/u;
/** 공유 동의 창은 권리를 밝히는 문장이라 따로 다룬다. */
const CONSENT = /Share(Pose|Vrm|Rendered)|UseContext|PoseShare/u;
/** 요청마다 받는 이름과 숫자가 달라서, 무엇으로 읽어도 «3»이 되는 값 하나로 채운다. */
const ANY: unknown = new Proxy({}, { get: (_target, key) => (key === Symbol.toPrimitive ? () => "3" : 3) });

function requests(): (readonly [string, StudioDestructiveActionRequest])[] {
  return Object.entries({ ...commands, ...edits })
    .filter(([name, make]) => typeof make === "function" && name.endsWith("Request") && !CONSENT.test(name))
    .map(([name, make]) => [name, (make as (value: unknown) => StudioDestructiveActionRequest)(ANY)] as const);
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
    expect(getStudioDestructiveActionRecord()?.summary).toBe("Cleared: Items on this page: 12");
    recordStudioDestructiveOutcome({ request, outcome: "refused" });
    expect(getStudioDestructiveActionRecord()?.summary).toBe("Couldn't do this: Load the example. The document may be locked or saving.");
    setStudioDestructiveConfirmPresenter(() => true);
    await act(async () => { await runStudioDestructiveAction({ request, execute: () => { throw new Error("한국어로 적힌 까닭"); } }); });
    expect(getStudioDestructiveActionRecord()?.summary).toBe("Something went wrong: Load the example (unknown error)");
    recordStudioDestructiveOutcome({ request: commands.studioDeleteWorkRequest("My comic"), outcome: "committed" });
    expect(getStudioDestructiveActionRecord()?.summary).toBe("Deleted for good: The manuscript, pages, and public link of “My comic” on the server");
  });

  it("한국어 화면의 결과는 조사까지 전과 같다", () => {
    act(() => showStudioIn("ko"));
    const request = edits.studioStartFromExampleRequest(12);
    recordStudioDestructiveOutcome({ request, outcome: "committed" });
    expect(getStudioDestructiveActionRecord()?.summary).toBe("현재 페이지의 요소 12개를 정리했어요.");
  });
});
