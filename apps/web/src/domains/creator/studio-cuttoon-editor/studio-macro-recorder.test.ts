import { STUDIO_BLEND_MODE_IDS } from "@toonstudio/contracts/studio-blend-mode";
import { describe, expect, it } from "vitest";

import {
  createStudioMacroSession,
  recordStudioMacroCommand,
  removeStudioMacroCommand,
  startStudioMacroRecording,
  stopStudioMacroRecording,
} from "../studio-macro-recorder";
import { studioMacroSessionToAutoActionSet } from "../studio-macro-to-auto-actions";

describe("studio macro recorder", () => {
  it("records only while active and converts to auto-action commands", () => {
    let session = createStudioMacroSession("테스트 매크로");
    session = recordStudioMacroCommand(session, { type: "set-opacity", opacity: 0.5 });
    expect(session.commands).toHaveLength(0);

    session = startStudioMacroRecording(session, 123);
    session = recordStudioMacroCommand(session, { type: "set-opacity", opacity: 0.4 });
    session = recordStudioMacroCommand(session, { type: "set-hidden", hidden: true });
    session = recordStudioMacroCommand(session, { type: "lettering-font-size", fontSize: 18 });
    session = recordStudioMacroCommand(session, { type: "lettering-font", font: "Comic Sans" });
    session = recordStudioMacroCommand(session, { type: "page-set-background", background: { kind: "solid", color: "#ff0000" } });
    session = recordStudioMacroCommand(session, { type: "page-apply-grade-preset", preset: "horror" });
    session = stopStudioMacroRecording(session);
    session = recordStudioMacroCommand(session, { type: "set-locked", locked: true });
    expect(session.commands).toHaveLength(6);

    const set = studioMacroSessionToAutoActionSet(session);
    expect(set.name).toBe("테스트 매크로");
    expect(set.commands.map((c) => c.type)).toEqual([
      "element.set-opacity",
      "element.set-hidden",
      "lettering.set-size",
      "lettering.set-font",
      "page.set-background",
      "page.apply-grade-preset",
    ]);
  });

  it("keeps every layer blend mode, and leaves out a mode it does not know instead of making it normal", () => {
    const convert = (...blendModes: readonly string[]) => {
      let session = startStudioMacroRecording(createStudioMacroSession("혼합 모드"), 5);
      // 같은 명령이 잇달아 오면 마지막 것만 남으므로, 사이에 다른 명령을 끼운다.
      for (const blendMode of blendModes) {
        session = recordStudioMacroCommand(session, { type: "set-blend-mode", blendMode });
        session = recordStudioMacroCommand(session, { type: "set-opacity", opacity: 0.5 });
      }
      return studioMacroSessionToAutoActionSet(stopStudioMacroRecording(session)).commands;
    };
    for (const blendMode of STUDIO_BLEND_MODE_IDS) {
      expect(convert(blendMode)[0]).toEqual({ id: "macro-1", enabled: true, type: "element.set-blend-mode", blendMode });
    }
    expect(convert("multiply", "marker", "no-such-mode", "divide").map((command) => ("blendMode" in command ? command.blendMode : command.id)))
      .toEqual(["multiply", "macro-2", "macro-4", "macro-6", "divide", "macro-8"]);
  });

  it("coalesces consecutive same-type setters to the last value", () => {
    let session = startStudioMacroRecording(createStudioMacroSession("연속 입력"), 7);
    session = recordStudioMacroCommand(session, { type: "set-opacity", opacity: 0.2 });
    session = recordStudioMacroCommand(session, { type: "set-opacity", opacity: 0.6 });
    session = recordStudioMacroCommand(session, { type: "set-hidden", hidden: true });
    session = recordStudioMacroCommand(session, { type: "set-opacity", opacity: 0.9 });
    expect(session.commands).toEqual([
      { type: "set-opacity", opacity: 0.6 },
      { type: "set-hidden", hidden: true },
      { type: "set-opacity", opacity: 0.9 },
    ]);
  });

  it("removes a recorded step by index and ignores out-of-range indices", () => {
    let session = startStudioMacroRecording(createStudioMacroSession("삭제"), 9);
    session = recordStudioMacroCommand(session, { type: "set-opacity", opacity: 0.5 });
    session = recordStudioMacroCommand(session, { type: "set-locked", locked: true });
    const removed = removeStudioMacroCommand(session, 0);
    expect(removed.commands).toEqual([{ type: "set-locked", locked: true }]);
    expect(removeStudioMacroCommand(session, 5)).toBe(session);
    expect(removeStudioMacroCommand(session, -1)).toBe(session);
  });
});
