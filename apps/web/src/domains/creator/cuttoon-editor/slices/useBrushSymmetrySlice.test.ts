import { describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_BRUSH_SNAPSHOT } from "../../brush/studio-brush-library";
import { resolveSavedBrushSelection } from "./useBrushSymmetrySlice";

const current = { strokeWidth: 12, brushOpacity: 1, color: "#168c8b" };
const locked = { sizeLocked: true, opacityLocked: true };
const saved = {
  ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
  brushId: "kneaded-eraser",
  strokeWidth: 26,
  brushOpacity: 0.38,
  color: "#b7ada0",
};

describe("저장한 브러시 불러오기", () => {
  it("펜 농도를 100%로 고정해도 떡지우개는 저장한 강도만 적용하고 작업 색과 고정 크기는 유지한다", () => {
    expect(resolveSavedBrushSelection(saved, locked, current)).toEqual({
      ...saved, operation: "erase", strokeWidth: current.strokeWidth, color: current.color,
    });
  });

  it("떡지우개 다음에 일반 지우개를 고르면 한 번에 지울 수 있는 강도로 돌아간다", () => {
    const eraser = { ...saved, brushId: "standard-eraser", strokeWidth: 20, brushOpacity: 1 };
    const previous = { ...current, brushOpacity: 0.38 };
    expect(resolveSavedBrushSelection(eraser, { ...locked, sizeLocked: false }, previous)).toEqual({
      ...eraser, operation: "erase", color: current.color,
    });
  });

  it("펜촉을 지우개로 저장한 경우 명시한 동작과 직접 정한 지우기 강도를 우선한다", () => {
    const eraser = { ...saved, brushId: "pen", operation: "erase" as const, brushOpacity: 0.24 };
    expect(resolveSavedBrushSelection(eraser, locked, current)).toEqual({
      ...eraser, strokeWidth: current.strokeWidth, color: current.color,
    });
  });

  it("저장한 펜은 색을 복원하고 크기와 농도 잠금을 따로 따른다", () => {
    const pen = { ...saved, brushId: "pen" };
    const applied = resolveSavedBrushSelection(pen, { ...locked, sizeLocked: false }, current);
    expect(applied).toEqual({ ...pen, operation: "paint", brushOpacity: current.brushOpacity });
    const unlocked = resolveSavedBrushSelection(pen, { ...locked, opacityLocked: false }, current);
    expect(unlocked).toEqual({ ...pen, operation: "paint", strokeWidth: current.strokeWidth });
  });
});
