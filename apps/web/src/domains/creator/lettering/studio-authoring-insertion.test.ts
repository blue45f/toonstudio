import { describe, expect, it, vi } from "vitest";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../studio-layers";
import { insertStudioEditableFrame } from "./studio-authoring-insertion";
import { buildStudioEditableFrame } from "./studio-editable-frame-builder";

const source = { version: 1 as const, vertices: [
  { x: 0, y: 0, cornerRadius: 12 }, { x: 200, y: 0, cornerRadius: 12 },
  { x: 170, y: 150, cornerRadius: 12 }, { x: 0, y: 150, cornerRadius: 12 },
] };

describe("편집 가능한 컷의 실제 원고 삽입", () => {
  it("다각형과 폴더를 한 커밋에 넣고 수락 후에만 새 컷을 선택한다", () => {
    const previous: El[] = [], groups: LayerGroup[] = [];
    const events: string[] = [];
    const commit = vi.fn((elements: El[], patch: { groups: LayerGroup[] }) => {
      events.push("commit");
      expect(elements).toHaveLength(1); expect(patch.groups).toHaveLength(1);
      const frame = elements[0];
      if (frame?.type !== "frame") throw new Error("실제 프레임이 아닙니다.");
      expect(frame.editableFrame).toEqual(source);
      expect(frame.points?.length).toBeGreaterThan(8);
      expect(frame.x + frame.width / 2).toBeCloseTo(960);
      expect(frame.y + frame.height / 2).toBeCloseTo(540);
      expect(patch.groups[0]?.name).toContain(frame.id);
      return true;
    });
    let id = 0;
    expect(insertStudioEditableFrame({ source, elements: previous, groups, center: { x: 960, y: 540 },
      allocateId: () => `cut-${++id}`, disabled: false, commit,
      select: (selected) => events.push(`select:${selected}`), setError: vi.fn() }, buildStudioEditableFrame)).toBe(true);
    expect(events).toEqual(["commit", "select:cut-1"]);
    expect(commit).toHaveBeenCalledOnce(); expect(previous).toEqual([]); expect(groups).toEqual([]);
  });

  it("문서 잠금과 커밋 거절 뒤에는 선택이나 성공 표시를 바꾸지 않는다", () => {
    const commit = vi.fn(() => false), select = vi.fn(), setError = vi.fn(), allocateId = vi.fn(() => "cut-a");
    const input = { source, elements: [], groups: [], center: { x: 50, y: 50 }, allocateId, disabled: true, commit, select, setError };
    expect(insertStudioEditableFrame(input, buildStudioEditableFrame)).toBe(false); expect(allocateId).not.toHaveBeenCalled();
    expect(insertStudioEditableFrame({ ...input, disabled: false }, buildStudioEditableFrame)).toBe(false);
    expect(select).not.toHaveBeenCalled(); expect(setError).not.toHaveBeenCalledWith(null);
  });
});
