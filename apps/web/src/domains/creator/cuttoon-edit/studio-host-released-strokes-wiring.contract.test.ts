/**
 * 뗀 픽셀 획의 저장 줄(`releasedStrokes`)이 되돌리기와 도구 전환에 이어진 모양을 지킨다.
 *
 * 줄 자체의 동작은 `workspace/released-stroke-queue.test.ts`, 저장은 `studio-host-released-retouch-stroke.test.ts`
 * 가 본다. 여기서는 훅 조각이 너무 커서 따로 세울 수 없는 두 곳의 차례만 본다.
 */
import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

const source = readStudioCuttoonEditorHostSource("host-relative");

function functionSource(name: string): string {
  const start = source.indexOf(`\n  function ${name}() {`);
  expect(start, name).toBeGreaterThan(0);
  return source.slice(start, source.indexOf("\n  }\n", start));
}

describe("뗀 픽셀 획의 저장 줄", () => {
  // 문서 기록부터 되돌리면, 아직 들어가지 않은 획은 저장이 거절되어 사라지고 그 앞의 획까지 함께 되돌아간다.
  it("되돌리기는 저장 중인 획을 문서 기록보다 먼저 거둔다", () => {
    const undo = functionSource("undo");
    const cancel = undo.indexOf("if (releasedStrokes.cancelLatest()) {");
    expect(cancel).toBeGreaterThan(0);
    expect(undo.slice(cancel, undo.indexOf("}", cancel))).toContain("return;");
    for (const history of ["livingInkStrokeRef.current", "flushPendingStrokeCommitsRef.current()", "readStudioHistoryJournalUndoEntry"]) {
      expect(undo.indexOf(history), history).toBeGreaterThan(cancel);
    }
  });

  it("리퀴파이 획도 문서에 들어간 순간 저장 중에서 빠진다", () => {
    const start = source.indexOf('releasedStrokes.add("liquify", async (signal, entered) => {');
    expect(start).toBeGreaterThan(0);
    const save = source.slice(start, source.indexOf("\n    });\n", start));
    const patched = save.indexOf("forwardSlots.patchEl(id, patch)");
    expect(patched).toBeGreaterThan(0);
    expect(save.indexOf("if (committed) entered();")).toBeGreaterThan(patched);
  });

  it("아직 문서에 들어가지 않은 획은 탭 종료·업데이트를 막는다", () => {
    expect(source).toContain("forwardSlots.hasPendingReleasedRetouch = () => releasedStrokes.size() > 0");
    expect(source).toContain("|| forwardSlots.hasPendingReleasedRetouch?.() === true");
    const queueStart = source.indexOf("createReleasedStrokeQueue<StudioReleasedStrokeTool>({");
    expect(queueStart).toBeGreaterThan(0);
    expect(source.slice(queueStart, source.indexOf("}));", queueStart))).toContain("if (saving) setUnloadGuardArmed(true)");
  });

  it("도구를 끄거나 바꿔도 이미 뗀 획은 끝까지 저장한다", () => {
    const disarm = functionSource("disarmAllPixelTools");
    expect(disarm).toContain("clearPaintRetouchStrokePreview();");
    expect(disarm).not.toContain("releasedStrokes.cancel");
  });
});
