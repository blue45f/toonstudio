import { describe, expect, it, vi } from "vitest";

import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";

describe("3D 편집기 렌더 시점의 값", () => {
  it("선택한 키만 읽고 호스트에 명시한 값이 비어 있어도 기본값으로 되돌리지 않는다", () => {
    const load = vi.fn();
    const runtime = { get unused() { return load(); }, flag: true, value: 3, caption: "기본", hidden: 1 };
    const host = { get unused() { return load(); }, flag: false, value: 0, hidden: undefined };
    const { flag, value, caption, hidden } = readStudioBg3dEditorBindings(runtime, host);
    expect([flag, value, caption, hidden]).toEqual([false, 0, "기본", undefined]);
    expect(load).not.toHaveBeenCalled();
  });

  it("기존 이벤트의 구조 분해 값은 유지하고 다음 렌더에는 교체된 함수를 전달한다", () => {
    const initial = () => "첫 장면";
    const next = () => "다음 장면";
    const host = { capture: initial };
    const { capture } = readStudioBg3dEditorBindings({}, host);
    host.capture = next;
    expect(capture()).toBe("첫 장면");
    expect(readStudioBg3dEditorBindings({}, host).capture()).toBe("다음 장면");
  });
});
