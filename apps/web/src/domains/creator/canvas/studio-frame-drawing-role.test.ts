import { describe, expect, it } from "vitest";

import {
  duplicateFrame,
  readFrameDrawingRole,
  toggleFrameDrawingRole,
  type StudioAnimFrame,
} from "../timeline/frame-animation";

function frame(id: string, role?: StudioAnimFrame["drawingRole"]): StudioAnimFrame {
  return role ? { id, src: `data:${id}`, drawingRole: role } : { id, src: `data:${id}` };
}

describe("toggleFrameDrawingRole", () => {
  it("키와 중간 참고를 켜고, 같은 역할을 다시 누르면 일반 셀로 되돌린다", () => {
    const frames = [frame("a"), frame("b")];
    const keyed = toggleFrameDrawingRole(frames, "a", "key");
    expect(readFrameDrawingRole(keyed[0])).toBe("key");
    expect(keyed[1]).toEqual(frames[1]);
    expect(frames[0]?.drawingRole).toBeUndefined();

    const breakdown = toggleFrameDrawingRole(keyed, "a", "breakdown");
    expect(readFrameDrawingRole(breakdown[0])).toBe("breakdown");

    const cleared = toggleFrameDrawingRole(breakdown, "a", "breakdown");
    expect(cleared[0]).toEqual({ id: "a", src: "data:a" });
    expect(readFrameDrawingRole(cleared[0])).toBe("inbetween");
  });

  it("없는 셀은 원본 배열을 그대로 반환한다", () => {
    const frames = [frame("a")];
    expect(toggleFrameDrawingRole(frames, "missing", "key")).toBe(frames);
  });
});

describe("duplicateFrame drawing role", () => {
  it("키 셀을 복제하면 그림은 복사되고 복제본은 일반 셀이다", () => {
    const frames = [frame("a", "key")];
    const next = duplicateFrame(frames, "a", "a-copy");
    expect(next[0]?.drawingRole).toBe("key");
    expect(next[1]).toEqual({ id: "a-copy", src: "data:a" });
  });
});
